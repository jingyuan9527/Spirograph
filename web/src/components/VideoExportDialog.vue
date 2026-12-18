<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { GearConfig } from '@/types'
import { gcd, lobes } from '@/lib/math'
import {
  detectVideoCapabilities,
  downloadExport,
  exportVideo,
  formatFileSize,
  type ExportProgress,
  type ExportResult,
  type VideoCapabilities,
} from '@/lib/video/exporter'
import { buildSceneSource, renderVideoFrame } from '@/lib/video/scene'
import {
  DEFAULT_VIDEO_SETTINGS,
  VIDEO_BPMS,
  VIDEO_DURATIONS,
  sceneTimeAt,
  videoDimensions,
  type VideoAspect,
  type VideoMotion,
  type VideoQuality,
  type VideoSettings,
} from '@/lib/video/timeline'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{
  open: boolean
  config: GearConfig | null
  holeIndex: number
}>()

const emit = defineEmits<{
  close: []
  exported: [result: ExportResult]
}>()

const ui = useUiStore()
const settings = ref<VideoSettings>({ ...DEFAULT_VIDEO_SETTINGS })
const capabilities = ref<VideoCapabilities | null>(null)
const capabilityReason = ref('正在检测浏览器编码能力')
const previewCanvas = ref<HTMLCanvasElement | null>(null)
const previewPlaying = ref(true)
const previewBeat = ref(0)
const previewPercent = ref(0)
const exporting = ref(false)
const progress = ref<ExportProgress | null>(null)
const result = ref<ExportResult | null>(null)
const exportError = ref('')

let previewRaf = 0
let previewStart = 0
let previewElapsed = 0
let previewLastBeat = -1
let abortController: AbortController | null = null
let capabilityRun = 0

const dimensions = computed(() => videoDimensions(settings.value))
const source = computed(() =>
  props.config ? buildSceneSource(props.config, props.holeIndex) : null,
)
const metaLine = computed(() => {
  const cfg = props.config
  if (!cfg) return ''
  const g = gcd(cfg.baseTeeth, cfg.rollingTeeth) || 1
  return `${cfg.mode === 'inner' ? '内切' : '外切'} ${cfg.baseTeeth / g}:${cfg.rollingTeeth / g} / ${lobes(cfg)} 瓣`
})
const previewIsPortrait = computed(() => settings.value.aspect === 'portrait')
const outputLabel = computed(() =>
  capabilities.value?.preferred === 'mp4'
    ? 'MP4 / H.264 + AAC'
    : capabilities.value?.preferred === 'webm'
      ? 'WebM / VP9 + Opus'
      : '等待能力检测',
)
const progressPercent = computed(() => Math.round((progress.value?.ratio ?? 0) * 100))

function drawPreview(elapsedMs: number): void {
  const canvas = previewCanvas.value
  const scene = source.value
  if (!canvas || !scene) return
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) {
    console.error('[video-dialog] 无法获取预览 2D 上下文')
    return
  }
  renderVideoFrame(ctx, canvas.width, canvas.height, scene, elapsedMs, settings.value)
  const state = sceneTimeAt(elapsedMs, settings.value)
  previewPercent.value = Math.round(state.progress * 100)
  if (state.beatIndex !== previewLastBeat) {
    previewLastBeat = state.beatIndex
    previewBeat.value = state.beatIndex
  }
}

function previewFrame(now: number): void {
  if (!props.open || !previewPlaying.value) {
    previewRaf = 0
    return
  }
  if (!previewStart) previewStart = now - previewElapsed
  previewElapsed = (now - previewStart) % dimensions.value.durationMs
  drawPreview(previewElapsed)
  previewRaf = requestAnimationFrame(previewFrame)
}

function startPreview(reset = false): void {
  if (previewRaf) cancelAnimationFrame(previewRaf)
  previewRaf = 0
  if (reset) {
    previewStart = 0
    previewElapsed = 0
    previewLastBeat = -1
  }
  if (!props.open || !previewPlaying.value) {
    drawPreview(previewElapsed)
    return
  }
  if (!previewStart) previewStart = performance.now() - previewElapsed
  previewRaf = requestAnimationFrame(previewFrame)
}

function togglePreview(): void {
  previewPlaying.value = !previewPlaying.value
  startPreview(false)
}

