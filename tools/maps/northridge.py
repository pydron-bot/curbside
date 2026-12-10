#!/usr/bin/env python3
"""Writes src/world/maps/northridge.json: Northridge, a mountain valley about 2 x 2 km
(docs/NORTHRIDGE.md). Route 9 runs up the middle from the south pass (a barrier for now:
Low Key's east causeway will arrive there) through Elk Meadow, the town and the forest to
the gorge bridge, closed on its near side (its far end links to a map still to come).
Ridge Road crosses the town east to Mill Flats (the mill, the junkyard, the trailer park)
and west to Cedar Hollow; gravel and dirt roads branch off both to the homes and
businesses. A ring of mountains (one ground, in sectors) walls it all round.

Run, then `CURBSIDE_WRITE_MAPS=1 npx vitest run tests/mapFiles.test.ts` puts it in
canonical form. Seeded: the same file every run."""
import json, math, random, os, sys

rng = random.Random(4711)
R = rng.random

nodes, edges, lots, pads, props, parking = [], [], [], [], [], []
pos = {}
degree = {}


def node(nid, x, z, **kw):
    n = {"id": nid, "x": round(x, 2), "z": round(z, 2), **kw}
    nodes.append(n)
    pos[nid] = (x, z)
    degree.setdefault(nid, 0)
    return nid


# --- Curves (the engine's centripetal Catmull-Rom: world/roadGraph.ts sampleCurve) ---

def catmull(p0, p1, p2, p3, t):
    d = lambda a, b: max(1e-4, math.sqrt(math.hypot(b[0] - a[0], b[1] - a[1])))
    t0 = 0
    t1 = t0 + d(p0, p1)
    t2 = t1 + d(p1, p2)
    t3 = t2 + d(p2, p3)
    u = t1 + (t2 - t1) * t

    def lerp(a, b, ta, tb):
        w = (u - ta) / (tb - ta)
        return (a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w)

    a1 = lerp(p0, p1, t0, t1)
    a2 = lerp(p1, p2, t1, t2)
    a3 = lerp(p2, p3, t2, t3)
    b1 = lerp(a1, a2, t0, t2)
    b2 = lerp(a2, a3, t1, t3)
    return lerp(b1, b2, t1, t2)


def sample(pts, step=4.0):
    if len(pts) == 2:
        (ax, az), (bx, bz) = pts
        n = max(1, math.ceil(math.hypot(bx - ax, bz - az) / step))
        return [(ax + (bx - ax) * i / n, az + (bz - az) * i / n) for i in range(n + 1)]
    ext = lambda a, b: (2 * a[0] - b[0], 2 * a[1] - b[1])
    P = [ext(pts[0], pts[1])] + list(pts) + [ext(pts[-1], pts[-2])]
    out = [pts[0]]
    for i in range(1, len(P) - 2):
        l = math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1])
        n = max(1, math.ceil(l / step))
        for k in range(1, n + 1):
            out.append(catmull(P[i - 1], P[i], P[i + 1], P[i + 2], k / n))
    return out


# Every road's samples, for the clearances: cell -> [(x, z, half width, edge id)].
ROAD_CELL = 24
road_cells = {}
edge_line = {}


def index_edge(eid, line, hw):
    for (x, z) in line:
        road_cells.setdefault((math.floor(x / ROAD_CELL), math.floor(z / ROAD_CELL)), []).append((x, z, hw, eid))


def road_gap(x, z, reach=60, skip=()):
    """Distance from (x, z) to the nearest road's edge (not those in `skip`), capped at `reach`."""
    best = reach
    c0, c1 = math.floor((x - reach) / ROAD_CELL), math.floor((x + reach) / ROAD_CELL)
    r0, r1 = math.floor((z - reach) / ROAD_CELL), math.floor((z + reach) / ROAD_CELL)
    for cx in range(c0, c1 + 1):
        for cz in range(r0, r1 + 1):
            for (px, pz, hw, eid) in road_cells.get((cx, cz), ()):
                if eid in skip:
                    continue
                d = math.hypot(px - x, pz - z) - hw
                if d < best:
                    best = d
    return best


STYLE = {
    # kerb to kerb, lanes, speed
    "highway": (14, 22),
    "ridge": (11, 17),
    "main": (16, 12),
    "street": (12, 12),
    "gravel": (8.5, 13),
    "dirt": (6.5, 10),
}


def edge(eid, a, b, kind, via=None, major=False, access=None, deck=None, width=None, speed=None):
    style = {"ridge": "highway", "main": "street"}.get(kind, kind)
    w, sp = STYLE[kind]
    if width:
        w = width
    if speed:
        sp = speed
    e = {"id": eid, "a": a, "b": b, "style": style, "width": w, "lanes": [1, 1], "speed": sp}
    if via:
        e["via"] = [[round(x, 2), round(z, 2)] for (x, z) in via]
    if major:
        e["major"] = True
    if access:
        e["access"] = access
    if deck:
        e["deck"] = deck
    edges.append(e)
    degree[a] += 1
    degree[b] += 1
    line = sample([pos[a]] + (via or []) + [pos[b]])
    edge_line[eid] = (line, w / 2, kind)
    index_edge(eid, line, w / 2)
    return eid


# --- The valley: its outline (the mountains' foot) ---
# A rounded rectangle, wobbled. North is -z. The gorge runs across the north under the ring.
VW, VE, VN, VS = -945, 945, -812, 822
CORNER = 170


def wobble(t, amp, *freqs):
    return amp * sum(math.sin(t * f + p) for (f, p) in freqs) / len(freqs)


def outline():
    pts = []
    # Clockwise on screen from the north-west corner: north edge west to east, east edge, south, west.
    sides = [((VW + CORNER, VN), (VE - CORNER, VN)), ((VE, VN + CORNER), (VE, VS - CORNER)), ((VE - CORNER, VS), (VW + CORNER, VS)), ((VW, VS - CORNER), (VW, VN + CORNER))]
    centres = [(VE - CORNER, VN + CORNER), (VE - CORNER, VS - CORNER), (VW + CORNER, VS - CORNER), (VW + CORNER, VN + CORNER)]
    for k, ((ax, az), (bx, bz)) in enumerate(sides):
        L = math.hypot(bx - ax, bz - az)
        n = max(2, int(L / 30))
        for i in range(n):
            t = i / n
            pts.append((ax + (bx - ax) * t, az + (bz - az) * t))
        cx, cz = centres[k]
        a0 = [-math.pi / 2, 0, math.pi / 2, math.pi][k]
        for i in range(6):
            a = a0 + (i / 6) * math.pi / 2
            pts.append((cx + CORNER * math.cos(a), cz + CORNER * math.sin(a)))
    out = []
    for i, (x, z) in enumerate(pts):
        # Push in and out along the ray from the middle: spurs and bays.
        a = math.atan2(z, x)
        r = math.hypot(x, z)
        dr = wobble(a, 34, (3, 0.4), (7, 1.9), (13, 4.1)) + wobble(a, 14, (23, 0.7), (31, 2.2))
        k = (r - dr) / r
        out.append((x * k, z * k))
    return out


VALLEY = outline()

# The passes: the north run-on past the gorge (to a map still to come) and the south pass road (Low Key's, one day).
NORTH_X = 8
GORGE_Z = -762


def gorge_poly():
    top, bot = [], []
    for i in range(0, 41):
        x = -990 + i * 49.5
        # Straight and narrower where Route 9 crosses, so the closure and the bridge's feet stand on the rim's ground.
        calm = min(1.0, abs(x) / 120)
        c = GORGE_Z + wobble(x / 160, 9, (1, 0.3), (2.3, 1.2)) * calm
        hw = min(19 + wobble(x / 90, 6, (1, 2.0), (1.7, 0.5)), 16 + 9 * calm)
        top.append((x, c - hw))
        bot.append((x, c + hw))
    return top + bot[::-1]


GORGE = gorge_poly()


