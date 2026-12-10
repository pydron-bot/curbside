"""Parametric vehicles, one root per archetype in vehicles.glb.

Cars (CARS) are shaped: a side profile (sloped bonnet and boot, bumpers, real
wheel arches) extruded across the width with rounded shoulders, a tumblehome
greenhouse with pillars, mirrors and rimmed wheels. Trucks (TRUCKS) are cab
and body kits. Both carry decals: their faces get UVs into
vehicle_decals.png (lib/decals.py), painted here per archetype (seams,
grilles, plates, liveries, lettering); a root with the custom property
"decals" tells the game to use them. Bikes (BIKES) have none.

Material names are a contract with the game (src/render/vehicleModels.ts):
  "paint"      tinted per car at runtime (decals lie over it)
  "glass", "tyre", "headlight", "taillight", "trim", fixed colours
Wheel objects are named "<arch>_wheel_FL/FR/RL/RR".
"""
import math
from pathlib import Path

import bmesh
import bpy

from lib.common import box, cylinder, export_glb, hull, ico, material, render_thumbnail, reset_scene, rotate, shade_flat
from lib.decals import CarDecals, decal_uvs, pack, save_png

THUMBS = Path(__file__).resolve().parents[1] / "thumbs"

# Decal densities, pixels per metre (pack() shrinks them together if the atlas overflows).
CAR_PPM, TRUCK_PPM = 64, 40
# Northridge's big trucks: plain liveries, so coarser, leaving the atlas's room to the city's.
COUNTRY_PPM = 24

# Cabin side cells: paint (pillars) or glass, cut along the greenhouse from windscreen to rear window.
P, G = "paint", "glass"

# Dimensions in metres; Blender Y runs along the car, front = -Y. Profile keys (all z are heights):
#   floor    underside        bump  bumper line      tail  top of the tail     deck  boot lid
#   deck_y   rear-window base cowl  windscreen base  hood_r/hood_f bonnet at the cowl / at the nose
#   nose     top of the nose  axle  half the wheelbase
# cab: greenhouse from (cowl, z0) up to a roof from yt0 to yt1 at zt, narrowing from hw_low to hw_top.
# doors: door shut lines along y (front edge of the first door ... back edge of the last).
SEDAN = dict(
    length=4.4, width=1.9, wheel_r=0.34, axle=1.35, floor=0.3,
    bump=0.58, tail=0.78, deck=0.94, deck_y=1.3, cowl=-0.85, hood_r=0.93, hood_f=0.8, nose=0.7,
    cab=dict(z0=0.91, yt0=-0.28, yt1=0.78, zt=1.4, hw_low=0.83, hw_top=0.66,
             cuts=((0, P), (0.07, G), (0.5, P), (0.55, G), (0.84, P))),
    doors=(-0.86, 0.18, 1.05), sunroof=True,
)

CARS = {
    "sedan": SEDAN,
    # Two-door hatch: short bonnet, roof running back to a steep tailgate.
    "compact": dict(
        length=3.8, width=1.75, wheel_r=0.31, axle=1.2, floor=0.28,
        bump=0.52, tail=0.84, deck=0.9, deck_y=1.74, cowl=-0.55, hood_r=0.88, hood_f=0.76, nose=0.66,
        cab=dict(z0=0.86, yt0=-0.02, yt1=1.42, zt=1.52, hw_low=0.78, hw_top=0.64,
                 cuts=((0, P), (0.08, G), (0.6, P), (0.66, G), (0.88, P))),
        doors=(-0.52, 0.55), hatch=True,
    ),
    # Low wedge: long bonnet, small cabin, fastback to a short tail, a wing, side intakes.
    "sports": dict(
        length=4.4, width=1.95, wheel_r=0.31, axle=1.3, floor=0.24, arch_gap=0.07, bevel=0.06,
        bump=0.46, tail=0.66, deck=0.76, deck_y=1.6, cowl=-0.6, hood_r=0.78, hood_f=0.72, nose=0.6,
        cab=dict(z0=0.74, yt0=-0.05, yt1=0.6, zt=1.13, hw_low=0.84, hw_top=0.6,
                 cuts=((0, P), (0.1, G), (0.58, P))),
        doors=(-0.56, 0.62), wing=True, intakes=True,
    ),
    # Long bonnet with a scoop, short fastback cabin set well back, ducktail, racing stripes.
    "muscle": dict(
        length=4.8, width=1.95, wheel_r=0.35, axle=1.425, floor=0.28,
        bump=0.52, tail=0.76, deck=0.88, deck_y=1.5, cowl=-0.3, hood_r=0.9, hood_f=0.82, nose=0.72,
        cab=dict(z0=0.86, yt0=0.2, yt1=0.95, zt=1.3, hw_low=0.82, hw_top=0.64,
                 cuts=((0, P), (0.08, G), (0.62, P), (0.68, G), (0.86, P))),
        doors=(-0.26, 0.95), scoop=True, ducktail=True, stripes=True,
    ),
    "taxi": dict(SEDAN, length=4.5, axle=1.375, sunroof=False, taxi=True),
    "police": dict(SEDAN, length=4.5, axle=1.375, sunroof=False, police=True, pushbar=True),
    # Tall boxy SUV: near-vertical tailgate, roof rails, push bar, light bar.
    "police_suv": dict(
        length=4.9, width=2.0, wheel_r=0.4, axle=1.45, floor=0.42,
        bump=0.8, tail=1.12, deck=1.24, deck_y=2.3, cowl=-1.15, hood_r=1.24, hood_f=1.12, nose=1.02,
        cab=dict(z0=1.22, yt0=-0.55, yt1=2.18, zt=1.93, hw_low=0.9, hw_top=0.8,
                 cuts=((0, P), (0.07, G), (0.36, P), (0.4, G), (0.68, P), (0.72, G), (0.95, P))),
        doors=(-1.1, 0.0, 1.05), police=True, pushbar=True, rails=True, tall_lamps=True,
    ),
    # Cab up front, open bed behind it: the profile steps down to the bed floor.
    "pickup": dict(
        length=4.9, width=2.0, wheel_r=0.4, axle=1.5, floor=0.42, arch_gap=0.06,
        bump=0.8, tail=0.97, deck=1.14, deck_y=0.12, cowl=-1.15, nose=0.98,
        high=[(2.42, 0.55), (2.45, 0.8), (2.43, 0.97), (0.14, 0.97), (0.12, 1.14),
              (-1.15, 1.15), (-1.75, 1.1), (-2.32, 1.05), (-2.44, 0.98), (-2.45, 0.72), (-2.39, 0.52)],
        cab=dict(z0=1.12, yt0=-0.55, yt1=0.04, zt=1.84, hw_low=0.9, hw_top=0.8,
                 cuts=((0, P), (0.1, G), (0.62, P), (0.68, G), (0.9, P))),
        doors=(-1.1, 0.0), bed=True, tall_lamps=True,
    ),
    # Panel van: short steep bonnet, tall body to a flat back, glass only in the cab doors.
    "van": dict(
        length=4.8, width=2.0, wheel_r=0.38, axle=1.5, floor=0.38,
        bump=0.64, tail=1.3, deck=1.34, deck_y=2.36, cowl=-1.5, hood_r=1.3, hood_f=1.06, nose=0.94,
        cab=dict(z0=1.28, yt0=-0.8, yt1=2.34, zt=2.18, hw_low=0.96, hw_top=0.9,
                 cuts=((0, P), (0.04, G), (0.22, P)), rear_glass=False),
        doors=(-1.48, -0.55), van=True, tall_lamps=True,
    ),
    # Stretched sedan: three side windows, chrome strip.
    "limo": dict(
        SEDAN, length=6.8, width=1.95, axle=2.3, deck_y=2.35, cowl=-1.95, sunroof=False, chrome=True,
        cab=dict(z0=0.91, yt0=-1.4, yt1=1.85, zt=1.4, hw_low=0.82, hw_top=0.68,
                 cuts=((0, P), (0.05, G), (0.3, P), (0.33, G), (0.62, P), (0.65, G), (0.9, P))),
        doors=(-1.95, -0.85, 0.75, 1.9),
    ),
    # Northridge's station wagon: the roof runs to a near-upright tailgate, wood-panel sides, a roof rack.
    "wagon": dict(
        SEDAN, length=5.0, axle=1.5, tail=0.86, deck=0.93, deck_y=2.34, sunroof=False, hatch=True, rails=True,
        wagon=True,
        cab=dict(z0=0.91, yt0=-0.28, yt1=2.2, zt=1.45, hw_low=0.83, hw_top=0.68,
                 cuts=((0, P), (0.06, G), (0.36, P), (0.4, G), (0.66, P), (0.7, G), (0.95, P))),
        doors=(-0.86, 0.18, 1.12),
    ),
}

# Cab-over-body vehicles: built by build_truck(); wheels list axle Y positions (front first).
TRUCKS = {
    "bus": dict(length=12.0, width=2.55, height=3.0, clearance=0.35, wheel_r=0.5, axles=(-3.9, 3.6), kind="bus"),
    "ambulance": dict(length=6.0, width=2.15, height=2.75, clearance=0.4, wheel_r=0.42, axles=(-1.95, 1.75),
                      cab_len=1.9, cab_h=1.3, kind="box", lightbar=True, stripe="amb_red"),
    "firetruck": dict(length=9.2, width=2.5, height=3.0, clearance=0.45, wheel_r=0.52, axles=(-3.0, 2.0, 3.35),
                      cab_len=2.6, cab_h=1.4, kind="fire", lightbar=True),
    # Armoured van: short cab, slab-sided body with slit windows, push bar, roof bar. Paint it dark at spawn.
    "swat": dict(length=6.0, width=2.2, height=2.65, clearance=0.42, wheel_r=0.44, axles=(-2.0, 1.85),
                 cab_len=1.7, cab_h=1.25, kind="swat", lightbar=True),
    # Tow crew's truck: cab, low deck, boom and hook at the back, amber beacon.
    "tow_truck": dict(length=6.3, width=2.2, height=1.25, clearance=0.45, wheel_r=0.45, axles=(-2.05, 1.75),
                      cab_len=2.1, cab_h=1.3, kind="tow"),
    # Pastel paint, serving hatch with a striped awning, a giant cone on the roof.
    "ice_cream_van": dict(length=5.4, width=2.1, height=2.55, clearance=0.38, wheel_r=0.4, axles=(-1.8, 1.65),
                          cab_len=1.6, cab_h=1.15, kind="icecream"),
    "garbage_truck": dict(length=8.6, width=2.5, height=3.2, clearance=0.45, wheel_r=0.52,
                          axles=(-2.85, 2.0, 3.35), cab_len=2.3, cab_h=1.35, kind="garbage"),
    # Northridge's plough truck: orange cab, salt hopper, an angled blade ahead of the nose, amber light bar.
    "snowplough": dict(length=7.6, width=2.5, height=2.9, clearance=0.45, wheel_r=0.5, axles=(-2.35, 2.05),
                       cab_len=2.2, cab_h=1.35, kind="plough"),
}

# Decal colours (sRGB, alpha = how much they cover the paint).
SEAM = (0.03, 0.03, 0.04, 0.6)
DARK = (0.05, 0.05, 0.055, 0.92)
GLINT = (1, 1, 1, 0.22)
BLACK = (0.035, 0.035, 0.04, 1)
WHITE = (0.95, 0.95, 0.93, 1)
GLASSY = (0.08, 0.1, 0.14, 1)
WELL = (0.04, 0.04, 0.045, 0.95)
RED = (0.78, 0.08, 0.07, 1)
AMBER = (0.98, 0.78, 0.12, 1)


