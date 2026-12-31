import {
  DEFAULT_ANNOTATION_COLORS,
  DEFAULT_NET_COLOR,
  annotationBBox,
  annotationsForNet,
  buildId,
  netBBox
} from './model'
import { el, type EditorState } from './state'
import type { Annotation, NetDef, NetKind } from './types'

export type RightPanelCallbacks = {
  onSelectBounds: (x: number, y: number, width: number, height: number) => void
  onDocMutated: () => void
  onOverlayDirty: () => void
  onStatus: (msg: string) => void
}

/** Right sidebar: Annotations / Nets cross-probe list and property inspector. */
export class RightPanel {
  readonly element: HTMLElement
  private readonly tabAnnBtn: HTMLButtonElement
  private readonly tabNetBtn: HTMLButtonElement
  private readonly listScroll: HTMLDivElement
  private readonly inspectorPane: HTMLDivElement
  private readonly state: EditorState
  private readonly callbacks: RightPanelCallbacks

  constructor(state: EditorState, callbacks: RightPanelCallbacks) {
    this.state = state
    this.callbacks = callbacks

    this.element = el('aside', 'icre-sidebar icre-sidebar-right')
    const tabs = el('div', 'icre-tabs')
    this.tabAnnBtn = el('button', 'icre-tab active', 'Annotations')
    this.tabNetBtn = el('button', 'icre-tab', 'Nets')
    this.tabAnnBtn.type = 'button'
    this.tabNetBtn.type = 'button'
    this.tabAnnBtn.addEventListener('click', () => {
      this.state.rightTab = 'annotations'
      this.render()
    })
    this.tabNetBtn.addEventListener('click', () => {
      this.state.rightTab = 'nets'
      this.render()
    })
    tabs.append(this.tabAnnBtn, this.tabNetBtn)

    const filterBar = el('div')
    filterBar.style.cssText = 'display:flex;gap:4px;padding:6px;border-bottom:1px solid var(--icre-border);'
    const filterInput = el('input', 'icre-input')
    filterInput.style.flex = '1'
    filterInput.placeholder = 'Filter annotations / nets...'
    filterInput.addEventListener('input', () => {
      this.state.filterText = filterInput.value.trim().toLowerCase()
      this.renderList()
    })
    const addNetBtn = el('button', 'icre-btn solid small', '+ Net')
    addNetBtn.type = 'button'
    addNetBtn.addEventListener('click', () => {
      const id = buildId('net')
      const net: NetDef = {
        id,
        name: `NET_${this.state.doc.nets.length + 1}`,
        color: DEFAULT_NET_COLOR,
        kind: 'signal',
        annotationIds: []
      }
      this.state.mutateDoc((doc) => {
        doc.nets.push(net)
      })
      this.state.selectedNetId = id
      this.state.selectedAnnotationId = null
      this.state.rightTab = 'nets'
      this.callbacks.onDocMutated()
    })
    filterBar.append(filterInput, addNetBtn)

    this.listScroll = el('div', 'icre-scroll')
    this.inspectorPane = el('div', 'icre-inspector')
    this.element.append(tabs, filterBar, this.listScroll, this.inspectorPane)
  }

  render(): void {
    this.tabAnnBtn.classList.toggle('active', this.state.rightTab === 'annotations')
    this.tabNetBtn.classList.toggle('active', this.state.rightTab === 'nets')
    this.tabAnnBtn.textContent = `Annotations (${this.state.doc.annotations.length})`
    this.tabNetBtn.textContent = `Nets (${this.state.doc.nets.length})`
    this.renderList()
    this.renderInspector()
  }

  deleteAnnotation(id: string): void {
    this.state.mutateDoc((doc) => {
      doc.annotations = doc.annotations.filter((a) => a.id !== id)
      for (const net of doc.nets) {
        if (Array.isArray(net.annotationIds)) {
          net.annotationIds = net.annotationIds.filter((aid) => aid !== id)
        }
      }
    })
    if (this.state.selectedAnnotationId === id) {
      this.state.selectedAnnotationId = null
    }
    this.callbacks.onDocMutated()
  }

  private updateAnn(id: string, patch: Partial<Annotation>): void {
    this.state.mutateDoc((doc) => {
      const target = doc.annotations.find((a) => a.id === id)
      if (!target) return
      Object.assign(target, patch, { updatedAt: new Date().toISOString() })
    })
    this.callbacks.onDocMutated()
  }

