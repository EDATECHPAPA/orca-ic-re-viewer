import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'

const REPO_ROOT = path.resolve(import.meta.dirname, '..')
const CLI = path.join(REPO_ROOT, 'scripts', 'icre.mjs')
const FIXTURE_DIR = path.join(REPO_ROOT, 'fixtures', 'demo_chip')

function runCli(...args) {
  const out = execFileSync(process.execPath, [CLI, ...args], { encoding: 'utf8' })
  return JSON.parse(out)
}

function makeTempFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'icre-test-'))
  for (const name of ['POLY.png', 'M1.png', 'VIA1.png', 'M2.png', 'stack.re.json', 'annotations.json']) {
    fs.copyFileSync(path.join(FIXTURE_DIR, name), path.join(dir, name))
  }
  return dir
}

describe('icre.mjs AI CLI', () => {
  test('validates demo_chip stack.re.json and annotations.json', () => {
    const stackRes = runCli('validate', path.join(FIXTURE_DIR, 'stack.re.json'))
    assert.equal(stackRes.valid, true)
    assert.equal(stackRes.kind, 'stack')

    const annRes = runCli('validate', path.join(FIXTURE_DIR, 'annotations.json'))
    assert.equal(annRes.valid, true)
    assert.equal(annRes.kind, 'annotations')
  })

  test('produces compact JSON summary for demo_chip', () => {
    const sum = runCli('summary', path.join(FIXTURE_DIR, 'stack.re.json'))
    assert.equal(sum.stats.layerCount, 4)
    assert.equal(sum.stats.annotationCount, 11)
    assert.equal(sum.stats.netCount, 3)
    assert.equal(sum.dimensions.widthPx, 1024)
    assert.equal(sum.dimensions.pixelSizeUm, 0.05)
    assert.equal(sum.dimensions.widthUm, 51.2)
  })

  test('add-annotation appends a wire and syncs companion annotations.json', () => {
    const dir = makeTempFixture()
    try {
      const stackPath = path.join(dir, 'stack.re.json')
      const res = runCli(
        'add-annotation',
        stackPath,
        '--kind', 'wire',
        '--label', 'M2_TEST_BUS',
        '--layer', 'M2',
        '--net', 'BUS_X',
        '--points', '100,100;250,100;250,300',
        '--source', 'daedalus',
        '--sync-companion'
      )
      assert.equal(res.ok, true)
      assert.equal(res.annotation.kind, 'wire')
      assert.equal(res.annotation.points.length, 3)

      const updated = JSON.parse(fs.readFileSync(stackPath, 'utf8'))
      assert.equal(updated.annotations.length, 12)
      assert.ok(updated.nets.some((n) => n.name === 'BUS_X'))

      const companion = JSON.parse(fs.readFileSync(path.join(dir, 'annotations.json'), 'utf8'))
      assert.equal(companion.annotations.length, 12)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test('import-detections filters by confidence and imports batch', () => {
    const dir = makeTempFixture()
    try {
      const stackPath = path.join(dir, 'stack.re.json')
      const detPath = path.join(dir, 'detections.json')
      fs.writeFileSync(
        detPath,
        JSON.stringify({
          detections: [
            { id: 'ai_high', kind: 'via', label: 'V_AI_HI', layerId: 'VIA1', net: 'CLK', x: 300, y: 300, confidence: 0.95 },
            { id: 'ai_low', kind: 'via', label: 'V_AI_LO', layerId: 'VIA1', x: 350, y: 350, confidence: 0.42 }
          ]
        })
      )
      const res = runCli(
        'import-detections',
        stackPath,
        '--from', detPath,
        '--source', 'unet',
        '--min-confidence', '0.8',
        '--sync-companion'
      )
      assert.equal(res.ok, true)
      assert.equal(res.imported, 1)
      assert.equal(res.skipped, 1)
      assert.equal(res.totalAnnotations, 12)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test('prepare-tiles builds a DeepZoom .dzi pyramid and updates stack.re.json', () => {
    const dir = makeTempFixture()
    try {
      const outDir = path.join(dir, 'tiles')
      const stackPath = path.join(dir, 'stack.re.json')
      const res = runCli(
        'prepare-tiles',
        path.join(dir, 'M1.png'),
        '--out', outDir,
        '--layer-id', 'M1',
        '--tile-size', '256',
        '--stack', stackPath
      )
      assert.equal(res.ok, true)
      assert.ok(fs.existsSync(res.dzi))
      assert.ok(res.tiles > 0)
      const dziXml = fs.readFileSync(res.dzi, 'utf8')
      assert.match(dziXml, /Width="1024"/)
      assert.match(dziXml, /Height="1024"/)

      const stack = JSON.parse(fs.readFileSync(stackPath, 'utf8'))
      const m1 = stack.layers.find((l) => l.id === 'M1')
      assert.equal(m1.type, 'dzi')
      assert.equal(m1.src, 'tiles/M1.dzi')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
