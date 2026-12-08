"""Vehicle decal atlas: per-archetype planar projections packed into one PNG.

Each decal-carrying vehicle gets five regions (its two sides, top, front and
rear), sized from its bounding box at a pixels-per-metre density and packed
into one ATLAS_W x ATLAS_H image. Faces are projected into the region their
normal points at (decal_uvs). Painters draw in the car's own metres through a
CarDecals (rects, discs, pixel-font text), and the game lays the atlas over the
per-car paint: RGB is the marking's colour, alpha how much of the paint it
covers.

Each region's (u, v) axes are what a viewer facing that side of the car sees
as right and up, so text reads the right way round on every side.
Blender axes: the car faces -Y, +X is the car's left.
"""
import math

import numpy as np

ATLAS_W, ATLAS_H = 2048, 1024
GAP = 2  # transparent pixels between regions, so mip levels don't bleed

AXES = {
    "xpos": ((0, 1, 0), (0, 0, 1)),  # viewer on the car's left (+X): the nose is on their left
    "xneg": ((0, -1, 0), (0, 0, 1)),
    "top": ((0, 1, 0), (-1, 0, 0)),  # from above, nose to the left
    "front": ((1, 0, 0), (0, 0, 1)),
    "rear": ((-1, 0, 0), (0, 0, 1)),
}
SIDES = ("xpos", "xneg")

# 5x7 pixel font, rows top to bottom.
FONT = {
    "A": ("01110", "10001", "10001", "11111", "10001", "10001", "10001"),
    "B": ("11110", "10001", "10001", "11110", "10001", "10001", "11110"),
    "C": ("01110", "10001", "10000", "10000", "10000", "10001", "01110"),
    "D": ("11110", "10001", "10001", "10001", "10001", "10001", "11110"),
    "E": ("11111", "10000", "10000", "11110", "10000", "10000", "11111"),
    "F": ("11111", "10000", "10000", "11110", "10000", "10000", "10000"),
    "I": ("01110", "00100", "00100", "00100", "00100", "00100", "01110"),
    "K": ("10001", "10010", "10100", "11000", "10100", "10010", "10001"),
    "L": ("10000", "10000", "10000", "10000", "10000", "10000", "11111"),
    "M": ("10001", "11011", "10101", "10101", "10001", "10001", "10001"),
    "N": ("10001", "11001", "10101", "10011", "10001", "10001", "10001"),
    "O": ("01110", "10001", "10001", "10001", "10001", "10001", "01110"),
    "P": ("11110", "10001", "10001", "11110", "10000", "10000", "10000"),
    "R": ("11110", "10001", "10001", "11110", "10100", "10010", "10001"),
    "S": ("01111", "10000", "10000", "01110", "00001", "00001", "11110"),
    "T": ("11111", "00100", "00100", "00100", "00100", "00100", "00100"),
    "U": ("10001", "10001", "10001", "10001", "10001", "10001", "01110"),
    "W": ("10001", "10001", "10001", "10101", "10101", "10101", "01010"),
    "X": ("10001", "10001", "01010", "00100", "01010", "10001", "10001"),
    "Y": ("10001", "10001", "01010", "00100", "00100", "00100", "00100"),
    "0": ("01110", "10011", "10101", "10101", "10101", "11001", "01110"),
    "1": ("00100", "01100", "00100", "00100", "00100", "00100", "01110"),
    "2": ("01110", "10001", "00001", "00110", "01000", "10000", "11111"),
    "3": ("11110", "00001", "00001", "01110", "00001", "00001", "11110"),
    "4": ("00010", "00110", "01010", "10010", "11111", "00010", "00010"),
    "5": ("11111", "10000", "11110", "00001", "00001", "10001", "01110"),
    "6": ("00110", "01000", "10000", "11110", "10001", "10001", "01110"),
    "7": ("11111", "00001", "00010", "00100", "01000", "01000", "01000"),
    "8": ("01110", "10001", "10001", "01110", "10001", "10001", "01110"),
    "9": ("01110", "10001", "10001", "01111", "00001", "00010", "01100"),
    " ": ("00000",) * 7,
}


