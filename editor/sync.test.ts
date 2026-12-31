import { assert, describe, mockEditorHost, test } from 'orca/testing'
import { extractInlineDziMeta, toWgpuLayerMeta } from './gpu'
import {
  annotationBBox,
  annotationsForNet,
  canonicalJson,
  effectiveLayers,
  layerSourcesSignature,
  measureDistance,
  mergeById,
  mergeStackJson,
  netBBox,
  parseStack,
  serializeStack
} from './model'
import { start } from './sync'
import { EditorState } from './state'
import type { StackDoc } from './types'

function sampleStack(): StackDoc {
  return {
    schemaVersion: '1.0',
    name: 'Test Chip',
    width: 1024,
    height: 1024,
    pixelSizeUm: 0.05,
    layers: [
      { id: 'POLY', name: 'POLY', type: 'image', src: 'POLY.png', visible: true, opacity: 1, zIndex: 0 },
      { id: 'M1', name: 'M1', type: 'image', src: 'M1.png', visible: true, opacity: 0.8, zIndex: 1 }
    ],
    annotations: [
      { id: 'dev_1', kind: 'device', label: 'INV_1', layerId: 'POLY', net: 'CLK', x: 100, y: 200, width: 80, height: 60 },
      { id: 'via_1', kind: 'via', label: 'V1_0', layerId: 'VIA1', net: 'CLK', x: 140, y: 230 }
    ],
    nets: [
      { id: 'net_clk', name: 'CLK', kind: 'clock', annotationIds: ['dev_1', 'via_1'] }
    ]
  }
}

