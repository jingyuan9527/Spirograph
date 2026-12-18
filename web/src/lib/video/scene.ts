import type { BBox, GearConfig, Point } from '@/types'
import {
  computeBBox,
  gcd,
  holeBaseAngle,
  holeRatio,
  lobes,
  rollingCenter,
  samplePoints,
  spinAngle,
} from '@/lib/math'
import { paintScene } from '@/lib/render'
import { sceneExtent } from '@/lib/render-fx'
import { readableColor } from '@/lib/color'
import { computeStageCamera, computeVideoComposition } from './layout'
import { sceneScaleAt, sceneTimeAt, type SceneTime, type VideoSettings } from './timeline'

const TAU = Math.PI * 2
const CYAN = '#72e6d1'
const RED = '#ff4f7b'
const PAPER = '#f2efe7'

export interface SceneSource {
  config: GearConfig
  holeIndex: number
  points: Point[]
  bbox: BBox
  extent: number
  color: string
}

export interface StageTransform {
  x: number
  y: number
  scale: number
  centerX: number
  centerY: number
}

/** 取景中心与像素比例；纯函数便于验证预览与导出构图一致。 */
export function computeStageTransform(
  width: number,
  height: number,
  bbox: BBox,
  extent: number,
  settings: VideoSettings,
  scaleAt: number,
): StageTransform {
  const camera = computeStageCamera(bbox, extent, settings)
  return {
    x: camera.centerX * width,
    y: camera.centerY * height,
    scale: camera.scale * width * scaleAt,
    centerX: (bbox.minX + bbox.maxX) / 2,
    centerY: (bbox.minY + bbox.maxY) / 2,
  }
}

export function buildSceneSource(config: GearConfig, holeIndex: number): SceneSource {
  const points = samplePoints(config, holeIndex)
  return {
    config,
    holeIndex,
    points,
    bbox: computeBBox(points),
    extent: sceneExtent(config),
    color: readableColor(config.defaults?.color || CYAN, 'dark'),
  }
}

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: SceneTime,
  settings: VideoSettings,
): void {
  const base = ctx.createLinearGradient(0, 0, 0, height)
  base.addColorStop(0, '#11181d')
  base.addColorStop(0.56, '#080c11')
  base.addColorStop(1, '#05070a')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, width, height)

  const halo = ctx.createRadialGradient(
    width * 0.46,
    height * 0.38,
    Math.min(width, height) * 0.08,
    width * 0.46,
    height * 0.38,
    Math.max(width, height) * 0.62,
  )
  halo.addColorStop(0, `rgba(114, 230, 209, ${0.14 + state.energy * 0.07})`)
  halo.addColorStop(0.34, 'rgba(114, 230, 209, 0.035)')
  halo.addColorStop(0.66, 'rgba(255, 79, 123, 0.04)')
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, width, height)

  // 细网格把画面组织成仪器视场，也降低低码率导出时的纯色断层。
  ctx.save()
  ctx.globalAlpha = 0.2
  ctx.strokeStyle = 'rgba(242, 239, 231, 0.085)'
  ctx.lineWidth = Math.max(1, width / 1080)
  const gap = Math.round(width / 12)
  for (let x = gap; x < width; x += gap) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
    ctx.stroke()
  }
  for (let y = gap; y < height; y += gap) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(width, y)
    ctx.stroke()
  }
  ctx.restore()

  const composition = computeVideoComposition(settings)
  const safeLeft = composition.safe.x * width
  const safeTop = composition.safe.y * height
  const safeRight = (composition.safe.x + composition.safe.width) * width
  const safeBottom = (composition.safe.y + composition.safe.height) * height
  const arm = width * (0.045 + Math.min(1, state.progress) * 0.025)
  ctx.strokeStyle = 'rgba(242, 239, 231, 0.34)'
  ctx.lineWidth = Math.max(1.5, width / 720)
  ctx.beginPath()
  ctx.moveTo(safeLeft, safeTop + arm)
  ctx.lineTo(safeLeft, safeTop)
  ctx.lineTo(safeLeft + arm, safeTop)
  ctx.moveTo(safeRight - arm, safeBottom)
  ctx.lineTo(safeRight, safeBottom)
  ctx.lineTo(safeRight, safeBottom - arm)
  ctx.stroke()

  if (settings.motion !== 'flow') {
    const cx = (composition.stage.x + composition.stage.width / 2) * width
    const cy = (composition.stage.y + composition.stage.height / 2) * height
    const radius = Math.min(composition.stage.width * width, composition.stage.height * height) * 0.42
    ctx.save()
    ctx.translate(cx, cy)
    ctx.strokeStyle = `rgba(114, 230, 209, ${0.1 + state.energy * 0.13})`
    ctx.lineWidth = Math.max(1, width / 900)
    ctx.setLineDash([width * 0.006, width * 0.012])
    ctx.beginPath()
    ctx.arc(0, 0, radius * (1 + state.energy * 0.012), 0, TAU)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.strokeStyle = `rgba(255, 79, 123, ${0.08 + state.energy * 0.13})`
    ctx.beginPath()
    ctx.arc(0, 0, radius * 1.015, state.beatIndex * 0.17, state.beatIndex * 0.17 + Math.PI * 0.56)
    ctx.stroke()
    ctx.restore()
  }

  // 固定颗粒图案，保证相同参数得到相同成片。
  ctx.save()
  ctx.globalAlpha = 0.045
  ctx.fillStyle = PAPER
  for (let i = 0; i < 220; i++) {
    const x = ((i * 97 + 31) % 997) / 997
    const y = ((i * 193 + 71) % 991) / 991
    const size = Math.max(0.7, width / 1800)
    ctx.fillRect(x * width, y * height, size, size)
  }
  ctx.restore()
}