async function refreshCapabilities(): Promise<void> {
  const run = ++capabilityRun
  capabilityReason.value = '正在检测浏览器编码能力'
  try {
    const next = await detectVideoCapabilities(settings.value)
    if (run !== capabilityRun) return
    capabilities.value = next
    capabilityReason.value = next.reason
  } catch (error) {
    if (run !== capabilityRun) return
    console.error('[video-dialog] 编码能力检测失败', { settings: settings.value }, error)
    capabilities.value = null
    capabilityReason.value = `能力检测失败：${(error as Error).message}`
  }
}

function setAspect(value: VideoAspect): void {
  settings.value.aspect = value
}

function setQuality(value: VideoQuality): void {
  settings.value.quality = value
}

function setMotion(value: VideoMotion): void {
  settings.value.motion = value
}

function setDuration(value: number): void {
  settings.value.duration = value
}

function setBpm(value: number): void {
  settings.value.bpm = value
}

function close(): void {
  if (exporting.value) {
    abortController?.abort()
    return
  }
  emit('close')
}

async function confirmExport(): Promise<void> {
  if (!props.config || exporting.value || !capabilities.value?.preferred) return
  exporting.value = true
  exportError.value = ''
  result.value = null
  progress.value = null
  abortController = new AbortController()
  try {
    const exported = await exportVideo({
      config: props.config,
      holeIndex: props.holeIndex,
      settings: settings.value,
      signal: abortController.signal,
      onProgress: (next) => {
        progress.value = next
      },
    })
    result.value = exported
    downloadExport(exported)
    emit('exported', exported)
    ui.toast(`已导出 ${exported.format.toUpperCase()} · ${formatFileSize(exported.bytes)}`, 'success')
  } catch (error) {
    if (abortController.signal.aborted) {
      ui.toast('已取消视频导出', 'info')
    } else {
      console.error('[video-dialog] 视频导出失败', { gearId: props.config.id, settings: settings.value }, error)
      exportError.value = (error as Error).message || '视频导出失败'
      ui.toast(exportError.value, 'error')
    }
  } finally {
    abortController = null
    exporting.value = false
  }
}

function downloadAgain(): void {
  if (result.value) downloadExport(result.value)
}

watch(
  () => props.open,
  async (open) => {
    if (!open) {
      if (previewRaf) cancelAnimationFrame(previewRaf)
      previewRaf = 0
      previewStart = 0
      previewElapsed = 0
      return
    }
    result.value = null
    exportError.value = ''
    progress.value = null
    await nextTick()
    await refreshCapabilities()
    startPreview(true)
  },
)

watch(
  [settings, () => props.config, () => props.holeIndex],
  async () => {
    if (!props.open) return
    result.value = null
    exportError.value = ''
    await nextTick()
    const canvas = previewCanvas.value
    if (canvas) {
      canvas.width = 360
      canvas.height = previewIsPortrait.value ? 640 : 480
    }
    void refreshCapabilities()
    startPreview(true)
  },
  { deep: true },
)

