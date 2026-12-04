package main

import (
	"context"
	"errors"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	sdk "spirograph"
	"spirograph/internal/gear"
	"spirograph/internal/httpapi"
	"spirograph/internal/logging"
	"spirograph/internal/mcp"
)

const version = "1.0.0"

func main() {
	logger := logging.New(env("LOG_LEVEL", "info"))

	presets, err := gear.LoadPresets(sdk.GearsFS, "shared/gears/*.json")
	if err != nil {
		logger.Error("load_presets_failed", "error", err)
		os.Exit(1)
	}
	logger.Info("presets_loaded", "count", len(presets))

	baseURL := env("APP_BASE_URL", "http://localhost:8080")
	mcpSrv := mcpserver.New(presets, baseURL, logger)
	mcpHandler := mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server {
		return mcpSrv.MCP
	}, nil)

	handler := httpapi.NewHandler(httpapi.Options{
		Dist:       sdk.DistFS,
		Presets:    presets,
		Version:    version,
		Logger:     logger,
		MCPHandler: mcpHandler,
	})

	port := env("PORT", "8080")
	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}
	logger.Info("server_start", "port", port, "baseURL", baseURL, "version", version)

	done := make(chan os.Signal, 1)
	signal.Notify(done, os.Interrupt, syscall.SIGTERM)
	go func() {
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Error("server_failed", "error", err)
			os.Exit(1)
		}
	}()

	<-done
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		logger.Error("server_shutdown_failed", "error", err)
	}
	logger.Info("server_stopped")
}

func env(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}