def inside(poly, x, z):
    c = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, zi = poly[i]
        xj, zj = poly[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            c = not c
        j = i
    return c


def seg_dist(px, pz, ax, az, bx, bz):
    dx, dz = bx - ax, bz - az
    l2 = dx * dx + dz * dz
    t = 0 if l2 == 0 else max(0, min(1, ((px - ax) * dx + (pz - az) * dz) / l2))
    return math.hypot(px - ax - dx * t, pz - az - dz * t)


def poly_dist(poly, x, z):
    return min(seg_dist(x, z, *poly[i], *poly[(i + 1) % len(poly)]) for i in range(len(poly)))


def valley_room(x, z):
    """How far (x, z) is inside the valley from the mountains' foot and the gorge's rim (negative outside)."""
    if not inside(VALLEY, x, z) or inside(GORGE, x, z):
        return -1
    return min(poly_dist(VALLEY, x, z), poly_dist(GORGE, x, z))


# --- Route 9: the spine, south to north ---
# Low Key's east causeway comes in here (the crossing, docs/systems/crossing.md).
node("pass-end", -40, 978, barrier=True, link="lowkey")
node("pass-mouth", 70, 790)
node("r9-a", 38, 672)
node("r9-b", -18, 540)
node("r9-c", -8, 405)
node("r9-d", 22, 290)
node("t-s", 0, 170, control="stop")
node("t-m", 0, 60, control="signal")
node("t-n", 0, -50, control="stop")
node("r9-e", -22, -200)
node("r9-f", 28, -355)
node("r9-g", 6, -505)
node("r9-h", -18, -640)
node("gorge-s", 0, -728)
node("gorge-n", 4, -800)
# The run-on's end: a barrier, and a link to the map north (a placeholder id: no world of that name ships yet, so it's closed).
node("north-end", NORTH_X, -978, barrier=True, link="northpass")

edge("r9-pass", "pass-mouth", "pass-end", "highway", via=[(108, 858), (48, 918), (-48, 952)], major=True)
edge("r9-0", "r9-a", "pass-mouth", "highway", via=[(62, 735)], major=True)
edge("r9-1", "r9-b", "r9-a", "highway", via=[(6, 610)], major=True)
edge("r9-2", "r9-c", "r9-b", "highway", via=[(-22, 470)], major=True)
edge("r9-3", "r9-d", "r9-c", "highway", via=[(12, 350)], major=True)
edge("r9-4", "t-s", "r9-d", "highway", via=[(10, 232)], major=True)
# In town Route 9 is a street with sidewalks.
edge("r9-t1", "t-m", "t-s", "street", major=True, width=14, speed=13)
edge("r9-t2", "t-n", "t-m", "street", major=True, width=14, speed=13)
edge("r9-5", "r9-e", "t-n", "highway", via=[(-14, -125)], major=True)
edge("r9-6", "r9-f", "r9-e", "highway", via=[(4, -282)], major=True)
edge("r9-7", "r9-g", "r9-f", "highway", via=[(22, -430)], major=True)
edge("r9-8", "r9-h", "r9-g", "highway", via=[(-10, -575)], major=True)
edge("r9-9", "gorge-s", "r9-h", "highway", via=[(-8, -690)], major=True)
# The bridge over the gorge and the run-on through the ring: closed before the bridge (ROAD CLOSED on the near side).
edge("r9-bridge", "gorge-s", "gorge-n", "highway", major=True, access="closed", deck={"height": 1.6, "ramp": [14, 14]})
edge("r9-runon", "gorge-n", "north-end", "highway", via=[(6, -900)], major=True, access="closed")

# --- The town: Main Street (Ridge Road's town stretch) and two back streets, five blocks across ---
TX = [-210, -105, 0, 105, 210]
TZ = {"f": -50, "m": 60, "s": 170}
for row, z in TZ.items():
    for i, x in enumerate(TX):
        nid = {("f", 2): "t-n", ("m", 2): "t-m", ("s", 2): "t-s"}.get((row, i), f"{row}{i}")
        if nid in pos:
            continue
        kw = {}
        if row == "m" and i == 3:
            kw["control"] = "signal"
        elif row == "m":
            kw["control"] = "stop"
        node(nid, x, z, **kw)
tid = lambda row, i: {("f", 2): "t-n", ("m", 2): "t-m", ("s", 2): "t-s"}.get((row, i), f"{row}{i}")
for i in range(4):
    edge(f"main{i}", tid("m", i), tid("m", i + 1), "main", major=True)
    edge(f"first{i}", tid("f", i), tid("f", i + 1), "street")
    edge(f"second{i}", tid("s", i), tid("s", i + 1), "street")
for i in (0, 1, 3, 4):
    edge(f"cross{i}n", tid("f", i), tid("m", i), "street")
    edge(f"cross{i}s", tid("m", i), tid("s", i), "street")

# --- Ridge Road, west to Cedar Hollow and east to Mill Flats ---
node("rw-1", -360, 42)
node("rw-2", -505, 4)
node("rw-3", -650, -42)
node("rw-4", -790, -88)
node("rw-end", -872, -118)
edge("ridge-w0", "rw-1", "m0", "ridge", via=[(-290, 58)], major=True)
edge("ridge-w1", "rw-2", "rw-1", "ridge", via=[(-430, 30)], major=True)
edge("ridge-w2", "rw-3", "rw-2", "ridge", via=[(-580, -24)], major=True)
edge("ridge-w3", "rw-4", "rw-3", "ridge", via=[(-720, -60)], major=True)
edge("ridge-w4", "rw-end", "rw-4", "ridge")
node("re-1", 335, 52)
node("re-2", 470, 22)
node("re-3", 620, -18)
node("re-4", 765, -60)
node("re-end", 868, -96)
edge("ridge-e0", "m4", "re-1", "ridge", via=[(270, 60)], major=True)
edge("ridge-e1", "re-1", "re-2", "ridge", via=[(400, 42)], major=True)
edge("ridge-e2", "re-2", "re-3", "ridge", via=[(545, 4)], major=True)
edge("ridge-e3", "re-3", "re-4", "ridge", via=[(690, -36)], major=True)
edge("ridge-e4", "re-4", "re-end", "ridge")

# --- Hand-laid country roads: the mill, the junkyard, the trailer park, the quarry ---
node("jy", 640, 150)
edge("yard-rd", "re-3", "jy", "gravel", via=[(632, 70)])
node("tp", 470, 175)
node("tp-loop", 410, 250)
edge("trailer-rd", "re-2", "tp", "gravel", via=[(478, 100)])
edge("trailer-loop", "tp", "tp-loop", "gravel", via=[(520, 250), (470, 290)])
edge("trailer-back", "tp-loop", "tp", "gravel", via=[(400, 200)])
node("mill", 720, -190)
edge("mill-rd", "re-4", "mill", "gravel", via=[(748, -130)])
node("quarry", 735, -520)
edge("quarry-rd", "mill", "quarry", "dirt", via=[(700, -300), (760, -420)])

# --- Gravel and dirt roads off the trunk: grown from the junctions, clear of each other ---
TOWN = (-260, -95, 260, 215)


def in_town(x, z, m=0):
    return TOWN[0] - m < x < TOWN[2] + m and TOWN[1] - m < z < TOWN[3] + m


RESERVED = [
    (690, 150, 80),  # the junkyard
    (470, 240, 70),  # the trailer park
    (740, -210, 90),  # the mill
    (735, -545, 110),  # the quarry
    (330, 15, 30),  # the fire station
]


def reserved(x, z, m=0):
    return any(math.hypot(x - rx, z - rz) < r + m for (rx, rz, r) in RESERVED)


spur_count = [0]


def grow(start, heading, style, legs, depth=0, clear=46):
    """A road out of node `start` along `heading`, `legs` junctions long, each a curve; side roads off its junctions."""
    at = start
    h = heading
    made = []
    for leg in range(legs):
        ok = False
        for attempt in range(14):
            hh = h + (R() - 0.5) * (0.9 if attempt < 7 else 1.8)
            L = 110 + R() * 90 if style == "gravel" else 80 + R() * 70
            ax, az = pos[at]
            bx, bz = ax + math.sin(hh) * L, az + math.cos(hh) * L
            mx, mz = (ax + bx) / 2 + math.cos(hh) * (R() - 0.5) * 50, (az + bz) / 2 - math.sin(hh) * (R() - 0.5) * 50
            line = sample([(ax, az), (mx, mz), (bx, bz)], 6)
            good = True
            skip = {e["id"] for e in edges if e["a"] == at or e["b"] == at}
            for k, (x, z) in enumerate(line):
                if valley_room(x, z) < 45 or in_town(x, z, 30) or reserved(x, z, 25):
                    good = False
                    break
                near = road_gap(x, z, clear + 10, skip if k * 6 < 70 else ())
                if near < clear:
                    good = False
                    break
            if good:
                ok = True
                break
        if not ok:
            break
        spur_count[0] += 1
        nid = node(f"g{spur_count[0]}", bx, bz)
        edge(f"e-{nid}", at, nid, style, via=[(mx, mz)])
        made.append(nid)
        at = nid
        h = hh
    for nid in made[:-1]:
        if depth < 2 and R() < (0.75 if depth == 0 else 0.45):
            side = 1 if R() < 0.5 else -1
            grow(nid, h + side * (math.pi / 2 + (R() - 0.5) * 0.6), "dirt", 2 + int(R() * 3), depth + 1, clear=40)
    return made


# From Route 9, both sides; from Ridge Road, both sides. Headings: 0 is south (+z), pi/2 east.
PLAN = [
    ("r9-a", math.pi / 2, "gravel", 4), ("r9-a", -math.pi / 2, "gravel", 4),
    ("r9-b", math.pi / 2, "gravel", 4), ("r9-b", -math.pi / 2, "gravel", 5),
    ("r9-c", math.pi / 2, "gravel", 4), ("r9-c", -math.pi / 2, "gravel", 4),
    ("r9-d", -math.pi / 2, "gravel", 3), ("r9-d", math.pi / 2, "gravel", 3),
    ("r9-e", -math.pi / 2, "gravel", 4), ("r9-e", math.pi / 2, "gravel", 4),
    ("r9-f", math.pi / 2, "gravel", 4), ("r9-f", -math.pi / 2, "gravel", 4),
    ("r9-g", -math.pi / 2, "gravel", 4), ("r9-g", math.pi / 2, "gravel", 3),
    ("r9-h", -math.pi / 2, "dirt", 4), ("r9-h", math.pi / 2, "dirt", 4),
    ("rw-1", math.pi, "gravel", 3), ("rw-1", 0, "gravel", 3),
    ("rw-2", math.pi, "dirt", 4), ("rw-2", 0, "dirt", 4),
    ("rw-3", math.pi, "dirt", 4), ("rw-3", 0, "dirt", 4),
    ("rw-4", math.pi, "dirt", 3), ("rw-4", 0, "dirt", 3),
    ("re-1", math.pi, "gravel", 3), ("re-2", math.pi, "gravel", 3),
    ("re-4", 0, "gravel", 3), ("re-3", math.pi, "dirt", 3),
    ("s0", 0, "gravel", 3), ("s4", 0, "gravel", 3),
    ("f0", math.pi, "gravel", 3), ("f4", math.pi, "gravel", 3),
]
for (n, h, s, legs) in PLAN:
    grow(n, h, s, legs + 1)


def connect():
    """Join dead ends to a road nearby with a dirt track, where it runs clear: loops, not only cul-de-sacs."""
    ends = [n for n in list(pos) if degree[n] == 1 and n.startswith("g")]
    for a in ends:
        if degree[a] != 1:
            continue
        ax, az = pos[a]
        best = None
        for b, (bx, bz) in pos.items():
            if b == a or not b.startswith(("g", "r9-", "rw-", "re-")) or b.startswith(("r9-pass", "gorge")) or degree[b] >= 4:
                continue
            d = math.hypot(bx - ax, bz - az)
            if 70 < d < 190 and (best is None or d < best[0]):
                line = sample([(ax, az), (bx, bz)], 6)
                skip = {e["id"] for e in edges if a in (e["a"], e["b"]) or b in (e["a"], e["b"])}
                if all(valley_room(x, z) > 40 and not in_town(x, z, 20) and not reserved(x, z, 20) and road_gap(x, z, 40, skip) > 30 for (x, z) in line[3:-3]):
                    best = (d, b)
        if best:
            spur_count[0] += 1
            edge(f"e-link{spur_count[0]}", a, best[1], "dirt")


connect()

# --- Lots ---
used = []  # (x, z, r): every lot's and pad's footprint as a circle


def free(x, z, r):
    return all(math.hypot(x - ux, z - uz) > r + ur for (ux, uz, ur) in used)


def heading_of(x, z):
    return math.atan2(x, z)


def corners(x, z, rot, w, d):
    fx, fz = math.sin(rot), math.cos(rot)
    tx, tz = fz, -fx
    return [(x + tx * a * w / 2 + fx * b * d / 2, z + tz * a * w / 2 + fz * b * d / 2) for a in (-1, 1) for b in (-1, 1)]


def lot_clear(x, z, rot, w, d, gap, skip=()):
    pts = corners(x, z, rot, w, d) + [(x, z)]
    return all(road_gap(px, pz, gap + 2, skip) >= gap for (px, pz) in pts) and all(valley_room(px, pz) > 14 for (px, pz) in pts)


def add_lot(kind, x, z, rot, w, d, h, wall=None, roof=None, sign=None):
    l = {"id": f"L{len(lots)}", "kind": kind, "x": round(x, 2), "z": round(z, 2), "rot": round(rot, 4), "w": round(w, 2), "d": round(d, 2), "h": round(h, 2),
         "wall": rng.randrange(12) if wall is None else wall, "roof": rng.randrange(8) if roof is None else roof, "seed": round(R(), 4)}
    if sign:
        l["sign"] = sign
    lots.append(l)
    used.append((x, z, math.hypot(w, d) / 2 + 1.5))
    return l


def add_pad(x, z, rot, w, d, bays):
    pads.append({"x": round(x, 2), "z": round(z, 2), "rot": round(rot, 4), "w": round(w, 2), "d": round(d, 2), "bays": bays})


def walk(eid, step_fn, start=14, end=14):
    """Offer places along an edge to `step_fn(x, z, tx, tz, s)`; it returns how far to step."""
    line, hw, kind = edge_line[eid]
    cum = [0.0]
    for i in range(1, len(line)):
        cum.append(cum[-1] + math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]))
    s = start
    while s < cum[-1] - end:
        i = max(1, next(k for k in range(1, len(cum)) if cum[k] >= s))
        t = (s - cum[i - 1]) / max(1e-6, cum[i] - cum[i - 1])
        x = line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t
        z = line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t
        l = cum[i] - cum[i - 1]
        tx, tz = (line[i][0] - line[i - 1][0]) / l, (line[i][1] - line[i - 1][1]) / l
        s += step_fn(x, z, tx, tz, s)