def wheel(name, radius, width, location, mat):
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=radius, depth=width, location=location,
                                        rotation=(0, 1.5707963, 0))
    obj = bpy.context.active_object
    obj.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.append(mat)
    shade_flat(obj)
    return obj


def rimmed_wheel(name, radius, width, location, side, mats):
    """Tyre with a silver rim and dark hub on its outer face; one object, origin at the hub."""
    tyre = wheel(name, radius, width, location, mats["tyre"])
    tyre.data.materials.append(mats["chrome"])
    tyre.data.materials.append(mats["trim"])
    bm = bmesh.new()
    bm.from_mesh(tyre.data)
    for r, n, off, mat in ((radius * 0.66, 12, 0.006, 1), (radius * 0.24, 6, 0.012, 2)):
        x = side * (width / 2 + off)
        ring = [bm.verts.new((x, r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n)))
                for i in range(n)]
        # Counter-clockwise seen from outside, so the disc faces out.
        bm.faces.new(ring if side > 0 else ring[::-1]).material_index = mat
    bm.normal_update()
    bm.to_mesh(tyre.data)
    bm.free()
    shade_flat(tyre)
    return tyre


def _apply_modifiers(obj):
    bpy.context.view_layer.objects.active = obj
    for mod in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def _mesh(name, bm, mats):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    for m in mats:
        obj.data.materials.append(m)
    shade_flat(obj)
    return obj


# ---------------------------------------------------------------- shaped cars

def _arch(yc, r, zc, floor, steps=8):
    """Wheel-arch cut-out along the underside: a half circle over the hub."""
    pts = [(yc - r, floor)] if zc > floor + 0.005 else []
    for i in range(steps + 1):
        a = math.pi * (1 - i / steps)
        pts.append((yc + r * math.cos(a), max(zc + r * math.sin(a), floor)))
    return pts + ([(yc + r, floor)] if zc > floor + 0.005 else [])


def car_profile(s):
    """The upper outline (y, z), rear bumper over the roofline to the front bumper."""
    if "high" in s:
        return s["high"]
    hl, fl, cowl = s["length"] / 2, s["floor"], s["cowl"]
    pts = [(hl - 0.03, fl + 0.1), (hl, s["bump"]), (hl - 0.03, s["tail"])]
    if s["deck_y"] < hl - 0.35:
        pts.append((hl - 0.17, s["deck"] - 0.04))
    pts.append((s["deck_y"], s["deck"]))
    return pts + [(cowl, s["hood_r"]), (cowl - (cowl + hl) * 0.6, (s["hood_r"] + s["hood_f"]) / 2 + 0.01),
                  (-hl + 0.13, s["hood_f"]), (-hl + 0.01, s["nose"]), (-hl, s["bump"] - 0.06),
                  (-hl + 0.06, fl + 0.08)]


def profile_z(high, y):
    """Height of the upper outline at y (the highest segment over it)."""
    zs = []
    for (y0, z0), (y1, z1) in zip(high, high[1:]):
        if min(y0, y1) <= y <= max(y0, y1) and abs(y1 - y0) > 1e-6:
            zs.append(z0 + (z1 - z0) * (y - y0) / (y1 - y0))
    return max(zs) if zs else None


def car_body(arch, s, mats):
    """Profile extruded across the width; shoulders, nose and tail rounded, arches left sharp."""
    hl, fl, hw = s["length"] / 2, s["floor"], s["width"] / 2
    wr, r, bevel = s["wheel_r"], s["wheel_r"] + s.get("arch_gap", 0.08), s.get("bevel", 0.075)
    high = car_profile(s)
    for yc in (-s["axle"], s["axle"]):  # an arch over the outline would fold the side panel
        for k in range(9):
            y = yc - r + 2 * r * k / 8
            top = profile_z(high, y)
            if top is None or top - bevel - 0.01 < wr + math.sqrt(max(r * r - (y - yc) ** 2, 0)):
                raise ValueError(f"{arch}: wheel arch at y={y:.2f} reaches the profile ({top})")
    low = [(-hl + 0.12, fl)] + _arch(-s["axle"], r, wr, fl) + _arch(s["axle"], r, wr, fl) + [(hl - 0.1, fl)]
    pts = low + high
    n, n_low = len(pts), len(low)
    bm = bmesh.new()
    left = [bm.verts.new((-hw, y, z)) for y, z in pts]
    right = [bm.verts.new((hw, y, z)) for y, z in pts]
    bm.faces.new(left)
    bm.faces.new(list(reversed(right)))
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((left[i], left[j], right[j], right[i]))
        f.material_index = 1 if (i < n_low and j < n_low and j != 0) else 0  # underside, wheel wells: trim
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    rim = [bm.edges.get((side[i], side[(i + 1) % n])) for side in (left, right) for i in range(n_low, n - 1)]
    bmesh.ops.bevel(bm, geom=rim, offset=bevel, segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)
    return _mesh(f"{arch}_body", bm, [mats["paint"], mats["trim"]])


def car_cabin(arch, s, mats):
    """Greenhouse: glass with paint pillars (the cab's cuts), a roof rail and the roof."""
    c = s["cab"]
    z0, zt, hw_low, hw_top = c["z0"], c["zt"], c["hw_low"], c["hw_top"]
    yb0, yb1, yt0, yt1 = s["cowl"], s["deck_y"], c["yt0"], c["yt1"]
    PAINT, GLASS = 0, 1
    bm = bmesh.new()

    def lerp(a, b, t):
        return tuple(a[k] + (b[k] - a[k]) * t for k in range(3))

    cuts = list(c["cuts"]) + [(1.0, None)]
    for sx in (-1, 1):
        b0, b1 = (sx * hw_low, yb0, z0), (sx * hw_low, yb1, z0)
        t0, t1 = (sx * hw_top, yt0, zt), (sx * hw_top, yt1, zt)
        for (u0, kind), (u1, _) in zip(cuts, cuts[1:]):
            for v0, v1, band in ((0.0, c.get("rail", 0.86), kind), (c.get("rail", 0.86), 1.0, P)):
                quad = [lerp(lerp(b0, b1, u), lerp(t0, t1, u), v) for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))]
                bm.faces.new([bm.verts.new(q) for q in quad]).material_index = PAINT if band == P else GLASS
    for yb, yt, mat in ((yb0, yt0, GLASS), (yb1, yt1, GLASS if c.get("rear_glass", True) else PAINT)):
        quad = [(-hw_low, yb, z0), (hw_low, yb, z0), (hw_top, yt, zt), (-hw_top, yt, zt)]
        bm.faces.new([bm.verts.new(q) for q in quad]).material_index = mat
    roof = [(-hw_top, yt0, zt), (hw_top, yt0, zt), (hw_top, yt1, zt), (-hw_top, yt1, zt)]
    bm.faces.new([bm.verts.new(q) for q in roof]).material_index = PAINT
    # Loose faces: orient each outward from the greenhouse's middle.
    centre = (0.0, (yb0 + yb1 + yt0 + yt1) / 4, (z0 + zt) / 2)
    for f in bm.faces:
        f.normal_update()
        m = f.calc_center_median()
        if sum(f.normal[k] * (m[k] - centre[k]) for k in range(3)) < 0:
            f.normal_flip()
    return _mesh(f"{arch}_cabin", bm, [mats["paint"], mats["glass"]])


def build_car(arch, s, mats):
    root = bpy.data.objects.new(arch, None)
    bpy.context.scene.collection.objects.link(root)
    W, hl, hw, fl = s["width"], s["length"] / 2, s["width"] / 2, s["floor"]
    c = s["cab"]
    high = car_profile(s)
    parts = [car_body(arch, s, mats), car_cabin(arch, s, mats)]

    for sx in (-1, 1):
        side = "L" if sx > 0 else "R"
        parts.append(box(f"{arch}_head_{side}", (W * 0.242, 0.1, 0.12), (sx * W * 0.305, -hl - 0.01, s["nose"] - 0.035),
                         mats["headlight"], bevel=0.02))
        if s.get("tall_lamps"):  # upright lamps on the rear corners
            parts.append(box(f"{arch}_tail_{side}", (0.16, 0.08, 0.36), (sx * (hw - 0.13), hl + 0.01, s["tail"] - 0.25),
                             mats["taillight"], bevel=0.02))
        else:
            parts.append(box(f"{arch}_tail_{side}", (W * 0.263, 0.08, 0.13), (sx * W * 0.316, hl + 0.015, s["tail"] - 0.09),
                             mats["taillight"], bevel=0.02))
        parts.append(box(f"{arch}_mirror_{side}", (0.13, 0.09, 0.1), (sx * (hw - 0.03), s["cowl"] + 0.19, c["z0"] + 0.09),
                         mats["paint"], bevel=0.02))
        parts.append(box(f"{arch}_mirror_glass_{side}", (0.1, 0.01, 0.07), (sx * (hw - 0.025), s["cowl"] + 0.24, c["z0"] + 0.09),
                         mats["trim"]))
    parts.append(box(f"{arch}_lip_F", (W * 0.92, 0.12, 0.08), (0, -hl + 0.02, fl + 0.05), mats["trim"]))
    parts.append(box(f"{arch}_lip_R", (W * 0.9, 0.12, 0.1), (0, hl - 0.02, fl + 0.06), mats["trim"]))

    roof_mid = (c["yt0"] + c["yt1"]) / 2
    if s.get("police"):
        # Towards the front of the roof, leaving room behind it for the unit number.
        parts += lightbar(arch, c["yt0"] + (0.45 if s.get("rails") else 0.22), c["zt"] + 0.08, mats)
    if s.get("pushbar"):
        parts.append(box(f"{arch}_pushbar", (W * 0.62, 0.1, 0.36), (0, -hl - 0.1, fl + 0.32), mats["trim"]))
        for x in (-0.4, 0.4):
            parts.append(box(f"{arch}_pushpost{x:+.1f}", (0.07, 0.14, 0.07), (x * W / 1.9, -hl - 0.03, fl + 0.32),
                             mats["trim"]))
    if s.get("taxi"):
        parts.append(box(f"{arch}_sign", (0.7, 0.22, 0.2), (0, roof_mid, c["zt"] + 0.1), mats["headlight"], bevel=0.03))
    if s.get("rails"):
        for x in (-1, 1):
            parts.append(box(f"{arch}_rail_{'L' if x > 0 else 'R'}", (0.05, c["yt1"] - c["yt0"] - 0.2, 0.05),
                             (x * (c["hw_top"] - 0.08), roof_mid, c["zt"] + 0.04), mats["trim"]))
    if s.get("wagon"):
        # Wood panels between and behind the arches under a chrome strip (fixed colours), and the rack's bars.
        ra = s["wheel_r"] + s.get("arch_gap", 0.08) + 0.05
        z0, z1 = fl + 0.15, c["z0"] - 0.1
        panels = []
        for sx in (-1, 1):
            for y0, y1 in ((-s["axle"] + ra, s["axle"] - ra), (s["axle"] + ra, hl - 0.12)):
                panels += [(sx, hw + 0.006, y0, y1, z0, z1, 0), (sx, hw + 0.006, y0, y1, z1, z1 + 0.035, 1)]
        parts.append(_side_panels(f"{arch}_wood", panels, [mats["wood"], mats["chrome"]]))
        for y in (c["yt0"] + 0.55, c["yt1"] - 0.45):
            parts.append(box(f"{arch}_rackbar{y:+.1f}", (2 * c["hw_top"] - 0.1, 0.05, 0.04), (0, y, c["zt"] + 0.085),
                             mats["trim"]))
    if s.get("wing"):
        wy = hl - 0.22
        wz = profile_z(high, wy) + 0.11
        parts.append(box(f"{arch}_wing", (W * 0.8, 0.24, 0.04), (0, wy, wz), mats["paint"], bevel=0.01))
        for x in (-0.55, 0.55):
            parts.append(box(f"{arch}_wingpost{x:+.1f}", (0.05, 0.1, 0.11), (x, wy, wz - 0.065), mats["trim"]))
    if s.get("scoop"):
        sy = (s["cowl"] - hl) / 2
        parts.append(box(f"{arch}_scoop", (0.55, 0.85, 0.1), (0, sy, profile_z(high, sy) + 0.04), mats["trim"], bevel=0.02))
    if s.get("ducktail"):
        parts.append(box(f"{arch}_spoiler", (W * 0.9, 0.24, 0.07), (0, hl - 0.18, s["deck"] - 0.02), mats["paint"]))
    if s.get("bed"):
        bed_front, bed_z, wall_h = 0.14, 0.97, 0.19
        bed_len = hl - 0.06 - bed_front
        bed_mid = bed_front + bed_len / 2
        for x in (-1, 1):
            parts.append(box(f"{arch}_bedwall_{'L' if x > 0 else 'R'}", (0.08, bed_len, wall_h),
                             (x * (hw - 0.04), bed_mid, bed_z + wall_h / 2), mats["paint"]))
        parts.append(box(f"{arch}_tailgate", (W, 0.08, wall_h), (0, hl - 0.06, bed_z + wall_h / 2), mats["paint"]))
        parts.append(box(f"{arch}_bedfloor", (W - 0.16, bed_len - 0.05, 0.02), (0, bed_mid, bed_z + 0.01), mats["trim"]))

    r = s["wheel_r"]
    for tag, x, y in (("FL", 1, -1), ("FR", -1, -1), ("RL", 1, 1), ("RR", -1, 1)):
        # Blender +X is the car's left when it faces -Y.
        parts.append(rimmed_wheel(f"{arch}_wheel_{tag}", r, 0.24, (x * (hw - 0.12), y * s["axle"], r), x, mats))
    for obj in parts:
        obj.parent = root
    return root, parts, lambda d: paint_car(d, s, high)


