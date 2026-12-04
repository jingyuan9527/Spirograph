// Package mcpserver 暴露万花尺齿轮设计工具，供外部 AI 客户端调用。
// 工具只负责 schema、校验、补全、分享链接与 SVG 自检，不调用任何 LLM。
package mcpserver

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"spirograph/internal/gear"
	"spirograph/internal/share"
)

const Version = "1.0.0"

// Server 包装 MCP 服务与预设库。
type Server struct {
	MCP      *mcp.Server
	presets  []gear.Config
	baseURL  string
	logger   *slog.Logger
}

// New 创建并注册全部工具、资源与提示词。
func New(presets []gear.Config, baseURL string, logger *slog.Logger) *Server {
	if logger == nil {
		logger = slog.Default()
	}
	s := &Server{presets: presets, baseURL: baseURL, logger: logger}
	srv := mcp.NewServer(&mcp.Implementation{
		Name:       "spirograph-gear",
		Title:      "万花尺齿轮设计器",
		Version:    Version,
		WebsiteURL: strings.TrimRight(baseURL, "/"),
	}, &mcp.ServerOptions{
		Instructions: "用 get_schema 了解配置格式，用 list_presets 参考既有参数，用 validate_gear 自检，最后用 build_share_link 生成可在万花尺应用中预览的链接。创意由你负责，工具只做校验与组装。",
		Logger:       logger,
	})

	mcp.AddTool(srv, &mcp.Tool{
		Name:        "get_schema",
		Description: "返回齿轮配置 JSON Schema、数学约束、公式、分类枚举与两条示例。设计前先阅读。",
	}, s.getSchema)
	mcp.AddTool(srv, &mcp.Tool{
		Name:        "list_presets",
		Description: "列出内置预设齿轮，可按模式、分类、标签与花瓣数筛选，用于参考或二次创作。",
	}, s.listPresets)
	mcp.AddTool(srv, &mcp.Tool{
		Name:        "validate_gear",
		Description: "校验齿轮参数（数学规则、样式范围、重复检测），返回规范化配置与派生量（花瓣数、采样数、闭合区间、包围盒）。",
	}, s.validateGear)
	mcp.AddTool(srv, &mcp.Tool{
		Name:        "build_gear",
		Description: "由齿数与笔孔组装完整齿轮配置：补全 id、默认颜色/线宽/速度、source=ai。参数非法时返回错误码。",
	}, s.buildGear)
	mcp.AddTool(srv, &mcp.Tool{
		Name:        "build_share_link",
		Description: "校验后生成万花尺分享链接（#g=base64url），用户打开即可预览并保存。",
	}, s.buildShareLink)
	mcp.AddTool(srv, &mcp.Tool{
		Name:        "render_svg",
		Description: "渲染完整曲线 SVG（不含齿轮与导轨），供 AI 自检图案效果。",
	}, s.renderSVG)

	srv.AddResource(&mcp.Resource{
		URI:         "spirograph://schema",
		Name:        "gear-schema",
		Title:       "万花尺齿轮 Schema",
		Description: "齿轮配置字段、约束与公式的 JSON 说明。",
		MIMEType:    "application/json",
	}, func(_ context.Context, req *mcp.ReadResourceRequest) (*mcp.ReadResourceResult, error) {
		doc, err := s.schemaDocJSON()
		if err != nil {
			return nil, err
		}
		return &mcp.ReadResourceResult{Contents: []*mcp.ResourceContents{{
			URI: req.Params.URI, MIMEType: "application/json", Text: doc,
		}}}, nil
	})

	srv.AddPrompt(&mcp.Prompt{
		Name:        "design_gear",
		Title:       "设计一个万花尺齿轮",
		Description: "按用户描述设计齿轮参数，并生成可预览的分享链接。",
		Arguments: []*mcp.PromptArgument{
			{Name: "request", Description: "自然语言描述，如“12 瓣、密集、青色的玫瑰”", Required: true},
		},
	}, func(_ context.Context, req *mcp.GetPromptRequest) (*mcp.GetPromptResult, error) {
		reqText := strings.TrimSpace(req.Params.Arguments["request"])
		text := "你是万花尺齿轮设计师。先调用 get_schema 阅读约束，可参考 list_presets。" +
			"根据用户描述自行创造别致且合法的齿数与笔孔参数，调用 validate_gear 自检，" +
			"必要时调整，再用 build_gear 与 build_share_link 产出链接。只向用户展示最终链接、参数摘要与设计思路。\n\n用户描述：" + reqText
		return &mcp.GetPromptResult{
			Description: "万花尺齿轮设计",
			Messages:    []*mcp.PromptMessage{{Role: "user", Content: &mcp.TextContent{Text: text}}},
		}, nil
	})

	s.MCP = srv
	return s
}

