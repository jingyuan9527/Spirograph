import { ArrayBufferTarget as Mp4Target, Muxer as Mp4Muxer } from 'mp4-muxer'
import { ArrayBufferTarget as WebmTarget, Muxer as WebmMuxer } from 'webm-muxer'
import type { GearConfig } from '@/types'
import { downloadBlob, safeFileName } from '@/lib/download'
import { synthesizeBeatTrack } from './audio'
import { buildSceneSource, renderVideoFrame } from './scene'
import {
  normalizeVideoSettings,
  videoDimensions,
  type VideoDimensions,
  type VideoSettings,
} from './timeline'

export type VideoFormat = 'mp4' | 'webm'

export interface ExportResult {
  blob: Blob
  filename: string
  format: VideoFormat
  width: number
  height: number
  durationMs: number
  frames: number
  bytes: number
  hasAudio: boolean
}

export interface ExportProgress {
  phase: 'preparing' | 'rendering' | 'encoding' | 'finalizing'
  frame: number
  totalFrames: number
  ratio: number
  message: string
}

export interface VideoCapabilities {
  webCodecs: boolean
  mp4: boolean
  webm: boolean
  preferred: VideoFormat | null
  reason: string
}

export interface ExportVideoOptions {
  config: GearConfig
  holeIndex: number
  settings: Partial<VideoSettings>
  signal?: AbortSignal
  onProgress?: (progress: ExportProgress) => void
}

interface EncoderHandle {
  format: VideoFormat
  width: number
  videoEncoder: VideoEncoder
  audioEncoder: AudioEncoder | null
  muxer: Mp4Muxer<Mp4Target> | WebmMuxer<WebmTarget>
  target: Mp4Target | WebmTarget
}

function assertUsable(dims: VideoDimensions): void {
  if (!Number.isFinite(dims.width) || !Number.isFinite(dims.height) || dims.width <= 0 || dims.height <= 0) {
    throw new Error('视频尺寸无效')
  }
  if (dims.width % 2 !== 0 || dims.height % 2 !== 0) {
    throw new Error('视频宽高必须为偶数，当前编码器无法处理')
  }
}

function avcCodec(width: number): string {
  return width >= 1080 ? 'avc1.640028' : 'avc1.4d0028'
}

function webmVideoCodec(): string {
  return 'vp09.00.10.08'
}

async function canEncodeVideo(codec: string, width: number, height: number): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false
  try {
    const result = await VideoEncoder.isConfigSupported({
      codec,
      width,
      height,
      bitrate: 8_000_000,
      framerate: 30,
    })
    return result.supported === true
  } catch (error) {
    console.warn('[video] 视频编码能力探测失败', { codec, width, height, error })
    return false
  }
}

async function canEncodeAudio(codec: string): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined') return false
  try {
    const result = await AudioEncoder.isConfigSupported({
      codec,
      sampleRate: 48_000,
      numberOfChannels: 1,
      bitrate: 128_000,
    })
    return result.supported === true
  } catch (error) {
    console.warn('[video] 音频编码能力探测失败', { codec, error })
    return false
  }
}

export async function detectVideoCapabilities(
  settingsInput: Partial<VideoSettings> = {},
): Promise<VideoCapabilities> {
  const settings = normalizeVideoSettings(settingsInput)
  const dims = videoDimensions(settings)
  assertUsable(dims)
  const webCodecs = typeof VideoEncoder !== 'undefined'
  if (!webCodecs) {
    return {
      webCodecs: false,
      mp4: false,
      webm: false,
      preferred: null,
      reason: '当前浏览器不支持 WebCodecs，无法离线逐帧导出视频',
    }
  }
  const mp4Video = await canEncodeVideo(avcCodec(dims.width), dims.width, dims.height)
  const mp4Audio = settings.audio ? await canEncodeAudio('mp4a.40.2') : true
  const mp4 = mp4Video && mp4Audio
  const webmVideo = await canEncodeVideo(webmVideoCodec(), dims.width, dims.height)
  const webmAudio = settings.audio ? await canEncodeAudio('opus') : true
  const webm = webmVideo && webmAudio
  let reason = ''
  if (!mp4 && !webm) {
    reason = '当前浏览器缺少 H.264/AAC 或 VP9/Opus 编码能力'
  } else if (!mp4) {
    reason = '当前浏览器不支持 H.264/AAC，将使用 VP9/Opus WebM'
  } else if (!webm) {
    reason = '当前浏览器支持 H.264/AAC，将导出平台兼容的 MP4'
  } else {
    reason = '支持 H.264/AAC MP4，并保留 VP9/Opus WebM 回退'
  }
  return { webCodecs, mp4, webm, preferred: mp4 ? 'mp4' : webm ? 'webm' : null, reason }
}

