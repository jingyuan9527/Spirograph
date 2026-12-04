import { describe, expect, it } from 'vitest'
import { buildSVG, computeLayout } from './exporter'
import { computeBBox, samplePoints } from './math'
import { normalizeGear } from './validate'
import type { GearConfig } from '@/types'

const sample = normalizeGear({
  schemaVersion: 1,
  id: 'export-test',
  name: '导出测试',
  mode: 'inner',
  baseTeeth: 110,
  rollingTeeth: 66,
  penHoles: [0.24, 0.4, 0.56, 0.7],
  defaults: { holeIndex: 2, color: '#22d3ee', lineWidth: 1.5 },
})

const points = samplePoints(sample as GearConfig, 2)
const bbox = computeBBox(points)

describe('SVG 导出', () => {
  it('包含 path、尺寸与命名空间', () => {
    const svg = buildSVG(points, bbox, { color: '#22d3ee', lineWidth: 1.5 }, 'transparent')
    expect(svg.startsWith('<svg')).toBe(true)
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(svg).toContain('<path')
    expect(svg).not.toContain('<rect')
  })

  it('深色背景带矩形底色', () => {
    const svg = buildSVG(points, bbox, { color: '#22d3ee', lineWidth: 1.5 }, 'dark')
    expect(svg).toContain('<rect')
    expect(svg).toContain('#0b0f14')
  })

  it('布局保持长边并加边距', () => {
    const layout = computeLayout(bbox, 1024, { color: '#22d3ee', lineWidth: 1.5 })
    expect(Math.max(layout.width, layout.height)).toBe(1024)
    expect(layout.viewWidth).toBeGreaterThan(bbox.maxX - bbox.minX)
  })
})