import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { ToastItem } from '@/types'

interface ConfirmState {
  title: string
  message: string
  confirmText: string
  danger: boolean
}

interface PromptState {
  title: string
  label: string
  value: string
}

type Resolver<T> = (value: T) => void

export const useUiStore = defineStore('ui', () => {
  const toasts = ref<ToastItem[]>([])
  const confirmState = ref<ConfirmState | null>(null)
  const promptState = ref<PromptState | null>(null)
  let confirmResolver: Resolver<boolean> | null = null
  let promptResolver: Resolver<string | null> | null = null
  let toastSeed = 0

  function toast(message: string, tone: ToastItem['tone'] = 'info'): void {
    const id = ++toastSeed
    toasts.value.push({ id, message, tone })
    setTimeout(() => {
      toasts.value = toasts.value.filter((t) => t.id !== id)
    }, 3200)
  }

  function dismissToast(id: number): void {
    toasts.value = toasts.value.filter((t) => t.id !== id)
  }

  function confirm(title: string, message: string, options: { confirmText?: string; danger?: boolean } = {}): Promise<boolean> {
    confirmResolver?.(false)
    confirmState.value = {
      title,
      message,
      confirmText: options.confirmText || '确认',
      danger: options.danger ?? false,
    }
    return new Promise<boolean>((resolve) => {
      confirmResolver = resolve
    })
  }

  function resolveConfirm(value: boolean): void {
    confirmResolver?.(value)
    confirmResolver = null
    confirmState.value = null
  }

  function prompt(title: string, label: string, value = ''): Promise<string | null> {
    promptResolver?.(null)
    promptState.value = { title, label, value }
    return new Promise<string | null>((resolve) => {
      promptResolver = resolve
    })
  }

  function resolvePrompt(value: string | null): void {
    promptResolver?.(value)
    promptResolver = null
    promptState.value = null
  }

  return {
    toasts,
    confirmState,
    promptState,
    toast,
    dismissToast,
    confirm,
    resolveConfirm,
    prompt,
    resolvePrompt,
  }
})