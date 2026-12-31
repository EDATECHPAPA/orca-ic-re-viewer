// Scenarios rendered by `orca plugin check .`.
import { defineCheck } from 'orca/testing'

export default defineCheck({
  noWorkspace: {
    results: {
      'workspace.readContext': null,
      'workspace.list': { workspaces: [], truncated: false }
    }
  },
  withDemoStack: {
    results: {
      'workspace.readContext': {
        workspaceId: 'ws_demo',
        branch: 'main',
        displayName: 'demo',
        terminals: []
      },
      'workspace.list': {
        workspaces: [
          {
            id: 'ws_demo',
            kind: 'worktree',
            name: 'demo',
            path: '.',
            branch: 'main',
            hostId: 'local'
          }
        ],
        truncated: false
      }
    }
  }
})
