import type { BBox, Derived, GearConfig, Point } from '@/types'

export const MIN_SAMPLES = 1024
export const MAX_SAMPLES = 8192
export const BASE_DURATION_MS = 6000

/** 最大公约数，兼容负数。 */
export function gcd(a: number, b: number): number {
  a = Math.abs(a)
  b = Math.abs(b)
  while (b) {
    const t = a % b
    a = b
    b = t
  }
  return a
}

/** 花瓣数：内切 R/g，外切 (R+r)/g。 */
export function lobes(config: GearConfig): number {
  const g = gcd(config.baseTeeth, config.rollingTeeth)
  if (!g) return 0
  return config.mode === 'inner'
    ? config.baseTeeth / g
    : (config.baseTeeth + config.rollingTeeth) / g
}

/** 闭合参数区间与滚动角速度系数。 */
export function closedPeriod(config: GearConfig): { tEnd: number; k: number } {
  const g = gcd(config.baseTeeth, config.rollingTeeth)
  if (!g) return { tEnd: 0, k: 0 }
  const tEnd = (2 * Math.PI * config.rollingTeeth) / g
  const k =
    config.mode === 'inner'
      ? (config.baseTeeth - config.rollingTeeth) / config.rollingTeeth
      : (config.baseTeeth + config.rollingTeeth) / config.rollingTeeth
  return { tEnd, k }
}

/** 取笔孔比例，非法索引回退第一个孔。 */
export function holeRatio(config: GearConfig, holeIndex: number): number {
  if (!config.penHoles.length) return 0
  if (holeIndex < 0 || holeIndex >= config.penHoles.length) return config.penHoles[0]
  return config.penHoles[holeIndex]
}

/** 参数 t 处的笔尖坐标。 */
export function pointAt(config: GearConfig, holeIndex: number, t: number): Point {
  const { k } = closedPeriod(config)
  const d = holeRatio(config, holeIndex) * config.rollingTeeth
  if (config.mode === 'outer') {
    const R = config.baseTeeth + config.rollingTeeth
    return {
      x: R * Math.cos(t) - d * Math.cos(k * t),
      y: R * Math.sin(t) - d * Math.sin(k * t),
    }
  }
  const R = config.baseTeeth - config.rollingTeeth
  return {
    x: R * Math.cos(t) + d * Math.cos(k * t),
    y: R * Math.sin(t) - d * Math.sin(k * t),
  }
}

/** 自适应采样数。 */
export function sampleCount(lobeCount: number): number {
  return Math.max(MIN_SAMPLES, Math.min(MAX_SAMPLES, lobeCount * 72))
}

/** 完整闭合曲线，返回 N+1 个点（首尾重合）。 */
export function samplePoints(config: GearConfig, holeIndex: number): Point[] {
  const lobeCount = lobes(config)
  if (lobeCount <= 0) return []
  const n = sampleCount(lobeCount)
  const { tEnd } = closedPeriod(config)
  const points: Point[] = new Array(n + 1)
  for (let i = 0; i <= n; i++) {
    points[i] = pointAt(config, holeIndex, (tEnd * i) / n)
  }
  return points
}

/** 低采样预览，用于列表缩略图。 */
export function previewPoints(config: GearConfig, holeIndex: number, count = 128): Point[] {
  const { tEnd } = closedPeriod(config)
  const points: Point[] = new Array(count + 1)
  for (let i = 0; i <= count; i++) {
    points[i] = pointAt(config, holeIndex, (tEnd * i) / count)
  }
  return points
}

export function computeBBox(points: Point[]): BBox {
  if (!points.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0 }
  let minX = points[0].x
  let maxX = points[0].x
  let minY = points[0].y
  let maxY = points[0].y
  for (const p of points) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.y < minY) minY = p.y
    if (p.y > maxY) maxY = p.y
  }
  return { minX, minY, maxX, maxY }
}

export function derive(config: GearConfig, holeIndex: number): Derived {
  const lobeCount = lobes(config)
  return {
    lobes: lobeCount,
    sampleCount: sampleCount(lobeCount),
    tEnd: closedPeriod(config).tEnd,
    bbox: computeBBox(samplePoints(config, holeIndex)),
  }
}

/** 滚动齿轮圆心。 */
export function rollingCenter(config: GearConfig, t: number): Point {
  const radius =
    config.mode === 'outer'
      ? config.baseTeeth + config.rollingTeeth
      : config.baseTeeth - config.rollingTeeth
  return { x: radius * Math.cos(t), y: radius * Math.sin(t) }
}

/** 滚动齿轮自转角。 */
export function spinAngle(config: GearConfig, t: number): number {
  const { k } = closedPeriod(config)
  return config.mode === 'outer' ? k * t : -k * t
}

/** 笔孔所在轮体角。 */
export function holeBaseAngle(config: GearConfig): number {
  return config.mode === 'outer' ? Math.PI : 0
}

/** 齿高随节圆半径变化，保持视觉比例。 */
export function toothHeight(pitchRadius: number): number {
  return Math.max(0.7, Math.min(3.4, pitchRadius * 0.03))
}

export function durationForSpeed(speed: number): number {
  const safe = Math.max(0.25, Math.min(8, speed || 1))
  return BASE_DURATION_MS / safe
}
