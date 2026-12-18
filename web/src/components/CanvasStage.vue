<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { durationForSpeed, gcd, lobes, samplePoints } from '@/lib/math'
import { readableColor } from '@/lib/color'
import {
  drawCurveSegment,
  drawCurveTail,
  drawGuides,
  drawPulseRing,
  drawRing,
  drawRolling,
  drawStamp,
  paletteFor,
  penTipPoint,
  type Palette,
} from '@/lib/render'
import {
  PULSE_DURATION_MS,
  STAMP_RING_MS,
  computeSceneLayout,
  curveIndexForProgress,
  pulseState,
  resolvePixelRatio,
  stampState,
  type SceneLayout,
} from '@/lib/render-fx'
import { useSettingsStore } from '@/stores/settings'
import { useWorkbenchStore } from '@/stores/workbench'
import type { GearConfig } from '@/types'

// 父层可通过 beat 递增触发节拍脉冲；默认 0 时不产生任何副作用。
const props = withDefaults(defineProps<{ beat?: number }>(), { beat: 0 })

const workbench = useWorkbenchStore()
const settings = useSettingsStore()
const { current, playing, completed, dirty, sharedPreview, replayNonce, clearNonce, holeIndex } =
  storeToRefs(workbench)
const { theme, guides } = storeToRefs(settings)

const wrapRef = ref<HTMLDivElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)

const progress = ref(0)
const percent = computed(() => Math.round(progress.value * 100))
const scrubValue = computed(() => Math.round(progress.value * 1000))
const speed = computed(() => current.value?.defaults?.speed ?? 1)

const modeLabel = computed(() => (current.value?.mode === 'outer' ? '外切' : '内切'))
const ratioText = computed(() => {
  const cfg = current.value
  if (!cfg) return ''
  const g = gcd(cfg.baseTeeth, cfg.rollingTeeth) || 1
  return `${cfg.baseTeeth / g}:${cfg.rollingTeeth / g}`
})
const lobeCount = computed(() => (current.value ? lobes(current.value) : 0))
const playLabel = computed(() => (playing.value ? '暂停' : completed.value ? '重播' : '播放'))

const points = computed(() => (current.value ? samplePoints(current.value, holeIndex.value) : []))

// 与 config 深拷贝相比，只关心真正影响轨迹的字段，样式改动不重播。
const geometryKey = computed(() => {
  const cfg = current.value
  if (!cfg) return ''
  return [cfg.mode, cfg.baseTeeth, cfg.rollingTeeth, cfg.penHoles.join(','), holeIndex.value].join('|')
})

let rafId = 0
let lastFrame = 0
let needsDraw = true
let trailStart = 0
let pulseStart = -1
let pulseStrength = 1
let stampStart = -1
let errorLogged = false

// 静态齿环与刻度盘缓存到离屏层，逐帧只重绘导轨、曲线与滚动齿轮。
let baseLayer: HTMLCanvasElement | null = null
let baseKey = ''

let reducedMotion = false
let motionQuery: MediaQueryList | null = null
let observer: ResizeObserver | null = null

function computeSpan(cfg: GearConfig): number {
  const g = gcd(cfg.baseTeeth, cfg.rollingTeeth) || 1
  const tEnd = (2 * Math.PI * cfg.rollingTeeth) / g
  return tEnd * progress.value
}

function transientActive(now: number): boolean {
  if (pulseStart >= 0 && now - pulseStart < PULSE_DURATION_MS) return true
  if (!reducedMotion && stampStart >= 0 && now - stampStart < STAMP_RING_MS) return true
  return false
}

