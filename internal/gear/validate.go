package gear

import (
	"fmt"
	"math"
	"regexp"
	"strings"
)

// 错误码：与 web/src/lib/validate.ts 保持一致。
const (
	CodeSchema      = "E_SCHEMA"
	CodeTeethRange  = "E_TEETH_RANGE"
	CodeModeRatio   = "E_MODE_RATIO"
	CodeLobesRange  = "E_LOBES_RANGE"
	CodeHoleRange   = "E_HOLE_RANGE"
	CodeNearCircle  = "E_NEAR_CIRCLE"
	CodeDuplicate   = "E_DUPLICATE"
	CodeStyleRange  = "E_STYLE_RANGE"
	CodeCategory    = "E_CATEGORY"
	CodePenholesNil = "E_PENHOLES_EMPTY"
)

var colorRe = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// Normalize 填充可选字段，保证下游拿到完整配置。
func Normalize(c Config) Config {
	if c.SchemaVersion == 0 {
		c.SchemaVersion = 1
	}
	c.Name = strings.TrimSpace(c.Name)
	if c.Name == "" {
		c.Name = "未命名齿轮"
	}
	if c.Defaults == nil {
		c.Defaults = &Defaults{}
	}
	if c.Defaults.HoleIndex == nil {
		idx := 0
		c.Defaults.HoleIndex = &idx
	}
	if c.Defaults.Color == "" {
		c.Defaults.Color = "#22d3ee"
	}
	if c.Defaults.LineWidth == 0 {
		c.Defaults.LineWidth = 1.5
	}
	if c.Defaults.Speed == 0 {
		c.Defaults.Speed = 1
	}
	if c.Meta == nil {
		c.Meta = &Meta{}
	}
	if c.Meta.Source == "" {
		c.Meta.Source = "user"
	}
	return c
}

// Validate 校验硬性规则。返回空切片表示合法。
func Validate(c Config) []Issue {
	var issues []Issue
	add := func(code, field, msg string) {
		issues = append(issues, Issue{Code: code, Field: field, Message: msg})
	}

	if c.SchemaVersion != 0 && c.SchemaVersion != 1 {
		add(CodeSchema, "schemaVersion", fmt.Sprintf("不支持的 schemaVersion: %d", c.SchemaVersion))
	}
	if c.Mode != ModeInner && c.Mode != ModeOuter {
		add(CodeSchema, "mode", `mode 必须是 "inner" 或 "outer"`)
	}
	if c.BaseTeeth < 12 || c.BaseTeeth > 240 {
		add(CodeTeethRange, "baseTeeth", "基准齿数必须在 12–240 之间")
	}
	if c.RollingTeeth < 4 || c.RollingTeeth > 240 {
		add(CodeTeethRange, "rollingTeeth", "滚动齿数必须在 4–240 之间")
	}
	if c.Mode == ModeInner && c.RollingTeeth >= c.BaseTeeth {
		add(CodeModeRatio, "rollingTeeth", "内切模式要求滚动齿数小于基准齿数")
	}
	if c.Mode == ModeOuter && c.RollingTeeth < 4 {
		add(CodeModeRatio, "rollingTeeth", "外切模式滚动齿数至少为 4")
	}

	if len(c.PenHoles) == 0 {
		add(CodePenholesNil, "penHoles", "至少需要一个笔孔")
	} else if len(c.PenHoles) > 6 {
		add(CodeHoleRange, "penHoles", "笔孔最多 6 个")
	} else {
		for i, h := range c.PenHoles {
			if h < 0.08 || h > 0.96 || math.IsNaN(h) {
				add(CodeHoleRange, fmt.Sprintf("penHoles[%d]", i), "笔孔比例必须在 0.08–0.96 之间")
			}
		}
	}

	if c.Defaults != nil {
		if c.Defaults.HoleIndex != nil {
			if *c.Defaults.HoleIndex < 0 || *c.Defaults.HoleIndex >= len(c.PenHoles) {
				add(CodeHoleRange, "defaults.holeIndex", "默认笔孔索引超出范围")
			}
		}
		if c.Defaults.Color != "" && !colorRe.MatchString(c.Defaults.Color) {
			add(CodeStyleRange, "defaults.color", "颜色必须是 #RRGGBB 格式")
		}
		if c.Defaults.LineWidth != 0 && (c.Defaults.LineWidth < 0.5 || c.Defaults.LineWidth > 6) {
			add(CodeStyleRange, "defaults.lineWidth", "线宽必须在 0.5–6 之间")
		}
		if c.Defaults.Speed != 0 && (c.Defaults.Speed < 0.25 || c.Defaults.Speed > 8) {
			add(CodeStyleRange, "defaults.speed", "速度必须在 0.25–8 之间")
		}
	}

	if c.Meta != nil && c.Meta.Category != "" {
		if _, ok := CategoryLabel[c.Meta.Category]; !ok {
			add(CodeCategory, "meta.category", "未知的预设分类")
		}
	}

	// 只有齿数合法时才能可靠计算派生规则，避免除零。
	teethOK := c.BaseTeeth >= 12 && c.BaseTeeth <= 240 && c.RollingTeeth >= 4 && c.RollingTeeth <= 240 &&
		(c.Mode != ModeInner || c.RollingTeeth < c.BaseTeeth)
	if teethOK {
		lobes := Lobes(c)
		if lobes < 3 || lobes > 80 {
			add(CodeLobesRange, "lobes", fmt.Sprintf("花瓣数 %d 超出 3–80 的可读范围", lobes))
		}
		if c.Mode == ModeInner {
			gap := float64(c.BaseTeeth-c.RollingTeeth) / float64(c.RollingTeeth)
			if gap > 30 {
				add(CodeNearCircle, "rollingTeeth", "内切齿比差过大，曲线近似为圆")
			}
		}
	}

	return issues
}