def _plate(d, region, x, z):
    d.end(region, x - 0.24, x + 0.24, z - 0.015, z + 0.125, (0.08, 0.08, 0.09, 1))
    d.end(region, x - 0.23, x + 0.23, z, z + 0.11, (0.9, 0.9, 0.86, 1))
    for i in range(6):  # unreadable glyph blocks: no real plate text
        gx = x - 0.18 + i * 0.065
        d.end(region, gx, gx + 0.04, z + 0.03, z + 0.08, (0.12, 0.14, 0.3, 1))


def paint_car(d, s, high):
    W, hl, fl, hw = s["width"], s["length"] / 2, s["floor"], s["width"] / 2
    c, doors, cowl, deck_y = s["cab"], s["doors"], s["cowl"], s["deck_y"]
    r = s["wheel_r"] + s.get("arch_gap", 0.08)

    def belt(y):
        return min(profile_z(high, y) or c["z0"], c["z0"] + 0.03)

    def seam_floor(y):
        for yc in (-s["axle"], s["axle"]):
            if abs(y - yc) < r:
                return s["wheel_r"] + math.sqrt(r * r - (y - yc) ** 2) + 0.03
        return fl + 0.07

    crease = fl + 0.56 * (c["z0"] - fl)

    # Liveries go down first; seams and fittings draw over them.
    if s.get("police") and not s.get("rails"):
        # Black and white: dark wings, bonnet, boot and ends; white doors and roof.
        d.side(-hl - 0.1, doors[0], fl - 0.05, c["z0"] + 0.05, BLACK)
        d.side(doors[-1], hl + 0.1, fl - 0.05, c["z0"] + 0.05, BLACK)
        d.top(-hl - 0.1, cowl, -hw - 0.1, hw + 0.1, BLACK)
        d.top(deck_y, hl + 0.1, -hw - 0.1, hw + 0.1, BLACK)
        for end in ("front", "rear"):
            d.end(end, -hw - 0.1, hw + 0.1, fl - 0.05, c["z0"] + 0.05, BLACK)
    if s.get("rails") and s.get("police"):
        # SUV: dark bonnet and sills, a blue band.
        d.top(-hl - 0.1, cowl, -hw - 0.1, hw + 0.1, BLACK)
        d.end("front", -hw - 0.1, hw + 0.1, fl - 0.05, c["z0"] + 0.05, BLACK)
        d.side(-hl - 0.1, hl + 0.1, fl - 0.05, fl + 0.24, BLACK)
        d.side(-hl, hl, c["z0"] - 0.2, c["z0"] - 0.13, (0.1, 0.25, 0.75, 1))
    if s.get("stripes"):
        for x0 in (-0.3, 0.1):
            d.top(-hl - 0.1, hl + 0.1, x0, x0 + 0.2, (0.96, 0.96, 0.94, 0.95))
            for end in ("front", "rear"):
                d.end(end, x0, x0 + 0.2, s["bump"] - 0.05, 1.5, (0.96, 0.96, 0.94, 0.95))

    # Sides: door shut lines and handles, sill, crease, fuel flap.
    for y in doors:
        d.side(y, y + 0.03, seam_floor(y), belt(y), SEAM)
    d.side(doors[0], doors[-1], fl + 0.06, fl + 0.09, SEAM)
    for y_next in doors[1:]:
        hy = y_next - 0.32
        d.side(hy, hy + 0.16, belt(hy) - 0.135, belt(hy) - 0.1, DARK)
        d.side(hy, hy + 0.16, belt(hy) - 0.1, belt(hy) - 0.085, GLINT)
    d.side(-s["axle"] + r, s["axle"] - r, fl, fl + 0.11, (0, 0, 0, 0.38))
    d.side(-hl + 0.05, hl - 0.05, crease, crease + 0.016, (0, 0, 0, 0.22))
    d.side(-hl + 0.05, hl - 0.05, crease + 0.016, crease + 0.032, (1, 1, 1, 0.2))
    fy = s["axle"] + 0.22
    if not s.get("bed") and fy + 0.17 < deck_y + 0.6:
        z1 = belt(fy) - 0.07
        for y0, y1, z0_, z1_ in ((fy, fy + 0.16, z1 - 0.1, z1 - 0.085), (fy, fy + 0.16, z1, z1 + 0.015),
                                 (fy, fy + 0.015, z1 - 0.1, z1), (fy + 0.16, fy + 0.175, z1 - 0.1, z1 + 0.015)):
            d.side(y0, y1, z0_, z1_, SEAM)

    # Top: bonnet shut lines, cowl and wipers, boot lid, sunroof.
    for x in (-hw + 0.19, hw - 0.22):
        d.top(-hl + 0.1, cowl - 0.08, x, x + 0.03, SEAM)
    d.top(cowl - 0.08, cowl - 0.01, -hw + 0.15, hw - 0.15, (0, 0, 0, 0.55))
    d.top(cowl - 0.12, cowl - 0.09, -W * 0.36, -0.06, DARK)
    d.top(cowl - 0.12, cowl - 0.09, 0.06, W * 0.36, DARK)
    if deck_y < hl - 0.4 and not s.get("bed"):
        d.top(deck_y + 0.04, deck_y + 0.07, -hw + 0.19, hw - 0.17, SEAM)
        for x in (-hw + 0.19, hw - 0.22):
            d.top(deck_y + 0.04, hl - 0.12, x, x + 0.03, SEAM)
    if s.get("sunroof"):
        m = (c["yt0"] + c["yt1"]) / 2 - 0.05
        d.top(m - 0.28, m + 0.28, -0.44, 0.44, (0.03, 0.03, 0.035, 1))
        d.top(m - 0.26, m + 0.26, -0.42, 0.42, (0.08, 0.1, 0.14, 1))
        d.top(m - 0.2, m - 0.05, -0.36, 0.36, (0.3, 0.36, 0.45, 0.6))
    if s.get("police") and not s.get("rails"):
        d.top_text("12", (c["yt0"] + 0.36 + c["yt1"]) / 2, 0, 0.34, BLACK)
    if s.get("police") and s.get("rails"):
        d.top_text("21", c["yt1"] - 0.6, 0, 0.42, BLACK)

    # Front: grille with slats, lower intake, plate.
    nose = s["nose"]
    d.end("front", -W * 0.263, W * 0.263, nose - 0.2, nose - 0.07, (0.05, 0.05, 0.06, 1))
    for k in range(3):
        z = nose - 0.17 + k * 0.035
        d.end("front", -W * 0.25, W * 0.25, z, z + 0.016, (0.28, 0.29, 0.31, 1))
    d.end("front", -W * 0.35, W * 0.35, fl + 0.03, fl + 0.16, DARK)
    if s.get("intakes"):
        for x in (-1, 1):
            d.end("front", x * W * 0.3 - 0.15, x * W * 0.3 + 0.15, fl + 0.03, fl + 0.18, DARK)
    _plate(d, "front", 0, fl + 0.045)

    # Rear: boot lip or tailgate, plate, diffuser, reflectors.
    if s.get("van"):
        d.end("rear", -0.015, 0.015, s["bump"] + 0.02, c["zt"] - 0.08, SEAM)
        for x0 in (-0.85, 0.08):
            d.end("rear", x0, x0 + 0.77, c["z0"] + 0.3, c["zt"] - 0.18, GLASSY)
        _plate(d, "rear", 0, s["bump"] + 0.06)
    elif s.get("hatch") or s.get("bed") or s.get("rails"):
        d.end("rear", -hw + 0.12, hw - 0.12, s["bump"] + 0.02, s["bump"] + 0.05, SEAM)
        _plate(d, "rear", 0, s["bump"] + 0.1)
    else:
        d.end("rear", -hw + 0.09, hw - 0.09, s["tail"] + 0.02, s["tail"] + 0.05, SEAM)
        _plate(d, "rear", 0, s["bump"] - 0.06)
    d.end("rear", -W * 0.43, W * 0.43, fl, fl + 0.13, (0, 0, 0, 0.5))
    for x in (-W * 0.42, W * 0.38):
        d.end("rear", x, x + 0.08, fl + 0.15, fl + 0.18, (0.6, 0.05, 0.04, 1))

    # Model touches over the seams.
    if s.get("police"):
        mid = (doors[0] + doors[1]) / 2 if s.get("rails") else (doors[0] + doors[-1]) / 2
        d.side_text("POLICE", mid, (fl + c["z0"]) / 2 + 0.04, 0.13, BLACK if not s.get("rails") else (0.1, 0.25, 0.75, 1))
    if s.get("taxi"):
        cell = 0.05
        n = int((doors[-1] - doors[0]) / cell)
        for i in range(n):
            for row in range(2):
                y = doors[0] + i * cell
                z = crease + 0.05 + row * cell
                d.side(y, y + cell, z, z + cell, BLACK if (i + row) % 2 else WHITE)
        d.side_text("TAXI", (doors[1] + doors[2]) / 2, fl + 0.24, 0.12, BLACK)
    if s.get("intakes"):
        y0 = doors[-1] + 0.12
        d.side(y0, y0 + 0.34, fl + 0.14, fl + 0.3, DARK)
        for k in range(3):
            d.side(y0, y0 + 0.34, fl + 0.17 + k * 0.045, fl + 0.185 + k * 0.045, (0.3, 0.31, 0.33, 1))
    if s.get("chrome"):
        d.side(-hl + 0.1, hl - 0.1, crease + 0.035, crease + 0.065, (0.82, 0.84, 0.88, 0.95))
    if s.get("van"):
        for y in (0.1, 1.2):
            d.side(y, y + 0.03, seam_floor(y), c["zt"] - 0.28, SEAM)
        d.side(0.1, 1.23, c["zt"] - 0.3, c["zt"] - 0.27, SEAM)
        d.side(0.9, 1.06, c["z0"] - 0.14, c["z0"] - 0.1, DARK)


