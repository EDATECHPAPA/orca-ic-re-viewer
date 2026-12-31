export const EDITOR_CSS = `
:root {
  --icre-bg: var(--orca-background, #0d1117);
  --icre-panel: var(--orca-sidebar-background, #141922);
  --icre-surface: var(--orca-card-background, #1a212c);
  --icre-surface-hover: var(--orca-hover-background, #232c3b);
  --icre-border: var(--orca-border, #2a3444);
  --icre-fg: var(--orca-foreground, #e6edf3);
  --icre-muted: var(--orca-muted-foreground, #8b949e);
  --icre-accent: var(--orca-accent, #38bdf8);
  --icre-accent-dim: rgba(56, 189, 248, 0.16);
  --icre-danger: #f87171;
  --icre-warn: #facc15;
  --icre-ok: #4ade80;
  --icre-font: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --icre-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

* {
  box-sizing: border-box;
}

html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--icre-bg);
  color: var(--icre-fg);
  font: 12px/1.4 var(--icre-font);
}

.icre-root {
  display: grid;
  grid-template-rows: 40px 1fr 24px;
  grid-template-columns: 256px 1fr 280px;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  user-select: none;
}

/* Top Toolbar */
.icre-toolbar {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  background: var(--icre-panel);
  border-bottom: 1px solid var(--icre-border);
  overflow-x: auto;
}

.icre-brand {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  font-size: 12px;
  white-space: nowrap;
  padding-right: 8px;
  border-right: 1px solid var(--icre-border);
}

.icre-brand-dot {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  background: var(--icre-accent);
  box-shadow: 0 0 8px rgba(56, 189, 248, 0.55);
}

.icre-tool-group {
  display: flex;
  align-items: center;
  gap: 3px;
  padding-right: 8px;
  border-right: 1px solid var(--icre-border);
}

.icre-tool-group:last-child {
  border-right: 0;
  margin-left: auto;
}

.icre-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--icre-fg);
  font: 11px/1 var(--icre-font);
  cursor: pointer;
  white-space: nowrap;
}

.icre-btn:hover {
  background: var(--icre-surface-hover);
  border-color: var(--icre-border);
}

.icre-btn.active {
  background: var(--icre-accent-dim);
  border-color: var(--icre-accent);
  color: var(--icre-accent);
}

.icre-btn.solid {
  background: var(--icre-surface);
  border-color: var(--icre-border);
}

.icre-btn.danger:hover {
  background: rgba(248, 113, 113, 0.14);
  border-color: var(--icre-danger);
  color: var(--icre-danger);
}

.icre-btn.small {
  height: 22px;
  padding: 0 6px;
  font-size: 10px;
}

.icre-btn kbd {
  font: 9px/1 var(--icre-mono);
  padding: 1px 3px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.08);
  color: var(--icre-muted);
}

.icre-input {
  height: 24px;
  padding: 0 6px;
  border: 1px solid var(--icre-border);
  border-radius: 4px;
  background: var(--icre-bg);
  color: var(--icre-fg);
  font: 11px/1 var(--icre-mono);
  outline: none;
}

.icre-input:focus {
  border-color: var(--icre-accent);
}

.icre-goto-input {
  width: 96px;
}

/* Sidebars */
.icre-sidebar {
  display: flex;
  flex-direction: column;
  background: var(--icre-panel);
  overflow: hidden;
  min-height: 0;
}

.icre-sidebar-left {
  border-right: 1px solid var(--icre-border);
}

.icre-sidebar-right {
  border-left: 1px solid var(--icre-border);
}

.icre-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--icre-muted);
  border-bottom: 1px solid var(--icre-border);
}

.icre-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 6px;
  min-height: 0;
}

/* Layer Card */
.icre-layer-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px 8px;
  margin-bottom: 5px;
  border: 1px solid var(--icre-border);
  border-radius: 5px;
  background: var(--icre-surface);
}

.icre-layer-card.solo {
  border-color: var(--icre-warn);
  box-shadow: inset 0 0 0 1px rgba(250, 204, 21, 0.25);
}

.icre-layer-card.hidden {
  opacity: 0.58;
}

.icre-layer-row {
  display: flex;
  align-items: center;
  gap: 5px;
}

.icre-layer-name {
  flex: 1;
  font-weight: 600;
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.icre-badge {
  font: 9px/1 var(--icre-mono);
  padding: 2px 4px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.07);
  color: var(--icre-muted);
  text-transform: uppercase;
}

.icre-status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--icre-muted);
  flex-shrink: 0;
}

.icre-status-dot.ok { background: var(--icre-ok); }
.icre-status-dot.warn { background: var(--icre-warn); }
.icre-status-dot.err { background: var(--icre-danger); }

.icre-solo-btn {
  width: 20px;
  height: 18px;
  padding: 0;
  border: 1px solid var(--icre-border);
  border-radius: 3px;
  background: transparent;
  color: var(--icre-muted);
  font: 700 10px/1 var(--icre-mono);
  cursor: pointer;
}

.icre-solo-btn.active {
  background: var(--icre-warn);
  border-color: var(--icre-warn);
  color: #111;
}

.icre-opacity-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font: 10px/1 var(--icre-mono);
  color: var(--icre-muted);
}

.icre-opacity-row input[type="range"] {
  flex: 1;
  height: 4px;
  accent-color: var(--icre-accent);
  cursor: pointer;
}

.icre-tint-picker {
  width: 18px;
  height: 18px;
  padding: 0;
  border: 1px solid var(--icre-border);
  border-radius: 3px;
  background: transparent;
  cursor: pointer;
}

.icre-layer-footer {
  padding: 8px;
  border-top: 1px solid var(--icre-border);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

/* Center Canvas */
.icre-viewport-wrap {
  position: relative;
  overflow: hidden;
  isolation: isolate;
  contain: layout style paint;
  will-change: transform;
  background:
    linear-gradient(to right, rgba(148, 163, 184, 0.06) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(148, 163, 184, 0.06) 1px, transparent 1px),
    radial-gradient(circle at 50% 50%, #111827 0%, #090d14 100%);
  background-size: 32px 32px, 32px 32px, 100% 100%;
}

.icre-gpu-canvas {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  display: block;
  touch-action: none;
  background: #090d14;
  contain: layout style paint;
  will-change: transform;
}

.icre-svg-overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 3;
  pointer-events: none;
  will-change: transform;
}

/* Coordinate Axis Rulers */
.icre-ruler-corner {
  position: absolute;
  top: 0;
  left: 0;
  width: 24px;
  height: 24px;
  z-index: 7;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(13, 17, 23, 0.94);
  border-right: 1px solid var(--icre-border);
  border-bottom: 1px solid var(--icre-border);
  font: 600 9px/1 var(--icre-mono);
  color: var(--icre-accent);
  pointer-events: none;
}

.icre-ruler-top {
  position: absolute;
  top: 0;
  left: 24px;
  right: 0;
  height: 24px;
  z-index: 6;
  display: block;
  pointer-events: none;
}

.icre-ruler-left {
  position: absolute;
  top: 24px;
  left: 0;
  bottom: 0;
  width: 24px;
  z-index: 6;
  display: block;
  pointer-events: none;
}

/* Bottom-right CAD Scale Bar */
.icre-scale-bar {
  position: absolute;
  right: 12px;
  bottom: 12px;
  z-index: 6;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  padding: 5px 8px 6px;
  border-radius: 4px;
  background: rgba(13, 17, 23, 0.84);
  border: 1px solid rgba(42, 52, 68, 0.9);
  font: 600 10px/1 var(--icre-mono);
  color: var(--icre-fg);
  pointer-events: none;
  backdrop-filter: blur(4px);
}

.icre-scale-bar-label {
  display: flex;
  align-items: baseline;
  gap: 5px;
  white-space: nowrap;
}

.icre-scale-bar-label .px-hint {
  font-weight: 400;
  font-size: 9px;
  color: var(--icre-muted);
}

.icre-scale-bar-track {
  position: relative;
  height: 6px;
  border-left: 2px solid var(--icre-accent);
  border-right: 2px solid var(--icre-accent);
  border-bottom: 2px solid var(--icre-accent);
  box-sizing: border-box;
}

.icre-scale-bar-mid {
  position: absolute;
  left: 50%;
  bottom: 0;
  width: 1px;
  height: 4px;
  background: var(--icre-accent);
  opacity: 0.7;
}

.icre-interaction-layer {
  position: absolute;
  inset: 0;
  z-index: 4;
  pointer-events: none;
}

.icre-interaction-layer.capturing {
  pointer-events: auto;
  cursor: crosshair;
}

.icre-crosshair-h,
.icre-crosshair-v {
  position: absolute;
  background: rgba(56, 189, 248, 0.55);
  pointer-events: none;
  z-index: 5;
  display: none;
}

.icre-crosshair-h {
  left: 0;
  right: 0;
  height: 1px;
}

.icre-crosshair-v {
  top: 0;
  bottom: 0;
  width: 1px;
}

.icre-drop-banner {
  position: absolute;
  inset: 16px;
  border: 2px dashed var(--icre-accent);
  border-radius: 8px;
  background: rgba(13, 17, 23, 0.86);
  color: var(--icre-accent);
  display: none;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 600;
  z-index: 10;
  pointer-events: none;
}

.icre-drop-banner.visible {
  display: flex;
}

.icre-canvas-hint {
  position: absolute;
  bottom: 12px;
  left: 32px;
  z-index: 6;
  padding: 5px 8px;
  border-radius: 4px;
  background: rgba(13, 17, 23, 0.86);
  border: 1px solid var(--icre-border);
  font: 11px/1.3 var(--icre-mono);
  color: var(--icre-muted);
  pointer-events: none;
  max-width: calc(100% - 220px);
}

.icre-canvas-hint strong {
  color: var(--icre-fg);
}

/* Right Sidebar */
.icre-tabs {
  display: flex;
  border-bottom: 1px solid var(--icre-border);
}

.icre-tab {
  flex: 1;
  height: 30px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--icre-muted);
  font: 600 11px/1 var(--icre-font);
  cursor: pointer;
}

.icre-tab.active {
  color: var(--icre-accent);
  border-bottom-color: var(--icre-accent);
  background: rgba(56, 189, 248, 0.06);
}

.icre-list-item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 6px 8px;
  margin-bottom: 3px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--icre-fg);
  text-align: left;
  cursor: pointer;
  font: 11px/1.3 var(--icre-font);
}

.icre-list-item:hover {
  background: var(--icre-surface);
  border-color: var(--icre-border);
}

.icre-list-item.selected {
  background: var(--icre-accent-dim);
  border-color: var(--icre-accent);
}

.icre-swatch {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  flex-shrink: 0;
}

.icre-item-meta {
  font: 10px/1.2 var(--icre-mono);
  color: var(--icre-muted);
  margin-left: auto;
  white-space: nowrap;
}

.icre-inspector {
  border-top: 1px solid var(--icre-border);
  padding: 8px 10px;
  background: var(--icre-surface);
  max-height: 46%;
  overflow-y: auto;
}

.icre-field {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-bottom: 6px;
}

.icre-field label {
  font-size: 10px;
  color: var(--icre-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.icre-field-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.icre-textarea {
  min-height: 44px;
  padding: 4px 6px;
  resize: vertical;
  border: 1px solid var(--icre-border);
  border-radius: 4px;
  background: var(--icre-bg);
  color: var(--icre-fg);
  font: 11px/1.3 var(--icre-mono);
}

.icre-select {
  height: 24px;
  padding: 0 4px;
  border: 1px solid var(--icre-border);
  border-radius: 4px;
  background: var(--icre-bg);
  color: var(--icre-fg);
  font: 11px/1 var(--icre-font);
}

.icre-empty {
  padding: 12px 8px;
  color: var(--icre-muted);
  text-align: center;
  font-size: 11px;
}

/* Status Bar */
.icre-statusbar {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 10px;
  background: var(--icre-panel);
  border-top: 1px solid var(--icre-border);
  font: 11px/1 var(--icre-mono);
  color: var(--icre-muted);
  white-space: nowrap;
  overflow: hidden;
}

.icre-statusbar strong {
  color: var(--icre-fg);
}

.icre-statusbar .right {
  margin-left: auto;
}
`
