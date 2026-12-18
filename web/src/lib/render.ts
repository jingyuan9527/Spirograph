import type { GearConfig, Point, Theme } from '@/types'
import { holeBaseAngle, holeRatio, rollingCenter, spinAngle, toothHeight } from '@/lib/math'
import {
  clamp01,
  curveIndexForProgress,
  pulseState,
  stampState,
  type PulseState,
  type StampState,
} from '@/lib/render-fx'

export interface Palette {
  gearFill: string
  gearStroke: string
  ringFill: string
  guide: string
  accent: string
  /** 以下为可选扩展色，缺省时回退到旧字段，保持旧调用兼容。 */
  ringEdge?: string
  gearEdge?: string
  tick?: string
  hub?: string
  paper?: string
  signal?: string
  pulse?: string
}

export const SIGNAL_CYAN = '#72e6d1'
export const SIGNAL_RED = '#ff4f7b'
export const GUIDE_TEAL = '#0d9488'

export function paletteFor(theme: Theme, accent: string): Palette {
  if (theme === 'light') {
    return {
      gearFill: 'rgba(16, 28, 45, 0.045)',
      gearStroke: 'rgba(16, 28, 45, 0.46)',
      ringFill: 'rgba(16, 28, 45, 0.03)',
      guide: 'rgba(13, 148, 136, 0.38)',
      accent,
      ringEdge: 'rgba(16, 28, 45, 0.68)',
      gearEdge: 'rgba(16, 28, 45, 0.58)',
      tick: 'rgba(16, 28, 45, 0.24)',
      hub: 'rgba(16, 28, 45, 0.42)',
      paper: 'rgba(255, 255, 255, 0.96)',
      signal: SIGNAL_RED,
      pulse: GUIDE_TEAL,
    }
  }
  return {
    gearFill: 'rgba(231, 238, 247, 0.055)',
    gearStroke: 'rgba(231, 238, 247, 0.4)',
    ringFill: 'rgba(231, 238, 247, 0.028)',
    guide: 'rgba(114, 230, 209, 0.3)',
    accent,
    ringEdge: 'rgba(231, 238, 247, 0.58)',
    gearEdge: 'rgba(231, 238, 247, 0.48)',
    tick: 'rgba(231, 238, 247, 0.2)',
    hub: 'rgba(231, 238, 247, 0.38)',
    paper: 'rgba(255, 255, 255, 0.94)',
    signal: SIGNAL_RED,
    pulse: SIGNAL_CYAN,
  }
}

const PROFILE: Array<[number, number]> = [
  [0, -1],
  [0.12, -1],
  [0.18, 1],
  [0.38, 1],
  [0.44, -1],
  [0.86, -1],
]

const TAU = Math.PI * 2
const DIAL_TICKS = 24

/** 生成带梯形齿的多边形，用于滚动齿轮。 */
export function gearPolygon(
  cx: number,
  cy: number,
  pitchRadius: number,
  teeth: number,
  phase: number,
  toothH: number,
): Point[] {
  const period = (Math.PI * 2) / teeth
  const points: Point[] = []
  for (let j = 0; j < teeth; j++) {
    const base = phase + j * period
    for (const [frac, offset] of PROFILE) {
      const angle = base + period * frac
      const radius = pitchRadius + offset * toothH
      points.push({ x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) })
    }
  }
  return points
}

function tracePolygon(ctx: CanvasRenderingContext2D, points: Point[], reverse = false): void {
  const list = reverse ? [...points].reverse() : points
  if (!list.length) return
  ctx.moveTo(list[0].x, list[0].y)
  for (let i = 1; i < list.length; i++) ctx.lineTo(list[i].x, list[i].y)
  ctx.closePath()
}

function traceCurvePath(ctx: CanvasRenderingContext2D, points: Point[], from: number, to: number): boolean {
  const start = Math.max(0, Math.floor(from))
  const end = Math.min(points.length - 1, Math.floor(to))
  if (end < start) return false
  ctx.beginPath()
  ctx.moveTo(points[start].x, points[start].y)
  for (let i = start + 1; i <= end; i++) ctx.lineTo(points[i].x, points[i].y)
  return true
}

