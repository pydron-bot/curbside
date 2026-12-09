#!/usr/bin/env python3
"""Writes src/world/maps/testlake.json: a small hand-laid test town for the map engine
(a 3×3 block of streets, a lake, a curved lane; a one-way pair down the west and east
sides, stop signs where they meet Main Street, a short pedestrian street and a closed
one; a bridge over the lake and an overpass carrying High Street over the middle street). Run, then `CURBSIDE_WRITE_MAPS=1 npx vitest run
tests/mapFiles.test.ts` puts it in canonical form."""
import json, math, random, os
random.seed(7)
S = 150  # junction spacing, m
xs = [-S, 0, S]
nodes, edges, lots, pads, props, parking = [], [], [], [], [], []
nid = lambda i, j: f"n{i}{j}"
for i, x in enumerate(xs):
    for j, z in enumerate(xs):
        n = {"id": nid(i, j), "x": x, "z": z}
        if i == 1 and j == 1: n["control"] = "signal"
        # Stop signs where the one-way streets cross Main Street's ends.
        if i != 1 and j == 1: n["control"] = "stop"
        nodes.append(n)
# Where the pedestrian street leaves the north street, and its far end.
PX = -75
nodes.append({"id": "plaza", "x": PX, "z": -S})
nodes.append({"id": "plaza-end", "x": PX, "z": -S - 55})
# High Street's ends on the west and east sides (it rides an overpass over the middle street),
# and the lake bridge's on Main Street and the south road.
HZ = -75
BX = 75
nodes.append({"id": "high-w", "x": -S, "z": HZ})
nodes.append({"id": "high-e", "x": S, "z": HZ})
nodes.append({"id": "lake-n", "x": BX, "z": 0})
nodes.append({"id": "lake-s", "x": BX, "z": 170})
def edge(eid, a, b, style="street", width=12, lanes=(1, 1), speed=12, via=None, median=None, access=None, major=False, deck=None):
    e = {"id": eid, "a": a, "b": b, "style": style, "width": width, "lanes": list(lanes), "speed": speed}
    if via: e["via"] = via
    if median: e["median"] = median
    if access: e["access"] = access
    if major: e["major"] = True
    if deck: e["deck"] = deck
    edges.append(e)
# Main Street east-west through the middle: a boulevard, the main road.
edge("main-w", nid(0, 1), nid(1, 1), "boulevard", 24, (2, 2), 17, median=4, major=True)
edge("main-e", nid(1, 1), "lake-n", "boulevard", 24, (2, 2), 17, median=4, major=True)
edge("main-e2", "lake-n", nid(2, 1), "boulevard", 24, (2, 2), 17, median=4, major=True)
# The west side one way south (a→b), the east side one way north (b→a): two lanes each
# (the north halves split where High Street meets them).
edge("ns00", nid(0, 0), "high-w", lanes=(2, 0)); edge("ns00b", "high-w", nid(0, 1), lanes=(2, 0))
edge("ns20", nid(2, 0), "high-e", lanes=(0, 2)); edge("ns20b", "high-e", nid(2, 1), lanes=(0, 2))
edge("ns01", nid(0, 1), nid(0, 2), lanes=(2, 0))
edge("ns21", nid(2, 1), nid(2, 2), lanes=(0, 2))
# High Street: over the middle street on a deck 6.5 m up, 45 m ramps each end.
edge("high", "high-w", "high-e", deck={"height": 6.5, "ramp": 45})
# The lake bridge: off Main Street, 4.5 m over the water, down to the south road.
edge("lake-br", "lake-n", "lake-s", deck={"height": 4.5, "ramp": [28, 26]})
edge("mid-n", nid(1, 0), nid(1, 1))
# Closed (roadworks): barriers across both ends; the lights at Main Street give it no turn.
edge("mid-s", nid(1, 1), nid(1, 2), access="closed")
edge("north-w", nid(0, 0), "plaza"); edge("north-w2", "plaza", nid(1, 0)); edge("north-e", nid(1, 0), nid(2, 0))
# A short pedestrian street north off the north street, to a dead end.
edge("plaza-walk", "plaza", "plaza-end", width=10, access="pedestrian")
# The south-east road bends out round the lake's shore.
edge("south-w", nid(0, 2), nid(1, 2))
edge("south-e", nid(1, 2), "lake-s", "lane", 9, via=[[40, 166]])
edge("south-e2", "lake-s", nid(2, 2), "lane", 9, via=[[110, 166]])
# Lots along both sides of every straight street, fronts to the road.
SIGNS = ["TIKI LOUNGE", "PALM MOTEL", "BAIT & TACKLE"]
def frontage(ax, az, bx, bz, skip=None):
    L = math.hypot(bx - ax, bz - az); ux, uz = (bx - ax) / L, (bz - az) / L
    for side in (1, -1):
        nx, nz = -uz * side, ux * side  # out from the road
        t = 26.0
        while t < L - 26:
            w = round(random.uniform(9, 13), 2); d = round(random.uniform(10, 12), 2)
            off = 6 + 4 + d / 2 + 2
            x, z = ax + ux * t + nx * off, az + uz * t + nz * off
            if skip is None or not skip(x, z):
                rot = math.atan2(-nx, -nz)
                k = "shop" if random.random() < 0.25 else "house"
                lot = {"id": f"L{len(lots)}", "kind": k, "x": round(x, 2), "z": round(z, 2), "rot": round(rot, 4), "w": w, "d": d,
                       "h": round(random.uniform(3, 4.6), 2), "wall": random.randrange(10), "roof": random.randrange(8), "seed": round(random.random(), 4)}
                if k == "shop": lot["sign"] = random.choice(SIGNS)
                lots.append(lot)
            t += w + 6
