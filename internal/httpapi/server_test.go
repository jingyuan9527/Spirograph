package httpapi

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"

	"spirograph/internal/gear"
)

func testHandler() http.Handler {
	dist := fstest.MapFS{
		"web/dist/index.html": &fstest.MapFile{Data: []byte("<html>app</html>")},
		"web/dist/assets/app.js": &fstest.MapFile{Data: []byte("console.log(1)")},
	}
	mcpHandler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"ok":true}`)
	})
	return NewHandler(Options{
		Dist:       dist,
		Presets:    []gear.Config{{ID: "p1"}},
		Version:    "test",
		Logger:     slog.New(slog.NewTextHandler(io.Discard, nil)),
		MCPHandler: mcpHandler,
	})
}

func TestHealth(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	rec := httptest.NewRecorder()
	testHandler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status=%d", rec.Code)
	}
	if rec.Header().Get("X-Request-Id") == "" {
		t.Fatal("缺少 X-Request-Id")
	}
	var body struct {
		Status  string `json:"status"`
		Presets int    `json:"presets"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("解析 health 失败: %v", err)
	}
	if body.Status != "ok" || body.Presets != 1 {
		t.Fatalf("health 内容异常: %+v", body)
	}
}

func TestSPAFallbackAndAsset(t *testing.T) {
	handler := testHandler()

	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/some/deep/route", nil))
	if rec.Code != http.StatusOK || rec.Body.String() != "<html>app</html>" {
		t.Fatalf("SPA 回退失败: %d %q", rec.Code, rec.Body.String())
	}

	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/assets/app.js", nil))
	if rec.Code != http.StatusOK || rec.Body.String() != "console.log(1)" {
		t.Fatalf("静态资源失败: %d %q", rec.Code, rec.Body.String())
	}

	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/missing.js", nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("缺失资源应 404, 实际 %d", rec.Code)
	}
}

func TestMCPMount(t *testing.T) {
	rec := httptest.NewRecorder()
	testHandler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/mcp", nil))
	if rec.Code != http.StatusOK || rec.Body.String() != `{"ok":true}` {
		t.Fatalf("/mcp 未挂载: %d %q", rec.Code, rec.Body.String())
	}
}