type getSchemaInput struct{}

// SchemaOutput get_schema 的结构化输出。
type SchemaOutput struct {
	SchemaVersion int            `json:"schemaVersion" jsonschema:"当前 schema 版本"`
	Schema        map[string]any `json:"schema" jsonschema:"GearConfig JSON Schema"`
	Constraints   []string       `json:"constraints" jsonschema:"必须满足的数学与范围约束"`
	Formulas      map[string]string `json:"formulas" jsonschema:"轨迹与花瓣数公式"`
	Categories    []CategoryInfo `json:"categories" jsonschema:"预设分类枚举"`
	Examples      []gear.Config  `json:"examples" jsonschema:"两条合法示例"`
}

// CategoryInfo 分类展示信息。
type CategoryInfo struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

func (s *Server) getSchema(context.Context, *mcp.CallToolRequest, getSchemaInput) (*mcp.CallToolResult, SchemaOutput, error) {
	start := time.Now()
	out := SchemaOutput{
		SchemaVersion: 1,
		Schema:        gearSchema(),
		Constraints:   constraints(),
		Formulas: map[string]string{
			"inner": "x=(R-r)cos t + d cos((R-r)/r t); y=(R-r)sin t - d sin((R-r)/r t)",
			"outer": "x=(R+r)cos t - d cos((R+r)/r t); y=(R+r)sin t - d sin((R+r)/r t)",
			"lobes": "inner: R/gcd(R,r); outer: (R+r)/gcd(R,r)",
			"closure": "t in [0, 2π·r/gcd(R,r)]; d = holeRatio·r",
		},
		Examples: s.presets[:min(2, len(s.presets))],
	}
	for id, label := range gear.CategoryLabel {
		out.Categories = append(out.Categories, CategoryInfo{ID: string(id), Label: label})
	}
	s.logger.Info("mcp_tool", "tool", "get_schema", "ms", time.Since(start).Milliseconds())
	return nil, out, nil
}

type listPresetsInput struct {
	Mode      gear.Mode     `json:"mode,omitempty" jsonschema:"可选：inner 或 outer"`
	Category  gear.Category `json:"category,omitempty" jsonschema:"可选：rose/star/snowflake/geometry/dense/minimal"`
	MinLobes  int           `json:"minLobes,omitempty" jsonschema:"可选：最小花瓣数"`
	MaxLobes  int           `json:"maxLobes,omitempty" jsonschema:"可选：最大花瓣数"`
	Tag       string        `json:"tag,omitempty" jsonschema:"可选：标签过滤"`
	Limit     int           `json:"limit,omitempty" jsonschema:"最多返回条数，默认 60"`
}

// ListPresetsOutput list_presets 输出。
type ListPresetsOutput struct {
	Count   int           `json:"count"`
	Presets []gear.Config `json:"presets"`
}

func (s *Server) listPresets(_ context.Context, _ *mcp.CallToolRequest, in listPresetsInput) (*mcp.CallToolResult, ListPresetsOutput, error) {
	limit := in.Limit
	if limit <= 0 || limit > 80 {
		limit = 60
	}
	items := make([]gear.Config, 0, limit)
	for _, p := range s.presets {
		if in.Mode != "" && p.Mode != in.Mode {
			continue
		}
		if in.Category != "" && p.Meta != nil && p.Meta.Category != in.Category {
			continue
		}
		lobes := gear.Lobes(p)
		if in.MinLobes > 0 && lobes < in.MinLobes {
			continue
		}
		if in.MaxLobes > 0 && lobes > in.MaxLobes {
			continue
		}
		if in.Tag != "" && !hasTag(p, in.Tag) {
			continue
		}
		items = append(items, p)
		if len(items) >= limit {
			break
		}
	}
	return nil, ListPresetsOutput{Count: len(items), Presets: items}, nil
}

func hasTag(c gear.Config, tag string) bool {
	if c.Meta == nil {
		return false
	}
	for _, t := range c.Meta.Tags {
		if strings.EqualFold(t, tag) {
			return true
		}
	}
	return false
}