// Lobes 花瓣数：内切 R/g，外切 (R+r)/g。
func Lobes(c Config) int {
	g := GCD(c.BaseTeeth, c.RollingTeeth)
	if g == 0 {
		return 0
	}
	if c.Mode == ModeOuter {
		return (c.BaseTeeth + c.RollingTeeth) / g
	}
	return c.BaseTeeth / g
}

// GCD 最大公约数，兼容负数。
func GCD(a, b int) int {
	if a < 0 {
		a = -a
	}
	if b < 0 {
		b = -b
	}
	for b != 0 {
		a, b = b, a%b
	}
	return a
}

// Signature 去重签名：模式 + 约分齿比 + 笔孔比例（两位小数）。
func Signature(c Config, holeIndex int) string {
	g := GCD(c.BaseTeeth, c.RollingTeeth)
	if g == 0 {
		g = 1
	}
	ratio := 0.0
	if holeIndex >= 0 && holeIndex < len(c.PenHoles) {
		ratio = c.PenHoles[holeIndex]
	}
	return fmt.Sprintf("%s:%d:%d:%.2f", c.Mode, c.BaseTeeth/g, c.RollingTeeth/g, ratio)
}

// FindDuplicate 在当前齿轮库中查找同签名条目（按四舍五入到 0.01 比较）。
func FindDuplicate(c Config, holeIndex int, library []Config) (Config, bool) {
	target := signatureParts(c, holeIndex)
	for _, item := range library {
		idx := 0
		if item.Defaults != nil && item.Defaults.HoleIndex != nil {
			idx = *item.Defaults.HoleIndex
		}
		if signatureParts(item, idx) == target {
			return item, true
		}
	}
	return Config{}, false
}

func signatureParts(c Config, holeIndex int) string {
	g := GCD(c.BaseTeeth, c.RollingTeeth)
	if g == 0 {
		g = 1
	}
	ratio := 0.0
	if holeIndex >= 0 && holeIndex < len(c.PenHoles) {
		ratio = c.PenHoles[holeIndex]
	}
	return fmt.Sprintf("%s|%d|%d|%.2f", c.Mode, c.BaseTeeth/g, c.RollingTeeth/g, ratio)
}