use crate::camera::Rect;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DziMetadata {
    pub width: u32,
    pub height: u32,
    pub tile_size: u32,
    pub overlap: u32,
    pub format: String,
    pub tiles_url: String,
    pub max_level: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct TileCoord {
    pub level: u32,
    pub col: u32,
    pub row: u32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TilePlacement {
    /// Stack pixel rectangle (without overlap apron).
    pub rect: [f32; 4],
    /// UV rectangle inside the fetched tile image to crop out overlap pixels cleanly.
    pub uv_rect: [f32; 4],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TileRequest {
    pub key: String,
    #[serde(rename = "layerId")]
    pub layer_id: String,
    pub url: String,
    pub level: u32,
    pub col: u32,
    pub row: u32,
}

impl DziMetadata {
    pub fn new(
        width: u32,
        height: u32,
        tile_size: u32,
        overlap: u32,
        format: String,
        tiles_url: String,
    ) -> Self {
        let w = width.max(1);
        let h = height.max(1);
        let ts = tile_size.max(1);
        let max_dim = w.max(h) as f64;
        let max_level = max_dim.log2().ceil().max(0.0) as u32;
        Self {
            width: w,
            height: h,
            tile_size: ts,
            overlap,
            format,
            tiles_url: tiles_url.trim_end_matches('/').to_string(),
            max_level,
        }
    }

    pub fn level_dimensions(&self, level: u32) -> (u32, u32) {
        let l = level.min(self.max_level);
        let shift = self.max_level - l;
        let scale = (1u64 << shift) as f64;
        let lw = ((self.width as f64) / scale).ceil().max(1.0) as u32;
        let lh = ((self.height as f64) / scale).ceil().max(1.0) as u32;
        (lw, lh)
    }

    pub fn level_grid(&self, level: u32) -> (u32, u32) {
        let (lw, lh) = self.level_dimensions(level);
        let cols = (lw + self.tile_size - 1) / self.tile_size;
        let rows = (lh + self.tile_size - 1) / self.tile_size;
        (cols.max(1), rows.max(1))
    }

    pub fn tile_url(&self, coord: TileCoord) -> String {
        format!(
            "{}/{}/{}_{}.{}",
            self.tiles_url, coord.level, coord.col, coord.row, self.format
        )
    }

    /// Pick the pyramid level whose native texel density best matches `screen_px_per_stack_px`.
    pub fn select_level(&self, screen_px_per_stack_px: f32, layer_world_width: f32) -> u32 {
        let img_scale = if self.width > 0 {
            layer_world_width / (self.width as f32)
        } else {
            1.0
        };
        let desired_scale = (screen_px_per_stack_px * img_scale).max(1e-6);
        if desired_scale >= 1.0 {
            return self.max_level;
        }
        let levels_down = (-desired_scale.log2()).floor().max(0.0) as u32;
        self.max_level.saturating_sub(levels_down)
    }

    /// Viewport-culled visible tiles for a given pyramid level, sorted center-out.
    pub fn visible_tiles(
        &self,
        level: u32,
        view_rect: Rect,
        offset_x: f32,
        offset_y: f32,
        layer_world_width: f32,
        layer_world_height: f32,
    ) -> Vec<TileCoord> {
        let (lw, lh) = self.level_dimensions(level);
        let (cols, rows) = self.level_grid(level);

        let local_min_x = (view_rect.min_x - offset_x) / layer_world_width.max(1.0);
        let local_max_x = (view_rect.max_x - offset_x) / layer_world_width.max(1.0);
        let local_min_y = (view_rect.min_y - offset_y) / layer_world_height.max(1.0);
        let local_max_y = (view_rect.max_y - offset_y) / layer_world_height.max(1.0);

        if local_max_x <= 0.0 || local_min_x >= 1.0 || local_max_y <= 0.0 || local_min_y >= 1.0 {
            return Vec::new();
        }

        let px_min_x = (local_min_x.clamp(0.0, 1.0) * lw as f32).floor() as u32;
        let px_max_x = (local_max_x.clamp(0.0, 1.0) * lw as f32).ceil() as u32;
        let px_min_y = (local_min_y.clamp(0.0, 1.0) * lh as f32).floor() as u32;
        let px_max_y = (local_max_y.clamp(0.0, 1.0) * lh as f32).ceil() as u32;

        let c0 = (px_min_x / self.tile_size).min(cols - 1);
        let c1 = (px_max_x.saturating_sub(1) / self.tile_size).min(cols - 1);
        let r0 = (px_min_y / self.tile_size).min(rows - 1);
        let r1 = (px_max_y.saturating_sub(1) / self.tile_size).min(rows - 1);

        let center_c = (c0 + c1) as f32 * 0.5;
        let center_r = (r0 + r1) as f32 * 0.5;

        let mut out = Vec::with_capacity(((c1 - c0 + 1) * (r1 - r0 + 1)) as usize);
        for row in r0..=r1 {
            for col in c0..=c1 {
                out.push(TileCoord { level, col, row });
            }
        }
        out.sort_by(|a, b| {
            let da = (a.col as f32 - center_c).powi(2) + (a.row as f32 - center_r).powi(2);
            let db = (b.col as f32 - center_c).powi(2) + (b.row as f32 - center_r).powi(2);
            da.partial_cmp(&db).unwrap_or(std::cmp::Ordering::Equal)
        });
        out
    }

    /// Computes exact stack-space quad bounds and cropped UVs (stripping overlap apron).
    pub fn tile_placement(
        &self,
        coord: TileCoord,
        offset_x: f32,
        offset_y: f32,
        layer_world_width: f32,
        layer_world_height: f32,
    ) -> TilePlacement {
        let (lw, lh) = self.level_dimensions(level_clamp(coord.level, self.max_level));
        let core_x0 = coord.col * self.tile_size;
        let core_y0 = coord.row * self.tile_size;
        let core_x1 = (core_x0 + self.tile_size).min(lw);
        let core_y1 = (core_y0 + self.tile_size).min(lh);

        let ov = self.overlap;
        let full_x0 = core_x0.saturating_sub(ov);
        let full_y0 = core_y0.saturating_sub(ov);
        let full_x1 = (core_x1 + ov).min(lw);
        let full_y1 = (core_y1 + ov).min(lh);

        let full_w = (full_x1 - full_x0).max(1) as f32;
        let full_h = (full_y1 - full_y0).max(1) as f32;

        let u0 = (core_x0 - full_x0) as f32 / full_w;
        let v0 = (core_y0 - full_y0) as f32 / full_h;
        let u1 = (core_x1 - full_x0) as f32 / full_w;
        let v1 = (core_y1 - full_y0) as f32 / full_h;

        let x = offset_x + (core_x0 as f32 / lw as f32) * layer_world_width;
        let y = offset_y + (core_y0 as f32 / lh as f32) * layer_world_height;
        let w = ((core_x1 - core_x0) as f32 / lw as f32) * layer_world_width;
        let h = ((core_y1 - core_y0) as f32 / lh as f32) * layer_world_height;

        TilePlacement {
            rect: [x, y, w, h],
            uv_rect: [u0, v0, u1, v1],
        }
    }
}

fn level_clamp(level: u32, max_level: u32) -> u32 {
    level.min(max_level)
}

fn extract_attr(xml: &str, name: &str) -> Option<String> {
    let pattern = format!("{name}=\"");
    let start = xml.find(&pattern)? + pattern.len();
    let rest = &xml[start..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

/// Parse a DeepZoom XML descriptor (`*.dzi`) into `DziMetadata`.
pub fn parse_dzi_xml(xml: &str, dzi_url: &str) -> Result<DziMetadata, String> {
    let tile_size = extract_attr(xml, "TileSize")
        .ok_or_else(|| "Missing TileSize attribute in DZI XML".to_string())?
        .parse::<u32>()
        .map_err(|e| format!("Invalid TileSize: {e}"))?;
    let overlap = extract_attr(xml, "Overlap")
        .unwrap_or_else(|| "0".to_string())
        .parse::<u32>()
        .map_err(|e| format!("Invalid Overlap: {e}"))?;
    let format = extract_attr(xml, "Format").unwrap_or_else(|| "png".to_string());
    let width = extract_attr(xml, "Width")
        .ok_or_else(|| "Missing Width attribute in DZI XML".to_string())?
        .parse::<u32>()
        .map_err(|e| format!("Invalid Width: {e}"))?;
    let height = extract_attr(xml, "Height")
        .ok_or_else(|| "Missing Height attribute in DZI XML".to_string())?
        .parse::<u32>()
        .map_err(|e| format!("Invalid Height: {e}"))?;

    let tiles_url = if let Some(stripped) = dzi_url.strip_suffix(".dzi") {
        format!("{stripped}_files")
    } else if let Some(stripped) = dzi_url.strip_suffix(".DZI") {
        format!("{stripped}_files")
    } else {
        format!("{}_files", dzi_url.trim_end_matches('/'))
    };

    Ok(DziMetadata::new(
        width, height, tile_size, overlap, format, tiles_url,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_standard_dzi_xml() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<Image xmlns="http://schemas.microsoft.com/deepzoom/2008" TileSize="256" Overlap="1" Format="png">
  <Size Width="2048" Height="1024"/>
</Image>"#;
        let meta = parse_dzi_xml(xml, "tiles/M1.dzi").unwrap();
        assert_eq!(meta.width, 2048);
        assert_eq!(meta.height, 1024);
        assert_eq!(meta.tile_size, 256);
        assert_eq!(meta.overlap, 1);
        assert_eq!(meta.format, "png");
        assert_eq!(meta.max_level, 11);
        assert_eq!(meta.tiles_url, "tiles/M1_files");
        assert_eq!(meta.level_grid(11), (8, 4));
    }

    #[test]
    fn culls_visible_tiles_to_viewport() {
        let meta = DziMetadata::new(1024, 1024, 256, 1, "png".into(), "tiles/M1_files".into());
        let view = Rect::new(0.0, 0.0, 300.0, 300.0);
        let tiles = meta.visible_tiles(meta.max_level, view, 0.0, 0.0, 1024.0, 1024.0);
        // Should only touch cols 0..=1, rows 0..=1 (4 tiles), not all 16.
        assert_eq!(tiles.len(), 4);
        assert!(tiles.iter().all(|t| t.col <= 1 && t.row <= 1));
    }

    #[test]
    fn crops_overlap_apron_from_uvs() {
        let meta = DziMetadata::new(512, 512, 256, 1, "png".into(), "tiles".into());
        let p = meta.tile_placement(
            TileCoord {
                level: meta.max_level,
                col: 1,
                row: 1,
            },
            0.0,
            0.0,
            512.0,
            512.0,
        );
        assert_eq!(p.rect, [256.0, 256.0, 256.0, 256.0]);
        // Inner tile on bottom-right has 1px overlap on left/top only => full size 257x257
        assert!((p.uv_rect[0] - (1.0 / 257.0)).abs() < 1e-4);
        assert!((p.uv_rect[1] - (1.0 / 257.0)).abs() < 1e-4);
        assert!((p.uv_rect[2] - 1.0).abs() < 1e-4);
        assert!((p.uv_rect[3] - 1.0).abs() < 1e-4);
    }

    #[test]
    fn selects_appropriate_pyramid_level() {
        let meta = DziMetadata::new(4096, 4096, 256, 1, "png".into(), "tiles".into());
        assert_eq!(meta.max_level, 12);
        assert_eq!(meta.select_level(1.0, 4096.0), 12);
        assert_eq!(meta.select_level(2.5, 4096.0), 12);
        assert_eq!(meta.select_level(0.5, 4096.0), 11);
        assert_eq!(meta.select_level(0.25, 4096.0), 10);
    }
}
