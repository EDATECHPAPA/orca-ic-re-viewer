import { CanvasView } from './canvas-view'
import { LayersPanel } from './layers-panel'
import { formatCoord, layerSourcesSignature, toAnnotationsFile } from './model'
import { ViewportOverlay } from './overlay'
import { RightPanel } from './right-panel'
import { EditorState, createFrameScheduler, el } from './state'
import { EDITOR_CSS } from './styles'
import { start } from './sync'
import type { LayerDef, ToolMode } from './types'

function injectStyles(): void {
  const style = document.createElement('style')
  style.textContent = EDITOR_CSS
  document.head.append(style)
}

async function run(): Promise<void> {
  injectStyles()

  const session = await start()
  const root = el('div', 'icre-root')

  // Status bar (built early so EditorState can report messages)
  const statusbar = el('footer', 'icre-statusbar')
  const [sbCoord, sbZoom, sbRuler, sbBackend, sbMsg] = [
    el('span'), el('span'), el('span'), el('span'), el('span', 'right')
  ]
  statusbar.append(sbCoord, sbZoom, sbRuler, sbBackend, sbMsg)
  const setStatus = (msg: string): void => { sbMsg.textContent = msg }

  const state = new EditorState(session, setStatus)
  const overlay = new ViewportOverlay()

  let canvasView!: CanvasView
  let layersPanel!: LayersPanel
  let rightPanel!: RightPanel

  const scheduler = createFrameScheduler((needsOverlay) => {
    if (canvasView.gpu) {
      canvasView.gpu.render()
      canvasView.scheduleVisibleTileFetches()
    }
    if (needsOverlay) {
      overlay.render(canvasView.gpu, state, canvasView.width, canvasView.height, sbRuler, sbZoom)
    }
  })

  const refreshAfterDocMutation = (): void => {
    overlay.markDirty()
    layersPanel.updateCalibrationLabel()
    overlay.updateCornerTooltip(state.doc.pixelSizeUm)
    layersPanel.render()
    rightPanel.render()
    scheduler.schedule()
  }

  const flushSave = async (): Promise<void> => {
    try {
      await state.flushSave()
      setStatus(`Saved (${new Date().toLocaleTimeString()})`)
    } catch (err) {
      setStatus(`Save failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const exportAnnotations = async (): Promise<void> => {
    const payload = JSON.stringify(toAnnotationsFile(state.doc), null, 2)
    const suggestedName = state.doc.annotationsFile || 'annotations.json'
    if (orca.files?.saveAs) {
      try {
        const res = await orca.files.saveAs({ suggestedName, mimeType: 'application/json', data: payload })
        setStatus(res.status === 'saved' ? `Exported ${suggestedName}` : 'Export cancelled')
        return
      } catch { /* fall through to browser download */ }
    }
    const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: suggestedName })
    a.click()
    URL.revokeObjectURL(url)
    setStatus(`Downloaded ${suggestedName}`)
  }

  layersPanel = new LayersPanel(state, {
    onViewChange: () => {
      canvasView.applyLayerVisuals()
    },
    onAddLayer: () => {
      const idx = state.doc.layers.length + 1
      const newLayer: LayerDef = {
        id: `layer_${idx}`,
        name: `Layer ${idx}`,
        type: 'image',
        src: '',
        visible: true,
        opacity: 0.75,
        zIndex: idx - 1
      }
      if (!state.mutateDoc((doc) => { doc.layers.push(newLayer) })) return
      refreshAfterDocMutation()
      void canvasView.syncLayersToGpu()
    },
    onMoveLayer: (layerId, delta) => {
      const sorted = [...state.doc.layers].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
      const idx = sorted.findIndex((l) => l.id === layerId)
      const nextIdx = idx + delta
      if (idx < 0 || nextIdx < 0 || nextIdx >= sorted.length) return
      const [item] = sorted.splice(idx, 1)
      sorted.splice(nextIdx, 0, item)
      if (!state.mutateDoc((doc) => {
        sorted.forEach((entry, i) => {
          const target = doc.layers.find((l) => l.id === entry.id)
          if (target) target.zIndex = i
        })
      })) return
      refreshAfterDocMutation()
      canvasView.applyLayerVisuals()
    }
  })

  rightPanel = new RightPanel(state, {
    onSelectBounds: (x, y, width, height) => canvasView.zoomToBox(x, y, width, height),
    onDocMutated: refreshAfterDocMutation,
    onOverlayDirty: () => overlay.markDirty(),
    onStatus: setStatus
  })

  canvasView = new CanvasView(state, overlay, scheduler, {
    onStatus: setStatus,
    onBackendChange: (label) => {
      sbBackend.innerHTML = `GPU: <strong>${label}</strong>`
    },
    onLayersPanelChange: () => layersPanel.render(),
    onRightSidebarChange: () => rightPanel.render(),
    onDocMutated: refreshAfterDocMutation,
    onCoordChange: (pt) => {
      sbCoord.innerHTML =
        `XY: <strong>${pt.x.toFixed(1)}, ${pt.y.toFixed(1)} px</strong> ` +
        `(${(pt.x * state.doc.pixelSizeUm).toFixed(2)}, ${(pt.y * state.doc.pixelSizeUm).toFixed(2)} µm)`
    }
  })

  // Top Toolbar
  const toolbar = el('div', 'icre-toolbar')
  const brand = el('div', 'icre-brand')
  brand.append(el('span', 'icre-brand-dot'))
  const brandTitle = el('span', undefined, state.doc.name)
  brand.append(brandTitle)
  toolbar.append(brand)

  const toolGroup = el('div', 'icre-tool-group')
  const toolButtons = new Map<ToolMode, HTMLButtonElement>()
  const setTool = (next: ToolMode): void => {
    state.tool = next
    for (const [mode, btn] of toolButtons.entries()) {
      btn.classList.toggle('active', mode === next)
    }
    if (next !== 'wire') {
      state.wireDraft = []
    }
    canvasView.setTool(next)
    scheduler.schedule()
  }

  const addToolBtn = (mode: ToolMode, label: string, shortcut: string) => {
    const btn = el('button', 'icre-btn')
    btn.type = 'button'
    btn.append(document.createTextNode(`${label} `))
    btn.append(el('kbd', undefined, shortcut))
    btn.addEventListener('click', () => setTool(mode))
    toolGroup.append(btn)
    toolButtons.set(mode, btn)
  }
  addToolBtn('pan', 'Pan', 'V')
  addToolBtn('ruler', 'Ruler', 'K')
  addToolBtn('device', 'Device Box', 'B')
  addToolBtn('via', 'Via', 'P')
  addToolBtn('wire', 'Wire', 'W')
  toolbar.append(toolGroup)

  const viewGroup = el('div', 'icre-tool-group')
  const crosshairBtn = el('button', 'icre-btn active', 'Crosshair')
  crosshairBtn.type = 'button'
  crosshairBtn.title = 'Toggle crosshair (C)'
  crosshairBtn.addEventListener('click', () => {
    state.crosshairEnabled = !state.crosshairEnabled
    crosshairBtn.classList.toggle('active', state.crosshairEnabled)
    overlay.updateCrosshair(canvasView.gpu, state)
  })
  const fitBtn = el('button', 'icre-btn', 'Fit')
  fitBtn.type = 'button'
  fitBtn.title = 'Fit whole stack in view (0)'
  fitBtn.addEventListener('click', () => canvasView.fitView())

  const gotoInput = el('input', 'icre-input icre-goto-input')
  gotoInput.type = 'text'
  gotoInput.placeholder = 'x, y (px)'
  gotoInput.title = 'Go to XY coordinate in pixels (or append um, e.g. 50um, 30um)'
  const gotoBtn = el('button', 'icre-btn solid', 'Go')
  gotoBtn.type = 'button'
  const triggerGoto = () => {
    const parts = gotoInput.value.trim().split(/[,\s]+/).filter(Boolean)
    if (parts.length < 2) return
    const parseVal = (s: string) => {
      const um = s.toLowerCase().endsWith('um') || s.endsWith('µm')
      const num = Number.parseFloat(s)
      if (!Number.isFinite(num)) return null
      return um ? num / state.doc.pixelSizeUm : num
    }
    const x = parseVal(parts[0])
    const y = parseVal(parts[1])
    if (x === null || y === null) return
    canvasView.zoomToPoint(x, y)
    setStatus(`Moved to ${formatCoord(x, state.doc.pixelSizeUm)}, ${formatCoord(y, state.doc.pixelSizeUm)}`)
  }
  gotoBtn.addEventListener('click', triggerGoto)
  gotoInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') triggerGoto()
  })
  viewGroup.append(crosshairBtn, fitBtn, gotoInput, gotoBtn)
  toolbar.append(viewGroup)

  const actionGroup = el('div', 'icre-tool-group')
  const fileInput = document.createElement('input')
  fileInput.type = 'file'
  fileInput.multiple = true
  fileInput.accept = 'image/png,image/jpeg,image/webp,.dzi,.json'
  fileInput.style.display = 'none'
  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files.length > 0) {
      void canvasView.handleAttachedFiles(Array.from(fileInput.files))
      fileInput.value = ''
    }
  })
  const attachBtn = el('button', 'icre-btn solid', 'Attach Layers')
  attachBtn.type = 'button'
  attachBtn.title = 'Attach local PNG/JPG/WebP/DZI files to matching stack layers'
  attachBtn.addEventListener('click', () => fileInput.click())

  const exportBtn = el('button', 'icre-btn solid', 'Export JSON')
  exportBtn.type = 'button'
  exportBtn.title = 'Export companion annotations.json'
  exportBtn.addEventListener('click', () => void exportAnnotations())

  const saveBtn = el('button', 'icre-btn solid', 'Save')
  saveBtn.type = 'button'
  saveBtn.title = 'Persist view state and flush edits to stack.re.json (Cmd/Ctrl+S)'
  saveBtn.addEventListener('click', () => void flushSave())

  actionGroup.append(attachBtn, exportBtn, saveBtn, fileInput)
  toolbar.append(actionGroup)

  root.append(toolbar, layersPanel.element, canvasView.element, rightPanel.element, statusbar)
  document.body.append(root)

  // Keyboard shortcuts
  window.addEventListener('keydown', (ev) => {
    const tag = (ev.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 's') {
      ev.preventDefault()
      void flushSave()
      return
    }

    const key = ev.key.toLowerCase()
    if (key === 'v' || key === 'escape') {
      if (state.tool === 'wire' && state.wireDraft.length > 0 && key === 'escape') {
        state.wireDraft = []
        scheduler.schedule()
      } else {
        setTool('pan')
      }
    } else if (key === 'k') {
      setTool('ruler')
    } else if (key === 'b') {
      setTool('device')
    } else if (key === 'p') {
      setTool('via')
    } else if (key === 'w') {
      setTool('wire')
    } else if (key === 'enter' && state.tool === 'wire') {
      canvasView.finishWireDraft()
    } else if (key === 'c') {
      state.crosshairEnabled = !state.crosshairEnabled
      crosshairBtn.classList.toggle('active', state.crosshairEnabled)
      overlay.updateCrosshair(canvasView.gpu, state)
    } else if (key === '0' || key === 'h') {
      canvasView.fitView()
    } else if ((key === 'delete' || key === 'backspace') && state.selectedAnnotationId) {
      rightPanel.deleteAnnotation(state.selectedAnnotationId)
    }
  })

  // External file updates (e.g. AI bot / CLI writing stack.re.json)
  session.onReplace((nextText) => {
    const prevSourceSig = layerSourcesSignature(state.doc.layers)
    let diff
    try {
      diff = state.applyExternalReplace(nextText)
    } catch (err) {
      setStatus(`Reload error: ${err instanceof Error ? err.message : String(err)}`)
      return
    }
    if (!diff.applied) return

    const sourcesChanged = prevSourceSig !== layerSourcesSignature(state.doc.layers)
    if (diff.sizeChanged || diff.annotationsChanged || diff.netsChanged) {
      overlay.markDirty()
    }
    if (diff.sizeChanged) {
      overlay.invalidateRulers()
      canvasView.gpu?.set_stack_size(state.doc.width, state.doc.height)
    }
    if (diff.sizeChanged || diff.nameChanged) {
      brandTitle.textContent = state.doc.name
      layersPanel.updateCalibrationLabel()
      overlay.updateCornerTooltip(state.doc.pixelSizeUm)
    }
    if (diff.layersChanged) layersPanel.render()
    if (diff.annotationsChanged || diff.netsChanged) rightPanel.render()
    if (sourcesChanged) {
      void canvasView.syncLayersToGpu()
    } else if (diff.layersChanged) {
      canvasView.applyLayerVisuals()
    } else if (diff.sizeChanged || diff.annotationsChanged || diff.netsChanged) {
      scheduler.schedule()
    }
    setStatus('Reloaded external update')
  })

  // Initial UI render before async GPU initialization
  layersPanel.updateCalibrationLabel()
  overlay.updateCornerTooltip(state.doc.pixelSizeUm)
  setTool('pan')
  layersPanel.render()
  rightPanel.render()
  setStatus('Initializing GPU...')

  await canvasView.init()
}

void run()
