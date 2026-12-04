import type { GearConfig, Point, Theme } from '@/types'
import { holeBaseAngle, holeRatio, rollingCenter, spinAngle, toothHeight } from '@/lib/math'

export interface Palette {
  gearFill: string
  gearStroke: string
  ringFill: string
  guide: string
  accent: string
}

export function paletteFor(theme: Theme, accent: string): Palette {
  if (theme === 'light') {
    return {
      gearFill: 'rgba(15, 23, 42, 0.05)',
      gearStroke: 'rgba(15, 23, 42, 0.42)',
      ringFill: 'rgba(15, 23, 42, 0.035)',
      guide: 'rgba(15, 23, 42, 0.26)',
      accent,
    }
  }
  return {
    gearFill: 'rgba(148, 163, 184, 0.08)',
    gearStroke: 'rgba(148, 163, 184, 0.5)',
    ringFill: 'rgba(148, 163, 184, 0.045)',
    guide: 'rgba(148, 163, 184, 0.32)',
    accent,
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

function fillStroke(ctx: CanvasRenderingContext2D, fill: string, stroke: string, lineWidth: number): void {
  ctx.fillStyle = fill
  ctx.fill('evenodd')
  ctx.strokeStyle = stroke
  ctx.lineWidth = lineWidth
  ctx.stroke()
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

/** 固定齿环（内切为内齿，外切为外齿）。 */
export function drawRing(ctx: CanvasRenderingContext2D, config: GearConfig, palette: Palette, lineWidth: number): void {
  const R = config.baseTeeth
  const teeth = R
  const h = toothHeight(R) * 1.2
  ctx.beginPath()
  if (config.mode === 'inner') {
    ctx.arc(0, 0, R + h * 0.55, 0, Math.PI * 2)
    tracePolygon(ctx, ringBoundary(R, teeth, h, true), true)
  } else {
    ctx.arc(0, 0, Math.max(1, R - h * 0.55), 0, Math.PI * 2)
    tracePolygon(ctx, ringBoundary(R, teeth, h, false), true)
  }
  fillStroke(ctx, palette.ringFill, palette.gearStroke, lineWidth)
}

/** 滚动齿轮。 */
export function drawRolling(
  ctx: CanvasRenderingContext2D,
  config: GearConfig,
  t: number,
  palette: Palette,
  lineWidth: number,
  holeIndex: number,
): void {
  const r = config.rollingTeeth
  const h = toothHeight(r)
  const center = rollingCenter(config, t)
  const spin = spinAngle(config, t)
  const period = (Math.PI * 2) / r
  const phase = spin + (config.mode === 'outer' ? Math.PI : 0) + period / 2
  const teeth = gearPolygon(center.x, center.y, r, r, phase, h)

  ctx.beginPath()
  tracePolygon(ctx, teeth)
  fillStroke(ctx, palette.gearFill, palette.gearStroke, lineWidth)

  // 孔组与笔尖
  const base = holeBaseAngle(config) + spin
  config.penHoles.forEach((ratio, index) => {
    const hx = center.x + ratio * r * Math.cos(base)
    const hy = center.y + ratio * r * Math.sin(base)
    ctx.beginPath()
    ctx.arc(hx, hy, Math.max(0.55, 0.8), 0, Math.PI * 2)
    ctx.fillStyle = index === holeIndex ? palette.accent : palette.gearStroke
    ctx.fill()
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

  ctx.beginPath()
  ctx.arc(penX, penY, 1.15, 0, Math.PI * 2)
  ctx.fillStyle = palette.accent
  ctx.fill()
}

/** 导轨：节圆与笔孔连线。 */
export function drawGuides(ctx: CanvasRenderingContext2D, config: GearConfig, t: number, palette: Palette, lineWidth: number): void {
  const center = rollingCenter(config, t)
  ctx.save()
  ctx.setLineDash([3, 3.4])
  ctx.strokeStyle = palette.guide
  ctx.lineWidth = lineWidth * 0.75
  ctx.beginPath()
  ctx.arc(0, 0, config.baseTeeth, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(center.x, center.y, config.rollingTeeth, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

export function drawCurveSegment(
  ctx: CanvasRenderingContext2D,
  points: Point[],
  from: number,
  to: number,
  color: string,
  width: number,
): void {
  if (points.length === 0) return
  const start = Math.max(0, from)
  const end = Math.min(points.length - 1, to)
  if (end < start) return
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  const first = points[start]
  ctx.moveTo(first.x, first.y)
  for (let i = start + 1; i <= end; i++) ctx.lineTo(points[i].x, points[i].y)
  ctx.stroke()
}