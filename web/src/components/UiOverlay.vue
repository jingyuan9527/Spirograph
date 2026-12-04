<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()
const promptValue = ref('')
const promptInput = ref<HTMLInputElement | null>(null)

watch(
  () => ui.promptState,
  async (state) => {
    if (!state) return
    promptValue.value = state.value
    await nextTick()
    promptInput.value?.focus()
    promptInput.value?.select()
  },
)

function submitPrompt(): void {
  ui.resolvePrompt(promptValue.value.trim())
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  if (ui.confirmState) {
    event.preventDefault()
    ui.resolveConfirm(false)
  } else if (ui.promptState) {
    event.preventDefault()
    ui.resolvePrompt(null)
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

function toneClass(tone: 'info' | 'success' | 'error'): string {
  if (tone === 'success') return 'border-emerald-500/40 text-emerald-400'
  if (tone === 'error') return 'border-red-500/45 text-red-400'
  return 'border-line text-ink'
}
</script>

<template>
  <Teleport to="body">
    <div
      class="pointer-events-none fixed inset-x-3 bottom-20 z-[80] flex flex-col items-center gap-2 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:items-end"
    >
      <TransitionGroup name="fade">
        <div
          v-for="toast in ui.toasts"
          :key="toast.id"
          class="pointer-events-auto flex max-w-[92vw] items-center gap-2 rounded-lg border bg-surface px-3 py-2 text-[12px] shadow-[var(--shadow)] sm:max-w-sm"
          :class="toneClass(toast.tone)"
        >
          <span
            class="size-1.5 shrink-0 rounded-full"
            :class="
              toast.tone === 'success' ? 'bg-emerald-400' : toast.tone === 'error' ? 'bg-red-400' : 'bg-accent'
            "
          />
          <span class="min-w-0 break-words">{{ toast.message }}</span>
          <button class="ml-1 shrink-0 opacity-50 hover:opacity-100" type="button" aria-label="关闭提示" @click="ui.dismissToast(toast.id)">
            ×
          </button>
        </div>
      </TransitionGroup>
    </div>

    <Transition name="fade">
      <div
        v-if="ui.confirmState"
        class="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
        @click.self="ui.resolveConfirm(false)"
      >
        <div class="w-full max-w-sm rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow)]">
          <h2 class="text-[15px] font-semibold">{{ ui.confirmState.title }}</h2>
          <p class="mt-1.5 text-[12px] leading-relaxed text-muted">{{ ui.confirmState.message }}</p>
          <div class="mt-4 flex gap-2">
            <button class="btn flex-1 py-2" type="button" @click="ui.resolveConfirm(false)">取消</button>
            <button
              class="btn flex-1 py-2"
              :class="ui.confirmState.danger ? 'border-red-500/60 bg-red-500/10 text-red-400 hover:border-red-500 hover:text-red-300' : 'btn-primary'"
              type="button"
              data-testid="confirm-ok"
              @click="ui.resolveConfirm(true)"
            >
              {{ ui.confirmState.confirmText }}
            </button>
          </div>
        </div>
      </div>
    </Transition>

    <Transition name="fade">
      <div
        v-if="ui.promptState"
        class="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
        @click.self="ui.resolvePrompt(null)"
      >
        <div class="w-full max-w-sm rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow)]">
          <h2 class="text-[15px] font-semibold">{{ ui.promptState.title }}</h2>
          <label class="mt-2 block">
            <span class="field-label mb-1.5">{{ ui.promptState.label }}</span>
            <input
              ref="promptInput"
              v-model="promptValue"
              class="field"
              data-testid="prompt-input"
              maxlength="40"
              @keydown.enter.prevent="submitPrompt"
            />
          </label>
          <div class="mt-4 flex gap-2">
            <button class="btn flex-1 py-2" type="button" @click="ui.resolvePrompt(null)">取消</button>
            <button class="btn btn-primary flex-1 py-2" type="button" @click="submitPrompt">确定</button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>