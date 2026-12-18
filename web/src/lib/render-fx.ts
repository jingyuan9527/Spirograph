import type { GearConfig } from '@/types'
import { toothHeight } from '@/lib/math'

/** 节拍脉冲的视觉衰减时长（毫秒）。 */
export const PULSE_DURATION_MS = 420
/** 完成定印的落定动画时长（毫秒）。 */
export const STAMP_DURATION_MS = 720
/** 完成定印扩散墨环的消散时长（毫秒）。 */
export const STAMP_RING_MS = 900

export const MAX_PIXEL_RATIO = 2
export const COMPACT_PIXEL_RATIO = 1.75

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

export function easeOutCubic(value: number): number {
  const t = clamp01(value)
  return 1 - Math.pow(1 - t, 3)
}

export interface PulseState {
  /** 笔尖/轨道增亮强度，1 → 0 衰减。 */
  energy: number
  /** 扩散环进度，0 → 1 向外扩散。 */
  ripple: number
  /** 扩散环透明度，1 → 0 淡出。 */
  alpha: number
}

/**
 * 节拍脉冲包络。null 或越界时间直接返回静止态，避免渲染层再写分支。
 */
export function pulseState(elapsedMs: number | null, duration = PULSE_DURATION_MS): PulseState {
  if (elapsedMs === null || !Number.isFinite(elapsedMs) || !Number.isFinite(duration) || duration <= 0) {
    return { energy: 0, ripple: 1, alpha: 0 }
  }
  if (elapsedMs < 0 || elapsedMs >= duration) {
    return { energy: 0, ripple: 1, alpha: 0 }
  }
  const progress = elapsedMs / duration
  const eased = easeOutCubic(progress)
  return {
    energy: 1 - eased,
    ripple: eased,
    alpha: (1 - progress) * (1 - progress),
  }
}

export interface StampState {
  /** 定印落定比例，用于缩放与淡入。 */
  appear: number
  /** 扩散墨环进度。 */
  ring: number
  /** 扩散墨环透明度。 */
  ringAlpha: number
  settled: boolean
}

/**
 * 完成定印状态。完成时刻未知时传入 Number.POSITIVE_INFINITY 表示直接呈现落定态；
 * reducedMotion 下跳过展开动画，只保留静态定印。
 */
export function stampState(elapsedMs: number | null, reducedMotion: boolean): StampState {
  if (elapsedMs === null) return { appear: 0, ring: 0, ringAlpha: 0, settled: false }
  if (Number.isNaN(elapsedMs)) return { appear: 0, ring: 0, ringAlpha: 0, settled: false }
  if (reducedMotion) return { appear: 1, ring: 1, ringAlpha: 0, settled: true }
  const appear = easeOutCubic(clamp01(elapsedMs / STAMP_DURATION_MS))
  const ringProgress = clamp01(elapsedMs / STAMP_RING_MS)
  return {
    appear,
    ring: easeOutCubic(ringProgress),
    ringAlpha: (1 - ringProgress) * 0.55,
    settled: elapsedMs >= STAMP_DURATION_MS,
  }
}

/**
 * 动画进度映射到采样点下标，保证越界、NaN 与单点曲线都能安全取值。
 */
export function curveIndexForProgress(progress: number, pointCount: number): number {
  if (!Number.isFinite(pointCount) || pointCount <= 1) return 0
  const safeProgress = clamp01(progress)
  return Math.min(pointCount - 1, Math.floor(safeProgress * (pointCount - 1)))
}

export interface PixelRatioOptions {
  max?: number
  /** 小屏设备降低渲染分辨率上限，给移动端留出帧预算。 */
  compact?: boolean
  lowPower?: boolean
}

export function resolvePixelRatio(rawDpr: number, options: PixelRatioOptions = {}): number {
  const requestedMax =
    Number.isFinite(options.max) && (options.max as number) > 0 ? (options.max as number) : MAX_PIXEL_RATIO
  const cap = options.compact || options.lowPower ? Math.min(requestedMax, COMPACT_PIXEL_RATIO) : requestedMax
  if (!Number.isFinite(rawDpr) || rawDpr <= 0) return 1
  const clamped = Math.min(Math.max(rawDpr, 1), cap)
  return Math.round(clamped * 100) / 100
}

/** 与既有视图算法保持一致的模型半径范围。 */
export function sceneExtent(config: GearConfig): number {
  const h = toothHeight(config.baseTeeth)
  if (config.mode === 'outer') {
    return Math.max(config.baseTeeth + h * 1.8, config.baseTeeth + config.rollingTeeth * 2 + h * 1.8)
  }
  return config.baseTeeth + h * 1.8
}

export interface SceneLayout {
  cssWidth: number
  cssHeight: number
  scale: number
  centerX: number
  centerY: number
  extent: number
  pad: number
  span: number
}

/**
 * 画布视图布局。视图固定按模型范围对称适配，不依赖 DOM 测量，便于视频导出手动复用。
 */
export function computeSceneLayout(
  config: GearConfig,
  cssWidth: number,
  cssHeight: number,
): SceneLayout {
  const safeWidth = Number.isFinite(cssWidth) ? Math.max(0, cssWidth) : 0
  const safeHeight = Number.isFinite(cssHeight) ? Math.max(0, cssHeight) : 0
  const extent = sceneExtent(config)
  const pad = extent * 0.1
  const span = extent * 2 + pad * 2
  const scale =
    safeWidth > 0 && safeHeight > 0 && span > 0
      ? Math.min(safeWidth / span, safeHeight / span)
      : 0
  return {
    cssWidth: safeWidth,
    cssHeight: safeHeight,
    scale,
    centerX: safeWidth / 2,
    centerY: safeHeight / 2,
    extent,
    pad,
    span,
  }
}