def lights(arch, W, L, z, mats, size=(0.38, 0.06, 0.14)):
    parts = []
    for x in (-W * 0.36, W * 0.36):
        side = "L" if x > 0 else "R"
        parts.append(box(f"{arch}_head_{side}", size, (x, -L / 2 - 0.01, z), mats["headlight"]))
        parts.append(box(f"{arch}_tail_{side}", size, (x, L / 2 + 0.01, z), mats["taillight"]))
    return parts


def axle_wheels(arch, W, axles, r, mats, width=0.32):
    """Wheels per axle: the first axle is FL/FR (steers), the rest RL/RR, RL2/RR2, ..."""
    parts = []
    for i, y in enumerate(axles):
        tags = ("FL", "FR") if i == 0 else ((f"RL{i}", f"RR{i}") if i > 1 else ("RL", "RR"))
        for tag, x in zip(tags, (1, -1)):
            parts.append(rimmed_wheel(f"{arch}_wheel_{tag}", r, width, (x * (W / 2 - width / 2 + 0.06), y, r), x, mats))
    return parts


def lightbar(arch, y, z, mats, width=1.2):
    return [
        box(f"{arch}_bar_red", (width / 2 - 0.02, 0.28, 0.13), (-width / 4, y, z), mats["siren_red"]),
        box(f"{arch}_bar_blue", (width / 2 - 0.02, 0.28, 0.13), (width / 4, y, z), mats["siren_blue"]),
    ]


def cab(arch, p, mats):
    """Truck cab at the front: tall body, a raked windscreen, flat roof, mirrors on arms."""
    W, L = p["width"], p["length"]
    z0, cab_len, cab_h = p["clearance"], p["cab_len"], p["cab_h"]
    y = -L / 2 + cab_len / 2
    glass_h = cab_h * 0.55
    zb, zt = z0 + cab_h - 0.02, z0 + cab_h + glass_h
    yf, rake = -L / 2 + 0.12, 0.32  # the glasshouse's front foot, and how far its top sits back
    yb = -L / 2 + cab_len
    hw = W / 2
    parts = [
        box(f"{arch}_cab", (W, cab_len, cab_h), (0, y, z0 + cab_h / 2), mats["paint"], bevel=0.05),
        hull(f"{arch}_cabtop", [(x * hw, yy, zb) for x in (-1, 1) for yy in (yf, yb)]
             + [(x * (hw - 0.06), yy, zt) for x in (-1, 1) for yy in (yf + rake, yb - 0.04)], mats["paint"]),
        box(f"{arch}_grille", (W * 0.5, 0.05, cab_h * 0.4), (0, -L / 2 - 0.01, z0 + cab_h * 0.35), mats["trim"]),
        box(f"{arch}_bumper", (W + 0.04, 0.16, 0.22), (0, -L / 2 - 0.04, z0 + 0.1), mats["trim"]),
    ]
    # Windscreen: a thin slab lying on the raked face, a little proud of it.
    ny, nz = -glass_h, rake
    k = 0.015 / math.hypot(ny, nz)
    pts = []
    for t in (0.1, 0.9):
        py, pz = yf + rake * t + ny * k, zb + glass_h * t + nz * k
        for x in (-1, 1):
            pts += [(x * (hw - 0.14), py, pz), (x * (hw - 0.14), py - ny * k * 0.7, pz - nz * k * 0.7)]
    parts.append(hull(f"{arch}_windscreen", pts, mats["glass"]))
    for x in (-1, 1):
        side = "L" if x > 0 else "R"
        parts.append(box(f"{arch}_sidewin_{side}", (0.04, cab_len * 0.5, glass_h * 0.7),
                         (x * (hw + 0.005), y + 0.12, z0 + cab_h + glass_h * 0.45), mats["glass"]))
        parts.append(box(f"{arch}_mirrorarm_{side}", (0.2, 0.03, 0.03), (x * (hw + 0.08), yf + 0.3, zb + 0.15), mats["trim"]))
        parts.append(box(f"{arch}_mirror_{side}", (0.07, 0.1, 0.32), (x * (hw + 0.19), yf + 0.3, zb + 0.12), mats["trim"]))
    return parts, z0 + cab_h + glass_h


