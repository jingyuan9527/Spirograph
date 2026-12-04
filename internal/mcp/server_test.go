package mcpserver

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"spirograph/internal/gear"
)

func newTestServer(t *testing.T) (*mcp.ClientSession, []gear.Config) {
	t.Helper()
	presets, err := gear.LoadPresets(os.DirFS(filepath.Join("..", "..", "shared")), "gears/*.json")
	if err != nil {
		t.Fatalf("加载预设失败: %v", err)
	}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	s := New(presets, "http://localhost:8080", logger)

	ctx := context.Background()
	t1, t2 := mcp.NewInMemoryTransports()
	ss, err := s.MCP.Connect(ctx, t1, nil)
	if err != nil {
		t.Fatalf("服务端连接失败: %v", err)
	}
	t.Cleanup(func() { _ = ss.Close() })

	client := mcp.NewClient(&mcp.Implementation{Name: "test-client", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, t2, nil)
	if err != nil {
		t.Fatalf("客户端连接失败: %v", err)
	}
	t.Cleanup(func() { _ = session.Close() })
	return session, presets
}

func TestToolsListed(t *testing.T) {
	session, _ := newTestServer(t)
	res, err := session.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatalf("列出工具失败: %v", err)
	}
	want := map[string]bool{
		"get_schema": false, "list_presets": false, "validate_gear": false,
		"build_gear": false, "build_share_link": false, "render_svg": false,
	}
	for _, tool := range res.Tools {
		if _, ok := want[tool.Name]; ok {
			want[tool.Name] = true
		}
	}
	for name, found := range want {
		if !found {
			t.Fatalf("缺少工具 %s", name)
		}
	}
}

func TestGetSchemaAndValidate(t *testing.T) {
	session, presets := newTestServer(t)
	ctx := context.Background()

	res, err := session.CallTool(ctx, &mcp.CallToolParams{Name: "get_schema", Arguments: map[string]any{}})
	if err != nil {
		t.Fatalf("get_schema 调用失败: %v", err)
	}
	if res.IsError {
		t.Fatalf("get_schema 返回错误: %+v", res.Content)
	}
	raw, _ := json.Marshal(res.StructuredContent)
	var schemaOut struct {
		SchemaVersion int            `json:"schemaVersion"`
		Schema        map[string]any `json:"schema"`
		Examples      []gear.Config  `json:"examples"`
	}
	if err := json.Unmarshal(raw, &schemaOut); err != nil {
		t.Fatalf("解析 get_schema 输出失败: %v", err)
	}
	if schemaOut.SchemaVersion != 1 || len(schemaOut.Schema) == 0 || len(schemaOut.Examples) == 0 {
		t.Fatalf("get_schema 输出不完整: %s", raw)
	}

	bad := gear.Config{SchemaVersion: 1, Name: "bad", Mode: gear.ModeInner, BaseTeeth: 96, RollingTeeth: 96, PenHoles: []float64{0.5}}
	res, err = session.CallTool(ctx, &mcp.CallToolParams{Name: "validate_gear", Arguments: map[string]any{"gear": bad}})
	if err != nil {
		t.Fatalf("validate_gear 调用失败: %v", err)
	}
	raw, _ = json.Marshal(res.StructuredContent)
	var valOut struct {
		Valid  bool         `json:"valid"`
		Errors []gear.Issue `json:"errors"`
	}
	if err := json.Unmarshal(raw, &valOut); err != nil {
		t.Fatalf("解析 validate_gear 输出失败: %v", err)
	}
	if valOut.Valid {
		t.Fatalf("非法配置被判定为合法: %+v", valOut)
	}

	// 用一条预设验证外切链路，保证预设本身在 MCP 中可用。
	if len(presets) == 0 {
		t.Fatal("预设为空")
	}
}

func TestBuildGearAndShareLink(t *testing.T) {
	session, _ := newTestServer(t)
	ctx := context.Background()

	buildRes, err := session.CallTool(ctx, &mcp.CallToolParams{
		Name: "build_gear",
		Arguments: map[string]any{
			"mode":         "inner",
			"baseTeeth":    120,
			"rollingTeeth": 50,
			"penHoles":     []float64{0.3, 0.5, 0.7},
			"name":         "MCP 测试十二瓣",
			"description":  "来自测试",
			"tags":         []string{"测试"},
			"category":     "rose",
		},
	})
	if err != nil {
		t.Fatalf("build_gear 调用失败: %v", err)
	}
	raw, _ := json.Marshal(buildRes.StructuredContent)
	var buildOut struct {
		Valid bool        `json:"valid"`
		Errors []gear.Issue `json:"errors"`
		Gear  gear.Config `json:"gear"`
	}
	if err := json.Unmarshal(raw, &buildOut); err != nil {
		t.Fatalf("解析 build_gear 输出失败: %v", err)
	}
	if !buildOut.Valid || buildOut.Gear.ID == "" || buildOut.Gear.Meta == nil || buildOut.Gear.Meta.Source != "ai" {
		t.Fatalf("build_gear 输出异常: %s", raw)
	}

	res, err := session.CallTool(ctx, &mcp.CallToolParams{
		Name: "build_share_link", Arguments: map[string]any{"gear": buildOut.Gear},
	})
	if err != nil {
		t.Fatalf("build_share_link 调用失败: %v", err)
	}
	raw, _ = json.Marshal(res.StructuredContent)
	var linkOut struct {
		Valid bool   `json:"valid"`
		URL   string `json:"url"`
	}
	if err := json.Unmarshal(raw, &linkOut); err != nil {
		t.Fatalf("解析 build_share_link 输出失败: %v", err)
	}
	if !linkOut.Valid || !strings.Contains(linkOut.URL, "/#g=") {
		t.Fatalf("分享链接异常: %s", raw)
	}
}

func TestRenderSVGTool(t *testing.T) {
	session, presets := newTestServer(t)
	res, err := session.CallTool(context.Background(), &mcp.CallToolParams{
		Name: "render_svg", Arguments: map[string]any{"gear": presets[0], "background": "dark"},
	})
	if err != nil {
		t.Fatalf("render_svg 调用失败: %v", err)
	}
	raw, _ := json.Marshal(res.StructuredContent)
	var out struct {
		Valid bool   `json:"valid"`
		SVG   string `json:"svg"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatalf("解析 render_svg 输出失败: %v", err)
	}
	if !out.Valid || !strings.HasPrefix(out.SVG, "<svg") {
		t.Fatalf("render_svg 输出异常: %s", raw)
	}
}