onBeforeUnmount(() => {
  abortController?.abort()
  if (previewRaf) cancelAnimationFrame(previewRaf)
})
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="open"
        class="video-dialog fixed inset-0 z-[70] flex items-end justify-center bg-black/70 backdrop-blur-md sm:items-center sm:p-5"
        role="dialog"
        aria-modal="true"
        aria-labelledby="video-dialog-title"
        @click.self="close"
      >
        <div class="video-sheet flex max-h-[94dvh] w-full max-w-[980px] flex-col overflow-hidden">
          <header class="flex shrink-0 items-center justify-between border-b px-4 py-3 sm:px-5">
            <div class="flex items-center gap-3">
              <span class="video-mark" aria-hidden="true">
                <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="1.7">
                  <rect x="3" y="5" width="13" height="14" rx="2" />
                  <path d="m16 10 5-3v10l-5-3" />
                </svg>
              </span>
              <div>
                <h2 id="video-dialog-title" class="text-[15px] font-semibold">节奏视频</h2>
                <p class="mt-0.5 text-[10px] text-muted">{{ metaLine }}</p>
              </div>
            </div>
            <button
              class="icon-btn"
              type="button"
              :aria-label="exporting ? '取消导出' : '关闭'"
              :title="exporting ? '取消导出' : '关闭'"
              @click="close"
            >
              <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </header>

          <div class="min-h-0 flex-1 overflow-y-auto lg:grid lg:grid-cols-[minmax(280px,0.9fr)_minmax(360px,1.1fr)]">
            <section class="video-preview-pane flex items-center justify-center px-4 py-4 lg:sticky lg:top-0 lg:min-h-[580px]">
              <div class="w-full max-w-[330px]">
                <div
                  class="video-device mx-auto"
                  :class="settings.aspect === 'square' ? 'is-square' : 'is-portrait'"
                >
                  <canvas
                    ref="previewCanvas"
                    width="360"
                    :height="previewIsPortrait ? 640 : 480"
                    class="h-full w-full"
                    data-testid="video-preview"
                  />
                  <span class="video-format-tag">{{ settings.aspect === 'portrait' ? '9:16' : '3:4' }}</span>
                  <span class="video-frame-tag">{{ dimensions.width }} × {{ dimensions.height }}</span>
                </div>

                <div class="mt-3 flex items-center gap-2.5">
                  <button
                    class="video-preview-play"
                    type="button"
                    :aria-label="previewPlaying ? '暂停预览' : '播放预览'"
                    :title="previewPlaying ? '暂停预览' : '播放预览'"
                    @click="togglePreview"
                  >
                    <svg v-if="previewPlaying" viewBox="0 0 24 24" class="size-4" fill="currentColor">
                      <rect x="7" y="5" width="3.6" height="14" rx="1" />
                      <rect x="13.4" y="5" width="3.6" height="14" rx="1" />
                    </svg>
                    <svg v-else viewBox="0 0 24 24" class="size-4" fill="currentColor">
                      <path d="M8 5.2v13.6c.9.5 1.9.3 2.6-.3l9.2-6.1a1.1 1.1 0 0 0 0-1.8L10.6 4.5A1.5 1.5 0 0 0 8 5.2Z" />
                    </svg>
                  </button>
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center justify-between text-[10px] tabular-nums text-muted">
                      <span>曲线 {{ previewPercent }}%</span>
                      <span>第 {{ previewBeat + 1 }} 拍</span>
                    </div>
                    <div class="mt-1.5 grid grid-cols-4 gap-1" aria-hidden="true">
                      <span
                        v-for="index in 4"
                        :key="index"
                        class="video-beat-cell"
                        :class="previewBeat % 4 === index - 1 ? 'is-active' : ''"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section class="border-t border-line px-4 py-4 lg:border-t-0 lg:border-l lg:px-5">
              <div class="space-y-4">
                <div class="grid grid-cols-2 gap-3">
                  <div>
                    <div class="video-label">画幅</div>
                    <div class="seg grid w-full grid-cols-2">
                      <button type="button" :data-active="settings.aspect === 'portrait'" @click="setAspect('portrait')">竖屏</button>
                      <button type="button" :data-active="settings.aspect === 'square'" @click="setAspect('square')">3:4</button>
                    </div>
                  </div>
                  <div>
                    <div class="video-label">清晰度</div>
                    <div class="seg grid w-full grid-cols-2">
                      <button type="button" :data-active="settings.quality === 'standard'" @click="setQuality('standard')">720p</button>
                      <button type="button" :data-active="settings.quality === 'high'" @click="setQuality('high')">1080p</button>
                    </div>
                  </div>
                </div>

                <div>
                  <div class="video-label">
                    <span>时长</span>
                    <span class="tabular-nums">{{ dimensions.frames }} 帧 · 30 fps</span>
                  </div>
                  <div class="video-options grid grid-cols-3">
                    <button
                      v-for="duration in VIDEO_DURATIONS"
                      :key="duration"
                      type="button"
                      :data-active="settings.duration === duration"
                      @click="setDuration(duration)"
                    >
                      {{ duration }} 秒
                    </button>
                  </div>
                </div>

                <div>
                  <div class="video-label">
                    <span>节拍</span>
                    <span class="tabular-nums">{{ dimensions.beats }} 拍</span>
                  </div>
                  <div class="video-options grid grid-cols-4">
                    <button
                      v-for="bpm in VIDEO_BPMS"
                      :key="bpm"
                      type="button"
                      :data-active="settings.bpm === bpm"
                      @click="setBpm(bpm)"
                    >
                      {{ bpm }}
                    </button>
                  </div>
                </div>

                <div>
                  <div class="video-label">动效</div>
                  <div class="video-options grid grid-cols-3">
                    <button type="button" :data-active="settings.motion === 'flow'" @click="setMotion('flow')">流体</button>
                    <button type="button" :data-active="settings.motion === 'pulse'" @click="setMotion('pulse')">脉冲</button>
                    <button type="button" :data-active="settings.motion === 'cinematic'" @click="setMotion('cinematic')">电影</button>
                  </div>
                </div>

                <div class="video-switches">
                  <label>
                    <span>
                      <strong>节拍音轨</strong>
                      <small>随 BPM 合成底鼓与重音</small>
                    </span>
                    <input v-model="settings.audio" type="checkbox" />
                  </label>
                  <label>
                    <span>
                      <strong>参数署名</strong>
                      <small>标题、齿比与 BPM 落版</small>
                    </span>
                    <input v-model="settings.showMetadata" type="checkbox" />
                  </label>
                  <label>
                    <span>
                      <strong>节拍导轨</strong>
                      <small>虚线圆轨与笔尖冲击</small>
                    </span>
                    <input v-model="settings.showGuides" type="checkbox" />
                  </label>
                </div>

                <div class="video-capability" :class="capabilities?.preferred ? '' : 'is-warning'">
                  <span class="video-capability-dot" aria-hidden="true" />
                  <div class="min-w-0">
                    <p class="font-medium text-ink">{{ outputLabel }}</p>
                    <p class="mt-0.5 text-[10px] leading-relaxed text-muted">{{ capabilityReason }}</p>
                  </div>
                </div>

                <div v-if="exporting || progress" class="video-progress">
                  <div class="flex items-center justify-between text-[11px]">
                    <span class="text-ink">{{ progress?.message ?? '准备导出' }}</span>
                    <span class="tabular-nums text-muted">{{ progressPercent }}%</span>
                  </div>
                  <div class="mt-2 h-1.5 overflow-hidden rounded-sm bg-surface-2">
                    <div class="h-full bg-accent transition-[width] duration-150" :style="{ width: `${progressPercent}%` }" />
                  </div>
                </div>

                <div v-if="result" class="video-result">
                  <div class="min-w-0">
                    <p class="truncate text-[12px] font-medium text-ink">{{ result.filename }}</p>
                    <p class="mt-0.5 text-[10px] text-muted">
                      {{ result.width }} × {{ result.height }} · {{ formatFileSize(result.bytes) }} · {{ result.frames }} 帧
                    </p>
                  </div>
                  <button class="btn shrink-0" type="button" @click="downloadAgain">再下载</button>
                </div>

                <p v-if="exportError" class="video-error">{{ exportError }}</p>
              </div>
            </section>
          </div>

          <footer class="flex shrink-0 items-center gap-2 border-t px-4 py-3 sm:px-5">
            <p class="mr-auto hidden text-[10px] text-muted sm:block">逐帧离线合成，不录制屏幕</p>
            <button class="btn min-w-[88px]" type="button" @click="close">
              {{ exporting ? '取消导出' : '关闭' }}
            </button>
            <button
              class="btn btn-primary min-w-[120px]"
              type="button"
              data-testid="video-export"
              :disabled="exporting || !capabilities?.preferred || !config"
              @click="confirmExport"
            >
              <svg v-if="exporting" viewBox="0 0 24 24" class="size-3.5 animate-spin" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="8" opacity="0.3" />
                <path d="M20 12a8 8 0 0 0-8-8" />
              </svg>
              <svg v-else viewBox="0 0 24 24" class="size-3.5" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="M12 3v12M7.5 10.5 12 15l4.5-4.5M4 20h16" />
              </svg>
              {{ exporting ? `${progressPercent}%` : '导出视频' }}
            </button>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.video-sheet {
  border: 1px solid var(--border);
  border-radius: 14px 14px 0 0;
  background: var(--surface);
  box-shadow: 0 28px 80px -32px rgb(0 0 0 / 0.9);
  color: var(--text);
}