function createEncoder(
  format: VideoFormat,
  dims: VideoDimensions,
  settings: VideoSettings,
  onError: (error: Error) => void,
): EncoderHandle {
  const isMp4 = format === 'mp4'
  const videoCodec = isMp4 ? avcCodec(dims.width) : webmVideoCodec()
  const audioCodec = isMp4 ? 'mp4a.40.2' : 'opus'
  const muxer = isMp4
    ? new Mp4Muxer({
        target: new Mp4Target(),
        video: { codec: 'avc', width: dims.width, height: dims.height, frameRate: dims.fps },
        audio: settings.audio
          ? { codec: 'aac', numberOfChannels: 1, sampleRate: 48_000 }
          : undefined,
        fastStart: 'in-memory',
      })
    : new WebmMuxer({
        target: new WebmTarget(),
        video: { codec: 'V_VP9', width: dims.width, height: dims.height, frameRate: dims.fps },
        audio: settings.audio
          ? { codec: 'A_OPUS', numberOfChannels: 1, sampleRate: 48_000 }
          : undefined,
      })
  const target = muxer.target

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (isMp4) {
        ;(muxer as Mp4Muxer<Mp4Target>).addVideoChunk(chunk, meta)
      } else {
        ;(muxer as WebmMuxer<WebmTarget>).addVideoChunk(chunk, meta)
      }
    },
    error: (error) => onError(new Error(`${format.toUpperCase()} 视频编码失败：${error.message}`, { cause: error })),
  })
  videoEncoder.configure({
    codec: videoCodec,
    width: dims.width,
    height: dims.height,
    bitrate: settings.quality === 'high' ? 10_000_000 : 5_500_000,
    framerate: dims.fps,
    latencyMode: 'quality',
  })

  const audioEncoder = settings.audio
    ? new AudioEncoder({
        output: (chunk, meta) => {
          if (isMp4) {
            ;(muxer as Mp4Muxer<Mp4Target>).addAudioChunk(chunk, meta)
          } else {
            ;(muxer as WebmMuxer<WebmTarget>).addAudioChunk(chunk, meta)
          }
        },
        error: (error) =>
          onError(new Error(`${format.toUpperCase()} 音频编码失败：${error.message}`, { cause: error })),
      })
    : null
  audioEncoder?.configure({
    codec: audioCodec,
    sampleRate: 48_000,
    numberOfChannels: 1,
    bitrate: 128_000,
  })

  return { format, width: dims.width, videoEncoder, audioEncoder, muxer, target }
}

function abortError(): Error {
  return new Error('已取消视频导出')
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError()
}

