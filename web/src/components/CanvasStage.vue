<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { durationForSpeed, gcd, lobes, samplePoints, toothHeight } from '@/lib/math'
import { drawCurveSegment, drawGuides, drawRing, drawRolling, paletteFor } from '@/lib/render'
import { readableColor } from '@/lib/color'
import { useSettingsStore } from '@/stores/settings'
import { useWorkbenchStore } from '@/stores/workbench'

const workbench = useWorkbenchStore()
const settings = useSettingsStore()
const { current, playing, completed, dirty, sharedPreview, replayNonce, clearNonce, holeIndex } =
  storeToRefs(workbench)
const { theme, guides } = storeToRefs(settings)

const wrapRef = ref<HTMLDivElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)

const progress = ref(0)
const percent = computed(() => Math.round(progress.value * 100))
const speed = computed(() => current.value?.defaults?.speed ?? 1)

const modeLabel = computed(() => (current.value?.mode === 'outer' ? '外切' : '内切'))
const ratioText = computed(() => {
  const cfg = current.value
  if (!cfg) return ''
  const g = gcd(cfg.baseTeeth, cfg.rollingTeeth) || 1
  return `${cfg.baseTeeth / g}:${cfg.rollingTeeth / g}`
})
const lobeCount = computed(() => (current.value ? lobes(current.value) : 0))

const points = computed(() => (current.value ? samplePoints(current.value, holeIndex.value) : []))

// 与 config 深拷贝相比，只关心真正影响轨迹的字段，样式改动不重播。
const geometryKey = computed(() => {
  const cfg = current.value
  if (!cfg) return ''
  return [cfg.mode, cfg.baseTeeth, cfg.rollingTeeth, cfg.penHoles.join(','), holeIndex.value].join('|')
})

let rafId = 0
let lastFrame = 0
let trailStart = 0
let needsDraw = true

function currentIndex(): number {
  return Math.floor(progress.value * Math.max(0, points.value.length - 1))
}

function computeExtent(): number {
  const cfg = current.value
  if (!cfg) return 1
  const h = toothHeight(cfg.baseTeeth)
  if (cfg.mode === 'outer') {
    return Math.max(cfg.baseTeeth + h * 1.8, cfg.baseTeeth + cfg.rollingTeeth * 2 + h * 1.8)
  }
  return cfg.baseTeeth + h * 1.8
}

function draw(): void {
  const canvas = canvasRef.value
  const wrap = wrapRef.value
  const cfg = current.value
  if (!canvas || !wrap || !cfg) return

  const cssWidth = wrap.clientWidth
  const cssHeight = wrap.clientHeight
  if (cssWidth <= 0 || cssHeight <= 0) return

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  if (canvas.width !== Math.round(cssWidth * dpr) || canvas.height !== Math.round(cssHeight * dpr)) {
    canvas.width = Math.round(cssWidth * dpr)
    canvas.height = Math.round(cssHeight * dpr)
  }

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)

  const extent = computeExtent()
  const pad = extent * 0.1
  const span = extent * 2 + pad * 2
  const scale = Math.min(cssWidth / span, cssHeight / span)

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.translate(cssWidth / 2, cssHeight / 2)
  ctx.scale(scale, scale)

  const color = readableColor(cfg.defaults?.color || '#22d3ee', theme.value)
  const palette = paletteFor(theme.value, color)
  const gearLine = Math.max(0.6, 1.15 / scale)
  const curveLine = Math.max(0.4, ((cfg.defaults?.lineWidth ?? 1.5) * 1) / scale)
  const t = computeSpan()

  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  drawRing(ctx, cfg, palette, gearLine)
  if (guides.value) drawGuides(ctx, cfg, t, palette, gearLine)

  const list = points.value
  if (list.length > 1) {
    const end = Math.min(list.length - 1, Math.max(trailStart, currentIndex()))
    if (end > trailStart) {
      drawCurveSegment(ctx, list, trailStart, end, color, curveLine)
    }
  }

  drawRolling(ctx, cfg, t, palette, gearLine, holeIndex.value)
}

/** 笔尖当前参数 t。 */
function computeSpan(): number {
  const cfg = current.value
  if (!cfg) return 0
  const g = gcd(cfg.baseTeeth, cfg.rollingTeeth) || 1
  const tEnd = (2 * Math.PI * cfg.rollingTeeth) / g
  return tEnd * progress.value
}

function frame(now: number): void {
  rafId = requestAnimationFrame(frame)
  if (!current.value) return

  if (playing.value) {
    if (lastFrame === 0) lastFrame = now
    const duration = durationForSpeed(speed.value)
    progress.value = Math.min(1, progress.value + (now - lastFrame) / duration)
    lastFrame = now
    draw()
    if (progress.value >= 1) {
      lastFrame = 0
      workbench.markCompleted()
    }
    return
  }

  if (needsDraw) {
    needsDraw = false
    draw()
  }
}

watch(geometryKey, () => {
  progress.value = 0
  trailStart = 0
  lastFrame = 0
  needsDraw = true
  if (!playing.value) workbench.requestReplay()
})

