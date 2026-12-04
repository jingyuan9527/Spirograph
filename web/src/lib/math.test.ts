import { describe, expect, it } from 'vitest'
import renderCases from '@shared/render-cases.json'
import { computeBBox, derive, lobes, samplePoints } from './math'
import type { GearConfig } from '@/types'

interface RenderCase {
  name: string
  config: GearConfig
  holeIndex: number
  expect: {
    lobes: number
    sampleCount: number
    tEnd: number
    bbox: { minX: number; minY: number; maxX: number; maxY: number }
  }
}

const cases = (renderCases as unknown as { cases: RenderCase[] }).cases

describe('共享几何夹具', () => {
  for (const item of cases) {
    it(item.name, () => {
      const derived = derive(item.config, item.holeIndex)
      expect(lobes(item.config)).toBe(item.expect.lobes)
      expect(derived.sampleCount).toBe(item.expect.sampleCount)
      expect(derived.tEnd).toBeCloseTo(item.expect.tEnd, 6)
      expect(Math.abs(derived.bbox.minX - item.expect.bbox.minX)).toBeLessThan(0.5)
      expect(Math.abs(derived.bbox.minY - item.expect.bbox.minY)).toBeLessThan(0.5)
      expect(Math.abs(derived.bbox.maxX - item.expect.bbox.maxX)).toBeLessThan(0.5)
      expect(Math.abs(derived.bbox.maxY - item.expect.bbox.maxY)).toBeLessThan(0.5)
    })
  }

  it('完整闭合曲线首尾重合', () => {
    const points = samplePoints(cases[0].config, cases[0].holeIndex)
    expect(points.length).toBe(cases[0].expect.sampleCount + 1)
    const first = points[0]
    const last = points[points.length - 1]
    expect(first.x).toBeCloseTo(last.x, 6)
    expect(first.y).toBeCloseTo(last.y, 6)
  })

  it('包围盒对空点集退化为零', () => {
    expect(computeBBox([])).toEqual({ minX: 0, minY: 0, maxX: 0, maxY: 0 })
  })
})