type validateGearInput struct {
	Gear gear.Config `json:"gear" jsonschema:"待校验的齿轮配置"`
}

// ValidationOutput validate_gear / build_gear 输出。
type ValidationOutput struct {
	Valid       bool         `json:"valid"`
	Errors      []gear.Issue `json:"errors"`
	Warnings    []gear.Issue `json:"warnings"`
	Normalized  *gear.Config `json:"normalized,omitempty"`
	Derived     *gear.Derived `json:"derived,omitempty"`
	Signature   string       `json:"signature,omitempty"`
	DuplicateOf string       `json:"duplicateOf,omitempty"`
}

func (s *Server) validateGear(_ context.Context, _ *mcp.CallToolRequest, in validateGearInput) (*mcp.CallToolResult, ValidationOutput, error) {
	start := time.Now()
	out := s.validate(in.Gear)
	s.logger.Info("mcp_tool", "tool", "validate_gear", "valid", out.Valid, "ms", time.Since(start).Milliseconds())
	if len(out.Errors) > 0 {
		s.logger.Info("mcp_validation_failed", "codes", codes(out.Errors))
	}
	return nil, out, nil
}

func (s *Server) validate(cfg gear.Config) ValidationOutput {
	normalized := gear.Normalize(cfg)
	issues := gear.Validate(normalized)
	idx := 0
	if normalized.Defaults != nil && normalized.Defaults.HoleIndex != nil {
		idx = *normalized.Defaults.HoleIndex
	}
	out := ValidationOutput{
		Valid:      len(issues) == 0,
		Errors:     issuesOrEmpty(issues),
		Warnings:   []gear.Issue{},
		Normalized: &normalized,
		Signature:  gear.Signature(normalized, idx),
	}
	if len(issues) == 0 {
		d := gear.Derive(normalized, idx)
		out.Derived = &d
		if dup, ok := gear.FindDuplicate(normalized, idx, s.presets); ok {
			out.DuplicateOf = dup.ID
			out.Warnings = append(out.Warnings, gear.Issue{
				Code:    gear.CodeDuplicate,
				Field:   "teeth",
				Message: fmt.Sprintf("与预设 %s 图案签名相同，效果会高度相似", dup.Name),
			})
		}
	}
	return out
}

type buildGearInput struct {
	Mode         gear.Mode      `json:"mode" jsonschema:"inner 或 outer"`
	BaseTeeth    int            `json:"baseTeeth" jsonschema:"基准齿数 12-240"`
	RollingTeeth int            `json:"rollingTeeth" jsonschema:"滚动齿数 4-240"`
	PenHoles     []float64      `json:"penHoles" jsonschema:"笔孔比例数组 1-6 个，0.08-0.96"`
	Defaults     *gear.Defaults `json:"defaults,omitempty" jsonschema:"可选外观默认值"`
	Name         string         `json:"name,omitempty" jsonschema:"中文名称"`
	Description  string         `json:"description,omitempty" jsonschema:"设计说明"`
	Tags         []string       `json:"tags,omitempty" jsonschema:"标签"`
	Category     gear.Category  `json:"category,omitempty" jsonschema:"可选分类"`
}

// BuildGearOutput build_gear 输出。
type BuildGearOutput struct {
	Valid    bool         `json:"valid"`
	Errors   []gear.Issue `json:"errors"`
	Gear     gear.Config  `json:"gear"`
	Derived  *gear.Derived `json:"derived,omitempty"`
	Signature string      `json:"signature,omitempty"`
}

func (s *Server) buildGear(_ context.Context, _ *mcp.CallToolRequest, in buildGearInput) (*mcp.CallToolResult, BuildGearOutput, error) {
	cfg := gear.Config{
		SchemaVersion: 1,
		ID:            "ai-" + randomHex(16),
		Name:          strings.TrimSpace(in.Name),
		Mode:          in.Mode,
		BaseTeeth:     in.BaseTeeth,
		RollingTeeth:  in.RollingTeeth,
		PenHoles:      in.PenHoles,
		Defaults:      in.Defaults,
		Meta: &gear.Meta{
			Description: strings.TrimSpace(in.Description),
			Tags:        in.Tags,
			Category:    in.Category,
			Source:      "ai",
			CreatedAt:   time.Now().UTC().Format(time.RFC3339),
		},
	}
	cfg = gear.Normalize(cfg)
	issues := gear.Validate(cfg)
	out := BuildGearOutput{Valid: len(issues) == 0, Errors: issuesOrEmpty(issues), Gear: cfg}
	idx := 0
	if cfg.Defaults != nil && cfg.Defaults.HoleIndex != nil {
		idx = *cfg.Defaults.HoleIndex
	}
	out.Signature = gear.Signature(cfg, idx)
	if out.Valid {
		d := gear.Derive(cfg, idx)
		out.Derived = &d
	}
	s.logger.Info("mcp_tool", "tool", "build_gear", "valid", out.Valid, "mode", string(cfg.Mode), "lobes", gear.Lobes(cfg))
	return nil, out, nil
}

