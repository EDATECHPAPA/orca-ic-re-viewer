import type { StackViewer } from './fallback2d'
import {
  DEFAULT_ANNOTATION_COLORS,
  DEFAULT_NET_COLOR,
  annotationsForNet,
  clamp,
  measureDistance
} from './model'
import { RULER_SIZE, el, formatUmTick, niceStep, svgEl, type EditorState } from './state'

type AnnMarkerRef =
  | { kind: 'device'; imgX: number; imgY: number; label: SVGTextElement }
  | {
      kind: 'via'
      imgX: number
      imgY: number
      r: number
      circle: SVGCircleElement
      hline: SVGLineElement
      vline: SVGLineElement
      label: SVGTextElement
    }
  | { kind: 'wire'; imgX: number; imgY: number; label: SVGTextElement }

/**
 * Persistent SVG annotation/ruler overlay, top/left µm coordinate rulers,
 * bottom-right scale bar, and crosshair lines.
 */
export class ViewportOverlay {
  readonly svgOverlay: SVGSVGElement
  readonly crosshairH: HTMLDivElement
  readonly crosshairV: HTMLDivElement
  readonly rulerCorner: HTMLDivElement
  readonly topRulerCanvas: HTMLCanvasElement
  readonly leftRulerCanvas: HTMLCanvasElement
  readonly scaleBar: HTMLDivElement

  private readonly originLineX: SVGLineElement
  private readonly originLineY: SVGLineElement
  private readonly originLabel: SVGTextElement
  private readonly maxCornerLabel: SVGTextElement
  private readonly annGeomGroup: SVGGElement
  private readonly annLabelGroup: SVGGElement
  private readonly dragBoxRect: SVGRectElement
  private readonly wireDraftLine: SVGPolylineElement
  private readonly rulerLine: SVGLineElement
  private readonly rulerP1: SVGCircleElement
  private readonly rulerP2: SVGCircleElement
  private readonly rulerText: SVGTextElement
  private readonly topRulerCtx: CanvasRenderingContext2D | null
  private readonly leftRulerCtx: CanvasRenderingContext2D | null
  private readonly scaleBarUm: HTMLSpanElement
  private readonly scaleBarPx: HTMLSpanElement
  private readonly scaleBarTrack: HTMLDivElement

  private annMarkerRefs: AnnMarkerRef[] = []
  private overlayDirty = true
  private lastOverlayW = 0
  private lastOverlayH = 0
  private lastRulerKey = ''
  private lastScaleBarKey = ''
  private lastZoomText = ''

