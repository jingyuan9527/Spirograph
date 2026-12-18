<script setup lang="ts">
import { computed, ref } from 'vue'
import GearThumb from '@/components/GearThumb.vue'
import { gcd, lobes } from '@/lib/math'
import { PRESET_GROUPS } from '@/lib/presets'
import { CATEGORY_HINTS, CATEGORY_LABELS, issuesText } from '@/lib/validate'
import { useGearStore } from '@/stores/gears'
import { useSettingsStore } from '@/stores/settings'
import { useUiStore } from '@/stores/ui'
import { useWorkbenchStore } from '@/stores/workbench'
import type { GearConfig } from '@/types'

const emit = defineEmits<{
  select: [config: GearConfig, id: string | null]
  new: []
}>()

const store = useGearStore()
const ui = useUiStore()
const settings = useSettingsStore()
const workbench = useWorkbenchStore()

const tab = ref<'presets' | 'mine'>('presets')
const search = ref('')
const fileInput = ref<HTMLInputElement | null>(null)

const keyword = computed(() => search.value.trim().toLowerCase())

function matches(gear: GearConfig): boolean {
  if (!keyword.value) return true
  const haystack = [gear.name, gear.meta?.description, ...(gear.meta?.tags ?? [])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return haystack.includes(keyword.value)
}

/** 收藏项排在组内与「我的」列表前面，便于快速回到常用齿轮。 */
function favoriteFirst(a: GearConfig, b: GearConfig): number {
  return Number(settings.isFavorite(b.id)) - Number(settings.isFavorite(a.id))
}

const groups = computed(() =>
  PRESET_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(matches).sort(favoriteFirst),
  })).filter((group) => group.items.length > 0),
)

const mineList = computed(() => store.mine.filter(matches).sort(favoriteFirst))

const totalVisible = computed(() =>
  tab.value === 'presets'
    ? groups.value.reduce((sum, group) => sum + group.items.length, 0)
    : mineList.value.length,
)

function metaLine(gear: GearConfig): string {
  const g = gcd(gear.baseTeeth, gear.rollingTeeth) || 1
  return `${gear.mode === 'inner' ? '内切' : '外切'} ${gear.baseTeeth / g}:${gear.rollingTeeth / g} · ${lobes(gear)} 瓣`
}

function isActive(gear: GearConfig): boolean {
  return workbench.selectedId === gear.id
}

function pick(gear: GearConfig): void {
  emit('select', gear, gear.id)
}

function toggleFavorite(id: string): void {
  settings.toggleFavorite(id)
}

async function importFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const text = await file.text()
  const result = store.importFromJSON(text)
  if (!result.ok || !result.gear) {
    ui.toast(issuesText(result.issues ?? []), 'error')
    return
  }
  ui.toast(`已导入「${result.gear.name}」`, 'success')
  emit('select', result.gear, result.gear.id)
}

async function removeMine(gear: GearConfig): Promise<void> {
  const ok = await ui.confirm('删除齿轮', `确定从「我的齿轮」中删除「${gear.name}」？该操作不可撤销。`, {
    confirmText: '删除',
    danger: true,
  })
  if (!ok) return
  store.remove(gear.id)
  if (workbench.selectedId === gear.id) {
    workbench.selectedId = null
    workbench.markDirty()
  }
  ui.toast('已删除', 'success')
}

