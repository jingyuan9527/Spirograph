import { lobes, gcd } from '@/lib/math'
import type { GearCategory, GearConfig, Issue } from '@/types'

export const CATEGORY_LABELS: Record<GearCategory, string> = {
  rose: '经典玫瑰',
  star: '星形尖角',
  snowflake: '雪花花边',
  geometry: '几何对称',
  dense: '繁密细线',
  minimal: '简约大孔',
}

export const CATEGORY_ORDER: GearCategory[] = ['rose', 'star', 'snowflake', 'geometry', 'dense', 'minimal']

export const CATEGORY_HINTS: Record<GearCategory, string> = {
  rose: '多瓣交织的经典花形',
  star: '尖角外放，笔孔贴近齿缘',
  snowflake: '外切冰晶感，边纹细密',
  geometry: '低笔孔、对称素净',
  dense: '高齿数细线，适合叠色',
  minimal: '大孔少瓣，留白明显',
}

const COLOR_RE = /^#[0-9a-fA-F]{6}$/

/** 填充可选字段，保证下游拿到完整配置。 */
export function normalizeGear(config: GearConfig): GearConfig {
  const normalized: GearConfig = {
    ...config,
    schemaVersion: config.schemaVersion || 1,
    name: (config.name || '').trim() || '未命名齿轮',
    penHoles: Array.isArray(config.penHoles) ? config.penHoles.map((v) => Number(v)) : [],
    defaults: { ...(config.defaults || {}) },
    meta: { ...(config.meta || {}) },
  }
  const defaults = normalized.defaults!
  if (defaults.holeIndex == undefined) defaults.holeIndex = 0
  if (!defaults.color) defaults.color = '#22d3ee'
  if (!defaults.lineWidth) defaults.lineWidth = 1.5
  if (!defaults.speed) defaults.speed = 1
  if (!normalized.meta!.source) normalized.meta!.source = 'user'
  return normalized
}

/** 与 Go internal/gear/validate.go 保持同一口径。 */
export function validateGear(config: GearConfig): Issue[] {
  const issues: Issue[] = []
  const add = (code: string, field: string, message: string) => issues.push({ code, field, message })

  if (config.schemaVersion !== 1) add('E_SCHEMA', 'schemaVersion', `不支持的 schemaVersion: ${config.schemaVersion}`)
  if (config.mode !== 'inner' && config.mode !== 'outer') add('E_SCHEMA', 'mode', 'mode 必须是 inner 或 outer')
  if (!Number.isInteger(config.baseTeeth) || config.baseTeeth < 12 || config.baseTeeth > 240) {
    add('E_TEETH_RANGE', 'baseTeeth', '基准齿数必须是 12–240 的整数')
  }
  if (!Number.isInteger(config.rollingTeeth) || config.rollingTeeth < 4 || config.rollingTeeth > 240) {
    add('E_TEETH_RANGE', 'rollingTeeth', '滚动齿数必须是 4–240 的整数')
  }
  if (config.mode === 'inner' && config.rollingTeeth >= config.baseTeeth) {
    add('E_MODE_RATIO', 'rollingTeeth', '内切模式要求滚动齿数小于基准齿数')
  }

  if (config.penHoles.length === 0) {
    add('E_PENHOLES_EMPTY', 'penHoles', '至少需要一个笔孔')
  } else if (config.penHoles.length > 6) {
    add('E_HOLE_RANGE', 'penHoles', '笔孔最多 6 个')
  } else {
    config.penHoles.forEach((h, i) => {
      if (!Number.isFinite(h) || h < 0.08 || h > 0.96) {
        add('E_HOLE_RANGE', `penHoles[${i}]`, '笔孔比例必须在 0.08–0.96 之间')
      }
    })
  }

  const defaults = config.defaults
  if (defaults) {
    if (defaults.holeIndex != undefined) {
      if (!Number.isInteger(defaults.holeIndex) || defaults.holeIndex < 0 || defaults.holeIndex >= config.penHoles.length) {
        add('E_HOLE_RANGE', 'defaults.holeIndex', '默认笔孔索引超出范围')
      }
    }
    if (defaults.color && !COLOR_RE.test(defaults.color)) add('E_STYLE_RANGE', 'defaults.color', '颜色必须是 #RRGGBB 格式')
    if (defaults.lineWidth != undefined && (defaults.lineWidth < 0.5 || defaults.lineWidth > 6)) {
      add('E_STYLE_RANGE', 'defaults.lineWidth', '线宽必须在 0.5–6 之间')
    }
    if (defaults.speed != undefined && (defaults.speed < 0.25 || defaults.speed > 8)) {
      add('E_STYLE_RANGE', 'defaults.speed', '速度必须在 0.25–8 之间')
    }
  }

  const category = config.meta?.category
  if (category && !CATEGORY_LABELS[category]) add('E_CATEGORY', 'meta.category', '未知的预设分类')

  const teethOK =
    config.baseTeeth >= 12 &&
    config.baseTeeth <= 240 &&
    config.rollingTeeth >= 4 &&
    config.rollingTeeth <= 240 &&
    (config.mode !== 'inner' || config.rollingTeeth < config.baseTeeth)
  if (teethOK) {
    const lace = lobes(config)
    if (lace < 3 || lace > 80) add('E_LOBES_RANGE', 'lobes', `花瓣数 ${lace} 超出 3–80 的可读范围`)
    if (config.mode === 'inner') {
      const gap = (config.baseTeeth - config.rollingTeeth) / config.rollingTeeth
      if (gap > 30) add('E_NEAR_CIRCLE', 'rollingTeeth', '内切齿比差过大，曲线近似为圆')
    }
  }
  return issues
}

export function isValidGear(config: GearConfig): boolean {
  return validateGear(config).length === 0
}

export function signatureParts(config: GearConfig, holeIndex: number): string {
  const g = gcd(config.baseTeeth, config.rollingTeeth) || 1
  const ratio = config.penHoles[holeIndex] ?? 0
  return `${config.mode}|${config.baseTeeth / g}|${config.rollingTeeth / g}|${ratio.toFixed(2)}`
}

export function signature(config: GearConfig, holeIndex: number): string {
  return signatureParts(config, holeIndex)
}

/** 在当前库中查找同签名条目。 */
export function findDuplicate(config: GearConfig, holeIndex: number, library: GearConfig[]): GearConfig | undefined {
  const target = signatureParts(config, holeIndex)
  for (const item of library) {
    const idx = item.defaults?.holeIndex ?? 0
    if (signatureParts(item, idx) === target) return item
  }
  return undefined
}

export function issuesText(issues: Issue[]): string {
  return issues.map((i) => i.message).join('；')
}