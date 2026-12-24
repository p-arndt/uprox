package main

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"time"
)

const defaultListenAddr = ":8080"

// healthcheck asks the gateway in the same container for its health, since the
// image has no shell to do it with.
func healthcheck(ctx context.Context, listenAddr string) error {
	if listenAddr == "" {
		listenAddr = defaultListenAddr
	}
	host, port, err := net.SplitHostPort(listenAddr)
	if err != nil {
		return fmt.Errorf("listen address: %w", err)
	}
	if ip := net.ParseIP(host); host == "" || (ip != nil && ip.IsUnspecified()) {
		host = "127.0.0.1"
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	//nolint:gosec // the address is the operator's own setting
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://"+net.JoinHostPort(host, port)+"/healthz", nil)
	if err != nil {
		return err
	}
	// A proxy from the environment has no business in between.
	client := &http.Client{Transport: &http.Transport{}}
	resp, err := client.Do(req) //nolint:gosec // see above
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("unhealthy: status %d", resp.StatusCode)
	}
	return nil
}