function buildBaseLayer(
  key: string,
  pxWidth: number,
  pxHeight: number,
  dpr: number,
  layout: SceneLayout,
  cfg: GearConfig,
  palette: Palette,
  gearLine: number,
): boolean {
  const layer = baseLayer ?? document.createElement('canvas')
  layer.width = pxWidth
  layer.height = pxHeight
  const lctx = layer.getContext('2d')
  if (!lctx) {
    console.error('[canvas] 无法创建离屏 2D 上下文', { gearId: cfg.id, pxWidth, pxHeight, dpr })
    return false
  }
  lctx.setTransform(1, 0, 0, 1, 0, 0)
  lctx.clearRect(0, 0, pxWidth, pxHeight)
  lctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  lctx.translate(layout.centerX, layout.centerY)
  lctx.scale(layout.scale, layout.scale)
  lctx.lineJoin = 'round'
  lctx.lineCap = 'round'
  drawRing(lctx, cfg, palette, gearLine)
  baseLayer = layer
  baseKey = key
  return true
}

function draw(now: number = performance.now()): boolean {
  const canvas = canvasRef.value
  const wrap = wrapRef.value
  const cfg = current.value
  if (!canvas || !wrap || !cfg) return false

  const cssWidth = wrap.clientWidth
  const cssHeight = wrap.clientHeight
  if (cssWidth <= 0 || cssHeight <= 0) return false

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    console.error('[canvas] 无法获取 2D 上下文', { gearId: cfg.id, cssWidth, cssHeight })
    return false
  }

  try {
    const dpr = resolvePixelRatio(window.devicePixelRatio || 1, { compact: cssWidth < 640 })
    const pxWidth = Math.max(1, Math.round(cssWidth * dpr))
    const pxHeight = Math.max(1, Math.round(cssHeight * dpr))
    if (canvas.width !== pxWidth || canvas.height !== pxHeight) {
      canvas.width = pxWidth
      canvas.height = pxHeight
    }

    const layout = computeSceneLayout(cfg, cssWidth, cssHeight)
    if (layout.scale <= 0) return false

    const color = readableColor(cfg.defaults?.color || '#22d3ee', theme.value)
    const palette = paletteFor(theme.value, color)
    const gearLine = Math.max(0.6, 1.15 / layout.scale)
    const curveLine = Math.max(0.4, (cfg.defaults?.lineWidth ?? 1.5) / layout.scale)

    const ringKey = [
      'ring',
      cfg.mode,
      cfg.baseTeeth,
      cfg.rollingTeeth,
      theme.value,
      pxWidth,
      pxHeight,
      gearLine.toFixed(3),
    ].join('|')
    if (!baseLayer || baseKey !== ringKey) {
      if (!buildBaseLayer(ringKey, pxWidth, pxHeight, dpr, layout, cfg, palette, gearLine)) return false
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, pxWidth, pxHeight)
    if (baseLayer) ctx.drawImage(baseLayer, 0, 0)

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.translate(layout.centerX, layout.centerY)
    ctx.scale(layout.scale, layout.scale)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'

    const t = computeSpan(cfg)
    const list = points.value
    const end = curveIndexForProgress(progress.value, list.length)
    const rawPulse = pulseStart < 0 ? null : pulseState(now - pulseStart)
    const pulse =
      rawPulse && pulseStrength !== 1
        ? {
            energy: rawPulse.energy * pulseStrength,
            ripple: rawPulse.ripple,
            alpha: rawPulse.alpha * pulseStrength,
          }
        : rawPulse
    const stamp = completed.value
      ? stampState(stampStart < 0 ? Number.POSITIVE_INFINITY : now - stampStart, reducedMotion)
      : null

    if (guides.value) drawGuides(ctx, cfg, t, palette, gearLine)

    if (list.length > 1 && end > trailStart) {
      drawCurveSegment(ctx, list, trailStart, end, color, curveLine)
      // 笔尖附近叠一小段高光，形成湿墨拖尾；长度按采样密度封顶，避免全曲线重描。
      const tailSpan = Math.min(56, Math.max(6, Math.round(list.length * 0.012)))
      drawCurveTail(ctx, list, Math.max(trailStart, end - tailSpan), end, color, curveLine, pulse?.energy ?? 0.25)
    }

    drawRolling(ctx, cfg, t, palette, gearLine, holeIndex.value, pulse ? { pulse } : undefined)
    if (pulse && !reducedMotion) {
      drawPulseRing(ctx, penTipPoint(cfg, t, holeIndex.value), palette, pulse, gearLine)
    }
    if (stamp) drawStamp(ctx, list, palette, stamp, gearLine)

    errorLogged = false
    return true
  } catch (error) {
    if (!errorLogged) {
      errorLogged = true
      console.error('[canvas] 渲染失败', { gearId: cfg.id, mode: cfg.mode, cssWidth, cssHeight }, error)
    }
    return false
  }
}

