// Command gateway serves the uprox LLM gateway.
package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	"github.com/p-arndt/uprox/gateway/internal/buildinfo"
	"github.com/p-arndt/uprox/gateway/internal/config"
)

func main() {
	if err := dispatch(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "gateway:", err)
		os.Exit(1)
	}
}

func dispatch(args []string) error {
	if len(args) == 0 {
		return serve()
	}
	switch args[0] {
	case "healthcheck":
		return healthcheck(context.Background(), os.Getenv("LISTEN_ADDR"))
	case "version":
		fmt.Println(buildinfo.Version)
		return nil
	}
	return fmt.Errorf("unknown command %q, want healthcheck or version", args[0])
}

func serve() error {
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		return err
	}
	log := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: cfg.LogLevel}))
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	// A second signal kills the process at once.
	context.AfterFunc(ctx, stop)
	log.InfoContext(ctx, "starting", "version", buildinfo.Version, "config", cfg)
	a, err := build(ctx, cfg, log)
	if err != nil {
		return err
	}
	return a.run(ctx)
}
