import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import type { Theme } from '@/types'

const STORAGE_KEY = 'spiro:settings:v1'

interface Persisted {
  schemaVersion: number
  theme: Theme
  guides: boolean
  favorites: string[]
  lastId: string | null
}

function load(): Persisted {
  const fallback: Persisted = { schemaVersion: 1, theme: 'dark', guides: true, favorites: [], lastId: null }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<Persisted>
    return {
      schemaVersion: 1,
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      guides: parsed.guides !== false,
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites.filter((x) => typeof x === 'string') : [],
      lastId: typeof parsed.lastId === 'string' ? parsed.lastId : null,
    }
  } catch (error) {
    console.warn('[settings] 读取设置失败，使用默认值', error)
    return fallback
  }
}

export const useSettingsStore = defineStore('settings', () => {
  const saved = load()
  const theme = ref<Theme>(saved.theme)
  const guides = ref(saved.guides)
  const favorites = ref<string[]>(saved.favorites)
  const lastId = ref<string | null>(saved.lastId)

  function applyTheme(): void {
    document.documentElement.dataset.theme = theme.value
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', theme.value === 'dark' ? '#0b0f14' : '#f6f7f9')
  }

  function toggleTheme(): void {
    theme.value = theme.value === 'dark' ? 'light' : 'dark'
  }

  function toggleGuides(): void {
    guides.value = !guides.value
  }

  function toggleFavorite(id: string): void {
    const idx = favorites.value.indexOf(id)
    if (idx >= 0) favorites.value.splice(idx, 1)
    else favorites.value.push(id)
  }

  function isFavorite(id: string): boolean {
    return favorites.value.includes(id)
  }

  function persist(): void {
    const payload: Persisted = {
      schemaVersion: 1,
      theme: theme.value,
      guides: guides.value,
      favorites: favorites.value,
      lastId: lastId.value,
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  }

  watch([theme, guides, favorites, lastId], persist, { deep: true })
  watch(theme, applyTheme)
  applyTheme()

  return { theme, guides, favorites, lastId, toggleTheme, toggleGuides, toggleFavorite, isFavorite, applyTheme }
})
