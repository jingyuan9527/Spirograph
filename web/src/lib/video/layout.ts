import type { BBox } from '@/types'
import type { VideoSettings } from './timeline'

export interface VideoRect {
  x: number
  y: number
  width: number
  height: number
}

export interface VideoComposition {
  safe: VideoRect
  stage: VideoRect
  title: {
    x: number
    brandY: number
    nameY: number
    metaY: number
    brandSize: number
    nameSize: number
    metaSize: number
    maxWidth: number
  }
  signal: {
    x: number
    y: number
    width: number
  }
  rightReserve: number
  bottomReserve: number
}

const PORTRAIT: Omit<VideoComposition, 'title' | 'signal'> = {
  // 右侧留给平台互动按钮，底部留给文案、音乐和按钮区。
  safe: { x: 0.065, y: 0.07, width: 0.79, height: 0.735 },
  stage: { x: 0.07, y: 0.09, width: 0.78, height: 0.56 },
  rightReserve: 0.145,
  bottomReserve: 0.195,
}

const PORTRAIT_3_4: Omit<VideoComposition, 'title' | 'signal'> = {
  safe: { x: 0.065, y: 0.07, width: 0.87, height: 0.735 },
  stage: { x: 0.07, y: 0.09, width: 0.85, height: 0.56 },
  rightReserve: 0.065,
  bottomReserve: 0.195,
}

/**
 * 竖屏发布构图。舞台、落版和信号条全部位于安全区内；右侧与底部留白直接交给平台 UI。
 * 返回归一化坐标，预览与成片使用同一份布局，避免“预览好看、导出被挡”。
 */
export function computeVideoComposition(settings: VideoSettings): VideoComposition {
  const base = settings.aspect === 'portrait' ? PORTRAIT : PORTRAIT_3_4
  const textX = base.safe.x
  const maxWidth = base.safe.x + base.safe.width - textX
  return {
    ...base,
    title: {
      x: textX,
      brandY: 0.672,
      nameY: 0.728,
      metaY: 0.775,
      brandSize: 0.018,
      nameSize: settings.aspect === 'portrait' ? 0.058 : 0.05,
      metaSize: 0.027,
      maxWidth,
    },
    signal: {
      x: base.stage.x,
      y: 0.795,
      width: base.stage.width,
    },
  }
}

export interface StageCamera {
  /** 归一化舞台中心。 */
  centerX: number
  centerY: number
  /** 模型单位到归一化画布长度的比例。 */
  scale: number
  /** 当前取景的模型包围盒。 */
  bounds: BBox
}

/**
 * 视频取景相机：为“好看的成片”优先放大曲线，而不是为了不裁齿轮把主体缩成小点。
 * 当曲线和完整齿轮都在同一范围时按完整齿轮取景；笔孔靠近中心时曲线更小，则平滑放大，
 * 但仍保留至少一部分齿轮作为运动参照。所有结果确定可复现，并受舞台安全区约束。
 */
export function computeStageCamera(
  bbox: BBox,
  extent: number,
  settings: VideoSettings,
): StageCamera {
  const composition = computeVideoComposition(settings)
  const w = Math.max(1, bbox.maxX - bbox.minX)
  const h = Math.max(1, bbox.maxY - bbox.minY)
  const curveSpan = Math.max(w, h)
  const fullSpan = extent * 2
  // 曲线必须成为画面主角。笔孔靠近中心时曲线很小，镜头最多放大到完整齿轮范围和曲线范围的
  // 一个折中尺度，既不会把小曲线缩成点，也不会让密集曲线冲出安全区。
  const cameraSpan = Math.max(curveSpan * 1.12, Math.min(fullSpan * 0.72, curveSpan * 1.6))
  const widthToHeight = settings.aspect === 'portrait' ? 9 / 16 : 3 / 4
  // 以“归一化画布宽度”为单位。舞台高度换算成宽度后参与约束，得到真正最大的等比放大。
  const stageInWidthUnits = Math.min(
    composition.stage.width,
    composition.stage.height / widthToHeight,
  )
  const scale = stageInWidthUnits / cameraSpan
  const cx = (bbox.minX + bbox.maxX) / 2
  const cy = (bbox.minY + bbox.maxY) / 2
  return {
    centerX: composition.stage.x + composition.stage.width / 2,
    centerY: composition.stage.y + composition.stage.height / 2,
    scale,
    bounds: {
      minX: cx - (composition.stage.width / 2) / scale,
      maxX: cx + (composition.stage.width / 2) / scale,
      minY: cy - (composition.stage.height / 2) / scale,
      maxY: cy + (composition.stage.height / 2) / scale,
    },
  }
}