function duplicateMine(gear: GearConfig): void {
  const copy = store.duplicate(gear.id)
  if (!copy) return
  ui.toast(`已复制为「${copy.name}」`, 'success')
  emit('select', copy, copy.id)
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-surface" data-testid="preset-library">
    <div class="preset-tools shrink-0 space-y-2 border-b border-line px-3 py-3">
      <div class="seg grid w-full grid-cols-2">
        <button type="button" :data-active="tab === 'presets'" @click="tab = 'presets'">
          预设库 <span class="ml-0.5 text-[10px] opacity-60">60</span>
        </button>
        <button type="button" :data-active="tab === 'mine'" @click="tab = 'mine'">
          我的齿轮 <span class="ml-0.5 text-[10px] opacity-60">{{ store.mine.length }}</span>
        </button>
      </div>

      <div class="relative">
        <svg
          viewBox="0 0 24 24"
          class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
        >
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 4 4" />
        </svg>
        <input v-model="search" class="field pl-8" type="search" placeholder="搜索名称或标签" />
      </div>

      <div class="flex gap-2">
        <button class="btn flex-1" type="button" @click="emit('new')">
          <svg viewBox="0 0 24 24" class="size-3.5" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M12 5v14M5 12h14" />
          </svg>
          新建
        </button>
        <button class="btn flex-1" type="button" @click="fileInput?.click()">
          <svg viewBox="0 0 24 24" class="size-3.5" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M12 3v12M7.5 10.5 12 15l4.5-4.5M4 20h16" />
          </svg>
          导入 JSON
        </button>
        <input ref="fileInput" type="file" accept="application/json,.json" class="hidden" @change="importFile" />
      </div>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto thin-scroll px-2 py-2">
      <p v-if="keyword" class="px-1 pb-2 text-[11px] text-muted">匹配 {{ totalVisible }} 条</p>

      <template v-if="tab === 'presets'">
        <section v-for="group in groups" :key="group.category" class="mb-1">
          <div class="sticky top-0 z-10 -mx-2 bg-surface/95 px-3 py-1.5 backdrop-blur">
            <div class="flex items-baseline justify-between">
              <span class="section-title">{{ CATEGORY_LABELS[group.category] }}</span>
              <span class="text-[10px] text-muted">{{ group.items.length }}</span>
            </div>
            <p class="mt-0.5 text-[10px] text-muted">{{ CATEGORY_HINTS[group.category] }}</p>
          </div>

          <div
            v-for="gear in group.items"
            :key="gear.id"
            role="button"
            tabindex="0"
            data-testid="preset-row"
            :data-gear-id="gear.id"
            class="preset-row group flex w-full items-center gap-2.5 border-l-2 border-transparent px-2 py-1.5 text-left transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
            :class="isActive(gear) ? 'bg-surface-2 !border-l-accent' : ''"
            @click="pick(gear)"
            @keydown.enter.prevent="pick(gear)"
            @keydown.space.prevent="pick(gear)"
          >
            <span class="size-9 shrink-0 rounded-md border border-line bg-surface p-1">
              <GearThumb :config="gear" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[13px] leading-tight">{{ gear.name }}</span>
              <span class="block truncate text-[10px] text-muted">{{ metaLine(gear) }}</span>
            </span>
            <button
              class="icon-btn size-7 shrink-0"
              :class="settings.isFavorite(gear.id) ? 'text-accent' : 'opacity-60 hover:opacity-100'"
              type="button"
              :title="settings.isFavorite(gear.id) ? '取消收藏' : '收藏'"
              @click.stop="toggleFavorite(gear.id)"
            >
              <svg viewBox="0 0 24 24" class="size-3.5" :fill="settings.isFavorite(gear.id) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.6">
                <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 17l-5.2 2.6 1-5.8L3.5 9.7l5.9-.9Z" />
              </svg>
            </button>
          </div>
        </section>

        <p v-if="groups.length === 0" class="px-3 py-10 text-center text-[12px] text-muted">没有匹配的预设</p>
      </template>

      <template v-else>
        <div v-if="mineList.length === 0" class="flex flex-col items-center gap-2 px-4 py-12 text-center">
          <span class="chip">空</span>
          <p class="text-[12px] text-muted">还没有保存的齿轮。调参后点「保存」，或导入一份 JSON。</p>
        </div>

        <div
          v-for="gear in mineList"
          :key="gear.id"
          role="button"
          tabindex="0"
          data-testid="mine-row"
          :data-gear-id="gear.id"
          class="preset-row group flex w-full items-center gap-2.5 border-l-2 border-transparent px-2 py-1.5 text-left transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none"
          :class="isActive(gear) ? 'bg-surface-2 !border-l-accent' : ''"
          @click="pick(gear)"
          @keydown.enter.prevent="pick(gear)"
        >
            <span class="size-9 shrink-0 rounded-md border border-line bg-surface p-1">
            <GearThumb :config="gear" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[13px] leading-tight">{{ gear.name }}</span>
            <span class="block truncate text-[10px] text-muted">{{ metaLine(gear) }}</span>
          </span>
          <span v-if="gear.meta?.source === 'ai'" class="chip shrink-0 border-accent/40 text-[10px] text-accent">AI</span>
          <span class="flex shrink-0 items-center gap-0.5">
            <button
              class="icon-btn size-7"
              type="button"
              :title="settings.isFavorite(gear.id) ? '取消收藏' : '收藏'"
              :class="settings.isFavorite(gear.id) ? 'text-accent' : 'opacity-60 hover:opacity-100'"
              @click.stop="toggleFavorite(gear.id)"
            >
              <svg viewBox="0 0 24 24" class="size-3.5" :fill="settings.isFavorite(gear.id) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.6">
                <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 17l-5.2 2.6 1-5.8L3.5 9.7l5.9-.9Z" />
              </svg>
            </button>
            <button class="icon-btn size-7 opacity-60 hover:opacity-100" type="button" title="复制" @click.stop="duplicateMine(gear)">
              <svg viewBox="0 0 24 24" class="size-3.5" fill="none" stroke="currentColor" stroke-width="1.6">
                <rect x="8" y="8" width="11" height="11" rx="2" />
                <path d="M15 5H7a2 2 0 0 0-2 2v8" />
              </svg>
            </button>
            <button class="icon-btn size-7 text-muted hover:text-red-400" type="button" title="删除" @click.stop="removeMine(gear)">
              <svg viewBox="0 0 24 24" class="size-3.5" fill="none" stroke="currentColor" stroke-width="1.6">
                <path d="M4 7h16M9 7V5h6v2M6.5 7l.8 12.5h9.4L17.5 7M10 10.5v6M14 10.5v6" />
              </svg>
            </button>
          </span>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.preset-tools :deep(.seg) {
  width: 100%;
  display: grid;
  grid-template-columns: 1fr 1fr;
}

.preset-row {
  border-radius: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .preset-row {
    transition: none;
  }
}
</style>
