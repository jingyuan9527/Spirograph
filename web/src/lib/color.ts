import type { Theme } from '@/types'

/** 相对亮度，用于在深浅主题间保持曲线可辨识。 */
export function luminance(hex: string): number {
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex)
  if (!match) return 0.5
  const value = parseInt(match[1], 16)
  const r = (value >> 16) & 0xff
  const g = (value >> 8) & 0xff
  const b = value & 0xff
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

/** 亮色主题下压暗近白曲线，深色主题下提亮近黑曲线；导出仍用原始颜色。 */
export function readableColor(hex: string, theme: Theme): string {
  const lum = luminance(hex)
  if (theme === 'light' && lum > 0.72) return '#3f5b78'
  if (theme === 'dark' && lum < 0.2) return '#9db4cc'
  return hex
}
