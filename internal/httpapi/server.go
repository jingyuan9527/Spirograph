// Package httpapi 负责路由、静态托管与通用中间件。
package httpapi

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"runtime/debug"
	"strings"
	"time"

	"spirograph/internal/gear"
	"spirograph/internal/logging"
)

// Options 构建 HTTP 处理器所需依赖。
type Options struct {
	Dist       fs.FS
	Presets    []gear.Config
	Version    string
	Logger     *slog.Logger
	MCPHandler http.Handler
}

// NewHandler 组装完整路由。
func NewHandler(opts Options) http.Handler {
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"status":  "ok",
			"version": opts.Version,
			"presets": len(opts.Presets),
			"mcp":     map[string]string{"path": "/mcp"},
		})
	})
	if opts.MCPHandler != nil {
		mux.Handle("/mcp", opts.MCPHandler)
	}
	mux.Handle("/", staticHandler(opts.Dist, logger))

	return recoverer(logger, requestIDMiddleware(logger, mux))
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func staticHandler(dist fs.FS, logger *slog.Logger) http.Handler {
	var sub fs.FS
	if dist != nil {
		if s, err := fs.Sub(dist, "web/dist"); err == nil {
			sub = s
		}
	}
	fileServer := http.FileServer(http.FS(sub))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if sub == nil {
			http.Error(w, "前端产物未构建，请先执行 npm run build", http.StatusServiceUnavailable)
			return
		}
		path := strings.TrimPrefix(r.URL.Path, "/")
		if path == "" {
			path = "index.html"
		}
		if f, err := sub.Open(path); err == nil {
			_ = f.Close()
			if strings.HasSuffix(path, "index.html") {
				w.Header().Set("Cache-Control", "no-cache")
			}
			fileServer.ServeHTTP(w, r)
			return
		}
		if strings.Contains(path, ".") {
			http.NotFound(w, r)
			return
		}
		if _, err := fs.Stat(sub, "index.html"); err != nil {
			logger.Warn("前端 index.html 缺失", "path", r.URL.Path)
			http.Error(w, "前端产物未构建，请先执行 npm run build", http.StatusServiceUnavailable)
			return
		}
		cloned := r.Clone(r.Context())
		cloned.URL.Path = "/"
		w.Header().Set("Cache-Control", "no-cache")
		fileServer.ServeHTTP(w, cloned)
	})
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (s *statusRecorder) WriteHeader(code int) {
	s.status = code
	s.ResponseWriter.WriteHeader(code)
}

func requestIDMiddleware(logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := strings.TrimSpace(r.Header.Get("X-Request-Id"))
		if id == "" {
			id = logging.NewRequestID()
		}
		w.Header().Set("X-Request-Id", id)
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		start := time.Now()
		next.ServeHTTP(rec, r.WithContext(logging.WithRequestID(r.Context(), id)))
		logger.Info("http",
			"requestId", id,
			"method", r.Method,
			"path", r.URL.Path,
			"status", rec.status,
			"ms", time.Since(start).Milliseconds(),
		)
	})
}

func recoverer(logger *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil {
				logger.Error("panic",
					"requestId", logging.RequestID(r.Context()),
					"path", r.URL.Path,
					"error", fmt.Sprintf("%v", v),
					"stack", string(debug.Stack()),
				)
				http.Error(w, "internal server error", http.StatusInternalServerError)
			}
		}()
		next.ServeHTTP(w, r)
	})
}