type buildShareLinkInput struct {
	Gear gear.Config `json:"gear" jsonschema:"已经过校验的完整齿轮配置"`
}

// BuildShareLinkOutput build_share_link 输出。
type BuildShareLinkOutput struct {
	Valid   bool         `json:"valid"`
	Errors  []gear.Issue `json:"errors"`
	URL     string       `json:"url,omitempty"`
	Encoded string       `json:"encoded,omitempty"`
	Gear    gear.Config  `json:"gear"`
	Derived *gear.Derived `json:"derived,omitempty"`
}

func (s *Server) buildShareLink(_ context.Context, _ *mcp.CallToolRequest, in buildShareLinkInput) (*mcp.CallToolResult, BuildShareLinkOutput, error) {
	cfg := gear.Normalize(in.Gear)
	issues := gear.Validate(cfg)
	out := BuildShareLinkOutput{Valid: len(issues) == 0, Errors: issuesOrEmpty(issues), Gear: cfg}
	idx := 0
	if cfg.Defaults != nil && cfg.Defaults.HoleIndex != nil {
		idx = *cfg.Defaults.HoleIndex
	}
	if out.Valid {
		enc, err := share.Encode(cfg)
		if err != nil {
			out.Valid = false
			out.Errors = append(out.Errors, gear.Issue{Code: gear.CodeSchema, Message: "分享编码失败"})
			s.logger.Error("share_encode_failed", "error", err)
		} else {
			out.Encoded = enc
			out.URL = share.BuildURL(s.baseURL, enc)
			d := gear.Derive(cfg, idx)
			out.Derived = &d
		}
	}
	s.logger.Info("mcp_tool", "tool", "build_share_link", "valid", out.Valid, "hasUrl", out.URL != "")
	return nil, out, nil
}

type renderSVGInput struct {
	Gear       gear.Config `json:"gear" jsonschema:"完整齿轮配置"`
	HoleIndex  *int        `json:"holeIndex,omitempty" jsonschema:"可选笔孔索引，默认取 defaults.holeIndex"`
	Color      string      `json:"color,omitempty" jsonschema:"可选描边颜色 #RRGGBB"`
	LineWidth  float64     `json:"lineWidth,omitempty" jsonschema:"可选线宽 0.5-6"`
	Background string      `json:"background,omitempty" jsonschema:"transparent / dark / white / #RRGGBB"`
}

// RenderSVGOutput render_svg 输出。
type RenderSVGOutput struct {
	Valid  bool         `json:"valid"`
	Errors []gear.Issue `json:"errors"`
	SVG    string       `json:"svg,omitempty"`
	Width  int          `json:"width,omitempty"`
	Height int          `json:"height,omitempty"`
}

func (s *Server) renderSVG(_ context.Context, _ *mcp.CallToolRequest, in renderSVGInput) (*mcp.CallToolResult, RenderSVGOutput, error) {
	start := time.Now()
	cfg := gear.Normalize(in.Gear)
	issues := gear.Validate(cfg)
	if len(issues) > 0 {
		return nil, RenderSVGOutput{Valid: false, Errors: issuesOrEmpty(issues)}, nil
	}
	idx := 0
	if cfg.Defaults != nil && cfg.Defaults.HoleIndex != nil {
		idx = *cfg.Defaults.HoleIndex
	}
	if in.HoleIndex != nil {
		idx = *in.HoleIndex
	}
	color := in.Color
	if color == "" && cfg.Defaults != nil {
		color = cfg.Defaults.Color
	}
	lineWidth := in.LineWidth
	if lineWidth == 0 && cfg.Defaults != nil {
		lineWidth = cfg.Defaults.LineWidth
	}
	svg, w, h, err := gear.RenderSVG(cfg, idx, gear.SVGOptions{
		Color: color, LineWidth: lineWidth, Background: in.Background,
	})
	if err != nil {
		s.logger.Error("render_svg_failed", "error", err)
		return nil, RenderSVGOutput{Valid: false, Errors: []gear.Issue{{Code: gear.CodeSchema, Message: err.Error()}}}, nil
	}
	s.logger.Info("mcp_tool", "tool", "render_svg", "ms", time.Since(start).Milliseconds(), "bytes", len(svg))
	return nil, RenderSVGOutput{Valid: true, SVG: svg, Width: w, Height: h, Errors: []gear.Issue{}}, nil
}