def build_truck(arch, p, mats):
    root = bpy.data.objects.new(arch, None)
    bpy.context.scene.collection.objects.link(root)
    W, L, H, z0 = p["width"], p["length"], p["height"], p["clearance"]
    parts = []
    kind = p["kind"]

    if kind == "bus":
        body_h = H - z0
        parts.append(box(f"{arch}_body", (W, L, body_h), (0, 0, z0 + body_h / 2), mats["paint"], bevel=0.08))
        parts.append(box(f"{arch}_roof", (W - 0.3, L - 1.2, 0.12), (0, 0.3, H + 0.06), mats["trim"]))
        # Window band down both sides and a big windscreen; door glass on the kerb side (+X is left).
        band_z = z0 + body_h * 0.68
        for x in (-1, 1):
            parts.append(box(f"{arch}_windows_{'L' if x > 0 else 'R'}", (0.04, L - 1.4, body_h * 0.36),
                             (x * (W / 2 + 0.005), 0.2, band_z), mats["glass"]))
        parts.append(box(f"{arch}_windscreen", (W - 0.2, 0.05, body_h * 0.5), (0, -L / 2 - 0.01, z0 + body_h * 0.6),
                         mats["glass"]))
        parts.append(box(f"{arch}_door", (0.04, 1.1, body_h * 0.8), (-(W / 2 + 0.01), -L / 2 + 1.6,
                                                                       z0 + body_h * 0.45), mats["glass"]))
        parts.append(box(f"{arch}_sign", (W * 0.7, 0.05, 0.25), (0, -L / 2 - 0.02, H - 0.2), mats["sign"]))
        parts.append(box(f"{arch}_bumper", (W + 0.04, 0.16, 0.25), (0, -L / 2 - 0.05, z0 + 0.12), mats["trim"]))
        parts.append(box(f"{arch}_ac", (1.6, 2.4, 0.3), (0, 2.5, H + 0.25), mats["trim"]))
        for x in (-1, 1):  # mirrors on long arms, hanging forward of the windscreen
            side = "L" if x > 0 else "R"
            parts.append(box(f"{arch}_mirrorarm_{side}", (0.06, 0.4, 0.04), (x * (W / 2 - 0.1), -L / 2 - 0.2, H - 0.35),
                             mats["trim"]))
            parts.append(box(f"{arch}_mirror_{side}", (0.12, 0.08, 0.4), (x * (W / 2 + 0.02), -L / 2 - 0.4, H - 0.55),
                             mats["trim"]))
        parts += lights(arch, W, L, z0 + 0.45, mats)
    else:
        cab_parts, cab_top = cab(arch, p, mats)
        parts += cab_parts
        body_front = -L / 2 + p["cab_len"] + 0.12
        body_len = L / 2 - body_front
        body_mid = body_front + body_len / 2
        body_h = H - z0
        if kind == "box":  # ambulance module
            parts.append(box(f"{arch}_module", (W, body_len, body_h), (0, body_mid, z0 + body_h / 2),
                             mats["paint"], bevel=0.06))
            for x in (-1, 1):
                parts.append(box(f"{arch}_stripe_{'L' if x > 0 else 'R'}", (0.03, body_len + 0.02, 0.28),
                                 (x * (W / 2 + 0.01), body_mid, z0 + body_h * 0.45), mats[p["stripe"]]))
            parts.append(box(f"{arch}_cross_a", (0.9, 0.3, 0.02), (0, body_mid, H + 0.01), mats[p["stripe"]]))
            parts.append(box(f"{arch}_cross_b", (0.3, 0.9, 0.02), (0, body_mid, H + 0.01), mats[p["stripe"]]))
            parts.append(box(f"{arch}_rearwin", (0.8, 0.04, 0.5), (0, L / 2 + 0.01, z0 + body_h * 0.7), mats["glass"]))
            for x in (-1, 1):  # corner flashers on the module
                parts.append(box(f"{arch}_flash_{'L' if x > 0 else 'R'}", (0.2, 0.12, 0.1),
                                 (x * (W / 2 - 0.15), L / 2 - 0.1, H + 0.05),
                                 mats["siren_blue" if x > 0 else "siren_red"]))
        elif kind == "fire":
            locker_h = body_h * 0.62
            parts.append(box(f"{arch}_body", (W, body_len, locker_h), (0, body_mid, z0 + locker_h / 2), mats["paint"],
                             bevel=0.05))
            for x in (-1, 1):  # roller-shutter lockers
                for i in range(3):
                    parts.append(box(f"{arch}_locker_{'L' if x > 0 else 'R'}{i}", (0.03, body_len / 3 - 0.15,
                                                                                   locker_h * 0.7),
                                     (x * (W / 2 + 0.01), body_front + body_len * (i + 0.5) / 3, z0 + locker_h * 0.5),
                                     mats["chrome"]))
            # Ladder on the roof, from over the cab to past the back.
            deck_z = z0 + locker_h
            ladder_len = L - 1.0
            for x in (-0.45, 0.45):
                parts.append(box(f"{arch}_ladder_rail{x:+.1f}", (0.08, ladder_len, 0.12),
                                 (x, 0.4, deck_z + 0.5), mats["chrome"]))
            for i in range(9):
                parts.append(box(f"{arch}_ladder_rung{i}", (0.9, 0.05, 0.05),
                                 (0, 0.4 - ladder_len / 2 + (i + 0.5) * ladder_len / 9, deck_z + 0.5), mats["chrome"]))
            parts.append(box(f"{arch}_ladder_base", (1.0, 1.2, 0.4), (0, L / 2 - 1.2, deck_z + 0.2), mats["trim"]))
        elif kind == "swat":
            parts.append(hull(f"{arch}_body", [(x * W / 2, y, z) for x in (-1, 1)
                                                for (y, z) in ((body_front, z0), (L / 2, z0), (body_front, H - 0.05),
                                                               (L / 2, H - 0.05))]
                              + [(x * (W / 2 - 0.12), y, H) for x in (-1, 1) for y in (body_front + 0.1, L / 2 - 0.1)],
                              mats["paint"]))
            for x in (-1, 1):
                side = "L" if x > 0 else "R"
                for i in range(2):  # slit windows
                    parts.append(box(f"{arch}_slit_{side}{i}", (0.03, 0.9, 0.16),
                                     (x * (W / 2 + 0.005), body_front + 0.7 + i * 1.5, z0 + body_h * 0.72), mats["glass"]))
                parts.append(box(f"{arch}_step_{side}", (0.18, body_len - 0.4, 0.06),
                                 (x * (W / 2 + 0.06), body_mid, z0 + 0.05), mats["trim"]))
            parts.append(box(f"{arch}_rack", (W - 0.5, body_len - 0.6, 0.06), (0, body_mid, H + 0.12), mats["trim"]))
            for y in (body_front + 0.4, L / 2 - 0.4):
                parts.append(box(f"{arch}_rackleg{y:+.1f}", (W - 0.5, 0.06, 0.12), (0, y, H + 0.04), mats["trim"]))
            parts.append(box(f"{arch}_reardoors", (W - 0.3, 0.04, body_h * 0.8), (0, L / 2 + 0.01, z0 + body_h * 0.45),
                             mats["trim"]))
            # Push bar on the nose.
            parts.append(box(f"{arch}_pushbar", (W * 0.75, 0.1, 0.55), (0, -L / 2 - 0.2, z0 + 0.45), mats["trim"]))
            for x in (-0.55, 0.55):
                parts.append(box(f"{arch}_pushpost{x:+.1f}", (0.08, 0.25, 0.08), (x, -L / 2 - 0.08, z0 + 0.45),
                                 mats["trim"]))
        elif kind == "tow":
            deck_z = z0 + 0.5
            parts.append(box(f"{arch}_deck", (W, body_len, 0.5), (0, body_mid, z0 + 0.25), mats["paint"], bevel=0.04))
            for x in (-1, 1):  # tool lockers along the deck sides
                parts.append(box(f"{arch}_locker_{'L' if x > 0 else 'R'}", (0.5, body_len * 0.6, 0.45),
                                 (x * (W / 2 - 0.25), body_mid - 0.2, deck_z + 0.22), mats["paint"]))
            # Boom: from a post behind the cab, angled up and back past the tail.
            parts.append(box(f"{arch}_boompost", (0.35, 0.35, 0.9), (0, body_front + 0.6, deck_z + 0.45), mats["trim"]))
            boom = box(f"{arch}_boom", (0.22, 3.0, 0.22), (0, body_front + 0.6 + 1.5, deck_z + 0.9), mats["hazard"])
            rotate(boom, (22, 0, 0), pivot=(0, body_front + 0.6, deck_z + 0.9))
            parts.append(boom)
            tip_y = body_front + 0.6 + 3.0 * math.cos(math.radians(22))
            tip_z = deck_z + 0.9 + 3.0 * math.sin(math.radians(22))
            parts.append(box(f"{arch}_cable", (0.03, 0.03, 0.9), (0, tip_y, tip_z - 0.45), mats["trim"]))
            parts.append(box(f"{arch}_hook", (0.12, 0.08, 0.16), (0, tip_y, tip_z - 0.95), mats["chrome"]))
            # Underlift bar low at the tail.
            parts.append(box(f"{arch}_underlift", (1.4, 0.2, 0.12), (0, L / 2 + 0.25, z0 + 0.1), mats["trim"]))
            parts.append(box(f"{arch}_beacon", (0.9, 0.22, 0.14), (0, -L / 2 + p["cab_len"] / 2, cab_top + 0.07),
                             mats["amber"]))
        elif kind == "icecream":
            parts.append(box(f"{arch}_module", (W, body_len, body_h), (0, body_mid, z0 + body_h / 2), mats["paint"],
                             bevel=0.08))
            # Serving hatch on the kerb side (+X is the van's left) with a striped awning.
            parts.append(box(f"{arch}_hatch", (0.04, body_len * 0.55, body_h * 0.32),
                             (W / 2 + 0.01, body_mid - 0.1, z0 + body_h * 0.62), mats["glass"]))
            parts.append(box(f"{arch}_counter", (0.2, body_len * 0.55, 0.06),
                             (W / 2 + 0.1, body_mid - 0.1, z0 + body_h * 0.45), mats["chrome"]))
            for i in range(5):
                parts.append(rotate(box(f"{arch}_awning{i}", (0.45, body_len * 0.11, 0.03),
                                        (W / 2 + 0.22, body_mid - 0.1 + (i - 2) * body_len * 0.11, z0 + body_h * 0.84),
                                        mats["awning_pink" if i % 2 else "awning_white"]),
                                    (0, 18, 0), pivot=(W / 2, 0, z0 + body_h * 0.84)))
            # Giant cone on the roof: wafer tip-down, two scoops on top.
            roof = H
            parts.append(cylinder(f"{arch}_cone", 0.05, 1.1, (0, body_mid, roof + 0.55), mats["wafer"], verts=8,
                                  radius2=0.42))
            parts.append(ico(f"{arch}_scoop_a", 0.44, (0, body_mid, roof + 1.25), mats["scoop_pink"], subdiv=1))
            parts.append(ico(f"{arch}_scoop_b", 0.32, (0.05, body_mid - 0.05, roof + 1.65), mats["scoop_cream"],
                             subdiv=1))
        elif kind == "garbage":
            parts.append(hull(f"{arch}_body", [(-W / 2, body_front, z0 + 0.2), (W / 2, body_front, z0 + 0.2),
                                                (-W / 2, body_front, H), (W / 2, body_front, H),
                                                (-W / 2, L / 2 - 1.2, z0 + 0.2), (W / 2, L / 2 - 1.2, z0 + 0.2),
                                                (-W / 2, L / 2 - 1.2, H - 0.1), (W / 2, L / 2 - 1.2, H - 0.1)],
                              mats["paint"]))
            # Rear hopper: slanted tailgate with a dark mouth.
            parts.append(hull(f"{arch}_hopper", [(-W / 2 + 0.05, L / 2 - 1.2, z0 + 0.3), (W / 2 - 0.05, L / 2 - 1.2, z0 + 0.3),
                                                  (-W / 2 + 0.05, L / 2 - 1.2, H - 0.1), (W / 2 - 0.05, L / 2 - 1.2, H - 0.1),
                                                  (-W / 2 + 0.05, L / 2, z0 + 0.3), (W / 2 - 0.05, L / 2, z0 + 0.3),
                                                  (-W / 2 + 0.05, L / 2 - 0.3, H - 0.4), (W / 2 - 0.05, L / 2 - 0.3, H - 0.4)],
                              mats["trim"]))
            parts.append(box(f"{arch}_mouth", (W - 0.4, 0.05, 0.7), (0, L / 2 + 0.01, z0 + 0.75), mats["dark"]))
            for x in (-1, 1):
                parts.append(box(f"{arch}_stripe_{'L' if x > 0 else 'R'}", (0.03, body_len - 1.3, 0.2),
                                 (x * (W / 2 + 0.01), body_front + (body_len - 1.2) / 2, z0 + 0.5), mats["hazard"]))
            parts.append(box(f"{arch}_beacon", (0.25, 0.25, 0.15), (0, -L / 2 + p["cab_len"] - 0.4, cab_top + 0.08),
                             mats["amber"]))
        elif kind == "plough":
            parts.append(box(f"{arch}_bed", (W, body_len, 0.3), (0, body_mid, z0 + 0.3), mats["trim"]))
            # The V hopper, wide at the top, and the spinner under its tail.
            y0, y1 = body_front + 0.05, L / 2 - 0.35
            parts.append(hull(f"{arch}_hopper", [(x * w, y, z) for x in (-1, 1) for y in (y0, y1)
                                                  for (w, z) in ((W / 2, H), (0.45, z0 + 0.45))], mats["paint"]))
            parts.append(cylinder(f"{arch}_spinner", 0.35, 0.08, (0, L / 2 - 0.1, z0 + 0.15), mats["dark"], verts=8))
            parts.append(box(f"{arch}_chute", (0.3, 0.3, 0.3), (0, L / 2 - 0.15, z0 + 0.35), mats["trim"]))
            # The blade: 3.4 m wide, leaning back, angled across the road; arms back to the frame.
            blade = box(f"{arch}_blade", (3.4, 0.08, 1.0), (0, -L / 2 - 0.8, 0.6), mats["hazard"])
            rotate(blade, (12, 0, 24), pivot=(0, -L / 2 - 0.8, 0.1))
            parts.append(blade)
            parts.append(rotate(box(f"{arch}_edge", (3.4, 0.1, 0.08), (0, -L / 2 - 0.8, 0.12), mats["trim"]), (0, 0, 24),
                                pivot=(0, -L / 2 - 0.8, 0.1)))
            for x in (-0.5, 0.5):
                parts.append(box(f"{arch}_arm{x:+.1f}", (0.1, 0.7, 0.1), (x, -L / 2 - 0.3, 0.55), mats["trim"]))
            parts.append(box(f"{arch}_lightbar", (1.5, 0.25, 0.13), (0, -L / 2 + p["cab_len"] / 2, cab_top + 0.08),
                             mats["siren_amber_glow"]))
            for x in (-1, 1):  # headlamps up on posts, clear of the blade
                parts.append(box(f"{arch}_lamp_{'L' if x > 0 else 'R'}", (0.22, 0.06, 0.14),
                                 (x * 0.85, -L / 2 - 0.05, z0 + p["cab_h"] + 0.1), mats["headlight"]))
        if p.get("lightbar"):
            parts += lightbar(arch, -L / 2 + p["cab_len"] / 2, cab_top + 0.08, mats, width=min(W - 0.3, 1.6))
        parts += lights(arch, W, L, z0 + 0.5, mats)

    parts += axle_wheels(arch, W, p["axles"], p["wheel_r"], mats)
    for obj in parts:
        obj.parent = root
    return root, parts, lambda d: paint_truck(d, p)


def _hazard_band(d, region_fn, a0, a1, b0, b1, colour, period=0.3):
    """Diagonal stripes of `colour` over a band (region_fn(a0, a1, b0, b1, rgba) draws one rect)."""
    step = 0.03
    a = a0
    while a < a1:
        for k in range(int((b1 - b0) / step) + 1):
            b = b0 + k * step
            if ((a - b) % period) < period / 2:
                region_fn(a, min(a + step, a1), b, min(b + step, b1), colour)
        a += step


