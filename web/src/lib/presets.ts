import { normalizeGear, validateGear, CATEGORY_ORDER } from '@/lib/validate'
import type { GearCategory, GearConfig } from '@/types'

const modules = import.meta.glob('../../../shared/gears/*.json', { eager: true, import: 'default' }) as Record<
  string,
  GearConfig
>

const entries = Object.entries(modules).sort(([a], [b]) => a.localeCompare(b))

export const PRESETS: GearConfig[] = entries.map(([path, raw]) => {
  const config = normalizeGear(raw)
  const issues = validateGear(config)
  if (issues.length) console.warn(`[presets] ${path} 校验失败`, issues)
  return config
})

export function presetsByCategory(category: GearCategory): GearConfig[] {
  return PRESETS.filter((g) => g.meta?.category === category)
}

export const PRESET_GROUPS = CATEGORY_ORDER.map((category) => ({
  category,
  items: presetsByCategory(category),
})).filter((g) => g.items.length > 0)

export function findPreset(id: string): GearConfig | undefined {
  return PRESETS.find((g) => g.id === id)
}