  private renderList(): void {
    this.listScroll.innerHTML = ''
    const filter = this.state.filterText
    if (this.state.rightTab === 'annotations') {
      const items = this.state.doc.annotations.filter((ann) => {
        if (!filter) return true
        return (
          ann.label.toLowerCase().includes(filter) ||
          ann.id.toLowerCase().includes(filter) ||
          (ann.net ?? '').toLowerCase().includes(filter) ||
          ann.kind.toLowerCase().includes(filter)
        )
      })
      if (items.length === 0) {
        this.listScroll.append(el('div', 'icre-empty', 'No matching annotations.'))
        return
      }
      for (const ann of items) {
        const row = el('button', `icre-list-item${this.state.selectedAnnotationId === ann.id ? ' selected' : ''}`)
        row.type = 'button'
        const swatch = el('span', 'icre-swatch')
        swatch.style.background = ann.color || DEFAULT_ANNOTATION_COLORS[ann.kind]
        const label = el('span', undefined, ann.label)
        label.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
        const meta = el('span', 'icre-item-meta', ann.net ? `${ann.kind}·${ann.net}` : ann.kind)
        row.append(swatch, label, meta)
        row.addEventListener('click', () => {
          this.state.selectedAnnotationId = ann.id
          this.state.selectedNetId = null
          this.callbacks.onOverlayDirty()
          const box = annotationBBox(ann)
          if (box) this.callbacks.onSelectBounds(box.x, box.y, box.width, box.height)
          this.render()
          this.callbacks.onStatus(`Cross-probed ${ann.label}`)
        })
        this.listScroll.append(row)
      }
    } else {
      const items = this.state.doc.nets.filter((net) => {
        if (!filter) return true
        return (
          net.name.toLowerCase().includes(filter) ||
          net.id.toLowerCase().includes(filter) ||
          (net.kind ?? '').toLowerCase().includes(filter)
        )
      })
      if (items.length === 0) {
        this.listScroll.append(el('div', 'icre-empty', 'No matching nets.'))
        return
      }
      for (const net of items) {
        const members = annotationsForNet(net, this.state.doc.annotations)
        const row = el('button', `icre-list-item${this.state.selectedNetId === net.id ? ' selected' : ''}`)
        row.type = 'button'
        const swatch = el('span', 'icre-swatch')
        swatch.style.background = net.color || DEFAULT_NET_COLOR
        const label = el('span', undefined, net.name)
        const meta = el('span', 'icre-item-meta', `${members.length} obj`)
        row.append(swatch, label, meta)
        row.addEventListener('click', () => {
          this.state.selectedNetId = net.id
          this.state.selectedAnnotationId = null
          this.callbacks.onOverlayDirty()
          const box = netBBox(net, this.state.doc.annotations)
          if (box) this.callbacks.onSelectBounds(box.x, box.y, box.width, box.height)
          this.render()
          this.callbacks.onStatus(`Highlighted net ${net.name} (${members.length} annotations)`)
        })
        this.listScroll.append(row)
      }
    }
  }

