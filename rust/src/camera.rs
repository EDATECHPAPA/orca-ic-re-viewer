/// Zero-latency 2D orthographic camera operating in stack pixel coordinates.
///
/// Screen coordinates are CSS pixels (origin top-left, Y down).
/// Stack coordinates are image pixels (origin top-left, Y down).
/// Clip space is WebGPU NDC (origin center, X right in [-1, 1], Y up in [-1, 1]).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rect {
    pub min_x: f32,
    pub min_y: f32,
    pub max_x: f32,
    pub max_y: f32,
}

impl Rect {
    pub fn new(min_x: f32, min_y: f32, max_x: f32, max_y: f32) -> Self {
        Self {
            min_x,
            min_y,
            max_x,
            max_y,
        }
    }

    pub fn width(&self) -> f32 {
        (self.max_x - self.min_x).max(0.0)
    }

    pub fn height(&self) -> f32 {
        (self.max_y - self.min_y).max(0.0)
    }

    pub fn intersects(&self, other: &Rect) -> bool {
        self.min_x <= other.max_x
            && self.max_x >= other.min_x
            && self.min_y <= other.max_y
            && self.max_y >= other.min_y
    }
}

#[derive(Debug, Clone)]
pub struct Camera {
    pub stack_width: f32,
    pub stack_height: f32,
    pub viewport_width: f32,
    pub viewport_height: f32,
    /// Camera center in stack pixel coordinates.
    pub center_x: f32,
    pub center_y: f32,
    /// CSS pixels per stack pixel.
    pub zoom: f32,
    pub min_zoom: f32,
    pub max_zoom: f32,
}

impl Camera {
    pub fn new(stack_width: f32, stack_height: f32) -> Self {
        let sw = stack_width.max(1.0);
        let sh = stack_height.max(1.0);
        Self {
            stack_width: sw,
            stack_height: sh,
            viewport_width: 800.0,
            viewport_height: 600.0,
            center_x: sw * 0.5,
            center_y: sh * 0.5,
            zoom: 0.5,
            min_zoom: 0.02,
            max_zoom: 64.0,
        }
    }

    pub fn set_stack_size(&mut self, width: f32, height: f32) {
        self.stack_width = width.max(1.0);
        self.stack_height = height.max(1.0);
    }

    pub fn set_viewport(&mut self, css_width: f32, css_height: f32) {
        self.viewport_width = css_width.max(1.0);
        self.viewport_height = css_height.max(1.0);
    }

    pub fn fit_zoom(&self) -> f32 {
        let zx = self.viewport_width / self.stack_width;
        let zy = self.viewport_height / self.stack_height;
        zx.min(zy) * 0.94
    }

    pub fn fit_to_viewport(&mut self) {
        self.center_x = self.stack_width * 0.5;
        self.center_y = self.stack_height * 0.5;
        self.zoom = self.fit_zoom().clamp(self.min_zoom, self.max_zoom);
    }

    pub fn fit_bounds(&mut self, x: f32, y: f32, width: f32, height: f32, padding_frac: f32) {
        let w = width.max(1.0);
        let h = height.max(1.0);
        let pad = padding_frac.max(0.0);
        let padded_w = w * (1.0 + pad * 2.0);
        let padded_h = h * (1.0 + pad * 2.0);
        self.center_x = x + w * 0.5;
        self.center_y = y + h * 0.5;
        let zx = self.viewport_width / padded_w;
        let zy = self.viewport_height / padded_h;
        self.zoom = zx.min(zy).clamp(self.min_zoom, self.max_zoom);
    }

    pub fn pan_by_screen(&mut self, dx_css: f32, dy_css: f32) {
        self.center_x -= dx_css / self.zoom;
        self.center_y -= dy_css / self.zoom;
    }

    pub fn pan_to(&mut self, x: f32, y: f32) {
        self.center_x = x;
        self.center_y = y;
    }

    pub fn zoom_to(&mut self, zoom: f32, center_x: f32, center_y: f32) {
        self.zoom = zoom.clamp(self.min_zoom, self.max_zoom);
        self.center_x = center_x;
        self.center_y = center_y;
    }

    /// Zoom keeping the stack coordinate under `(screen_x, screen_y)` fixed.
    pub fn zoom_at_screen(&mut self, screen_x: f32, screen_y: f32, factor: f32) {
        if !factor.is_finite() || factor <= 0.0 {
            return;
        }
        let (anchor_x, anchor_y) = self.screen_to_stack(screen_x, screen_y);
        self.zoom = (self.zoom * factor).clamp(self.min_zoom, self.max_zoom);
        let half_w = self.viewport_width * 0.5;
        let half_h = self.viewport_height * 0.5;
        self.center_x = anchor_x - (screen_x - half_w) / self.zoom;
        self.center_y = anchor_y - (screen_y - half_h) / self.zoom;
    }