SIDEWALK = 3
# Civic and shops: picked as they're laid.
TOWN_SIGNS = ["GENERAL STORE", "TIMBER DINER", "HARDWARE", "STUMP BAR", "BAKERY", "TRADING POST", "FEED & SEED", "ELK LODGE"]
stations = {}


def station_lot(eid, at_s, side, w, d, kind):
    """A lot behind a car park, as Low Key's boulevard shops (world/lowKey.ts), at `at_s` along an edge."""
    line, hw, _ = edge_line[eid]
    res = {}

    def place(x, z, tx, tz, s):
        if res:
            return 1e9
        nx, nz = -tz * side, tx * side
        rot = heading_of(-nx, -nz)
        park = 13
        off = hw + SIDEWALK + park + d / 2
        lx, lz = x + nx * off, z + nz * off
        po = hw + SIDEWALK + park / 2 + 0.5
        px, pz = x + nx * po, z + nz * po
        res.update(x=lx, z=lz, rot=rot, px=px, pz=pz, nx=nx, nz=nz, tx=tx, tz=tz)
        return 1e9

    walk(eid, place, start=at_s, end=0)
    r = res
    lot = add_lot(kind, r["x"], r["z"], r["rot"], w, d, 5.2)
    add_pad(r["px"], r["pz"], r["rot"], w + 4, 13, True)
    used.append((r["px"], r["pz"], (w + 4) / 2 + 1))
    return lot, r


def police_at(eid, s, side):
    lot, r = station_lot(eid, s, side, 17, 12.5, "police")
    lot.update(sign="POLICE", wall=9, roof=6, h=5.2)
    fx, fz = math.sin(r["rot"]), math.cos(r["rot"])
    tx, tz = fz, -fx
    out = 13 / 2 + SIDEWALK / 2 - 0.5
    door = {"x": r["px"] + fx * out, "z": r["pz"] + fz * out, "heading": r["rot"]}
    bays = [{"x": r["px"] + fx * 1.5 + tx * a, "z": r["pz"] + fz * 1.5 + tz * a, "heading": r["rot"] + math.pi} for a in (-4.2, 0, 4.2)]
    stations["police"] = {**door, "bays": bays}


def hospital_at(eid, s, side):
    lot, r = station_lot(eid, s, side, 18, 14, "hospital")
    lot.update(sign="HOSPITAL", wall=9, roof=4, h=6.2)
    fx, fz = math.sin(r["rot"]), math.cos(r["rot"])
    tx, tz = fz, -fx
    out = 13 / 2 + SIDEWALK / 2 - 0.5
    door = {"x": r["px"] + fx * out, "z": r["pz"] + fz * out, "heading": r["rot"]}
    bays = [{"x": r["px"] + fx * 1.5 + tx * a, "z": r["pz"] + fz * 1.5 + tz * a, "heading": r["rot"] + math.pi} for a in (-3, 3)]
    kerb = SIDEWALK / 2 + 2.2
    stations["hospital"] = {**door, "bays": bays, "bayX": door["x"] + fx * kerb, "bayZ": door["z"] + fz * kerb}


def fire_at(eid, s, side):
    # The lot as a shop's, then shrunk to the firehouse's walls at its back (world/lowKey.ts takeStations).
    lot, r = station_lot(eid, s, side, 15, 13, "fire")
    rot = r["rot"]
    fx, fz = math.sin(rot), math.cos(rot)
    tx, tz = fz, -fx
    front_x, front_z = lot["x"] + fx * lot["d"] / 2, lot["z"] + fz * lot["d"] / 2
    lot.update(w=13, d=11, h=4.5, x=round(front_x - fx * 5.5, 2), z=round(front_z - fz * 5.5, 2))
    pads[-1]["bays"] = False
    out = 13 / 2 + SIDEWALK / 2 - 0.5
    door = {"x": r["px"] + fx * out, "z": r["pz"] + fz * out, "heading": rot}
    bays = [{"x": front_x + fx * 4.5 + tx * a, "z": front_z + fz * 4.5 + tz * a, "heading": rot} for a in (-3.2, 3.2)]
    stations["fire"] = {**door, "bays": bays, "frontX": front_x, "frontZ": front_z}


# Police on Main Street (south side, between the west cross street and Route 9); the clinic on Route 9 at the
# south edge of town (east side); the fire station on Ridge Road east of town (north side, facing south).
police_at("main1", 34, 1)
hospital_at("r9-4", 40, 1)
fire_at("ridge-e0", 70, -1)

# Main Street: shopfronts at the back of the sidewalk, both sides.
for i in range(4):
    eid = f"main{i}"
    for side in (1, -1):
        def shop(x, z, tx, tz, s, side=side, eid=eid):
            if R() < 0.12:
                return 10
            nx, nz = -tz * side, tx * side
            rot = heading_of(-nx, -nz)
            w = 10 + R() * 8
            d = 12 + R() * 5
            hw = edge_line[eid][1]
            off = hw + SIDEWALK + d / 2 + 0.3
            x2, z2 = x + nx * off, z + nz * off
            if not free(x2, z2, math.hypot(w, d) / 2 - 1.5) or not lot_clear(x2, z2, rot, w, d, 2.5, {eid}):
                return 6
            sign = rng.choice(TOWN_SIGNS) if R() < 0.35 else None
            add_lot("shop", x2, z2, rot, w, d, 4.4 + R() * 2.4, sign=sign)
            return w + 1.5 + R() * 3

        walk(eid, shop, start=12, end=12)

