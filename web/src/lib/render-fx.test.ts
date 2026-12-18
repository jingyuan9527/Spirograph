import { describe, expect, it } from 'vitest'
import {
  COMPACT_PIXEL_RATIO,
  MAX_PIXEL_RATIO,
  PULSE_DURATION_MS,
  STAMP_DURATION_MS,
  STAMP_RING_MS,
  clamp01,
  computeSceneLayout,
  curveIndexForProgress,
  easeOutCubic,
  pulseState,
  resolvePixelRatio,
  sceneExtent,
  stampState,
} from './render-fx'
import { paletteFor, penTipPoint } from './render'
import { normalizeGear } from './validate'
import type { GearConfig } from '@/types'

const sample = normalizeGear({
  schemaVersion: 1,
  id: 'fx-test',
  name: '效果测试',
  mode: 'inner',
  baseTeeth: 96,
  rollingTeeth: 36,
  penHoles: [0.3, 0.5, 0.7],
  defaults: { holeIndex: 1, color: '#22d3ee', lineWidth: 1.5 },
}) as GearConfig

describe('节拍脉冲包络', () => {
  it('起始最亮并单调衰减', () => {
    const start = pulseState(0)
    expect(start.energy).toBe(1)
    expect(start.alpha).toBe(1)
    expect(start.ripple).toBe(0)

    const middle = pulseState(PULSE_DURATION_MS / 2)
    expect(middle.energy).toBeGreaterThan(0)
    expect(middle.energy).toBeLessThan(start.energy)
    expect(middle.alpha).toBeLessThan(start.alpha)
    expect(middle.ripple).toBeGreaterThan(start.ripple)
  })

  it('结束后回到静止态，非法时间安全回退', () => {
    for (const elapsed of [
      PULSE_DURATION_MS,
      PULSE_DURATION_MS + 50,
      null,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      -1,
    ]) {
      const state = pulseState(elapsed)
      expect(state.energy).toBe(0)
      expect(state.alpha).toBe(0)
    }
    expect(pulseState(0, 0).energy).toBe(0)
  })
})

describe('完成定印状态', () => {
  it('随耗时展开并最终落定', () => {
    const mid = stampState(STAMP_DURATION_MS / 2, false)
    expect(mid.appear).toBeGreaterThan(0)
    expect(mid.settled).toBe(false)

    const done = stampState(STAMP_DURATION_MS + 10, false)
    expect(done.appear).toBe(1)
    expect(done.settled).toBe(true)
  })

  it('reducedMotion 下直接呈现静态定印', () => {
    const state = stampState(0, true)
    expect(state.appear).toBe(1)
    expect(state.settled).toBe(true)
    expect(state.ringAlpha).toBe(0)
  })

  it('扩散墨环在 STAMP_RING_MS 后完全消失', () => {
    expect(stampState(STAMP_RING_MS + 1, false).ringAlpha).toBe(0)
    expect(stampState(0, false).ringAlpha).toBeGreaterThan(0)
  })

  it('未完成时不显示', () => {
    expect(stampState(null, false).appear).toBe(0)
    expect(stampState(Number.NaN, false).appear).toBe(0)
    expect(stampState(Number.NaN, true).appear).toBe(0)
  })
})

describe('进度与采样下标', () => {
  it('边界与单点安全', () => {
    expect(curveIndexForProgress(0, 101)).toBe(0)
    expect(curveIndexForProgress(1, 101)).toBe(100)
    expect(curveIndexForProgress(0.5, 101)).toBe(50)
    expect(curveIndexForProgress(2, 101)).toBe(100)
    expect(curveIndexForProgress(-1, 101)).toBe(0)
    expect(curveIndexForProgress(0.5, 1)).toBe(0)
    expect(curveIndexForProgress(Number.NaN, 101)).toBe(0)
  })
})

describe('像素比与缩放', () => {
  it('按设备 DPR 提升清晰度并封顶', () => {
    expect(resolvePixelRatio(1)).toBe(1)
    expect(resolvePixelRatio(1.5)).toBe(1.5)
    expect(resolvePixelRatio(3)).toBe(MAX_PIXEL_RATIO)
    expect(resolvePixelRatio(0)).toBe(1)
  })

  it('紧凑屏与省电模式降低上限', () => {
    expect(resolvePixelRatio(3, { compact: true })).toBe(COMPACT_PIXEL_RATIO)
    expect(resolvePixelRatio(3, { lowPower: true })).toBe(COMPACT_PIXEL_RATIO)
    expect(resolvePixelRatio(1.2, { compact: true })).toBe(1.2)
  })
})

describe('场景布局', () => {
  it('对称居中并保留内外切范围', () => {
    const inner = computeSceneLayout(sample, 800, 600)
    expect(inner.centerX).toBe(400)
    expect(inner.centerY).toBe(300)
    expect(inner.scale).toBeGreaterThan(0)
    expect(inner.span).toBeGreaterThan(sceneExtent(sample))
    expect(inner.scale).toBeCloseTo(Math.min(800 / inner.span, 600 / inner.span), 8)
  })

  it('外切范围覆盖滚动齿轮最远点', () => {
    const outer = normalizeGear({ ...sample, mode: 'outer', baseTeeth: 60, rollingTeeth: 24 }) as GearConfig
    const extent = sceneExtent(outer)
    expect(extent).toBeGreaterThanOrEqual(outer.baseTeeth + outer.rollingTeeth * 2)
    expect(computeSceneLayout(outer, 0, 600).scale).toBe(0)
  })
})

describe('数值工具', () => {
  it('clamp01 与 easeOutCubic 稳定收敛', () => {
    expect(clamp01(-2)).toBe(0)
    expect(clamp01(2)).toBe(1)
    expect(clamp01(Number.NaN)).toBe(0)
    expect(easeOutCubic(0)).toBe(0)
    expect(easeOutCubic(1)).toBe(1)
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875, 6)
  })
})

describe('调色板与笔尖', () => {
  it('保留旧字段并补充仪器层级色', () => {
    const dark = paletteFor('dark', '#22d3ee')
    expect(dark.accent).toBe('#22d3ee')
    expect(dark.gearStroke).toBeTruthy()
    expect(dark.ringEdge).toBeTruthy()
    expect(dark.signal).toBeTruthy()
    const light = paletteFor('light', '#22d3ee')
    expect(light.accent).toBe('#22d3ee')
    expect(light.guide).not.toBe(dark.guide)
  })

  it('笔尖位于滚动轮孔位处', () => {
    const p = penTipPoint(sample, 0.4, 1)
    expect(Number.isFinite(p.x)).toBe(true)
    expect(Number.isFinite(p.y)).toBe(true)
  })
})
