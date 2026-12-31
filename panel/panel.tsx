// Right-sidebar panel for IC RE Viewer.
// Lists *.re.json stacks in the active workspace, creates new stack files,
// and opens them directly in the Rust/WASM custom editor.
import {
  atom,
  Badge,
  Button,
  Callout,
  Card,
  Code,
  EmptyState,
  Heading,
  IconButton,
  Input,
  List,
  ListItem,
  plugin,
  read,
  Row,
  Separator,
  set,
  Spinner,
  Stack,
  Text,
  type PanelContext
} from 'orca'
import type { ScanResult, StackSummary } from './protocol'

type Feedback = { tone: 'success' | 'danger' | 'neutral'; message: string } | null

const scanState = atom<ScanResult | null>(null)
const loading = atom<boolean>(false)
const busy = atom<boolean>(false)
const selectedPath = atom<string | null>(null)
const showCreate = atom<boolean>(false)
const newPath = atom<string>('stack.re.json')
const newName = atom<string>('')
const feedback = atom<Feedback>(null)

function errorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message
  }
  return String(err)
}

function applyScan(result: ScanResult): void {
  set(scanState, result)
  const current = read(selectedPath)
  if (current && result.stacks.some((s) => s.path === current)) {
    return
  }
  set(selectedPath, result.demoChipPath ?? result.stacks[0]?.path ?? null)
}

async function refresh(): Promise<void> {
  set(loading, true)
  set(feedback, null)
  try {
    const result = await plugin.request('stacks.scan')
    applyScan(result)
  } catch (err) {
    set(feedback, { tone: 'danger', message: errorMessage(err) })
  } finally {
    set(loading, false)
  }
}

async function openSelected(targetPath?: string): Promise<void> {
  const pathToOpen = targetPath ?? read(selectedPath)
  if (!pathToOpen) {
    set(feedback, { tone: 'neutral', message: 'Select a *.re.json stack file first.' })
    return
  }
  set(busy, true)
  set(feedback, null)
  try {
    const res = await plugin.request('stacks.open', { path: pathToOpen })
    set(selectedPath, res.path)
    set(feedback, { tone: 'success', message: `Opened ${res.path}` })
  } catch (err) {
    set(feedback, { tone: 'danger', message: errorMessage(err) })
  } finally {
    set(busy, false)
  }
}

async function openDemo(): Promise<void> {
  set(busy, true)
  set(feedback, null)
  try {
    const res = await plugin.request('stacks.openDemo')
    set(selectedPath, res.path)
    set(feedback, { tone: 'success', message: `Opened ${res.path}` })
  } catch (err) {
    set(feedback, { tone: 'danger', message: errorMessage(err) })
  } finally {
    set(busy, false)
  }
}

async function createStack(): Promise<void> {
  const target = read(newPath).trim()
  const label = read(newName).trim()
  if (!target) {
    set(feedback, { tone: 'danger', message: 'Enter a stack filename (for example stack.re.json).' })
    return
  }
  set(busy, true)
  set(feedback, null)
  try {
    const res = await plugin.request('stacks.create', {
      path: target,
      name: label || undefined,
      open: true
    })
    set(selectedPath, res.path)
    set(showCreate, false)
    set(newName, '')
    set(feedback, { tone: 'success', message: `Created and opened ${res.path}` })
  } catch (err) {
    set(feedback, { tone: 'danger', message: errorMessage(err) })
  } finally {
    set(busy, false)
  }
}

function stackDescription(item: StackSummary): string {
  const dims = item.width && item.height ? `${item.width}x${item.height}` : null
  const parts = [
    item.path,
    `${item.layerCount} layers`,
    `${item.annotationCount} ann`,
    `${item.netCount} nets`
  ]
  if (dims) parts.push(dims)
  return parts.join(' · ')
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('stacks.changed', (updated) => {
      applyScan(updated)
    })
  )
  void refresh()
}