# Town houses on the back and cross streets.
def house_row(eid, setback=(5, 8), gap=(6, 12), skip_chance=0.1, trailer=0.08):
    line, hw, kind = edge_line[eid]
    walk_w = SIDEWALK if kind in ("street", "main") else 0
    for side in (1, -1):
        def house(x, z, tx, tz, s, side=side):
            if R() < skip_chance:
                return 12 if gap[1] < 20 else gap[0]
            nx, nz = -tz * side, tx * side
            rot = heading_of(-nx, -nz)
            tr = R() < trailer
            w = 5 if tr else 8.5 + R() * 4
            d = 14 if tr else 8.5 + R() * 4
            sb = setback[0] + R() * (setback[1] - setback[0])
            off = hw + walk_w + sb + d / 2
            x2, z2 = x + nx * off, z + nz * off
            if not free(x2, z2, math.hypot(w, d) / 2) or not lot_clear(x2, z2, rot, w, d, sb - 0.5, {eid}):
                return 6
            add_lot("trailer" if tr else "house", x2, z2, rot, w, d, 2.8 if tr else 3.1 + R() * 0.8)
            # A driveway beside it, kerb to the front.
            dw = 3.4
            s2 = 1 if R() < 0.5 else -1
            along = s2 * (w / 2 + dw / 2 + 0.4)
            dd = sb + d * 0.6
            dOff = hw + walk_w + dd / 2
            dx, dz = x + nx * dOff + tx * along, z + nz * dOff + tz * along
            if free(dx, dz, 1.5):
                add_pad(dx, dz, rot, dw, dd, False)
                used.append((dx, dz, 2.0))
                if R() < 0.4:
                    parking.append({"x": round(dx + nx * (dd / 2 - 3), 2), "z": round(dz + nz * (dd / 2 - 3), 2), "heading": round(rot + (0 if R() < 0.5 else math.pi), 4)})
            return w + gap[0] + R() * (gap[1] - gap[0])

        walk(eid, house, start=16 + (R() * gap[0] if gap[1] > 20 else 0), end=16)


for e in list(edges):
    if e["id"].startswith(("first", "second", "cross")):
        house_row(e["id"])

# Out of town: cabins and houses spread along the country roads, a long driveway each.
for e in list(edges):
    eid = e["id"]
    kind = edge_line[eid][2]
    if kind in ("gravel", "dirt"):
        house_row(eid, setback=(10, 26), gap=(110, 230), skip_chance=0.45, trailer=0.12)
    elif kind in ("highway", "ridge") and not e.get("access"):
        house_row(eid, setback=(14, 28), gap=(60, 160), skip_chance=0.45, trailer=0.05)

# The trailer park: trailers both sides of its loop.
for eid in ("trailer-loop", "trailer-back"):
    house_row(eid, setback=(5, 7), gap=(4, 7), skip_chance=0.05, trailer=0.95)

# The mill and its yard (a big shed and an office), the junkyard's office.
used.append((775, -215, 17))  # the sawmill (a model, placed below)
R()  # the shed lot's seed, drawn as before so the rest of the file stays put
add_lot("shop", 700, -150, heading_of(0.2, 1), 10, 8, 3.6, wall=5, roof=5)
add_lot("shop", 662, 118, heading_of(-1, 0), 9, 7, 3.4, wall=10, roof=0, sign="SALVAGE")

# --- Grounds ---
surfaces = [{"id": "land", "kind": "land", "poly": [[-1000, -1000], [1000, -1000], [1000, 1000], [-1000, 1000]]}]


def blob(cx, cz, rx, rz, n=18, amp=0.18, rot=0.0):
    out = []
    ph = R() * 6.28
    for k in range(n):
        a = k / n * 2 * math.pi
        r = 1 + amp * (math.sin(a * 3 + ph) * 0.6 + math.sin(a * 5 + ph * 2) * 0.4)
        x, z = rx * r * math.cos(a), rz * r * math.sin(a)
        out.append([round(cx + x * math.cos(rot) - z * math.sin(rot), 2), round(cz + x * math.sin(rot) + z * math.cos(rot), 2)])
    return out


def surf(sid, kind, poly):
    surfaces.append({"id": sid, "kind": kind, "poly": [[round(x, 2), round(z, 2)] for (x, z) in poly]})


# Open woods round the town and along Ridge Road; meadows in the south (Elk Meadow) and a few clearings.
surf("woods-town", "woods", blob(0, 60, 420, 300, 22, 0.15))
surf("woods-west", "woods", blob(-560, -10, 240, 160, 16))
surf("woods-east", "woods", blob(560, 60, 260, 200, 16))
surf("woods-north", "woods", blob(-180, -420, 220, 160, 16))
surf("meadow-elk", "meadow", blob(-40, 560, 520, 190, 24, 0.2))
surf("meadow-elk-w", "meadow", blob(-560, 520, 260, 150, 18, 0.22))
surf("meadow-elk-e", "meadow", blob(520, 520, 260, 170, 18, 0.22))
surf("meadow-north", "meadow", blob(380, -470, 150, 100, 14, 0.25))
surf("meadow-west", "meadow", blob(-640, -360, 130, 110, 14, 0.25))
surf("town", "meadow", [(-255, -92), (255, -92), (255, 212), (-255, 212)])
surf("junkyard", "gravel", [(612, 95), (760, 100), (765, 205), (615, 210)])
surf("mill-yard", "gravel", [(650, -255), (820, -260), (825, -140), (660, -130)])
surf("trailer-park", "gravel", blob(460, 245, 85, 70, 14, 0.12))
surf("quarry", "dirt", blob(740, -560, 110, 80, 16, 0.2))
surf("farm-w", "dirt", blob(-330, 600, 45, 35, 10, 0.15))
surf("farm-e", "dirt", blob(300, 640, 45, 35, 10, 0.15))
surf("gorge", "gorge", GORGE)

# The mountain ring: the square out to 1,400 m less the valley, in sectors (each a simple outline),
# with the two passes cut through: the north run-on and the south pass road, each a corridor 50 m across.
OUT = 1395


def project(x, z):
    """Out from the middle along the ray through (x, z) to the outer square."""
    k = OUT / max(abs(x), abs(z))
    return (x * k, z * k)


def corridor(eid, half, z_from, z_to):
    line = edge_line[eid][0]
    left, right = [], []
    for i in range(len(line)):
        a = line[max(0, i - 1)]
        b = line[min(len(line) - 1, i + 1)]
        l = math.hypot(b[0] - a[0], b[1] - a[1])
        tx, tz = (b[0] - a[0]) / l, (b[1] - a[1]) / l
        x, z = line[i]
        left.append((x + tz * half, z - tx * half))
        right.append((x - tz * half, z + tx * half))
    return left, right


def outer_between(p, q):
    """Outer-square corners between the projections p and q, the short way round."""
    corners_ = [(OUT, OUT), (-OUT, OUT), (-OUT, -OUT), (OUT, -OUT)]
    ang = lambda c: math.atan2(c[1], c[0])
    a0, a1 = ang(p), ang(q)
    up = (a1 - a0) % (2 * math.pi)
    if up <= math.pi:
        return sorted([c for c in corners_ if 0 < (ang(c) - a0) % (2 * math.pi) < up], key=lambda c: (ang(c) - a0) % (2 * math.pi))
    down = 2 * math.pi - up
    return sorted([c for c in corners_ if 0 < (a0 - ang(c)) % (2 * math.pi) < down], key=lambda c: (a0 - ang(c)) % (2 * math.pi))


