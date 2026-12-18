<script setup lang="ts">
import { useSettingsStore } from '@/stores/settings'

const settings = useSettingsStore()
</script>

<template>
  <header class="flex h-13 shrink-0 items-center gap-3 border-b border-line bg-surface px-3 sm:px-4">
    <div class="flex items-center gap-2.5">
      <span class="topbar-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" class="size-[19px]" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="16" cy="16" r="11" opacity="0.32" />
          <circle cx="16" cy="16" r="5.5" />
          <circle cx="16" cy="5" r="2.4" />
          <path d="M16 5c6 0 11 5 11 11" stroke-dasharray="2 2" opacity="0.72" />
        </svg>
      </span>
      <h1 class="text-[14px] font-semibold">万花尺</h1>
      <span class="topbar-divider hidden sm:block" aria-hidden="true" />
      <span class="hidden text-[10px] text-muted sm:inline">参数化光绘工作台</span>
    </div>

    <div class="ml-auto flex items-center gap-1">
      <span class="topbar-count hidden mr-1 sm:inline-flex">60 组齿轮</span>
      <button
        class="icon-btn"
        :class="settings.guides ? 'text-accent' : ''"
        type="button"
        :aria-pressed="settings.guides"
        title="显示/隐藏导轨（节圆虚线）"
        @click="settings.toggleGuides()"
      >
        <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="1.6">
          <circle cx="12" cy="12" r="8" stroke-dasharray="2.6 2.6" />
          <circle cx="12" cy="12" r="3" />
          <path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4" />
        </svg>
      </button>
      <button class="icon-btn" type="button" title="切换深色/亮色主题" @click="settings.toggleTheme()">
        <svg v-if="settings.theme === 'dark'" viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="1.6">
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2v2.4M12 19.6V22M2 12h2.4M19.6 12H22M4.9 4.9l1.7 1.7M17.4 17.4l1.7 1.7M19.1 4.9l-1.7 1.7M6.6 17.4l-1.7 1.7" />
        </svg>
        <svg v-else viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="1.6">
          <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
        </svg>
      </button>
    </div>
  </header>
</template>

<style scoped>
.topbar-mark {
  display: inline-flex;
  width: 30px;
  height: 30px;
  align-items: center;
  justify-content: center;
  border: 1px solid color-mix(in srgb, var(--accent) 32%, var(--border));
  border-radius: 6px;
  background: color-mix(in srgb, var(--accent) 7%, var(--surface-2));
  color: var(--accent);
}

.topbar-divider {
  width: 1px;
  height: 16px;
  background: var(--border);
}

.topbar-count {
  align-items: center;
  min-height: 24px;
  padding: 0 7px;
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--muted);
  font-size: 9px;
  font-variant-numeric: tabular-nums;
}
</style>