describe('orca-ic-re-viewer model & sync', () => {
  test('parses and serializes stack.re.json cleanly', () => {
    const raw = serializeStack(sampleStack())
    const parsed = parseStack(raw)
    assert.equal(parsed.schemaVersion, '1.0')
    assert.equal(parsed.layers.length, 2)
    assert.equal(parsed.annotations.length, 2)
    assert.equal(parsed.nets.length, 1)
    assert.equal(parsed.pixelSizeUm, 0.05)
  })

  test('computes ruler distance in pixels and micrometers', () => {
    const d = measureDistance({ x: 0, y: 0 }, { x: 30, y: 40 }, 0.05)
    assert.equal(d.px, 50)
    assert.equal(d.um, 2.5)
    assert.equal(d.dxPx, 30)
    assert.equal(d.dyPx, 40)
  })

  test('computes annotation and net bounding boxes for cross-probe zoom', () => {
    const stack = sampleStack()
    const devBox = annotationBBox(stack.annotations[0])
    assert.deepEqual(devBox, { x: 100, y: 200, width: 80, height: 60 })

    const members = annotationsForNet(stack.nets[0], stack.annotations)
    assert.equal(members.length, 2)

    const nBox = netBBox(stack.nets[0], stack.annotations)
    assert.ok(nBox)
    assert.equal(nBox!.x, 100)
    assert.equal(nBox!.y, 200)
    assert.equal(nBox!.width, 80)
    assert.equal(nBox!.height, 60)
  })

  test('handles Solo mode and zIndex layer ordering', () => {
    const stack = sampleStack()
    const solo = effectiveLayers(stack.layers, 'M1')
    assert.equal(solo[0].id, 'POLY')
    assert.equal(solo[0].visible, false)
    assert.equal(solo[1].id, 'M1')
    assert.equal(solo[1].visible, true)
  })

  test('3-way merges annotations by id without dropping concurrent AI bot writes', () => {
    const base = [{ id: 'a', label: 'old' }]
    const outside = [
      { id: 'a', label: 'old' },
      { id: 'ai_1', label: 'AI_VIA' }
    ]
    const mine = [
      { id: 'a', label: 'manual_edit' },
      { id: 'u_1', label: 'USER_BOX' }
    ]
    const merged = mergeById(base, outside, mine)
    assert.equal(merged.length, 3)
    assert.equal(merged.find((x) => x.id === 'a')?.label, 'manual_edit')
    assert.equal(merged.find((x) => x.id === 'ai_1')?.label, 'AI_VIA')
    assert.equal(merged.find((x) => x.id === 'u_1')?.label, 'USER_BOX')
  })

  test('merges an outside write from an AI bot while an editor edit waits', async () => {
    const baseDoc = sampleStack()
    const baseText = serializeStack(baseDoc)
    const host = mockEditorHost({ text: baseText })
    const doc = await start()

    const mineDoc = sampleStack()
    mineDoc.annotations.push({
      id: 'user_via',
      kind: 'via',
      label: 'MANUAL_VIA',
      x: 500,
      y: 500
    })
    doc.change(serializeStack(mineDoc))

    const botDoc = sampleStack()
    botDoc.annotations.push({
      id: 'bot_via',
      kind: 'via',
      label: 'BOT_VIA',
      source: 'daedalus',
      x: 600,
      y: 600
    })
    host.replace(serializeStack(botDoc))
    await host.flush()

    const finalDoc = parseStack(host.text ?? '')
    const ids = finalDoc.annotations.map((a) => a.id).sort()
    assert.deepEqual(ids, ['bot_via', 'dev_1', 'user_via', 'via_1'])

    doc.dispose()
    host.dispose()
  })

  test('mergeStackJson keeps metadata changes from whichever side modified them', () => {
    const base = serializeStack(sampleStack())
    const outsideDoc = sampleStack()
    outsideDoc.pixelSizeUm = 0.04
    const mineDoc = sampleStack()
    mineDoc.name = 'Renamed Chip'
    const merged = parseStack(mergeStackJson(base, serializeStack(outsideDoc), serializeStack(mineDoc)))
    assert.equal(merged.pixelSizeUm, 0.04)
    assert.equal(merged.name, 'Renamed Chip')
  })

  test('maps stack layers to wgpu layer metadata and extracts inline DZI descriptors', () => {
    const stack = sampleStack()
    const metas = toWgpuLayerMeta(stack.layers)
    assert.equal(metas.length, 2)
    assert.equal(metas[0].id, 'POLY')
    assert.equal(metas[0].layerType, 'image')
    assert.equal(metas[1].opacity, 0.8)
    assert.equal(metas[1].blendMode, 'normal')

    const dzi = extractInlineDziMeta({
      Image: {
        TileSize: 256,
        Overlap: 1,
        Format: 'png',
        Url: 'tiles/M1_files/',
        Size: { Width: 4096, Height: 2048 }
      }
    })
    assert.deepEqual(dzi, {
      width: 4096,
      height: 2048,
      tileSize: 256,
      overlap: 1,
      format: 'png',
      tilesUrl: 'tiles/M1_files'
    })
  })

  test('canonicalJson ignores key order and undefined properties', () => {
    const a = { b: 1, a: { y: 2, x: 3 }, c: undefined }
    const b = { a: { x: 3, y: 2 }, b: 1 }
    assert.equal(canonicalJson(a), canonicalJson(b))
  })

  test('layerSourcesSignature ignores visual-only opacity/visibility/tint changes', () => {
    const base = sampleStack().layers
    const tweaked = base.map((l) => ({
      ...l,
      opacity: l.opacity === 1 ? 0.25 : 0.99,
      visible: !l.visible,
      tint: '#ff0000'
    }))
    assert.equal(layerSourcesSignature(base), layerSourcesSignature(tweaked))

    const changedSrc = base.map((l, i) => (i === 0 ? { ...l, src: 'POLY_v2.png' } : l))
    assert.notEqual(layerSourcesSignature(base), layerSourcesSignature(changedSrc))
  })

  test('view state changes (opacity, visibility, tint, solo) never trigger session.change while Save and annotation edits do', async () => {
    const baseText = serializeStack(sampleStack())
    const changes: string[] = []
    let flushes = 0
    const mockSession = {
      value: baseText,
      readOnly: false,
      change(text: string) {
        changes.push(text)
      },
      async flush() {
        flushes++
      }
    }

    const state = new EditorState(mockSession)

    // Pure view state interactions MUST NOT call session.change
    state.setLayerOpacity('M1', 0.35)
    state.setLayerOpacity('M1', 0.42)
    state.setLayerVisible('POLY', false)
    state.setLayerTint('M1', '#ff5500')
    state.toggleSoloLayer('M1')
    state.clearSoloLayer()

    assert.equal(changes.length, 0)
    assert.equal(state.viewDirty, true)
    assert.equal(state.getLayerView(state.doc.layers[1]).opacity, 0.42)
    assert.equal(state.getLayerView(state.doc.layers[0]).visible, false)
    assert.equal(state.getLayerView(state.doc.layers[1]).tint, '#ff5500')
    // Underlying doc remains untouched until explicit Save or structural edit
    assert.equal(state.doc.layers[1].opacity, 0.8)
    assert.equal(state.doc.layers[0].visible, true)

    // Explicit Save persists current view state into stack and calls session.change + flush
    await state.flushSave()
    assert.equal(changes.length, 1)
    assert.equal(flushes, 1)
    assert.equal(state.viewDirty, false)
    const savedDoc = parseStack(changes[0])
    assert.equal(savedDoc.layers.find((l) => l.id === 'M1')?.opacity, 0.42)
    assert.equal(savedDoc.layers.find((l) => l.id === 'POLY')?.visible, false)
    assert.equal(savedDoc.layers.find((l) => l.id === 'M1')?.tint, '#ff5500')

    // Another view tweak followed by annotation edit persists both together
    state.setLayerOpacity('POLY', 0.5)
    assert.equal(changes.length, 1)

    state.mutateDoc((doc) => {
      doc.annotations.push({
        id: 'dev_2',
        kind: 'device',
        label: 'NAND_1',
        x: 300,
        y: 400,
        width: 50,
        height: 40
      })
    })
    assert.equal(changes.length, 2)
    const editedDoc = parseStack(changes[1])
    assert.equal(editedDoc.annotations.length, 3)
    assert.equal(editedDoc.layers.find((l) => l.id === 'POLY')?.opacity, 0.5)
  })
})
