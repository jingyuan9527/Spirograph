export type VideoAspect = 'portrait' | 'square'
export type VideoQuality = 'standard' | 'high'
export type VideoMotion = 'flow' | 'pulse' | 'cinematic'

export interface VideoSettings {
  aspect: VideoAspect
  quality: VideoQuality
  duration: number
  bpm: number
  motion: VideoMotion
  audio: boolean
  showGuides: boolean
  showMetadata: boolean
}

export interface VideoDimensions {
  width: number
  height: number
  fps: number
  frames: number
  durationMs: number
  beatMs: number
  beats: number
}

export const VIDEO_DURATIONS = [6, 9, 12] as const
export const VIDEO_BPMS = [72, 96, 120, 144] as const

export const DEFAULT_VIDEO_SETTINGS: VideoSettings = {
  aspect: 'portrait',
  quality: 'high',
  duration: 9,
  bpm: 120,
  motion: 'pulse',
  audio: true,
  showGuides: false,
  showMetadata: true,
}

const FPS = 30

/** 所有导出参数在进入帧循环前归一化，避免 UI 状态留下非法值。 */
export function normalizeVideoSettings(input: Partial<VideoSettings>): VideoSettings {
  const duration = Number(input.duration)
  const bpm = Number(input.bpm)
  return {
    aspect: input.aspect === 'square' ? 'square' : 'portrait',
    quality: input.quality === 'standard' ? 'standard' : 'high',
    duration: VIDEO_DURATIONS.includes(duration as (typeof VIDEO_DURATIONS)[number])
      ? duration
      : DEFAULT_VIDEO_SETTINGS.duration,
    bpm: VIDEO_BPMS.includes(bpm as (typeof VIDEO_BPMS)[number]) ? bpm : DEFAULT_VIDEO_SETTINGS.bpm,
    motion:
      input.motion === 'flow' || input.motion === 'cinematic'
        ? input.motion
        : DEFAULT_VIDEO_SETTINGS.motion,
    audio: input.audio !== false,
    showGuides: input.showGuides === true,
    showMetadata: input.showMetadata !== false,
  }
}

/** 时间线尺寸只取决于选项。帧数由整秒时长计算，保证音画终点一致。 */
export function videoDimensions(settings: VideoSettings): VideoDimensions {
  const high = settings.quality === 'high'
  // 按发布平台的成片规格直接取 9:16 的 1080×1920 / 720×1280，而不是从长边反推导致 1008 宽。
  const width = high ? 1080 : 720
  const height =
    settings.aspect === 'portrait'
      ? high
        ? 1920
        : 1280
      : high
        ? 1440
        : 960
  const durationMs = settings.duration * 1000
  const beatMs = 60_000 / settings.bpm
  return {
    width,
    height,
    fps: FPS,
    frames: Math.round((durationMs / 1000) * FPS),
    durationMs,
    beatMs,
    beats: Math.floor(durationMs / beatMs),
  }
}

export interface SceneTime {
  /** 曲线从 0 到 1 的绘制进度。 */
  progress: number
  /** 距离最近一次节拍的毫秒数。 */
  beatElapsed: number
  /** 当前节拍下标。 */
  beatIndex: number
  /** 绘制曲线阶段（结尾留出落版）。 */
  phase: 'intro' | 'draw' | 'hold'
  /** 当前帧的节拍能量，0–1。 */
  energy: number
}

export function introDuration(settings: VideoSettings): number {
  return Math.min(900, settings.duration * 1000 * 0.12)
}

export function drawEndAt(settings: VideoSettings): number {
  return settings.duration * 1000 - Math.min(1500, settings.duration * 1000 * 0.18)
}

function smoothstep(value: number): number {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}

/** 帧时间是纯函数：任何机器导出同一组参数都会得到相同节奏点。 */
export function sceneTimeAt(elapsedMs: number, settings: VideoSettings): SceneTime {
  const total = settings.duration * 1000
  const time = Math.max(0, Math.min(total, elapsedMs))
  const intro = introDuration(settings)
  const drawEnd = drawEndAt(settings)
  const phase: SceneTime['phase'] = time < intro ? 'intro' : time < drawEnd ? 'draw' : 'hold'
  const rawProgress = time < intro ? 0 : (time - intro) / (drawEnd - intro)
  // 平滑起步、匀速中段、缓停结尾，避免机械线性。
  const progress =
    phase === 'hold' ? 1 : phase === 'intro' ? 0 : 0.12 * smoothstep(rawProgress) + 0.88 * rawProgress
  const beatMs = 60_000 / settings.bpm
  const beatIndex = Math.floor(time / beatMs)
  const beatElapsed = time - beatIndex * beatMs
  const envelope = Math.exp((-beatElapsed / 90) * 2)
  const energy = Math.min(1, envelope * (beatIndex % 4 === 0 ? 1 : 0.68))
  return { progress, beatElapsed, beatIndex, phase, energy }
}

/** 画布随时间轻微呼吸；幅度限制在安全区，不切断主体曲线。 */
export function sceneScaleAt(elapsedMs: number, settings: VideoSettings): number {
  const total = settings.duration * 1000
  const time = Math.max(0, Math.min(total, elapsedMs))
  const t = time / Math.max(1, total)
  const pulseAmount = settings.motion === 'pulse' ? 0.026 : settings.motion === 'cinematic' ? 0.05 : 0
  const pulse = 1 - sceneTimeAt(time, settings).energy * pulseAmount
  const drift = settings.motion === 'flow' ? Math.sin(t * Math.PI * 2) * 0.025 : 0
  const settle = t > 0.86 ? (t - 0.86) * 0.025 : 0
  return Math.max(0.86, Math.min(1.07, pulse + drift + settle))
}

/** 以秒生成节拍冲击时间，供音符合成与测试复用。 */
export function beatTimes(settings: VideoSettings): number[] {
  const { durationMs, beatMs } = videoDimensions(settings)
  const times: number[] = []
  for (let t = 0; t < durationMs; t += beatMs) times.push(t / 1000)
  return times
}

/** 节拍重音：每四拍强一次，适合短视频剪辑。 */
export function isDownbeat(index: number): boolean {
  return index % 4 === 0
}

export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`
}
