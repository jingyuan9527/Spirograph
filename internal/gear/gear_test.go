package gear

import (
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"testing"
)

type validationCase struct {
	Name   string `json:"name"`
	Config Config `json:"config"`
	Expect struct {
		Valid bool     `json:"valid"`
		Codes []string `json:"codes"`
	} `json:"expect"`
}

func TestValidationFixtures(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "shared", "validation-cases.json"))
	if err != nil {
		t.Fatalf("读取校验夹具失败: %v", err)
	}
	var fixture struct {
		Cases []validationCase `json:"cases"`
	}
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatalf("解析校验夹具失败: %v", err)
	}
	if len(fixture.Cases) == 0 {
		t.Fatal("校验夹具为空")
	}
	for _, tc := range fixture.Cases {
		t.Run(tc.Name, func(t *testing.T) {
			issues := Validate(Normalize(tc.Config))
			valid := len(issues) == 0
			if valid != tc.Expect.Valid {
				t.Fatalf("valid=%v, 期望 %v, issues=%+v", valid, tc.Expect.Valid, issues)
			}
			got := make(map[string]bool, len(issues))
			for _, iss := range issues {
				got[iss.Code] = true
			}
			for _, code := range tc.Expect.Codes {
				if !got[code] {
					t.Fatalf("缺少错误码 %s, 实际 %v", code, got)
				}
			}
		})
	}
}

func TestRenderFixtures(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "shared", "render-cases.json"))
	if err != nil {
		t.Fatalf("读取几何夹具失败: %v", err)
	}
	var fixture struct {
		Cases []struct {
			Name      string `json:"name"`
			Config    Config `json:"config"`
			HoleIndex int    `json:"holeIndex"`
			Expect    struct {
				Lobes       int     `json:"lobes"`
				SampleCount int     `json:"sampleCount"`
				TEnd        float64 `json:"tEnd"`
				BBox        BBox    `json:"bbox"`
			} `json:"expect"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatalf("解析几何夹具失败: %v", err)
	}
	for _, tc := range fixture.Cases {
		t.Run(tc.Name, func(t *testing.T) {
			d := Derive(Tc(tc.Config), tc.HoleIndex)
			if d.Lobes != tc.Expect.Lobes {
				t.Fatalf("lobes=%d, 期望 %d", d.Lobes, tc.Expect.Lobes)
			}
			if d.SampleCount != tc.Expect.SampleCount {
				t.Fatalf("sampleCount=%d, 期望 %d", d.SampleCount, tc.Expect.SampleCount)
			}
			if math.Abs(d.TEnd-tc.Expect.TEnd) > 1e-6 {
				t.Fatalf("tEnd=%v, 期望 %v", d.TEnd, tc.Expect.TEnd)
			}
			checkBBox(t, d.BBox, tc.Expect.BBox)
		})
	}
}

func Tc(c Config) Config { return Normalize(c) }

func checkBBox(t *testing.T, got, want BBox) {
	t.Helper()
	const tol = 0.5
	fields := []struct {
		name     string
		got, want float64
	}{
		{"minX", got.MinX, want.MinX},
		{"minY", got.MinY, want.MinY},
		{"maxX", got.MaxX, want.MaxX},
		{"maxY", got.MaxY, want.MaxY},
	}
	for _, f := range fields {
		if math.Abs(f.got-f.want) > tol {
			t.Fatalf("%s=%v, 期望 %v", f.name, f.got, f.want)
		}
	}
}

func TestLoadPresets(t *testing.T) {
	presets, err := LoadPresets(os.DirFS(filepath.Join("..", "..", "shared")), "gears/*.json")
	if err != nil {
		t.Fatalf("加载预设失败: %v", err)
	}
	if len(presets) != 60 {
		t.Fatalf("预设数量=%d, 期望 60", len(presets))
	}
	perCategory := make(map[Category]int)
	seen := make(map[string]bool)
	for _, p := range presets {
		if p.Meta == nil || p.Meta.Category == "" {
			t.Fatalf("%s 缺少分类", p.Name)
		}
		perCategory[p.Meta.Category]++
		idx := 0
		if p.Defaults != nil && p.Defaults.HoleIndex != nil {
			idx = *p.Defaults.HoleIndex
		}
		sig := Signature(p, idx)
		if seen[sig] {
			t.Fatalf("签名重复: %s", sig)
		}
		seen[sig] = true
	}
	for _, c := range []Category{CategoryRose, CategoryStar, CategorySnowflake, CategoryGeometry, CategoryDense, CategoryMinimal} {
		if perCategory[c] != 10 {
			t.Fatalf("分类 %s 数量=%d, 期望 10", c, perCategory[c])
		}
	}
}

func TestRenderSVG(t *testing.T) {
	presets, err := LoadPresets(os.DirFS(filepath.Join("..", "..", "shared")), "gears/*.json")
	if err != nil {
		t.Fatalf("加载预设失败: %v", err)
	}
	svg, w, h, err := RenderSVG(presets[0], 0, SVGOptions{Color: "#22d3ee", LineWidth: 1.5, Background: "dark"})
	if err != nil {
		t.Fatalf("渲染 SVG 失败: %v", err)
	}
	if w <= 0 || h <= 0 {
		t.Fatalf("尺寸非法: %dx%d", w, h)
	}
	if len(svg) < 200 || svg[:4] != "<svg" {
		t.Fatalf("SVG 内容异常: %q", svg[:minInt(80, len(svg))])
	}
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}