  constructor() {
    this.svgOverlay = svgEl('svg', { class: 'icre-svg-overlay' })
    const originGroup = svgEl('g', { class: 'icre-svg-origin' })
    this.originLineX = svgEl('line', {
      stroke: 'rgba(56, 189, 248, 0.30)',
      'stroke-width': 1,
      'stroke-dasharray': '4 4'
    })
    this.originLineY = svgEl('line', {
      stroke: 'rgba(56, 189, 248, 0.30)',
      'stroke-width': 1,
      'stroke-dasharray': '4 4'
    })
    this.originLabel = svgEl('text', {
      fill: 'rgba(56, 189, 248, 0.78)',
      'font-size': 10,
      'font-family': 'ui-monospace, monospace',
      'font-weight': 600
    })
    this.maxCornerLabel = svgEl('text', {
      fill: 'rgba(148, 163, 184, 0.72)',
      'font-size': 10,
      'font-family': 'ui-monospace, monospace',
      'text-anchor': 'end'
    })
    originGroup.append(this.originLineX, this.originLineY, this.originLabel, this.maxCornerLabel)

    this.annGeomGroup = svgEl('g', { class: 'icre-svg-ann-geom' })
    this.annLabelGroup = svgEl('g', { class: 'icre-svg-ann-labels' })

    const previewGroup = svgEl('g', { class: 'icre-svg-preview' })
    this.dragBoxRect = svgEl('rect', {
      fill: 'rgba(56, 189, 248, 0.16)',
      stroke: '#38bdf8',
      'stroke-width': 1.5,
      'stroke-dasharray': '4 3'
    })
    this.dragBoxRect.style.display = 'none'
    this.wireDraftLine = svgEl('polyline', {
      fill: 'none',
      stroke: '#4ade80',
      'stroke-width': 2,
      'stroke-dasharray': '4 3'
    })
    this.wireDraftLine.style.display = 'none'
    this.rulerLine = svgEl('line', {
      stroke: '#facc15',
      'stroke-width': 2,
      'stroke-dasharray': '6 3'
    })
    this.rulerLine.style.display = 'none'
    this.rulerP1 = svgEl('circle', { r: 4, fill: '#facc15' })
    this.rulerP1.style.display = 'none'
    this.rulerP2 = svgEl('circle', { r: 4, fill: '#facc15' })
    this.rulerP2.style.display = 'none'
    this.rulerText = svgEl('text', {
      fill: '#facc15',
      'font-size': 12,
      'font-family': 'ui-monospace, monospace',
      'font-weight': 700,
      'text-anchor': 'middle'
    })
    this.rulerText.style.display = 'none'
    previewGroup.append(this.dragBoxRect, this.wireDraftLine, this.rulerLine, this.rulerP1, this.rulerP2, this.rulerText)
    this.svgOverlay.append(originGroup, this.annGeomGroup, this.annLabelGroup, previewGroup)

    this.crosshairH = el('div', 'icre-crosshair-h')
    this.crosshairV = el('div', 'icre-crosshair-v')
    this.rulerCorner = el('div', 'icre-ruler-corner', 'µm')

    this.topRulerCanvas = document.createElement('canvas')
    this.topRulerCanvas.className = 'icre-ruler-top'
    this.leftRulerCanvas = document.createElement('canvas')
    this.leftRulerCanvas.className = 'icre-ruler-left'
    this.topRulerCtx = this.topRulerCanvas.getContext('2d')
    this.leftRulerCtx = this.leftRulerCanvas.getContext('2d')

    this.scaleBar = el('div', 'icre-scale-bar')
    const scaleBarLabel = el('div', 'icre-scale-bar-label')
    this.scaleBarUm = el('span')
    this.scaleBarPx = el('span', 'px-hint')
    scaleBarLabel.append(this.scaleBarUm, this.scaleBarPx)
    this.scaleBarTrack = el('div', 'icre-scale-bar-track')
    this.scaleBarTrack.append(el('div', 'icre-scale-bar-mid'))
    this.scaleBar.append(scaleBarLabel, this.scaleBarTrack)
  }

  get domNodes(): Node[] {
    return [
      this.svgOverlay,
      this.crosshairH,
      this.crosshairV,
      this.rulerCorner,
      this.topRulerCanvas,
      this.leftRulerCanvas,
      this.scaleBar
    ]
  }

  markDirty(): void {
    this.overlayDirty = true
  }

  invalidateRulers(): void {
    this.lastRulerKey = ''
    this.lastScaleBarKey = ''
  }

  updateCornerTooltip(pixelSizeUm: number): void {
    this.rulerCorner.title = `Coordinates in µm (1 µm = ${(1 / Math.max(1e-9, pixelSizeUm)).toFixed(1)} px)`
  }

  resize(w: number, h: number, dpr: number): void {
    const topPxW = Math.round(Math.max(1, w - RULER_SIZE) * dpr)
    const rulerPxH = Math.round(RULER_SIZE * dpr)
    if (this.topRulerCanvas.width !== topPxW || this.topRulerCanvas.height !== rulerPxH) {
      this.topRulerCanvas.width = topPxW
      this.topRulerCanvas.height = rulerPxH
      this.lastRulerKey = ''
    }
    const leftPxH = Math.round(Math.max(1, h - RULER_SIZE) * dpr)
    const rulerPxW = Math.round(RULER_SIZE * dpr)
    if (this.leftRulerCanvas.width !== rulerPxW || this.leftRulerCanvas.height !== leftPxH) {
      this.leftRulerCanvas.width = rulerPxW
      this.leftRulerCanvas.height = leftPxH
      this.lastRulerKey = ''
    }
  }

  hideCrosshair(): void {
    this.crosshairH.style.display = 'none'
    this.crosshairV.style.display = 'none'
  }