function drawOrbitField(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: SceneTime,
  settings: VideoSettings,
): void {
  if (settings.motion === 'flow') return
  const composition = computeVideoComposition(settings)
  const cx = (composition.stage.x + composition.stage.width / 2) * width
  const cy = (composition.stage.y + composition.stage.height / 2) * height
  const radius = Math.min(composition.stage.width * width, composition.stage.height * height) * 0.38
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 5; i++) {
    const p = i / 5
    const rr = radius * (0.22 + p * 0.82)
    ctx.strokeStyle = `rgba(114, 230, 209, ${(0.025 + state.energy * 0.035) * (1 - p * 0.5)})`
    ctx.lineWidth = Math.max(1, width * (0.0018 + state.energy * 0.0008))
    ctx.beginPath()
    ctx.arc(cx, cy, rr, 0, TAU)
    ctx.stroke()
  }
  const tailAngle = state.beatIndex * 0.76
  for (let i = 0; i < 3; i++) {
    const angle = tailAngle + (i * TAU) / 3
    const px = cx + Math.cos(angle) * radius * 1.12
    const py = cy + Math.sin(angle) * radius * 1.12
    const grad = ctx.createRadialGradient(px, py, 0, px, py, width * 0.023)
    grad.addColorStop(0, `rgba(255, 79, 123, ${0.1 + state.energy * 0.15})`)
    grad.addColorStop(1, 'rgba(255, 79, 123, 0)')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(px, py, width * 0.023, 0, TAU)
    ctx.fill()
  }
  ctx.restore()
}

function drawStage(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  source: SceneSource,
  state: SceneTime,
  elapsedMs: number,
  settings: VideoSettings,
): void {
  const scaleAt = sceneScaleAt(elapsedMs, settings)
  const transform = computeStageTransform(width, height, source.bbox, source.extent, settings, scaleAt)

  // 镜头优先保证完整曲线入画，齿轮只作为运动参照；因此允许大齿轮适度出框。
  ctx.save()
  ctx.translate(transform.x, transform.y)
  ctx.scale(transform.scale, transform.scale)
  // transform.scale 已经包含画布宽度与动态呼吸，不再重复缩放。
  ctx.translate(-transform.centerX, -transform.centerY)

  const groups = gcd(source.config.baseTeeth, source.config.rollingTeeth) || 1
  const t = (TAU * source.config.rollingTeeth * state.progress) / groups
  const modelSize = source.extent * 2
  paintScene(ctx, {
    config: source.config,
    points: source.points,
    holeIndex: source.holeIndex,
    t,
    progress: state.progress,
    curveColor: source.color,
    theme: 'dark',
    guides: settings.showGuides,
    gearLine: Math.max(0.34, modelSize * 0.0039),
    curveLine: Math.max(0.48, (source.config.defaults?.lineWidth ?? 1.6) * modelSize * 0.0038),
    pulseElapsedMs: state.beatElapsed,
    stampVisible: state.phase === 'hold',
    stampElapsedMs:
      state.phase === 'hold' ? Math.min(1000, elapsedMs - settings.duration * 1000 * 0.82) : null,
  })
  ctx.restore()

  if (state.phase !== 'hold' && state.progress > 0) {
    const pen = penTipModelPoint(source.config, source.holeIndex, t)
    const gx = transform.x + (pen.x - transform.centerX) * transform.scale * width
    const gy = transform.y + (pen.y - transform.centerY) * transform.scale * width
    const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, width * 0.03)
    glow.addColorStop(0, `rgba(255, 255, 255, ${0.18 + state.energy * 0.13})`)
    glow.addColorStop(0.3, `rgba(114, 230, 209, ${0.07 + state.energy * 0.08})`)
    glow.addColorStop(1, 'rgba(114, 230, 209, 0)')
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(gx, gy, width * 0.03, 0, TAU)
    ctx.fill()
  }
}

function penTipModelPoint(config: GearConfig, holeIndex: number, t: number): Point {
  const center = rollingCenter(config, t)
  const angle = holeBaseAngle(config) + spinAngle(config, t)
  const radius = holeRatio(config, holeIndex) * config.rollingTeeth
  return {
    x: center.x + radius * Math.cos(angle),
    y: center.y + radius * Math.sin(angle),
  }
}