/** 固定齿环的齿形边界：内切时齿尖朝内，外切时齿尖朝外。 */
function ringBoundary(radius: number, teeth: number, toothH: number, inward: boolean): Point[] {
  const period = (Math.PI * 2) / teeth
  const points: Point[] = []
  for (let j = 0; j < teeth; j++) {
    const base = j * period
    for (const [frac, offset] of PROFILE) {
      const angle = base + period * frac
      const tip = offset > 0 ? (inward ? -toothH : toothH) : 0
      const r = radius + tip
      points.push({ x: r * Math.cos(angle), y: r * Math.sin(angle) })
    }
  }
  return points
}

/** 刻度盘外圈刻度：精密仪器感来自可读的基准刻度，而非装饰噪点。 */
function drawDial(ctx: CanvasRenderingContext2D, R: number, h: number, palette: Palette, lineWidth: number): void {
  const dialRadius = R + h * (1.12 + 0.18)
  ctx.save()
  ctx.strokeStyle = palette.tick ?? palette.gearStroke
  ctx.lineWidth = lineWidth * 0.55
  ctx.beginPath()
  ctx.arc(0, 0, dialRadius, 0, TAU)
  ctx.stroke()
  ctx.lineWidth = lineWidth * 0.72
  ctx.lineCap = 'butt'
  for (let i = 0; i < DIAL_TICKS; i++) {
    const angle = (i / DIAL_TICKS) * TAU - Math.PI / 2
    const major = i % 6 === 0
    const inner = dialRadius + h * 0.12
    const outer = dialRadius + h * (major ? 0.46 : 0.28)
    ctx.beginPath()
    ctx.moveTo(inner * Math.cos(angle), inner * Math.sin(angle))
    ctx.lineTo(outer * Math.cos(angle), outer * Math.sin(angle))
    ctx.stroke()
  }
  ctx.restore()
}

/** 固定齿环（内切为内齿，外切为外齿）。 */
export function drawRing(ctx: CanvasRenderingContext2D, config: GearConfig, palette: Palette, lineWidth: number): void {
  const R = config.baseTeeth
  const teeth = R
  const h = toothHeight(R) * 1.2
  const edge = palette.ringEdge ?? palette.gearStroke
  ctx.save()
  ctx.beginPath()
  if (config.mode === 'inner') {
    ctx.arc(0, 0, R + h * 0.55, 0, Math.PI * 2)
    tracePolygon(ctx, ringBoundary(R, teeth, h, true), true)
  } else {
    ctx.arc(0, 0, Math.max(1, R - h * 0.55), 0, Math.PI * 2)
    tracePolygon(ctx, ringBoundary(R, teeth, h, false), true)
  }
  ctx.fillStyle = palette.ringFill
  ctx.fill('evenodd')
  // 以叠层描边替代阴影滤镜，低 DPR 移动端也不会触发高开销离屏模糊。
  ctx.save()
  ctx.globalAlpha = 0.14
  ctx.strokeStyle = edge
  ctx.lineWidth = lineWidth * 3.4
  ctx.stroke()
  ctx.restore()
  ctx.strokeStyle = edge
  ctx.lineWidth = lineWidth
  ctx.stroke()
  ctx.restore()
  drawDial(ctx, R, h, palette, lineWidth)
}

export interface PenFx {
  pulse?: PulseState
}

/** 笔尖当前坐标，供脉冲环与外部视频导出复用。 */
export function penTipPoint(config: GearConfig, t: number, holeIndex: number): Point {
  const center = rollingCenter(config, t)
  const base = holeBaseAngle(config) + spinAngle(config, t)
  const ratio = holeRatio(config, holeIndex)
  return {
    x: center.x + ratio * config.rollingTeeth * Math.cos(base),
    y: center.y + ratio * config.rollingTeeth * Math.sin(base),
  }
}

function drawPen(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  palette: Palette,
  lineWidth: number,
  energy: number,
): void {
  const boost = 1 + energy * 0.6
  ctx.save()
  ctx.fillStyle = palette.accent
  ctx.globalAlpha = 0.07 + energy * 0.07
  ctx.beginPath()
  ctx.arc(x, y, 3.4 * boost, 0, TAU)
  ctx.fill()
  ctx.globalAlpha = 0.16 + energy * 0.1
  ctx.beginPath()
  ctx.arc(x, y, 2.1 * boost, 0, TAU)
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.beginPath()
  ctx.arc(x, y, 1.18 * boost, 0, TAU)
  ctx.fillStyle = palette.signal ?? SIGNAL_RED
  ctx.fill()
  ctx.strokeStyle = palette.paper ?? '#ffffff'
  ctx.lineWidth = lineWidth * 0.45
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(x - 0.42 * boost, y - 0.42 * boost, 0.34 * boost, 0, TAU)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.restore()
}

