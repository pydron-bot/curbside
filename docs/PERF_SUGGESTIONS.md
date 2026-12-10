# Performance suggestions

From a performance review on 2026-12-10, against 0.66.2 and checked
again against 0.68.1. The goal was to find speed-ups that leave the
picture unchanged. Nothing here has been built yet; each item says what
was measured and what the change would be.

## How it was measured

- Headless Chromium on SwiftShader (the box's GPUs weren't reachable from
  the browser), so GPU times are **relative only**. They are good for
  per-layer and per-pixel comparisons, not for frame rates on a device.
- Profiles: the iPhone 15 Pro one (852×393, dpr 3, medium at 1.5×) and
  desktop (1280×720, high), at 13:00 and 22:00.
- What was measured: draw calls and triangles, GPU cost of each layer
  (the GPU BREAKDOWN method), fragments shaded per screen pixel for the
  ground and paving, JS by section (`__ub.simProfile`), CPU profiles of
  rendered frames and of 30 s of `fastForward`, and V8's sampling heap
  profiler.
- `tools/tune/framecost.mjs` (added since) does most of this now
  (`--gpu`, `--overdraw`, `--heap`); use it for before/after numbers.

## Already done (since the review)

The biggest finding was that the ground and the paving shaded the same
pixels. At the spawn the ground ran its full shader on 41% of the screen,
and the paving then covered 39% of the screen. The paving also averaged
1.35 fragments per paved pixel. 6e4e8af (0.67.1) fixed it: the paving
marks the stencil and the ground skips paved pixels. That commit also
fixed the GPU BREAKDOWN's layer names (the map's ground and paving had
been counted as "everything else"). See *Ground and paving, one fragment
a pixel* in [systems/look.md](systems/look.md).

## Open suggestions

Ranked by value for effort. All are CPU-side and change no behaviour, so
they don't affect the picture.

1. **Buses and delivery vans: cache `aimAt`'s road lookup**
   (`systems/laneDriver.ts` `laneHooks().aimAt`). Called every step with
   the same fixed destination, it runs `RoadGraph.nearest` (AIM_REACH 40
   m: 5×5 cells of 24 m) and gets the same answer each time. That was
   ~5% of sim time, the largest single item in the 30 s sim profile
   (`nearest` was 7.8% of sim self time; most of it came from here, via
   `deliveries.ts` and `buses.ts`). Keep the last (x, z, y) and its hit
   on the route (`LaneRoute`) and skip the lookup when they match; the
   graph doesn't change mid-run.
2. **Gatherings: resolve their road once, not every step per member**
   (`game/scenes/gathering.ts` `place` → `offRoad`). For each member,
   every step, `offRoad` runs `nearest` for the ring's centre (the same
   for every member and every step) and again for the member's spot
   (fixed while their index doesn't change). That was ~2% of sim time.
   Look the centre up once when the gathering starts, and cache each
   spot by index.
3. **`RoadGraph.nearest` allocates an array per call**
   (`world/roadGraph.ts`, `for (const n of [E.a, E.b])`). It's a hot
   function; check `E.a` and `E.b` inline instead. Small, but it is
   garbage on a hot path, which the codebase's rules say to avoid.
4. **Doc drift in [systems/look.md](systems/look.md):** it says 18
   programs on phones and 27 on desktop; the review measured 35 and 44.
   They're all precompiled, so it costs nothing at runtime, but the
   budget line should match.

## Checked and fine (don't spend time here)

- **Draw calls:** 54–56 on the phone, 64–68 on desktop, well under 150.
  About 207k triangles.
- **Sun shadow pass:** 3–7% of GPU time. The city's buildings: 8–12%.
  People, cars, glows, particles, contact shadows and rubble: each within
  measurement noise.
- **Pixels:** drawing half of them saved ~46%, so the frame is limited
  by fragments. Per-pixel work is where GPU savings come from, and the
  stencil change above has taken the biggest share.
- **JS:** ~3.5 ms a frame and ~1.2 ms a sim step on hive1's i7, with no
  hotspot over ~8% of sim time. Garbage collection was ~0.6% of profiled
  time.
- **Crowd bone textures:** ~9 KB per body batch uploaded a frame (whole
  texture, capacity rows). A partial upload (`Texture.addUpdateRange`)
  would save little.
- **Scene graph:** ~318 objects, 71 of them empty groups;
  `updateMatrixWorld` is ~2% of frame JS.
- **Assets:** 4.5 MB in `public/assets`.

## Not measured

- Real iPhone GPU times: confirm there with Diagnostics → GPU BREAKDOWN,
  now that its layer names are right.
- A wide, fast driving view: framecost's `observe` and `chase` scenarios
  cover it now.