    pub fn screen_to_stack(&self, sx_css: f32, sy_css: f32) -> (f32, f32) {
        let half_w = self.viewport_width * 0.5;
        let half_h = self.viewport_height * 0.5;
        let ix = self.center_x + (sx_css - half_w) / self.zoom;
        let iy = self.center_y + (sy_css - half_h) / self.zoom;
        (ix, iy)
    }

    pub fn stack_to_screen(&self, ix: f32, iy: f32) -> (f32, f32) {
        let half_w = self.viewport_width * 0.5;
        let half_h = self.viewport_height * 0.5;
        let sx = (ix - self.center_x) * self.zoom + half_w;
        let sy = (iy - self.center_y) * self.zoom + half_h;
        (sx, sy)
    }

    pub fn visible_rect(&self) -> Rect {
        let (min_x, min_y) = self.screen_to_stack(0.0, 0.0);
        let (max_x, max_y) = self.screen_to_stack(self.viewport_width, self.viewport_height);
        Rect::new(min_x, min_y, max_x, max_y)
    }

    /// Relative zoom factor where `1.0` equals fit-to-viewport.
    pub fn relative_zoom(&self) -> f32 {
        let base = self.fit_zoom();
        if base > 0.0 {
            self.zoom / base
        } else {
            self.zoom
        }
    }

    /// Column-major 4x4 projection matrix mapping stack pixels `(x, y, 0, 1)` to WebGPU NDC.
    pub fn ndc_matrix(&self) -> [f32; 16] {
        let sx = (2.0 * self.zoom) / self.viewport_width.max(1.0);
        let sy = (-2.0 * self.zoom) / self.viewport_height.max(1.0);
        let tx = -self.center_x * sx;
        let ty = -self.center_y * sy;
        [
            sx, 0.0, 0.0, 0.0, // col 0
            0.0, sy, 0.0, 0.0, // col 1
            0.0, 0.0, 1.0, 0.0, // col 2
            tx, ty, 0.0, 1.0, // col 3
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn approx(a: f32, b: f32, eps: f32) -> bool {
        (a - b).abs() <= eps
    }

    #[test]
    fn round_trips_screen_and_stack_coords() {
        let mut cam = Camera::new(1024.0, 768.0);
        cam.set_viewport(800.0, 600.0);
        cam.fit_to_viewport();

        let (ix, iy) = (321.5, 456.25);
        let (sx, sy) = cam.stack_to_screen(ix, iy);
        let (rx, ry) = cam.screen_to_stack(sx, sy);
        assert!(approx(ix, rx, 1e-3), "expected {ix}, got {rx}");
        assert!(approx(iy, ry, 1e-3), "expected {iy}, got {ry}");
    }

    #[test]
    fn zoom_at_screen_keeps_anchor_pinned() {
        let mut cam = Camera::new(1024.0, 1024.0);
        cam.set_viewport(1000.0, 800.0);
        cam.fit_to_viewport();

        let (sx, sy) = (250.0, 180.0);
        let before = cam.screen_to_stack(sx, sy);
        cam.zoom_at_screen(sx, sy, 2.5);
        let after = cam.screen_to_stack(sx, sy);

        assert!(approx(before.0, after.0, 1e-3));
        assert!(approx(before.1, after.1, 1e-3));
    }

    #[test]
    fn ndc_matrix_maps_center_and_corners() {
        let mut cam = Camera::new(1024.0, 512.0);
        cam.set_viewport(1024.0, 512.0);
        cam.zoom_to(1.0, 512.0, 256.0);
        let m = cam.ndc_matrix();

        let apply = |x: f32, y: f32| -> (f32, f32) {
            (m[0] * x + m[4] * y + m[12], m[1] * x + m[5] * y + m[13])
        };

        assert!(approx(apply(512.0, 256.0).0, 0.0, 1e-4));
        assert!(approx(apply(512.0, 256.0).1, 0.0, 1e-4));
        // Top-left maps to (-1, +1)
        assert!(approx(apply(0.0, 0.0).0, -1.0, 1e-4));
        assert!(approx(apply(0.0, 0.0).1, 1.0, 1e-4));
        // Bottom-right maps to (+1, -1)
        assert!(approx(apply(1024.0, 512.0).0, 1.0, 1e-4));
        assert!(approx(apply(1024.0, 512.0).1, -1.0, 1e-4));
    }

    #[test]
    fn fit_bounds_centers_target_box() {
        let mut cam = Camera::new(2048.0, 2048.0);
        cam.set_viewport(800.0, 600.0);
        cam.fit_bounds(100.0, 200.0, 200.0, 100.0, 0.45);
        assert!(approx(cam.center_x, 200.0, 1e-3));
        assert!(approx(cam.center_y, 250.0, 1e-3));
        assert!(cam.zoom > 1.0);
    }
}