/** 滚动齿轮。 */
export function drawRolling(
  ctx: CanvasRenderingContext2D,
  config: GearConfig,
  t: number,
  palette: Palette,
  lineWidth: number,
  holeIndex: number,
  fx?: PenFx,
): void {
  const r = config.rollingTeeth
  const h = toothHeight(r)
  const center = rollingCenter(config, t)
  const spin = spinAngle(config, t)
  const period = (Math.PI * 2) / r
  const phase = spin + (config.mode === 'outer' ? Math.PI : 0) + period / 2
  const teeth = gearPolygon(center.x, center.y, r, r, phase, h)
  const edge = palette.gearEdge ?? palette.gearStroke
  const energy = fx?.pulse?.energy ?? 0

  ctx.save()
  ctx.beginPath()
  tracePolygon(ctx, teeth)
  ctx.fillStyle = palette.gearFill
  ctx.fill()
  ctx.save()
  ctx.globalAlpha = 0.13
  ctx.strokeStyle = edge
  ctx.lineWidth = lineWidth * 3
  ctx.stroke()
  ctx.restore()
  ctx.strokeStyle = edge
  ctx.lineWidth = lineWidth
  ctx.stroke()

  // 轮缘、轮毂、中心销形成三级层次，小尺寸下仍能分辨齿轮结构。
  ctx.beginPath()
  ctx.arc(center.x, center.y, r * 0.82, 0, TAU)
  ctx.strokeStyle = palette.tick ?? palette.gearStroke
  ctx.lineWidth = lineWidth * 0.62
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(center.x, center.y, Math.max(0.9, r * 0.2), 0, TAU)
  ctx.fillStyle = palette.ringFill
  ctx.fill()
  ctx.strokeStyle = palette.hub ?? palette.gearStroke
  ctx.lineWidth = lineWidth * 0.8
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(center.x, center.y, Math.max(0.35, r * 0.055), 0, TAU)
  ctx.fillStyle = palette.paper ?? palette.accent
  ctx.fill()

  // 孔组与笔尖
  const base = holeBaseAngle(config) + spin
  const holeR = Math.max(0.62, Math.min(1.4, r * 0.022))
  config.penHoles.forEach((ratio, index) => {
    const hx = center.x + ratio * r * Math.cos(base)
    const hy = center.y + ratio * r * Math.sin(base)
    const active = index === holeIndex
    ctx.beginPath()
    ctx.arc(hx, hy, active ? holeR * 1.15 : holeR, 0, TAU)
    if (active) {
      ctx.fillStyle = palette.accent
      ctx.fill()
      ctx.beginPath()
      ctx.arc(hx, hy, holeR * 0.42, 0, TAU)
      ctx.fillStyle = palette.paper ?? '#ffffff'
      ctx.fill()
    } else {
      ctx.fillStyle = palette.hub ?? palette.gearStroke
      ctx.fill()
    }
  })

  const penRatio = holeRatio(config, holeIndex)
  const penX = center.x + penRatio * r * Math.cos(base)
  const penY = center.y + penRatio * r * Math.sin(base)
  ctx.beginPath()
  ctx.moveTo(center.x, center.y)
  ctx.lineTo(penX, penY)
  ctx.strokeStyle = palette.guide
  ctx.lineWidth = lineWidth * 0.8
  ctx.setLineDash([2.2, 2.2])
  ctx.stroke()
  ctx.setLineDash([])
  ctx.restore()

  drawPen(ctx, penX, penY, palette, lineWidth, energy)
}

