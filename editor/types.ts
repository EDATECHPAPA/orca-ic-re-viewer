export type Point = {
  x: number
  y: number
}

export type LayerType = 'image' | 'dzi'

export type LayerDef = {
  id: string
  name: string
  type: LayerType
  src?: string
  dataUrl?: string
  tileSource?: Record<string, unknown>
  visible?: boolean
  opacity?: number
  tint?: string
  zIndex?: number
  blendMode?: string
  offsetX?: number
  offsetY?: number
  scale?: number
  notes?: string
}

export type AnnotationKind = 'device' | 'via' | 'wire'

export type Annotation = {
  id: string
  kind: AnnotationKind
  label: string
  layerId?: string
  net?: string
  color?: string
  confidence?: number
  source?: string
  x?: number
  y?: number
  width?: number
  height?: number
  points?: Point[]
  notes?: string
  tags?: string[]
  props?: Record<string, unknown>
  updatedAt?: string
}

export type NetKind = 'signal' | 'power' | 'ground' | 'clock' | 'bus' | 'unknown'

export type NetDef = {
  id: string
  name: string
  color?: string
  kind?: NetKind
  annotationIds?: string[]
  notes?: string
}

export type StackDoc = {
  schemaVersion: '1.0'
  name: string
  description?: string
  width: number
  height: number
  pixelSizeUm: number
  annotationsFile?: string
  layers: LayerDef[]
  annotations: Annotation[]
  nets: NetDef[]
  metadata?: Record<string, unknown>
}

export type AnnotationsFile = {
  schemaVersion: '1.0'
  stackName?: string
  pixelSizeUm?: number
  annotations: Annotation[]
  nets: NetDef[]
  metadata?: Record<string, unknown>
}

export type ToolMode = 'pan' | 'ruler' | 'device' | 'via' | 'wire'

export type BBox = {
  x: number
  y: number
  width: number
  height: number
}
