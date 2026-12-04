import type { BBox, Point } from '@/types'

export type ExportBackground = 'transparent' | 'dark' | 'white'

export interface CurveStyle {
  color: string
  lineWidth: number
}

export interface RenderLayout {
  width: number
  height: number
  viewMinX: number
  viewMinY: number
  viewWidth: number
  viewHeight: number
  strokeWidth: number
}

const COLOR_RE = /^#[0-9a-fA-F]{6}$/

export function computeLayout(bbox: BBox, longEdge: number, style: CurveStyle): RenderLayout {
  const w = bbox.maxX - bbox.minX
  const h = bbox.maxY - bbox.minY
  const pad = Math.max(w, h) * 0.02
  const viewWidth = Math.max(w + pad * 2, 0.0001)
  const viewHeight = Math.max(h + pad * 2, 0.0001)
  const aspect = viewWidth / viewHeight
  const width = aspect >= 1 ? longEdge : Math.round(longEdge * aspect)
  const height = aspect >= 1 ? Math.round(longEdge / aspect) : longEdge
  const strokeWidth = Math.max(0.1, style.lineWidth * Math.max(viewWidth, viewHeight) / longEdge)
  return {
    width: Math.max(1, width),
    height: Math.max(1, height),
    viewMinX: bbox.minX - pad,
    viewMinY: bbox.minY - pad,
    viewWidth,
    viewHeight,
    strokeWidth,
  }
}

export function backgroundFill(background: ExportBackground): string | null {
  if (background === 'dark') return '#0b0f14'
  if (background === 'white') return '#ffffff'
  return null
}

function trimNumber(value: number, digits = 2): string {
  const fixed = value.toFixed(digits)
  return fixed.replace(/\.?0+$/, '') || '0'
}

function pathData(points: Point[]): string {
  let out = ''
  for (let i = 0; i < points.length; i++) {
    out += `${i === 0 ? 'M' : 'L'}${trimNumber(points[i].x)} ${trimNumber(points[i].y)}`
  }
  return out
}

export function buildSVG(
  points: Point[],
  bbox: BBox,
  style: CurveStyle,
  background: ExportBackground,
  longEdge = 1024,
): string {
  const layout = computeLayout(bbox, longEdge, style)
  const color = COLOR_RE.test(style.color) ? style.color : '#22d3ee'
  const bg = backgroundFill(background)
  const rect = bg
    ? `<rect x="${trimNumber(layout.viewMinX, 3)}" y="${trimNumber(layout.viewMinY, 3)}" width="${trimNumber(layout.viewWidth, 3)}" height="${trimNumber(layout.viewHeight, 3)}" fill="${bg}"/>`
    : ''
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" ` +
    `viewBox="${trimNumber(layout.viewMinX, 3)} ${trimNumber(layout.viewMinY, 3)} ${trimNumber(layout.viewWidth, 3)} ${trimNumber(layout.viewHeight, 3)}">` +
    rect +
    `<path fill="none" stroke="${color}" stroke-width="${trimNumber(layout.strokeWidth, 3)}" ` +
    `stroke-linecap="round" stroke-linejoin="round" d="${pathData(points)}"/>` +
    '</svg>'
  )
}

/** 离屏 Canvas 重绘曲线，返回 PNG Blob。 */
export async function renderPNG(
  points: Point[],
  bbox: BBox,
  style: CurveStyle,
  background: ExportBackground,
  scale: number,
  longEdge = 1024,
): Promise<Blob> {
  const layout = computeLayout(bbox, longEdge * scale, style)
  const canvas = document.createElement('canvas')
  canvas.width = layout.width
  canvas.height = layout.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前浏览器不支持 Canvas 导出')
  const pxPerUnit = layout.width / layout.viewWidth
  ctx.setTransform(pxPerUnit, 0, 0, pxPerUnit, -layout.viewMinX * pxPerUnit, -layout.viewMinY * pxPerUnit)

  const bg = backgroundFill(background)
  if (bg) {
    ctx.fillStyle = bg
    ctx.fillRect(layout.viewMinX, layout.viewMinY, layout.viewWidth, layout.viewHeight)
  }

  ctx.strokeStyle = COLOR_RE.test(style.color) ? style.color : '#22d3ee'
  ctx.lineWidth = layout.strokeWidth
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    if (i === 0) ctx.moveTo(p.x, p.y)
    else ctx.lineTo(p.x, p.y)
  }
  ctx.stroke()

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG 生成失败'))), 'image/png')
  })
}
