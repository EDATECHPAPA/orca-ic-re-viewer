# orca-ic-re-viewer

Standalone Orca plugin (`sandboxed-ui`, `frame: "isolated"`) for multi-layer IC reverse-engineering stack inspection and annotation (`*.re.json`), powered by a **Rust + WASM + wgpu** renderer (WebGPU with automatic WebGL2 fallback, no external CDN).

## Features

- **Left Sidebar (Layers)**: in-place DOM updates (no flicker on toggle/Solo/opacity changes), visibility toggle, 0–100% opacity slider, **Solo** mode (`S`), layer reorder (`↑`/`↓`), tint color picker, `IMG`/`DZI` badge, GPU load status indicator, and one-click local file attach (plus drag-and-drop onto the canvas).
- **Center Canvas (Rust/WASM wgpu)**: zero-latency pan/zoom via direct camera uniform matrix, GPU multi-layer compositing (per-layer visibility, opacity, tint, blend mode, Solo mode, z-order without reloading textures or resetting camera), procedural calibrated blueprint grid, viewport-culled DeepZoom (`.dzi`) tile scheduling with LRU GPU texture cache, mouse-tracking crosshair (`C`), Go-to-XY (px or µm), pixel/µm **Ruler** (`K`), and `requestAnimationFrame`-throttled SVG annotation overlay:
  - Pan / Select (`V`)
  - Device Box (`B` — click & drag)
  - Via Point (`P` — click to drop)
  - Wire / Net Polyline (`W` — click vertices, double-click or `Enter` to finish)
- **Right Sidebar (Inspector & Cross-Probe)**: filterable `Annotations` and `Nets` lists; click any item to zoom and highlight it on the multi-layer canvas, edit properties, or export companion `annotations.json`.
- **Conflict-Safe Sync**: 3-way merge by `id` allows AI bots and CLI scripts to update `stack.re.json` while the viewer tab is open.

## Schemas

- [`schemas/stack.re.schema.json`](schemas/stack.re.schema.json)
- [`schemas/annotations.schema.json`](schemas/annotations.schema.json)

## AI / Bot CLI (`scripts/icre.mjs`)

Zero-dependency Node ESM CLI for bots (e.g. Daedalus) and Python CV/U-Net/KLayout pipelines. See [`SKILL.md`](SKILL.md) for full details.

```bash
# Compact JSON summary for agent context
node scripts/icre.mjs summary fixtures/demo_chip/stack.re.json

# Validate stack or annotations JSON
node scripts/icre.mjs validate fixtures/demo_chip/stack.re.json

# Add an annotation (and optionally sync companion annotations.json)
node scripts/icre.mjs add-annotation fixtures/demo_chip/stack.re.json \
  --kind via --label VIA_NEW --layer VIA1 --net VDD --x 256 --y 256 --sync-companion

# Batch-import AI detections
node scripts/icre.mjs import-detections fixtures/demo_chip/stack.re.json \
  --from detections.json --source unet --min-confidence 0.8 --sync-companion

# Slice a large image into DeepZoom (.dzi) tiles and update stack.re.json
node scripts/icre.mjs prepare-tiles fixtures/demo_chip/M1.png \
  --out fixtures/demo_chip/tiles --layer-id M1 --stack fixtures/demo_chip/stack.re.json
```

## Demo Fixture

Regenerate the synthetic multi-layer chip fixture (`POLY.png`, `M1.png`, `VIA1.png`, `M2.png`, `stack.re.json`, `annotations.json`):

```bash
python3 fixtures/demo_chip/generate_demo_chip.py
```

## Local Development & Verification

```bash
orca plugin validate .
orca plugin check .
orca plugin test .
```
