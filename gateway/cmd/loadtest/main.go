// Command loadtest measures what a gateway adds to a request. It runs a fake
// provider, drives concurrent clients through the gateway under test and through
// the provider directly, and prints both.
package main

import (
	"bufio"
	"bytes"
	"context"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type options struct {
	upstream    string
	gateway     string
	token       string
	model       string
	concurrency int
	duration    time.Duration
	chunks      int
	interval    time.Duration
	stream      bool
}

func main() {
	var o options
	flag.StringVar(&o.upstream, "upstream", "127.0.0.1:18080", "address the fake provider listens on")
	flag.StringVar(&o.gateway, "gateway", "http://127.0.0.1:8080/v1", "base URL of the gateway under test")
	flag.StringVar(&o.model, "model", "mock-model", "model to request")
	flag.IntVar(&o.concurrency, "c", 100, "concurrent clients")
	flag.DurationVar(&o.duration, "d", 10*time.Second, "duration of each run")
	flag.IntVar(&o.chunks, "chunks", 50, "chunks per streamed answer")
	flag.DurationVar(&o.interval, "interval", 20*time.Millisecond, "pause between chunks")
	flag.BoolVar(&o.stream, "stream", true, "stream the answers")
	flag.Parse()
	o.token = os.Getenv("UPROX_TOKEN")
	if err := run(o); err != nil {
		log.Fatal(err)
	}
}

func run(o options) error {
	var lc net.ListenConfig
	ln, err := lc.Listen(context.Background(), "tcp", o.upstream)
	if err != nil {
		return fmt.Errorf("listen: %w", err)
	}
	srv := &http.Server{Handler: provider(o), ReadHeaderTimeout: 5 * time.Second}
	go func() { _ = srv.Serve(ln) }()
	defer srv.Close()

	client := &http.Client{Transport: &http.Transport{
		MaxIdleConns: o.concurrency * 2, MaxIdleConnsPerHost: o.concurrency * 2,
	}}
	fmt.Printf("%-8s %9s %7s %9s %9s %9s %9s\n", "target", "requests", "errors", "req/s", "ttfb p50", "ttfb p95", "ttfb p99")
	for _, t := range []struct{ name, base string }{
		{"direct", "http://" + o.upstream + "/v1"},
		{"gateway", o.gateway},
	} {
		drive(client, o, t.base, min(o.duration, 2*time.Second)) // warm up connections and caches
		r := drive(client, o, t.base, o.duration)
		fmt.Printf("%-8s %9d %7d %9.0f %9s %9s %9s\n", t.name, len(r.ttfb), r.errors,
			float64(len(r.ttfb))/r.elapsed.Seconds(), r.quantile(0.5), r.quantile(0.95), r.quantile(0.99))
		if r.sample != "" {
			fmt.Printf("  first error: %s\n", r.sample)
		}
	}
	return nil
}

type result struct {
	ttfb    []time.Duration
	errors  int64
	sample  string
	elapsed time.Duration
}

func (r *result) quantile(q float64) time.Duration {
	if len(r.ttfb) == 0 {
		return 0
	}
	return r.ttfb[int(q*float64(len(r.ttfb)-1))].Round(10 * time.Microsecond)
}

func drive(client *http.Client, o options, base string, d time.Duration) *result {
	var (
		mu     sync.Mutex
		wg     sync.WaitGroup
		errs   atomic.Int64
		out    = &result{}
		start  = time.Now()
		cutoff = start.Add(d)
	)
	for range o.concurrency {
		wg.Go(func() {
			var own []time.Duration
			for time.Now().Before(cutoff) {
				ttfb, err := request(client, o, base)
				if err != nil {
					if errs.Add(1) == 1 {
						mu.Lock()
						out.sample = err.Error()
						mu.Unlock()
					}
					time.Sleep(10 * time.Millisecond)
					continue
				}
				own = append(own, ttfb)
			}
			mu.Lock()
			out.ttfb = append(out.ttfb, own...)
			mu.Unlock()
		})
	}
	wg.Wait()
	out.elapsed, out.errors = time.Since(start), errs.Load()
	slices.Sort(out.ttfb)
	return out
}

func request(client *http.Client, o options, base string) (time.Duration, error) {
	body := fmt.Appendf(nil, `{"model":%q,"stream":%t,"messages":[{"role":"user","content":"hello"}]}`, o.model, o.stream)
	req, err := http.NewRequestWithContext(context.Background(), http.MethodPost, base+"/chat/completions", bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+o.token)
	start := time.Now()
	resp, err := client.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	r := bufio.NewReader(resp.Body)
	if resp.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(io.LimitReader(r, 300))
		return 0, fmt.Errorf("status %d: %s", resp.StatusCode, msg)
	}
	if _, err := r.ReadByte(); err != nil {
		return 0, err
	}
	ttfb := time.Since(start)
	rest, err := io.ReadAll(r)
	if err != nil {
		return 0, err
	}
	if o.stream && !strings.Contains(string(rest), "[DONE]") {
		return 0, fmt.Errorf("stream ended early after %d bytes", len(rest))
	}
	return ttfb, nil
}

func provider(o options) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/models", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprintf(w, `{"object":"list","data":[{"id":%q,"object":"model"}]}`, o.model)
	})
	mux.HandleFunc("POST /v1/chat/completions", func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		if !o.stream {
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprintf(w, `{"id":"c","object":"chat.completion","created":1,"model":%q,"choices":[{"index":0,"message":{"role":"assistant","content":"hi"},"finish_reason":"stop"}],"usage":{"prompt_tokens":5,"completion_tokens":1,"total_tokens":6}}`, o.model)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := http.NewResponseController(w)
		for i := range o.chunks {
			if i > 0 {
				time.Sleep(o.interval)
			}
			fmt.Fprintf(w, "data: {\"id\":\"c\",\"object\":\"chat.completion.chunk\",\"created\":1,\"model\":%q,\"choices\":[{\"index\":0,\"delta\":{\"content\":\"word \"},\"finish_reason\":null}]}\n\n", o.model)
			if flusher.Flush() != nil {
				return
			}
		}
		fmt.Fprintf(w, "data: {\"id\":\"c\",\"object\":\"chat.completion.chunk\",\"created\":1,\"model\":%q,\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}]}\n\n", o.model)
		fmt.Fprintf(w, "data: {\"id\":\"c\",\"object\":\"chat.completion.chunk\",\"created\":1,\"model\":%q,\"choices\":[],\"usage\":{\"prompt_tokens\":5,\"completion_tokens\":%d,\"total_tokens\":%d}}\n\ndata: [DONE]\n\n", o.model, o.chunks, o.chunks+5)
	})
	return mux
}
