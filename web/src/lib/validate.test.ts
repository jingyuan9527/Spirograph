import { describe, expect, it } from 'vitest'
import validationCases from '@shared/validation-cases.json'
import { normalizeGear, signature, validateGear } from './validate'
import type { GearConfig, Issue } from '@/types'

interface ValidationCase {
  name: string
  config: GearConfig
  expect: { valid: boolean; codes: string[] }
}

const cases = (validationCases as unknown as { cases: ValidationCase[] }).cases

describe('共享校验夹具', () => {
  for (const item of cases) {
    it(item.name, () => {
      const issues: Issue[] = validateGear(normalizeGear(item.config))
      expect(issues.length === 0).toBe(item.expect.valid)
      const codes = new Set(issues.map((i) => i.code))
      for (const code of item.expect.codes) expect(codes.has(code)).toBe(true)
    })
  }

  it('规范化补全默认样式', () => {
    const gear = normalizeGear(cases[0].config)
    expect(gear.defaults?.color).toBeTruthy()
    expect(gear.defaults?.lineWidth).toBeGreaterThan(0)
    expect(gear.defaults?.speed).toBeGreaterThan(0)
  })

  it('签名随笔孔变化', () => {
    const gear = normalizeGear(cases[0].config)
    expect(signature(gear, 0)).not.toBe(signature(gear, gear.penHoles.length - 1))
  })
})