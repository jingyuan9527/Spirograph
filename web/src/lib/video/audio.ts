import { beatTimes, isDownbeat, type VideoSettings } from './timeline'

const SAMPLE_RATE = 48_000
const MASTER_GAIN = 0.24

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function fadeEnvelope(time: number, start: number, duration: number): number {
  const t = time - start
  if (t < 0 || t > duration) return 0
  const attack = Math.min(1, t / 0.012)
  const release = Math.max(0, 1 - t / duration)
  return attack * release * release
}

/**
 * 生成可直接编码的 16-bit PCM 节拍音轨。音色只用正弦和低量噪声近似底鼓/高频点击，
 * 不依赖任何外部音频文件；所有结果由 BPM 与时长确定。
 */
export function synthesizeBeatTrack(settings: VideoSettings): Float32Array<ArrayBuffer> {
  const sampleRate = SAMPLE_RATE
  const length = Math.round((settings.duration * 1000 * sampleRate) / 1000)
  const track = new Float32Array(new ArrayBuffer(length * Float32Array.BYTES_PER_ELEMENT))
  const beatMs = 60_000 / settings.bpm
  for (const beat of beatTimes(settings)) {
    const downbeat = isDownbeat(Math.round((beat * 1000) / beatMs))
    const kickDuration = downbeat ? 0.34 : 0.22
    const kickGain = downbeat ? 0.8 : 0.42
    const start = Math.round(beat * sampleRate)
    const count = Math.min(length - start, Math.round(kickDuration * sampleRate))
    for (let i = 0; i < count; i++) {
      const t = i / sampleRate
      const env = fadeEnvelope(t, 0, kickDuration) * kickGain
      const phase = 2 * Math.PI * (92 * t - 180 * t * t)
      const tone = Math.sin(phase) * 0.78 + Math.sin(phase * 2.04) * 0.12
      // 高频 click 用来给节拍对齐提供清晰瞬态。
      const clickEnv = Math.exp(-t * 90)
      const click = Math.sin(2 * Math.PI * 2200 * t) * clickEnv * 0.12
      track[start + i] += (tone + click) * env
    }
    if (downbeat) {
      const accentStart = Math.round((beat + 0.16) * sampleRate)
      const accentCount = Math.min(length - accentStart, Math.round(0.16 * sampleRate))
      for (let i = 0; i < accentCount; i++) {
        const t = i / sampleRate
        const env = fadeEnvelope(t, 0, 0.16) * 0.2
        const tone = Math.sin(2 * Math.PI * 980 * t) * 0.35 + Math.sin(2 * Math.PI * 1470 * t) * 0.18
        track[accentStart + i] += tone * env
      }
    }
  }
  for (let i = 0; i < track.length; i++) track[i] = clamp(track[i] * MASTER_GAIN, -0.95, 0.95)
  return track
}

function writeAscii(view: DataView, offset: number, value: string): void {
  for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i))
}

/** 16-bit mono PCM WAV，用于不依赖 AudioEncoder 的可靠回退。 */
export function encodePcmWav(samples: Float32Array, sampleRate = SAMPLE_RATE): Uint8Array {
  const dataBytes = samples.length * 2
  const buffer = new ArrayBuffer(44 + dataBytes)
  const view = new DataView(buffer)
  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  writeAscii(view, 8, 'WAVE')
  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeAscii(view, 36, 'data')
  view.setUint32(40, dataBytes, true)
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(44 + i * 2, Math.round(clamp(samples[i], -1, 1) * 0x7fff), true)
  }
  return new Uint8Array(buffer)
}
