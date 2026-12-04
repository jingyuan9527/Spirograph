// Package gear 定义万花尺齿轮配置、校验与几何派生。
// 前端 TypeScript 实现必须与本包保持同一口径，双端共享 shared/*.json 夹具。
package gear

// Mode 齿轮滚动模式。
type Mode string

const (
	ModeInner Mode = "inner"
	ModeOuter Mode = "outer"
)

// Category 预设分组。导入的外部配置允许为空。
type Category string

const (
	CategoryRose      Category = "rose"
	CategoryStar      Category = "star"
	CategorySnowflake Category = "snowflake"
	CategoryGeometry  Category = "geometry"
	CategoryDense     Category = "dense"
	CategoryMinimal   Category = "minimal"
)

// CategoryLabel 中文展示名。
var CategoryLabel = map[Category]string{
	CategoryRose:      "经典玫瑰",
	CategoryStar:      "星形尖角",
	CategorySnowflake: "雪花花边",
	CategoryGeometry:  "几何对称",
	CategoryDense:     "繁密细线",
	CategoryMinimal:   "简约大孔",
}

// Defaults 齿轮自带的外观默认值，允许用户覆盖。
type Defaults struct {
	HoleIndex *int    `json:"holeIndex,omitempty"`
	Color     string  `json:"color,omitempty"`
	LineWidth float64 `json:"lineWidth,omitempty"`
	Speed     float64 `json:"speed,omitempty"`
}

// Meta 描述与来源信息。
type Meta struct {
	Description string   `json:"description,omitempty"`
	Tags        []string `json:"tags,omitempty"`
	Category    Category `json:"category,omitempty"`
	Source      string   `json:"source,omitempty"`
	CreatedAt   string   `json:"createdAt,omitempty"`
}

// Config 齿轮插件配置。半径不落库，由齿数推导。
type Config struct {
	SchemaVersion int       `json:"schemaVersion"`
	ID            string    `json:"id"`
	Name          string    `json:"name"`
	Mode          Mode      `json:"mode"`
	BaseTeeth     int       `json:"baseTeeth"`
	RollingTeeth  int       `json:"rollingTeeth"`
	PenHoles      []float64 `json:"penHoles"`
	Defaults      *Defaults `json:"defaults,omitempty"`
	Meta          *Meta     `json:"meta,omitempty"`
}

// Point 平面坐标（模型单位）。
type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// BBox 轴对齐包围盒。
type BBox struct {
	MinX float64 `json:"minX"`
	MinY float64 `json:"minY"`
	MaxX float64 `json:"maxX"`
	MaxY float64 `json:"maxY"`
}

// Width 返回包围盒宽度。
func (b BBox) Width() float64 { return b.MaxX - b.MinX }

// Height 返回包围盒高度。
func (b BBox) Height() float64 { return b.MaxY - b.MinY }

// Derived 由配置推导出的量，供 UI 与 MCP 自检。
type Derived struct {
	Lobes       int   `json:"lobes"`
	SampleCount int   `json:"sampleCount"`
	TEnd        float64 `json:"tEnd"`
	BBox        BBox  `json:"bbox"`
}

// Issue 校验问题。Code 与前端错误码一致。
type Issue struct {
	Code    string `json:"code"`
	Field   string `json:"field,omitempty"`
	Message string `json:"message"`
}