function schedule(): void {
  if (rafId || document.hidden) return
  rafId = requestAnimationFrame(frame)
}

function stopLoop(): void {
  if (rafId) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  lastFrame = 0
}

function frame(now: number): void {
  rafId = 0
  if (!current.value) return
  const delta = lastFrame === 0 ? 0 : Math.max(0, now - lastFrame)
  lastFrame = now

  if (playing.value) {
    const duration = durationForSpeed(speed.value)
    progress.value = Math.min(1, progress.value + delta / duration)
    draw(now)
    if (progress.value >= 1) {
      workbench.markCompleted()
      lastFrame = 0
    }
  } else if (needsDraw || transientActive(now)) {
    needsDraw = false
    draw(now)
  }

  if (playing.value || transientActive(now) || needsDraw) {
    schedule()
  } else {
    // 停止调度时清空时间基准，恢复播放不会把挂起时长计入进度。
    lastFrame = 0
  }
}

function wake(now: number = performance.now()): void {
  if (playing.value || transientActive(now)) schedule()
}

function redrawNow(): void {
  needsDraw = true
  if (draw(performance.now())) needsDraw = false
  wake()
}

/** 触发一次笔尖节拍脉冲（0–1 强度），父层或外部视频节奏可调用。 */
function pulse(strength = 1): void {
  if (!Number.isFinite(strength) || strength <= 0) return
  pulseStrength = Math.max(0.05, Math.min(1, strength))
  pulseStart = performance.now()
  needsDraw = true
  schedule()
}

watch(
  () => props.beat,
  (value, previous) => {
    if (value !== previous) pulse()
  },
)

watch(geometryKey, () => {
  progress.value = 0
  trailStart = 0
  lastFrame = 0
  pulseStart = -1
  stampStart = -1
  needsDraw = true
  if (!playing.value) workbench.requestReplay()
  else schedule()
})

watch(replayNonce, () => {
  progress.value = 0
  trailStart = 0
  lastFrame = 0
  pulseStart = -1
  stampStart = -1
  needsDraw = true
  schedule()
})

watch(clearNonce, () => {
  const end = curveIndexForProgress(progress.value, points.value.length)
  if (progress.value >= 1) {
    // 已完成时清空等同于复位，否则再次播放会立刻判定完成。
    progress.value = 0
    trailStart = 0
  } else {
    trailStart = end
  }
  stampStart = -1
  lastFrame = 0
  needsDraw = true
  if (draw(performance.now())) needsDraw = false
})

watch([theme, guides, () => current.value?.defaults?.color, () => current.value?.defaults?.lineWidth], () => {
  needsDraw = true
  if (!playing.value) redrawNow()
})

watch(playing, (value) => {
  lastFrame = 0
  if (value) schedule()
})

watch(completed, (value) => {
  if (value) {
    stampStart = performance.now()
    needsDraw = true
    schedule()
  } else {
    stampStart = -1
    needsDraw = true
    if (!playing.value) redrawNow()
  }
})

function onSeek(event: Event): void {
  const raw = Number((event.target as HTMLInputElement).value)
  if (!Number.isFinite(raw)) return
  const next = Math.max(0, Math.min(1, raw / 1000))
  if (playing.value) workbench.playing = false
  progress.value = next
  if (curveIndexForProgress(next, points.value.length) < trailStart) trailStart = 0
  lastFrame = 0
  if (next >= 1) workbench.markCompleted()
  else if (completed.value) workbench.completed = false
  redrawNow()
}

function onSpeedInput(event: Event): void {
  const value = Number((event.target as HTMLInputElement).value)
  workbench.setSpeed(value)
}