.video-mark {
  display: inline-flex;
  width: 34px;
  height: 34px;
  align-items: center;
  justify-content: center;
  border: 1px solid color-mix(in srgb, var(--accent) 34%, var(--border));
  border-radius: 7px;
  background: color-mix(in srgb, var(--accent) 8%, var(--surface-2));
  color: var(--accent);
}

.video-preview-pane {
  background:
    linear-gradient(rgb(255 255 255 / 0.025) 1px, transparent 1px),
    linear-gradient(90deg, rgb(255 255 255 / 0.025) 1px, transparent 1px),
    color-mix(in srgb, var(--bg) 78%, var(--surface));
  background-size: 24px 24px;
}

.video-device {
  position: relative;
  margin-inline: auto;
  overflow: hidden;
  border: 1px solid rgb(255 255 255 / 0.16);
  border-radius: 8px;
  background: #080c11;
  box-shadow:
    0 26px 54px -24px rgb(0 0 0 / 0.95),
    0 0 0 5px rgb(255 255 255 / 0.025);
}

.video-device.is-portrait {
  width: min(100%, 214px);
  aspect-ratio: 9 / 16;
}

.video-device.is-square {
  width: min(100%, 264px);
  aspect-ratio: 3 / 4;
}

.video-format-tag,
.video-frame-tag {
  position: absolute;
  top: 8px;
  padding: 2px 5px;
  border: 1px solid rgb(255 255 255 / 0.16);
  border-radius: 3px;
  background: rgb(5 8 11 / 0.62);
  color: rgb(242 239 231 / 0.72);
  font-size: 8px;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  backdrop-filter: blur(8px);
}