/** 导轨：节圆与笔孔连线。 */
export function drawGuides(ctx: CanvasRenderingContext2D, config: GearConfig, t: number, palette: Palette, lineWidth: number): void {
  const center = rollingCenter(config, t)
  ctx.save()
  ctx.setLineDash([3, 3.4])
  ctx.strokeStyle = palette.guide
  ctx.lineWidth = lineWidth * 0.78
  ctx.beginPath()
  ctx.arc(0, 0, config.baseTeeth, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(center.x, center.y, config.rollingTeeth, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])

  // 接触点菱形与原点十字给运动提供可读的参照系。
  const contactX = config.baseTeeth * Math.cos(t)
  const contactY = config.baseTeeth * Math.sin(t)
  const size = Math.max(0.9, config.baseTeeth * 0.012)
  ctx.globalAlpha = 0.8
  ctx.fillStyle = palette.pulse ?? palette.guide
  ctx.beginPath()
  ctx.moveTo(contactX + size, contactY)
  ctx.lineTo(contactX, contactY + size)
  ctx.lineTo(contactX - size, contactY)
  ctx.lineTo(contactX, contactY - size)
  ctx.closePath()
  ctx.fill()

  const cross = Math.max(0.5, config.baseTeeth * 0.008)
  ctx.globalAlpha = 1
  ctx.strokeStyle = palette.tick ?? palette.gearStroke
  ctx.lineWidth = lineWidth * 0.6
  ctx.beginPath()
  ctx.moveTo(-cross, 0)
  ctx.lineTo(cross, 0)
  ctx.moveTo(0, -cross)
  ctx.lineTo(0, cross)
  ctx.stroke()
  ctx.restore()
}

export interface CurveSegmentOptions {
  /** 是否叠两层透明描边模拟墨迹辉光（默认开启）。 */
  glow?: boolean
  alpha?: number
}

export function drawCurveSegment(
  ctx: CanvasRenderingContext2D,
  points: Point[],
  from: number,
  to: number,
  color: string,
  width: number,
  options: CurveSegmentOptions = {},
): void {
  if (points.length === 0 || !traceCurvePath(ctx, points, from, to)) return
  const alpha = options.alpha ?? 1
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = color
  if (options.glow !== false) {
    ctx.globalAlpha = 0.1 * alpha
    ctx.lineWidth = width * 3.6
    ctx.stroke()
    ctx.globalAlpha = 0.18 * alpha
    ctx.lineWidth = width * 1.9
    ctx.stroke()
  }
  ctx.globalAlpha = clamp01(alpha)
  ctx.lineWidth = width
  ctx.stroke()
  ctx.restore()
}

/** 笔尖拖尾：在最新一段轨迹上叠高光，形成“湿墨”感；boost 受节拍脉冲调制。 */
export function drawCurveTail(
  ctx: CanvasRenderingContext2D,
  points: Point[],
  from: number,
  to: number,
  color: string,
  width: number,
  boost = 0,
): void {
  const start = Math.max(0, Math.floor(from))
  const end = Math.min(points.length - 1, Math.floor(to))
  if (end <= start) return
  const b = clamp01(boost)
  if (!traceCurvePath(ctx, points, start, end)) return
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = color
  ctx.globalAlpha = 0.12 + 0.1 * b
  ctx.lineWidth = width * 4.2
  ctx.stroke()
  ctx.globalAlpha = 0.5 + 0.2 * b
  ctx.lineWidth = width * 1.35
  ctx.stroke()
  ctx.strokeStyle = '#ffffff'
  ctx.globalAlpha = 0.14 + 0.28 * b
  ctx.lineWidth = Math.max(width * 0.45, 0.04)
  ctx.stroke()
  ctx.restore()
}

/** 节拍脉冲：以笔尖为圆心的冷青扩散环，不使用阴影滤镜。 */
export function drawPulseRing(
  ctx: CanvasRenderingContext2D,
  center: Point,
  palette: Palette,
  pulse: PulseState,
  lineWidth: number,
): void {
  if (pulse.alpha <= 0.002) return
  const radius = 2.6 + pulse.ripple * 13
  ctx.save()
  ctx.strokeStyle = palette.pulse ?? SIGNAL_CYAN
  ctx.lineWidth = lineWidth * 2.4
  ctx.globalAlpha = pulse.alpha * 0.3
  ctx.beginPath()
  ctx.arc(center.x, center.y, radius, 0, TAU)
  ctx.stroke()
  ctx.lineWidth = lineWidth * 0.95
  ctx.globalAlpha = pulse.alpha * 0.9
  ctx.stroke()
  ctx.restore()
}

