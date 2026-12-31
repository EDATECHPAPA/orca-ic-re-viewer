import { el, type EditorState } from './state'

type LayerCardRefs = {
  id: string
  card: HTMLDivElement
  chk: HTMLInputElement
  dot: HTMLSpanElement
  name: HTMLSpanElement
  badge: HTMLSpanElement
  soloBtn: HTMLButtonElement
  slider: HTMLInputElement
  opLabel: HTMLSpanElement
  tint: HTMLInputElement
  upBtn: HTMLButtonElement
  downBtn: HTMLButtonElement
}

export type LayersPanelCallbacks = {
  onViewChange: () => void
  onAddLayer: () => void
  onMoveLayer: (layerId: string, delta: 1 | -1) => void
}

export class LayersPanel {
  readonly element: HTMLElement
  private readonly soloClearBtn: HTMLButtonElement
  private readonly layersScroll: HTMLDivElement
  private readonly calLabel: HTMLDivElement
  private readonly layerCards = new Map<string, LayerCardRefs>()
  private emptyNode: HTMLDivElement | null = null
  private readonly state: EditorState
  private readonly callbacks: LayersPanelCallbacks

  constructor(state: EditorState, callbacks: LayersPanelCallbacks) {
    this.state = state
    this.callbacks = callbacks

    this.element = el('aside', 'icre-sidebar icre-sidebar-left')
    const header = el('div', 'icre-section-header')
    header.append(el('span', undefined, 'Layers'))

    this.soloClearBtn = el('button', 'icre-btn small', 'Clear Solo')
    this.soloClearBtn.type = 'button'
    this.soloClearBtn.style.display = 'none'
    this.soloClearBtn.addEventListener('click', () => {
      this.state.clearSoloLayer()
      this.callbacks.onViewChange()
      this.render()
    })
    header.append(this.soloClearBtn)

    this.layersScroll = el('div', 'icre-scroll')
    const footer = el('div', 'icre-layer-footer')

    const addLayerBtn = el('button', 'icre-btn solid', '+ Add Layer')
    addLayerBtn.type = 'button'
    addLayerBtn.addEventListener('click', () => this.callbacks.onAddLayer())

    this.calLabel = el('div')
    this.calLabel.style.cssText = 'font:10px/1.3 var(--icre-mono);color:var(--icre-muted);'
    footer.append(addLayerBtn, this.calLabel)

    this.element.append(header, this.layersScroll, footer)
  }

  updateCalibrationLabel(): void {
    const doc = this.state.doc
    const wUm = (doc.width * doc.pixelSizeUm).toFixed(1)
    const hUm = (doc.height * doc.pixelSizeUm).toFixed(1)
    this.calLabel.textContent = `${doc.width}×${doc.height} px · ${doc.pixelSizeUm} µm/px (${wUm}×${hUm} µm)`
  }

  private createCard(layerId: string): LayerCardRefs {
    const card = el('div', 'icre-layer-card')
    card.dataset.layerId = layerId

    const row = el('div', 'icre-layer-row')
    const chk = el('input')
    chk.type = 'checkbox'
    chk.title = 'Toggle visibility'
    chk.addEventListener('change', () => {
      // Pure view-state update: GPU uniform + in-place card DOM only.
      this.state.setLayerVisible(layerId, chk.checked)
      this.callbacks.onViewChange()
      this.render()
    })

    const dot = el('span', 'icre-status-dot err')
    const name = el('span', 'icre-layer-name')
    const badge = el('span', 'icre-badge', 'IMG')

    const soloBtn = el('button', 'icre-solo-btn', 'S')
    soloBtn.type = 'button'
    soloBtn.title = 'Solo this layer'
    soloBtn.addEventListener('click', () => {
      // Pure view-state update: GPU uniform + in-place card DOM only.
      this.state.toggleSoloLayer(layerId)
      this.callbacks.onViewChange()
      this.render()
    })

    row.append(chk, dot, name, badge, soloBtn)
    card.append(row)

    const opRow = el('div', 'icre-opacity-row')
    const opLabel = el('span', undefined, '100%')
    opLabel.style.minWidth = '30px'

    const slider = el('input')
    slider.type = 'range'
    slider.min = '0'
    slider.max = '100'
    slider.title = 'Layer opacity'
    const applyOpacity = () => {
      // Pure view-state update on both input and change: never calls session.change.
      const val = Number(slider.value) / 100
      this.state.setLayerOpacity(layerId, val)
      opLabel.textContent = `${slider.value}%`
      this.callbacks.onViewChange()
    }
    slider.addEventListener('input', applyOpacity)
    slider.addEventListener('change', applyOpacity)

    const tint = el('input', 'icre-tint-picker')
    tint.type = 'color'
    tint.title = 'Layer tint color'
    const applyTint = () => {
      // Pure view-state update: never calls session.change.
      this.state.setLayerTint(layerId, tint.value)
      this.callbacks.onViewChange()
    }
    tint.addEventListener('input', applyTint)
    tint.addEventListener('change', applyTint)

    const upBtn = el('button', 'icre-btn small', '↑')
    upBtn.type = 'button'
    upBtn.title = 'Move layer up'
    upBtn.addEventListener('click', () => this.callbacks.onMoveLayer(layerId, 1))

    const downBtn = el('button', 'icre-btn small', '↓')
    downBtn.type = 'button'
    downBtn.title = 'Move layer down'
    downBtn.addEventListener('click', () => this.callbacks.onMoveLayer(layerId, -1))

    opRow.append(slider, opLabel, tint, upBtn, downBtn)
    card.append(opRow)

    return { id: layerId, card, chk, dot, name, badge, soloBtn, slider, opLabel, tint, upBtn, downBtn }
  }

