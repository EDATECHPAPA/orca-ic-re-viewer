/* tslint:disable */
/* eslint-disable */
export class WgpuStackViewer {
  private constructor();
  free(): void;
  static create(canvas: HTMLCanvasElement, stack_width: number, stack_height: number): Promise<WgpuStackViewer>;
  backend_name(): string;
  resize(css_width: number, css_height: number, dpr: number): void;
  set_stack_size(width: number, height: number): void;
  set_layers_meta(json: string): void;
  update_layer_visual(layer_id: string, visible: boolean, opacity: number, tint_hex: string, blend_mode: string, z_index: number): void;
  set_solo_layer(layer_id?: string | null): void;
  configure_dzi_layer(layer_id: string, width: number, height: number, tile_size: number, overlap: number, format: string, tiles_url: string): void;
  parse_dzi_xml_json(xml: string, dzi_url: string): string;
  upload_layer_rgba(layer_id: string, width: number, height: number, rgba: Uint8Array): void;
  has_layer_texture(layer_id: string): boolean;
  remove_layer_texture(layer_id: string): void;
  upload_tile_rgba(tile_key: string, width: number, height: number, rgba: Uint8Array): void;
  has_tile_texture(tile_key: string): boolean;
  tile_cache_len(): number;
  get_missing_visible_tiles(): string;
  fit_view(): void;
  pan_by(dx_css: number, dy_css: number): void;
  zoom_at(sx_css: number, sy_css: number, factor: number): void;
  fit_bounds(x: number, y: number, width: number, height: number, padding_frac: number): void;
  pan_to(x: number, y: number): void;
  zoom_to(zoom: number, cx: number, cy: number): void;
  screen_to_stack(sx_css: number, sy_css: number): Float32Array;
  stack_to_screen(ix: number, iy: number): Float32Array;
  get_zoom(): number;
  get_camera_state(): Float32Array;
  render(): void;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly __wbg_wgpustackviewer_free: (a: number, b: number) => void;
  readonly wgpustackviewer_create: (a: number, b: number, c: number) => number;
  readonly wgpustackviewer_backend_name: (a: number, b: number) => void;
  readonly wgpustackviewer_resize: (a: number, b: number, c: number, d: number) => void;
  readonly wgpustackviewer_set_stack_size: (a: number, b: number, c: number) => void;
  readonly wgpustackviewer_set_layers_meta: (a: number, b: number, c: number, d: number) => void;
  readonly wgpustackviewer_update_layer_visual: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => void;
  readonly wgpustackviewer_set_solo_layer: (a: number, b: number, c: number) => void;
  readonly wgpustackviewer_configure_dzi_layer: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number) => void;
  readonly wgpustackviewer_parse_dzi_xml_json: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
  readonly wgpustackviewer_upload_layer_rgba: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => void;
  readonly wgpustackviewer_has_layer_texture: (a: number, b: number, c: number) => number;
  readonly wgpustackviewer_remove_layer_texture: (a: number, b: number, c: number) => void;
  readonly wgpustackviewer_upload_tile_rgba: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => void;
  readonly wgpustackviewer_has_tile_texture: (a: number, b: number, c: number) => number;
  readonly wgpustackviewer_tile_cache_len: (a: number) => number;
  readonly wgpustackviewer_get_missing_visible_tiles: (a: number, b: number) => void;
  readonly wgpustackviewer_fit_view: (a: number) => void;
  readonly wgpustackviewer_pan_by: (a: number, b: number, c: number) => void;
  readonly wgpustackviewer_zoom_at: (a: number, b: number, c: number, d: number) => void;
  readonly wgpustackviewer_fit_bounds: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
  readonly wgpustackviewer_pan_to: (a: number, b: number, c: number) => void;
  readonly wgpustackviewer_zoom_to: (a: number, b: number, c: number, d: number) => void;
  readonly wgpustackviewer_screen_to_stack: (a: number, b: number, c: number, d: number) => void;
  readonly wgpustackviewer_stack_to_screen: (a: number, b: number, c: number, d: number) => void;
  readonly wgpustackviewer_get_zoom: (a: number) => number;
  readonly wgpustackviewer_get_camera_state: (a: number, b: number) => void;
  readonly wgpustackviewer_render: (a: number) => void;
  readonly wgpu_compute_pass_set_pipeline: (a: number, b: bigint) => void;
  readonly wgpu_compute_pass_set_bind_group: (a: number, b: number, c: bigint, d: number, e: number) => void;
  readonly wgpu_compute_pass_set_push_constant: (a: number, b: number, c: number, d: number) => void;
  readonly wgpu_compute_pass_insert_debug_marker: (a: number, b: number, c: number) => void;
  readonly wgpu_compute_pass_push_debug_group: (a: number, b: number, c: number) => void;
  readonly wgpu_compute_pass_pop_debug_group: (a: number) => void;
  readonly wgpu_compute_pass_write_timestamp: (a: number, b: bigint, c: number) => void;
  readonly wgpu_compute_pass_begin_pipeline_statistics_query: (a: number, b: bigint, c: number) => void;
  readonly wgpu_compute_pass_end_pipeline_statistics_query: (a: number) => void;
  readonly wgpu_compute_pass_dispatch_workgroups: (a: number, b: number, c: number, d: number) => void;
  readonly wgpu_compute_pass_dispatch_workgroups_indirect: (a: number, b: bigint, c: bigint) => void;
  readonly wgpu_render_bundle_set_pipeline: (a: number, b: bigint) => void;
  readonly wgpu_render_bundle_set_bind_group: (a: number, b: number, c: bigint, d: number, e: number) => void;
  readonly wgpu_render_bundle_set_vertex_buffer: (a: number, b: number, c: bigint, d: bigint, e: bigint) => void;
  readonly wgpu_render_bundle_set_push_constants: (a: number, b: number, c: number, d: number, e: number) => void;
  readonly wgpu_render_bundle_draw: (a: number, b: number, c: number, d: number, e: number) => void;
  readonly wgpu_render_bundle_draw_indexed: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
  readonly wgpu_render_bundle_draw_indirect: (a: number, b: bigint, c: bigint) => void;
  readonly wgpu_render_bundle_draw_indexed_indirect: (a: number, b: bigint, c: bigint) => void;
  readonly wgpu_render_pass_set_pipeline: (a: number, b: bigint) => void;
  readonly wgpu_render_pass_set_bind_group: (a: number, b: number, c: bigint, d: number, e: number) => void;
  readonly wgpu_render_pass_set_vertex_buffer: (a: number, b: number, c: bigint, d: bigint, e: bigint) => void;
  readonly wgpu_render_pass_set_push_constants: (a: number, b: number, c: number, d: number, e: number) => void;
  readonly wgpu_render_pass_draw: (a: number, b: number, c: number, d: number, e: number) => void;
  readonly wgpu_render_pass_draw_indexed: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
  readonly wgpu_render_pass_draw_indirect: (a: number, b: bigint, c: bigint) => void;
  readonly wgpu_render_pass_draw_indexed_indirect: (a: number, b: bigint, c: bigint) => void;
  readonly wgpu_render_pass_multi_draw_indirect: (a: number, b: bigint, c: bigint, d: number) => void;
  readonly wgpu_render_pass_multi_draw_indexed_indirect: (a: number, b: bigint, c: bigint, d: number) => void;
  readonly wgpu_render_pass_multi_draw_indirect_count: (a: number, b: bigint, c: bigint, d: bigint, e: bigint, f: number) => void;
  readonly wgpu_render_pass_multi_draw_indexed_indirect_count: (a: number, b: bigint, c: bigint, d: bigint, e: bigint, f: number) => void;
  readonly wgpu_render_pass_set_blend_constant: (a: number, b: number) => void;
  readonly wgpu_render_pass_set_scissor_rect: (a: number, b: number, c: number, d: number, e: number) => void;
  readonly wgpu_render_pass_set_viewport: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
  readonly wgpu_render_pass_set_stencil_reference: (a: number, b: number) => void;
  readonly wgpu_render_pass_insert_debug_marker: (a: number, b: number, c: number) => void;
  readonly wgpu_render_pass_push_debug_group: (a: number, b: number, c: number) => void;
  readonly wgpu_render_pass_pop_debug_group: (a: number) => void;
  readonly wgpu_render_pass_write_timestamp: (a: number, b: bigint, c: number) => void;
  readonly wgpu_render_pass_begin_occlusion_query: (a: number, b: number) => void;
  readonly wgpu_render_pass_end_occlusion_query: (a: number) => void;
  readonly wgpu_render_pass_begin_pipeline_statistics_query: (a: number, b: bigint, c: number) => void;
  readonly wgpu_render_pass_end_pipeline_statistics_query: (a: number) => void;
  readonly wgpu_render_pass_execute_bundles: (a: number, b: number, c: number) => void;
  readonly wgpu_render_bundle_set_index_buffer: (a: number, b: bigint, c: number, d: bigint, e: bigint) => void;
  readonly wgpu_render_bundle_pop_debug_group: (a: number) => void;
  readonly wgpu_render_bundle_insert_debug_marker: (a: number, b: number) => void;
  readonly wgpu_render_bundle_push_debug_group: (a: number, b: number) => void;
  readonly wgpu_render_pass_set_index_buffer: (a: number, b: bigint, c: number, d: bigint, e: bigint) => void;
  readonly __wbindgen_exn_store: (a: number) => void;
  readonly __wbindgen_malloc: (a: number, b: number) => number;
  readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
  readonly __wbindgen_export_3: WebAssembly.Table;
  readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
  readonly __wbindgen_free: (a: number, b: number, c: number) => void;
  readonly wasm_bindgen__convert__closures__invoke1_mut__h0abcf85a36a5242f: (a: number, b: number, c: number) => void;
  readonly wasm_bindgen__convert__closures__invoke1_mut__h7b6a2ce7aa018ad2: (a: number, b: number, c: number) => void;
  readonly wasm_bindgen__convert__closures__invoke2_mut__ha9b8c563ac2e50cd: (a: number, b: number, c: number, d: number) => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;
/**
* Instantiates the given `module`, which can either be bytes or
* a precompiled `WebAssembly.Module`.
*
* @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
*
* @returns {InitOutput}
*/
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
* If `module_or_path` is {RequestInfo} or {URL}, makes a request and
* for everything else, calls `WebAssembly.instantiate` directly.
*
* @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
*
* @returns {Promise<InitOutput>}
*/
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
