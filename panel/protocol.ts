// Shared panel <-> worker contract for orca-ic-re-viewer.
export {}

export type StackSummary = {
  /** Workspace-relative POSIX path, e.g. `fixtures/demo_chip/stack.re.json`. */
  path: string
  /** Display name from `stack.re.json`, falling back to the filename. */
  name: string
  layerCount: number
  annotationCount: number
  netCount: number
  width?: number
  height?: number
  isDemo: boolean
}

export type ScanResult = {
  workspaceId: string | null
  workspaceName: string | null
  workspacePath: string | null
  stacks: StackSummary[]
  /** Workspace-relative path to `demo_chip/stack.re.json` if present in the active workspace. */
  demoChipPath: string | null
  /** Whether the plugin bundles a copyable `fixtures/demo_chip` directory. */
  demoAvailable: boolean
  truncated: boolean
}

export type OpenResult = {
  opened: boolean
  path: string
}

export type CreateInput = {
  /** Workspace-relative path ending in `.re.json`. */
  path: string
  /** Optional display name stored inside the generated `stack.re.json`. */
  name?: string
  /** Open the newly created file directly in the custom editor. Default: true. */
  open?: boolean
}

export type CreateResult = {
  path: string
  name: string
  opened: boolean
}

declare module 'orca' {
  interface PluginRequests {
    /** Scans the active workspace for `*.re.json` stack files. */
    'stacks.scan': { output: ScanResult }
    /** Opens a workspace-relative `*.re.json` file in the IC RE Viewer custom editor. */
    'stacks.open': { input: { path: string }; output: OpenResult }
    /** Creates a new `*.re.json` stack skeleton in the active workspace and optionally opens it. */
    'stacks.create': { input: CreateInput; output: CreateResult }
    /** Opens the workspace demo chip stack, copying it from the plugin fixture if needed. */
    'stacks.openDemo': { output: OpenResult }
  }
  interface PluginPanelEvents {
    /** Notifies open panels that the workspace stack list changed. */
    'stacks.changed': ScanResult
  }
}