def paint_truck(d, p):
    W, L, H, z0, r = p["width"], p["length"], p["height"], p["clearance"], p["wheel_r"]
    hl, hw, kind = L / 2, W / 2, p["kind"]
    body_h = H - z0
    # Dark wheel wells over every axle.
    for y in p["axles"]:
        d.side_disc(y, r, r + 0.1, WELL, upper_only=True)
    cab_len, cab_h = p.get("cab_len", 0), p.get("cab_h", 0)
    body_front = -hl + cab_len + 0.12
    body_len = hl - body_front
    body_mid = body_front + body_len / 2
    door_mid = -hl + cab_len / 2 + 0.1
    if kind != "bus":
        # Cab door: shut lines, handle, step.
        y0, y1 = -hl + 0.42, -hl + cab_len - 0.1
        top = z0 + cab_h + cab_h * 0.5
        for y in (y0, y1):
            d.side(y, y + 0.03, z0 + 0.1, top, SEAM)
        d.side(y1 - 0.32, y1 - 0.14, z0 + cab_h - 0.14, z0 + cab_h - 0.1, DARK)
        d.side(y1 - 0.32, y1 - 0.14, z0 + cab_h - 0.1, z0 + cab_h - 0.085, GLINT)
        d.side(y0, y1, z0 + 0.06, z0 + 0.14, (0, 0, 0, 0.5))
    _plate(d, "rear", 0, z0 + 0.25)

    if kind == "bus":
        d.side(-hl + 0.1, hl - 0.1, z0 + 0.32, z0 + 0.56, (0.12, 0.13, 0.15, 0.92))
        d.side(-hl + 0.1, hl - 0.1, z0 + 0.6, z0 + 0.64, WHITE)
        d.side_text("CITY", hl - 2.4, z0 + 1.05, 0.34, (0.12, 0.13, 0.15, 1))
        for k in range(6):  # engine grille
            d.end("rear", -0.8, 0.8, z0 + 0.55 + k * 0.1, z0 + 0.6 + k * 0.1, DARK)
        d.end("rear", -hw + 0.25, hw - 0.25, H - 1.15, H - 0.35, GLASSY)
        d.end("front", -0.7, 0.7, z0 + 0.3, z0 + 0.5, DARK)
        _plate(d, "front", 0, z0 + 0.52)
    elif kind == "box":  # ambulance
        d.side_text("AMBULANCE", body_mid, z0 + body_h * 0.74, 0.26, RED)
        cell = 0.18
        for i in range(int((W - 0.1) / cell)):
            for row in range(2):
                x = -hw + 0.05 + i * cell
                zz = z0 + 0.4 + row * cell
                d.end("rear", x, x + cell, zz, zz + cell, RED if (i + row) % 2 else AMBER)
    elif kind == "fire":
        d.side(-hl + 0.05, hl - 0.05, z0 + 0.3, z0 + 0.4, WHITE)
        d.side(-hl + 0.05, hl - 0.05, z0 + 0.4, z0 + 0.43, (0.95, 0.75, 0.2, 1))
        d.side_text("FIRE", door_mid, z0 + cab_h * 0.5, 0.24, WHITE)
        _hazard_band(d, lambda a0, a1, b0, b1, c: d.end("rear", a0, a1, b0, b1, c),
                     -hw + 0.05, hw - 0.05, z0 + 0.5, z0 + 1.1, AMBER)
    elif kind == "swat":
        d.side_text("SWAT", body_mid, z0 + body_h * 0.42, 0.42, WHITE)
        d.side_text("POLICE", door_mid, z0 + cab_h * 0.48, 0.1, WHITE)
        d.end_text("front", "SWAT", 0, z0 + cab_h * 0.82, 0.12, WHITE)
    elif kind == "tow":
        d.side_text("TOW", door_mid, z0 + cab_h * 0.48, 0.22, BLACK)
        _hazard_band(d, lambda a0, a1, b0, b1, c: d.side(a0, a1, b0, b1, c),
                     body_front, hl - 0.05, z0 + 0.04, z0 + 0.46, BLACK)
        _hazard_band(d, lambda a0, a1, b0, b1, c: d.end("rear", a0, a1, b0, b1, c),
                     -hw + 0.05, hw - 0.05, z0 + 0.04, z0 + 0.46, BLACK)
    elif kind == "icecream":
        import random
        rng = random.Random(7)
        sprinkles = [(0.95, 0.35, 0.55, 1), (0.35, 0.75, 0.95, 1), (0.98, 0.85, 0.3, 1), (0.5, 0.85, 0.45, 1),
                     (0.98, 0.98, 0.95, 1), (0.6, 0.4, 0.85, 1)]
        for _ in range(220):
            y = rng.uniform(body_front + 0.1, hl - 0.15)
            z = rng.uniform(z0 + 0.18, z0 + 0.62)
            d.side(y, y + 0.07, z, z + 0.03, rng.choice(sprinkles))
        # Sign on the road side (the hatch is on the kerb side, +X).
        a0, _ = d.local("xneg", (0, body_mid - body_len * 0.36, 0))
        a1, _ = d.local("xneg", (0, body_mid + body_len * 0.36, 0))
        zs = z0 + body_h * 0.8
        d.rect_local("xneg", a0, a1, zs - 0.2, zs + 0.2, (0.94, 0.43, 0.63, 1))
        a, _ = d.local("xneg", (0, body_mid, 0))
        d.text_local("xneg", "ICE CREAM", a, zs, 0.24, WHITE)
    elif kind == "garbage":
        rib_top, rib_bot = H - 0.15, H - 0.75
        y = body_front + 0.25
        while y < hl - 1.3:
            d.side(y, y + 0.05, rib_bot, rib_top, (0, 0, 0, 0.28))
            y += 0.55
        d.side_text("CITY", body_front + (body_len - 1.2) / 2, z0 + 1.25, 0.4, WHITE)
    elif kind == "plough":
        d.side_text("ROADS", body_mid, z0 + 0.95, 0.42, BLACK)
        _hazard_band(d, lambda a0, a1, b0, b1, c: d.end("rear", a0, a1, b0, b1, c),
                     -hw + 0.05, hw - 0.05, H - 0.5, H - 0.1, BLACK)



# Two-wheelers (§9): one wheel on the centre line front (_wheel_FL, steers) and back (_wheel_RL), no rider;
# `<arch>_seat` is an empty at the rider's hip position (the Ride clip puts the hips 0.75 m above the
# character's root, so place the rider's root 0.75 m below the seat).
BIKES = {
    "scooter": dict(length=1.8, wheel_r=0.22, wheel_w=0.1, axles=(-0.64, 0.6), seat=(0.32, 0.75)),
    "cop_bike": dict(length=2.2, wheel_r=0.32, wheel_w=0.14, axles=(-0.8, 0.78), seat=(0.28, 0.86), police=True),
}


def build_bike(arch, p, mats):
    root = bpy.data.objects.new(arch, None)
    bpy.context.scene.collection.objects.link(root)
    r, (yf, yr) = p["wheel_r"], p["axles"]
    seat_y, hip_z = p["seat"]
    parts = [
        wheel(f"{arch}_wheel_FL", r, p["wheel_w"], (0, yf, r), mats["tyre"]),
        wheel(f"{arch}_wheel_RL", r, p["wheel_w"], (0, yr, r), mats["tyre"]),
        box(f"{arch}_fender_f", (p["wheel_w"] + 0.06, r * 1.2, 0.04), (0, yf, 2 * r + 0.04), mats["paint"]),
    ]
    if not p.get("police"):
        # Scooter: low flat deck, a front shield up to the bars, a rounded tail under the seat.
        parts += [
            box(f"{arch}_deck", (0.36, 0.72, 0.08), (0, -0.06, 0.26), mats["paint"]),
            box(f"{arch}_mat", (0.3, 0.6, 0.01), (0, -0.06, 0.305), mats["trim"]),
            hull(f"{arch}_tail", [(x * w, y, z) for x in (-1, 1) for (y, w, z) in (
                (0.18, 0.18, 0.24), (0.18, 0.18, 0.62), (0.75, 0.13, 0.3), (0.82, 0.1, 0.58), (0.55, 0.17, 0.66))],
                mats["paint"]),
            box(f"{arch}_saddle", (0.28, 0.6, 0.09), (0, 0.44, 0.7), mats["trim"]),
            hull(f"{arch}_shield", [(x * w, y, z) for x in (-1, 1) for (y, w, z) in (
                (-0.42, 0.19, 0.27), (-0.5, 0.19, 0.3), (-0.62, 0.16, 0.92), (-0.52, 0.16, 0.95))], mats["paint"]),
            box(f"{arch}_column", (0.06, 0.06, 0.32), (0, -0.48, 0.9), mats["trim"]),
            box(f"{arch}_bars", (0.62, 0.05, 0.05), (0, -0.42, 1.04), mats["trim"]),
            box(f"{arch}_head", (0.16, 0.05, 0.1), (0, -0.63, 0.86), mats["headlight"]),
            box(f"{arch}_tail_L", (0.16, 0.05, 0.07), (0, 0.84, 0.55), mats["taillight"]),
            box(f"{arch}_fork", (0.05, 0.05, 0.75), (0, yf + 0.02, 0.62), mats["trim"]),
        ]
    else:
        # Police motorbike: engine, tank, fairing with windscreen, saddlebags, front and rear strobes.
        parts += [
            box(f"{arch}_engine", (0.32, 0.5, 0.34), (0, -0.02, 0.44), mats["trim"]),
            box(f"{arch}_frame", (0.12, 1.2, 0.1), (0, 0.0, 0.66), mats["trim"]),
            hull(f"{arch}_tank", [(x * w, y, z) for x in (-1, 1) for (y, w, z) in (
                (-0.42, 0.13, 0.7), (-0.4, 0.15, 0.96), (0.08, 0.16, 0.72), (0.06, 0.13, 0.9))], mats["paint"]),
            box(f"{arch}_saddle", (0.32, 0.62, 0.1), (0, seat_y + 0.04, 0.8), mats["trim"]),
            hull(f"{arch}_fairing", [(x * w, y, z) for x in (-1, 1) for (y, w, z) in (
                (-0.55, 0.28, 0.72), (-0.78, 0.18, 0.8), (-0.78, 0.22, 1.1), (-0.55, 0.3, 1.18))], mats["paint"]),
            rotate(box(f"{arch}_windscreen", (0.44, 0.03, 0.34), (0, -0.7, 1.32), mats["glass"]), (-25, 0, 0),
                   pivot=(0, -0.72, 1.16)),
            box(f"{arch}_bars", (0.76, 0.05, 0.05), (0, -0.42, 1.15), mats["trim"]),
            box(f"{arch}_head", (0.2, 0.05, 0.14), (0, -0.8, 0.92), mats["headlight"]),
            box(f"{arch}_siren_fr", (0.08, 0.05, 0.06), (-0.22, -0.74, 1.08), mats["siren_red"]),
            box(f"{arch}_siren_fb", (0.08, 0.05, 0.06), (0.22, -0.74, 1.08), mats["siren_blue"]),
            box(f"{arch}_rack", (0.3, 0.3, 0.04), (0, 0.78, 0.86), mats["trim"]),
            box(f"{arch}_mast", (0.04, 0.04, 0.3), (0, 0.9, 1.0), mats["trim"]),
            box(f"{arch}_siren_rr", (0.1, 0.06, 0.08), (-0.07, 0.9, 1.18), mats["siren_red"]),
            box(f"{arch}_siren_rb", (0.1, 0.06, 0.08), (0.07, 0.9, 1.18), mats["siren_blue"]),
            box(f"{arch}_tail_L", (0.18, 0.04, 0.06), (0, 1.0, 0.74), mats["taillight"]),
            box(f"{arch}_fender_r", (p["wheel_w"] + 0.06, 0.5, 0.04), (0, yr + 0.05, 2 * r + 0.04), mats["paint"]),
            cylinder(f"{arch}_exhaust", 0.05, 0.75, (-0.2, 0.5, 0.33), mats["chrome"], verts=6, rotation=(90, 0, 0)),
            rotate(box(f"{arch}_fork", (0.06, 0.06, 0.85), (0, yf, 0.72), mats["trim"]), (-22, 0, 0),
                   pivot=(0, yf, r)),
        ]
        for x in (-1, 1):  # saddlebags
            parts.append(box(f"{arch}_bag_{'L' if x > 0 else 'R'}", (0.16, 0.42, 0.3), (x * 0.27, 0.58, 0.62),
                             mats["trim"]))
    seat = bpy.data.objects.new(f"{arch}_seat", None)  # an empty: no geometry, read by the game
    bpy.context.scene.collection.objects.link(seat)
    seat.location = (0, seat_y, hip_z)
    for obj in parts + [seat]:
        obj.parent = root
    return root, parts + [seat]



# ------------------------------------------------- Northridge (BLENDER_TODO §17.9, §17.10)

def _side_panels(name, panels, mats):
    """Single outward quads on the sides: (sx, x, y0, y1, z0, z1, material index) each, facing ±X."""
    bm = bmesh.new()
    for sx, x, y0, y1, z0, z1, mi in panels:
        q = [bm.verts.new((sx * x, y, z)) for y, z in ((y0, z0), (y1, z0), (y1, z1), (y0, z1))]
        bm.faces.new(q if sx > 0 else q[::-1]).material_index = mi
    return _mesh(name, bm, mats)


def _merge(name, objs, pivot):
    """Join objs into one object named `name` with its origin at `pivot` (a steering hub)."""
    from mathutils import Matrix, Vector

    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = objs[0]
    o.name = name
    o.data.transform(o.matrix_world)
    o.matrix_world = Matrix.Identity(4)
    o.data.transform(Matrix.Translation(-Vector(pivot)))
    o.location = pivot
    return o