watch(replayNonce, () => {
  progress.value = 0
  trailStart = 0
  lastFrame = 0
  needsDraw = true
})

watch(clearNonce, () => {
  trailStart = currentIndex()
  needsDraw = true
  draw()
})

watch([theme, guides, () => current.value?.defaults?.color, () => current.value?.defaults?.lineWidth], () => {
  needsDraw = true
})

watch(playing, (value) => {
  if (!value) lastFrame = 0
})

watch(completed, () => {
  needsDraw = true
})

function onSpeedInput(event: Event): void {
  const value = Number((event.target as HTMLInputElement).value)
  workbench.setSpeed(value)
}

function redrawNow(): void {
  needsDraw = true
  draw()
}

let observer: ResizeObserver | null = null

onMounted(() => {
  rafId = requestAnimationFrame(frame)
  if (wrapRef.value) {
    observer = new ResizeObserver(() => redrawNow())
    observer.observe(wrapRef.value)
  }
  redrawNow()
})

onBeforeUnmount(() => {
  cancelAnimationFrame(rafId)
  observer?.disconnect()
})

defineExpose({ redrawNow })
</script>

<template>
  <div ref="wrapRef" class="canvas-bg grain relative h-full w-full min-h-[240px] overflow-hidden">
    <canvas ref="canvasRef" class="absolute inset-0 h-full w-full" data-testid="canvas" aria-label="万花尺画布" />

    <div class="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-3 p-3 sm:p-4">
      <div class="min-w-0 rounded-lg border border-line/70 bg-surface/65 px-2.5 py-1.5 backdrop-blur">
        <p class="truncate text-[13px] leading-tight font-medium" data-testid="gear-name">{{ current?.name ?? '未选择齿轮' }}</p>
        <p class="mt-0.5 text-[10px] text-muted">
          {{ modeLabel }} · {{ ratioText }} · {{ lobeCount }} 瓣 · {{ current?.penHoles.length ?? 0 }} 孔
        </p>
      </div>
      <span
        v-if="dirty || sharedPreview"
        class="chip shrink-0 border-amber-500/40 bg-amber-500/10 text-amber-500"
      >
        {{ sharedPreview ? '分享预览' : '未保存' }}
      </span>
    </div>

    <div class="pointer-events-none absolute inset-x-0 bottom-0 z-10 p-2.5 sm:p-4">
      <div
        class="pointer-events-auto mx-auto flex w-full max-w-xl items-center gap-1 rounded-xl border border-line bg-surface/88 p-1.5 shadow-[var(--shadow)] backdrop-blur sm:gap-2 sm:px-3"
      >
        <button
          class="btn btn-primary !size-9 !p-0"
          type="button"
          :title="playing ? '暂停 (空格)' : completed ? '重播' : '播放 (空格)'"
          @click="workbench.togglePlay()"
        >
          <svg v-if="playing" viewBox="0 0 24 24" class="size-4" fill="currentColor">
            <rect x="7" y="5" width="3.6" height="14" rx="1" />
            <rect x="13.4" y="5" width="3.6" height="14" rx="1" />
          </svg>
          <svg v-else viewBox="0 0 24 24" class="size-4" fill="currentColor">
            <path d="M8 5.2v13.6c0 .8.9 1.3 1.6.9l10.2-6.8a1.1 1.1 0 0 0 0-1.8L9.6 4.3A1.1 1.1 0 0 0 8 5.2Z" />
          </svg>
        </button>

        <button class="icon-btn size-8" type="button" title="重播 (R)" @click="workbench.requestReplay()">
          <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="1.7">
            <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" />
            <path d="M4 4.5v4.2h4.2" />
          </svg>
        </button>
        <button class="icon-btn size-8" type="button" title="清空轨迹 (C)" @click="workbench.requestClear()">
          <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="1.7">
            <path d="M5 17h9.5M4.5 12.5 9 8l6 6-4.5 4.5H6.5l-2-2a2.1 2.1 0 0 1 0-3Z" />
            <path d="m13.5 4.5 6 6" />
          </svg>
        </button>

        <div class="mx-1 flex min-w-0 flex-1 items-center gap-2">
          <div class="relative h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
            <div
              class="absolute inset-y-0 left-0 rounded-full bg-accent transition-[width] duration-100 ease-linear"
              :style="{ width: `${percent}%` }"
            />
          </div>
          <span class="w-8 text-right text-[10px] tabular-nums text-muted">{{ percent }}%</span>
        </div>

        <div class="hidden items-center gap-1.5 sm:flex">
          <span class="text-[10px] text-muted">速度</span>
          <input
            class="w-20"
            type="range"
            min="0.25"
            max="8"
            step="0.25"
            :value="speed"
            aria-label="动画速度"
            @input="onSpeedInput"
          />
          <span class="w-8 text-[10px] tabular-nums text-muted">{{ speed }}x</span>
        </div>
      </div>
    </div>
  </div>
</template>
