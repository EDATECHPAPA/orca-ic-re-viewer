// Trusted worker for the IC RE Viewer sidebar panel.
// Scans the active workspace for *.re.json files, creates new stack skeletons,
// and opens stack files directly in the IC RE Viewer custom editor.
import type { Dirent } from 'node:fs'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { OrcaWorkerApi } from 'orca/worker'
import type { CreateResult, ScanResult, StackSummary } from './protocol'

const SKIP_DIRS = new Set([
  '.git',
  '.orca',
  'node_modules',
  'target',
  'dist',
  'build',
  '.next',
  '.cache',
  '__pycache__',
  '.venv',
  'venv'
])

const MAX_DEPTH = 6
const MAX_STACKS = 200
const DEMO_REL_CANDIDATES = [
  'fixtures/demo_chip/stack.re.json',
  'demo_chip/stack.re.json'
]

type ActiveWorkspace = {
  id: string
  name: string
  path: string
}

function codedError(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string }
  err.code = code
  return err
}

function toPosix(relPath: string): string {
  return relPath.split(path.sep).join('/')
}

function isInsideRoot(root: string, candidate: string): boolean {
  const resolvedRoot = path.resolve(root)
  const resolvedCandidate = path.resolve(candidate)
  if (resolvedCandidate === resolvedRoot) return false
  return resolvedCandidate.startsWith(resolvedRoot + path.sep)
}

function normalizeStackRelPath(raw: string): string {
  const trimmed = raw.trim().replace(/\\/g, '/')
  if (!trimmed) {
    throw codedError('invalid_params', 'Please enter a file path ending in .re.json.')
  }
  const withExt = trimmed.endsWith('.re.json') ? trimmed : `${trimmed}.re.json`
  const cleaned = withExt.replace(/^\/+/, '')
  if (cleaned.includes('..')) {
    throw codedError('invalid_params', 'Path must stay inside the active workspace.')
  }
  return cleaned
}

function pluginDemoDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url))
  return path.resolve(here, '..', 'fixtures', 'demo_chip')
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.access(target)
    return true
  } catch {
    return false
  }
}

async function resolveActiveWorkspace(orca: OrcaWorkerApi): Promise<ActiveWorkspace | null> {
  const context = await orca.host.call('workspace.readContext')
  if (!context) return null

  const { workspaces } = await orca.host.call('workspace.list')
  if (!workspaces.length) return null

  const matched =
    (context.workspaceId ? workspaces.find((w) => w.id === context.workspaceId) : undefined) ??
    workspaces.find((w) => w.name === context.displayName && (!context.branch || w.branch === context.branch)) ??
    workspaces.find((w) => w.name === context.displayName)

  if (!matched) return null
  return {
    id: matched.id,
    name: matched.name,
    path: matched.path
  }
}

async function readStackSummary(root: string, absPath: string): Promise<StackSummary> {
  const relPath = toPosix(path.relative(root, absPath))
  const fallbackName = path.basename(absPath)
  const isDemo = relPath.endsWith('demo_chip/stack.re.json')

  try {
    const raw = await fs.readFile(absPath, 'utf8')
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return {
      path: relPath,
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name : fallbackName,
      layerCount: Array.isArray(parsed.layers) ? parsed.layers.length : 0,
      annotationCount: Array.isArray(parsed.annotations) ? parsed.annotations.length : 0,
      netCount: Array.isArray(parsed.nets) ? parsed.nets.length : 0,
      width: typeof parsed.width === 'number' ? parsed.width : undefined,
      height: typeof parsed.height === 'number' ? parsed.height : undefined,
      isDemo
    }
  } catch {
    return {
      path: relPath,
      name: fallbackName,
      layerCount: 0,
      annotationCount: 0,
      netCount: 0,
      isDemo
    }
  }
}

async function scanWorkspace(orca: OrcaWorkerApi): Promise<ScanResult> {
  const demoAvailable = await exists(path.join(pluginDemoDir(), 'stack.re.json'))
  const ws = await resolveActiveWorkspace(orca)
  if (!ws) {
    return {
      workspaceId: null,
      workspaceName: null,
      workspacePath: null,
      stacks: [],
      demoChipPath: null,
      demoAvailable,
      truncated: false
    }
  }

  const found: string[] = []
  let truncated = false

  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > MAX_DEPTH || found.length >= MAX_STACKS) {
      if (found.length >= MAX_STACKS) truncated = true
      return
    }
    let entries: Dirent[]
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (found.length >= MAX_STACKS) {
        truncated = true
        return
      }
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        await walk(path.join(dir, entry.name), depth + 1)
      } else if (entry.isFile() && entry.name.endsWith('.re.json')) {
        found.push(path.join(dir, entry.name))
      }
    }
  }

  await walk(ws.path, 0)

  const stacks: StackSummary[] = []
  for (const absPath of found) {
    stacks.push(await readStackSummary(ws.path, absPath))
  }

  const demoChipPath =
    DEMO_REL_CANDIDATES.find((candidate) => stacks.some((s) => s.path === candidate)) ??
    stacks.find((s) => s.isDemo)?.path ??
    null

  return {
    workspaceId: ws.id,
    workspaceName: ws.name,
    workspacePath: ws.path,
    stacks,
    demoChipPath,
    demoAvailable,
    truncated
  }
}