def ring():
    """The valley outline with the passes' corridors spliced in, as runs between spokes; then the sectors."""
    V = VALLEY[:]
    # The corridors: the north run-on (from the outline to the map's edge) and the south pass road.
    nl, nr = corridor("r9-runon", 26, None, None)
    sl, sr = corridor("r9-pass", 30, None, None)
    polys = []

    def cut(V, mouth_l, mouth_r, end_l, end_r, inner_l, inner_r):
        # Drop the outline's points inside the corridor's mouth, split there.
        mx, mz = (mouth_l[0] + mouth_r[0]) / 2, (mouth_l[1] + mouth_r[1]) / 2
        hw = math.hypot(mouth_l[0] - mouth_r[0], mouth_l[1] - mouth_r[1]) / 2
        keep = [i for i, p in enumerate(V) if math.hypot(p[0] - mx, p[1] - mz) > hw + 8]
        return keep

    # Split the outline into the stretch from the north pass to the south pass (east side) and back (west side).
    def nearest(V, p):
        return min(range(len(V)), key=lambda i: math.hypot(V[i][0] - p[0], V[i][1] - p[1]))

    # Where each corridor leaves the valley: its first point outside.
    def mouth(lft, rgt, line):
        for i, (x, z) in enumerate(line):
            if not inside(VALLEY, x, z):
                return i
        return len(line) - 1

    nline = edge_line["r9-runon"][0]
    sline = edge_line["r9-pass"][0]
    ni = mouth(nl, nr, nline)
    si = mouth(sl, sr, sline)
    # The corridor walls from a little inside the valley out to their ends; the pocket ends 10 m past the barriers, inside the land (no beach at the map's edge shows). The link runs move the ends out again.
    nL = nl[max(0, ni - 3):] + [(nl[-1][0], -988)]
    nR = nr[max(0, ni - 3):] + [(nr[-1][0], -988)]
    sL = sl[max(0, si - 3):] + [(sl[-1][0], 988)]
    sR = sr[max(0, si - 3):] + [(sr[-1][0], 988)]
    # North corridor runs -z: its left (x + tz*half with tz<0) is west... work out which wall is east by x.
    if nL[0][0] > nR[0][0]:
        nL, nR = nR, nL  # nL west, nR east
    if sL[0][0] > sR[0][0]:
        sL, sR = sR, sL  # sL west, sR east
    iNW = nearest(V, nL[0])
    iNE = nearest(V, nR[0])
    iSE = nearest(V, sR[0])
    iSW = nearest(V, sL[0])
    n = len(V)

    def run(i, j):
        out = []
        k = i
        while True:
            out.append(V[k])
            if k == j:
                break
            k = (k + 1) % n
        return out

    # The outline runs clockwise on screen: north edge west to east, then east, south (east to west), west.
    east = run(iNE, iSE)  # from the north pass's east wall round the east side to the south pass's east wall
    west = run(iSW, iNW)  # from the south pass's west wall round the west side to the north pass's west wall
    # Each side in sectors of ~8 outline points, outward to the square.
    def sectors(chain, first_wall, last_wall, tag):
        # chain[0] meets first_wall[0]; chain[-1] meets last_wall[0]. Walls run outward.
        spokes = list(range(0, len(chain), 8))
        if spokes[-1] != len(chain) - 1:
            spokes.append(len(chain) - 1)
        out = []
        for k in range(len(spokes) - 1):
            a, b = spokes[k], spokes[k + 1]
            inner = chain[a:b + 1]
            if k == 0:
                inner = first_wall[::-1] + inner  # from the wall's far end in to the mouth, then along
            if k == len(spokes) - 2:
                inner = inner + last_wall  # then out along the far wall
            pa, pb = project(*inner[0]), project(*inner[-1])
            ring_ = inner + [pb] + outer_between(pb, pa) + [pa]
            out.append(ring_)
        return out

    polys += sectors(east, nR, sR, "e")
    polys += sectors(west, sL, nL, "w")
    # The pocket ends: rock across each corridor's end, out to the square.
    for (L_, R_) in ((nL, nR), (sL, sR)):
        a, b = L_[-1], R_[-1]
        pa, pb = project(*a), project(*b)
        polys.append([a, b, pb] + outer_between(pb, pa) + [pa])
    return polys


for k, poly in enumerate(ring()):
    surf(f"ring{k}", "mountain", poly)

# --- Props: lamps down Main Street and the town's streets, at the mill and the junkyard; the junkyard's junk ---
def lamps(eid, every=30, both=True):
    line, hw, kind = edge_line[eid]
    k = [0]

    def lamp(x, z, tx, tz, s):
        side = 1 if (k[0] % 2 == 0 or not both) else -1
        k[0] += 1
        nx, nz = -tz * side, tx * side
        px, pz = x + nx * (hw + 0.6), z + nz * (hw + 0.6)
        if free(px, pz, 0.6):
            props.append({"kind": "streetlamp", "x": round(px, 2), "z": round(pz, 2), "heading": round(heading_of(-nx, -nz), 4)})
        return every / (2 if both else 1)

    walk(eid, lamp, start=16, end=16)


for e in edges:
    if e["id"].startswith(("main", "r9-t")):
        lamps(e["id"], 34)
    elif e["id"].startswith(("first", "second", "cross")):
        lamps(e["id"], 60, both=False)
for eid in ("yard-rd", "mill-rd"):
    lamps(eid, 50, both=False)
for (x, z) in [(630, 110), (700, 100), (750, 150), (700, 200), (740, -250), (670, -240), (800, -150)]:
    props.append({"kind": "streetlamp", "x": x, "z": z, "heading": 0})

# The old junk piles' draws, kept so the rest of the file stays put (the junkyard is placed below).
for k in range(26):
    x, z = 625 + R() * 130, 108 + R() * 90
    if math.hypot(x - 662, z - 118) < 10 or abs(z - 150) < 6:
        continue
    rng.choice([0] * 6)
    R()
# Kerbside parking down Main Street.
for i in range(4):
    for side in (1, -1):
        def kerb(x, z, tx, tz, s, side=side):
            nx, nz = -tz * side, tx * side
            hw = 8
            px, pz = x + nx * (hw - 1.3), z + nz * (hw - 1.3)
            if R() < 0.7:
                parking.append({"x": round(px, 2), "z": round(pz, 2), "heading": round(heading_of(tx * side, tz * side), 4)})
            return 7

        walk(f"main{i}", kerb, start=22, end=22)


# --- forest.glb's pieces (docs/BLENDER_TODO.md §17; world/countryProps.ts): their own stream, so the layout above stays put ---
rng2 = random.Random(9417)
R2 = rng2.random


def put(kind, x, z, heading=0.0, scale=1.0, tint=None):
    p = {"kind": kind, "x": round(x, 2), "z": round(z, 2), "heading": round(heading, 4)}
    if scale != 1:
        p["scale"] = round(scale, 3)
    if tint:
        p["tint"] = tint
    props.append(p)


def clear_spot(x, z, r, road=None):
    """Free of lots, pads and other pieces, and `road` m from any road's edge (default r)."""
    return free(x, z, r) and road_gap(x, z, (road if road is not None else r) + 2) >= (road if road is not None else r)


def take(x, z, r):
    used.append((x, z, r))


