import { describe, expect, it } from 'vitest'
import { PRESETS } from '@/lib/presets'
import { samplePoints } from '@/lib/math'
import { sceneExtent } from '@/lib/render-fx'
import { computeStageCamera, computeVideoComposition, type VideoRect } from './layout'
import { DEFAULT_VIDEO_SETTINGS, normalizeVideoSettings, type VideoSettings } from './timeline'

function inside(rect: VideoRect, x: number, y: number): boolean {
  return (
    x >= rect.x - 1e-9 &&
    x <= rect.x + rect.width + 1e-9 &&
    y >= rect.y - 1e-9 &&
    y <= rect.y + rect.height + 1e-9
  )
}

describe('video composition safe area', () => {
  it('keeps portrait platform chrome outside the visual system', () => {
    const composition = computeVideoComposition({
      ...DEFAULT_VIDEO_SETTINGS,
      aspect: 'portrait',
    })
    expect(composition.safe.x + composition.safe.width).toBeLessThanOrEqual(
      1 - composition.rightReserve + 1e-9,
    )
    expect(composition.safe.y + composition.safe.height).toBeLessThanOrEqual(
      1 - composition.bottomReserve + 1e-9,
    )
    expect(composition.stage.x).toBeGreaterThanOrEqual(composition.safe.x)
    expect(composition.stage.y).toBeGreaterThanOrEqual(composition.safe.y)
    expect(composition.stage.x + composition.stage.width).toBeLessThanOrEqual(
      composition.safe.x + composition.safe.width + 1e-9,
    )
    expect(composition.stage.y + composition.stage.height).toBeLessThanOrEqual(
      composition.safe.y + composition.safe.height + 1e-9,
    )
    const safeBottom = composition.safe.y + composition.safe.height
    expect(composition.signal.y).toBeLessThan(safeBottom)
    expect(composition.title.metaY).toBeLessThan(safeBottom)
    expect(composition.title.nameY - composition.title.brandY).toBeGreaterThan(
      composition.title.nameSize * 0.8,
    )
    expect(composition.title.metaY - composition.title.nameY).toBeGreaterThan(
      composition.title.metaSize * 0.8,
    )
  })

  it('centers the camera in the stage and scales the curve to fill it', () => {
    const settings = normalizeVideoSettings(DEFAULT_VIDEO_SETTINGS)
    const composition = computeVideoComposition(settings)
    const preset = PRESETS[0]
    const points = samplePoints(preset, preset.defaults?.holeIndex ?? 0)
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const point of points) {
      minX = Math.min(minX, point.x)
      maxX = Math.max(maxX, point.x)
      minY = Math.min(minY, point.y)
      maxY = Math.max(maxY, point.y)
    }
    const camera = computeStageCamera({ minX, maxX, minY, maxY }, sceneExtent(preset), settings)
    expect(camera.centerX).toBeCloseTo(composition.stage.x + composition.stage.width / 2, 6)
    expect(camera.centerY).toBeCloseTo(composition.stage.y + composition.stage.height / 2, 6)
    expect(camera.scale).toBeGreaterThan(0)
    const curveOccupancy = Math.max(maxX - minX, maxY - minY) * camera.scale
    expect(curveOccupancy).toBeGreaterThan(composition.stage.width * 0.6)
  })

  it('keeps every preset and pen hole curve inside the stage', () => {
    for (const aspect of ['portrait', 'square'] as const) {
      const settings: VideoSettings = normalizeVideoSettings({ ...DEFAULT_VIDEO_SETTINGS, aspect })
      const composition = computeVideoComposition(settings)
      const width = 1080
      const height = 1920
      for (const preset of PRESETS) {
        const extent = sceneExtent(preset)
        let minX = Infinity
        let maxX = -Infinity
        let minY = Infinity
        let maxY = -Infinity
        for (let holeIndex = 0; holeIndex < preset.penHoles.length; holeIndex++) {
          for (const point of samplePoints(preset, holeIndex)) {
            minX = Math.min(minX, point.x)
            maxX = Math.max(maxX, point.x)
            minY = Math.min(minY, point.y)
            maxY = Math.max(maxY, point.y)
          }
        }
        const camera = computeStageCamera(
          { minX, maxX, minY, maxY },
          extent,
          settings,
        )
        const cx = camera.centerX
        const cy = camera.centerY
        const centerModelX = (minX + maxX) / 2
        const centerModelY = (minY + maxY) / 2
        const left = (cx * width + (minX - centerModelX) * camera.scale * width) / width
        const right = (cx * width + (maxX - centerModelX) * camera.scale * width) / width
        const top = (cy * height + (minY - centerModelY) * camera.scale * width) / height
        const bottom = (cy * height + (maxY - centerModelY) * camera.scale * width) / height
        // 同一预设的全部笔孔合并包围盒后，屏幕像素仍必须落在归一化舞台内。
        expect(
          inside(composition.stage, left, top),
        ).toBe(true)
        expect(
          inside(composition.stage, right, bottom),
        ).toBe(true)
      }
    }
  })
})
