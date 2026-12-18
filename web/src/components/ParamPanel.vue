<script setup lang="ts">
import { computed } from 'vue'
import { useGearStore } from '@/stores/gears'
import { useUiStore } from '@/stores/ui'
import { useWorkbenchStore } from '@/stores/workbench'
import { gcd, lobes, holeRatio } from '@/lib/math'
import { issuesText, validateGear } from '@/lib/validate'
import { downloadText, safeFileName } from '@/lib/download'
import type { GearMode } from '@/types'

const emit = defineEmits<{
  share: []
  export: []
  video: []
}>()

const workbench = useWorkbenchStore()
const gearStore = useGearStore()
const ui = useUiStore()

const cfg = computed(() => workbench.current)
const activeHole = computed(() => workbench.holeIndex)
const holePercent = computed(() => Math.round(holeRatio(cfg.value!, activeHole.value) * 100))
const speed = computed(() => cfg.value?.defaults?.speed ?? 1)
const lineWidth = computed(() => cfg.value?.defaults?.lineWidth ?? 1.5)
const color = computed(() => cfg.value?.defaults?.color ?? '#22d3ee')

const ratioText = computed(() => {
  if (!cfg.value) return ''
  const g = gcd(cfg.value.baseTeeth, cfg.value.rollingTeeth) || 1
  return `${cfg.value.baseTeeth / g}:${cfg.value.rollingTeeth / g}`
})

const lobeCount = computed(() => (cfg.value ? lobes(cfg.value) : 0))
const sampleHint = computed(() => {
  const count = lobeCount.value
  return Math.max(1024, Math.min(8192, count * 72))
})

const issues = computed(() => (cfg.value ? validateGear(cfg.value) : []))
const duplicateWarnings = computed(() => {
  if (!cfg.value || issues.value.length) return []
  return gearStore.checkForWarnings(cfg.value, activeHole.value)
})

const isSaved = computed(() => {
  if (!cfg.value) return false
  return gearStore.mine.some((g) => g.id === cfg.value!.id)
})

const SWATCHES = [
  '#22d3ee',
  '#a78bfa',
  '#f472b6',
  '#fbbf24',
  '#34d399',
  '#fb7185',
  '#e879f9',
  '#38bdf8',
  '#f97316',
  '#facc15',
  '#e2e8f0',
  '#94a3b8',
]

function setMode(mode: GearMode): void {
  workbench.setMode(mode)
}

function onBaseInput(event: Event): void {
  workbench.setBaseTeeth(Number((event.target as HTMLInputElement).value))
}

function onRollingInput(event: Event): void {
  workbench.setRollingTeeth(Number((event.target as HTMLInputElement).value))
}

function onNameInput(event: Event): void {
  workbench.rename((event.target as HTMLInputElement).value)
}

function onHoleSlider(event: Event): void {
  workbench.setHoleRatio(activeHole.value, Number((event.target as HTMLInputElement).value) / 100)
}

function onLineWidth(event: Event): void {
  workbench.setLineWidth(Number((event.target as HTMLInputElement).value))
}

function onColorInput(event: Event): void {
  workbench.setColor((event.target as HTMLInputElement).value)
}

function onSpeed(event: Event): void {
  workbench.setSpeed(Number((event.target as HTMLInputElement).value))
}

async function save(): Promise<void> {
  if (!cfg.value) return
  if (issues.value.length) {
    ui.toast(`无法保存：${issuesText(issues.value)}`, 'error')
    return
  }
  if (isSaved.value) {
    gearStore.update(cfg.value)
    workbench.markSaved()
    ui.toast('已保存到我的齿轮', 'success')
    return
  }
  const name = await ui.prompt('保存齿轮', '为这个齿轮起个名字', cfg.value.name)
  if (name === null) return
  const saved = gearStore.saveNew(cfg.value, name)
  workbench.adoptSaved(saved, saved.id)
  ui.toast(`已保存「${saved.name}」`, 'success')
}