function buildStarterStack(name: string): Record<string, unknown> {
  return {
    schemaVersion: '1.0',
    name,
    description: 'IC reverse-engineering multi-layer stack created from the IC RE Viewer panel.',
    width: 1024,
    height: 1024,
    pixelSizeUm: 0.05,
    layers: [
      {
        id: 'M1',
        name: 'M1 (Metal 1)',
        type: 'image',
        src: 'M1.png',
        visible: true,
        opacity: 1,
        zIndex: 0,
        offsetX: 0,
        offsetY: 0,
        scale: 1
      }
    ],
    annotations: [],
    nets: []
  }
}

async function copyDemoFixtureIntoWorkspace(wsPath: string): Promise<string> {
  const sourceDir = pluginDemoDir()
  const destDir = path.join(wsPath, 'demo_chip')
  const destStack = path.join(destDir, 'stack.re.json')

  if (await exists(destStack)) {
    return 'demo_chip/stack.re.json'
  }

  await fs.mkdir(destDir, { recursive: true })
  if (await exists(path.join(sourceDir, 'stack.re.json'))) {
    const entries = await fs.readdir(sourceDir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isFile()) continue
      if (entry.name.endsWith('.png') || entry.name.endsWith('.json')) {
        await fs.copyFile(path.join(sourceDir, entry.name), path.join(destDir, entry.name))
      }
    }
    return 'demo_chip/stack.re.json'
  }

  await fs.writeFile(
    destStack,
    JSON.stringify(buildStarterStack('Demo Chip'), null, 2) + '\n',
    'utf8'
  )
  return 'demo_chip/stack.re.json'
}

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('stacks.scan', async () => {
    return scanWorkspace(orca)
  })

  orca.panels.handle('stacks.open', async ({ path: relInput }) => {
    const ws = await resolveActiveWorkspace(orca)
    if (!ws) {
      throw codedError('unavailable', 'No active workspace is focused.')
    }
    const relPath = normalizeStackRelPath(relInput)
    const absPath = path.resolve(ws.path, relPath)
    if (!isInsideRoot(ws.path, absPath)) {
      throw codedError('invalid_params', 'Path must stay inside the active workspace.')
    }
    if (!(await exists(absPath))) {
      throw codedError('unavailable', `File not found: ${relPath}`)
    }
    await orca.host.call('editor.open', { workspaceId: ws.id, path: relPath })
    return { opened: true, path: relPath }
  })

  orca.panels.handle('stacks.create', async ({ path: relInput, name, open = true }): Promise<CreateResult> => {
    const ws = await resolveActiveWorkspace(orca)
    if (!ws) {
      throw codedError('unavailable', 'No active workspace is focused.')
    }
    const relPath = normalizeStackRelPath(relInput)
    const absPath = path.resolve(ws.path, relPath)
    if (!isInsideRoot(ws.path, absPath)) {
      throw codedError('invalid_params', 'Path must stay inside the active workspace.')
    }
    if (await exists(absPath)) {
      throw codedError('conflict', `File already exists: ${relPath}`)
    }

    const displayName =
      typeof name === 'string' && name.trim()
        ? name.trim()
        : path.basename(relPath, '.re.json') || 'New RE Stack'

    await fs.mkdir(path.dirname(absPath), { recursive: true })
    await fs.writeFile(
      absPath,
      JSON.stringify(buildStarterStack(displayName), null, 2) + '\n',
      'utf8'
    )

    let opened = false
    if (open) {
      await orca.host.call('editor.open', { workspaceId: ws.id, path: relPath })
      opened = true
    }

    const updated = await scanWorkspace(orca)
    orca.panels.post('stacks.changed', updated)

    return { path: relPath, name: displayName, opened }
  })

  orca.panels.handle('stacks.openDemo', async () => {
    const ws = await resolveActiveWorkspace(orca)
    if (!ws) {
      throw codedError('unavailable', 'No active workspace is focused.')
    }

    let targetRel: string | null = null
    for (const candidate of DEMO_REL_CANDIDATES) {
      if (await exists(path.join(ws.path, candidate))) {
        targetRel = candidate
        break
      }
    }

    if (!targetRel) {
      targetRel = await copyDemoFixtureIntoWorkspace(ws.path)
      const updated = await scanWorkspace(orca)
      orca.panels.post('stacks.changed', updated)
    }

    await orca.host.call('editor.open', { workspaceId: ws.id, path: targetRel })
    return { opened: true, path: targetRel }
  })
}
