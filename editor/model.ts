import type {
  Annotation,
  AnnotationsFile,
  BBox,
  LayerDef,
  NetDef,
  Point,
  StackDoc
} from './types'

export const DEFAULT_ANNOTATION_COLORS: Record<Annotation['kind'], string> = {
  device: '#38bdf8',
  via: '#facc15',
  wire: '#4ade80'
}

export const DEFAULT_NET_COLOR = '#a78bfa'

export function createEmptyStack(name = 'Untitled Stack'): StackDoc {
  return {
    schemaVersion: '1.0',
    name,
    width: 1024,
    height: 1024,
    pixelSizeUm: 0.1,
    annotationsFile: 'annotations.json',
    layers: [],
    annotations: [],
    nets: []
  }
}

export function normalizeLayer(raw: LayerDef, index: number): LayerDef {
  return {
    ...raw,
    id: String(raw.id || `layer_${index + 1}`),
    name: String(raw.name || raw.id || `Layer ${index + 1}`),
    type: raw.type === 'dzi' ? 'dzi' : 'image',
    visible: raw.visible !== false,
    opacity: clamp(typeof raw.opacity === 'number' && Number.isFinite(raw.opacity) ? raw.opacity : 1, 0, 1),
    zIndex: typeof raw.zIndex === 'number' && Number.isFinite(raw.zIndex) ? raw.zIndex : index,
    offsetX: typeof raw.offsetX === 'number' && Number.isFinite(raw.offsetX) ? raw.offsetX : 0,
    offsetY: typeof raw.offsetY === 'number' && Number.isFinite(raw.offsetY) ? raw.offsetY : 0,
    scale: typeof raw.scale === 'number' && Number.isFinite(raw.scale) && raw.scale > 0 ? raw.scale : 1
  }
}

export function parseStack(text: string): StackDoc {
  const trimmed = text.trim()
  if (!trimmed) {
    return createEmptyStack()
  }
  const parsed = JSON.parse(trimmed) as Partial<StackDoc>
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('stack.re.json must be a JSON object')
  }
  const layers = Array.isArray(parsed.layers)
    ? parsed.layers.map((layer, idx) => normalizeLayer(layer as LayerDef, idx))
    : []
  const annotations = Array.isArray(parsed.annotations) ? (parsed.annotations as Annotation[]) : []
  const nets = Array.isArray(parsed.nets) ? (parsed.nets as NetDef[]) : []
  return {
    ...parsed,
    schemaVersion: '1.0',
    name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name : 'IC Stack',
    width: typeof parsed.width === 'number' && parsed.width > 0 ? Math.round(parsed.width) : 1024,
    height: typeof parsed.height === 'number' && parsed.height > 0 ? Math.round(parsed.height) : 1024,
    pixelSizeUm:
      typeof parsed.pixelSizeUm === 'number' && Number.isFinite(parsed.pixelSizeUm) && parsed.pixelSizeUm > 0
        ? parsed.pixelSizeUm
        : 0.1,
    layers,
    annotations,
    nets
  }
}

export function serializeStack(doc: StackDoc): string {
  return `${JSON.stringify(doc, null, 2)}\n`
}

export function toAnnotationsFile(doc: StackDoc): AnnotationsFile {
  return {
    schemaVersion: '1.0',
    stackName: doc.name,
    pixelSizeUm: doc.pixelSizeUm,
    annotations: doc.annotations,
    nets: doc.nets,
    metadata: {
      exportedAt: new Date().toISOString()
    }
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function pxToUm(px: number, pixelSizeUm: number): number {
  return px * pixelSizeUm
}

export function measureDistance(a: Point, b: Point, pixelSizeUm: number): {
  px: number
  um: number
  dxPx: number
  dyPx: number
  dxUm: number
  dyUm: number
} {
  const dxPx = b.x - a.x
  const dyPx = b.y - a.y
  const px = Math.hypot(dxPx, dyPx)
  return {
    px,
    um: px * pixelSizeUm,
    dxPx,
    dyPx,
    dxUm: dxPx * pixelSizeUm,
    dyUm: dyPx * pixelSizeUm
  }
}

export function annotationBBox(ann: Annotation): BBox | null {
  if (ann.kind === 'device') {
    const x = typeof ann.x === 'number' ? ann.x : 0
    const y = typeof ann.y === 'number' ? ann.y : 0
    const width = typeof ann.width === 'number' ? Math.max(1, ann.width) : 32
    const height = typeof ann.height === 'number' ? Math.max(1, ann.height) : 32
    return { x, y, width, height }
  }
  if (ann.kind === 'via') {
    const x = typeof ann.x === 'number' ? ann.x : 0
    const y = typeof ann.y === 'number' ? ann.y : 0
    return { x: x - 16, y: y - 16, width: 32, height: 32 }
  }
  if (ann.kind === 'wire' && Array.isArray(ann.points) && ann.points.length > 0) {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const pt of ann.points) {
      if (pt.x < minX) minX = pt.x
      if (pt.y < minY) minY = pt.y
      if (pt.x > maxX) maxX = pt.x
      if (pt.y > maxY) maxY = pt.y
    }
    const pad = 16
    return {
      x: minX - pad,
      y: minY - pad,
      width: Math.max(24, maxX - minX + pad * 2),
      height: Math.max(24, maxY - minY + pad * 2)
    }
  }
  return null
}

export function netBBox(net: NetDef, annotations: readonly Annotation[]): BBox | null {
  const members = annotationsForNet(net, annotations)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const ann of members) {
    const box = annotationBBox(ann)
    if (!box) continue
    if (box.x < minX) minX = box.x
    if (box.y < minY) minY = box.y
    if (box.x + box.width > maxX) maxX = box.x + box.width
    if (box.y + box.height > maxY) maxY = box.y + box.height
  }
  if (!Number.isFinite(minX)) {
    return null
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY)
  }
}

