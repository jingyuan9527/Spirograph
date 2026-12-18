<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import CanvasStage from '@/components/CanvasStage.vue'
import ExportDialog from '@/components/ExportDialog.vue'
import ParamPanel from '@/components/ParamPanel.vue'
import PresetLibrary from '@/components/PresetLibrary.vue'
import ShareDialog from '@/components/ShareDialog.vue'
import TopBar from '@/components/TopBar.vue'
import UiOverlay from '@/components/UiOverlay.vue'
import VideoExportDialog from '@/components/VideoExportDialog.vue'
import { buildShareLink, parseShareHash } from '@/lib/share'
import { issuesText, normalizeGear, validateGear } from '@/lib/validate'
import { useUiStore } from '@/stores/ui'
import { useWorkbenchStore } from '@/stores/workbench'
import type { GearConfig } from '@/types'

const workbench = useWorkbenchStore()
const ui = useUiStore()

const mobileTab = ref<'presets' | 'params'>('params')
const exportOpen = ref(false)
const videoOpen = ref(false)
const shareOpen = ref(false)
const shareURL = ref('')
const shareName = ref('')

function readHash(): void {
  const shared = parseShareHash()
  if (!shared) return
  const issues = validateGear(shared)
  if (issues.length) {
    ui.toast(`分享链接参数不合法：${issuesText(issues)}`, 'error')
    return
  }
  workbench.openShared(shared)
  ui.toast('已载入分享预览，点「保存」可加入我的齿轮', 'info')
}

async function requestSelect(config: GearConfig, id: string | null): Promise<void> {
  if (workbench.dirty && workbench.current) {
    const ok = await ui.confirm('切换齿轮', '当前齿轮有未保存的改动，切换后会丢失。', { confirmText: '仍然切换' })
    if (!ok) return
  }
  workbench.selectGear(config, id)
}

function draftGear(): GearConfig {
  return normalizeGear({
    schemaVersion: 1,
    id: 'draft-gear',
    name: '新的齿轮',
    mode: 'inner',
    baseTeeth: 96,
    rollingTeeth: 36,
    penHoles: [0.3, 0.5, 0.7],
    defaults: { holeIndex: 1, color: '#22d3ee', lineWidth: 1.6, speed: 1 },
    meta: { source: 'user', description: '从空白齿轮开始调整' },
  })
}

function createNew(): void {
  workbench.selectGear(draftGear(), null)
  workbench.markDirty()
  mobileTab.value = 'params'
  ui.toast('已创建草稿，调参后记得保存', 'info')
}

function openShare(): void {
  const cfg = workbench.current
  if (!cfg) return
  const issues = validateGear(cfg)
  if (issues.length) {
    ui.toast(`参数不合法：${issuesText(issues)}`, 'error')
    return
  }
  shareURL.value = buildShareLink(cfg, `${window.location.origin}${window.location.pathname}`)
  shareName.value = cfg.name
  shareOpen.value = true
}

function onMobileSelect(config: GearConfig, id: string | null): void {
  void requestSelect(config, id)
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    el.isContentEditable === true
  )
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    if (exportOpen.value) {
      exportOpen.value = false
      return
    }
    if (videoOpen.value) {
      videoOpen.value = false
      return
    }
    if (shareOpen.value) {
      shareOpen.value = false
      return
    }
  }
  if (ui.confirmState || ui.promptState || exportOpen.value || videoOpen.value || shareOpen.value) return
  if (isTyping(event.target)) return
  if (event.code === 'Space') {
    event.preventDefault()
    workbench.togglePlay()
  } else if (event.key.toLowerCase() === 'r') {
    workbench.requestReplay()
  } else if (event.key.toLowerCase() === 'c') {
    workbench.requestClear()
  }
}

onMounted(() => {
  workbench.init()
  readHash()
  window.addEventListener('hashchange', readHash)
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('hashchange', readHash)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="app-shell flex h-dvh flex-col overflow-hidden">
    <TopBar />

    <main class="flex min-h-0 flex-1">
      <aside class="hidden w-72 shrink-0 flex-col border-r border-line lg:flex xl:w-80">
        <PresetLibrary @select="requestSelect" @new="createNew" />
      </aside>

      <section class="flex min-h-0 min-w-0 flex-1 flex-col">
        <div class="min-h-0 flex-1">
          <CanvasStage />
        </div>

        <div class="flex h-[40dvh] min-h-[224px] shrink-0 flex-col border-t border-line bg-surface lg:hidden">
          <div class="shrink-0 border-b border-line p-2">
            <div class="seg grid w-full grid-cols-2">
              <button type="button" data-testid="mobile-tab-presets" :data-active="mobileTab === 'presets'" @click="mobileTab = 'presets'">预设库</button>
              <button type="button" data-testid="mobile-tab-params" :data-active="mobileTab === 'params'" @click="mobileTab = 'params'">参数</button>
            </div>
          </div>
          <div class="min-h-0 flex-1 overflow-hidden">
            <PresetLibrary v-if="mobileTab === 'presets'" @select="onMobileSelect" @new="createNew" />
            <ParamPanel v-else @share="openShare" @export="exportOpen = true" @video="videoOpen = true" />
          </div>
        </div>
      </section>

      <aside class="hidden w-[340px] shrink-0 flex-col border-l border-line lg:flex xl:w-[360px]">
        <ParamPanel @share="openShare" @export="exportOpen = true" @video="videoOpen = true" />
      </aside>
    </main>

    <ExportDialog :open="exportOpen" @close="exportOpen = false" />
    <VideoExportDialog
      :open="videoOpen"
      :config="workbench.current"
      :hole-index="workbench.holeIndex"
      @close="videoOpen = false"
    />
    <ShareDialog :open="shareOpen" :url="shareURL" :name="shareName" @close="shareOpen = false" />
    <UiOverlay />
  </div>
</template>

<style scoped>
.app-shell {
  background:
    linear-gradient(90deg, transparent 0, color-mix(in srgb, var(--accent) 4%, transparent) 50%, transparent 100%),
    var(--bg);
}

@media (max-width: 1023px) {
  .app-shell {
    background: var(--bg);
  }
}
</style>
