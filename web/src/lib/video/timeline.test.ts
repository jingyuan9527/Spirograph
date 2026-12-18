import { describe, expect, it } from 'vitest'
import {
  DEFAULT_VIDEO_SETTINGS,
  beatTimes,
  drawEndAt,
  formatSeconds,
  isDownbeat,
  normalizeVideoSettings,
  sceneScaleAt,
  sceneTimeAt,
  videoDimensions,
} from './timeline'

describe('video timeline', () => {
  it('normalizes invalid settings', () => {
    const result = normalizeVideoSettings({ duration: 99, bpm: 1, aspect: 'portrait', quality: 'high' })
    expect(result.duration).toBe(DEFAULT_VIDEO_SETTINGS.duration)
    expect(result.bpm).toBe(DEFAULT_VIDEO_SETTINGS.bpm)
  })

  it('produces deterministic portrait frame counts', () => {
    const settings = normalizeVideoSettings(DEFAULT_VIDEO_SETTINGS)
    const dims = videoDimensions(settings)
    expect(dims.width).toBe(1080)
    expect(dims.height).toBe(1920)
    expect(dims.frames).toBe(270)
    expect(videoDimensions({ ...settings, quality: 'standard' }).width).toBe(720)
    expect(videoDimensions({ ...settings, quality: 'standard' }).height).toBe(1280)
    expect(videoDimensions({ ...settings, aspect: 'square', quality: 'high' })).toMatchObject({
      width: 1080,
      height: 1440,
    })
  })

  it('maps progress monotonically and holds the final frame', () => {
    const settings = normalizeVideoSettings(DEFAULT_VIDEO_SETTINGS)
    let prev = -1
    for (let i = 0; i <= 270; i++) {
      const state = sceneTimeAt((i / 270) * 9000, settings)
      expect(state.progress).toBeGreaterThanOrEqual(prev)
      prev = state.progress
    }
    expect(sceneTimeAt(drawEndAt(settings), settings).progress).toBe(1)
    expect(sceneTimeAt(9000, settings).phase).toBe('hold')
  })

  it('generates beat times and downbeats', () => {
    const settings = normalizeVideoSettings(DEFAULT_VIDEO_SETTINGS)
    expect(beatTimes(settings).length).toBe(18)
    expect(isDownbeat(0)).toBe(true)
    expect(isDownbeat(1)).toBe(false)
  })

  it('keeps scale within safe ranges', () => {
    const settings = normalizeVideoSettings(DEFAULT_VIDEO_SETTINGS)
    for (const t of [0, 500, 4500, 9000]) {
      const scale = sceneScaleAt(t, settings)
      expect(scale).toBeGreaterThanOrEqual(0.86)
      expect(scale).toBeLessThanOrEqual(1.07)
    }
    expect(formatSeconds(9000)).toBe('9.0s')
  })
})