async function saveAs(): Promise<void> {
  if (!cfg.value) return
  if (issues.value.length) {
    ui.toast(`无法保存：${issuesText(issues.value)}`, 'error')
    return
  }
  const name = await ui.prompt('另存为', '新齿轮的名称', `${cfg.value.name} 副本`.slice(0, 40))
  if (name === null) return
  const saved = gearStore.saveNew(cfg.value, name)
  workbench.adoptSaved(saved, saved.id)
  ui.toast(`已另存为「${saved.name}」`, 'success')
}

function exportJSON(): void {
  if (!cfg.value) return
  downloadText(JSON.stringify(cfg.value, null, 2), `${safeFileName(cfg.value.name)}.json`)
}

const exportDisabled = computed(() => issues.value.length > 0)
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-surface" data-testid="param-panel">
    <div v-if="cfg" class="param-body min-h-0 flex-1 overflow-y-auto thin-scroll px-3.5 py-3">
      <!-- 名称与摘要 -->
      <div class="param-head flex items-start gap-2">
        <input
          class="field !border-transparent !bg-transparent px-1 text-[15px] font-semibold"
          :value="cfg.name"
          maxlength="40"
          aria-label="齿轮名称"
          @input="onNameInput"
        />
        <span class="chip mt-1 shrink-0" :class="workbench.dirty ? 'text-amber-500' : 'text-accent'">
          {{ workbench.dirty ? '草稿' : isSaved ? '已保存' : '预设' }}
        </span>
      </div>
      <p class="mb-3 px-1 text-[11px] text-muted">
        {{ cfg.mode === 'inner' ? '内切' : '外切' }} · {{ ratioText }} · {{ lobeCount }} 瓣 · 采样
        {{ sampleHint }}
      </p>

      <div
        v-if="issues.length || duplicateWarnings.length"
        class="mb-3 space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-snug text-amber-500"
      >
        <p v-for="issue in [...issues, ...duplicateWarnings]" :key="issue.code + issue.message">
          {{ issue.message }}
        </p>
      </div>

      <!-- 模式与齿数 -->
      <section class="param-section">
        <div class="field-label mb-1.5">传动方式</div>
        <div class="seg grid w-full grid-cols-2">
          <button type="button" data-testid="mode-inner" :data-active="cfg.mode === 'inner'" @click="setMode('inner')">
            <span class="block">内切</span>
            <span class="block text-[9px] font-normal opacity-60">曲线在环内</span>
          </button>
          <button type="button" data-testid="mode-outer" :data-active="cfg.mode === 'outer'" @click="setMode('outer')">
            <span class="block">外切</span>
            <span class="block text-[9px] font-normal opacity-60">齿轮绕外侧</span>
          </button>
        </div>
      </section>

      <section class="param-section grid grid-cols-2 gap-2.5">
        <label class="block">
          <span class="field-label mb-1.5">固定齿环 R</span>
          <input class="field tabular-nums" type="number" min="12" max="240" step="1" :value="cfg.baseTeeth" @change="onBaseInput" />
        </label>
        <label class="block">
          <span class="field-label mb-1.5">滚动齿轮 r</span>
          <input class="field tabular-nums" type="number" min="4" max="240" step="1" :value="cfg.rollingTeeth" @change="onRollingInput" />
        </label>
      </section>

      <!-- 笔孔 -->
      <section class="param-section">
        <div class="field-label mb-1.5">
          <span>笔孔</span>
          <span class="text-accent normal-case">当前 {{ holePercent }}%</span>
        </div>
        <div class="mb-2 flex flex-wrap gap-1.5">
          <button
            v-for="(hole, index) in cfg.penHoles"
            :key="`${index}-${hole}`"
            class="chip transition-colors"
            :class="index === activeHole ? 'border-accent/60 bg-accent/10 text-accent' : ''"
            type="button"
            @click="workbench.setHoleIndex(index)"
          >
            孔 {{ index + 1 }} · {{ Math.round(hole * 100) }}%
          </button>
          <button
            v-if="cfg.penHoles.length < 6"
            class="chip border-dashed hover:border-accent hover:text-accent"
            type="button"
            @click="workbench.addHole()"
          >
            + 添加
          </button>
        </div>
        <input
          class="w-full"
          type="range"
          min="8"
          max="96"
          step="1"
          :value="holePercent"
          aria-label="当前笔孔位置"
          @input="onHoleSlider"
        />
        <div class="flex justify-between text-[10px] text-muted">
          <span>贴轴 8%</span>
          <button
            v-if="cfg.penHoles.length > 1"
            class="text-muted transition-colors hover:text-red-400"
            type="button"
            @click="workbench.removeHole(activeHole)"
          >
            删除当前笔孔
          </button>
          <span>贴齿缘 96%</span>
        </div>
      </section>

      <!-- 样式 -->
      <section class="param-section">
        <div class="field-label mb-1.5">
          <span>颜色与线宽</span>
          <span class="normal-case">{{ lineWidth.toFixed(1) }} px</span>
        </div>
        <div class="mb-2 flex flex-wrap items-center gap-1.5">
          <button
            v-for="swatch in SWATCHES"
            :key="swatch"
            class="size-6 rounded-md border-2 transition-transform hover:scale-110"
            :class="color.toLowerCase() === swatch.toLowerCase() ? 'border-ink' : 'border-transparent'"
            :style="{ backgroundColor: swatch }"
            type="button"
            :title="swatch"
            @click="workbench.setColor(swatch)"
          />
          <label class="relative inline-flex size-6 cursor-pointer items-center justify-center rounded-md border border-line bg-surface-2">
            <svg viewBox="0 0 24 24" class="size-3.5 text-muted" fill="none" stroke="currentColor" stroke-width="1.6">
              <path d="M12 3v18M3 12h18" />
            </svg>
            <input
              class="absolute inset-0 cursor-pointer opacity-0"
              type="color"
              :value="color"
              aria-label="自定义颜色"
              @input="onColorInput"
            />
          </label>
        </div>
        <input
          class="w-full"
          type="range"
          min="0.5"
          max="6"
          step="0.1"
          :value="lineWidth"
          aria-label="线宽"
          @input="onLineWidth"
        />
      </section>

      <!-- 速度 -->
      <section class="param-section">
        <div class="field-label mb-1.5">
          <span>动画速度</span>
          <span class="normal-case">{{ speed.toFixed(2) }}x</span>
        </div>
        <input
          class="w-full"
          type="range"
          min="0.25"
          max="8"
          step="0.25"
          :value="speed"
          aria-label="动画速度"
          @input="onSpeed"
        />
        <div class="flex justify-between text-[10px] text-muted">
          <span>慢 0.25x</span>
          <span>快 8x</span>
        </div>
      </section>

      <!-- 操作 -->
      <div class="param-actions grid grid-cols-2 gap-2">
        <button class="btn btn-primary py-2" type="button" data-testid="save" @click="save">保存</button>
        <button class="btn py-2" type="button" @click="saveAs">另存为</button>
        <button
          class="btn col-span-2 py-2"
          type="button"
          data-testid="video-export-open"
          :disabled="exportDisabled"
          @click="emit('video')"
        >
          <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
            <rect x="3" y="5" width="13" height="14" rx="2" />
            <path d="m16 10 5-3v10l-5-3" />
          </svg>
          制作节奏视频
        </button>
        <button class="btn py-2" type="button" data-testid="share" :disabled="exportDisabled" @click="emit('share')">分享链接</button>
        <button class="btn py-2" type="button" data-testid="export" :disabled="exportDisabled" @click="emit('export')">导出图片</button>
      </div>
      <button class="btn btn-ghost mt-2 w-full text-[12px]" type="button" @click="exportJSON">导出 JSON</button>

      <p class="param-note pb-2 text-[10px] leading-relaxed text-muted">
        {{
          workbench.sharedPreview
            ? '这是分享链接的预览，点保存后才会加入「我的齿轮」。'
            : '调参是临时工作副本，点「保存」写入「我的齿轮」，刷新后不丢失。'
        }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.param-head {
  padding-bottom: 10px;
  border-bottom: 1px solid var(--border);
}

.param-section {
  margin-bottom: 15px;
  padding-bottom: 14px;
  border-bottom: 1px solid color-mix(in srgb, var(--border) 72%, transparent);
}

.param-actions {
  padding-top: 1px;
}

.param-note {
  margin-top: 11px;
  padding-top: 9px;
  border-top: 1px solid color-mix(in srgb, var(--border) 65%, transparent);
  text-align: left;
  line-height: 1.55;
}
</style>
