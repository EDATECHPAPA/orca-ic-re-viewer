import initWgpu, { WgpuStackViewer } from './pkg/ic_re_wgpu.js'
import { Canvas2dStackViewer, type StackViewer } from './fallback2d'
import { decodeImageToRgba, extractInlineDziMeta, toWgpuLayerMeta, type DziTileRequest } from './gpu'
import { DEFAULT_ANNOTATION_COLORS, buildId, clamp } from './model'
import type { ViewportOverlay } from './overlay'
import { basenameNoExt, el, normalizeName, type EditorState, type FrameScheduler } from './state'
import type { Annotation, NetDef, Point, ToolMode } from './types'

const MAX_CONCURRENT_TILE_FETCHES = 6

export type CanvasViewCallbacks = {
  onStatus: (msg: string) => void
  onBackendChange: (label: string) => void
  onLayersPanelChange: () => void
  onRightSidebarChange: () => void
  onDocMutated: () => void
  onCoordChange: (pt: Point) => void
}

/**
 * Manages the center viewport: `wgpu` renderer with `Canvas2dStackViewer` fallback,
 * texture/DZI tile loading, pan/zoom gestures, and drawing/ruler hit-testing.
 */
export class CanvasView {
  readonly element: HTMLElement
  readonly overlay: ViewportOverlay
  gpu: StackViewer | null = null

  private gpuCanvas: HTMLCanvasElement
  private readonly interactionLayer: HTMLDivElement
  private readonly canvasHint: HTMLDivElement
  private readonly dropBanner: HTMLDivElement
  private readonly state: EditorState
  private readonly scheduler: FrameScheduler
  private readonly callbacks: CanvasViewCallbacks

  private readonly activeLayerUrls = new Map<string, string>()
  private readonly loadedLayerSrc = new Map<string, string>()
  private readonly inFlightTiles = new Set<string>()
  private readonly failedTiles = new Set<string>()
  private activeTileFetches = 0
  private syncToken = 0
  private isPanning = false
  private panLastX = 0
  private panLastY = 0
  private readonly resizeObserver: ResizeObserver

  constructor(
    state: EditorState,
    overlay: ViewportOverlay,
    scheduler: FrameScheduler,
    callbacks: CanvasViewCallbacks
  ) {
    this.state = state
    this.overlay = overlay
    this.scheduler = scheduler
    this.callbacks = callbacks

    this.element = el('main', 'icre-viewport-wrap')
    this.gpuCanvas = document.createElement('canvas')
    this.gpuCanvas.className = 'icre-gpu-canvas'
    this.interactionLayer = el('div', 'icre-interaction-layer')
    this.canvasHint = el('div', 'icre-canvas-hint')
    this.dropBanner = el('div', 'icre-drop-banner', 'Drop PNG / JPG / WebP / DZI files to load layers')

    this.element.append(
      this.gpuCanvas,
      ...overlay.domNodes,
      this.interactionLayer,
      this.canvasHint,
      this.dropBanner
    )
    // Keep interactionLayer below rulers/crosshair by ordering overlay nodes properly
    this.element.insertBefore(this.interactionLayer, overlay.crosshairH)

    this.bindCanvasPanEvents(this.gpuCanvas)
    this.bindViewportEvents()

    this.resizeObserver = new ResizeObserver(() => this.syncCanvasSize())
    this.resizeObserver.observe(this.element)
  }

  get width(): number {
    return Math.max(1, this.element.clientWidth)
  }

  get height(): number {
    return Math.max(1, this.element.clientHeight)
  }

  private get dpr(): number {
    return Math.min(3, Math.max(1, window.devicePixelRatio || 1))
  }

  syncCanvasSize(): void {
    const w = this.width
    const h = this.height
    const dpr = this.dpr
    const pxW = Math.round(w * dpr)
    const pxH = Math.round(h * dpr)
    let resized = false
    if (this.gpuCanvas.width !== pxW || this.gpuCanvas.height !== pxH) {
      this.gpuCanvas.width = pxW
      this.gpuCanvas.height = pxH
      resized = true
    }
    this.overlay.resize(w, h, dpr)
    if (this.gpu) {
      this.gpu.resize(w, h, dpr)
      if (resized) {
        this.gpu.render()
      }
    }
    this.scheduler.schedule()
  }