LX, LZ, RX, RZ = 75, 75, 48, 38
lake = lambda x, z: (x - LX) ** 2 / (RX + 22) ** 2 + (z - LZ) ** 2 / (RZ + 22) ** 2 < 1
for (a, b) in [((-S, -S), (0, -S)), ((0, -S), (S, -S)), ((-S, -S), (-S, 0)), ((-S, 0), (-S, S)), ((S, -S), (S, 0)), ((S, 0), (S, S)), ((0, -S), (0, 0)), ((0, 0), (0, S)), ((-S, S), (0, S))]:
    frontage(*a, *b, skip=lambda x, z: lake(x, z) or (abs(x - PX) < 16 and z < -S) or abs(z - HZ) < 16)
for i in range(12):
    x = -S + 10 + i * 25
    props.append({"kind": "streetlamp", "x": x, "z": -16.5, "heading": 0})
    # Not in the bridge's road.
    if abs(x + 12 - BX) > 10: props.append({"kind": "streetlamp", "x": x + 12, "z": 16.5, "heading": math.pi})
for k in range(18):
    a = k / 18 * 2 * math.pi
    # None under the bridge.
    if abs(LX + (RX + 14) * math.cos(a) - BX) < 14: continue
    props.append({"kind": "palm", "x": round(LX + (RX + 14) * math.cos(a), 2), "z": round(LZ + (RZ + 14) * math.sin(a), 2), "heading": round(a, 4), "scale": 1.1})
for k in range(6):
    parking.append({"x": -S + 7.5, "z": -120 + k * 8, "heading": 0})
def ellipse(rx, rz, n=28):
    return [[round(LX + rx * math.cos(k / n * 2 * math.pi), 2), round(LZ + rz * math.sin(k / n * 2 * math.pi), 2)] for k in range(n)]
# Land: a square; a sandy shore round the lake, then the lake cut out of it.
R = 260
m = {
    "format": "curbside-map", "version": 1, "id": "testlake", "name": "Test Lake", "author": "Curbside", "seed": 7,
    "places": {"spawn": {"x": -60, "z": 6, "heading": math.pi / 2}},
    "surfaces": [
        {"id": "land", "kind": "land", "poly": [[-R, -R], [R, -R], [R, R], [-R, R]]},
        {"id": "shore", "kind": "sand", "poly": ellipse(RX + 7, RZ + 7)},
        {"id": "lake", "kind": "water", "poly": ellipse(RX, RZ)},
    ],
    "areas": [
        {"id": "lakeside", "name": "LAKESIDE", "style": "arts", "poly": ellipse(RX + 40, RZ + 40)},
        {"id": "main", "name": "MAIN STREET", "style": "downtown", "poly": [[-R, -45], [R, -45], [R, 45], [-R, 45]]},
        {"id": "north", "name": "NORTHSIDE", "style": "residential", "poly": [[-R, -R], [R, -R], [R, -45], [-R, -45]]},
        {"id": "south", "name": "SOUTHSIDE", "style": "oldtown", "poly": [[-R, 45], [R, 45], [R, R], [-R, R]]},
    ],
    "roads": {"nodes": nodes, "edges": edges},
    "lots": lots, "pads": pads, "piers": [], "boats": [], "slips": [], "parking": parking, "props": props,
}
out = os.path.join(os.path.dirname(__file__), "../../src/world/maps/testlake.json")
json.dump(m, open(out, "w"), indent=1)
print(len(lots), "lots", len(edges), "edges")
