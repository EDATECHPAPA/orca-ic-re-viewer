pub mod camera;
pub mod dzi;
pub mod lru;

#[cfg(target_arch = "wasm32")]
pub mod renderer;

#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;
#[cfg(target_arch = "wasm32")]
use web_sys::HtmlCanvasElement;

#[cfg(target_arch = "wasm32")]
use crate::renderer::{LayerMetaInput, WgpuRenderer};

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen]
pub struct WgpuStackViewer {
    inner: WgpuRenderer,
}

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen]
impl WgpuStackViewer {
    pub async fn create(
        canvas: HtmlCanvasElement,
        stack_width: f32,
        stack_height: f32,
    ) -> Result<WgpuStackViewer, JsValue> {
        let inner = WgpuRenderer::new(canvas, stack_width, stack_height).await?;
        Ok(Self { inner })
    }

    pub fn backend_name(&self) -> String {
        self.inner.backend_name()
    }

    pub fn resize(&mut self, css_width: f32, css_height: f32, dpr: f32) {
        self.inner.resize(css_width, css_height, dpr);
    }

    pub fn set_stack_size(&mut self, width: f32, height: f32) {
        self.inner.set_stack_size(width, height);
    }

    pub fn set_layers_meta(&mut self, json: &str) -> Result<(), JsValue> {
        let metas: Vec<LayerMetaInput> = serde_json::from_str(json)
            .map_err(|e| JsValue::from_str(&format!("Invalid layer metadata JSON: {e}")))?;
        self.inner.set_layers_meta(metas);
        Ok(())
    }

    pub fn update_layer_visual(
        &mut self,
        layer_id: &str,
        visible: bool,
        opacity: f32,
        tint_hex: &str,
        blend_mode: &str,
        z_index: i32,
    ) {
        self.inner
            .update_layer_visual(layer_id, visible, opacity, tint_hex, blend_mode, z_index);
    }

    pub fn set_solo_layer(&mut self, layer_id: Option<String>) {
        self.inner.set_solo_layer(layer_id);
    }

    pub fn configure_dzi_layer(
        &mut self,
        layer_id: &str,
        width: u32,
        height: u32,
        tile_size: u32,
        overlap: u32,
        format: &str,
        tiles_url: &str,
    ) {
        self.inner
            .configure_dzi_layer(layer_id, width, height, tile_size, overlap, format, tiles_url);
    }

    pub fn parse_dzi_xml_json(&self, xml: &str, dzi_url: &str) -> Result<String, JsValue> {
        let meta = crate::dzi::parse_dzi_xml(xml, dzi_url)
            .map_err(|e| JsValue::from_str(&e))?;
        serde_json::to_string(&meta)
            .map_err(|e| JsValue::from_str(&format!("Serialize error: {e}")))
    }

    pub fn upload_layer_rgba(
        &mut self,
        layer_id: &str,
        width: u32,
        height: u32,
        rgba: &[u8],
    ) -> Result<(), JsValue> {
        self.inner.upload_layer_rgba(layer_id, width, height, rgba)
    }

    pub fn has_layer_texture(&self, layer_id: &str) -> bool {
        self.inner.has_layer_texture(layer_id)
    }

    pub fn remove_layer_texture(&mut self, layer_id: &str) {
        self.inner.remove_layer_texture(layer_id);
    }

    pub fn upload_tile_rgba(
        &mut self,
        tile_key: &str,
        width: u32,
        height: u32,
        rgba: &[u8],
    ) -> Result<(), JsValue> {
        self.inner.upload_tile_rgba(tile_key, width, height, rgba)
    }

    pub fn has_tile_texture(&self, tile_key: &str) -> bool {
        self.inner.has_tile_texture(tile_key)
    }

    pub fn tile_cache_len(&self) -> usize {
        self.inner.tile_cache_len()
    }

    pub fn get_missing_visible_tiles(&mut self) -> String {
        let reqs = self.inner.visible_tile_requests();
        serde_json::to_string(&reqs).unwrap_or_else(|_| "[]".to_string())
    }

    pub fn fit_view(&mut self) {
        self.inner.camera.fit_to_viewport();
    }

    pub fn pan_by(&mut self, dx_css: f32, dy_css: f32) {
        self.inner.camera.pan_by_screen(dx_css, dy_css);
    }

    pub fn zoom_at(&mut self, sx_css: f32, sy_css: f32, factor: f32) {
        self.inner.camera.zoom_at_screen(sx_css, sy_css, factor);
    }

    pub fn fit_bounds(&mut self, x: f32, y: f32, width: f32, height: f32, padding_frac: f32) {
        self.inner
            .camera
            .fit_bounds(x, y, width, height, padding_frac);
    }

    pub fn pan_to(&mut self, x: f32, y: f32) {
        self.inner.camera.pan_to(x, y);
    }

    pub fn zoom_to(&mut self, zoom: f32, cx: f32, cy: f32) {
        self.inner.camera.zoom_to(zoom, cx, cy);
    }

    pub fn screen_to_stack(&self, sx_css: f32, sy_css: f32) -> Vec<f32> {
        let (x, y) = self.inner.camera.screen_to_stack(sx_css, sy_css);
        vec![x, y]
    }

    pub fn stack_to_screen(&self, ix: f32, iy: f32) -> Vec<f32> {
        let (x, y) = self.inner.camera.stack_to_screen(ix, iy);
        vec![x, y]
    }

    pub fn get_zoom(&self) -> f32 {
        self.inner.camera.relative_zoom()
    }

    pub fn get_camera_state(&self) -> Vec<f32> {
        vec![
            self.inner.camera.center_x,
            self.inner.camera.center_y,
            self.inner.camera.zoom,
        ]
    }

    pub fn render(&mut self) {
        self.inner.render();
    }
}
