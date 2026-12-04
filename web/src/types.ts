export type GearMode = 'inner' | 'outer'

export type GearCategory = 'rose' | 'star' | 'snowflake' | 'geometry' | 'dense' | 'minimal'

export interface GearDefaults {
  holeIndex?: number
  color?: string
  lineWidth?: number
  speed?: number
}

export interface GearMeta {
  description?: string
  tags?: string[]
  category?: GearCategory
  source?: 'builtin' | 'user' | 'ai'
  createdAt?: string
}

export interface GearConfig {
  schemaVersion: number
  id: string
  name: string
  mode: GearMode
  baseTeeth: number
  rollingTeeth: number
  penHoles: number[]
  defaults?: GearDefaults
  meta?: GearMeta
}

export interface Issue {
  code: string
  field?: string
  message: string
}

export interface Point {
  x: number
  y: number
}

export interface BBox {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export interface Derived {
  lobes: number
  sampleCount: number
  tEnd: number
  bbox: BBox
}

export type Theme = 'dark' | 'light'

export interface ToastItem {
  id: number
  message: string
  tone: 'info' | 'success' | 'error'
}