function onMotionChange(): void {
  reducedMotion = motionQuery?.matches ?? false
  redrawNow()
}

function onVisibilityChange(): void {
  if (document.hidden) {
    stopLoop()
    return
  }
  lastFrame = 0
  needsDraw = true
  schedule()
}

onMounted(() => {
  motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
  reducedMotion = motionQuery.matches
  motionQuery.addEventListener('change', onMotionChange)
  document.addEventListener('visibilitychange', onVisibilityChange)
  if (wrapRef.value) {
    observer = new ResizeObserver(() => redrawNow())
    observer.observe(wrapRef.value)
  }
  redrawNow()
  if (playing.value) schedule()
})

onBeforeUnmount(() => {
  stopLoop()
  observer?.disconnect()
  observer = null
  motionQuery?.removeEventListener('change', onMotionChange)
  motionQuery = null
  document.removeEventListener('visibilitychange', onVisibilityChange)
})

defineExpose({ redrawNow, pulse })
</script>

<template>
  <div ref="wrapRef" class="canvas-stage canvas-bg grain relative h-full w-full min-h-[240px] overflow-hidden">
    <canvas ref="canvasRef" class="absolute inset-0 h-full w-full" data-testid="canvas" aria-label="万花尺画布" />

    <div class="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-3 p-3 sm:p-4">
      <div class="plate min-w-0">
        <p class="truncate text-[13px] leading-tight font-medium" data-testid="gear-name">
          {{ current?.name ?? '未选择齿轮' }}
        </p>
        <div class="plate-meta mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] tabular-nums text-muted">
          <span class="text-ink/85">{{ modeLabel }}</span>
          <span class="plate-sep" aria-hidden="true" />
          <span>{{ ratioText }}</span>
          <span class="plate-sep" aria-hidden="true" />
          <span>{{ lobeCount }} 瓣</span>
          <span class="plate-sep" aria-hidden="true" />
          <span>{{ current?.penHoles.length ?? 0 }} 孔</span>
        </div>
      </div>
      <span
        v-if="dirty || sharedPreview"
        class="chip shrink-0 border-amber-500/40 bg-amber-500/10 text-amber-500"
      >
        {{ sharedPreview ? '分享预览' : '未保存' }}
      </span>
    </div>

    <div class="pointer-events-none absolute inset-x-0 bottom-0 z-10 p-2.5 sm:p-4">
      <div class="console pointer-events-auto mx-auto w-full max-w-[600px]" role="toolbar" aria-label="画布控制条">
        <div class="console-row">
          <button
            class="transport"
            type="button"
            data-testid="canvas-play"
            :aria-label="playLabel"
            :title="`${playLabel} (空格)`"
            @click="workbench.togglePlay()"
          >
            <svg v-if="playing" viewBox="0 0 24 24" class="size-[15px]" fill="currentColor" aria-hidden="true">
              <rect x="7" y="5" width="3.6" height="14" rx="1" />
              <rect x="13.4" y="5" width="3.6" height="14" rx="1" />
            </svg>
            <svg v-else viewBox="0 0 24 24" class="size-[15px]" fill="currentColor" aria-hidden="true">
              <path d="M8 5.2v13.6c0 .8.9 1.3 1.6.9l10.2-6.8a1.1 1.1 0 0 0 0-1.8L9.6 4.3A1.1 1.1 0 0 0 8 5.2Z" />
            </svg>
          </button>

          <button
            class="console-icon console-replay"
            type="button"
            aria-label="重播"
            title="重播 (R)"
            @click="workbench.requestReplay()"
          >
            <svg
              viewBox="0 0 24 24"
              class="size-4"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" />
              <path d="M4 4.5v4.2h4.2" />
            </svg>
          </button>

          <button
            class="console-icon console-clear"
            type="button"
            aria-label="清空轨迹"
            title="清空轨迹 (C)"
            @click="workbench.requestClear()"
          >
            <svg
              viewBox="0 0 24 24"
              class="size-4"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M5 17h9.5M4.5 12.5 9 8l6 6-4.5 4.5H6.5l-2-2a2.1 2.1 0 0 1 0-3Z" />
              <path d="m13.5 4.5 6 6" />
            </svg>
          </button>

          <span class="console-rule console-rule-a" aria-hidden="true" />

          <div class="console-track">
            <input
              class="timeline"
              type="range"
              min="0"
              max="1000"
              step="1"
              :value="scrubValue"
              :style="{ '--fill': `${percent}%` }"
              aria-label="播放进度"
              :aria-valuetext="`${percent}%`"
              data-testid="canvas-progress"
              @input="onSeek"
            />
            <span class="console-readout">{{ percent }}%</span>
          </div>

          <span class="console-rule console-rule-b" aria-hidden="true" />

          <div class="console-speed">
            <span class="speed-cap">速度</span>
            <input
              class="speed"
              type="range"
              min="0.25"
              max="8"
              step="0.25"
              :value="speed"
              aria-label="动画速度"
              @input="onSpeedInput"
            />
            <span class="console-readout">{{ speed }}x</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.canvas-stage {
  --stage-cyan: #72e6d1;
  --stage-red: #ff4f7b;
  --stage-on-cyan: #04141a;
  --stage-paper: #f2f6fb;
  --stage-panel: rgb(9 13 18 / 0.8);
  --stage-line: rgb(231 238 247 / 0.12);
  --stage-rule: rgb(231 238 247 / 0.16);
  --stage-track: rgb(231 238 247 / 0.14);
  --stage-grid: rgb(231 238 247 / 0.05);
  --stage-etch: rgb(231 238 247 / 0.1);
}

