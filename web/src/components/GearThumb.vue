<script setup lang="ts">
import { computed } from 'vue'
import { computeBBox, lobes, previewPoints } from '@/lib/math'
import { readableColor } from '@/lib/color'
import { useSettingsStore } from '@/stores/settings'
import type { GearConfig } from '@/types'

const props = withDefaults(
  defineProps<{
    config: GearConfig
    holeIndex?: number
    strokeWidth?: number
  }>(),
  { strokeWidth: 1.2 },
)

const settings = useSettingsStore()

const geometry = computed(() => {
  const idx = props.holeIndex ?? props.config.defaults?.holeIndex ?? 0
  const count = Math.min(1400, Math.max(180, lobes(props.config) * 12))
  const points = previewPoints(props.config, idx, count)
  const box = computeBBox(points)
  const span = Math.max(box.maxX - box.minX, box.maxY - box.minY, 1)
  const pad = span * 0.1
  let d = ''
  for (let i = 0; i < points.length; i++) {
    d += `${i === 0 ? 'M' : 'L'}${points[i].x.toFixed(2)} ${points[i].y.toFixed(2)}`
  }
  return {
    d,
    viewBox: `${(box.minX - pad).toFixed(2)} ${(box.minY - pad).toFixed(2)} ${(span + pad * 2).toFixed(2)} ${(span + pad * 2).toFixed(2)}`,
  }
})

const stroke = computed(() => readableColor(props.config.defaults?.color || '#22d3ee', settings.theme))
</script>

<template>
  <svg :viewBox="geometry.viewBox" preserveAspectRatio="xMidYMid meet" class="h-full w-full" aria-hidden="true">
    <path
      :d="geometry.d"
      fill="none"
      :stroke="stroke"
      :stroke-width="strokeWidth"
      stroke-linecap="round"
      stroke-linejoin="round"
      vector-effect="non-scaling-stroke"
    />
  </svg>
</template>