  setTool(tool: ToolMode): void {
    this.interactionLayer.classList.toggle('capturing', tool !== 'pan')
    this.gpuCanvas.style.cursor = tool === 'pan' ? (this.isPanning ? 'grabbing' : 'grab') : 'crosshair'
    this.updateHint()
  }

  updateHint(): void {
    const tool = this.state.tool
    if (tool === 'pan') {
      const missingCount = Array.from(this.state.layerStatus.values()).filter((s) => s === 'missing').length
      if (missingCount > 0) {
        this.canvasHint.innerHTML =
          `<strong>${missingCount} layer(s) offline</strong> — click <strong>Attach Layers</strong> or drag PNG/JPG/WebP/DZI files here. Annotations still work on the calibrated grid.`
        this.canvasHint.style.display = 'block'
      } else {
        this.canvasHint.style.display = 'none'
      }
    } else if (tool === 'ruler') {
      this.canvasHint.innerHTML = '<strong>Ruler (K):</strong> Click and drag (or click two points) to measure distance in px / µm.'
      this.canvasHint.style.display = 'block'
    } else if (tool === 'device') {
      this.canvasHint.innerHTML = '<strong>Device Box (B):</strong> Click and drag a rectangle to add a device annotation.'
      this.canvasHint.style.display = 'block'
    } else if (tool === 'via') {
      this.canvasHint.innerHTML = '<strong>Via Tool (P):</strong> Click anywhere to place a via point annotation.'
      this.canvasHint.style.display = 'block'
    } else if (tool === 'wire') {
      this.canvasHint.innerHTML = '<strong>Wire Tool (W):</strong> Click vertices to trace a polyline. Double-click or press Enter to finish.'
      this.canvasHint.style.display = 'block'
    }
  }

  fitView(): void {
    if (!this.gpu) return
    this.gpu.fit_view()
    this.scheduler.schedule()
  }

  zoomToBox(x: number, y: number, width: number, height: number): void {
    if (!this.gpu) return
    this.gpu.fit_bounds(x, y, width, height, 0.45)
    this.scheduler.schedule()
  }

  zoomToPoint(x: number, y: number): void {
    if (!this.gpu) return
    this.gpu.pan_to(x, y)
    const cam = this.gpu.get_camera_state()
    if ((cam[2] ?? 1) < 1.5) {
      this.gpu.zoom_to(1.5, x, y)
    }
    this.scheduler.schedule()
  }

  imgPointFromEvent(ev: MouseEvent): Point {
    const rect = this.element.getBoundingClientRect()
    const sx = ev.clientX - rect.left
    const sy = ev.clientY - rect.top
    if (!this.gpu) return { x: sx, y: sy }
    const out = this.gpu.screen_to_stack(sx, sy)
    return { x: out[0] ?? 0, y: out[1] ?? 0 }
  }

  /** Fast GPU uniform-only update driven purely by in-memory `state.viewState`. */
  applyLayerVisuals(): void {
    if (!this.gpu) return
    this.gpu.set_solo_layer(this.state.soloLayerId ?? undefined)
    for (let i = 0; i < this.state.doc.layers.length; i++) {
      const layer = this.state.doc.layers[i]
      const vs = this.state.getLayerView(layer)
      const z = typeof layer.zIndex === 'number' ? layer.zIndex : i
      this.gpu.update_layer_visual(layer.id, vs.visible, vs.opacity, vs.tint, vs.blendMode, z)
    }
    this.scheduler.schedule(true)
  }

