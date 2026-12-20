package main

import (
	"context"
	"io"
	"log"
	"os"
	"os/signal"
	"surn/internal/monitor"
	"syscall"

	"surn/internal/cli"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	log.SetOutput(io.MultiWriter(os.Stderr, &monitor.System))
	code := cli.Run(ctx, os.Args[1:], os.Getenv, os.Stdin, os.Stdout, os.Stderr)
	stop()
	os.Exit(code)
}
