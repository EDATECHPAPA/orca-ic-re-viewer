#!/usr/bin/env python3
"""Generate a realistic synthetic 4-layer IC reverse-engineering fixture (POLY, M1, VIA1, M2)."""
import json
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT_DIR = os.path.dirname(os.path.abspath(__file__))
W, H = 1024, 1024
PIXEL_SIZE_UM = 0.05
RNG = np.random.default_rng(42)


def add_sem_grain(img: Image.Image, sigma: float = 5.0, alpha_mask: bool = False) -> Image.Image:
    arr = np.array(img, dtype=np.float32)
    if alpha_mask and arr.shape[2] == 4:
        noise = RNG.normal(0.0, sigma, size=(arr.shape[0], arr.shape[1], 1))
        arr[:, :, :3] = np.clip(arr[:, :, :3] + noise, 0, 255)
    else:
        noise = RNG.normal(0.0, sigma, size=arr.shape)
        arr = np.clip(arr + noise, 0, 255)
    return Image.fromarray(arr.astype(np.uint8), mode=img.mode)


def make_poly() -> Image.Image:
    img = Image.new("RGBA", (W, H), (22, 26, 34, 255))
    draw = ImageDraw.Draw(img)

    # Subtle wafer background grid
    for x in range(0, W, 64):
        draw.line([(x, 0), (x, H)], fill=(29, 34, 44, 255), width=1)
    for y in range(0, H, 64):
        draw.line([(0, y), (W, y)], fill=(29, 34, 44, 255), width=1)

    # Standard-cell rows of active diffusion + polysilicon gates
    cells = [
        (120, 140, 200, 140),
        (360, 140, 220, 140),
        (620, 140, 240, 140),
        (120, 400, 240, 150),
        (400, 400, 220, 150),
        (660, 400, 200, 150),
        (140, 680, 260, 140),
        (460, 680, 240, 140),
    ]
    for cx, cy, cw, ch in cells:
        # N-well / active diffusion pads
        draw.rounded_rectangle([cx, cy + 12, cx + cw, cy + 48], radius=4, fill=(58, 72, 92, 255), outline=(92, 114, 144, 255), width=2)
        draw.rounded_rectangle([cx, cy + ch - 48, cx + cw, cy + ch - 12], radius=4, fill=(54, 78, 74, 255), outline=(88, 128, 118, 255), width=2)
        # Polysilicon gate fingers
        for gx in range(cx + 28, cx + cw - 20, 36):
            draw.rectangle([gx, cy, gx + 12, cy + ch], fill=(196, 118, 74, 255), outline=(232, 156, 108, 255), width=1)
            # Contact dots
            draw.rectangle([gx - 12, cy + 24, gx - 5, cy + 31], fill=(220, 224, 232, 255))
            draw.rectangle([gx - 12, cy + ch - 31, gx - 5, cy + ch - 24], fill=(220, 224, 232, 255))

    img = img.filter(ImageFilter.GaussianBlur(radius=0.35))
    return add_sem_grain(img, sigma=6.5, alpha_mask=False)


def make_m1() -> Image.Image:
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # VDD & VSS horizontal power rails
    for y_rail, is_vdd in [(112, True), (308, False), (372, True), (578, False), (652, True), (848, False)]:
        col = (66, 158, 228, 215) if is_vdd else (64, 186, 152, 215)
        edge = (128, 206, 255, 240) if is_vdd else (120, 232, 198, 240)
        draw.rectangle([72, y_rail, W - 72, y_rail + 22], fill=col, outline=edge, width=2)

    # Local horizontal M1 signal traces
    m1_traces = [
        (160, 210, 420, 224),
        (410, 240, 740, 254),
        (180, 470, 520, 484),
        (500, 500, 810, 514),
        (200, 744, 610, 758),
    ]
    for x0, y0, x1, y1 in m1_traces:
        draw.rectangle([x0, y0, x1, y1], fill=(82, 182, 245, 210), outline=(160, 220, 255, 240), width=1)

    return add_sem_grain(img, sigma=4.5, alpha_mask=True)


def make_via1(vias: list[tuple[int, int]]) -> Image.Image:
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    for vx, vy in vias:
        # Outer landing pad
        draw.ellipse([vx - 11, vy - 11, vx + 11, vy + 11], fill=(120, 96, 30, 200), outline=(250, 204, 21, 255), width=2)
        # Bright tungsten via core
        draw.ellipse([vx - 5, vy - 5, vx + 5, vy + 5], fill=(255, 244, 176, 255))
    return add_sem_grain(img, sigma=3.0, alpha_mask=True)


