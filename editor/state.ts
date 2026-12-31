import { clamp, parseStack, serializeStack } from './model'
import type { LayerDef, Point, StackDoc, ToolMode } from './types'

export type LayerRuntimeStatus = 'loading' | 'loaded' | 'missing'

export type LayerViewState = {
  visible: boolean
  opacity: number
  tint: string
  blendMode: string
}

export type SessionLike = {
  value: string
  readOnly?: boolean
  change(text: string): void
  flush(): Promise<void>
}

export const RULER_SIZE = 24
export const SVG_NS = 'http://www.w3.org/2000/svg'

export function niceStep(targetUnits: number): number {
  if (!Number.isFinite(targetUnits) || targetUnits <= 0) return 1
  const pow = Math.pow(10, Math.floor(Math.log10(targetUnits)))
  const norm = targetUnits / pow
  if (norm <= 1.2) return 1 * pow
  if (norm <= 2.5) return 2 * pow
  if (norm <= 5.5) return 5 * pow
  return 10 * pow
}

export function formatUmTick(val: number): string {
  if (Math.abs(val) < 1e-9) return '0'
  if (Math.abs(val) >= 100) return String(Math.round(val))
  if (Math.abs(val) >= 10) return Number(val.toFixed(1)).toString()
  if (Math.abs(val) >= 1) return Number(val.toFixed(2)).toString()
  return Number(val.toFixed(3)).toString()
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {}
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v))
  }
  return node
}

export function basenameNoExt(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? filename
  return base.replace(/\.[^.]+$/, '')
}

export function normalizeName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function viewStateFromLayer(layer: LayerDef): LayerViewState {
  return {
    visible: layer.visible !== false,
    opacity: clamp(typeof layer.opacity === 'number' && Number.isFinite(layer.opacity) ? layer.opacity : 1, 0, 1),
    tint: layer.tint || '',
    blendMode: layer.blendMode || 'normal'
  }
}

/**
 * Decoupled editor state.
 *
 * View state (layer visibility, opacity, tint, blendMode, soloLayerId) lives purely
 * in memory and NEVER calls `session.change` during UI interaction. It is persisted
 * into the serialized StackDoc only on explicit Save (`save`/`flush`) or structural
 * document mutations (`mutateDoc`).
 */
export class EditorState {
  doc: StackDoc
  readonly viewState = new Map<string, LayerViewState>()
  readonly layerStatus = new Map<string, LayerRuntimeStatus>()

  // Transient UI state (never persisted)
  tool: ToolMode = 'pan'
  crosshairEnabled = true
  soloLayerId: string | null = null
  selectedAnnotationId: string | null = null
  selectedNetId: string | null = null
  rightTab: 'annotations' | 'nets' = 'annotations'
  filterText = ''
  lastMouseImg: Point | null = null
  rulerStart: Point | null = null
  rulerEnd: Point | null = null
  dragBoxStart: Point | null = null
  dragBoxCurr: Point | null = null
  wireDraft: Point[] = []
  viewDirty = false
  lastSentText: string

  private readonly session: SessionLike
  private readonly onStatus?: (msg: string) => void

  constructor(session: SessionLike, onStatus?: (msg: string) => void) {
    this.session = session
    this.onStatus = onStatus
    this.doc = parseStack(session.value)
    this.lastSentText = session.value
    this.syncViewStateFromDoc(this.doc)
  }

  get readOnly(): boolean {
    return Boolean(this.session.readOnly)
  }

  /** Populate viewState entries from a loaded/replaced StackDoc. */
  syncViewStateFromDoc(doc: StackDoc, preserveDirty = false): void {
    const liveIds = new Set(doc.layers.map((l) => l.id))
    for (const id of Array.from(this.viewState.keys())) {
      if (!liveIds.has(id)) {
        this.viewState.delete(id)
      }
    }
    for (const layer of doc.layers) {
      if (!preserveDirty || !this.viewState.has(layer.id)) {
        this.viewState.set(layer.id, viewStateFromLayer(layer))
      }
    }
    if (this.soloLayerId && !liveIds.has(this.soloLayerId)) {
      this.soloLayerId = null
    }
    if (!preserveDirty) {
      this.viewDirty = false
    }
  }

  /** Read resolved in-memory view properties for a layer without mutating `doc`. */
  getLayerView(layer: LayerDef): LayerViewState {
    const existing = this.viewState.get(layer.id)
    if (existing) return existing
    const created = viewStateFromLayer(layer)
    this.viewState.set(layer.id, created)
    return created
  }

  // ---- Pure in-memory view state mutators (NEVER call session.change) ----

  setLayerVisible(layerId: string, visible: boolean): LayerViewState | null {
    const layer = this.doc.layers.find((l) => l.id === layerId)
    if (!layer) return null
    if (this.soloLayerId && visible) {
      this.soloLayerId = null
    }
    const vs = this.getLayerView(layer)
    vs.visible = visible
    this.viewDirty = true
    return vs
  }