# The junkyard (NORTHRIDGE SALVAGE): a chain-link fence round its gravel, the gate where the yard road comes in,
# stacks of flattened cars in rows, rusting wrecks, the crusher and scrap piles, a few tyres.
YARD = [(614, 98), (758, 102), (763, 203), (617, 208)]
GATE = (636, 99.5)
for i in range(4):
    (ax, az), (bx, bz) = YARD[i], YARD[(i + 1) % 4]
    L = math.hypot(bx - ax, bz - az)
    tx, tz = (bx - ax) / L, (bz - az) / L
    n = int(L // 4)
    for k in range(n):
        cx, cz = ax + tx * (k * 4 + 2), az + tz * (k * 4 + 2)
        if math.hypot(cx - GATE[0], cz - GATE[1]) < 6:
            continue
        put("chainlink_fence", cx, cz, math.atan2(-tz, tx))  # its X along the side
put("yard_gate", GATE[0], GATE[1], 0)
FADED = ["#8a6a5a", "#5f6f7a", "#7a7a5a", "#6a5a6f", "#9a8a6a", "#5a6a5a", "#8a5a4a", "#6f6f6f"]
for z in (168, 196):
    x = 664
    while x < 752:
        if not (z == 168 and 716 < x < 734):
            put("car_stack", x + (R2() - 0.5) * 0.4, z + (R2() - 0.5) * 0.8, (R2() - 0.5) * 0.12)
        x += 2.6
for row, z in enumerate((124, 137)):
    for k in range(6):
        put("car_wreck", 690 + k * 9 + (R2() - 0.5), z + (R2() - 0.5), (R2() - 0.5) * 0.3 + (math.pi if (row + k) % 3 == 0 else 0), tint=rng2.choice(FADED))
put("car_crusher", 725, 176, 0)
for (x, z) in [(628, 192), (752, 120), (742, 150)]:
    put("scrap_pile", x, z, R2() * 6.28)
for k in range(8):
    x, z = 650 + R2() * 100, 145 + R2() * 12
    if math.hypot(x - 662, z - 118) > 10 and abs(x - 640) > 8:
        put("tyres", x, z, R2() * 6.28)
take(690, 150, 75)

# Mill Flats: the sawmill and its burner, log decks and lumber stacks, cut stumps round the yard.
put("sawmill", 775, -215, 0)
put("wigwam_burner", 805, -165, 0, 0.72)
take(805, -165, 6)
for (x, z, h) in [(745, -248, 0.05), (748, -234, -0.04), (800, -248, 0.02), (668, -232, 1.55)]:
    if road_gap(x, z, 12) >= 4:
        put("log_deck", x, z, h)
for (x, z, h) in [(790, -140, 0), (790, -147, 0), (803, -140, 0), (803, -147, 0), (676, -150, 1.57), (684, -150, 1.57)]:
    if road_gap(x, z, 10) >= 3:
        put("lumber_stack", x, z, h)
for k in range(14):
    x, z = 660 + R2() * 160, -255 + R2() * 120
    if clear_spot(x, z, 1.5, 3):
        put("stump_cut", x, z, R2() * 6.28, 0.9 + R2() * 0.3)

# The town: a gas station on Route 9 north of town (its canopy and pumps over the forecourt), a white church
# with its steeple, the water tower on the edge of town, the welcome signs on the way in.
gas, gr = station_lot("r9-5", 48, 1, 14, 11, "shop")
gas.update(sign="RIDGE GAS", wall=3, roof=2, h=4.2)
fx, fz = math.sin(gr["rot"]), math.cos(gr["rot"])
put("gas_canopy", gr["px"], gr["pz"], gr["rot"])
for a in (-2.25, 2.25):
    put("gas_pump", gr["px"] + fz * a, gr["pz"] - fx * a, gr["rot"])
# The church: the house lot nearest the north-west corner of town, whitewashed, its steeple at its front.
church = min((l for l in lots if l["kind"] == "house" and in_town(l["x"], l["z"])), key=lambda l: math.hypot(l["x"] + 160, l["z"] + 78))
church.update(wall=0, roof=6, h=5.0)
cfx, cfz = math.sin(church["rot"]), math.cos(church["rot"])
put("church_steeple", church["x"] + cfx * (church["d"] / 2 + 1.5), church["z"] + cfz * (church["d"] / 2 + 1.5), church["rot"], 0.7)
for (x, z) in [(236, -112), (250, -70), (236, 236), (-236, 236)]:
    if clear_spot(x, z, 6, 6):
        put("water_tower", x, z, 0, 0.64)
        take(x, z, 6)
        break
for (eid, s_at, side) in [("r9-4", 70, 1), ("r9-0", 30, 1), ("ridge-e1", 20, -1), ("ridge-w0", 40, -1)]:
    def sign_at(x, z, tx, tz, s, side=side):
        nx, nz = -tz * side, tx * side
        hw = edge_line[eid][1]
        put("welcome_sign", x + nx * (hw + 3.5), z + nz * (hw + 3.5), 0)
        return 1e9
    walk(eid, sign_at, start=s_at, end=0)

# Farms in Elk Meadow: a red barn, a silo, round bales, split-rail fences round the yard.
for (cx, cz) in [(-330, 600), (300, 640)]:
    spots = [(cx + math.cos(a) * r, cz + math.sin(a) * r) for r in (0, 12, 24, 36) for a in [k * 0.785 for k in range(8)]]
    for (bx, bz) in spots:
        sx, sz = bx + 13, bz - 4
        if clear_spot(bx, bz, 11, 8) and clear_spot(sx, sz, 3, 4):
            put("barn", bx, bz, R2() * 0.3 - 0.15)
            take(bx, bz, 11)
            put("silo", sx, sz, 0, 0.78)
            take(sx, sz, 3)
            break
    for k in range(9):
        a = R2() * 6.28
        x, z = cx + math.cos(a) * (18 + R2() * 20), cz + math.sin(a) * (14 + R2() * 16)
        if clear_spot(x, z, 1.5, 3):
            put("hay_bale", x, z, R2() * 6.28)
            take(x, z, 1.2)
    for k in range(int(2 * math.pi * 52 / 3)):
        a = k * 3 / 52
        x, z = cx + math.cos(a) * 52, cz + math.sin(a) * 40
        if road_gap(x, z, 8) >= 4 and free(x, z, 1):
            put("split_rail_fence", x, z, math.atan2(-math.cos(a) * 40, -math.sin(a) * 52))  # its X along the ring

# The campground on Lookout Ridge: tents round fire rings, picnic tables, bear bins, an outhouse, its board.
CAMP = (-520, -640)
camp_done = 0
for k in range(60):
    if camp_done >= 14:
        break
    a, r = R2() * 6.28, 6 + R2() * 26
    x, z = CAMP[0] + math.cos(a) * r, CAMP[1] + math.sin(a) * r
    if not clear_spot(x, z, 2.5, 3):
        continue
    kind = ["tent", "tent", "campfire", "picnic_table", "tent", "bear_bin", "picnic_table", "campfire", "tent", "outhouse", "tent", "bear_bin", "campfire", "picnic_table"][camp_done]
    tint = rng2.choice(["#d04a2a", "#2f6fc0", "#e8b923", "#3d8f4a", "#e86a2b"]) if kind == "tent" else None
    put(kind, x, z, R2() * 6.28, tint=tint)
    take(x, z, 2.2)
    camp_done += 1

# Along the roads: delineators down the highway out of town, guard rails through the south pass and up to the gorge,
# DEER XING signs at the game trails, mailboxes at the country driveways and in rows where a gravel road meets the highway.
for e in edges:
    eid = e["id"]
    line, hw, kind = edge_line[eid]
    if kind != "highway" or e.get("access"):
        continue
    rail = eid in ("r9-pass", "r9-9")
    def post(x, z, tx, tz, s, rail=rail, hw=hw):
        if in_town(x, z, 20):
            return 40
        for side in (1, -1):
            nx, nz = -tz * side, tx * side
            px, pz = x + nx * (hw + 1.2), z + nz * (hw + 1.2)
            if not free(px, pz, 0.8):
                continue
            put("guard_rail" if rail else "delineator", px, pz, math.atan2(-nx, -nz))
        return 4 if rail else 46
    walk(eid, post, start=10, end=10)
for (eid, s_at, side) in [("r9-2", 60, 1), ("r9-7", 80, -1), ("ridge-w2", 50, 1), ("ridge-e3", 60, -1), ("r9-0", 90, -1)]:
    def deer(x, z, tx, tz, s, side=side, eid=eid):
        nx, nz = -tz * side, tx * side
        hw = edge_line[eid][1]
        # Facing the traffic coming this way on that side.
        put("deer_sign", x + nx * (hw + 1.6), z + nz * (hw + 1.6), math.atan2(-tx * side, -tz * side))
        return 1e9
    walk(eid, deer, start=s_at, end=0)
for p in pads:
    if p["bays"] or in_town(p["x"], p["z"], 10) or abs(p["w"] - 3.4) > 0.01:
        continue
    fx, fz = math.sin(p["rot"]), math.cos(p["rot"])
    mx, mz = p["x"] + fx * (p["d"] / 2 - 0.6) + fz * 2.4, p["z"] + fz * (p["d"] / 2 - 0.6) - fx * 2.4
    if R2() < 0.75:
        put("mailbox_rural", mx, mz, p["rot"], tint=rng2.choice(["#2a2a2a", "#c8342b", "#d9d6cc", "#2f6fc0", "#3d8f4a"]))
    if R2() < 0.3:
        # Firewood stacked by the cabin.
        put("log_pile", p["x"] - fx * (p["d"] / 2 - 2) + fz * 2.8, p["z"] - fz * (p["d"] / 2 - 2) - fx * 2.8, p["rot"] + math.pi / 2)
rows_done = 0
for e in edges:
    line, hw, kind = edge_line[e["id"]]
    if kind not in ("gravel", "dirt") or rows_done >= 5:
        continue
    for end, nid in ((0, e["a"]), (-1, e["b"])):
        touches = any(edge_line[f["id"]][2] in ("highway", "ridge") and nid in (f["a"], f["b"]) for f in edges)
        if not touches:
            continue
        (x0, z0), (x1, z1) = (line[0], line[3]) if end == 0 else (line[-1], line[-4])
        L = math.hypot(x1 - x0, z1 - z0) or 1
        tx, tz = (x1 - x0) / L, (z1 - z0) / L
        mx, mz = x0 + tx * 16 - tz * (hw + 1.6), z0 + tz * 16 + tx * (hw + 1.6)
        if free(mx, mz, 1):
            put("mailbox_row", mx, mz, math.atan2(tz, -tx))
            rows_done += 1
        break

# A carving shop on Route 9 south of town: its bears out front.
carve, cr = station_lot("r9-3", 80, -1, 11, 9, "shop")
carve.update(sign="CHAINSAW ART", wall=5, roof=1, h=3.6)
cfx, cfz = math.sin(cr["rot"]), math.cos(cr["rot"])
for a in (-4.5, -1.5, 1.5, 4.5):
    put("chainsaw_bear", cr["px"] + cfz * a + cfx * 4.5, cr["pz"] - cfx * a + cfz * 4.5, cr["rot"] + (R2() - 0.5) * 0.4)
# A motor lodge on Ridge Road west of town.
lodge, lr = station_lot("ridge-w1", 60, 1, 22, 10, "shop")
lodge.update(sign="MOTOR LODGE", wall=4, roof=3, h=3.6)

# Trailheads: a routed board where a dirt road leaves a gravel road or the highway.
style_at = {}
for e in edges:
    for k in ("a", "b"):
        style_at.setdefault(e[k], set()).add(edge_line[e["id"]][2])
heads = []
for e in edges:
    line, hw, kind = edge_line[e["id"]]
    if kind != "dirt" or style_at[e["a"]] == {"dirt"} or len(heads) >= 8:
        continue
    (ax, az), (bx, bz) = line[0], line[min(3, len(line) - 1)]
    l = math.hypot(bx - ax, bz - az) or 1
    tx, tz = (bx - ax) / l, (bz - az) / l
    x, z = ax + tx * 14 + tz * (hw + 2.2), az + tz * 14 - tx * (hw + 2.2)
    if not free(x, z, 1.5) or any(math.hypot(x - hx, z - hz) < 150 for hx, hz in heads):
        continue
    put("wood_sign", x, z, heading_of(-tz, tx))
    take(x, z, 1.5)
    heads.append((x, z))

# --- Areas ---
areas = [
    {"id": "town", "name": "NORTHRIDGE", "style": "oldtown", "poly": [[-300, -130], [300, -130], [300, 260], [-300, 260]]},
    {"id": "mill", "name": "MILL FLATS", "style": "industrial", "poly": [[300, -700], [1000, -700], [1000, 350], [300, 350]]},
    {"id": "cedar", "name": "CEDAR HOLLOW", "style": "residential", "poly": [[-1000, -700], [-300, -700], [-300, 350], [-1000, 350]]},
    {"id": "elk", "name": "ELK MEADOW", "style": "residential", "poly": [[-1000, 350], [1000, 350], [1000, 1000], [-1000, 1000]]},
    {"id": "pass", "name": "THE PASS", "style": "arts", "poly": [[-1000, -1000], [1000, -1000], [1000, -700], [-1000, -700]]},
]

# --- Starter content (as Low Key's): Mavis at the diner, her payphones and jobs, frenzies, packages, two races ---


def along(eid, f, off=0.0):
    """The point a fraction `f` along an edge, `off` m to its right."""
    line = edge_line[eid][0]
    cum = [0.0]
    for i in range(1, len(line)):
        cum.append(cum[-1] + math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]))
    s = f * cum[-1]
    i = max(1, next(k for k in range(1, len(cum)) if cum[k] >= s - 1e-9))
    t = (s - cum[i - 1]) / max(1e-6, cum[i] - cum[i - 1])
    x = line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t
    z = line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t
    l = max(1e-6, cum[i] - cum[i - 1])
    tx, tz = (line[i][0] - line[i - 1][0]) / l, (line[i][1] - line[i - 1][1]) / l
    return [round(x - tz * off, 1), round(z + tx * off, 1)]


