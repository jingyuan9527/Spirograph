package gear

import (
	"fmt"
	"math"
	"regexp"
	"strings"
)

var bgHexRe = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// SVGOptions SVG 输出参数。
type SVGOptions struct {
	Color      string
	LineWidth  float64
	Background string // transparent / dark / white / #RRGGBB
	LongEdge   int
}

// RenderSVG 输出完整曲线 SVG（不含齿轮与导轨）。
func RenderSVG(c Config, holeIndex int, opt SVGOptions) (svg string, width, height int, err error) {
	points := Sample(c, holeIndex)
	if len(points) == 0 {
		return "", 0, 0, fmt.Errorf("无法采样曲线：齿数配置非法")
	}
	bbox := ComputeBBox(points)
	w, h := bbox.Width(), bbox.Height()
	if w <= 0 || h <= 0 {
		return "", 0, 0, fmt.Errorf("曲线包围盒退化")
	}
	pad := math.Max(w, h) * 0.02
	minX, minY := bbox.MinX-pad, bbox.MinY-pad
	vbW, vbH := w+2*pad, h+2*pad

	longEdge := opt.LongEdge
	if longEdge <= 0 {
		longEdge = 1024
	}
	if vbW >= vbH {
		width = longEdge
		height = int(math.Round(float64(longEdge) * vbH / vbW))
	} else {
		height = longEdge
		width = int(math.Round(float64(longEdge) * vbW / vbH))
	}
	if width < 1 {
		width = 1
	}
	if height < 1 {
		height = 1
	}

	color := opt.Color
	if !bgHexRe.MatchString(color) {
		color = "#22d3ee"
	}
	lineWidth := opt.LineWidth
	if lineWidth <= 0 {
		lineWidth = 1.5
	}
	// 让 1024 长边下的线宽观感接近屏幕 1x。
	stroke := lineWidth * math.Max(vbW, vbH) / float64(longEdge)
	if stroke < 0.1 {
		stroke = 0.1
	}

	var b strings.Builder
	fmt.Fprintf(&b, `<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="%.3f %.3f %.3f %.3f">`,
		width, height, minX, minY, vbW, vbH)

	if bg := backgroundFill(opt.Background); bg != "" {
		fmt.Fprintf(&b, `<rect x="%.3f" y="%.3f" width="%.3f" height="%.3f" fill="%s"/>`, minX, minY, vbW, vbH, bg)
	}
	b.WriteString(`<path fill="none" stroke="` + color + `" stroke-width="` + trimFloat(stroke, 3) + `" stroke-linecap="round" stroke-linejoin="round" d="`)
	b.WriteString(pathData(points))
	b.WriteString(`"/></svg>`)
	return b.String(), width, height, nil
}

func backgroundFill(v string) string {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "", "transparent", "none":
		return ""
	case "dark":
		return "#0b0f14"
	case "white", "light":
		return "#ffffff"
	default:
		if bgHexRe.MatchString(v) {
			return v
		}
		return ""
	}
}

func pathData(points []Point) string {
	var b strings.Builder
	for i, p := range points {
		if i == 0 {
			b.WriteString("M")
		} else {
			b.WriteString("L")
		}
		b.WriteString(trimFloat(p.X, 2))
		b.WriteString(" ")
		b.WriteString(trimFloat(p.Y, 2))
	}
	return b.String()
}

func trimFloat(v float64, digits int) string {
	s := fmt.Sprintf("%.*f", digits, v)
	if strings.Contains(s, ".") {
		s = strings.TrimRight(s, "0")
		s = strings.TrimRight(s, ".")
	}
	if s == "-0" {
		return "0"
	}
	return s
}