/* 覆盖全局青色/紫色渐变底：石墨仪器台 + 冷青与信号红作为极低强度环境光。 */
.canvas-stage.canvas-bg {
  background:
    radial-gradient(120% 95% at 50% 0%, rgb(114 230 209 / 0.07), transparent 58%),
    radial-gradient(95% 80% at 50% 105%, rgb(255 79 123 / 0.055), transparent 62%),
    linear-gradient(180deg, #0c1116 0%, #070a0e 100%);
}

:global([data-theme='light'] .canvas-stage) {
  --stage-cyan: #0f8f80;
  --stage-red: #e11d48;
  --stage-on-cyan: #ffffff;
  --stage-paper: #10233a;
  --stage-panel: rgb(255 255 255 / 0.88);
  --stage-line: rgb(16 28 45 / 0.12);
  --stage-rule: rgb(16 28 45 / 0.14);
  --stage-track: rgb(16 28 45 / 0.14);
  --stage-grid: rgb(16 28 45 / 0.055);
  --stage-etch: rgb(16 28 45 / 0.12);
}

:global([data-theme='light'] .canvas-stage.canvas-bg) {
  background:
    radial-gradient(120% 95% at 50% 0%, rgb(15 143 128 / 0.07), transparent 60%),
    radial-gradient(95% 80% at 50% 105%, rgb(225 29 72 / 0.05), transparent 62%),
    #f6f8fb;
}

/* 刻线网格只在中心有效区域显现，像仪器面板的蚀刻参考线。 */
.canvas-stage::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image:
    linear-gradient(to right, var(--stage-grid) 1px, transparent 1px),
    linear-gradient(to bottom, var(--stage-grid) 1px, transparent 1px);
  background-size: 32px 32px;
  mask-image: radial-gradient(58% 54% at 50% 50%, #000 0%, transparent 88%);
  -webkit-mask-image: radial-gradient(58% 54% at 50% 50%, #000 0%, transparent 88%);
}

.plate {
  max-width: min(64vw, 320px);
  padding: 6px 10px 7px;
  border: 1px solid var(--stage-line);
  border-radius: 6px;
  background: var(--stage-panel);
  backdrop-filter: blur(12px);
}

.plate-sep {
  width: 1px;
  height: 9px;
  background: var(--stage-rule);
}

.console {
  padding: 6px;
  border: 1px solid var(--stage-line);
  border-radius: 8px;
  background: var(--stage-panel);
  box-shadow:
    0 20px 42px -26px rgb(0 0 0 / 0.9),
    inset 0 1px 0 rgb(255 255 255 / 0.05);
  backdrop-filter: blur(14px) saturate(140%);
}

.console-row {
  display: grid;
  grid-template-areas: 'play replay clear rulea track ruleb speed';
  grid-template-columns: auto auto auto 1px minmax(0, 1fr) 1px auto;
  align-items: center;
  column-gap: 8px;
}

.transport {
  grid-area: play;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border: 0;
  border-radius: 6px;
  background: var(--stage-cyan);
  color: var(--stage-on-cyan);
  cursor: pointer;
  transition: background-color 0.14s ease, transform 0.14s ease;
}

.transport:hover {
  background: color-mix(in srgb, var(--stage-cyan) 86%, var(--stage-paper));
}

.transport:active {
  transform: scale(0.96);
}

.console-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--stage-paper);
  opacity: 0.72;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease, opacity 0.14s ease;
}