def front_of(sign, extra=2.0):
    """In front of the first lot with this sign, toward its road (snapped to the pavement at load)."""
    l = next(q for q in lots if q.get("sign") == sign)
    o = l["d"] / 2 + extra
    return round(l["x"] + math.sin(l["rot"]) * o, 1), round(l["z"] + math.cos(l["rot"]) * o, 1)


def race(rid, name, eids, every=150):
    pts = []
    for eid in eids:
        line = edge_line[eid][0]
        n = max(1, round(sum(math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]) for i in range(1, len(line))) / every))
        for k in range(n):
            pts.append(along(eid, (k + 0.5) / n))
    return {"id": rid, "name": name, "points": pts}


def say(*lines):
    return [{"who": "MAVIS", "text": t} for t in lines]


payphones = [
    {"id": "phone-store", "x": front_of("GENERAL STORE")[0], "z": front_of("GENERAL STORE")[1], "snap": "pavement"},
    {"id": "phone-diner", "x": front_of("TIMBER DINER")[0], "z": front_of("TIMBER DINER")[1], "snap": "pavement"},
    {"id": "phone-gas", "x": front_of("RIDGE GAS", 15)[0], "z": front_of("RIDGE GAS", 15)[1], "snap": "pavement"},
    {"id": "phone-lodge", "x": front_of("MOTOR LODGE", 15)[0], "z": front_of("MOTOR LODGE", 15)[1], "snap": "pavement"},
]
frenzies = [
    {"id": "fz-main", "x": along("main1", 0.5)[0], "z": along("main1", 0.5)[1], "snap": "pavement", "goal": "knockdown", "target": 8, "seconds": 60, "gift": "smg"},
    {"id": "fz-gravel", "x": along("e-g15", 0.3)[0], "z": along("e-g15", 0.3)[1], "snap": "pavement", "goal": "drift", "target": 6, "seconds": 75},
    {"id": "fz-highway", "x": along("r9-7", 0.5)[0], "z": along("r9-7", 0.5)[1], "snap": "pavement", "goal": "nearMiss", "target": 8, "seconds": 60},
]
# Hidden packages: just off the gravel and dirt roads (in the trees' shade), and two in town.
packages = [{"x": x, "z": z} for (x, z) in (
    along("e-g2", 0.5, 9), along("e-g21", 0.6, -9), along("e-g30", 0.4, 9), along("e-g57", 0.5, -9),
    along("e-g41", 0.5, 9), along("e-g10", 0.5, -9), along("e-g65", 0.5, 9), along("trailer-back", 0.5, 9),
)] + [{"x": x, "z": z, "where": "alley"} for (x, z) in (along("first1", 0.5, 7), along("second2", 0.5, -7))]
races = [
    race("race-gravel", "GRAVEL RALLY", ["e-g15", "e-g16", "e-g17", "e-g18"]),
    race("race-route9", "ROUTE 9 RUN", ["r9-5", "r9-6", "r9-7", "r9-8"], every=200),
]
pies = [along("r9-3", 0.3, 7), along("e-g38", 0.5, 7), along("e-g47", 0.6, -7)]
jobs = [
    {"id": "nr1-pies", "title": "PIE IN THE SKY", "arc": "main", "phone": "phone-diner", "reward": 500,
     "intro": say("You're the new one. Good. I'm Mavis. I run the diner, and the diner runs the valley.",
                  "Three of my pies blew off the truck on the way up. Pies don't blow. Someone's had them.",
                  "Find the tins before the bears do, then come to the safehouse. They're on your radar."),
     "outro": say("Tins back and only one licked. You'll do. Keep the phone close, love."),
     "steps": [{"kind": "collect", "points": pies, "text": "FIND MAVIS'S 3 PIE TINS", "timer": 240},
               {"kind": "goto", "at": "safehouse", "r": 9, "text": "BACK TO THE SAFEHOUSE", "timer": 150}]},
    {"id": "nr2-pickup", "title": "PICK-UP", "arc": "main", "phone": "phone-store", "reward": 800,
     "intro": say("The salvage yard owes me a pickup. He's forgotten. I haven't.",
                  "Borrow any pickup in the valley and leave it at the yard. Mind the paintwork. Or don't."),
     "outro": say("He'll be thrilled. Well. He'll be something. Lovely."),
     "steps": [{"kind": "enter", "archetype": "pickup", "text": "BORROW A PICKUP"},
               {"kind": "deliver", "at": "yard", "r": 9, "archetype": "pickup", "minHealth": 0.5, "text": "LEAVE IT AT THE SALVAGE YARD"}]},
    {"id": "nr3-chainsaws", "title": "SAW POINT", "arc": "main", "phone": "phone-gas", "reward": 1000,
     "intro": say("Two lads from the mill are carving rude bears by the road. The vicar's seen them.",
                  "Have a word. A short one. With your fists."),
     "outro": say("Quiet at last. The bears are decent again. The vicar sends his thanks. I've kept them."),
     "steps": [{"kind": "knockOutAll", "tags": ["saw1", "saw2"], "text": "STOP THE CHAINSAW LADS",
                "start": [{"do": "spawnPed", "x": along("r9-3", 0.8, 9)[0], "z": along("r9-3", 0.8, 9)[1], "snap": "pavement", "tag": "saw1", "shirt": "#b3352b", "hostile": True, "body": "ped_stocky"},
                          {"do": "spawnPed", "x": along("r9-3", 0.85, 9)[0], "z": along("r9-3", 0.85, 9)[1], "snap": "pavement", "tag": "saw2", "shirt": "#b3352b", "hostile": True, "body": "ped_slim"}]},
               {"kind": "loseHeat", "text": "LOSE THE HEAT"}]},
]


# --- The owner's picks (docs/BLENDER_TODO.md §17.10; world/countryProps.ts): laid last, so nothing above moves ---
rng3 = random.Random(1210)
R3 = rng3.random


def foot_normal(x, z):
    """The outward normal (into the mountains) of the valley's outline nearest (x, z)."""
    best = None
    for i in range(len(VALLEY)):
        a, b = VALLEY[i], VALLEY[(i + 1) % len(VALLEY)]
        d = seg_dist(x, z, *a, *b)
        if best is None or d < best[0]:
            best = (d, a, b)
    _, a, b = best
    tx, tz = b[0] - a[0], b[1] - a[1]
    l = math.hypot(tx, tz)
    nx, nz = tz / l, -tx / l
    t = max(0, min(1, ((x - a[0]) * tx + (z - a[1]) * tz) / (l * l)))
    qx, qz = a[0] + tx * t, a[1] + tz * t
    return (-nx, -nz) if inside(VALLEY, qx + nx * 3, qz + nz * 3) else (nx, nz)


def foot_toward(x, z, dx, dz):
    """Where a line from (x, z) along (dx, dz) meets the mountains' foot."""
    l = math.hypot(dx, dz)
    dx, dz = dx / l, dz / l
    while inside(VALLEY, x, z):
        x, z = x + dx * 0.5, z + dz * 0.5
    return x, z


def unit(dx, dz):
    l = math.hypot(dx, dz)
    return dx / l, dz / l


def facing(dx, dz):
    """The heading that turns a model's +Z toward (dx, dz)."""
    return math.atan2(dx, dz)


def unput(kinds, x, z, r):
    """Take placed pieces of `kinds` within r of (x, z) back out (a way in through the guard rail)."""
    props[:] = [p for p in props if not (p["kind"] in kinds and math.hypot(p["x"] - x, p["z"] - z) < r)]


# The tunnel: Ridge Road runs on east into the mountains through a portal (closed: the barrier in its mouth).
tdx, tdz = unit(pos["re-end"][0] - pos["re-4"][0], pos["re-end"][1] - pos["re-4"][1])
fx_, fz_ = foot_toward(*pos["re-end"], tdx, tdz)
node("re-tunnel", fx_ - tdx * 4, fz_ - tdz * 4, barrier=True)
edge("ridge-e5", "re-end", "re-tunnel", "ridge")
put("tunnel_portal", fx_ + tdx * 0.5, fz_ + tdz * 0.5, facing(-tdx, -tdz))
take(fx_, fz_, 12)