  async syncLayersToGpu(): Promise<void> {
    if (!this.gpu) return
    const token = ++this.syncToken

    const metaLayers = this.state.doc.layers.map((layer) => {
      const vs = this.state.getLayerView(layer)
      return { ...layer, visible: vs.visible, opacity: vs.opacity, tint: vs.tint || undefined, blendMode: vs.blendMode }
    })
    this.gpu.set_layers_meta(JSON.stringify(toWgpuLayerMeta(metaLayers)))
    this.gpu.set_solo_layer(this.state.soloLayerId ?? undefined)

    const liveIds = new Set(this.state.doc.layers.map((l) => l.id))
    for (const id of Array.from(this.loadedLayerSrc.keys())) {
      if (!liveIds.has(id)) {
        this.gpu.remove_layer_texture(id)
        this.loadedLayerSrc.delete(id)
        this.state.layerStatus.delete(id)
      }
    }

    for (const layer of this.state.doc.layers) {
      const resolvedSrc = this.activeLayerUrls.get(layer.id) || layer.dataUrl || layer.src || ''

      if (layer.type === 'dzi') {
        const inlineMeta = extractInlineDziMeta(layer.tileSource)
        if (inlineMeta) {
          this.gpu.configure_dzi_layer(
            layer.id,
            inlineMeta.width,
            inlineMeta.height,
            inlineMeta.tileSize,
            inlineMeta.overlap,
            inlineMeta.format,
            inlineMeta.tilesUrl
          )
          this.state.layerStatus.set(layer.id, 'loaded')
          continue
        }
        if (resolvedSrc) {
          if (this.loadedLayerSrc.get(layer.id) === `dzi:${resolvedSrc}`) {
            this.state.layerStatus.set(layer.id, 'loaded')
            continue
          }
          this.state.layerStatus.set(layer.id, 'loading')
          this.callbacks.onLayersPanelChange()
          try {
            const resp = await fetch(resolvedSrc)
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
            const xml = await resp.text()
            if (token !== this.syncToken || !this.gpu) return
            const meta = JSON.parse(this.gpu.parse_dzi_xml_json(xml, resolvedSrc)) as {
              width: number
              height: number
              tile_size: number
              overlap: number
              format: string
              tiles_url: string
            }
            this.gpu.configure_dzi_layer(
              layer.id,
              meta.width,
              meta.height,
              meta.tile_size,
              meta.overlap,
              meta.format,
              meta.tiles_url
            )
            this.loadedLayerSrc.set(layer.id, `dzi:${resolvedSrc}`)
            this.state.layerStatus.set(layer.id, 'loaded')
          } catch {
            if (token !== this.syncToken) return
            this.state.layerStatus.set(layer.id, 'missing')
          }
        } else {
          this.state.layerStatus.set(layer.id, 'missing')
        }
        continue
      }

      if (!resolvedSrc) {
        this.state.layerStatus.set(layer.id, 'missing')
        continue
      }
      if (this.loadedLayerSrc.get(layer.id) === resolvedSrc && this.gpu.has_layer_texture(layer.id)) {
        this.state.layerStatus.set(layer.id, 'loaded')
        continue
      }

      this.state.layerStatus.set(layer.id, 'loading')
      this.callbacks.onLayersPanelChange()
      try {
        const decoded = await decodeImageToRgba(resolvedSrc)
        if (token !== this.syncToken || !this.gpu) return
        this.gpu.upload_layer_rgba(layer.id, decoded.width, decoded.height, decoded.rgba)
        this.loadedLayerSrc.set(layer.id, resolvedSrc)
        this.state.layerStatus.set(layer.id, 'loaded')
      } catch {
        if (token !== this.syncToken) return
        this.state.layerStatus.set(layer.id, 'missing')
      }
    }

    this.applyLayerVisuals()
    this.callbacks.onLayersPanelChange()
    this.updateHint()
    this.scheduler.schedule()
  }

  scheduleVisibleTileFetches(): void {
    if (!this.gpu || this.activeTileFetches >= MAX_CONCURRENT_TILE_FETCHES) return
    let requests: DziTileRequest[] = []
    try {
      requests = JSON.parse(this.gpu.get_missing_visible_tiles()) as DziTileRequest[]
    } catch {
      return
    }
    for (const req of requests) {
      if (this.activeTileFetches >= MAX_CONCURRENT_TILE_FETCHES) break
      if (this.inFlightTiles.has(req.key) || this.failedTiles.has(req.key)) continue
      if (this.gpu.has_tile_texture(req.key)) continue
      this.inFlightTiles.add(req.key)
      this.activeTileFetches++
      void (async () => {
        try {
          const decoded = await decodeImageToRgba(req.url)
          if (this.gpu) {
            this.gpu.upload_tile_rgba(req.key, decoded.width, decoded.height, decoded.rgba)
            this.scheduler.schedule()
          }
        } catch {
          this.failedTiles.add(req.key)
        } finally {
          this.inFlightTiles.delete(req.key)
          this.activeTileFetches--
          if (this.gpu) this.scheduleVisibleTileFetches()
        }
      })()
    }
  }