  /** Update layer cards in place to avoid DOM teardown and focus loss. */
  render(): void {
    const soloId = this.state.soloLayerId
    this.soloClearBtn.style.display = soloId ? 'inline-flex' : 'none'

    const ordered = [...this.state.doc.layers].sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0))
    if (ordered.length === 0) {
      for (const refs of this.layerCards.values()) {
        refs.card.remove()
      }
      this.layerCards.clear()
      if (!this.emptyNode) {
        this.emptyNode = el('div', 'icre-empty', 'No layers yet. Click "+ Add Layer" or attach local images.')
      }
      if (!this.emptyNode.parentNode) {
        this.layersScroll.append(this.emptyNode)
      }
      return
    }

    if (this.emptyNode?.parentNode) {
      this.emptyNode.remove()
    }

    const activeIds = new Set(ordered.map((l) => l.id))
    for (const [id, refs] of this.layerCards.entries()) {
      if (!activeIds.has(id)) {
        refs.card.remove()
        this.layerCards.delete(id)
      }
    }

    for (let i = 0; i < ordered.length; i++) {
      const layer = ordered[i]
      const vs = this.state.getLayerView(layer)
      let refs = this.layerCards.get(layer.id)
      if (!refs) {
        refs = this.createCard(layer.id)
        this.layerCards.set(layer.id, refs)
      }

      const isSolo = soloId === layer.id
      const isVis = soloId ? isSolo : vs.visible
      refs.card.classList.toggle('solo', isSolo)
      refs.card.classList.toggle('hidden', !isVis)

      if (refs.chk.checked !== vs.visible) {
        refs.chk.checked = vs.visible
      }

      const status = this.state.layerStatus.get(layer.id) ?? 'missing'
      const dotCls = `icre-status-dot ${status === 'loaded' ? 'ok' : status === 'loading' ? 'warn' : 'err'}`
      if (refs.dot.className !== dotCls) {
        refs.dot.className = dotCls
      }
      refs.dot.title = status === 'loaded' ? 'Loaded on GPU' : status === 'loading' ? 'Uploading...' : 'Offline (attach local file)'

      if (refs.name.textContent !== layer.name) {
        refs.name.textContent = layer.name
      }
      refs.name.title = layer.src || layer.id

      const badgeText = layer.type === 'dzi' ? 'DZI' : 'IMG'
      if (refs.badge.textContent !== badgeText) {
        refs.badge.textContent = badgeText
      }

      refs.soloBtn.classList.toggle('active', isSolo)

      const pct = String(Math.round(vs.opacity * 100))
      if (refs.slider.value !== pct) {
        refs.slider.value = pct
      }
      if (refs.opLabel.textContent !== `${pct}%`) {
        refs.opLabel.textContent = `${pct}%`
      }

      const tintHex = vs.tint || '#38bdf8'
      if (refs.tint.value !== tintHex) {
        refs.tint.value = tintHex
      }

      refs.upBtn.disabled = i === 0
      refs.downBtn.disabled = i === ordered.length - 1

      const existingAtSlot = this.layersScroll.children[i]
      if (existingAtSlot !== refs.card) {
        this.layersScroll.insertBefore(refs.card, existingAtSlot ?? null)
      }
    }
  }
}
