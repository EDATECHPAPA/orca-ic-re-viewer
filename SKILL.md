---
name: orca-ic-re-viewer
description: Inspect, annotate, cross-probe, and batch-import AI detections into multi-layer IC reverse-engineering stacks (*.re.json and annotations.json).
---

# IC RE Viewer — AI Bot & Pipeline Skill (`icre.mjs`)

Use `scripts/icre.mjs` (zero-dependency Node ESM CLI) to inspect IC reverse-engineering stacks, import CV / U-Net / YOLO / KLayout detections, and slice large die images into DeepZoom (`.dzi`) pyramids that open directly in the Orca `IC RE Viewer` custom editor.

## File Formats

- **`stack.re.json`** — see [schemas/stack.re.schema.json](schemas/stack.re.schema.json)
  - `schemaVersion`: `"1.0"`
  - `width`, `height`: canonical stack dimensions in pixels
  - `pixelSizeUm`: calibration pitch (`µm/px`)
  - `layers[]`: ordered imaging layers (`type: "image" | "dzi"`, `src`, `opacity`, `visible`, `tint`, `zIndex`)
  - `annotations[]`: `device` (bbox: `x, y, width, height`), `via` (point: `x, y`), `wire` (polyline: `points: [{x, y}, ...]`)
  - `nets[]`: named electrical nets linking `annotationIds` for cross-probing
- **`annotations.json`** — see [schemas/annotations.schema.json](schemas/annotations.schema.json)

## Commands

### 1. Compact Stack Summary (for LLM / agent context)
```bash
node scripts/icre.mjs summary fixtures/demo_chip/stack.re.json
```
Returns compact JSON with dimensions (px and µm), layer list, counts by annotation kind / layer / source, and net member counts.

### 2. Validate Schema Invariants
```bash
node scripts/icre.mjs validate fixtures/demo_chip/stack.re.json
node scripts/icre.mjs validate fixtures/demo_chip/annotations.json
```

### 3. Add a Single Annotation
```bash
# Device bounding box
node scripts/icre.mjs add-annotation fixtures/demo_chip/stack.re.json \
  --kind device --label INV_X2 --layer POLY --net OUT_A \
  --x 220 --y 180 --width 120 --height 96 --confidence 0.94 --source daedalus \
  --sync-companion

# Via point
node scripts/icre.mjs add-annotation fixtures/demo_chip/stack.re.json \
  --kind via --label V1_CLK --layer VIA1 --net CLK --x 412 --y 320 --source daedalus

# Wire polyline
node scripts/icre.mjs add-annotation fixtures/demo_chip/stack.re.json \
  --kind wire --label M2_BUS0 --layer M2 --net CLK \
  --points "412,320;620,320;620,512" --source daedalus
```

### 4. Batch-Import AI Detections (U-Net / YOLO / KLayout)
Input `detections.json` may be either:
- a JSON array of annotations: `[{ "kind": "via", "label": "V_01", "x": 100, "y": 200, "confidence": 0.97 }]`
- or `{ "annotations": [...], "nets": [...] }`
- or `{ "detections": [...] }`

```bash
node scripts/icre.mjs import-detections fixtures/demo_chip/stack.re.json \
  --from detections.json \
  --source unet \
  --min-confidence 0.8 \
  --replace-source \
  --sync-companion
```

### 5. Prepare DeepZoom (`.dzi`) Tiles for Large Die Images
Uses Python Pillow to generate a full pyramid (`<layer>_files/<level>/<col>_<row>.<fmt>` + `<layer>.dzi`) and optionally registers/updates the layer inside `stack.re.json`:

```bash
node scripts/icre.mjs prepare-tiles fixtures/demo_chip/M1.png \
  --out fixtures/demo_chip/tiles \
  --layer-id M1 --layer-name "Metal 1" \
  --tile-size 256 --overlap 1 --format png \
  --stack fixtures/demo_chip/stack.re.json
```

## Concurrent Editing Note

The Orca editor uses 3-way merge by element `id` (`editor/model.ts`), so AI agents can safely update `stack.re.json` via `scripts/icre.mjs` while the tab is open in Orca without losing manual edits.