def _dot(p, a):
    return p[0] * a[0] + p[1] * a[1] + p[2] * a[2]


class CarDecals:
    """One vehicle's regions in the atlas, and drawing in its own metres."""

    def __init__(self, arch, lo, hi, ppm, margin=0.06):
        self.arch, self.ppm = arch, ppm
        corners = [(x, y, z) for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]
        self.range = {}
        for name, (u, v) in AXES.items():
            us = [_dot(c, u) for c in corners]
            vs = [_dot(c, v) for c in corners]
            self.range[name] = (min(us) - margin, max(us) + margin, min(vs) - margin, max(vs) + margin)
        self.px = {}  # region -> (x0, y0) in the atlas, set by pack()
        self.img = None

    def size(self, name, scale):
        u0, u1, v0, v1 = self.range[name]
        return math.ceil((u1 - u0) * self.ppm * scale), math.ceil((v1 - v0) * self.ppm * scale)

    # ---- projection

    def to_px(self, name, a, b):
        u0, _u1, v0, _v1 = self.range[name]
        x0, y0 = self.px[name]
        return x0 + (a - u0) * self.ppm * self.scale, y0 + (b - v0) * self.ppm * self.scale

    def local(self, name, p):
        u, v = AXES[name]
        return _dot(p, u), _dot(p, v)

    def uv(self, name, p):
        a, b = self.local(name, p)
        x, y = self.to_px(name, a, b)
        w, h = self.size(name, self.scale)
        x0, y0 = self.px[name]
        x = min(max(x, x0), x0 + w)
        y = min(max(y, y0), y0 + h)
        return x / ATLAS_W, y / ATLAS_H

    @staticmethod
    def region_for(n):
        """Region a face with world normal n projects into."""
        axis = max(range(3), key=lambda i: abs(n[i]))
        if axis == 0:
            return "xpos" if n[0] > 0 else "xneg"
        if axis == 2:
            return "top"
        return "front" if n[1] < 0 else "rear"

    # ---- drawing (local region coordinates)

    def _blend(self, xa, xb, ya, yb, rgba, mask=None):
        img = self.img
        xa, ya = max(xa, 0), max(ya, 0)
        xb, yb = min(xb, ATLAS_W), min(yb, ATLAS_H)
        if xb <= xa or yb <= ya:
            return
        dst = img[ya:yb, xa:xb]
        sa = np.full(dst.shape[:2], rgba[3], np.float32)
        if mask is not None:
            sa *= mask[: yb - ya, : xb - xa]
        da = dst[..., 3]
        oa = sa + da * (1 - sa)
        safe = np.where(oa > 0, oa, 1)
        for c in range(3):
            dst[..., c] = (rgba[c] * sa + dst[..., c] * da * (1 - sa)) / safe
        dst[..., 3] = oa

    def rect_local(self, name, a0, a1, b0, b1, rgba):
        x0, y0 = self.to_px(name, min(a0, a1), min(b0, b1))
        x1, y1 = self.to_px(name, max(a0, a1), max(b0, b1))
        xa, ya = int(round(x0)), int(round(y0))
        self._blend(xa, max(int(round(x1)), xa + 1), ya, max(int(round(y1)), ya + 1), rgba)

    def disc_local(self, name, a, b, r, rgba, upper_only=False):
        cx, cy = self.to_px(name, a, b)
        rp = r * self.ppm * self.scale
        xa, xb = int(cx - rp) - 1, int(cx + rp) + 2
        ya, yb = int(cy - (0 if upper_only else rp)) - 1, int(cy + rp) + 2
        ys, xs = np.mgrid[ya:yb, xa:xb].astype(np.float32)
        mask = (((xs + 0.5 - cx) ** 2 + (ys + 0.5 - cy) ** 2) <= rp * rp).astype(np.float32)
        if upper_only:
            mask *= (ys + 0.5 >= cy)
        if xa < 0 or ya < 0:
            mask = mask[max(-ya, 0):, max(-xa, 0):]
        self._blend(xa, xb, ya, yb, rgba, mask)

    def text_local(self, name, word, a, b, height, rgba):
        """Centred pixel-font text; height is the cap height in metres."""
        cell = height / 7
        width = (len(word) * 6 - 1) * cell
        left, top = a - width / 2, b + height / 2
        for i, ch in enumerate(word):
            glyph = FONT[ch]
            for row, bits in enumerate(glyph):
                for col, bit in enumerate(bits):
                    if bit == "1":
                        x = left + (i * 6 + col) * cell
                        y = top - (row + 1) * cell
                        self.rect_local(name, x, x + cell, y, y + cell, rgba)

    # ---- drawing in car coordinates (Blender metres)

    def side(self, y0, y1, z0, z1, rgba):
        """A rect on both sides, y along the car, z up."""
        for s in SIDES:
            a0, _ = self.local(s, (0, y0, 0))
            a1, _ = self.local(s, (0, y1, 0))
            self.rect_local(s, a0, a1, z0, z1, rgba)

    def side_disc(self, y, z, r, rgba, upper_only=False):
        for s in SIDES:
            a, _ = self.local(s, (0, y, 0))
            self.disc_local(s, a, z, r, rgba, upper_only)

    def side_text(self, word, y, z, height, rgba):
        for s in SIDES:
            a, _ = self.local(s, (0, y, 0))
            self.text_local(s, word, a, z, height, rgba)

    def top(self, y0, y1, x0, x1, rgba):
        a0, b0 = self.local("top", (x0, y0, 0))
        a1, b1 = self.local("top", (x1, y1, 0))
        self.rect_local("top", a0, a1, b0, b1, rgba)

    def top_text(self, word, y, x, height, rgba):
        a, b = self.local("top", (x, y, 0))
        self.text_local("top", word, a, b, height, rgba)

    def end(self, name, x0, x1, z0, z1, rgba):
        """A rect on the front or rear, x across, z up."""
        a0, _ = self.local(name, (x0, 0, 0))
        a1, _ = self.local(name, (x1, 0, 0))
        self.rect_local(name, a0, a1, z0, z1, rgba)

    def end_text(self, name, word, x, z, height, rgba):
        a, _ = self.local(name, (x, 0, 0))
        self.text_local(name, word, a, z, height, rgba)


