<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { computeBBox, samplePoints } from '@/lib/math'
import { buildSVG, computeLayout, renderPNG, type ExportBackground } from '@/lib/exporter'
import { downloadBlob, downloadText, safeFileName } from '@/lib/download'
import { useUiStore } from '@/stores/ui'
import { useWorkbenchStore } from '@/stores/workbench'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const workbench = useWorkbenchStore()
const ui = useUiStore()

const format = ref<'png' | 'svg'>('png')
const scale = ref<1 | 2 | 4>(2)
const background = ref<ExportBackground>('dark')
const busy = ref(false)

const backgrounds: Array<{ id: ExportBackground; label: string }> = [
  { id: 'transparent', label: '透明' },
  { id: 'dark', label: '深色' },
  { id: 'white', label: '纯白' },
]
const scales: Array<1 | 2 | 4> = [1, 2, 4]

const config = computed(() => workbench.current)
const preview = computed(() => {
  if (!config.value) return null
  const points = samplePoints(config.value, workbench.holeIndex)
  const bbox = computeBBox(points)
  const style = {
    color: config.value.defaults?.color || '#22d3ee',
    lineWidth: config.value.defaults?.lineWidth ?? 1.5,
  }
  const longEdge = format.value === 'svg' ? 1024 : 1024 * scale.value
  const layout = computeLayout(bbox, longEdge, style)
  return { points, bbox, style, layout }
})

watch(
  () => props.open,
  (open) => {
    if (open) busy.value = false
  },
)

function chooseBackground(value: ExportBackground): void {
  background.value = value
}

async function confirm(): Promise<void> {
  if (!preview.value || !config.value || busy.value) return
  const { points, bbox, style } = preview.value
  const name = safeFileName(config.value.name)
  busy.value = true
  try {
    if (format.value === 'svg') {
      const svg = buildSVG(points, bbox, style, background.value, 1024)
      downloadText(svg, `${name}.svg`, 'image/svg+xml')
    } else {
      const blob = await renderPNG(points, bbox, style, background.value, scale.value)
      downloadBlob(blob, `${name}@${scale.value}x.png`)
    }
    ui.toast(`已导出 ${format.value.toUpperCase()}`, 'success')
    emit('close')
  } catch (error) {
    console.error('[export] 导出失败', error)
    ui.toast(`导出失败：${(error as Error).message}`, 'error')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="open"
        class="fixed inset-0 z-[60] flex items-end justify-center bg-black/55 p-0 backdrop-blur-sm sm:items-center sm:p-4"
        @click.self="emit('close')"
      >
        <div class="w-full max-w-md rounded-t-2xl border border-line bg-surface p-4 shadow-[var(--shadow)] sm:rounded-2xl">
          <div class="mb-3 flex items-center justify-between">
            <div>
              <h2 class="text-[15px] font-semibold">导出曲线</h2>
              <p class="text-[10px] text-muted">只导出完整曲线，不含齿轮与导轨</p>
            </div>
            <button class="icon-btn" type="button" aria-label="关闭" @click="emit('close')">
              <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>

          <div class="space-y-3">
            <div>
              <div class="field-label mb-1.5">格式</div>
              <div class="seg grid w-full grid-cols-2">
                <button type="button" :data-active="format === 'png'" @click="format = 'png'">PNG 位图</button>
                <button type="button" :data-active="format === 'svg'" @click="format = 'svg'">SVG 矢量</button>
              </div>
            </div>

            <div>
              <div class="field-label mb-1.5">背景</div>
              <div class="grid grid-cols-3 gap-2">
                <button
                  v-for="item in backgrounds"
                  :key="item.id"
                  class="btn justify-center py-2 text-[12px]"
                  :class="background === item.id ? 'border-accent text-accent' : ''"
                  type="button"
                  @click="chooseBackground(item.id)"
                >
                  {{ item.label }}
                </button>
              </div>
            </div>

            <div v-if="format === 'png'">
              <div class="field-label mb-1.5">分辨率</div>
              <div class="seg grid w-full grid-cols-3">
                <button v-for="value in scales" :key="value" type="button" :data-active="scale === value" @click="scale = value">
                  {{ value }}x
                </button>
              </div>
            </div>

            <p v-if="preview" class="rounded-lg bg-surface-2 px-2.5 py-2 text-[11px] text-muted">
              输出尺寸约 {{ preview.layout.width }} × {{ preview.layout.height }} px
              <span v-if="format === 'svg'">（矢量，尺寸仅作参考）</span>
            </p>
          </div>

          <div class="mt-4 flex gap-2">
            <button class="btn flex-1 py-2" type="button" @click="emit('close')">取消</button>
            <button class="btn btn-primary flex-1 py-2" type="button" :disabled="busy || !preview" @click="confirm">
              {{ busy ? '导出中…' : '下载' }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>