def make_m2() -> Image.Image:
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Vertical global routing buses
    buses = [
        (96, 80, 118, 920, (186, 138, 250, 200)),
        (240, 100, 260, 900, (132, 226, 152, 200)),
        (412, 100, 434, 880, (250, 168, 92, 205)),
        (560, 160, 580, 820, (132, 226, 152, 200)),
        (728, 80, 748, 920, (186, 138, 250, 200)),
        (890, 96, 912, 900, (250, 128, 128, 195)),
    ]
    for x0, y0, x1, y1, fill in buses:
        draw.rectangle([x0, y0, x1, y1], fill=fill, outline=(240, 244, 255, 215), width=1)

    # Clock spine cross-bar
    draw.rectangle([240, 466, 748, 488], fill=(250, 168, 92, 200), outline=(255, 220, 175, 240), width=1)
    return add_sem_grain(img, sigma=4.0, alpha_mask=True)


def main() -> None:
    vias = [
        (107, 123),
        (107, 383),
        (107, 663),
        (250, 217),
        (423, 247),
        (423, 477),
        (570, 507),
        (738, 247),
        (738, 507),
        (570, 751),
    ]

    make_poly().save(os.path.join(OUT_DIR, "POLY.png"))
    make_m1().save(os.path.join(OUT_DIR, "M1.png"))
    make_via1(vias).save(os.path.join(OUT_DIR, "VIA1.png"))
    make_m2().save(os.path.join(OUT_DIR, "M2.png"))

    annotations = [
        {
            "id": "dev_inv_0",
            "kind": "device",
            "label": "INV_X1",
            "layerId": "POLY",
            "net": "DATA_0",
            "color": "#38bdf8",
            "confidence": 0.98,
            "source": "manual",
            "x": 120,
            "y": 140,
            "width": 200,
            "height": 140,
            "notes": "Input inverter cell (row 0)",
        },
        {
            "id": "dev_nand_0",
            "kind": "device",
            "label": "NAND2_X1",
            "layerId": "POLY",
            "net": "CLK",
            "color": "#38bdf8",
            "confidence": 0.95,
            "source": "unet",
            "x": 360,
            "y": 140,
            "width": 220,
            "height": 140,
            "notes": "Gated clock NAND cell",
        },
        {
            "id": "dev_dff_0",
            "kind": "device",
            "label": "DFF_Q0",
            "layerId": "POLY",
            "net": "CLK",
            "color": "#38bdf8",
            "confidence": 0.93,
            "source": "unet",
            "x": 400,
            "y": 400,
            "width": 220,
            "height": 150,
            "notes": "Scan flip-flop stage 0",
        },
        {
            "id": "via_vdd_0",
            "kind": "via",
            "label": "V1_VDD_0",
            "layerId": "VIA1",
            "net": "VDD",
            "color": "#facc15",
            "confidence": 0.99,
            "source": "manual",
            "x": 107,
            "y": 123,
        },
        {
            "id": "via_vdd_1",
            "kind": "via",
            "label": "V1_VDD_1",
            "layerId": "VIA1",
            "net": "VDD",
            "color": "#facc15",
            "confidence": 0.99,
            "source": "manual",
            "x": 107,
            "y": 383,
        },
        {
            "id": "via_clk_0",
            "kind": "via",
            "label": "V1_CLK_0",
            "layerId": "VIA1",
            "net": "CLK",
            "color": "#facc15",
            "confidence": 0.97,
            "source": "klayout",
            "x": 423,
            "y": 247,
        },
        {
            "id": "via_clk_1",
            "kind": "via",
            "label": "V1_CLK_1",
            "layerId": "VIA1",
            "net": "CLK",
            "color": "#facc15",
            "confidence": 0.96,
            "source": "klayout",
            "x": 423,
            "y": 477,
        },
        {
            "id": "via_data_0",
            "kind": "via",
            "label": "V1_DATA_0",
            "layerId": "VIA1",
            "net": "DATA_0",
            "color": "#facc15",
            "confidence": 0.92,
            "source": "unet",
            "x": 250,
            "y": 217,
        },
        {
            "id": "wire_clk_spine",
            "kind": "wire",
            "label": "M2_CLK_SPINE",
            "layerId": "M2",
            "net": "CLK",
            "color": "#fb923c",
            "confidence": 0.96,
            "source": "manual",
            "points": [
                {"x": 423, "y": 110},
                {"x": 423, "y": 477},
                {"x": 738, "y": 477},
            ],
        },
        {
            "id": "wire_data_bus",
            "kind": "wire",
            "label": "M1_DATA_0",
            "layerId": "M1",
            "net": "DATA_0",
            "color": "#4ade80",
            "confidence": 0.94,
            "source": "manual",
            "points": [
                {"x": 160, "y": 217},
                {"x": 250, "y": 217},
                {"x": 420, "y": 217},
            ],
        },
        {
            "id": "wire_vdd_trunk",
            "kind": "wire",
            "label": "M2_VDD_TRUNK",
            "layerId": "M2",
            "net": "VDD",
            "color": "#a78bfa",
            "confidence": 0.99,
            "source": "manual",
            "points": [
                {"x": 107, "y": 80},
                {"x": 107, "y": 900},
            ],
        },
    ]

    nets = [
        {
            "id": "net_vdd",
            "name": "VDD",
            "color": "#a78bfa",
            "kind": "power",
            "annotationIds": ["via_vdd_0", "via_vdd_1", "wire_vdd_trunk"],
            "notes": "Primary 1.8V supply rail",
        },
        {
            "id": "net_clk",
            "name": "CLK",
            "color": "#fb923c",
            "kind": "clock",
            "annotationIds": ["dev_nand_0", "dev_dff_0", "via_clk_0", "via_clk_1", "wire_clk_spine"],
            "notes": "Main core clock tree spine",
        },
        {
            "id": "net_data_0",
            "name": "DATA_0",
            "color": "#4ade80",
            "kind": "signal",
            "annotationIds": ["dev_inv_0", "via_data_0", "wire_data_bus"],
            "notes": "Stage-0 datapath signal",
        },
    ]

    stack = {
        "schemaVersion": "1.0",
        "name": "Demo Chip (POLY/M1/VIA1/M2)",
        "description": "Synthetic 4-layer IC reverse-engineering stack fixture for orca-ic-re-viewer.",
        "width": W,
        "height": H,
        "pixelSizeUm": PIXEL_SIZE_UM,
        "annotationsFile": "annotations.json",
        "layers": [
            {
                "id": "POLY",
                "name": "POLY (Gate / Diffusion)",
                "type": "image",
                "src": "POLY.png",
                "visible": True,
                "opacity": 1.0,
                "zIndex": 0,
            },
            {
                "id": "M1",
                "name": "M1 (Local Interconnect)",
                "type": "image",
                "src": "M1.png",
                "visible": True,
                "opacity": 0.85,
                "zIndex": 1,
            },
            {
                "id": "VIA1",
                "name": "VIA1 (Contacts)",
                "type": "image",
                "src": "VIA1.png",
                "visible": True,
                "opacity": 0.95,
                "zIndex": 2,
            },
            {
                "id": "M2",
                "name": "M2 (Global Routing)",
                "type": "image",
                "src": "M2.png",
                "visible": True,
                "opacity": 0.72,
                "zIndex": 3,
            },
        ],
        "annotations": annotations,
        "nets": nets,
        "metadata": {
            "node": "synthetic-180nm-demo",
            "generator": "generate_demo_chip.py",
        },
    }

    annotations_file = {
        "schemaVersion": "1.0",
        "stackName": stack["name"],
        "pixelSizeUm": PIXEL_SIZE_UM,
        "annotations": annotations,
        "nets": nets,
        "metadata": {
            "source": "generate_demo_chip.py",
        },
    }

    with open(os.path.join(OUT_DIR, "stack.re.json"), "w", encoding="utf-8") as f:
        json.dump(stack, f, indent=2)
        f.write("\n")

    with open(os.path.join(OUT_DIR, "annotations.json"), "w", encoding="utf-8") as f:
        json.dump(annotations_file, f, indent=2)
        f.write("\n")

    print(f"Generated demo chip fixture in {OUT_DIR}: POLY.png, M1.png, VIA1.png, M2.png, stack.re.json, annotations.json")


if __name__ == "__main__":
    main()