  setLayerOpacity(layerId: string, opacity: number): LayerViewState | null {
    const layer = this.doc.layers.find((l) => l.id === layerId)
    if (!layer) return null
    const vs = this.getLayerView(layer)
    vs.opacity = clamp(opacity, 0, 1)
    this.viewDirty = true
    return vs
  }

  setLayerTint(layerId: string, tint: string): LayerViewState | null {
    const layer = this.doc.layers.find((l) => l.id === layerId)
    if (!layer) return null
    const vs = this.getLayerView(layer)
    vs.tint = tint
    this.viewDirty = true
    return vs
  }

  toggleSoloLayer(layerId: string): string | null {
    this.soloLayerId = this.soloLayerId === layerId ? null : layerId
    return this.soloLayerId
  }

  clearSoloLayer(): void {
    this.soloLayerId = null
  }

  // ---- Document persistence (explicit Save & structural mutations only) ----

  private snapshotWithViewState(): StackDoc {
    const next: StackDoc = JSON.parse(serializeStack(this.doc))
    for (const layer of next.layers) {
      const vs = this.viewState.get(layer.id)
      if (!vs) continue
      layer.visible = vs.visible
      layer.opacity = vs.opacity
      if (vs.tint) {
        layer.tint = vs.tint
      } else {
        delete layer.tint
      }
      if (vs.blendMode && vs.blendMode !== 'normal') {
        layer.blendMode = vs.blendMode
      }
    }
    return next
  }

  /**
   * Apply a structural document edit (add/remove/reorder layer, edit annotation/net/calibration).
   * Persists current in-memory viewState together with the edit and calls `session.change`.
   */
  mutateDoc(fn: (doc: StackDoc) => void): boolean {
    if (this.readOnly) {
      this.onStatus?.('Read-only document')
      return false
    }
    const next = this.snapshotWithViewState()
    fn(next)
    this.doc = next
    this.syncViewStateFromDoc(this.doc, true)
    const text = serializeStack(this.doc)
    this.lastSentText = text
    this.viewDirty = false
    this.session.change(text)
    return true
  }

  /**
   * Persist any pending in-memory viewState into `doc` and flush to Orca.
   * Called on explicit Save button / Cmd+S / `flushSave`.
   */
  async flushSave(): Promise<void> {
    if (!this.readOnly && this.viewDirty) {
      const next = this.snapshotWithViewState()
      this.doc = next
      const text = serializeStack(this.doc)
      this.lastSentText = text
      this.viewDirty = false
      this.session.change(text)
    }
    await this.session.flush()
  }

  /** Apply an external `session.onReplace` document snapshot. */
  applyExternalReplace(nextText: string): {
    applied: boolean
    sizeChanged: boolean
    nameChanged: boolean
    layersChanged: boolean
    annotationsChanged: boolean
    netsChanged: boolean
  } {
    const empty = {
      applied: false,
      sizeChanged: false,
      nameChanged: false,
      layersChanged: false,
      annotationsChanged: false,
      netsChanged: false
    }
    if (nextText === this.lastSentText) return empty
    const nextDoc = parseStack(nextText)
    const prev = this.doc
    const sizeChanged =
      prev.width !== nextDoc.width ||
      prev.height !== nextDoc.height ||
      prev.pixelSizeUm !== nextDoc.pixelSizeUm
    const nameChanged = prev.name !== nextDoc.name
    const layersChanged = JSON.stringify(prev.layers) !== JSON.stringify(nextDoc.layers)
    const annotationsChanged = JSON.stringify(prev.annotations) !== JSON.stringify(nextDoc.annotations)
    const netsChanged = JSON.stringify(prev.nets) !== JSON.stringify(nextDoc.nets)

    this.doc = nextDoc
    this.lastSentText = nextText
    this.syncViewStateFromDoc(nextDoc, false)

    return {
      applied: true,
      sizeChanged,
      nameChanged,
      layersChanged,
      annotationsChanged,
      netsChanged
    }
  }
}

export type FrameScheduler = {
  schedule(renderOnly?: boolean): void
  runNow(needsOverlay?: boolean): void
  cancel(): void
}

/** Coalesce multiple render requests within the same animation frame. */
export function createFrameScheduler(onFrame: (needsOverlay: boolean) => void): FrameScheduler {
  let rafId: number | null = null
  let rafNeedsOverlay = false

  return {
    schedule(renderOnly = false) {
      if (!renderOnly) rafNeedsOverlay = true
      if (rafId !== null) return
      rafId = window.requestAnimationFrame(() => {
        const doOverlay = rafNeedsOverlay
        rafId = null
        rafNeedsOverlay = false
        onFrame(doOverlay)
      })
    },
    runNow(needsOverlay = true) {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
      const doOverlay = needsOverlay || rafNeedsOverlay
      rafNeedsOverlay = false
      onFrame(doOverlay)
    },
    cancel() {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
      rafNeedsOverlay = false
    }
  }
}