  updateCrosshair(gpu: StackViewer | null, state: EditorState): void {
    if (!state.crosshairEnabled || !state.lastMouseImg || !gpu) {
      this.hideCrosshair()
      return
    }
    const screen = gpu.stack_to_screen(state.lastMouseImg.x, state.lastMouseImg.y)
    this.crosshairH.style.display = 'block'
    this.crosshairV.style.display = 'block'
    this.crosshairH.style.top = `${screen[1] ?? 0}px`
    this.crosshairV.style.left = `${screen[0] ?? 0}px`
  }

  private rebuildAnnotations(state: EditorState): void {
    this.annGeomGroup.replaceChildren()
    this.annLabelGroup.replaceChildren()
    this.annMarkerRefs = []

    const activeNet = state.selectedNetId
      ? state.doc.nets.find((n) => n.id === state.selectedNetId) ?? null
      : null
    const highlightedIds = activeNet
      ? new Set(annotationsForNet(activeNet, state.doc.annotations).map((a) => a.id))
      : null

    for (const ann of state.doc.annotations) {
      const isSelected = ann.id === state.selectedAnnotationId
      const isNetHit = highlightedIds?.has(ann.id) ?? false
      const color = isNetHit
        ? activeNet?.color || DEFAULT_NET_COLOR
        : ann.color || DEFAULT_ANNOTATION_COLORS[ann.kind]
      const strokeWidth = isSelected ? 2.5 : isNetHit ? 2.5 : 1.5
      const dash = isNetHit ? '5 3' : ''

      if (ann.kind === 'device') {
        const ax = ann.x ?? 0
        const ay = ann.y ?? 0
        const aw = Math.max(0.5, ann.width ?? 32)
        const ah = Math.max(0.5, ann.height ?? 32)
        const rect = svgEl('rect', {
          x: ax,
          y: ay,
          width: aw,
          height: ah,
          fill: isSelected || isNetHit ? color : 'rgba(56, 189, 248, 0.10)',
          'fill-opacity': isSelected || isNetHit ? 0.24 : 0.12,
          stroke: color,
          'stroke-width': strokeWidth,
          'vector-effect': 'non-scaling-stroke',
          ...(dash ? { 'stroke-dasharray': dash } : {})
        })
        this.annGeomGroup.append(rect)

        const label = svgEl('text', {
          fill: color,
          'font-size': 11,
          'font-family': 'ui-monospace, monospace',
          'font-weight': 600
        })
        label.textContent = ann.label
        this.annLabelGroup.append(label)
        this.annMarkerRefs.push({ kind: 'device', imgX: ax, imgY: ay, label })
      } else if (ann.kind === 'via') {
        const ax = ann.x ?? 0
        const ay = ann.y ?? 0
        const r = isSelected || isNetHit ? 8 : 5.5
        const circle = svgEl('circle', {
          r,
          fill: color,
          'fill-opacity': 0.28,
          stroke: color,
          'stroke-width': strokeWidth
        })
        const hline = svgEl('line', { stroke: color, 'stroke-width': 1 })
        const vline = svgEl('line', { stroke: color, 'stroke-width': 1 })
        const label = svgEl('text', {
          fill: color,
          'font-size': 10,
          'font-family': 'ui-monospace, monospace'
        })
        label.textContent = ann.label
        this.annLabelGroup.append(circle, hline, vline, label)
        this.annMarkerRefs.push({ kind: 'via', imgX: ax, imgY: ay, r, circle, hline, vline, label })
      } else if (ann.kind === 'wire' && Array.isArray(ann.points) && ann.points.length >= 2) {
        const pts = ann.points.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
        const poly = svgEl('polyline', {
          points: pts.join(' '),
          fill: 'none',
          stroke: color,
          'stroke-width': strokeWidth + 0.5,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          'vector-effect': 'non-scaling-stroke',
          ...(dash ? { 'stroke-dasharray': dash } : {})
        })
        this.annGeomGroup.append(poly)

        const first = ann.points[0]
        const label = svgEl('text', {
          fill: color,
          'font-size': 10,
          'font-family': 'ui-monospace, monospace'
        })
        label.textContent = ann.label
        this.annLabelGroup.append(label)
        this.annMarkerRefs.push({ kind: 'wire', imgX: first.x, imgY: first.y, label })
      }
    }

    this.overlayDirty = false
  }