export default function Panel() {
  const data = read(scanState)
  const isLoading = read(loading)
  const isBusy = read(busy)
  const current = read(selectedPath)
  const creating = read(showCreate)
  const notice = read(feedback)

  const hasWorkspace = Boolean(data?.workspaceId)
  const stacks = data?.stacks ?? []
  const canOpen = hasWorkspace && Boolean(current) && !isBusy

  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Row gap="xs" align="center">
          <Heading level={2}>IC RE Viewer</Heading>
          {hasWorkspace && <Badge tone="accent">{stacks.length}</Badge>}
        </Row>
        <IconButton
          icon="refresh"
          label="Rescan workspace for *.re.json files"
          size="sm"
          variant="ghost"
          disabled={isLoading || isBusy}
          onPress={refresh}
        />
      </Row>

      {hasWorkspace && data?.workspaceName && (
        <Row gap="xs" align="center">
          <Text size="xs" muted truncate>
            Workspace: {data.workspaceName}
          </Text>
        </Row>
      )}

      <Stack gap="xs" align="stretch">
        <Button
          icon="open-external"
          tone="accent"
          disabled={!canOpen}
          onPress={() => openSelected()}
        >
          Open in Editor
        </Button>
        <Row gap="xs">
          <Button
            icon="add"
            variant="outline"
            disabled={!hasWorkspace || isBusy}
            onPress={() => {
              set(feedback, null)
              set(showCreate, !creating)
            }}
          >
            New RE Stack (*.re.json)
          </Button>
          {(data?.demoChipPath || data?.demoAvailable) && (
            <Button
              icon="layers"
              variant="ghost"
              disabled={!hasWorkspace || isBusy}
              onPress={openDemo}
            >
              Demo Chip
            </Button>
          )}
        </Row>
      </Stack>

      {creating && (
        <Card title="New RE Stack" description="Creates a schema v1.0 *.re.json file and opens it.">
          <Stack gap="sm">
            <Input
              label="File path"
              placeholder="stack.re.json"
              value={read(newPath)}
              disabled={isBusy}
              onChange={(value) => set(newPath, value)}
              onSubmit={createStack}
            />
            <Input
              label="Stack name (optional)"
              placeholder="e.g. MCU Metal Stack"
              value={read(newName)}
              disabled={isBusy}
              onChange={(value) => set(newName, value)}
              onSubmit={createStack}
            />
            <Row gap="xs" justify="end">
              <Button variant="ghost" disabled={isBusy} onPress={() => set(showCreate, false)}>
                Cancel
              </Button>
              <Button tone="accent" disabled={isBusy} onPress={createStack}>
                Create &amp; Open
              </Button>
            </Row>
          </Stack>
        </Card>
      )}

      {notice && (
        <Callout tone={notice.tone === 'neutral' ? 'neutral' : notice.tone}>
          {notice.message}
        </Callout>
      )}

      <Separator />

      {isLoading && !data ? (
        <Row gap="xs" align="center">
          <Spinner label="Scanning workspace" />
          <Text size="sm" muted>
            Scanning for *.re.json files...
          </Text>
        </Row>
      ) : !hasWorkspace ? (
        <EmptyState
          icon="folder"
          title="No active workspace"
          description="Focus a project workspace in Orca to browse or create *.re.json stack files."
        />
      ) : stacks.length === 0 ? (
        <EmptyState
          icon="layers"
          title="No *.re.json stacks found"
          description="Create a new RE stack file or open the demo chip fixture to launch the viewer."
        />
      ) : (
        <Stack gap="xs">
          <Text size="xs" weight="medium" muted>
            Stacks in Workspace
          </Text>
          <List label="RE stack files">
            {stacks.map((item) => (
              <ListItem
                key={item.path}
                icon={item.isDemo ? 'layers' : 'file'}
                title={item.name}
                description={stackDescription(item)}
                current={current === item.path}
                onPress={() => {
                  set(selectedPath, item.path)
                  void openSelected(item.path)
                }}
              />
            ))}
          </List>
          {data?.truncated && (
            <Text size="xs" muted>
              Showing first {stacks.length} stack files.
            </Text>
          )}
        </Stack>
      )}

      <Separator />

      <Card title="Quick Start">
        <Stack gap="xs">
          <Text size="xs" muted>
            Click any <Code>*.re.json</Code> file above to open it in the Rust/WASM multi-layer viewer.
          </Text>
          <Text size="xs" muted>
            Keys: <Code>V</Code> Pan · <Code>B</Code> Box · <Code>P</Code> Via · <Code>W</Code> Wire · <Code>K</Code> Ruler · <Code>S</Code> Solo
          </Text>
        </Stack>
      </Card>
    </Stack>
  )
}
