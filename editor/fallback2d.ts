import type { WgpuLayerMeta } from './gpu'

export interface StackViewer {
  backend_name(): string
  resize(css_width: number, css_height: number, dpr: number): void
  set_stack_size(width: number, height: number): void
  set_layers_meta(json: string): void
  update_layer_visual(
    layer_id: string,
    visible: boolean,
    opacity: number,
    tint_hex: string,
    blend_mode: string,
    z_index: number
  ): void
  set_solo_layer(layer_id: string | undefined): void
  configure_dzi_layer(
    layer_id: string,
    width: number,
    height: number,
    tile_size: number,
    overlap: number,
    format: string,
    tiles_url: string
  ): void
  parse_dzi_xml_json(xml: string, dzi_url: string): string
  upload_layer_rgba(layer_id: string, width: number, height: number, rgba: Uint8Array): void
  has_layer_texture(layer_id: string): boolean
  remove_layer_texture(layer_id: string): void
  upload_tile_rgba(tile_key: string, width: number, height: number, rgba: Uint8Array): void
  has_tile_texture(tile_key: string): boolean
  tile_cache_len(): number
  get_missing_visible_tiles(): string
  fit_view(): void
  pan_by(dx_css: number, dy_css: number): void
  zoom_at(sx_css: number, sy_css: number, factor: number): void
  fit_bounds(x: number, y: number, width: number, height: number, padding_frac: number): void
  pan_to(x: number, y: number): void
  zoom_to(zoom: number, cx: number, cy: number): void
  screen_to_stack(sx_css: number, sy_css: number): Float32Array
  stack_to_screen(ix: number, iy: number): Float32Array
  get_zoom(): number
  get_camera_state(): Float32Array
  render(): void
}

type LayerTex = {
  canvas: HTMLCanvasElement
  width: number
  height: number
  tintedKey?: string
  tintedCanvas?: HTMLCanvasElement
}

type LayerState2D = {
  id: string
  layerType: 'image' | 'dzi'
  visible: boolean
  opacity: number
  tint: string
  zIndex: number
  blendMode: string
  offsetX: number
  offsetY: number
  scale: number
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function makeOffscreen(width: number, height: number, rgba: Uint8Array): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = Math.max(1, width)
  c.height = Math.max(1, height)
  const ctx = c.getContext('2d')
  if (ctx) {
    const img = ctx.createImageData(width, height)
    img.data.set(rgba)
    ctx.putImageData(img, 0, 0)
  }
  return c
}

/** Pure Canvas 2D fallback viewer when both WebGPU and WebGL2 are unavailable. */
export class Canvas2dStackViewer implements StackViewer {
  private ctx: CanvasRenderingContext2D
  private cssW = 1
  private cssH = 1
  private dpr = 1
  private stackW: number
  private stackH: number
  private centerX: number
  private centerY: number
  private zoom = 1
  private fitZoom = 1
  private layers: LayerState2D[] = []
  private soloLayerId: string | null = null
  private textures = new Map<string, LayerTex>()
  private tileTextures = new Map<string, LayerTex>()

