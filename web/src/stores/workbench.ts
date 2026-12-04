import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { PRESETS } from '@/lib/presets'
import { lobes } from '@/lib/math'
import { cloneGear } from '@/lib/clone'
import { normalizeGear, isValidGear } from '@/lib/validate'
import type { GearConfig } from '@/types'

const STORAGE_KEY = 'spiro:workbench:v1'

interface Persisted {
  schemaVersion: number
  config: GearConfig | null
  selectedId: string | null
  dirty: boolean
}

function loadPersisted(): Persisted | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Persisted>
    if (!parsed.config) return null
    const config = normalizeGear(parsed.config)
    if (!isValidGear(config)) return null
    return {
      schemaVersion: 1,
      config,
      selectedId: typeof parsed.selectedId === 'string' ? parsed.selectedId : null,
      dirty: parsed.dirty === true,
    }
  } catch (error) {
    console.warn('[workbench] 读取工作区失败', error)
    return null
  }
}

export const useWorkbenchStore = defineStore('workbench', () => {
  const current = ref<GearConfig | null>(null)
  const selectedId = ref<string | null>(null)
  const dirty = ref(false)
  const sharedPreview = ref(false)
  const playing = ref(false)
  const completed = ref(false)
  const replayNonce = ref(0)
  const clearNonce = ref(0)

  const holeIndex = computed(() => current.value?.defaults?.holeIndex ?? 0)

  function defaultGear(): GearConfig {
    return PRESETS.find((g) => g.meta?.category === 'rose' && lobes(g) === 12) ??
      PRESETS.find((g) => g.meta?.category === 'rose') ??
      PRESETS[0]
  }

  function apply(config: GearConfig, id: string | null, options: { dirty?: boolean; preview?: boolean; play?: boolean } = {}) {
    current.value = normalizeGear(cloneGear(config))
    selectedId.value = id
    dirty.value = options.dirty ?? false
    sharedPreview.value = options.preview ?? false
    completed.value = false
    if (options.play !== false) {
      replayNonce.value++
      playing.value = true
    }
  }

  function init(): void {
    const saved = loadPersisted()
    if (saved?.config) {
      apply(saved.config, saved.selectedId, { dirty: saved.dirty, play: true })
      return
    }
    apply(defaultGear(), defaultGear().id)
  }

  function selectGear(config: GearConfig, id: string | null): void {
    apply(config, id)
  }

  function openShared(config: GearConfig): void {
    apply(config, null, { dirty: true, preview: true })
  }

  function adoptSaved(config: GearConfig, id: string): void {
    apply(config, id, { play: false })
    persistState()
  }

  function patch(mutator: (config: GearConfig) => void): void {
    if (!current.value) return
    mutator(current.value)
    dirty.value = true
  }

  function setMode(mode: 'inner' | 'outer'): void {
    patch((c) => {
      c.mode = mode
      if (mode === 'inner' && c.rollingTeeth >= c.baseTeeth) {
        c.rollingTeeth = Math.max(4, c.baseTeeth - 1)
      }
    })
  }

  function setBaseTeeth(value: number): void {
    patch((c) => {
      c.baseTeeth = clampInt(value, 12, 240)
      if (c.mode === 'inner' && c.rollingTeeth >= c.baseTeeth) {
        c.rollingTeeth = Math.max(4, c.baseTeeth - 1)
      }
      if (c.rollingTeeth > 240) c.rollingTeeth = 240
    })
  }

  function setRollingTeeth(value: number): void {
    patch((c) => {
      const max = c.mode === 'inner' ? Math.max(4, c.baseTeeth - 1) : 240
      c.rollingTeeth = clampInt(value, 4, max)
    })
  }

  function setHoleIndex(index: number): void {
    patch((c) => {
      if (!c.defaults) c.defaults = {}
      c.defaults.holeIndex = Math.max(0, Math.min(index, c.penHoles.length - 1))
    })
  }

  function setHoleRatio(index: number, ratio: number): void {
    patch((c) => {
      c.penHoles[index] = Math.max(0.08, Math.min(0.96, ratio))
      if (!c.defaults) c.defaults = {}
      c.defaults.holeIndex = index
    })
  }

  function rename(name: string): void {
    patch((c) => {
      c.name = name.slice(0, 40) || '未命名齿轮'
    })
  }

  function markDirty(): void {
    dirty.value = true
  }

  function addHole(): void {
    patch((c) => {
      if (c.penHoles.length >= 6) return
      const last = c.penHoles[c.penHoles.length - 1] ?? 0.5
      c.penHoles.push(Math.min(0.96, Math.round((last + 0.12) * 100) / 100))
      if (!c.defaults) c.defaults = {}
      c.defaults.holeIndex = c.penHoles.length - 1
    })
  }

  function removeHole(index: number): void {
    patch((c) => {
      if (c.penHoles.length <= 1) return
      c.penHoles.splice(index, 1)
      if (!c.defaults) c.defaults = {}
      c.defaults.holeIndex = Math.max(0, Math.min(c.defaults.holeIndex ?? 0, c.penHoles.length - 1))
    })
  }

  function setColor(color: string): void {
    patch((c) => {
      if (!c.defaults) c.defaults = {}
      c.defaults.color = color
    })
  }

  function setLineWidth(width: number): void {
    patch((c) => {
      if (!c.defaults) c.defaults = {}
      c.defaults.lineWidth = Math.max(0.5, Math.min(6, width))
    })
  }

  function setSpeed(speed: number): void {
    patch((c) => {
      if (!c.defaults) c.defaults = {}
      c.defaults.speed = Math.max(0.25, Math.min(8, speed))
    })
  }

  function togglePlay(): void {
    if (completed.value) {
      completed.value = false
      replayNonce.value++
      playing.value = true
      return
    }
    playing.value = !playing.value
  }

  function requestReplay(): void {
    completed.value = false
    replayNonce.value++
    playing.value = true
  }

  function requestClear(): void {
    playing.value = false
    completed.value = false
    clearNonce.value++
  }

  function markCompleted(): void {
    playing.value = false
    completed.value = true
  }

  function markSaved(): void {
    dirty.value = false
    persistState()
  }

  function persistState(): void {
    const payload: Persisted = {
      schemaVersion: 1,
      config: current.value,
      selectedId: selectedId.value,
      dirty: dirty.value,
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  }

  let persistTimer: ReturnType<typeof setTimeout> | null = null
  watch(
    [current, selectedId, dirty],
    () => {
      if (persistTimer) clearTimeout(persistTimer)
      persistTimer = setTimeout(() => {
        persistState()
      }, 150)
    },
    { deep: true },
  )

  return {
    current,
    selectedId,
    dirty,
    sharedPreview,
    playing,
    completed,
    replayNonce,
    clearNonce,
    holeIndex,
    init,
    selectGear,
    openShared,
    adoptSaved,
    setMode,
    setBaseTeeth,
    setRollingTeeth,
    setHoleIndex,
    setHoleRatio,
    rename,
    markDirty,
    addHole,
    removeHole,
    setColor,
    setLineWidth,
    setSpeed,
    togglePlay,
    requestReplay,
    requestClear,
    markCompleted,
    markSaved,
  }
})

function clampInt(value: number, min: number, max: number): number {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n)) return min
  return Math.max(min, Math.min(max, n))
}