# The old mine: a dirt track on from Ridge Road's west end to an adit in the foot, its ore-cart rails running out;
# a hidden package just inside the mouth.
mdx, mdz = unit(pos["rw-end"][0] - pos["rw-4"][0], pos["rw-end"][1] - pos["rw-4"][1])
fx_, fz_ = foot_toward(*pos["rw-end"], mdx, mdz)
mnx, mnz = foot_normal(fx_, fz_)
mine_at = (fx_ - mnx * 1.6, fz_ - mnz * 1.6)
node("mine", fx_ - mnx * 11, fz_ - mnz * 11)
edge("mine-rd", "rw-end", "mine", "dirt")
put("mine_entrance", *mine_at, facing(-mnx, -mnz), 1.25)
take(*mine_at, 6)
mine_package = (mine_at[0] + mnx * 0.6, mine_at[1] + mnz * 0.6)

# The fire lookout on Lookout Ridge, over the campground.
for k in range(80):
    a, r = R3() * 6.28, 40 + R3() * 40
    x, z = CAMP[0] + math.cos(a) * r, CAMP[1] + math.sin(a) * r
    if clear_spot(x, z, 6, 8) and valley_room(x, z) > 20:
        put("lookout_tower", x, z, R3() * 6.28, 0.85)
        take(x, z, 6)
        lookout = (x, z)
        break

# The scenic overlook: a pull-out off Route 9 by the gorge, east side, a rail along the rim, a bench of a table.
OV = (34, -731)
add_pad(OV[0], OV[1], math.pi / 2, 10, 28, False)
take(OV[0], OV[1], 15)
unput(("guard_rail", "delineator"), 9, OV[1], 14)
for k in range(7):
    put("guard_rail", OV[0] - 12 + k * 4, OV[1] - 7, 0)
put("wood_sign", 12, OV[1] + 7, math.pi / 2)
put("picnic_table", OV[0] + 10, OV[1] + 2.5, 0.2)
put("bear_bin", OV[0] + 14.5, OV[1] + 3, 0)
for a in (-8, -3, 2):
    parking.append({"x": round(OV[0] + a, 2), "z": round(OV[1] - 2, 2), "heading": round(math.pi, 4)})
overlook = OV

# The drive-in in Elk Meadow: a gravel lot by a road, the screen at its north end facing the rows.
best = None
for gx in range(-420, 421, 15):
    for gz in range(430, 640, 15):
        if abs(gx) < 60 or not free(gx, gz, 46):
            continue
        gap = road_gap(gx, gz + 34, 40)
        if road_gap(gx, gz, 60) < 34 or gap < 8 or gap > 20 or valley_room(gx, gz) < 60:
            continue
        score = abs(gx + 150) + abs(gz - 520)
        if best is None or score < best[0]:
            best = (score, gx, gz)
_, DX, DZ = best
surfaces.append({"id": "drive-in", "kind": "gravel", "poly": [[DX - 32, DZ - 30], [DX + 32, DZ - 30], [DX + 32, DZ + 30], [DX - 32, DZ + 30]]})
put("drive_in_screen", DX, DZ - 26, 0)
take(DX, DZ, 44)
for row, rz in enumerate((-6, 6, 18)):
    for k in range(6):
        if R3() < 0.8:
            parking.append({"x": round(DX - 22.5 + k * 9, 2), "z": round(DZ + rz, 2), "heading": round(math.pi, 4)})
put("wood_sign", DX + 30, DZ + 31, math.pi)
drive_in = (DX, DZ - 26)

# The ski lodge at the western foot, reached over a dry creek by the covered bridge; its lift up the slope.
LX, LZ = pos["g126"]
lnx, lnz = foot_normal(LX, LZ)
lfx, lfz = foot_toward(LX, LZ, lnx, lnz)
L = math.hypot(lfx - LX, lfz - LZ)
at = lambda s, side=0.0: (LX + lnx * s - lnz * side, LZ + lnz * s + lnx * side)
node("lodge-a", *at(40))
node("lodge-b", *at(88))
node("lodge", *at(L - 36))
edge("lodge-rd", "g126", "lodge-a", "gravel")
edge("lodge-bridge", "lodge-a", "lodge-b", "gravel", deck={"height": 1.2}, width=5.6)
edge("lodge-drive", "lodge-b", "lodge", "gravel")
bx_, bz_ = at(64)
put("covered_bridge", bx_, bz_, facing(lnx, lnz))
# The creek: 110 m along the foot, 15 m across, 3 m deep.
tx_, tz_ = -lnz, lnx
creek = []
for k in range(12):
    s = -55 + k * 10
    w = 7.5 + 1.2 * math.sin(k * 1.7)
    creek.append([round(bx_ + tx_ * s + lnx * (w + 2 * math.sin(k * 0.9)), 2), round(bz_ + tz_ * s + lnz * (w + 2 * math.sin(k * 0.9)), 2)])
for k in range(11, -1, -1):
    s = -55 + k * 10
    w = 7.5 + 1.2 * math.cos(k * 1.3)
    creek.append([round(bx_ + tx_ * s - lnx * (w - 2 * math.sin(k * 0.9)), 2), round(bz_ + tz_ * s - lnz * (w - 2 * math.sin(k * 0.9)), 2)])
surfaces.append({"id": "creek", "kind": "gorge", "depth": 3, "poly": creek})
lodge_at = at(L - 14)
put("ski_lodge", *lodge_at, facing(-lnx, -lnz))
take(*lodge_at, 14)
for side in (-9, 9):
    x, z = at(L - 38, side)
    parking.append({"x": round(x, 2), "z": round(z, 2), "heading": round(facing(lnx, lnz), 4)})
for side in (-11, -15.5):
    x, z = at(L - 16, side)
    parking.append({"x": round(x, 2), "z": round(z, 2), "heading": round(facing(-lnx, -lnz), 4), "archetype": "snowmobile"})
for d in (4, 30, 56, 82):
    x, z = at(L + d, 16)
    put("chairlift_tower", x, z, facing(lnx, lnz))

# The quarry: the crusher over its heap, the face's rubble, ramps to jump on the floor.
put("quarry_crusher", 772, -585, 0.4)
take(772, -585, 10)
for (x, z, kind, h) in ((690, -610, "talus", 0.6), (820, -540, "talus", 3.6), (700, -505, "rock_slab", 1.2), (800, -612, "rock_cluster", 2.0), (735, -620, "boulder_l", 0.5)):
    put(kind, x, z, h)
put("ramp", 705, -560, math.pi / 2 + 0.2)
put("ramp", 785, -520, -math.pi / 2)
put("kicker", 740, -600, math.pi / 2)

# The carving shop's sign at the road, beside its bears.
put("carving_shop_sign", cr["px"] + cfx * 6 + cfz * 8, cr["pz"] + cfz * 6 - cfx * 8, cr["rot"])

packages.append({"x": round(mine_package[0], 2), "z": round(mine_package[1], 2)})
print("picks: tunnel", [round(v) for v in pos["re-tunnel"]], "mine", [round(v) for v in mine_at], "lookout", [round(v) for v in lookout], "drive-in", drive_in,
      "lodge", [round(v) for v in lodge_at], "bridge", (round(bx_), round(bz_)), "L", round(L), file=sys.stderr)

# The crossing's road (game/crossing.ts) is the one edge into its linked end: the pass road and the stretch below
# it are written as one, from the last junction out, long enough for the mist and the run-on (the cut 250 m in from
# the end, the mist from 140 m before that). Laid out as two above, so nothing else moves.
_mouth = next(n for n in nodes if n["id"] == "pass-mouth")
_low = next(e for e in edges if e["id"] == "r9-0")
_pass = next(e for e in edges if e["id"] == "r9-pass")
_pass["a"] = "r9-a"
_pass["via"] = _low["via"] + [[_mouth["x"], _mouth["z"]]] + _pass["via"]
nodes.remove(_mouth)
edges.remove(_low)

m = {
    "format": "curbside-map", "version": 1, "id": "northridge", "name": "Northridge", "author": "Curbside", "seed": 4711,
    "places": {
        "spawn": {"x": -48, "z": 64, "heading": round(math.pi / 2, 4)},
        "police": stations["police"],
        "fire": stations["fire"],
        "hospital": stations["hospital"],
    },
    "surfaces": surfaces,
    "areas": areas,
    "roads": {"nodes": nodes, "edges": edges},
    "lots": lots, "pads": pads, "piers": [], "boats": [], "slips": [], "parking": parking, "props": props,
    "content": {
        "places": [
            {"id": "safehouse", "x": -60, "z": -24, "snap": "pavement", "role": "safehouse"},
            {"id": "yard", "x": 640, "z": 140, "snap": "kerb", "role": "yard"},
        ],
        "payphones": payphones, "frenzies": frenzies, "packages": packages, "races": races,
        "arcs": [{"id": "main", "name": "Odd Jobs"}], "jobs": jobs,
    },
}


def rnd(o):
    if isinstance(o, float):
        return round(o, 4)
    if isinstance(o, dict):
        return {k: rnd(v) for k, v in o.items()}
    if isinstance(o, list):
        return [rnd(v) for v in o]
    return o


out = os.path.join(os.path.dirname(__file__), "../../src/world/maps/northridge.json")
json.dump(rnd(m), open(out, "w"), indent=1)
km = sum(sum(math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]) for i in range(1, len(l))) for (l, _, _) in edge_line.values()) / 1000
print(len(nodes), "nodes", len(edges), "edges", f"{km:.1f} km", len(lots), "lots", len(pads), "pads", len(parking), "parking", len(props), "props", len(surfaces), "surfaces")