  async handleAttachedFiles(files: File[]): Promise<void> {
    let matched = 0
    for (const file of files) {
      if (file.name.toLowerCase().endsWith('.json')) {
        try {
          const text = await file.text()
          const parsed = JSON.parse(text) as { annotations?: Annotation[]; nets?: NetDef[] }
          if (Array.isArray(parsed.annotations)) {
            this.state.mutateDoc((doc) => {
              const existing = new Map(doc.annotations.map((a) => [a.id, a]))
              for (const ann of parsed.annotations!) {
                existing.set(ann.id, ann)
              }
              doc.annotations = Array.from(existing.values())
              if (Array.isArray(parsed.nets)) {
                const netMap = new Map(doc.nets.map((n) => [n.id, n]))
                for (const net of parsed.nets) {
                  netMap.set(net.id, net)
                }
                doc.nets = Array.from(netMap.values())
              }
            })
            this.callbacks.onDocMutated()
            matched++
          }
        } catch {
          this.callbacks.onStatus(`Failed to parse ${file.name}`)
        }
        continue
      }

      const stem = normalizeName(basenameNoExt(file.name))
      const url = URL.createObjectURL(file)
      const target = this.state.doc.layers.find((layer) => {
        const lid = normalizeName(layer.id)
        const lname = normalizeName(layer.name)
        const lsrc = layer.src ? normalizeName(basenameNoExt(layer.src)) : ''
        return stem === lid || stem === lname || (lsrc && stem === lsrc)
      })
      if (target) {
        this.activeLayerUrls.set(target.id, url)
        matched++
      } else {
        const newId = basenameNoExt(file.name).replace(/\s+/g, '_')
        this.state.doc.layers.push({
          id: newId,
          name: basenameNoExt(file.name),
          type: file.name.toLowerCase().endsWith('.dzi') ? 'dzi' : 'image',
          src: file.name,
          visible: true,
          opacity: 0.85,
          zIndex: this.state.doc.layers.length
        })
        this.activeLayerUrls.set(newId, url)
        matched++
      }
    }
    this.callbacks.onStatus(`Attached ${matched} file(s)`)
    await this.syncLayersToGpu()
  }