.video-format-tag {
  left: 8px;
  color: #72e6d1;
}

.video-frame-tag {
  right: 8px;
}

.video-preview-play {
  display: inline-flex;
  width: 34px;
  height: 34px;
  flex: none;
  align-items: center;
  justify-content: center;
  border: 1px solid color-mix(in srgb, var(--accent) 34%, var(--border));
  border-radius: 6px;
  background: color-mix(in srgb, var(--accent) 8%, var(--surface));
  color: var(--accent);
}

.video-preview-play:hover {
  background: color-mix(in srgb, var(--accent) 15%, var(--surface));
}

.video-beat-cell {
  height: 3px;
  border-radius: 1px;
  background: var(--surface-2);
  transition: background-color 80ms linear, transform 80ms linear;
  transform-origin: left center;
}

.video-beat-cell.is-active {
  background: #ff4f7b;
  transform: scaleY(1.8);
}

.video-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
  color: var(--muted);
  font-size: 10px;
  font-weight: 600;
}

.video-options {
  gap: 6px;
}

.video-options button {
  min-height: 34px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface-2);
  color: var(--muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  transition: border-color 0.14s ease, color 0.14s ease, background-color 0.14s ease;
}

.video-options button:hover {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
  color: var(--text);
}

.video-options button[data-active='true'] {
  border-color: color-mix(in srgb, var(--accent) 62%, var(--border));
  background: color-mix(in srgb, var(--accent) 10%, var(--surface-2));
  color: var(--accent);
}

.video-switches {
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: color-mix(in srgb, var(--surface-2) 55%, transparent);
}

.video-switches label {
  display: flex;
  min-height: 46px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 10px;
  cursor: pointer;
}

.video-switches label + label {
  border-top: 1px solid var(--border);
}

.video-switches strong,
.video-switches small {
  display: block;
}

.video-switches strong {
  color: var(--text);
  font-size: 11px;
  font-weight: 550;
}

.video-switches small {
  margin-top: 2px;
  color: var(--muted);
  font-size: 9px;
}

.video-switches input {
  width: 32px;
  height: 18px;
  flex: none;
  appearance: none;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--surface);
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}

.video-switches input::after {
  content: '';
  display: block;
  width: 12px;
  height: 12px;
  margin: 2px;
  border-radius: 50%;
  background: var(--muted);
  transition: transform 0.14s ease, background-color 0.14s ease;
}

.video-switches input:checked {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 18%, var(--surface));
}

.video-switches input:checked::after {
  transform: translateX(14px);
  background: var(--accent);
}

.video-capability {
  display: flex;
  gap: 9px;
  padding: 9px 10px;
  border: 1px solid color-mix(in srgb, var(--accent) 28%, var(--border));
  border-radius: 7px;
  background: color-mix(in srgb, var(--accent) 5%, var(--surface-2));
  font-size: 11px;
}

.video-capability-dot {
  width: 6px;
  height: 6px;
  flex: none;
  margin-top: 4px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 15%, transparent);
}

.video-capability.is-warning {
  border-color: color-mix(in srgb, #ff4f7b 44%, var(--border));
  background: color-mix(in srgb, #ff4f7b 7%, var(--surface-2));
}

.video-capability.is-warning .video-capability-dot {
  background: #ff4f7b;
  box-shadow: 0 0 0 3px rgb(255 79 123 / 0.15);
}

.video-progress,
.video-result {
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--surface-2);
}

.video-result {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-color: color-mix(in srgb, var(--accent) 30%, var(--border));
}

.video-error {
  padding: 8px 10px;
  border: 1px solid rgb(255 79 123 / 0.42);
  border-radius: 6px;
  background: rgb(255 79 123 / 0.08);
  color: #ff718f;
  font-size: 11px;
  line-height: 1.5;
}

.video-sheet button:focus-visible,
.video-sheet input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

@media (max-width: 639px) {
  .video-sheet {
    border-radius: 12px 12px 0 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .video-beat-cell,
  .video-options button,
  .video-switches input,
  .video-switches input::after {
    transition: none;
  }
}
</style>
