package gear

import "math"

const (
	minSamples = 1024
	maxSamples = 8192
)

// ClosedPeriod 返回闭合所需参数区间与滚动角速度系数。
func ClosedPeriod(c Config) (tEnd float64, k float64) {
	g := GCD(c.BaseTeeth, c.RollingTeeth)
	if g == 0 {
		return 0, 0
	}
	tEnd = 2 * math.Pi * float64(c.RollingTeeth) / float64(g)
	if c.Mode == ModeOuter {
		return tEnd, float64(c.BaseTeeth+c.RollingTeeth) / float64(c.RollingTeeth)
	}
	return tEnd, float64(c.BaseTeeth-c.RollingTeeth) / float64(c.RollingTeeth)
}

// HoleRatio 取指定笔孔比例，非法索引回退第一个孔。
func HoleRatio(c Config, holeIndex int) float64 {
	if holeIndex < 0 || holeIndex >= len(c.PenHoles) || len(c.PenHoles) == 0 {
		if len(c.PenHoles) > 0 {
			return c.PenHoles[0]
		}
		return 0
	}
	return c.PenHoles[holeIndex]
}

// PointAt 返回参数 t 处的笔尖坐标。
func PointAt(c Config, holeIndex int, t float64) Point {
	tEnd, k := ClosedPeriod(c)
	_ = tEnd
	d := HoleRatio(c, holeIndex) * float64(c.RollingTeeth)
	if c.Mode == ModeOuter {
		R := float64(c.BaseTeeth + c.RollingTeeth)
		cosK, sinK := math.Cos(k*t), math.Sin(k*t)
		return Point{X: R*math.Cos(t) - d*cosK, Y: R*math.Sin(t) - d*sinK}
	}
	R := float64(c.BaseTeeth - c.RollingTeeth)
	return Point{
		X: R*math.Cos(t) + d*math.Cos(k*t),
		Y: R*math.Sin(t) - d*math.Sin(k*t),
	}
}

// SampleCount 自适应采样数，随花瓣数增加但不超过 8192。
func SampleCount(lobes int) int {
	n := lobes * 72
	if n < minSamples {
		n = minSamples
	}
	if n > maxSamples {
		n = maxSamples
	}
	return n
}

// Sample 采样整条闭合曲线，返回 N+1 个点（首尾重合）。
func Sample(c Config, holeIndex int) []Point {
	lobes := Lobes(c)
	if lobes <= 0 {
		return nil
	}
	n := SampleCount(lobes)
	tEnd, _ := ClosedPeriod(c)
	points := make([]Point, n+1)
	for i := 0; i <= n; i++ {
		points[i] = PointAt(c, holeIndex, tEnd*float64(i)/float64(n))
	}
	return points
}

// ComputeBBox 计算点集包围盒。
func ComputeBBox(points []Point) BBox {
	if len(points) == 0 {
		return BBox{}
	}
	b := BBox{MinX: points[0].X, MinY: points[0].Y, MaxX: points[0].X, MaxY: points[0].Y}
	for _, p := range points[1:] {
		b.MinX = math.Min(b.MinX, p.X)
		b.MinY = math.Min(b.MinY, p.Y)
		b.MaxX = math.Max(b.MaxX, p.X)
		b.MaxY = math.Max(b.MaxY, p.Y)
	}
	return b
}

// Derive 计算 UI/MCP 所需的派生量。
func Derive(c Config, holeIndex int) Derived {
	lobes := Lobes(c)
	tEnd, _ := ClosedPeriod(c)
	points := Sample(c, holeIndex)
	return Derived{
		Lobes:       lobes,
		SampleCount: SampleCount(lobes),
		TEnd:        tEnd,
		BBox:        ComputeBBox(points),
	}
}

// SpinAngle 齿轮相对世界的自转角，用于齿形动画。
func SpinAngle(c Config, t float64) float64 {
	_, k := ClosedPeriod(c)
	if c.Mode == ModeOuter {
		return k * t
	}
	return -k * t
}

// RollingCenter 滚动齿轮圆心。
func RollingCenter(c Config, t float64) Point {
	if c.Mode == ModeOuter {
		r := float64(c.BaseTeeth + c.RollingTeeth)
		return Point{X: r * math.Cos(t), Y: r * math.Sin(t)}
	}
	r := float64(c.BaseTeeth - c.RollingTeeth)
	return Point{X: r * math.Cos(t), Y: r * math.Sin(t)}
}

// HoleBaseAngle 笔孔所在轮体角：内切 0，外切 π（朝向基圆）。
func HoleBaseAngle(c Config) float64 {
	if c.Mode == ModeOuter {
		return math.Pi
	}
	return 0
}