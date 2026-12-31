use std::collections::HashMap;

use bytemuck::{Pod, Zeroable};
use serde::Deserialize;
use wasm_bindgen::prelude::*;
use web_sys::HtmlCanvasElement;
use wgpu::util::DeviceExt;

use crate::camera::Camera;
use crate::dzi::{DziMetadata, TileCoord, TileRequest};
use crate::lru::LruCache;

const DEFAULT_TILE_CACHE_CAP: usize = 256;

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct CameraUniform {
    view_proj: [f32; 16],
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct QuadUniform {
    rect: [f32; 4],
    uv_rect: [f32; 4],
    tint: [f32; 4],
    params: [f32; 4],
}

struct GpuTexEntry {
    texture: wgpu::Texture,
    uniform_buffer: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    width: u32,
    height: u32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerMetaInput {
    pub id: String,
    #[serde(default)]
    pub layer_type: Option<String>,
    #[serde(default = "default_true")]
    pub visible: bool,
    #[serde(default = "default_opacity")]
    pub opacity: f32,
    #[serde(default)]
    pub tint: Option<String>,
    #[serde(default)]
    pub z_index: i32,
    #[serde(default)]
    pub blend_mode: Option<String>,
    #[serde(default)]
    pub offset_x: f32,
    #[serde(default)]
    pub offset_y: f32,
    #[serde(default = "default_scale")]
    pub scale: f32,
}

fn default_true() -> bool {
    true
}
fn default_opacity() -> f32 {
    1.0
}
fn default_scale() -> f32 {
    1.0
}

#[derive(Debug, Clone)]
struct LayerState {
    id: String,
    is_dzi: bool,
    visible: bool,
    opacity: f32,
    tint: [f32; 4], // rgb + strength
    z_index: i32,
    blend_mode: String,
    offset_x: f32,
    offset_y: f32,
    scale: f32,
    dzi_meta: Option<DziMetadata>,
}

pub fn parse_hex_color(hex: &str) -> [f32; 4] {
    let s = hex.trim().trim_start_matches('#');
    if s.len() != 6 {
        return [0.0, 0.0, 0.0, 0.0];
    }
    let r = u8::from_str_radix(&s[0..2], 16).ok();
    let g = u8::from_str_radix(&s[2..4], 16).ok();
    let b = u8::from_str_radix(&s[4..6], 16).ok();
    match (r, g, b) {
        (Some(r), Some(g), Some(b)) => [r as f32 / 255.0, g as f32 / 255.0, b as f32 / 255.0, 0.55],
        _ => [0.0, 0.0, 0.0, 0.0],
    }
}

pub struct WgpuRenderer {
    device: wgpu::Device,
    queue: wgpu::Queue,
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    backend_name: String,
    pub camera: Camera,
    pipeline_normal: wgpu::RenderPipeline,
    pipeline_additive: wgpu::RenderPipeline,
    camera_buffer: wgpu::Buffer,
    camera_bind_group: wgpu::BindGroup,
    quad_bind_group_layout: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    blueprint_entry: GpuTexEntry,
    layer_textures: HashMap<String, GpuTexEntry>,
    tile_cache: LruCache<String, GpuTexEntry>,
    layers: Vec<LayerState>,
    solo_layer_id: Option<String>,
}

impl WgpuRenderer {
    async fn try_init_backend(
        canvas: &HtmlCanvasElement,
        backends: wgpu::Backends,
    ) -> Result<
        (
            wgpu::Surface<'static>,
            wgpu::Adapter,
            wgpu::Device,
            wgpu::Queue,
            String,
        ),
        String,
    > {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends,
            ..Default::default()
        });

        let surface = instance
            .create_surface(wgpu::SurfaceTarget::Canvas(canvas.clone()))
            .map_err(|e| format!("surface creation failed: {e}"))?;

        let adapter = match instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::HighPerformance,
                compatible_surface: Some(&surface),
                force_fallback_adapter: false,
            })
            .await
        {
            Some(a) => a,
            None => instance
                .request_adapter(&wgpu::RequestAdapterOptions {
                    power_preference: wgpu::PowerPreference::LowPower,
                    compatible_surface: Some(&surface),
                    force_fallback_adapter: false,
                })
                .await
                .ok_or_else(|| "no compatible adapter found".to_string())?,
        };

        let backend = adapter.get_info().backend;
        let backend_name = match backend {
            wgpu::Backend::BrowserWebGpu => "WebGPU".to_string(),
            wgpu::Backend::Gl => "WebGL2".to_string(),
            other => format!("{other:?}"),
        };

        let limits = if backend == wgpu::Backend::Gl {
            wgpu::Limits::downlevel_webgl2_defaults()
        } else {
            wgpu::Limits::default()
        };

        let (device, queue) = adapter
            .request_device(
                &wgpu::DeviceDescriptor {
                    label: Some("icre_wgpu_device"),
                    required_features: wgpu::Features::empty(),
                    required_limits: limits,
                },
                None,
            )
            .await
            .map_err(|e| format!("device request failed ({backend_name}): {e}"))?;

        Ok((surface, adapter, device, queue, backend_name))
    }

    pub async fn new(
        canvas: HtmlCanvasElement,
        stack_width: f32,
        stack_height: f32,
    ) -> Result<Self, JsValue> {
        // Use WebGL2 first so wgpu 0.19.4 never locks the <canvas> to a WebGPU context
        // that Chromium 135+/Electron rejects due to the removed `maxInterStageShaderComponents`
        // limit in wgpu 0.19.4's `request_device` call.
        let (surface, adapter, device, queue, backend_name) =
            match Self::try_init_backend(&canvas, wgpu::Backends::GL).await {
                Ok(ok) => ok,
                Err(gl_err) => {
                    web_sys::console::warn_1(&JsValue::from_str(&format!(
                        "[icre] WebGL2 unavailable ({gl_err}); trying WebGPU"
                    )));
                    Self::try_init_backend(&canvas, wgpu::Backends::BROWSER_WEBGPU)
                        .await
                        .map_err(|webgpu_err| {
                            JsValue::from_str(&format!(
                                "WebGL2 failed ({gl_err}); WebGPU failed ({webgpu_err})"
                            ))
                        })?
                }
            };

        let caps = surface.get_capabilities(&adapter);
        let format = caps
            .formats
            .iter()
            .copied()
            .find(|f| !f.is_srgb())
            .unwrap_or(caps.formats[0]);

        let width = canvas.width().max(1);
        let height = canvas.height().max(1);

        let alpha_mode = caps
            .alpha_modes
            .iter()
            .copied()
            .find(|m| *m == wgpu::CompositeAlphaMode::Opaque)
            .or_else(|| caps.alpha_modes.first().copied())
            .unwrap_or(wgpu::CompositeAlphaMode::Auto);

        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            width,
            height,
            present_mode: caps
                .present_modes
                .first()
                .copied()
                .unwrap_or(wgpu::PresentMode::Fifo),
            alpha_mode,
            view_formats: vec![],
            desired_maximum_frame_latency: 2,
        };
        surface.configure(&device, &config);

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("icre_shader"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shader.wgsl").into()),
        });

        let camera_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("icre_camera_bgl"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });

        let quad_bind_group_layout =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("icre_quad_bgl"),
                entries: &[
                    wgpu::BindGroupLayoutEntry {
                        binding: 0,
                        visibility: wgpu::ShaderStages::VERTEX | wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Buffer {
                            ty: wgpu::BufferBindingType::Uniform,
                            has_dynamic_offset: false,
                            min_binding_size: None,
                        },
                        count: None,
                    },
                    wgpu::BindGroupLayoutEntry {
                        binding: 1,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Texture {
                            multisampled: false,
                            view_dimension: wgpu::TextureViewDimension::D2,
                            sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        },
                        count: None,
                    },
                    wgpu::BindGroupLayoutEntry {
                        binding: 2,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                        count: None,
                    },
                ],
            });

        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("icre_pipeline_layout"),
            bind_group_layouts: &[&camera_bgl, &quad_bind_group_layout],
            push_constant_ranges: &[],
        });

        let make_pipeline = |label: &str, blend: wgpu::BlendState| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(label),
                layout: Some(&pipeline_layout),
                vertex: wgpu::VertexState {
                    module: &shader,
                    entry_point: "vs_main",
                    buffers: &[],
                },
                fragment: Some(wgpu::FragmentState {
                    module: &shader,
                    entry_point: "fs_main",
                    targets: &[Some(wgpu::ColorTargetState {
                        format,
                        blend: Some(blend),
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                }),
                primitive: wgpu::PrimitiveState {
                    topology: wgpu::PrimitiveTopology::TriangleList,
                    ..Default::default()
                },
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                multiview: None,
            })
        };

        let pipeline_normal = make_pipeline("icre_pipeline_normal", wgpu::BlendState::ALPHA_BLENDING);
        let pipeline_additive = make_pipeline(
            "icre_pipeline_additive",
            wgpu::BlendState {
                color: wgpu::BlendComponent {
                    src_factor: wgpu::BlendFactor::SrcAlpha,
                    dst_factor: wgpu::BlendFactor::One,
                    operation: wgpu::BlendOperation::Add,
                },
                alpha: wgpu::BlendComponent {
                    src_factor: wgpu::BlendFactor::One,
                    dst_factor: wgpu::BlendFactor::OneMinusSrcAlpha,
                    operation: wgpu::BlendOperation::Add,
                },
            },
        );

        let mut camera = Camera::new(stack_width, stack_height);
        camera.set_viewport(width as f32, height as f32);
        camera.fit_to_viewport();

        let camera_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("icre_camera_uniform"),
            contents: bytemuck::bytes_of(&CameraUniform {
                view_proj: camera.ndc_matrix(),
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        let camera_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("icre_camera_bg"),
            layout: &camera_bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: camera_buffer.as_entire_binding(),
            }],
        });

        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("icre_linear_sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Nearest,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });

        let blueprint_entry = Self::create_tex_entry(
            &device,
            &queue,
            &quad_bind_group_layout,
            &sampler,
            1,
            1,
            &[0, 0, 0, 255],
            "icre_blueprint_tex",
        );

        Ok(Self {
            device,
            queue,
            surface,
            config,
            backend_name,
            camera,
            pipeline_normal,
            pipeline_additive,
            camera_buffer,
            camera_bind_group,
            quad_bind_group_layout,
            sampler,
            blueprint_entry,
            layer_textures: HashMap::new(),
            tile_cache: LruCache::new(DEFAULT_TILE_CACHE_CAP),
            layers: Vec::new(),
            solo_layer_id: None,
        })
    }

    pub fn backend_name(&self) -> String {
        self.backend_name.clone()
    }

    #[allow(clippy::too_many_arguments)]
    fn create_tex_entry(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        layout: &wgpu::BindGroupLayout,
        sampler: &wgpu::Sampler,
        width: u32,
        height: u32,
        rgba: &[u8],
        label: &str,
    ) -> GpuTexEntry {
        let size = wgpu::Extent3d {
            width: width.max(1),
            height: height.max(1),
            depth_or_array_layers: 1,
        };
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some(label),
            size,
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });

        queue.write_texture(
            wgpu::ImageCopyTexture {
                texture: &texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            rgba,
            wgpu::ImageDataLayout {
                offset: 0,
                bytes_per_row: Some(4 * width.max(1)),
                rows_per_image: Some(height.max(1)),
            },
            size,
        );

        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        let uniform_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some(&format!("{label}_uniform")),
            contents: bytemuck::bytes_of(&QuadUniform {
                rect: [0.0, 0.0, 1.0, 1.0],
                uv_rect: [0.0, 0.0, 1.0, 1.0],
                tint: [0.0, 0.0, 0.0, 0.0],
                params: [1.0, 0.0, 1.0, 1.0],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some(&format!("{label}_bg")),
            layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: uniform_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(sampler),
                },
            ],
        });

        GpuTexEntry {
            texture,
            uniform_buffer,
            bind_group,
            width: width.max(1),
            height: height.max(1),
        }
    }

    pub fn resize(&mut self, css_width: f32, css_height: f32, dpr: f32) {
        let cw = css_width.max(1.0);
        let ch = css_height.max(1.0);
        let scale = dpr.clamp(1.0, 3.0);
        self.camera.set_viewport(cw, ch);
        let px_w = (cw * scale).round().max(1.0) as u32;
        let px_h = (ch * scale).round().max(1.0) as u32;
        if px_w != self.config.width || px_h != self.config.height {
            self.config.width = px_w;
            self.config.height = px_h;
            self.surface.configure(&self.device, &self.config);
        }
    }

    pub fn set_stack_size(&mut self, width: f32, height: f32) {
        self.camera.set_stack_size(width, height);
    }

    /// Sync layer metadata/order/uniforms without ever dropping GPU textures or resetting camera.
    pub fn set_layers_meta(&mut self, metas: Vec<LayerMetaInput>) {
        let mut prev_dzi: HashMap<String, Option<DziMetadata>> = HashMap::new();
        for l in &self.layers {
            prev_dzi.insert(l.id.clone(), l.dzi_meta.clone());
        }

        self.layers = metas
            .into_iter()
            .map(|m| {
                let is_dzi = m.layer_type.as_deref() == Some("dzi");
                let tint = m
                    .tint
                    .as_deref()
                    .map(parse_hex_color)
                    .unwrap_or([0.0, 0.0, 0.0, 0.0]);
                let dzi_meta = prev_dzi.remove(&m.id).flatten();
                LayerState {
                    id: m.id,
                    is_dzi,
                    visible: m.visible,
                    opacity: m.opacity.clamp(0.0, 1.0),
                    tint,
                    z_index: m.z_index,
                    blend_mode: m.blend_mode.unwrap_or_else(|| "normal".to_string()),
                    offset_x: m.offset_x,
                    offset_y: m.offset_y,
                    scale: if m.scale.is_finite() && m.scale > 0.0 {
                        m.scale
                    } else {
                        1.0
                    },
                    dzi_meta,
                }
            })
            .collect();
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
        if let Some(layer) = self.layers.iter_mut().find(|l| l.id == layer_id) {
            layer.visible = visible;
            layer.opacity = opacity.clamp(0.0, 1.0);
            layer.tint = if tint_hex.is_empty() {
                [0.0, 0.0, 0.0, 0.0]
            } else {
                parse_hex_color(tint_hex)
            };
            layer.blend_mode = blend_mode.to_string();
            layer.z_index = z_index;
        }
    }

    pub fn set_solo_layer(&mut self, layer_id: Option<String>) {
        self.solo_layer_id = layer_id;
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
        let meta = DziMetadata::new(
            width,
            height,
            tile_size,
            overlap,
            format.to_string(),
            tiles_url.to_string(),
        );
        if let Some(layer) = self.layers.iter_mut().find(|l| l.id == layer_id) {
            layer.is_dzi = true;
            layer.dzi_meta = Some(meta);
        }
    }

    pub fn upload_layer_rgba(
        &mut self,
        layer_id: &str,
        width: u32,
        height: u32,
        rgba: &[u8],
    ) -> Result<(), JsValue> {
        let expected = (width as usize)
            .checked_mul(height as usize)
            .and_then(|n| n.checked_mul(4))
            .ok_or_else(|| JsValue::from_str("Layer texture dimensions overflow"))?;
        if rgba.len() != expected {
            return Err(JsValue::from_str(&format!(
                "Invalid RGBA buffer length: expected {expected}, got {}",
                rgba.len()
            )));
        }
        if let Some(old) = self.layer_textures.remove(layer_id) {
            old.texture.destroy();
        }
        let entry = Self::create_tex_entry(
            &self.device,
            &self.queue,
            &self.quad_bind_group_layout,
            &self.sampler,
            width,
            height,
            rgba,
            &format!("layer_{layer_id}"),
        );
        self.layer_textures.insert(layer_id.to_string(), entry);
        Ok(())
    }

    pub fn has_layer_texture(&self, layer_id: &str) -> bool {
        self.layer_textures.contains_key(layer_id)
    }

    pub fn remove_layer_texture(&mut self, layer_id: &str) {
        if let Some(old) = self.layer_textures.remove(layer_id) {
            old.texture.destroy();
        }
    }

    pub fn upload_tile_rgba(
        &mut self,
        tile_key: &str,
        width: u32,
        height: u32,
        rgba: &[u8],
    ) -> Result<(), JsValue> {
        let expected = (width as usize)
            .checked_mul(height as usize)
            .and_then(|n| n.checked_mul(4))
            .ok_or_else(|| JsValue::from_str("Tile dimensions overflow"))?;
        if rgba.len() != expected {
            return Err(JsValue::from_str(&format!(
                "Invalid tile RGBA length: expected {expected}, got {}",
                rgba.len()
            )));
        }
        let entry = Self::create_tex_entry(
            &self.device,
            &self.queue,
            &self.quad_bind_group_layout,
            &self.sampler,
            width,
            height,
            rgba,
            &format!("tile_{tile_key}"),
        );
        if let Some((_evicted_key, evicted)) = self.tile_cache.put(tile_key.to_string(), entry) {
            evicted.texture.destroy();
        }
        Ok(())
    }

    pub fn has_tile_texture(&self, tile_key: &str) -> bool {
        self.tile_cache.contains(&tile_key.to_string())
    }

    pub fn tile_cache_len(&self) -> usize {
        self.tile_cache.len()
    }

    pub fn visible_tile_requests(&mut self) -> Vec<TileRequest> {
        let view_rect = self.camera.visible_rect();
        let zoom = self.camera.zoom;
        let sw = self.camera.stack_width;
        let mut requests = Vec::new();

        for layer in &self.layers {
            let is_vis = match &self.solo_layer_id {
                Some(solo) => solo == &layer.id,
                None => layer.visible,
            };
            if !is_vis || !layer.is_dzi || layer.opacity <= 0.001 {
                continue;
            }
            let Some(meta) = &layer.dzi_meta else {
                continue;
            };
            let world_w = sw * layer.scale;
            let world_h = world_w * (meta.height as f32 / meta.width.max(1) as f32);
            let level = meta.select_level(zoom, world_w);
            let tiles = meta.visible_tiles(
                level,
                view_rect,
                layer.offset_x,
                layer.offset_y,
                world_w,
                world_h,
            );
            for coord in tiles {
                let key = format!("{}:{}:{}:{}", layer.id, coord.level, coord.col, coord.row);
                if !self.tile_cache.contains(&key) {
                    requests.push(TileRequest {
                        key,
                        layer_id: layer.id.clone(),
                        url: meta.tile_url(coord),
                        level: coord.level,
                        col: coord.col,
                        row: coord.row,
                    });
                }
            }
        }
        requests
    }

    pub fn render(&mut self) {
        // 1. Upload camera matrix directly (zero latency, no spring lag).
        self.queue.write_buffer(
            &self.camera_buffer,
            0,
            bytemuck::bytes_of(&CameraUniform {
                view_proj: self.camera.ndc_matrix(),
            }),
        );

        let sw = self.camera.stack_width;
        let sh = self.camera.stack_height;

        // 2. Update blueprint uniform before starting the render pass.
        self.queue.write_buffer(
            &self.blueprint_entry.uniform_buffer,
            0,
            bytemuck::bytes_of(&QuadUniform {
                rect: [0.0, 0.0, sw, sh],
                uv_rect: [0.0, 0.0, 1.0, 1.0],
                tint: [0.0, 0.0, 0.0, 0.0],
                params: [1.0, 1.0, sw, sh],
            }),
        );

        // 3. Collect ordered draw list and update each entry's own uniform buffer.
        let view_rect = self.camera.visible_rect();
        let zoom = self.camera.zoom;
        let mut sorted_indices: Vec<usize> = (0..self.layers.len()).collect();
        sorted_indices.sort_by_key(|&i| self.layers[i].z_index);

        enum DrawKind {
            Layer(String),
            Tile(String),
        }
        let mut draws: Vec<(DrawKind, bool)> = Vec::new(); // (target, is_additive)

        for idx in sorted_indices {
            let layer = &self.layers[idx];
            let is_vis = match &self.solo_layer_id {
                Some(solo) => solo == &layer.id,
                None => layer.visible,
            };
            if !is_vis || layer.opacity <= 0.001 {
                continue;
            }
            let is_additive = layer.blend_mode == "additive" || layer.blend_mode == "screen";

            if layer.is_dzi {
                if let Some(meta) = &layer.dzi_meta {
                    let world_w = sw * layer.scale;
                    let world_h = world_w * (meta.height as f32 / meta.width.max(1) as f32);
                    let level = meta.select_level(zoom, world_w);
                    let coords: Vec<TileCoord> = meta.visible_tiles(
                        level,
                        view_rect,
                        layer.offset_x,
                        layer.offset_y,
                        world_w,
                        world_h,
                    );
                    for coord in coords {
                        let key =
                            format!("{}:{}:{}:{}", layer.id, coord.level, coord.col, coord.row);
                        if let Some(entry) = self.tile_cache.get(&key) {
                            let placement = meta.tile_placement(
                                coord,
                                layer.offset_x,
                                layer.offset_y,
                                world_w,
                                world_h,
                            );
                            self.queue.write_buffer(
                                &entry.uniform_buffer,
                                0,
                                bytemuck::bytes_of(&QuadUniform {
                                    rect: placement.rect,
                                    uv_rect: placement.uv_rect,
                                    tint: layer.tint,
                                    params: [layer.opacity, 0.0, sw, sh],
                                }),
                            );
                            draws.push((DrawKind::Tile(key), is_additive));
                        }
                    }
                    continue;
                }
            }

            if let Some(entry) = self.layer_textures.get(&layer.id) {
                let world_w = sw * layer.scale;
                let aspect = entry.height as f32 / entry.width.max(1) as f32;
                let world_h = world_w * aspect;
                self.queue.write_buffer(
                    &entry.uniform_buffer,
                    0,
                    bytemuck::bytes_of(&QuadUniform {
                        rect: [layer.offset_x, layer.offset_y, world_w, world_h],
                        uv_rect: [0.0, 0.0, 1.0, 1.0],
                        tint: layer.tint,
                        params: [layer.opacity, 0.0, sw, sh],
                    }),
                );
                draws.push((DrawKind::Layer(layer.id.clone()), is_additive));
            }
        }

        // 4. Acquire frame and encode render pass (retry once on Lost/Outdated to avoid blank frames).
        let output = match self.surface.get_current_texture() {
            Ok(frame) => frame,
            Err(wgpu::SurfaceError::Lost) | Err(wgpu::SurfaceError::Outdated) => {
                self.surface.configure(&self.device, &self.config);
                match self.surface.get_current_texture() {
                    Ok(frame) => frame,
                    Err(_) => return,
                }
            }
            Err(_) => return,
        };
        let view = output
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());

        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("icre_render_encoder"),
            });

        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("icre_render_pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color {
                            r: 0.035,
                            g: 0.051,
                            b: 0.078,
                            a: 1.0,
                        }),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                occlusion_query_set: None,
                timestamp_writes: None,
            });

            pass.set_pipeline(&self.pipeline_normal);
            pass.set_bind_group(0, &self.camera_bind_group, &[]);
            // Blueprint grid
            pass.set_bind_group(1, &self.blueprint_entry.bind_group, &[]);
            pass.draw(0..6, 0..1);

            for (kind, is_additive) in &draws {
                if *is_additive {
                    pass.set_pipeline(&self.pipeline_additive);
                } else {
                    pass.set_pipeline(&self.pipeline_normal);
                }
                match kind {
                    DrawKind::Layer(id) => {
                        if let Some(entry) = self.layer_textures.get(id) {
                            pass.set_bind_group(1, &entry.bind_group, &[]);
                            pass.draw(0..6, 0..1);
                        }
                    }
                    DrawKind::Tile(key) => {
                        if let Some(entry) = self.tile_cache.peek(key) {
                            pass.set_bind_group(1, &entry.bind_group, &[]);
                            pass.draw(0..6, 0..1);
                        }
                    }
                }
            }
        }

        self.queue.submit(std::iter::once(encoder.finish()));
        output.present();
    }
}