def pack(decals):
    """Shelf-pack every vehicle's regions; shrinks all densities together until they fit."""
    scale = 1.0
    while True:
        boxes = sorted(((d, n) + d.size(n, scale) for d in decals for n in AXES), key=lambda t: -t[3])
        x = y = shelf = 0
        placed = {}
        ok = True
        for d, n, w, h in boxes:
            if x + w + GAP > ATLAS_W:
                x, y, shelf = 0, y + shelf + GAP, 0
            if y + h + GAP > ATLAS_H:
                ok = False
                break
            placed[(d, n)] = (x + GAP, y + GAP)
            x += w + GAP
            shelf = max(shelf, h)
        if ok:
            break
        scale *= 0.95
    img = np.zeros((ATLAS_H, ATLAS_W, 4), np.float32)
    for (d, n), p in placed.items():
        d.px[n] = p
    for d in decals:
        d.scale, d.img = scale, img
    used = sum(w * h for _d, _n, w, h in boxes)
    print(f"decal atlas: {len(decals)} vehicles, density x{scale:.2f}, {used / (ATLAS_W * ATLAS_H):.0%} covered")
    return img


def decal_uvs(obj, d, to_root):
    """Planar-project every face of obj into d's regions (to_root: obj's matrix in the vehicle root's frame)."""
    me = obj.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    uvs = me.uv_layers.active.data
    rot = to_root.to_3x3()
    for poly in me.polygons:
        name = CarDecals.region_for(rot @ poly.normal)
        for li in poly.loop_indices:
            uvs[li].uv = d.uv(name, to_root @ me.vertices[me.loops[li].vertex_index].co)


def save_png(img, path, bpy):
    image = bpy.data.images.new("vehicle_decals", ATLAS_W, ATLAS_H, alpha=True)
    image.alpha_mode = "STRAIGHT"
    image.pixels.foreach_set(img.ravel())
    image.filepath_raw = str(path)
    image.file_format = "PNG"
    image.save()
    print(f"painted {path}")