  finishWireDraft(): void {
    if (this.state.wireDraft.length < 2) {
      this.state.wireDraft = []
      this.scheduler.schedule()
      return
    }
    const id = buildId('wire')
    const ann: Annotation = {
      id,
      kind: 'wire',
      label: `W_${this.state.doc.annotations.length + 1}`,
      layerId: this.state.soloLayerId || this.state.doc.layers[this.state.doc.layers.length - 1]?.id,
      color: DEFAULT_ANNOTATION_COLORS.wire,
      source: 'manual',
      points: this.state.wireDraft.map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })),
      updatedAt: new Date().toISOString()
    }
    this.state.wireDraft = []
    this.state.mutateDoc((doc) => {
      doc.annotations.push(ann)
    })
    this.state.selectedAnnotationId = ann.id
    this.state.selectedNetId = null
    this.callbacks.onDocMutated()
    this.callbacks.onStatus(`Added wire ${ann.label}`)
  }

  async init(): Promise<void> {
    const initW = this.width
    const initH = this.height
    const initDpr = this.dpr
    this.gpuCanvas.width = Math.round(initW * initDpr)
    this.gpuCanvas.height = Math.round(initH * initDpr)
    this.overlay.resize(initW, initH, initDpr)

    try {
      await initWgpu()
      this.gpuCanvas.getContext('webgl2', {
        preserveDrawingBuffer: true,
        antialias: false,
        alpha: false,
        desynchronized: false
      } as WebGLContextAttributes)
      const wgpuViewer = await WgpuStackViewer.create(this.gpuCanvas, this.state.doc.width, this.state.doc.height)
      this.gpu = wgpuViewer
      this.gpu.resize(initW, initH, initDpr)
      this.gpu.fit_view()
      this.scheduler.runNow(true)
      const backend = this.gpu.backend_name()
      this.callbacks.onBackendChange(backend)
      this.callbacks.onStatus(`Ready (${backend})`)
      await this.syncLayersToGpu()
      this.scheduler.runNow(true)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.warn(`[icre] wgpu unavailable (${msg}); falling back to Canvas 2D`)
      try {
        const fallbackCanvas = this.replaceGpuCanvas()
        this.gpu = new Canvas2dStackViewer(fallbackCanvas, this.state.doc.width, this.state.doc.height)
        this.gpu.resize(initW, initH, initDpr)
        this.gpu.fit_view()
        this.scheduler.runNow(true)
        this.callbacks.onBackendChange('Canvas2D')
        this.callbacks.onStatus('Ready (Canvas2D fallback)')
        await this.syncLayersToGpu()
        this.scheduler.runNow(true)
      } catch (fallbackErr) {
        const fmsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)
        this.callbacks.onBackendChange('Unavailable')
        this.callbacks.onStatus(`GPU init failed: ${msg} (Canvas2D failed: ${fmsg})`)
      }
    }
  }

  private replaceGpuCanvas(): HTMLCanvasElement {
    const fresh = document.createElement('canvas')
    fresh.className = 'icre-gpu-canvas'
    fresh.width = this.gpuCanvas.width
    fresh.height = this.gpuCanvas.height
    fresh.style.cursor = this.gpuCanvas.style.cursor
    this.gpuCanvas.replaceWith(fresh)
    this.gpuCanvas = fresh
    this.bindCanvasPanEvents(fresh)
    return fresh
  }

  private bindCanvasPanEvents(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', (ev) => {
      if (this.state.tool !== 'pan' || ev.button !== 0 || !this.gpu) return
      this.isPanning = true
      this.panLastX = ev.clientX
      this.panLastY = ev.clientY
      canvas.style.cursor = 'grabbing'
      canvas.setPointerCapture(ev.pointerId)
    })

    canvas.addEventListener('pointermove', (ev) => {
      if (!this.isPanning || !this.gpu) return
      const dx = ev.clientX - this.panLastX
      const dy = ev.clientY - this.panLastY
      this.panLastX = ev.clientX
      this.panLastY = ev.clientY
      this.gpu.pan_by(dx, dy)
      this.scheduler.schedule()
    })

    const endPan = (ev?: PointerEvent) => {
      if (!this.isPanning) return
      this.isPanning = false
      canvas.style.cursor = this.state.tool === 'pan' ? 'grab' : 'crosshair'
      if (ev && canvas.hasPointerCapture(ev.pointerId)) {
        canvas.releasePointerCapture(ev.pointerId)
      }
    }
    canvas.addEventListener('pointerup', endPan)
    canvas.addEventListener('pointercancel', endPan)
  }

  private bindViewportEvents(): void {
    this.element.addEventListener(
      'wheel',
      (ev) => {
        if (!this.gpu) return
        ev.preventDefault()
        const rect = this.element.getBoundingClientRect()
        const delta = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaMode === 2 ? ev.deltaY * 400 : ev.deltaY
        const factor = clamp(Math.exp(-delta * 0.0018), 0.5, 2.0)
        this.gpu.zoom_at(ev.clientX - rect.left, ev.clientY - rect.top, factor)
        this.scheduler.schedule()
      },
      { passive: false }
    )

    this.element.addEventListener('mousemove', (ev) => {
      const pt = this.imgPointFromEvent(ev)
      this.state.lastMouseImg = pt
      this.callbacks.onCoordChange(pt)
      if (this.state.dragBoxStart && this.state.tool === 'device') {
        this.state.dragBoxCurr = pt
        this.scheduler.schedule()
      } else if (this.state.rulerStart && ev.buttons === 1 && this.state.tool === 'ruler') {
        this.state.rulerEnd = pt
        this.scheduler.schedule()
      } else if (this.state.tool === 'wire' && this.state.wireDraft.length > 0) {
        this.scheduler.schedule()
      } else {
        this.overlay.updateCrosshair(this.gpu, this.state)
        this.overlay.renderRulers(this.gpu, this.state, this.width, this.height)
      }
    })

    this.element.addEventListener('mouseleave', () => this.overlay.hideCrosshair())

    this.interactionLayer.addEventListener('mousedown', (ev) => {
      if (ev.button !== 0) return
      const pt = this.imgPointFromEvent(ev)
      if (this.state.tool === 'ruler') {
        this.state.rulerStart = pt
        this.state.rulerEnd = pt
        this.scheduler.schedule()
      } else if (this.state.tool === 'device') {
        this.state.dragBoxStart = pt
        this.state.dragBoxCurr = pt
        this.scheduler.schedule()
      } else if (this.state.tool === 'via') {
        const id = buildId('via')
        const ann: Annotation = {
          id,
          kind: 'via',
          label: `V_${this.state.doc.annotations.length + 1}`,
          layerId: this.state.soloLayerId || this.state.doc.layers[this.state.doc.layers.length - 1]?.id,
          color: DEFAULT_ANNOTATION_COLORS.via,
          source: 'manual',
          x: Math.round(pt.x * 10) / 10,
          y: Math.round(pt.y * 10) / 10,
          updatedAt: new Date().toISOString()
        }
        this.state.mutateDoc((doc) => {
          doc.annotations.push(ann)
        })
        this.state.selectedAnnotationId = ann.id
        this.state.selectedNetId = null
        this.callbacks.onDocMutated()
        this.callbacks.onStatus(`Added via ${ann.label}`)
      } else if (this.state.tool === 'wire') {
        this.state.wireDraft.push(pt)
        this.scheduler.schedule()
      }
    })

    this.interactionLayer.addEventListener('mouseup', (ev) => {
      if (this.state.tool === 'ruler' && this.state.rulerStart) {
        this.state.rulerEnd = this.imgPointFromEvent(ev)
        this.scheduler.schedule()
      } else if (this.state.tool === 'device' && this.state.dragBoxStart && this.state.dragBoxCurr) {
        const end = this.imgPointFromEvent(ev)
        const x = Math.min(this.state.dragBoxStart.x, end.x)
        const y = Math.min(this.state.dragBoxStart.y, end.y)
        const width = Math.abs(end.x - this.state.dragBoxStart.x)
        const height = Math.abs(end.y - this.state.dragBoxStart.y)
        this.state.dragBoxStart = null
        this.state.dragBoxCurr = null
        if (width >= 4 && height >= 4) {
          const id = buildId('dev')
          const ann: Annotation = {
            id,
            kind: 'device',
            label: `DEV_${this.state.doc.annotations.length + 1}`,
            layerId: this.state.soloLayerId || this.state.doc.layers[this.state.doc.layers.length - 1]?.id,
            color: DEFAULT_ANNOTATION_COLORS.device,
            source: 'manual',
            x: Math.round(x * 10) / 10,
            y: Math.round(y * 10) / 10,
            width: Math.round(width * 10) / 10,
            height: Math.round(height * 10) / 10,
            updatedAt: new Date().toISOString()
          }
          this.state.mutateDoc((doc) => {
            doc.annotations.push(ann)
          })
          this.state.selectedAnnotationId = ann.id
          this.state.selectedNetId = null
          this.callbacks.onDocMutated()
          this.callbacks.onStatus(`Added device ${ann.label}`)
        } else {
          this.scheduler.schedule()
        }
      }
    })

    this.interactionLayer.addEventListener('dblclick', () => {
      if (this.state.tool === 'wire') {
        this.finishWireDraft()
      }
    })

    this.element.addEventListener('dragover', (ev) => {
      ev.preventDefault()
      this.dropBanner.classList.add('visible')
    })
    this.element.addEventListener('dragleave', () => {
      this.dropBanner.classList.remove('visible')
    })
    this.element.addEventListener('drop', (ev) => {
      ev.preventDefault()
      this.dropBanner.classList.remove('visible')
      if (ev.dataTransfer?.files && ev.dataTransfer.files.length > 0) {
        void this.handleAttachedFiles(Array.from(ev.dataTransfer.files))
      }
    })
  }
}
