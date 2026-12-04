<script setup lang="ts">
import { ref } from 'vue'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{ open: boolean; url: string; name: string }>()
const emit = defineEmits<{ close: [] }>()

const ui = useUiStore()
const copied = ref(false)

function selectAll(event: FocusEvent): void {
  ;(event.target as HTMLInputElement).select()
}

async function copy(): Promise<void> {
  if (!props.url) return
  try {
    await navigator.clipboard.writeText(props.url)
    copied.value = true
    ui.toast('链接已复制', 'success')
    setTimeout(() => (copied.value = false), 1600)
  } catch (error) {
    console.warn('[share] 剪贴板不可用，退回手动选择', error)
    const input = document.getElementById('share-url') as HTMLInputElement | null
    input?.select()
    ui.toast('已选中链接，请按 Ctrl+C 复制', 'info')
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
              <h2 class="text-[15px] font-semibold">分享「{{ name }}」</h2>
              <p class="text-[10px] text-muted">链接携带完整参数，打开即可预览</p>
            </div>
            <button class="icon-btn" type="button" aria-label="关闭" @click="emit('close')">
              <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>

          <input id="share-url" class="field font-mono text-[11px]" :value="url" readonly @focus="selectAll" />

          <p class="mt-2 text-[10px] leading-relaxed text-muted">
            对方打开后是预览态，不会自动写入他的齿轮库；需要点「保存」才会保留。
          </p>

          <div class="mt-4 flex gap-2">
            <a class="btn flex-1 py-2" :href="url" target="_blank" rel="noreferrer">打开预览</a>
            <button class="btn btn-primary flex-1 py-2" type="button" @click="copy">
              {{ copied ? '已复制' : '复制链接' }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>