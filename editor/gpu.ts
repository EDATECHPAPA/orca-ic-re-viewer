import type { LayerDef } from './types'

export type DecodedRgba = {
  width: number
  height: number
  rgba: Uint8Array
}

export type DziTileRequest = {
  key: string
  layerId: string
  url: string
  level: number
  col: number
  row: number
}

export type WgpuLayerMeta = {
  id: string
  layerType: 'image' | 'dzi'
  visible: boolean
  opacity: number
  tint?: string
  zIndex: number
  blendMode?: string
  offsetX: number
  offsetY: number
  scale: number
}

export function toWgpuLayerMeta(layers: readonly LayerDef[]): WgpuLayerMeta[] {
  return layers.map((layer, idx) => ({
    id: layer.id,
    layerType: layer.type === 'dzi' ? 'dzi' : 'image',
    visible: layer.visible !== false,
    opacity: typeof layer.opacity === 'number' && Number.isFinite(layer.opacity) ? layer.opacity : 1,
    tint: layer.tint,
    zIndex: typeof layer.zIndex === 'number' && Number.isFinite(layer.zIndex) ? layer.zIndex : idx,
    blendMode: layer.blendMode || 'normal',
    offsetX: typeof layer.offsetX === 'number' && Number.isFinite(layer.offsetX) ? layer.offsetX : 0,
    offsetY: typeof layer.offsetY === 'number' && Number.isFinite(layer.offsetY) ? layer.offsetY : 0,
    scale: typeof layer.scale === 'number' && Number.isFinite(layer.scale) && layer.scale > 0 ? layer.scale : 1
  }))
}

/** Decode an image URL (blob:, data:, http:, or relative) into RGBA8 pixels for wgpu upload. */
export async function decodeImageToRgba(url: string): Promise<DecodedRgba> {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`))
    img.src = url
  })

  const width = img.naturalWidth || img.width
  const height = img.naturalHeight || img.height
  if (width <= 0 || height <= 0) {
    throw new Error(`Invalid image dimensions (${width}x${height}): ${url}`)
  }

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    throw new Error('Could not create 2D canvas context for image decode')
  }
  ctx.drawImage(img, 0, 0, width, height)
  const imageData = ctx.getImageData(0, 0, width, height)
  return {
    width,
    height,
    rgba: new Uint8Array(imageData.data.buffer, imageData.data.byteOffset, imageData.data.byteLength)
  }
}

/** Extract DZI descriptor fields from inline `layer.tileSource` JSON (OpenSeadragon-compatible). */
export function extractInlineDziMeta(
  tileSource: Record<string, unknown> | undefined
): { width: number; height: number; tileSize: number; overlap: number; format: string; tilesUrl: string } | null {
  if (!tileSource || typeof tileSource !== 'object') return null
  const img = (tileSource.Image ?? tileSource) as Record<string, unknown>
  const size = (img.Size ?? {}) as Record<string, unknown>
  const width = Number(size.Width ?? img.width ?? img.Width)
  const height = Number(size.Height ?? img.height ?? img.Height)
  const tileSize = Number(img.TileSize ?? img.tileSize ?? 256)
  const overlap = Number(img.Overlap ?? img.overlap ?? 0)
  const format = String(img.Format ?? img.format ?? 'png')
  const tilesUrl = String(img.Url ?? img.url ?? '')
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0 || !tilesUrl) {
    return null
  }
  return {
    width: Math.round(width),
    height: Math.round(height),
    tileSize: Number.isFinite(tileSize) && tileSize > 0 ? Math.round(tileSize) : 256,
    overlap: Number.isFinite(overlap) && overlap >= 0 ? Math.round(overlap) : 0,
    format,
    tilesUrl: tilesUrl.replace(/\/+$/, '')
  }
}
