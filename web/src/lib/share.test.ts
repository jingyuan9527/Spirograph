import { describe, expect, it } from 'vitest'
import { buildShareLink, decodeGear, encodeGear } from './share'
import { normalizeGear } from './validate'
import type { GearConfig } from '@/types'

const sample: GearConfig = normalizeGear({
  schemaVersion: 1,
  id: 'share-test',
  name: '分享测试',
  mode: 'inner',
  baseTeeth: 96,
  rollingTeeth: 36,
  penHoles: [0.3, 0.5, 0.7],
})

describe('分享编码', () => {
  it('base64url 往返一致', () => {
    const encoded = encodeGear(sample)
    expect(encoded).not.toContain('=')
    const restored = decodeGear(encoded)
    expect(restored.id).toBe(sample.id)
    expect(restored.baseTeeth).toBe(96)
    expect(restored.penHoles).toHaveLength(3)
  })

  it('链接带 #g= 片段', () => {
    const url = buildShareLink(sample, 'https://example.com/app/')
    expect(url.startsWith('https://example.com/app/#g=')).toBe(true)
  })

  it('非法内容抛出错误', () => {
    expect(() => decodeGear('!!!')).toThrow()
    expect(() => decodeGear('YWJj')).toThrow()
  })
})