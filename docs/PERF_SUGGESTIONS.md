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

## Already done

1. **Ground and paving, one fragment a pixel** (`6e4e8af`, 0.67.1): the
   paving marks the stencil and the ground skips paved pixels. That commit
   also fixed GPU BREAKDOWN's layer names. See *Ground and paving, one
   fragment a pixel* in [systems/look.md](systems/look.md).
2. **Texture-backed `ubNoise`, fragment shader guards & idle early-outs**
   (`perf/optimizations`): replaced the 4× PCG integer hash in `ubNoise`
   with a 256×256 tileable R8 `DataTexture` (`shaderLib.ts`), early-returned
   `ubSirenWash`/`ubBlastFlash` when idle, and guarded unconditional
   `islandGrass`/`cityLawn`/high-freq `fine`/`bare`/`sand` noise work in
   `islandPaving.ts`, `cityLotGlsl.ts`, `islandGround.ts`, `ruralGlsl.ts`,
   and `grassGlsl.ts`. Measured with `framecost.mjs --gpu` (iPhone 15 Pro
   profile, 1.5× medium, SwiftShader relative GPU wait):
   - City day: **1865.8 → 868.5 ms (-53.5%)**, `street` **1604.8 → 695.9 ms (-56.6%)**
   - City night (rain): **2005.2 → 939.7 ms (-53.1%)**, `street` **1723.1 → 737.5 ms (-57.2%)**
   - Low Key day: **1088.9 → 406.8 ms (-62.6%)**, `street` **1007.5 → 349.9 ms (-65.3%)**
   - Northridge forest: **1018.7 → 395.2 ms (-61.2%)**, `street` **832.5 → 229.7 ms (-72.4%)**
3. **CPU simulation hot paths** (`perf/optimizations`): cached `aimAt` road
   lookups and junction `turnLength` on `LaneRoute` (`systems/laneDriver.ts`);
   cached gathering anchor road lookup and per-index `offRoad` spots
   (`game/scenes/gathering.ts`); replaced `RoadGraph.nearest`'s `Map` hash
   with a flat column-major 2D grid, hoisted `sqrt`/`lateral` out of the
   inner loop, inlined `[E.a, E.b]` node checks, and upgraded `distancesTo`
   to binary-heap Dijkstra with LRU `Float32Array` caching
   (`world/roadGraph.ts`); cached per-vehicle loose-ground surface on
   Northridge (`main.ts`, `game/population.ts`).
4. **Code-split maps & dialogue, lazy story GLBs, boot RAM & CI**
   (`perf/optimizations`): split the 4 shipped maps and map-specific
   dialogue banks out of `app.js` (**3,254 → 1,862 KB raw**, **928 → 653 KB
   gzip**; JS heap after GC **-2.5 to -4 MB** across all maps); lazy-loaded
   story-only character GLBs (`vex`, `tuna`, `pike`) on first use
   (`characterBodies.ts`, `characterModel.ts`); cut `contactShadows()` peak
   boot RAM 4× (`Uint16Array` + 1D scratch line, `islandGround.ts`); removed
   redundant post-load full-scene `precompile` (`look.ts`); updated
   `.github/workflows/ci.yml` to build once and cache Playwright.
5. **Doc drift in [systems/look.md](systems/look.md):** updated phone/desktop
   program counts to match measured values (32–36 on phones, ~44 on desktop).

## Open suggestions

All items from the 2026-12-10 review are complete. Larger follow-ups if
ever needed:

1. **Deduplicate character GLB animations:** all 9 character GLBs (~1.8 MB
   raw / 279 KB gzip) embed the same 24 clips; sharing one clip file and
   stripping animations from body GLBs (plus meshopt/quantization in the
   Blender pipeline) would shrink PWA storage and GLB parse time.
2. **Spatial bucketing for dynamic obstacles:** if W3-A expands the city and
   raises live traffic/crowd counts, splitting vehicle vs. pedestrian
   obstacles or bucketing by cell will keep `clearDistance`/`crossingBusy`
   sub-linear.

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