def _logs(name, logs, mats):
    """Logs along Y: (x, z, r, y0, y1) each, 7-sided bark with cut ends; one object (the load)."""
    bm = bmesh.new()
    n = 7
    for i, (x, z, r, y0, y1) in enumerate(logs):
        rings = []
        for y in (y0, y1):
            rings.append([bm.verts.new((x + r * math.cos(2 * math.pi * (k + i * 0.37) / n),
                                        y, z + r * math.sin(2 * math.pi * (k + i * 0.37) / n))) for k in range(n)])
        a, b = rings
        for k in range(n):
            j = (k + 1) % n
            bm.faces.new((a[k], a[j], b[j], b[k])).material_index = 0
        bm.faces.new(a).material_index = 1
        bm.faces.new(b[::-1]).material_index = 1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _mesh(name, bm, [mats["bark"], mats["log_end"]])


LOGGING_TRUCK = dict(length=14.0, width=2.5, wheel_r=0.52, axles=(-5.3, -1.6, -0.35, 5.5))


def build_logging_truck(mats):
    """Long-nose tractor and log bunks as one rigid body; the logs a child `logging_truck_load`."""
    arch, p = "logging_truck", LOGGING_TRUCK
    root = bpy.data.objects.new(arch, None)
    bpy.context.scene.collection.objects.link(root)
    W, L, r = p["width"], p["length"], p["wheel_r"]
    hl, hw = L / 2, W / 2
    parts = [
        box(f"{arch}_frame", (1.0, 13.4, 0.32), (0, 0.2, 0.78), mats["trim"]),
        hull(f"{arch}_bonnet", [(x * 0.95, -hl, 0.8) for x in (-1, 1)] + [(x * 0.95, -5.0, 0.8) for x in (-1, 1)]
             + [(x * 0.85, -hl + 0.05, 1.85) for x in (-1, 1)] + [(x * 0.95, -5.0, 2.05) for x in (-1, 1)], mats["paint"]),
        box(f"{arch}_grille", (1.3, 0.06, 0.8), (0, -hl - 0.01, 1.32), mats["chrome"]),
        box(f"{arch}_bumper", (W, 0.22, 0.32), (0, -hl - 0.1, 0.75), mats["chrome"]),
        box(f"{arch}_cab", (W, 1.9, 2.1), (0, -4.05, 2.05), mats["paint"], bevel=0.05),
        box(f"{arch}_windscreen", (W - 0.3, 0.04, 0.75), (0, -5.01, 2.55), mats["glass"]),
        box(f"{arch}_beacon", (0.35, 0.3, 0.16), (0, -4.05, 3.18), mats["amber"]),
        # Headache rack behind the cab, then the bunks: a crossbar and two stakes each.
        box(f"{arch}_rack", (W - 0.1, 0.12, 2.0), (0, -2.85, 2.15), mats["trim"]),
        box(f"{arch}_tailbar", (W - 0.2, 0.15, 0.25), (0, 6.95, 0.75), mats["trim"]),
    ]
    for x in (-1, 1):
        side = "L" if x > 0 else "R"
        parts += [
            box(f"{arch}_fender_{side}", (0.42, 1.4, 0.08), (x * 1.12, -5.3, 1.12), mats["paint"]),
            box(f"{arch}_sidewin_{side}", (0.04, 0.9, 0.7), (x * (hw + 0.005), -4.4, 2.55), mats["glass"]),
            box(f"{arch}_mirrorarm_{side}", (0.25, 0.03, 0.03), (x * (hw + 0.1), -4.75, 2.4), mats["trim"]),
            box(f"{arch}_mirror_{side}", (0.07, 0.1, 0.4), (x * (hw + 0.24), -4.75, 2.35), mats["trim"]),
            cylinder(f"{arch}_stack_{side}", 0.09, 2.6, (x * 1.33, -3.2, 2.35), mats["chrome"], verts=6),
            cylinder(f"{arch}_tank_{side}", 0.3, 1.1, (x * 0.95, -3.8, 0.75), mats["chrome"], verts=8, rotation=(90, 0, 0)),
            box(f"{arch}_head_{side}", (0.3, 0.05, 0.16), (x * 0.62, -hl - 0.01, 1.45), mats["headlight"]),
            box(f"{arch}_tail_{side}", (0.3, 0.05, 0.14), (x * 0.9, hl + 0.04, 0.85), mats["taillight"]),
        ]
    for i, y in enumerate((-2.2, 0.8, 3.6, 6.3)):
        parts.append(box(f"{arch}_bunk{i}", (W, 0.22, 0.22), (0, y, 1.05), mats["trim"]))
        for x in (-1, 1):
            parts.append(box(f"{arch}_stake{i}{'L' if x > 0 else 'R'}", (0.12, 0.12, 1.7), (x * 1.19, y, 2.0), mats["trim"]))
    parts += axle_wheels(arch, W, p["axles"], r, mats)
    # The load: four, three and two logs on the bunks (z 1.16), ragged at the ends.
    logs = []
    for row, (z, xs) in enumerate(((1.45, (-0.87, -0.29, 0.29, 0.87)), (1.95, (-0.58, 0.0, 0.58)), (2.45, (-0.29, 0.29)))):
        for k, x in enumerate(xs):
            jit = ((row * 7 + k * 3) % 5) * 0.08
            logs.append((x, z, 0.29 - 0.02 * row, -2.65 + jit, 7.1 + jit * 1.5))
    load = _logs(f"{arch}_load", logs, mats)
    for obj in parts:
        obj.parent = root
    load.parent = root

    def paint(d):
        for y in (-4.92, -3.3):
            d.side(y, y + 0.03, 1.05, 3.0, SEAM)
        d.side(-3.72, -3.52, 2.05, 2.09, DARK)
        d.side(-3.72, -3.52, 2.09, 2.105, GLINT)
        d.side_text("TIMBER", -4.1, 1.5, 0.32, (0.95, 0.88, 0.7, 1))
        d.top(-hl + 0.05, -5.05, -0.02, 0.02, SEAM)
        for k in range(4):  # louvres down the bonnet's sides
            y = -6.5 + k * 0.3
            d.side(y, y + 0.12, 1.25, 1.6, DARK)

    # The load carries no paint, so it stays out of the decals (UVs only on paint faces).
    return root, parts + [load], paint


RV = dict(length=8.5, width=2.4, wheel_r=0.42, axles=(-2.85, 1.6))


def build_rv(mats):
    """Class C motorhome: van cab and bonnet, a box house with an overcab bunk, cream with stripes."""
    arch, p = "rv", RV
    root = bpy.data.objects.new(arch, None)
    bpy.context.scene.collection.objects.link(root)
    W, L, r = p["width"], p["length"], p["wheel_r"]
    hl, hw = L / 2, W / 2
    house_y0, house_z0, roof = -2.1, 0.55, 3.3
    parts = [
        hull(f"{arch}_bonnet", [(x * 1.0, -hl, 0.45) for x in (-1, 1)] + [(x * 1.0, -3.2, 0.45) for x in (-1, 1)]
             + [(x * 0.95, -hl + 0.05, 1.15) for x in (-1, 1)] + [(x * 1.0, -3.2, 1.3) for x in (-1, 1)], mats["paint"]),
        hull(f"{arch}_cab", [(x * 1.05, y, z) for x in (-1, 1) for (y, z) in (
            (-3.2, 0.45), (house_y0, 0.45), (-3.2, 1.3), (-2.6, 2.2), (house_y0, 2.2))], mats["paint"]),
        hull(f"{arch}_overcab", [(x * hw, y, z) for x in (-1, 1) for (y, z) in (
            (house_y0, 2.2), (-3.2, 2.35), (-3.5, 2.85), (-3.3, roof - 0.05), (house_y0, roof))], mats["paint"]),
        box(f"{arch}_house", (W, hl - house_y0, roof - house_z0), (0, (hl + house_y0) / 2, (roof + house_z0) / 2),
            mats["paint"], bevel=0.06),
        box(f"{arch}_bumper_F", (2.1, 0.18, 0.25), (0, -hl - 0.06, 0.5), mats["chrome"]),
        box(f"{arch}_bumper_R", (W - 0.1, 0.16, 0.22), (0, hl + 0.06, 0.6), mats["trim"]),
        box(f"{arch}_ac", (0.8, 0.9, 0.3), (0, 0.4, roof + 0.15), mats["trim"]),
        box(f"{arch}_vent", (0.5, 0.5, 0.12), (0, 2.6, roof + 0.06), mats["trim"]),
        box(f"{arch}_rearwin", (1.2, 0.04, 0.5), (0, hl + 0.01, 2.4), mats["glass"]),
        box(f"{arch}_overwin", (1.4, 0.04, 0.3), (0, -3.42, 2.85), mats["glass"]),
    ]
    # The windscreen: a thin slab on the raked face from (y −3.2, z 1.3) to (−2.6, 2.2).
    ny, nz = -0.9, 0.6
    k = 0.015 / math.hypot(ny, nz)
    pts = []
    for t in (0.08, 0.92):
        py, pz = -3.2 + 0.6 * t + ny * k, 1.3 + 0.9 * t + nz * k
        for x in (-0.9, 0.9):
            pts += [(x, py, pz), (x, py - ny * k * 0.7, pz - nz * k * 0.7)]
    parts.append(hull(f"{arch}_windscreen", pts, mats["glass"]))
    for x in (-1, 1):
        side = "L" if x > 0 else "R"
        parts += [
            box(f"{arch}_head_{side}", (0.28, 0.05, 0.16), (x * 0.68, -hl - 0.01, 0.85), mats["headlight"]),
            box(f"{arch}_tail_{side}", (0.16, 0.05, 0.4), (x * (hw - 0.15), hl + 0.03, 1.0), mats["taillight"]),
            box(f"{arch}_mirrorarm_{side}", (0.22, 0.03, 0.03), (x * 1.15, -3.0, 1.55), mats["trim"]),
            box(f"{arch}_mirror_{side}", (0.07, 0.1, 0.3), (x * 1.28, -3.0, 1.5), mats["trim"]),
        ]
    # Both sides: the bands (fixed colours), windows, and the door on the kerb side (−X, the right).
    X = hw + 0.006
    panels = []
    for sx in (-1, 1):
        panels += [(sx, X, house_y0 + 0.1, hl - 0.1, 1.2, 1.45, 0), (sx, X, house_y0 + 0.1, hl - 0.1, 1.5, 1.58, 1),
                   (sx, X, house_y0 + 0.4, hl - 0.4, 2.7, 2.76, 1),
                   (sx, X, 0.8, 1.9, 1.95, 2.55, 2), (sx, X, 2.5, 3.4, 1.95, 2.45, 2),
                   (sx, 1.06, -3.05, -2.3, 1.35, 1.95, 2), (sx, X, -3.25, -2.3, 2.45, 2.95, 2)]
        if sx > 0:
            panels.append((sx, X, -1.2, 0.1, 1.85, 2.45, 2))
    panels.append((-1, X + 0.004, -1.6, -0.9, 0.7, 2.75, 3))
    parts.append(_side_panels(f"{arch}_sides", panels,
                              [mats["stripe_rv_brown"], mats["stripe_rv_orange"], mats["glass"], mats["trim"]]))
    parts += axle_wheels(arch, W, p["axles"], r, mats)
    for obj in parts:
        obj.parent = root

    def paint(d):
        for y in p["axles"]:
            d.side_disc(y, r, r + 0.1, WELL, upper_only=True)
        for y in (-3.1, -2.2):
            d.side(y, y + 0.03, 0.5, 1.3, SEAM)
        d.side(-2.55, -2.38, 1.12, 1.15, DARK)
        d.side(house_y0 + 0.1, hl - 0.1, house_z0 + 0.05, house_z0 + 0.12, (0, 0, 0, 0.4))
        for y in (-0.6, 3.6):  # hatches low on the house
            d.side(y, y + 0.7, 0.75, 1.1, SEAM)
            d.side(y + 0.03, y + 0.67, 0.78, 1.07, (1, 1, 1, 0.12))
        d.end("front", -0.55, 0.55, 0.6, 1.0, DARK)
        for k in range(4):
            d.end("front", -0.5, 0.5, 0.65 + k * 0.09, 0.68 + k * 0.09, (0.5, 0.5, 0.52, 1))
        _plate(d, "rear", 0, 0.75)

    return root, parts, paint