  renderRulers(gpu: StackViewer | null, state: EditorState, w: number, h: number): void {
    if (!gpu || !this.topRulerCtx || !this.leftRulerCtx) return
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1))
    const cam = gpu.get_camera_state()
    const cx = cam[0] ?? 0
    const cy = cam[1] ?? 0
    const pxZoom = cam[2] ?? 1
    const umPerPx = state.doc.pixelSizeUm > 0 ? state.doc.pixelSizeUm : 1
    const cursorX = state.lastMouseImg ? Math.round(gpu.stack_to_screen(state.lastMouseImg.x, state.lastMouseImg.y)[0] ?? -1) : -1
    const cursorY = state.lastMouseImg ? Math.round(gpu.stack_to_screen(state.lastMouseImg.x, state.lastMouseImg.y)[1] ?? -1) : -1
    const key = `${w}|${h}|${dpr}|${cx.toFixed(2)}|${cy.toFixed(2)}|${pxZoom.toFixed(4)}|${umPerPx}|${cursorX}|${cursorY}`
    if (key === this.lastRulerKey) return
    this.lastRulerKey = key

    const pxPerUm = pxZoom / umPerPx
    const majorUm = niceStep(96 / Math.max(1e-6, pxPerUm))
    const norm = majorUm / Math.pow(10, Math.floor(Math.log10(majorUm)))
    const subDiv = Math.abs(norm - 2) < 0.25 ? 4 : 5
    const minorUm = majorUm / subDiv

    // Top X Ruler
    const topW = Math.max(1, w - RULER_SIZE)
    const tCtx = this.topRulerCtx
    tCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
    tCtx.clearRect(0, 0, topW, RULER_SIZE)
    tCtx.fillStyle = 'rgba(13, 17, 23, 0.92)'
    tCtx.fillRect(0, 0, topW, RULER_SIZE)
    tCtx.strokeStyle = 'rgba(42, 52, 68, 0.95)'
    tCtx.lineWidth = 1
    tCtx.beginPath()
    tCtx.moveTo(0, RULER_SIZE - 0.5)
    tCtx.lineTo(topW, RULER_SIZE - 0.5)
    tCtx.stroke()

    const minImgX = gpu.screen_to_stack(RULER_SIZE, 0)[0] ?? 0
    const maxImgX = gpu.screen_to_stack(w, 0)[0] ?? 0
    const startUmX = Math.floor((minImgX * umPerPx) / minorUm) * minorUm
    const endUmX = Math.ceil((maxImgX * umPerPx) / minorUm) * minorUm

    tCtx.font = '500 9px ui-monospace, SFMono-Regular, Menlo, monospace'
    tCtx.textAlign = 'left'
    tCtx.textBaseline = 'top'

    const maxTicks = 400
    let tickCount = 0
    for (let um = startUmX; um <= endUmX + minorUm * 0.5 && tickCount < maxTicks; um += minorUm, tickCount++) {
      const idx = Math.round(um / minorUm)
      const isMajor = idx % subDiv === 0
      const isOrigin = Math.abs(um) < minorUm * 0.01
      const sx = (gpu.stack_to_screen(um / umPerPx, 0)[0] ?? 0) - RULER_SIZE
      if (sx < -40 || sx > topW + 40) continue
      const x = Math.round(sx) + 0.5
      tCtx.strokeStyle = isOrigin
        ? '#38bdf8'
        : isMajor
          ? 'rgba(148, 163, 184, 0.72)'
          : 'rgba(148, 163, 184, 0.30)'
      tCtx.beginPath()
      tCtx.moveTo(x, RULER_SIZE)
      tCtx.lineTo(x, isMajor ? RULER_SIZE - 10 : RULER_SIZE - 5)
      tCtx.stroke()
      if (isMajor) {
        tCtx.fillStyle = isOrigin ? '#38bdf8' : 'rgba(203, 213, 225, 0.85)'
        tCtx.fillText(formatUmTick(um), sx + 3, 4)
      }
    }

    if (state.crosshairEnabled && cursorX >= RULER_SIZE && cursorX <= w) {
      const mx = Math.round(cursorX - RULER_SIZE) + 0.5
      tCtx.strokeStyle = '#38bdf8'
      tCtx.lineWidth = 1.5
      tCtx.beginPath()
      tCtx.moveTo(mx, RULER_SIZE - 12)
      tCtx.lineTo(mx, RULER_SIZE)
      tCtx.stroke()
    }

    // Left Y Ruler
    const leftH = Math.max(1, h - RULER_SIZE)
    const lCtx = this.leftRulerCtx
    lCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
    lCtx.clearRect(0, 0, RULER_SIZE, leftH)
    lCtx.fillStyle = 'rgba(13, 17, 23, 0.92)'
    lCtx.fillRect(0, 0, RULER_SIZE, leftH)
    lCtx.strokeStyle = 'rgba(42, 52, 68, 0.95)'
    lCtx.lineWidth = 1
    lCtx.beginPath()
    lCtx.moveTo(RULER_SIZE - 0.5, 0)
    lCtx.lineTo(RULER_SIZE - 0.5, leftH)
    lCtx.stroke()

    const minImgY = gpu.screen_to_stack(0, RULER_SIZE)[1] ?? 0
    const maxImgY = gpu.screen_to_stack(0, h)[1] ?? 0
    const startUmY = Math.floor((minImgY * umPerPx) / minorUm) * minorUm
    const endUmY = Math.ceil((maxImgY * umPerPx) / minorUm) * minorUm

    lCtx.font = '500 9px ui-monospace, SFMono-Regular, Menlo, monospace'
    lCtx.textAlign = 'right'
    lCtx.textBaseline = 'top'

    tickCount = 0
    for (let um = startUmY; um <= endUmY + minorUm * 0.5 && tickCount < maxTicks; um += minorUm, tickCount++) {
      const idx = Math.round(um / minorUm)
      const isMajor = idx % subDiv === 0
      const isOrigin = Math.abs(um) < minorUm * 0.01
      const sy = (gpu.stack_to_screen(0, um / umPerPx)[1] ?? 0) - RULER_SIZE
      if (sy < -40 || sy > leftH + 40) continue
      const y = Math.round(sy) + 0.5
      lCtx.strokeStyle = isOrigin
        ? '#38bdf8'
        : isMajor
          ? 'rgba(148, 163, 184, 0.72)'
          : 'rgba(148, 163, 184, 0.30)'
      lCtx.beginPath()
      lCtx.moveTo(RULER_SIZE, y)
      lCtx.lineTo(isMajor ? RULER_SIZE - 10 : RULER_SIZE - 5, y)
      lCtx.stroke()
      if (isMajor) {
        lCtx.save()
        lCtx.translate(3, sy + 3)
        lCtx.rotate(-Math.PI / 2)
        lCtx.fillStyle = isOrigin ? '#38bdf8' : 'rgba(203, 213, 225, 0.85)'
        lCtx.fillText(formatUmTick(um), 0, 0)
        lCtx.restore()
      }
    }

    if (state.crosshairEnabled && cursorY >= RULER_SIZE && cursorY <= h) {
      const my = Math.round(cursorY - RULER_SIZE) + 0.5
      lCtx.strokeStyle = '#38bdf8'
      lCtx.lineWidth = 1.5
      lCtx.beginPath()
      lCtx.moveTo(RULER_SIZE - 12, my)
      lCtx.lineTo(RULER_SIZE, my)
      lCtx.stroke()
    }
  }

  private renderScaleBar(gpu: StackViewer | null, state: EditorState): void {
    if (!gpu) return
    const cam = gpu.get_camera_state()
    const pxZoom = cam[2] ?? 1
    const umPerPx = state.doc.pixelSizeUm > 0 ? state.doc.pixelSizeUm : 1
    const key = `${pxZoom.toFixed(5)}|${umPerPx}`
    if (key === this.lastScaleBarKey) return
    this.lastScaleBarKey = key

    const pxPerUm = pxZoom / umPerPx
    const barUm = niceStep(110 / Math.max(1e-6, pxPerUm))
    const barPxImg = barUm / umPerPx
    const barPxScreen = clamp(barPxImg * pxZoom, 24, 240)
    this.scaleBarUm.textContent = `${formatUmTick(barUm)} µm`
    this.scaleBarPx.textContent = `(${Math.round(barPxImg)} px)`
    this.scaleBarTrack.style.width = `${Math.round(barPxScreen)}px`
  }

  render(
    gpu: StackViewer | null,
    state: EditorState,
    w: number,
    h: number,
    sbRuler: HTMLElement,
    sbZoom: HTMLElement
  ): void {
    if (w !== this.lastOverlayW || h !== this.lastOverlayH) {
      this.svgOverlay.setAttribute('viewBox', `0 0 ${w} ${h}`)
      this.lastOverlayW = w
      this.lastOverlayH = h
    }

    if (this.overlayDirty) {
      this.rebuildAnnotations(state)
    }

    if (gpu) {
      const p0Arr = gpu.stack_to_screen(0, 0)
      const p0x = p0Arr[0] ?? 0
      const p0y = p0Arr[1] ?? 0
      const pMax = gpu.stack_to_screen(state.doc.width, state.doc.height)
      const cam = gpu.get_camera_state()
      const pxZoom = cam[2] ?? 1

      this.annGeomGroup.setAttribute(
        'transform',
        `translate(${p0x.toFixed(2)} ${p0y.toFixed(2)}) scale(${pxZoom.toFixed(6)})`
      )

      this.originLineX.setAttribute('x1', String(p0x))
      this.originLineX.setAttribute('y1', '0')
      this.originLineX.setAttribute('x2', String(p0x))
      this.originLineX.setAttribute('y2', String(h))
      this.originLineY.setAttribute('x1', '0')
      this.originLineY.setAttribute('y1', String(p0y))
      this.originLineY.setAttribute('x2', String(w))
      this.originLineY.setAttribute('y2', String(p0y))
      this.originLabel.setAttribute('x', String(p0x + 6))
      this.originLabel.setAttribute('y', String(Math.max(RULER_SIZE + 12, p0y + 13)))
      this.originLabel.textContent = '0, 0 µm'
      this.maxCornerLabel.setAttribute('x', String((pMax[0] ?? 0) - 6))
      this.maxCornerLabel.setAttribute('y', String(Math.max(RULER_SIZE + 12, p0y + 13)))
      this.maxCornerLabel.textContent =
        `${(state.doc.width * state.doc.pixelSizeUm).toFixed(1)}×${(state.doc.height * state.doc.pixelSizeUm).toFixed(1)} µm ` +
        `(${state.doc.width}×${state.doc.height} px)`

      for (const ref of this.annMarkerRefs) {
        const sx = p0x + ref.imgX * pxZoom
        const sy = p0y + ref.imgY * pxZoom
        if (ref.kind === 'device') {
          ref.label.setAttribute('x', (sx + 3).toFixed(1))
          ref.label.setAttribute('y', (sy - 4).toFixed(1))
        } else if (ref.kind === 'via') {
          ref.circle.setAttribute('cx', sx.toFixed(1))
          ref.circle.setAttribute('cy', sy.toFixed(1))
          ref.hline.setAttribute('x1', (sx - ref.r - 3).toFixed(1))
          ref.hline.setAttribute('y1', sy.toFixed(1))
          ref.hline.setAttribute('x2', (sx + ref.r + 3).toFixed(1))
          ref.hline.setAttribute('y2', sy.toFixed(1))
          ref.vline.setAttribute('x1', sx.toFixed(1))
          ref.vline.setAttribute('y1', (sy - ref.r - 3).toFixed(1))
          ref.vline.setAttribute('x2', sx.toFixed(1))
          ref.vline.setAttribute('y2', (sy + ref.r + 3).toFixed(1))
          ref.label.setAttribute('x', (sx + ref.r + 4).toFixed(1))
          ref.label.setAttribute('y', (sy + 3).toFixed(1))
        } else if (ref.kind === 'wire') {
          ref.label.setAttribute('x', (sx + 4).toFixed(1))
          ref.label.setAttribute('y', (sy - 5).toFixed(1))
        }
      }
    }

    if (state.dragBoxStart && state.dragBoxCurr && state.tool === 'device' && gpu) {
      const p1 = gpu.stack_to_screen(state.dragBoxStart.x, state.dragBoxStart.y)
      const p2 = gpu.stack_to_screen(state.dragBoxCurr.x, state.dragBoxCurr.y)
      const p1x = p1[0] ?? 0
      const p1y = p1[1] ?? 0
      const p2x = p2[0] ?? 0
      const p2y = p2[1] ?? 0
      this.dragBoxRect.style.display = ''
      this.dragBoxRect.setAttribute('x', String(Math.min(p1x, p2x)))
      this.dragBoxRect.setAttribute('y', String(Math.min(p1y, p2y)))
      this.dragBoxRect.setAttribute('width', String(Math.abs(p2x - p1x)))
      this.dragBoxRect.setAttribute('height', String(Math.abs(p2y - p1y)))
    } else {
      this.dragBoxRect.style.display = 'none'
    }

    if (state.wireDraft.length > 0 && state.tool === 'wire' && gpu) {
      const pts = [...state.wireDraft, ...(state.lastMouseImg ? [state.lastMouseImg] : [])].map((pt) => {
        const sp = gpu.stack_to_screen(pt.x, pt.y)
        return `${(sp[0] ?? 0).toFixed(1)},${(sp[1] ?? 0).toFixed(1)}`
      })
      this.wireDraftLine.style.display = ''
      this.wireDraftLine.setAttribute('points', pts.join(' '))
    } else {
      this.wireDraftLine.style.display = 'none'
    }

    if (state.rulerStart && state.rulerEnd && gpu) {
      const p1 = gpu.stack_to_screen(state.rulerStart.x, state.rulerStart.y)
      const p2 = gpu.stack_to_screen(state.rulerEnd.x, state.rulerEnd.y)
      const p1x = p1[0] ?? 0
      const p1y = p1[1] ?? 0
      const p2x = p2[0] ?? 0
      const p2y = p2[1] ?? 0
      const dist = measureDistance(state.rulerStart, state.rulerEnd, state.doc.pixelSizeUm)
      this.rulerLine.style.display = ''
      this.rulerLine.setAttribute('x1', String(p1x))
      this.rulerLine.setAttribute('y1', String(p1y))
      this.rulerLine.setAttribute('x2', String(p2x))
      this.rulerLine.setAttribute('y2', String(p2y))
      this.rulerP1.style.display = ''
      this.rulerP1.setAttribute('cx', String(p1x))
      this.rulerP1.setAttribute('cy', String(p1y))
      this.rulerP2.style.display = ''
      this.rulerP2.setAttribute('cx', String(p2x))
      this.rulerP2.setAttribute('cy', String(p2y))
      this.rulerText.style.display = ''
      this.rulerText.setAttribute('x', String((p1x + p2x) / 2))
      this.rulerText.setAttribute('y', String((p1y + p2y) / 2 - 8))
      this.rulerText.textContent = `${dist.um.toFixed(2)} µm (${dist.px.toFixed(1)} px)`
      sbRuler.innerHTML = `Ruler: <strong>${dist.um.toFixed(2)} µm</strong> (Δx ${dist.dxUm.toFixed(2)}, Δy ${dist.dyUm.toFixed(2)})`
    } else {
      this.rulerLine.style.display = 'none'
      this.rulerP1.style.display = 'none'
      this.rulerP2.style.display = 'none'
      this.rulerText.style.display = 'none'
      if (sbRuler.textContent) sbRuler.textContent = ''
    }

    const z = gpu ? gpu.get_zoom() : 1
    const zoomStr = `${z.toFixed(2)}×`
    if (zoomStr !== this.lastZoomText) {
      this.lastZoomText = zoomStr
      sbZoom.innerHTML = `Zoom: <strong>${zoomStr}</strong>`
    }
    this.renderRulers(gpu, state, w, h)
    this.renderScaleBar(gpu, state)
    this.updateCrosshair(gpu, state)
  }
}
