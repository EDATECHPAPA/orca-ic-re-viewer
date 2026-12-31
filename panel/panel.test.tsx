import { assert, describe, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { ScanResult } from './protocol'

function sampleScan(overrides: Partial<ScanResult> = {}): ScanResult {
  return {
    workspaceId: 'ws_1',
    workspaceName: 'sevengill',
    workspacePath: '/tmp/sevengill',
    stacks: [
      {
        path: 'fixtures/demo_chip/stack.re.json',
        name: 'Demo Chip',
        layerCount: 4,
        annotationCount: 11,
        netCount: 3,
        width: 1024,
        height: 1024,
        isDemo: true
      }
    ],
    demoChipPath: 'fixtures/demo_chip/stack.re.json',
    demoAvailable: true,
    truncated: false,
    ...overrides
  }
}

describe('IC RE Viewer sidebar panel', () => {
  test('lists workspace stacks and opens selected stack in custom editor', async () => {
    const opened: string[] = []
    const host = mockHost({
      requests: {
        'stacks.scan': () => sampleScan(),
        'stacks.open': ({ path }) => {
          opened.push(path)
          return { opened: true, path }
        }
      }
    })
    const view = await mount(panel, { host })

    assert.ok(view.find({ text: /Demo Chip/ }))
    assert.ok(view.find({ text: 'Open in Editor' }))
    assert.ok(view.find({ text: 'New RE Stack (*.re.json)' }))

    await view.press({ text: 'Open in Editor' })
    assert.deepEqual(opened, ['fixtures/demo_chip/stack.re.json'])
    assert.ok(view.find({ text: /Opened fixtures\/demo_chip\/stack\.re\.json/ }))
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.refusals, [])
    await view.unmount()
  })

  test('creates a new RE stack file and opens it', async () => {
    const created: { path: string; name?: string; open?: boolean }[] = []
    const host = mockHost({
      requests: {
        'stacks.scan': () => sampleScan({ stacks: [], demoChipPath: null }),
        'stacks.create': (input) => {
          created.push(input)
          return { path: input.path, name: input.name ?? 'chip', opened: true }
        }
      }
    })
    const view = await mount(panel, { host })

    assert.ok(view.find({ label: 'No *.re.json stacks found' }))
    await view.press({ text: 'New RE Stack (*.re.json)' })
    await view.type({ label: 'File path' }, 'my_chip.re.json', { replace: true })
    await view.type({ label: 'Stack name (optional)' }, 'My Chip', { replace: true })
    await view.press({ text: 'Create & Open' })

    assert.deepEqual(created, [
      { path: 'my_chip.re.json', name: 'My Chip', open: true }
    ])
    assert.ok(view.find({ text: /Created and opened my_chip\.re\.json/ }))
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.refusals, [])
    await view.unmount()
  })

  test('opens demo chip fixture via quick action', async () => {
    let demoOpened = false
    const host = mockHost({
      requests: {
        'stacks.scan': () => sampleScan({ stacks: [], demoChipPath: null, demoAvailable: true }),
        'stacks.openDemo': () => {
          demoOpened = true
          return { opened: true, path: 'demo_chip/stack.re.json' }
        }
      }
    })
    const view = await mount(panel, { host })

    await view.press({ text: 'Demo Chip' })
    assert.equal(demoOpened, true)
    assert.ok(view.find({ text: /Opened demo_chip\/stack\.re\.json/ }))
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.refusals, [])
    await view.unmount()
  })

  test('shows empty state when no workspace is focused', async () => {
    const host = mockHost({
      requests: {
        'stacks.scan': () =>
          sampleScan({
            workspaceId: null,
            workspaceName: null,
            workspacePath: null,
            stacks: [],
            demoChipPath: null
          })
      }
    })
    const view = await mount(panel, { host })
    assert.ok(view.find({ label: 'No active workspace' }))
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.refusals, [])
    await view.unmount()
  })
})