async function encodeVideo(
  format: VideoFormat,
  source: ReturnType<typeof buildSceneSource>,
  settings: VideoSettings,
  dims: VideoDimensions,
  signal?: AbortSignal,
  onProgress?: (progress: ExportProgress) => void,
): Promise<ExportResult> {
  const canvas = document.createElement('canvas')
  canvas.width = dims.width
  canvas.height = dims.height
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('无法创建视频合成画布（2D 上下文不可用）')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'

  let encoderError: Error | null = null
  const handle = createEncoder(format, dims, settings, (error) => {
    encoderError = error
  })
  let audioData: AudioData | null = null

  try {
    onProgress?.({ phase: 'preparing', frame: 0, totalFrames: dims.frames, ratio: 0, message: '准备逐帧画面' })
    throwIfAborted(signal)

    if (settings.audio && handle.audioEncoder) {
      const samples = synthesizeBeatTrack(settings)
      const pcm = new Float32Array(samples.length)
      pcm.set(samples)
      audioData = new AudioData({
        format: 'f32-planar',
        sampleRate: 48_000,
        numberOfFrames: pcm.length,
        numberOfChannels: 1,
        timestamp: 0,
        data: pcm,
      })
      handle.audioEncoder.encode(audioData)
    }

    const frameDuration = Math.round(1_000_000 / dims.fps)
    for (let frame = 0; frame < dims.frames; frame++) {
      throwIfAborted(signal)
      if (encoderError) throw encoderError
      const elapsedMs = (frame * 1000) / dims.fps
      renderVideoFrame(ctx, dims.width, dims.height, source, elapsedMs, settings)
      const videoFrame = new VideoFrame(canvas, {
        timestamp: frame * frameDuration,
        duration: frameDuration,
      })
      const keyFrame = frame % dims.fps === 0 || frame === dims.frames - 1
      handle.videoEncoder.encode(videoFrame, { keyFrame })
      videoFrame.close()
      const ratio = (frame + 1) / dims.frames
      onProgress?.({
        phase: 'encoding',
        frame: frame + 1,
        totalFrames: dims.frames,
        ratio,
        message: `编码画面 ${frame + 1}/${dims.frames}`,
      })
      // 主动让出事件循环，让取消按钮与进度 UI 保持响应。
      if (frame % 3 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0))
      if (handle.videoEncoder.encodeQueueSize > 8) {
        await handle.videoEncoder.flush()
      }
    }
    throwIfAborted(signal)
    await handle.videoEncoder.flush()
    await handle.audioEncoder?.flush()
    if (encoderError) throw encoderError
    onProgress?.({
      phase: 'finalizing',
      frame: dims.frames,
      totalFrames: dims.frames,
      ratio: 1,
      message: '封装视频文件',
    })
    handle.muxer.finalize()
    const buffer = handle.target instanceof Mp4Target ? (handle.target as Mp4Target).buffer : (handle.target as WebmTarget).buffer
    if (!buffer) throw new Error('视频封装未返回数据')
    const mime = format === 'mp4' ? 'video/mp4' : 'video/webm'
    const extension = format === 'mp4' ? 'mp4' : 'webm'
    const blob = new Blob([buffer], { type: mime })
    const filename = `${safeFileName(source.config.name)}-${settings.duration}s-${settings.bpm}bpm.${extension}`
    return {
      blob,
      filename,
      format,
      width: dims.width,
      height: dims.height,
      durationMs: dims.durationMs,
      frames: dims.frames,
      bytes: blob.size,
      hasAudio: settings.audio,
    }
  } finally {
    audioData?.close()
    try {
      if (handle.videoEncoder.state !== 'closed') handle.videoEncoder.close()
    } catch (error) {
      console.warn('[video] 关闭视频编码器失败', { format, error })
    }
    try {
      if (handle.audioEncoder && handle.audioEncoder.state !== 'closed') handle.audioEncoder.close()
    } catch (error) {
      console.warn('[video] 关闭音频编码器失败', { format, error })
    }
  }
}

export async function exportVideo(options: ExportVideoOptions): Promise<ExportResult> {
  const settings = normalizeVideoSettings(options.settings)
  const dims = videoDimensions(settings)
  const capabilities = await detectVideoCapabilities(settings)
  if (!capabilities.preferred) {
    throw new Error(`${capabilities.reason}。请使用最新版 Chrome / Edge。`)
  }
  const source = buildSceneSource(options.config, options.holeIndex)
  const attempts: VideoFormat[] = [capabilities.preferred]
  if (capabilities.preferred === 'mp4' && capabilities.webm) attempts.push('webm')
  let lastError: unknown
  for (const format of attempts) {
    try {
      console.info('[video] 开始离线导出', {
        format,
        width: dims.width,
        height: dims.height,
        frames: dims.frames,
        durationMs: dims.durationMs,
        bpm: settings.bpm,
        audio: settings.audio,
      })
      return await encodeVideo(format, source, settings, dims, options.signal, options.onProgress)
    } catch (error) {
      lastError = error
      if (options.signal?.aborted) throw error
      console.error('[video] 导出尝试失败', { format, settings, dims }, error)
    }
  }
  const reason = lastError instanceof Error ? lastError.message : String(lastError)
  throw new Error(`视频导出失败：${reason}`)
}

export function downloadExport(result: ExportResult): void {
  downloadBlob(result.blob, result.filename)
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