function drawIntro(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  elapsedMs: number,
  settings: VideoSettings,
): void {
  if (elapsedMs >= Math.min(900, settings.duration * 1000 * 0.12)) return
  const composition = computeVideoComposition(settings)
  const intro = Math.min(900, settings.duration * 1000 * 0.12)
  const t = Math.max(0, Math.min(1, elapsedMs / intro))
  const reveal = 1 - Math.pow(1 - t, 3)
  const alpha = Math.sin(reveal * Math.PI * 0.5)
  const cx = (composition.stage.x + composition.stage.width / 2) * width
  const cy = (composition.stage.y + composition.stage.height / 2) * height
  const radius = Math.min(composition.stage.width * width, composition.stage.height * height) * 0.42
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(cx, cy)
  ctx.scale(0.82 + reveal * 0.18, 0.82 + reveal * 0.18)
  ctx.strokeStyle = CYAN
  ctx.lineWidth = Math.max(2, width / 360)
  ctx.beginPath()
  ctx.arc(0, 0, radius, -Math.PI / 2, -Math.PI / 2 + TAU * reveal)
  ctx.stroke()
  ctx.restore()
}

function fitText(
  ctx: CanvasRenderingContext2D,
  value: string,
  weight: number,
  size: number,
  maxWidth: number,
  family: string,
): number {
  let current = size
  ctx.font = `${weight} ${current}px ${family}`
  while (current > size * 0.68 && ctx.measureText(value).width > maxWidth) {
    current -= 1
    ctx.font = `${weight} ${current}px ${family}`
  }
  return current
}

function drawTitle(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  source: SceneSource,
  elapsedMs: number,
  settings: VideoSettings,
): void {
  if (!settings.showMetadata) return
  const composition = computeVideoComposition(settings)
  const title = composition.title
  const total = settings.duration * 1000
  const reveal = Math.max(0, Math.min(1, (elapsedMs - total * 0.84) / 500))
  const alpha = Math.max(0, Math.min(1, 0.5 + reveal * 0.5))
  const family = '"PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'

  ctx.font = `650 ${width * title.brandSize}px ui-monospace, SFMono-Regular, monospace`
  ctx.fillStyle = CYAN
  ctx.fillText('SPIROGRAPH / MOTION STUDY', width * title.x, height * title.brandY)

  const nameSize = fitText(ctx, source.config.name, 650, width * title.nameSize, width * title.maxWidth, family)
  ctx.font = `650 ${nameSize}px ${family}`
  ctx.fillStyle = PAPER
  ctx.fillText(source.config.name, width * title.x, height * title.nameY)

  const groups = gcd(source.config.baseTeeth, source.config.rollingTeeth) || 1
  const meta = `${source.config.mode === 'inner' ? '内切' : '外切'}  ${source.config.baseTeeth / groups}:${source.config.rollingTeeth / groups}  /  ${lobes(source.config)} 瓣  /  ${settings.bpm} BPM`
  const metaSize = fitText(ctx, meta, 500, width * title.metaSize, width * title.maxWidth, family)
  ctx.font = `500 ${metaSize}px ${family}`
  ctx.fillStyle = 'rgba(242, 239, 231, 0.62)'
  ctx.fillText(meta, width * title.x, height * title.metaY)
  ctx.restore()
}

function drawSignal(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: SceneTime,
  settings: VideoSettings,
): void {
  const composition = computeVideoComposition(settings)
  const x = composition.signal.x * width
  const y = composition.signal.y * height
  const bandWidth = composition.signal.width * width
  const barGap = bandWidth / Math.round(settings.bpm / 4)
  const barWidth = Math.max(2, Math.min(width * 0.009, barGap * 0.45))
  const count = Math.round(settings.bpm / 4)
  for (let i = 0; i < count; i++) {
    const active = i === state.beatIndex % count
    const h = active ? barWidth * (4 + state.energy * 5) : barWidth * (1 + (i % 3) * 0.35)
    ctx.fillStyle = active ? RED : 'rgba(242, 239, 231, 0.17)'
    ctx.fillRect(x + i * barGap, y - h, barWidth, h)
  }
  ctx.fillStyle = 'rgba(242, 239, 231, 0.26)'
  ctx.fillRect(x, y + width * 0.008, bandWidth, Math.max(1, width / 1400))
}

/** 单帧完整合成；预览、导出都走这一入口，保证所见即所得。 */
export function renderVideoFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  source: SceneSource,
  elapsedMs: number,
  settings: VideoSettings,
): void {
  const state = sceneTimeAt(elapsedMs, settings)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width, height)
  drawBackdrop(ctx, width, height, state, settings)
  drawOrbitField(ctx, width, height, state, settings)
  drawStage(ctx, width, height, source, state, elapsedMs, settings)
  drawIntro(ctx, width, height, elapsedMs, settings)
  drawSignal(ctx, width, height, state, settings)
  drawTitle(ctx, width, height, source, elapsedMs, settings)
  ctx.restore()
}