.console-icon:hover {
  opacity: 1;
  background: var(--stage-line);
  color: var(--stage-cyan);
}

.console-replay {
  grid-area: replay;
}

.console-clear {
  grid-area: clear;
}

.console-clear:hover {
  color: var(--stage-red);
}

.console-rule {
  width: 1px;
  height: 20px;
  background: var(--stage-rule);
}

.console-rule-a {
  grid-area: rulea;
}

.console-rule-b {
  grid-area: ruleb;
}

.console-track {
  grid-area: track;
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.console-speed {
  grid-area: speed;
  display: flex;
  align-items: center;
  gap: 6px;
}

.speed-cap {
  font-size: 10px;
  line-height: 1;
  color: var(--stage-paper);
  opacity: 0.55;
  white-space: nowrap;
}

.console-readout {
  flex: none;
  min-width: 4ch;
  text-align: right;
  font-size: 11px;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: var(--stage-paper);
  opacity: 0.66;
}

.console-speed .console-readout {
  min-width: 5ch;
}

.timeline {
  flex: 1 1 auto;
  min-width: 0;
  width: 100%;
  height: 22px;
  margin: 0;
  accent-color: var(--stage-cyan);
  background: transparent;
  cursor: pointer;
  -webkit-appearance: none;
  appearance: none;
}

.timeline::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 2px;
  background: linear-gradient(
    to right,
    var(--stage-cyan) 0,
    var(--stage-cyan) var(--fill, 0%),
    var(--stage-track) var(--fill, 0%),
    var(--stage-track) 100%
  );
}

.timeline::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 12px;
  height: 12px;
  margin-top: -4px;
  border: 2px solid var(--stage-cyan);
  border-radius: 50%;
  background: var(--stage-paper);
  box-shadow: 0 0 0 3px rgb(114 230 209 / 0.14);
}

.timeline::-moz-range-track {
  height: 4px;
  border-radius: 2px;
  background: var(--stage-track);
}

.timeline::-moz-range-progress {
  height: 4px;
  border-radius: 2px;
  background: var(--stage-cyan);
}

.timeline::-moz-range-thumb {
  width: 12px;
  height: 12px;
  border: 2px solid var(--stage-cyan);
  border-radius: 50%;
  background: var(--stage-paper);
}

.speed {
  width: 76px;
  height: 22px;
  margin: 0;
  accent-color: var(--stage-cyan);
  cursor: pointer;
}

.console button:focus-visible,
.console input:focus-visible {
  outline: 2px solid var(--stage-cyan);
  outline-offset: 2px;
}

@media (max-width: 639px) {
  .console-row {
    grid-template-areas:
      'play replay clear track'
      'speed speed speed speed';
    grid-template-columns: auto auto auto minmax(0, 1fr);
    row-gap: 6px;
  }

  .console-rule {
    display: none;
  }

  .console-speed {
    padding-top: 6px;
    border-top: 1px solid var(--stage-line);
  }

  .console-speed .speed {
    flex: 1 1 auto;
    width: auto;
    min-width: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .transport,
  .console-icon {
    transition: none;
  }
}
</style>