export function annotationsForNet(net: NetDef, annotations: readonly Annotation[]): Annotation[] {
  const idSet = new Set(net.annotationIds ?? [])
  return annotations.filter(
    (ann) => idSet.has(ann.id) || ann.net === net.name || ann.net === net.id
  )
}

export function buildId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 7)
  return `${prefix}_${Date.now().toString(36)}_${rand}`
}

/** 3-way merge of an array of keyed objects by `id` (never by array position). */
export function mergeById<T extends { id: string }>(
  base: readonly T[],
  outside: readonly T[],
  mine: readonly T[]
): T[] {
  const baseMap = new Map(base.map((item) => [item.id, JSON.stringify(item)]))
  const outMap = new Map(outside.map((item) => [item.id, item]))
  const mineMap = new Map(mine.map((item) => [item.id, item]))

  const order: string[] = []
  const seen = new Set<string>()
  const push = (id: string) => {
    if (!seen.has(id)) {
      seen.add(id)
      order.push(id)
    }
  }
  for (const item of outside) push(item.id)
  for (const item of mine) push(item.id)

  const result: T[] = []
  for (const id of order) {
    const b = baseMap.get(id)
    const o = outMap.get(id)
    const m = mineMap.get(id)
    const oJson = o ? JSON.stringify(o) : undefined
    const mJson = m ? JSON.stringify(m) : undefined

    if (o && !m) {
      // Removed by mine? Keep deletion only if it existed in base and outside didn't modify it.
      if (b !== undefined && oJson === b) {
        continue
      }
      result.push(o)
    } else if (!o && m) {
      // Removed by outside? Keep deletion only if it existed in base and mine didn't modify it.
      if (b !== undefined && mJson === b) {
        continue
      }
      result.push(m)
    } else if (o && m) {
      if (mJson === b) {
        result.push(o)
      } else if (oJson === b) {
        result.push(m)
      } else {
        // Both modified: preserve mine's fields over outside's fields.
        result.push({ ...o, ...m })
      }
    }
  }
  return result
}

/** 3-way merge of two StackDoc revisions so agent/CLI edits and UI edits never clobber each other. */
export function mergeStackDocs(base: StackDoc, outside: StackDoc, mine: StackDoc): StackDoc {
  const sameMeta = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  return {
    ...outside,
    ...mine,
    schemaVersion: '1.0',
    name: sameMeta(mine.name, base.name) ? outside.name : mine.name,
    width: sameMeta(mine.width, base.width) ? outside.width : mine.width,
    height: sameMeta(mine.height, base.height) ? outside.height : mine.height,
    pixelSizeUm: sameMeta(mine.pixelSizeUm, base.pixelSizeUm) ? outside.pixelSizeUm : mine.pixelSizeUm,
    layers: mergeById(base.layers, outside.layers, mine.layers),
    annotations: mergeById(base.annotations, outside.annotations, mine.annotations),
    nets: mergeById(base.nets, outside.nets, mine.nets)
  }
}

export function mergeStackJson(baseText: string, outsideText: string, mineText: string): string {
  try {
    const base = parseStack(baseText)
    const outside = parseStack(outsideText)
    const mine = parseStack(mineText)
    return serializeStack(mergeStackDocs(base, outside, mine))
  } catch {
    if (mineText === baseText) return outsideText
    if (outsideText === baseText) return mineText
    return outsideText
  }
}

export function effectiveLayers(layers: readonly LayerDef[], soloLayerId: string | null): LayerDef[] {
  return [...layers]
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
    .map((layer) => ({
      ...layer,
      visible: soloLayerId ? layer.id === soloLayerId : layer.visible !== false
    }))
}

export function formatCoord(px: number, pixelSizeUm: number): string {
  return `${px.toFixed(1)} px (${(px * pixelSizeUm).toFixed(2)} µm)`
}

/** Recursively sort object keys so semantically identical JSON compares equal regardless of formatting or key order. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  }
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`
}

/** Signature of layer texture/DZI sources only (ignores opacity, visibility, tint, blendMode, zIndex). */
export function layerSourcesSignature(layers: readonly LayerDef[]): string {
  const entries = layers.map((l) => ({
    id: l.id,
    type: l.type === 'dzi' ? 'dzi' : 'image',
    src: l.src ?? '',
    dataUrl: l.dataUrl ?? '',
    tileSource: l.tileSource ? canonicalJson(l.tileSource) : ''
  }))
  return JSON.stringify(entries)
}
