import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { assert, describe, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

async function withTempWorkspace(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ic-re-panel-test-'))
  try {
    await fn(dir)
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
}

function workspaceHost(wsPath: string) {
  return mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'ws_test',
        branch: 'main',
        displayName: 'test-ws',
        terminals: []
      },
      'workspace.list': {
        workspaces: [
          {
            id: 'ws_test',
            kind: 'worktree',
            name: 'test-ws',
            path: wsPath,
            branch: 'main',
            hostId: 'local'
          }
        ],
        truncated: false
      },
      'editor.open': { opened: true }
    }
  })
}

describe('IC RE Viewer worker', () => {
  test('scans *.re.json files, creates a new stack, and opens files in the editor', async () => {
    await withTempWorkspace(async (dir) => {
      const host = workspaceHost(dir)
      const worker = await mountWorker(main, { host })

      const initial = await worker.request('stacks.scan')
      assert.equal(initial.workspaceId, 'ws_test')
      assert.equal(initial.stacks.length, 0)

      const created = await worker.request('stacks.create', {
        path: 'blocks/alu',
        name: 'ALU Block',
        open: true
      })
      assert.equal(created.path, 'blocks/alu.re.json')
      assert.equal(created.name, 'ALU Block')
      assert.equal(created.opened, true)

      const raw = await fs.readFile(path.join(dir, 'blocks/alu.re.json'), 'utf8')
      const parsed = JSON.parse(raw) as { schemaVersion: string; name: string; layers: unknown[] }
      assert.equal(parsed.schemaVersion, '1.0')
      assert.equal(parsed.name, 'ALU Block')
      assert.equal(parsed.layers.length, 1)

      const afterScan = await worker.request('stacks.scan')
      assert.equal(afterScan.stacks.length, 1)
      assert.equal(afterScan.stacks[0].path, 'blocks/alu.re.json')
      assert.equal(afterScan.stacks[0].name, 'ALU Block')
      assert.equal(afterScan.stacks[0].layerCount, 1)

      const reopened = await worker.request('stacks.open', { path: 'blocks/alu.re.json' })
      assert.deepEqual(reopened, { opened: true, path: 'blocks/alu.re.json' })

      assert.equal(host.callsOf('editor.open').length, 2)
      assert.equal(worker.posts.length, 1)
      assert.equal(worker.posts[0].event, 'stacks.changed')
      assert.deepEqual(worker.refusals, [])

      await worker.deactivate()
    })
  })

  test('rejects path traversal and duplicate stack creation', async () => {
    await withTempWorkspace(async (dir) => {
      const host = workspaceHost(dir)
      const worker = await mountWorker(main, { host })

      await assert.rejects(
        () => worker.request('stacks.create', { path: '../escape.re.json' }),
        /inside the active workspace/
      )

      await worker.request('stacks.create', { path: 'dup.re.json', open: false })
      await assert.rejects(
        () => worker.request('stacks.create', { path: 'dup.re.json', open: false }),
        /already exists/
      )

      await worker.deactivate()
    })
  })
})
