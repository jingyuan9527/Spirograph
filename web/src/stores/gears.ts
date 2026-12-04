import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { PRESETS } from '@/lib/presets'
import { cloneGear } from '@/lib/clone'
import { newId } from '@/lib/uuid'
import { findDuplicate, isValidGear, normalizeGear, validateGear } from '@/lib/validate'
import type { GearConfig, Issue } from '@/types'

const STORAGE_KEY = 'spiro:gears:v1'

interface Persisted {
  schemaVersion: number
  gears: GearConfig[]
}

function loadMine(): GearConfig[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Partial<Persisted>
    const list = Array.isArray(parsed.gears) ? parsed.gears : []
    return list
      .map((g) => normalizeGear(g))
      .filter((g) => isValidGear(g) && g.meta?.source !== 'builtin')
  } catch (error) {
    console.warn('[gears] 读取我的齿轮失败', error)
    return []
  }
}

export interface ImportResult {
  ok: boolean
  gear?: GearConfig
  issues?: Issue[]
  duplicateOf?: string
}

export const useGearStore = defineStore('gears', () => {
  const mine = ref<GearConfig[]>(loadMine())

  const all = computed(() => [...PRESETS, ...mine.value])

  function persist(): void {
    const payload: Persisted = { schemaVersion: 1, gears: mine.value }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  }
  watch(mine, persist, { deep: true })

  function saveNew(source: GearConfig, name?: string): GearConfig {
    const config = normalizeGear(cloneGear(source))
    config.id = newId('gear')
    config.name = (name || source.name || '未命名齿轮').trim() || '未命名齿轮'
    config.meta = {
      ...(config.meta || {}),
      source: config.meta?.source === 'ai' ? 'ai' : 'user',
      createdAt: new Date().toISOString(),
    }
    mine.value.unshift(config)
    return config
  }

  function update(config: GearConfig): GearConfig | null {
    const idx = mine.value.findIndex((g) => g.id === config.id)
    if (idx < 0) return null
    const next = normalizeGear(cloneGear(config))
    next.meta = { ...(next.meta || {}), source: next.meta?.source === 'ai' ? 'ai' : 'user', createdAt: next.meta?.createdAt || new Date().toISOString() }
    mine.value.splice(idx, 1, next)
    return next
  }

  function remove(id: string): boolean {
    const idx = mine.value.findIndex((g) => g.id === id)
    if (idx < 0) return false
    mine.value.splice(idx, 1)
    return true
  }

  function duplicate(id: string): GearConfig | null {
    const source = mine.value.find((g) => g.id === id)
    if (!source) return null
    return saveNew(source, `${source.name} 副本`)
  }

  function importFromJSON(text: string): ImportResult {
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch (error) {
      return { ok: false, issues: [{ code: 'E_SCHEMA', message: `JSON 解析失败：${(error as Error).message}` }] }
    }
    const config = normalizeGear(raw as GearConfig)
    const issues = validateGear(config)
    if (issues.length) return { ok: false, issues }
    const duplicate = findDuplicate(config, config.defaults?.holeIndex ?? 0, all.value)
    if (duplicate) {
      return {
        ok: false,
        duplicateOf: duplicate.name,
        issues: [{ code: 'E_DUPLICATE', message: `与「${duplicate.name}」图案相同，无需重复导入` }],
      }
    }
    config.id = newId('gear')
    config.meta = {
      ...(config.meta || {}),
      source: config.meta?.source === 'ai' ? 'ai' : 'user',
      createdAt: new Date().toISOString(),
    }
    mine.value.unshift(config)
    return { ok: true, gear: config }
  }

  function checkForWarnings(config: GearConfig, holeIndex: number): Issue[] {
    const warnings: Issue[] = []
    const library = all.value.filter((g) => g.id !== config.id)
    const dup = findDuplicate(config, holeIndex, library)
    if (dup) {
      warnings.push({ code: 'E_DUPLICATE', field: 'teeth', message: `与「${dup.name}」签名相同，图案会高度相似` })
    }
    return warnings
  }

  return {
    mine,
    all,
    saveNew,
    update,
    remove,
    duplicate,
    importFromJSON,
    checkForWarnings,
  }
})