/** 完成定印：扩散墨环 + 端点处十字定印，曲线完成后留下稳定的收束标记。 */
export function drawStamp(
  ctx: CanvasRenderingContext2D,
  points: Point[],
  palette: Palette,
  stamp: StampState,
  lineWidth: number,
): void {
  if (!stamp || stamp.appear <= 0 || points.length === 0) return
  const p = points[points.length - 1]
  const signal = palette.signal ?? SIGNAL_RED
  const paper = palette.paper ?? '#ffffff'
  ctx.save()
  if (stamp.ringAlpha > 0.002) {
    ctx.globalAlpha = stamp.ringAlpha
    ctx.strokeStyle = signal
    ctx.lineWidth = lineWidth * 1.05
    ctx.beginPath()
    ctx.arc(p.x, p.y, 3 + stamp.ring * 11, 0, TAU)
    ctx.stroke()
  }
  const rO = 2.2 + stamp.appear * 1.6
  ctx.globalAlpha = 0.9 * stamp.appear
  ctx.strokeStyle = signal
  ctx.lineWidth = lineWidth * 0.95
  ctx.beginPath()
  ctx.arc(p.x, p.y, rO, 0, TAU)
  ctx.stroke()
  ctx.globalAlpha = 0.85 * stamp.appear
  ctx.strokeStyle = paper
  ctx.lineWidth = lineWidth * 0.5
  ctx.beginPath()
  ctx.arc(p.x, p.y, Math.max(0.6, rO * 0.52), 0, TAU)
  ctx.stroke()
  ctx.globalAlpha = 0.7 * stamp.appear
  ctx.lineWidth = lineWidth * 0.62
  ctx.beginPath()
  ctx.moveTo(p.x + rO * 1.25, p.y)
  ctx.lineTo(p.x + rO * 1.75, p.y)
  ctx.moveTo(p.x - rO * 1.25, p.y)
  ctx.lineTo(p.x - rO * 1.75, p.y)
  ctx.moveTo(p.x, p.y + rO * 1.25)
  ctx.lineTo(p.x, p.y + rO * 1.75)
  ctx.moveTo(p.x, p.y - rO * 1.25)
  ctx.lineTo(p.x, p.y - rO * 1.75)
  ctx.stroke()
  ctx.globalAlpha = stamp.appear
  ctx.fillStyle = signal
  ctx.beginPath()
  ctx.arc(p.x, p.y, Math.max(0.4, rO * 0.3), 0, TAU)
  ctx.fill()
  ctx.restore()
}

export interface SceneFrameOptions {
  config: GearConfig
  points: Point[]
  holeIndex: number
  t: number
  progress: number
  trailStart?: number
  curveColor: string
  theme: Theme
  guides: boolean
  /** 齿轮线宽（模型单位）。 */
  gearLine: number
  /** 曲线线宽（模型单位）。 */
  curveLine: number
  pulseElapsedMs?: number | null
  stampElapsedMs?: number | null
  stampVisible?: boolean
  reducedMotion?: boolean
}

/**
 * 无状态整帧绘制接口，供视频导出或离屏渲染复用。
 * 调用方负责设置模型坐标变换；CanvasStage 为了增量缓存走自有绘制路径，但共用同一套图元函数。
 */
export function paintScene(ctx: CanvasRenderingContext2D, frame: SceneFrameOptions): void {
  const { config, points, holeIndex } = frame
  const palette = paletteFor(frame.theme, frame.curveColor)
  const trailStart = Math.max(0, Math.floor(frame.trailStart ?? 0))
  const end = curveIndexForProgress(frame.progress, points.length)
  const pulse =
    frame.pulseElapsedMs === undefined || frame.pulseElapsedMs === null
      ? null
      : pulseState(frame.pulseElapsedMs)
  const stamp =
    frame.stampVisible === false
      ? null
      : stampState(frame.stampElapsedMs ?? null, frame.reducedMotion ?? false)

  drawRing(ctx, config, palette, frame.gearLine)
  if (frame.guides) drawGuides(ctx, config, frame.t, palette, frame.gearLine)
  if (points.length > 1 && end > trailStart) {
    drawCurveSegment(ctx, points, trailStart, end, frame.curveColor, frame.curveLine)
    const hotSpan = Math.min(48, Math.max(6, Math.round(points.length * 0.012)))
    drawCurveTail(
      ctx,
      points,
      Math.max(trailStart, end - hotSpan),
      end,
      frame.curveColor,
      frame.curveLine,
      0.35 + (pulse?.energy ?? 0) * 0.65,
    )
  }
  drawRolling(ctx, config, frame.t, palette, frame.gearLine, holeIndex, pulse ? { pulse } : undefined)
  if (pulse) drawPulseRing(ctx, penTipPoint(config, frame.t, holeIndex), palette, pulse, frame.gearLine)
  if (stamp) drawStamp(ctx, points, palette, stamp, frame.gearLine)
}