  constructor(canvas: HTMLCanvasElement, stackWidth: number, stackHeight: number) {
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('Could not initialize Canvas 2D fallback context')
    }
    this.ctx = ctx
    this.stackW = Math.max(1, stackWidth)
    this.stackH = Math.max(1, stackHeight)
    this.centerX = this.stackW * 0.5
    this.centerY = this.stackH * 0.5
    this.resize(canvas.clientWidth || 1, canvas.clientHeight || 1, window.devicePixelRatio || 1)
    this.fit_view()
  }

  backend_name(): string {
    return 'Canvas2D'
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.cssW = Math.max(1, cssWidth)
    this.cssH = Math.max(1, cssHeight)
    this.dpr = clamp(dpr || 1, 1, 3)
    const sx = (this.cssW * 0.92) / this.stackW
    const sy = (this.cssH * 0.92) / this.stackH
    this.fitZoom = Math.max(0.01, Math.min(sx, sy))
  }

  set_stack_size(width: number, height: number): void {
    this.stackW = Math.max(1, width)
    this.stackH = Math.max(1, height)
    this.resize(this.cssW, this.cssH, this.dpr)
  }

  set_layers_meta(json: string): void {
    const metas = JSON.parse(json) as WgpuLayerMeta[]
    this.layers = metas.map((m, idx) => ({
      id: m.id,
      layerType: m.layerType === 'dzi' ? 'dzi' : 'image',
      visible: m.visible !== false,
      opacity: clamp(typeof m.opacity === 'number' ? m.opacity : 1, 0, 1),
      tint: m.tint || '',
      zIndex: typeof m.zIndex === 'number' ? m.zIndex : idx,
      blendMode: m.blendMode || 'normal',
      offsetX: typeof m.offsetX === 'number' ? m.offsetX : 0,
      offsetY: typeof m.offsetY === 'number' ? m.offsetY : 0,
      scale: typeof m.scale === 'number' && m.scale > 0 ? m.scale : 1
    }))
  }

  update_layer_visual(
    layerId: string,
    visible: boolean,
    opacity: number,
    tintHex: string,
    blendMode: string,
    zIndex: number
  ): void {
    const layer = this.layers.find((l) => l.id === layerId)
    if (!layer) return
    layer.visible = visible
    layer.opacity = clamp(opacity, 0, 1)
    layer.tint = tintHex || ''
    layer.blendMode = blendMode || 'normal'
    layer.zIndex = zIndex
  }

  set_solo_layer(layerId: string | undefined): void {
    this.soloLayerId = layerId ?? null
  }

  configure_dzi_layer(): void {
    // DZI tile pyramids are rendered on the wgpu backend; Canvas 2D fallback renders base images.
  }

  parse_dzi_xml_json(): string {
    throw new Error('DZI XML parsing is unavailable in Canvas2D fallback mode')
  }

  upload_layer_rgba(layerId: string, width: number, height: number, rgba: Uint8Array): void {
    this.textures.set(layerId, {
      canvas: makeOffscreen(width, height, rgba),
      width,
      height
    })
  }

  has_layer_texture(layerId: string): boolean {
    return this.textures.has(layerId)
  }

  remove_layer_texture(layerId: string): void {
    this.textures.delete(layerId)
  }

  upload_tile_rgba(tileKey: string, width: number, height: number, rgba: Uint8Array): void {
    this.tileTextures.set(tileKey, {
      canvas: makeOffscreen(width, height, rgba),
      width,
      height
    })
  }

  has_tile_texture(tileKey: string): boolean {
    return this.tileTextures.has(tileKey)
  }

  tile_cache_len(): number {
    return this.tileTextures.size
  }

  get_missing_visible_tiles(): string {
    return '[]'
  }

  fit_view(): void {
    this.centerX = this.stackW * 0.5
    this.centerY = this.stackH * 0.5
    this.zoom = this.fitZoom
  }

  pan_by(dxCss: number, dyCss: number): void {
    this.centerX -= dxCss / this.zoom
    this.centerY -= dyCss / this.zoom
  }

  zoom_at(sxCss: number, syCss: number, factor: number): void {
    const before = this.screen_to_stack(sxCss, syCss)
    this.zoom = clamp(this.zoom * factor, this.fitZoom * 0.1, 64)
    const after = this.screen_to_stack(sxCss, syCss)
    this.centerX += before[0] - after[0]
    this.centerY += before[1] - after[1]
  }

  fit_bounds(x: number, y: number, width: number, height: number, paddingFrac: number): void {
    const pad = Math.max(0, paddingFrac)
    const bw = Math.max(1, width) * (1 + pad * 2)
    const bh = Math.max(1, height) * (1 + pad * 2)
    this.centerX = x + width * 0.5
    this.centerY = y + height * 0.5
    this.zoom = clamp(Math.min(this.cssW / bw, this.cssH / bh), this.fitZoom * 0.1, 64)
  }

  pan_to(x: number, y: number): void {
    this.centerX = x
    this.centerY = y
  }

  zoom_to(zoom: number, cx: number, cy: number): void {
    this.zoom = clamp(zoom, this.fitZoom * 0.1, 64)
    this.centerX = cx
    this.centerY = cy
  }

  screen_to_stack(sxCss: number, syCss: number): Float32Array {
    return new Float32Array([
      this.centerX + (sxCss - this.cssW * 0.5) / this.zoom,
      this.centerY + (syCss - this.cssH * 0.5) / this.zoom
    ])
  }

  stack_to_screen(ix: number, iy: number): Float32Array {
    return new Float32Array([
      (ix - this.centerX) * this.zoom + this.cssW * 0.5,
      (iy - this.centerY) * this.zoom + this.cssH * 0.5
    ])
  }

  get_zoom(): number {
    return this.zoom / Math.max(0.0001, this.fitZoom)
  }

  get_camera_state(): Float32Array {
    return new Float32Array([this.centerX, this.centerY, this.zoom])
  }

  private getDrawCanvas(tex: LayerTex, tint: string): HTMLCanvasElement {
    if (!tint) return tex.canvas
    if (tex.tintedKey === tint && tex.tintedCanvas) return tex.tintedCanvas
    const c = document.createElement('canvas')
    c.width = tex.width
    c.height = tex.height
    const cctx = c.getContext('2d')
    if (!cctx) return tex.canvas
    cctx.drawImage(tex.canvas, 0, 0)
    cctx.globalCompositeOperation = 'source-atop'
    cctx.globalAlpha = 0.55
    cctx.fillStyle = tint
    cctx.fillRect(0, 0, tex.width, tex.height)
    tex.tintedKey = tint
    tex.tintedCanvas = c
    return c
  }

  render(): void {
    const ctx = this.ctx
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.fillStyle = '#090d14'
    ctx.fillRect(0, 0, this.cssW, this.cssH)

    ctx.save()
    ctx.translate(this.cssW * 0.5, this.cssH * 0.5)
    ctx.scale(this.zoom, this.zoom)
    ctx.translate(-this.centerX, -this.centerY)

    // Blueprint frame and subtle grid
    ctx.fillStyle = '#0d1420'
    ctx.fillRect(0, 0, this.stackW, this.stackH)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)'
    ctx.lineWidth = Math.max(1 / this.zoom, 0.5)
    const step = 64
    ctx.beginPath()
    for (let x = 0; x <= this.stackW; x += step) {
      ctx.moveTo(x, 0)
      ctx.lineTo(x, this.stackH)
    }
    for (let y = 0; y <= this.stackH; y += step) {
      ctx.moveTo(0, y)
      ctx.lineTo(this.stackW, y)
    }
    ctx.stroke()
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)'
    ctx.strokeRect(0, 0, this.stackW, this.stackH)

    const ordered = [...this.layers].sort((a, b) => a.zIndex - b.zIndex)
    for (const layer of ordered) {
      const isVis = this.soloLayerId ? this.soloLayerId === layer.id : layer.visible
      if (!isVis || layer.opacity <= 0.001) continue
      const tex = this.textures.get(layer.id)
      if (!tex) continue
      const worldW = this.stackW * layer.scale
      const worldH = worldW * (tex.height / Math.max(1, tex.width))
      ctx.save()
      ctx.globalAlpha = layer.opacity
      ctx.globalCompositeOperation =
        layer.blendMode === 'additive' || layer.blendMode === 'screen' ? 'lighter' : 'source-over'
      ctx.imageSmoothingEnabled = this.zoom < 1.5
      ctx.drawImage(this.getDrawCanvas(tex, layer.tint), layer.offsetX, layer.offsetY, worldW, worldH)
      ctx.restore()
    }

    ctx.restore()
  }
}