# The country's ridden vehicles take the bike contract (§9): `<arch>_seat` empty, front wheel(s) steer.
def build_atv(mats):
    arch = "atv"
    root = bpy.data.objects.new(arch, None)
    bpy.context.scene.collection.objects.link(root)
    r, ww = 0.29, 0.22
    parts = []
    for tag, x, y in (("FL", 1, -0.62), ("FR", -1, -0.62), ("RL", 1, 0.6), ("RR", -1, 0.6)):
        parts.append(wheel(f"{arch}_wheel_{tag}", r, ww, (x * 0.45, y, r), mats["tyre"]))

    def guard(name, y0, y1):
        return hull(name, [(x * w, y, z) for x in (-1, 1) for (y, w, z) in (
            (y0, 0.58, 0.6), (y1, 0.58, 0.6), (y0 + 0.06, 0.55, 0.72), (y1 - 0.04, 0.55, 0.72))], mats["paint"])

    parts += [
        box(f"{arch}_frame", (0.4, 1.4, 0.12), (0, 0, 0.4), mats["trim"]),
        hull(f"{arch}_body", [(x * w, y, z) for x in (-1, 1) for (y, w, z) in (
            (-0.38, 0.2, 0.5), (0.12, 0.2, 0.5), (-0.32, 0.17, 0.84), (0.06, 0.17, 0.8))], mats["paint"]),
        guard(f"{arch}_guard_f", -0.95, -0.3),
        guard(f"{arch}_guard_r", 0.28, 0.95),
        box(f"{arch}_saddle", (0.3, 0.62, 0.12), (0, 0.24, 0.84), mats["trim"]),
        box(f"{arch}_column", (0.05, 0.05, 0.3), (0, -0.4, 0.88), mats["trim"]),
        box(f"{arch}_bars", (0.72, 0.05, 0.05), (0, -0.44, 1.04), mats["trim"]),
        box(f"{arch}_tail_L", (0.2, 0.04, 0.06), (0, 0.97, 0.64), mats["taillight"]),
    ]
    for x in (-1, 1):
        side = "L" if x > 0 else "R"
        parts += [
            box(f"{arch}_head_{side}", (0.14, 0.04, 0.08), (x * 0.22, -0.96, 0.64), mats["headlight"]),
            box(f"{arch}_board_{side}", (0.16, 0.5, 0.04), (x * 0.32, 0.0, 0.38), mats["trim"]),
        ]
    for end, y in (("f", -0.64), ("r", 0.64)):  # racks over the guards: two rails and three bars
        for x in (-1, 1):
            parts.append(box(f"{arch}_rack{end}_{'L' if x > 0 else 'R'}", (0.04, 0.5, 0.04), (x * 0.42, y, 0.79), mats["trim"]))
        for k in range(3):
            parts.append(box(f"{arch}_rack{end}{k}", (0.88, 0.04, 0.04), (0, y - 0.2 + k * 0.2, 0.79), mats["trim"]))
    seat = bpy.data.objects.new(f"{arch}_seat", None)
    bpy.context.scene.collection.objects.link(seat)
    seat.location = (0, 0.2, 0.9)
    for obj in parts + [seat]:
        obj.parent = root
    return root, parts + [seat]


def build_snowmobile(mats):
    """Two skis on one steering object (`_wheel_FL`, origin on the spindles), a track (`_wheel_RL`) behind."""
    arch = "snowmobile"
    root = bpy.data.objects.new(arch, None)
    bpy.context.scene.collection.objects.link(root)
    ys = -0.85  # the spindles
    ski = []
    for x in (-0.45, 0.45):
        ski += [
            box(f"ski{x}", (0.12, 1.1, 0.04), (x, ys - 0.05, 0.02), mats["trim"]),
            rotate(box(f"tip{x}", (0.12, 0.3, 0.04), (x, ys - 0.74, 0.02), mats["trim"]), (-45, 0, 0),
                   pivot=(x, ys - 0.6, 0.02)),
            box(f"spindle{x}", (0.05, 0.05, 0.34), (x, ys, 0.2), mats["trim"]),
        ]
    ski.append(box("arm", (0.9, 0.06, 0.06), (0, ys, 0.36), mats["trim"]))
    parts = [
        _merge(f"{arch}_wheel_FL", ski, (0, ys, 0.2)),
        hull(f"{arch}_wheel_RL", [(x * 0.25, y, z) for x in (-1, 1) for (y, z) in (
            (-0.35, 0.2), (-0.15, 0.02), (1.2, 0.02), (1.35, 0.2), (1.2, 0.38), (-0.15, 0.38))], mats["tyre"]),
        hull(f"{arch}_tunnel", [(x * 0.3, y, z) for x in (-1, 1) for (y, z) in (
            (-0.3, 0.36), (1.42, 0.36), (1.42, 0.48), (-0.3, 0.56))], mats["paint"]),
        hull(f"{arch}_hood", [(x * w, y, z) for x in (-1, 1) for (y, w, z) in (
            (-1.25, 0.3, 0.3), (-0.3, 0.42, 0.34), (-1.3, 0.2, 0.5), (-0.4, 0.32, 0.86), (-0.95, 0.22, 0.8))], mats["paint"]),
        rotate(box(f"{arch}_windscreen", (0.56, 0.03, 0.3), (0, -0.44, 1.0), mats["glass"]), (-30, 0, 0),
               pivot=(0, -0.42, 0.85)),
        box(f"{arch}_saddle", (0.36, 0.95, 0.14), (0, 0.55, 0.62), mats["trim"]),
        box(f"{arch}_column", (0.05, 0.05, 0.2), (0, -0.28, 0.88), mats["trim"]),
        box(f"{arch}_bars", (0.7, 0.05, 0.05), (0, -0.24, 0.98), mats["trim"]),
        box(f"{arch}_head", (0.32, 0.04, 0.1), (0, -1.31, 0.44), mats["headlight"]),
        box(f"{arch}_tail_L", (0.3, 0.04, 0.06), (0, 1.43, 0.44), mats["taillight"]),
        box(f"{arch}_flap", (0.5, 0.03, 0.26), (0, 1.44, 0.2), mats["trim"]),
    ]
    for x in (-1, 1):
        parts.append(box(f"{arch}_board_{'L' if x > 0 else 'R'}", (0.18, 1.0, 0.03), (x * 0.4, 0.3, 0.34), mats["trim"]))
    seat = bpy.data.objects.new(f"{arch}_seat", None)
    bpy.context.scene.collection.objects.link(seat)
    seat.location = (0, 0.35, 0.72)
    for obj in parts + [seat]:
        obj.parent = root
    return root, parts + [seat]


def _paint_bounds(parts):
    """Bounding box (root frame) of an archetype's paint-carrying parts: what the decal regions cover."""
    lo, hi = [1e9] * 3, [-1e9] * 3
    for obj in parts:
        if not any(m and m.name == "paint" for m in obj.data.materials):
            continue
        for v in obj.data.vertices:
            p = obj.matrix_world @ v.co
            for k in range(3):
                lo[k], hi[k] = min(lo[k], p[k]), max(hi[k], p[k])
    return lo, hi


def build(out_dir: Path, thumbs: bool = False):
    reset_scene()
    mats = {
        "paint": material("paint", (235, 235, 235), 0.45),
        "glass": material("glass", (32, 42, 56), 0.15),
        "tyre": material("tyre", (22, 22, 22), 0.95),
        "headlight": material("headlight", (255, 244, 194), 0.3),
        "taillight": material("taillight", (220, 40, 30), 0.3),
        "trim": material("trim", (24, 26, 30), 0.6),
        "siren_red": material("siren_red", (230, 30, 30), 0.3),
        "siren_blue": material("siren_blue", (30, 80, 240), 0.3),
        # Fixed colours (not tinted): liveries and fittings.
        "chrome": material("chrome", (190, 194, 200), 0.25),
        "sign": material("sign", (255, 170, 40), 0.4),
        "amb_red": material("amb_red", (210, 30, 30), 0.5),
        "hazard": material("hazard", (240, 196, 30), 0.6),
        "amber": material("amber", (245, 150, 20), 0.3),
        "dark": material("dark", (12, 12, 14), 0.9),
        "wafer": material("wafer", (214, 160, 90), 0.8),
        "scoop_pink": material("scoop_pink", (250, 160, 190), 0.6),
        "scoop_cream": material("scoop_cream", (250, 238, 210), 0.6),
        "awning_pink": material("awning_pink", (240, 110, 160), 0.6),
        "awning_white": material("awning_white", (245, 245, 245), 0.6),
        # Northridge's.
        "wood": material("wood", (128, 82, 46), 0.7),
        "bark": material("bark", (84, 62, 44), 0.95),
        "log_end": material("log_end", (206, 168, 112), 0.85),
        "siren_amber_glow": material("siren_amber_glow", (255, 160, 20), 0.3),
        "stripe_rv_brown": material("stripe_rv_brown", (110, 64, 36), 0.5),
        "stripe_rv_orange": material("stripe_rv_orange", (226, 130, 40), 0.5),
    }
    # Everything is built at the origin (decal UVs are taken in each root's frame), then laid out.
    built = []  # (root, parts, painter, pixels per metre)
    for arch, spec in CARS.items():
        built.append((*build_car(arch, spec, mats), CAR_PPM))
    for arch, params in TRUCKS.items():
        built.append((*build_truck(arch, params, mats), COUNTRY_PPM if arch == "snowplough" else TRUCK_PPM))
    built.append((*build_logging_truck(mats), COUNTRY_PPM))
    built.append((*build_rv(mats), COUNTRY_PPM))
    bikes = [build_bike(arch, params, mats) for arch, params in BIKES.items()]
    bikes += [build_atv(mats), build_snowmobile(mats)]

    bpy.context.view_layer.update()
    decals = []
    for root, parts, painter, ppm in built:
        for obj in parts:
            _apply_modifiers(obj)
        decals.append(CarDecals(root.name, *_paint_bounds(parts), ppm))
    img = pack(decals)
    for (root, parts, painter, _ppm), d in zip(built, decals):
        painter(d)
        for obj in parts:
            decal_uvs(obj, d, obj.matrix_world)
        root["decals"] = 1

    objects = []
    for i, (root, parts, _painter, _ppm) in enumerate(built):
        objects += [root, *parts]
        root.location.x = i * 3.6  # side by side in the .blend / thumbnail; the game re-centres
    for k, (root, parts) in enumerate(bikes):
        objects += [root, *parts]
        root.location.x = -(k + 1) * 3.0

    export_glb(out_dir / "vehicles.glb", objects)
    save_png(img, out_dir / "vehicle_decals.png", bpy)
    if thumbs:
        render_thumbnail(THUMBS / "vehicles.png", target_height=6)