  private renderInspector(): void {
    this.inspectorPane.innerHTML = ''
    if (this.state.selectedAnnotationId) {
      const ann = this.state.doc.annotations.find((a) => a.id === this.state.selectedAnnotationId)
      if (!ann) {
        this.inspectorPane.append(el('div', 'icre-empty', 'Select an annotation or net to inspect.'))
        return
      }
      const header = el('div')
      header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;'
      header.append(el('strong', undefined, `${ann.kind.toUpperCase()} · ${ann.id}`))
      const delBtn = el('button', 'icre-btn small danger', 'Delete')
      delBtn.type = 'button'
      delBtn.addEventListener('click', () => this.deleteAnnotation(ann.id))
      header.append(delBtn)
      this.inspectorPane.append(header)

      this.inspectorPane.append(
        this.makeTextField('Label', ann.label, (val) => this.updateAnn(ann.id, { label: val })),
        this.makeTextField('Net', ann.net ?? '', (val) => this.updateAnn(ann.id, { net: val || undefined }))
      )

      const grid = el('div', 'icre-field-grid')
      const layerSel = this.makeSelectField(
        'Layer',
        ann.layerId ?? '',
        [{ value: '', label: '(all)' }, ...this.state.doc.layers.map((l) => ({ value: l.id, label: l.name }))],
        (val) => this.updateAnn(ann.id, { layerId: val || undefined })
      )
      const colorField = el('div', 'icre-field')
      colorField.append(el('label', undefined, 'Color'))
      const colorInput = el('input', 'icre-tint-picker')
      colorInput.type = 'color'
      colorInput.style.width = '100%'
      colorInput.style.height = '24px'
      colorInput.value = ann.color || DEFAULT_ANNOTATION_COLORS[ann.kind]
      colorInput.addEventListener('change', () => this.updateAnn(ann.id, { color: colorInput.value }))
      colorField.append(colorInput)
      grid.append(layerSel, colorField)
      this.inspectorPane.append(grid)

      const box = annotationBBox(ann)
      if (box) {
        const info = el('div')
        info.style.cssText = 'font:10px/1.4 var(--icre-mono);color:var(--icre-muted);margin:4px 0 6px;'
        info.textContent =
          `X: ${box.x.toFixed(1)}px (${(box.x * this.state.doc.pixelSizeUm).toFixed(2)}µm)  ` +
          `Y: ${box.y.toFixed(1)}px (${(box.y * this.state.doc.pixelSizeUm).toFixed(2)}µm)` +
          (ann.kind === 'device' ? `\nW: ${box.width.toFixed(1)}px  H: ${box.height.toFixed(1)}px` : '') +
          (ann.confidence !== undefined ? `\nConf: ${(ann.confidence * 100).toFixed(0)}%  Src: ${ann.source || 'ai'}` : '')
        this.inspectorPane.append(info)
      }

      const notesField = el('div', 'icre-field')
      notesField.append(el('label', undefined, 'Notes'))
      const ta = el('textarea', 'icre-textarea')
      ta.value = ann.notes ?? ''
      ta.addEventListener('change', () => this.updateAnn(ann.id, { notes: ta.value }))
      notesField.append(ta)
      this.inspectorPane.append(notesField)
      return
    }

    if (this.state.selectedNetId) {
      const net = this.state.doc.nets.find((n) => n.id === this.state.selectedNetId)
      if (!net) {
        this.inspectorPane.append(el('div', 'icre-empty', 'Select an annotation or net to inspect.'))
        return
      }
      const header = el('div')
      header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;'
      header.append(el('strong', undefined, `NET · ${net.id}`))
      const delBtn = el('button', 'icre-btn small danger', 'Delete')
      delBtn.type = 'button'
      delBtn.addEventListener('click', () => {
        this.state.mutateDoc((doc) => {
          doc.nets = doc.nets.filter((n) => n.id !== net.id)
        })
        this.state.selectedNetId = null
        this.callbacks.onDocMutated()
      })
      header.append(delBtn)
      this.inspectorPane.append(header)

      this.inspectorPane.append(
        this.makeTextField('Name', net.name, (val) => {
          this.state.mutateDoc((doc) => {
            const target = doc.nets.find((n) => n.id === net.id)
            if (target) target.name = val
          })
          this.callbacks.onDocMutated()
        }),
        this.makeSelectField(
          'Kind',
          net.kind ?? 'signal',
          (['signal', 'power', 'ground', 'clock', 'bus', 'unknown'] as NetKind[]).map((k) => ({
            value: k,
            label: k
          })),
          (val) => {
            this.state.mutateDoc((doc) => {
              const target = doc.nets.find((n) => n.id === net.id)
              if (target) target.kind = val as NetKind
            })
            this.callbacks.onDocMutated()
          }
        )
      )

      const members = annotationsForNet(net, this.state.doc.annotations)
      const memberLabel = el('div')
      memberLabel.style.cssText = 'font-size:10px;color:var(--icre-muted);margin:6px 0 3px;text-transform:uppercase;'
      memberLabel.textContent = `Members (${members.length})`
      this.inspectorPane.append(memberLabel)
      for (const m of members) {
        const chip = el('button', 'icre-btn small solid', `${m.kind}: ${m.label}`)
        chip.type = 'button'
        chip.style.margin = '0 3px 3px 0'
        chip.addEventListener('click', () => {
          this.state.selectedAnnotationId = m.id
          this.state.selectedNetId = null
          this.state.rightTab = 'annotations'
          this.callbacks.onOverlayDirty()
          const box = annotationBBox(m)
          if (box) this.callbacks.onSelectBounds(box.x, box.y, box.width, box.height)
          this.render()
        })
        this.inspectorPane.append(chip)
      }
      return
    }

    this.inspectorPane.append(
      el('div', 'icre-empty', 'Click an annotation or net above to cross-probe and inspect properties.')
    )
  }

  private makeTextField(label: string, value: string, onChange: (val: string) => void): HTMLElement {
    const field = el('div', 'icre-field')
    field.append(el('label', undefined, label))
    const input = el('input', 'icre-input')
    input.value = value
    input.addEventListener('change', () => onChange(input.value))
    field.append(input)
    return field
  }

  private makeSelectField(
    label: string,
    value: string,
    options: readonly { value: string; label: string }[],
    onChange: (val: string) => void
  ): HTMLElement {
    const field = el('div', 'icre-field')
    field.append(el('label', undefined, label))
    const sel = el('select', 'icre-select')
    for (const opt of options) {
      const o = el('option', undefined, opt.label)
      o.value = opt.value
      o.selected = opt.value === value
      sel.append(o)
    }
    sel.addEventListener('change', () => onChange(sel.value))
    field.append(sel)
    return field
  }
}
