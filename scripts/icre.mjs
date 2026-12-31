#!/usr/bin/env node
/**
 * Zero-dependency CLI for orca-ic-re-viewer (*.re.json & annotations.json).
 * Designed for AI agents (e.g. Daedalus) and Python CV / U-Net / KLayout pipelines.
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const DEFAULT_COLORS = {
  device: '#38bdf8',
  via: '#facc15',
  wire: '#4ade80'
}

function usage() {
  console.log(`icre - AI/bot CLI for orca-ic-re-viewer

Usage:
  node scripts/icre.mjs summary <stack.re.json|annotations.json>
  node scripts/icre.mjs validate <stack.re.json|annotations.json>
  node scripts/icre.mjs add-annotation <target.json> --kind <device|via|wire> --label <name> [options]
  node scripts/icre.mjs import-detections <target.json> --from <detections.json> [options]
  node scripts/icre.mjs prepare-tiles <image> --out <dir> [options]

Options for add-annotation:
  --id <id>             Explicit annotation id (auto-generated if omitted)
  --layer <id>          Layer id (e.g. M1, VIA1, POLY)
  --net <name>          Net name (auto-creates/links net entry if missing)
  --x <num> --y <num>   Origin (device) or center (via) in pixels
  --width <num>         Box width in pixels (device)
  --height <num>        Box height in pixels (device)
  --points "x,y;x,y"    Polyline vertices in pixels (wire)
  --color <#hex>        Stroke/marker color
  --confidence <0..1>   Model confidence score
  --source <name>       Origin tag (default: cli)
  --notes <text>        Optional note
  --sync-companion      Also mirror annotations/nets to companion annotationsFile

Options for import-detections:
  --from <file.json>    JSON array or { annotations|detections: [...], nets?: [...] }
  --source <name>       Override/default source tag (e.g. unet, klayout, daedalus)
  --min-confidence <n>  Filter out detections with confidence < n
  --replace-source      Remove existing annotations with the same --source before importing
  --sync-companion      Also mirror annotations/nets to companion annotationsFile

Options for prepare-tiles:
  --out <dir>           Output directory for <layer>.dzi and <layer>_files/
  --layer-id <id>       Layer id (default: image filename stem)
  --layer-name <name>   Display name (default: same as layer-id)
  --tile-size <px>      DeepZoom tile size (default: 256)
  --overlap <px>        DeepZoom tile overlap (default: 1)
  --format <png|jpg>    Tile format (default: png)
  --stack <file>        Update or create stack.re.json with this DZI layer
  --pixel-size-um <n>   Pixel size in um/px when creating a new stack (default: 0.1)
`)
}

function parseFlags(argv) {
  const positionals = []
  const flags = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg.startsWith('--')) {
      const key = arg.slice(2)
      const next = argv[i + 1]
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next
        i++
      } else {
        flags[key] = true
      }
    } else {
      positionals.push(arg)
    }
  }
  return { positionals, flags }
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true })
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
}

function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

function parsePoints(raw) {
  if (!raw || typeof raw !== 'string') return []
  return raw
    .split(/[;|]+/)
    .map((pair) => pair.trim())
    .filter(Boolean)
    .map((pair) => {
      const [xs, ys] = pair.split(',').map((s) => Number(s.trim()))
      if (!Number.isFinite(xs) || !Number.isFinite(ys)) {
        throw new Error(`Invalid point coordinate: "${pair}"`)
      }
      return { x: xs, y: ys }
    })
}

function ensureNetLink(doc, ann) {
  if (!ann.net) return
  if (!Array.isArray(doc.nets)) doc.nets = []
  let net = doc.nets.find((n) => n.name === ann.net || n.id === ann.net)
  if (!net) {
    net = {
      id: `net_${ann.net.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      name: ann.net,
      color: '#a78bfa',
      kind: 'signal',
      annotationIds: []
    }
    doc.nets.push(net)
  }
  if (!Array.isArray(net.annotationIds)) net.annotationIds = []
  if (!net.annotationIds.includes(ann.id)) {
    net.annotationIds.push(ann.id)
  }
}

function syncCompanionIfRequested(targetPath, doc, syncFlag) {
  if (!syncFlag || !doc.annotationsFile) return null
  const companionPath = path.resolve(path.dirname(targetPath), doc.annotationsFile)
  const payload = {
    schemaVersion: '1.0',
    stackName: doc.name,
    pixelSizeUm: doc.pixelSizeUm,
    annotations: doc.annotations ?? [],
    nets: doc.nets ?? [],
    metadata: {
      syncedFrom: path.basename(targetPath),
      syncedAt: new Date().toISOString()
    }
  }
  writeJson(companionPath, payload)
  return companionPath
}

function validateDoc(doc) {
  const errors = []
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return { valid: false, errors: ['Document root must be a JSON object'] }
  }
  const isStack = Array.isArray(doc.layers)
  if (doc.schemaVersion !== '1.0') {
    errors.push(`schemaVersion must be "1.0" (got ${JSON.stringify(doc.schemaVersion)})`)
  }
  if (isStack) {
    if (!doc.name || typeof doc.name !== 'string') errors.push('stack.name must be a non-empty string')
    if (!Number.isInteger(doc.width) || doc.width <= 0) errors.push('stack.width must be a positive integer')
    if (!Number.isInteger(doc.height) || doc.height <= 0) errors.push('stack.height must be a positive integer')
    if (typeof doc.pixelSizeUm !== 'number' || doc.pixelSizeUm <= 0) {
      errors.push('stack.pixelSizeUm must be a positive number')
    }
    for (const [i, layer] of doc.layers.entries()) {
      if (!layer || !layer.id || !layer.name) errors.push(`layers[${i}] requires id and name`)
      if (!['image', 'dzi'].includes(layer.type)) errors.push(`layers[${i}].type must be "image" or "dzi"`)
    }
  }
  if (!Array.isArray(doc.annotations)) {
    errors.push('annotations must be an array')
  } else {
    for (const [i, ann] of doc.annotations.entries()) {
      if (!ann || !ann.id || !ann.label) errors.push(`annotations[${i}] requires id and label`)
      if (!['device', 'via', 'wire'].includes(ann.kind)) {
        errors.push(`annotations[${i}].kind must be device, via, or wire`)
      }
      if (ann.kind === 'wire' && (!Array.isArray(ann.points) || ann.points.length < 2)) {
        errors.push(`annotations[${i}] (wire) requires points array with >= 2 vertices`)
      }
    }
  }
  if (!Array.isArray(doc.nets)) {
    errors.push('nets must be an array')
  }
  return { valid: errors.length === 0, kind: isStack ? 'stack' : 'annotations', errors }
}

function cmdSummary(filePath) {
  if (!filePath) throw new Error('summary requires a path to stack.re.json or annotations.json')
  const abs = path.resolve(filePath)
  const doc = readJson(abs)
  const byKind = { device: 0, via: 0, wire: 0 }
  const byLayer = {}
  const bySource = {}
  for (const ann of doc.annotations ?? []) {
    if (ann.kind in byKind) byKind[ann.kind]++
    const layerKey = ann.layerId || '(unassigned)'
    byLayer[layerKey] = (byLayer[layerKey] ?? 0) + 1
    const srcKey = ann.source || 'manual'
    bySource[srcKey] = (bySource[srcKey] ?? 0) + 1
  }
  const pixelSizeUm = typeof doc.pixelSizeUm === 'number' ? doc.pixelSizeUm : null
  const out = {
    file: abs,
    schemaVersion: doc.schemaVersion ?? null,
    name: doc.name ?? doc.stackName ?? path.basename(abs),
    dimensions:
      doc.width && doc.height
        ? {
            widthPx: doc.width,
            heightPx: doc.height,
            pixelSizeUm,
            widthUm: pixelSizeUm ? Number((doc.width * pixelSizeUm).toFixed(3)) : null,
            heightUm: pixelSizeUm ? Number((doc.height * pixelSizeUm).toFixed(3)) : null
          }
        : null,
    layers: Array.isArray(doc.layers)
      ? doc.layers.map((l) => ({
          id: l.id,
          name: l.name,
          type: l.type,
          src: l.src ?? null,
          visible: l.visible !== false,
          opacity: l.opacity ?? 1
        }))
      : [],
    stats: {
      layerCount: Array.isArray(doc.layers) ? doc.layers.length : 0,
      annotationCount: Array.isArray(doc.annotations) ? doc.annotations.length : 0,
      netCount: Array.isArray(doc.nets) ? doc.nets.length : 0,
      byKind,
      byLayer,
      bySource
    },
    nets: (doc.nets ?? []).map((n) => ({
      id: n.id,
      name: n.name,
      kind: n.kind ?? 'signal',
      memberCount: Array.isArray(n.annotationIds) ? n.annotationIds.length : 0
    }))
  }
  console.log(JSON.stringify(out, null, 2))
}

function cmdAddAnnotation(targetPath, flags) {
  if (!targetPath) throw new Error('add-annotation requires a target JSON file')
  const kind = String(flags.kind ?? '')
  if (!['device', 'via', 'wire'].includes(kind)) {
    throw new Error('--kind must be one of: device, via, wire')
  }
  const label = String(flags.label ?? '').trim()
  if (!label) throw new Error('--label is required')

  const abs = path.resolve(targetPath)
  const doc = readJson(abs)
  if (!Array.isArray(doc.annotations)) doc.annotations = []

  const ann = {
    id: flags.id ? String(flags.id) : makeId(kind === 'device' ? 'dev' : kind),
    kind,
    label,
    layerId: flags.layer ? String(flags.layer) : undefined,
    net: flags.net ? String(flags.net) : undefined,
    color: flags.color ? String(flags.color) : DEFAULT_COLORS[kind],
    source: flags.source ? String(flags.source) : 'cli',
    updatedAt: new Date().toISOString()
  }
  if (flags.confidence !== undefined) {
    ann.confidence = Number(flags.confidence)
  }
  if (flags.notes !== undefined) {
    ann.notes = String(flags.notes)
  }
  if (kind === 'device') {
    ann.x = Number(flags.x ?? 0)
    ann.y = Number(flags.y ?? 0)
    ann.width = Number(flags.width ?? 32)
    ann.height = Number(flags.height ?? 32)
  } else if (kind === 'via') {
    ann.x = Number(flags.x ?? 0)
    ann.y = Number(flags.y ?? 0)
  } else if (kind === 'wire') {
    ann.points = parsePoints(flags.points)
    if (ann.points.length < 2) {
      throw new Error('wire requires --points "x1,y1;x2,y2;..." with at least 2 vertices')
    }
  }

  // Strip undefined fields for clean JSON output
  const clean = JSON.parse(JSON.stringify(ann))
  const existingIdx = doc.annotations.findIndex((a) => a.id === clean.id)
  if (existingIdx >= 0) {
    doc.annotations[existingIdx] = clean
  } else {
    doc.annotations.push(clean)
  }
  ensureNetLink(doc, clean)
  writeJson(abs, doc)
  const companion = syncCompanionIfRequested(abs, doc, Boolean(flags['sync-companion']))
  console.log(JSON.stringify({ ok: true, target: abs, synced: companion, annotation: clean }, null, 2))
}

function cmdImportDetections(targetPath, flags) {
  if (!targetPath) throw new Error('import-detections requires a target JSON file')
  if (!flags.from) throw new Error('import-detections requires --from <detections.json>')

  const absTarget = path.resolve(targetPath)
  const absFrom = path.resolve(String(flags.from))
  const doc = readJson(absTarget)
  const raw = readJson(absFrom)

  const incomingAnns = Array.isArray(raw)
    ? raw
    : Array.isArray(raw.annotations)
      ? raw.annotations
      : Array.isArray(raw.detections)
        ? raw.detections
        : []
  const incomingNets = !Array.isArray(raw) && Array.isArray(raw.nets) ? raw.nets : []

  const defaultSource = flags.source ? String(flags.source) : undefined
  const minConf = flags['min-confidence'] !== undefined ? Number(flags['min-confidence']) : null

  if (!Array.isArray(doc.annotations)) doc.annotations = []
  if (!Array.isArray(doc.nets)) doc.nets = []

  if (flags['replace-source'] && defaultSource) {
    doc.annotations = doc.annotations.filter((a) => a.source !== defaultSource)
  }

  let imported = 0
  let skipped = 0
  const byId = new Map(doc.annotations.map((a) => [a.id, a]))

  for (const item of incomingAnns) {
    const conf = typeof item.confidence === 'number' ? item.confidence : null
    if (minConf !== null && conf !== null && conf < minConf) {
      skipped++
      continue
    }
    const kind = ['device', 'via', 'wire'].includes(item.kind) ? item.kind : 'device'
    const normalized = JSON.parse(
      JSON.stringify({
        ...item,
        id: item.id ? String(item.id) : makeId(kind === 'device' ? 'dev' : kind),
        kind,
        label: item.label ? String(item.label) : item.id ? String(item.id) : `${kind}_${imported + 1}`,
        color: item.color || DEFAULT_COLORS[kind],
        source: defaultSource || item.source || 'ai',
        updatedAt: new Date().toISOString()
      })
    )
    byId.set(normalized.id, normalized)
    ensureNetLink(doc, normalized)
    imported++
  }

  doc.annotations = Array.from(byId.values())

  const netById = new Map(doc.nets.map((n) => [n.id, n]))
  for (const net of incomingNets) {
    if (!net || !net.id || !net.name) continue
    netById.set(net.id, net)
  }
  doc.nets = Array.from(netById.values())

  writeJson(absTarget, doc)
  const companion = syncCompanionIfRequested(absTarget, doc, Boolean(flags['sync-companion']))
  console.log(
    JSON.stringify(
      {
        ok: true,
        target: absTarget,
        synced: companion,
        imported,
        skipped,
        totalAnnotations: doc.annotations.length,
        totalNets: doc.nets.length
      },
      null,
      2
    )
  )
}

function cmdPrepareTiles(imagePath, flags) {
  if (!imagePath) throw new Error('prepare-tiles requires an input image path')
  const absImg = path.resolve(imagePath)
  if (!fs.existsSync(absImg)) throw new Error(`Image not found: ${absImg}`)

  const outDir = path.resolve(String(flags.out ?? path.join(path.dirname(absImg), 'tiles')))
  const stem = path.basename(absImg, path.extname(absImg))
  const layerId = String(flags['layer-id'] ?? stem)
  const layerName = String(flags['layer-name'] ?? layerId)
  const tileSize = Number(flags['tile-size'] ?? 256)
  const overlap = Number(flags.overlap ?? 1)
  const format = String(flags.format ?? 'png').toLowerCase() === 'jpg' ? 'jpg' : 'png'

  fs.mkdirSync(outDir, { recursive: true })
  const dziPath = path.join(outDir, `${layerId}.dzi`)
  const tilesRoot = path.join(outDir, `${layerId}_files`)

  const pyScript = `
import math, os, sys, json
from PIL import Image

img_path, tiles_root, dzi_path, tile_size, overlap, fmt = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5]), sys.argv[6]
im = Image.open(img_path)
if fmt == 'jpg' and im.mode in ('RGBA', 'P'):
    im = im.convert('RGB')
w, h = im.size
max_level = math.ceil(math.log2(max(w, h, 1)))
total_tiles = 0

for level in range(max_level + 1):
    scale = 2 ** (max_level - level)
    lw = max(1, math.ceil(w / scale))
    lh = max(1, math.ceil(h / scale))
    lvl_im = im if (lw == w and lh == h) else im.resize((lw, lh), Image.Resampling.LANCZOS)
    lvl_dir = os.path.join(tiles_root, str(level))
    os.makedirs(lvl_dir, exist_ok=True)
    cols = math.ceil(lw / tile_size)
    rows = math.ceil(lh / tile_size)
    for r in range(rows):
        for c in range(cols):
            x0 = max(0, c * tile_size - (overlap if c > 0 else 0))
            y0 = max(0, r * tile_size - (overlap if r > 0 else 0))
            x1 = min(lw, (c + 1) * tile_size + (overlap if c < cols - 1 else 0))
            y1 = min(lh, (r + 1) * tile_size + (overlap if r < rows - 1 else 0))
            tile = lvl_im.crop((x0, y0, x1, y1))
            ext = 'jpg' if fmt == 'jpg' else 'png'
            tile.save(os.path.join(lvl_dir, f'{c}_{r}.{ext}'))
            total_tiles += 1

dzi = f'''<?xml version="1.0" encoding="UTF-8"?>
<Image xmlns="http://schemas.microsoft.com/deepzoom/2008" Format="{fmt}" Overlap="{overlap}" TileSize="{tile_size}">
  <Size Height="{h}" Width="{w}"/>
</Image>
'''
with open(dzi_path, 'w', encoding='utf-8') as f:
    f.write(dzi)

print(json.dumps({'width': w, 'height': h, 'levels': max_level + 1, 'tiles': total_tiles}))
`
  const resultRaw = execFileSync(
    'python3',
    ['-c', pyScript, absImg, tilesRoot, dziPath, String(tileSize), String(overlap), format],
    { encoding: 'utf8' }
  )
  const meta = JSON.parse(resultRaw.trim())

  let updatedStack = null
  if (flags.stack) {
    const stackPath = path.resolve(String(flags.stack))
    const relDzi = path.relative(path.dirname(stackPath), dziPath).replace(/\\/g, '/')
    const stack = fs.existsSync(stackPath)
      ? readJson(stackPath)
      : {
          schemaVersion: '1.0',
          name: path.basename(stackPath, '.re.json'),
          width: meta.width,
          height: meta.height,
          pixelSizeUm: Number(flags['pixel-size-um'] ?? 0.1),
          annotationsFile: 'annotations.json',
          layers: [],
          annotations: [],
          nets: []
        }
    if (!Array.isArray(stack.layers)) stack.layers = []
    const existing = stack.layers.find((l) => l.id === layerId)
    if (existing) {
      existing.type = 'dzi'
      existing.src = relDzi
      existing.name = layerName
    } else {
      stack.layers.push({
        id: layerId,
        name: layerName,
        type: 'dzi',
        src: relDzi,
        visible: true,
        opacity: 1,
        zIndex: stack.layers.length
      })
    }
    writeJson(stackPath, stack)
    updatedStack = stackPath
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        dzi: dziPath,
        tilesDir: tilesRoot,
        layerId,
        ...meta,
        stack: updatedStack
      },
      null,
      2
    )
  )
}

function main() {
  const [command, ...rest] = process.argv.slice(2)
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    usage()
    return
  }
  const { positionals, flags } = parseFlags(rest)
  try {
    if (command === 'summary') {
      cmdSummary(positionals[0])
    } else if (command === 'validate') {
      if (!positionals[0]) throw new Error('validate requires a file path')
      const res = validateDoc(readJson(path.resolve(positionals[0])))
      console.log(JSON.stringify(res, null, 2))
      if (!res.valid) process.exit(1)
    } else if (command === 'add-annotation') {
      cmdAddAnnotation(positionals[0], flags)
    } else if (command === 'import-detections') {
      cmdImportDetections(positionals[0], flags)
    } else if (command === 'prepare-tiles') {
      cmdPrepareTiles(positionals[0], flags)
    } else {
      throw new Error(`Unknown command: ${command}`)
    }
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }))
    process.exit(1)
  }
}

main()