func issuesOrEmpty(issues []gear.Issue) []gear.Issue {
	if issues == nil {
		return []gear.Issue{}
	}
	return issues
}

func codes(issues []gear.Issue) []string {
	out := make([]string, 0, len(issues))
	for _, i := range issues {
		out = append(out, i.Code)
	}
	return out
}

func randomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "fallback"
	}
	return hex.EncodeToString(b)
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func gearSchema() map[string]any {
	return map[string]any{
		"$schema": "https://json-schema.org/draft/2020-12/schema",
		"title":   "GearConfig",
		"type":    "object",
		"required": []string{"schemaVersion", "id", "name", "mode", "baseTeeth", "rollingTeeth", "penHoles"},
		"properties": map[string]any{
			"schemaVersion": map[string]any{"const": 1},
			"id":            map[string]any{"type": "string"},
			"name":          map[string]any{"type": "string", "maxLength": 40},
			"mode":          map[string]any{"enum": []string{"inner", "outer"}},
			"baseTeeth":     map[string]any{"type": "integer", "minimum": 12, "maximum": 240},
			"rollingTeeth":  map[string]any{"type": "integer", "minimum": 4, "maximum": 240},
			"penHoles": map[string]any{
				"type": "array", "minItems": 1, "maxItems": 6,
				"items": map[string]any{"type": "number", "minimum": 0.08, "maximum": 0.96},
			},
			"defaults": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"holeIndex": map[string]any{"type": "integer", "minimum": 0},
					"color":     map[string]any{"type": "string", "pattern": "^#[0-9a-fA-F]{6}$"},
					"lineWidth": map[string]any{"type": "number", "minimum": 0.5, "maximum": 6},
					"speed":     map[string]any{"type": "number", "minimum": 0.25, "maximum": 8},
				},
			},
			"meta": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"description": map[string]any{"type": "string"},
					"tags":        map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
					"category":    map[string]any{"enum": []string{"rose", "star", "snowflake", "geometry", "dense", "minimal"}},
					"source":      map[string]any{"enum": []string{"builtin", "user", "ai"}},
					"createdAt":   map[string]any{"type": "string"},
				},
			},
		},
	}
}

func constraints() []string {
	return []string{
		"齿数为整数：baseTeeth 12–240，rollingTeeth 4–240；内切必须 rollingTeeth < baseTeeth；外切 rollingTeeth ≥ 4。",
		"花瓣数 = 内切 base/gcd，外切 (base+rolling)/gcd，必须落在 3–80。",
		"笔孔 penHoles 为相对滚动半径的比例，1–6 个，每个 0.08–0.96；defaults.holeIndex 必须指向有效孔。",
		"内切近圆退化：当 (base-rolling)/rolling > 30 时拒绝。",
		"去重签名 = 模式 + 约分齿比 + 笔孔比例（两位小数）；与预设重复只会给出警告。",
		"样式范围：颜色 #RRGGBB，线宽 0.5–6，速度 0.25–8。",
	}
}

func (s *Server) schemaDocJSON() (string, error) {
	examples := s.presets
	if len(examples) > 2 {
		examples = examples[:2]
	}
	doc := map[string]any{
		"schema":      gearSchema(),
		"constraints": constraints(),
		"formulas": map[string]string{
			"inner":   "x=(R-r)cos t + d cos((R-r)/r t); y=(R-r)sin t - d sin((R-r)/r t)",
			"outer":   "x=(R+r)cos t - d cos((R+r)/r t); y=(R+r)sin t - d sin((R+r)/r t)",
			"lobes":   "inner: R/gcd(R,r); outer: (R+r)/gcd(R,r)",
			"closure": "t in [0, 2π·r/gcd(R,r)]; d = holeRatio·r",
		},
		"categories": gear.CategoryLabel,
		"examples":   examples,
	}
	raw, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		return "", err
	}
	return string(raw), nil
}