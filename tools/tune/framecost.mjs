/**
 * Frame-cost harness: what a frame costs on the iPhone 15 Pro landscape
 * profile (852×393, dpr 3, touch, the tier `auto` gives a phone: medium at
 * 1.5×) in a busy moment, for before/after comparisons of a change (run it
 * against two servers, e.g. a build of main and one of the branch).
 *
 *   npx -y -p playwright@1.63.0 node tools/tune/framecost.mjs [--world city|lowkey] [--scenario day|night|chase|crash|observe|scene]
 *       [--frames 60] [--seed 7] [--scale 1] [--gpu] [--overdraw] [--heap] [--shot file.jpg] [--json] [--at x,z] [--snow] [--herd]
 *       [--scene march] [--hour 12] [--settle 20]
 *
 * Scenarios: `day` drives a car through downtown at 13:00 (the City; Low
 * Key: from the spawn; --at x,z: from the road nearest there, following it,
 * e.g. Northridge's dense forest by the ring: --world northridge --at -486,757); `night` the same at 23:00 in the rain; `chase` at 3
 * stars after 14 s of it; `crash` blows up the four nearest cars round the
 * player on foot at night; `observe` is Observe mode's widest zoom; `scene`
 * starts a city scene (`--scene`, a TEST menu id: march, roadworks, binDay,
 * parcels, …; none: just stand there) round --at (or downtown) at --hour,
 * lets it play --settle s and stands the player on foot at its subject. --snow:
 * a snow shower with full cover instead (Northridge). --herd: Northridge's
 * wildlife, a herd of deer, one of elk and rabbits put round the start. Frames
 * are stepped (`__ub.stepFrame`) and each is waited for (a 1-pixel
 * readPixels), so per frame: JS (median ms), the GPU's wait after it, draw
 * calls and triangles, JS by section (`__ub.simProfile`). SwiftShader's
 * times are only relative: compare runs on the same machine.
 * --gpu: the frozen frame drawn again and again with one part left out at a
 * time (as Diagnostics → GPU BREAKDOWN): ms each part costs (`street` is the
 * ground and the paving together). --overdraw: fragments per screen pixel
 * the ground and the paving shade (their material made to add 1/255 per
 * fragment, buildings left out). --heap: JS allocated per frame (V8's
 * sampling heap profiler, the top sites) and the heap after a GC.
 * --scale draws at that share of the pixel ratio (`?renderScale=`: faster,
 * same calls; for the JS numbers). The dev server or a preview of the build
 * must be up; URL overrides the address.
 */
import { writeFileSync } from 'node:fs';
import { VETERAN_SAVE, args, launch, playwright } from './lib.mjs';

const URL = process.env.URL ?? 'http://localhost:5173/curbside/';
const opt = args({ world: 'city', scenario: 'day', frames: 60, seed: 7, scale: 1, gpu: false, overdraw: false, heap: false, shot: '', json: false, at: '', scene: '', hour: 0, settle: 20, snow: false, herd: false });

const browser = await launch();
const { devices } = await playwright();
const ctx = await browser.newContext({ ...devices['iPhone 15 Pro landscape'], viewport: { width: 852, height: 393 }, deviceScaleFactor: 3, serviceWorkers: 'block' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.text().startsWith('scene ') && console.log(m.text()));
await page.addInitScript(
  ({ seed, save }) => {
    let s = seed;
    Math.random = () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const t0 = Date.UTC(2026, 0, 1);
    Date.now = () => t0;
    // Frames only when the harness steps them.
    window.requestAnimationFrame = () => 0;
    localStorage.setItem('curbside.settings', JSON.stringify({ quality: 'auto', testTools: true }));
    localStorage.setItem('curbside.save', JSON.stringify(save));
  },
  { seed: opt.seed, save: VETERAN_SAVE },
);
const sep = URL.includes('?') ? '&' : '?';
await page.goto(`${URL}${sep}world=${opt.world}${opt.scale < 1 ? `&renderScale=${opt.scale}` : ''}`);
await page.waitForFunction(() => window.__ub?.startGame, null, { polling: 50, timeout: 180000 });
await page.waitForTimeout(1500);

await page.evaluate(
  ({ scenario, world, at, scene, hour, settle, snow, herd }) => {
    const u = window.__ub;
    u.startGame();
    if (!u.player.invulnerable) u.testTools.god();
    for (let i = 0; i < 5; i++) u.stepFrame(1000 / 60);
    if (world === 'city') {
      // Downtown's middle.
      let x = 0, z = 0, n = 0;
      for (const b of u.city.buildings) {
        if (b.district !== 'downtown') continue;
        x += (b.minX + b.maxX) / 2;
        z += (b.minZ + b.maxZ) / 2;
        n++;
      }
      if (n) u.testTools.teleport(x / n, z / n);
    }
    if (scenario === 'scene' && at) {
      const [ax, az] = at.split(',').map(Number);
      u.testTools.teleport(ax, az);
    }
    u.testTools.setHour(hour || (scenario === 'night' || scenario === 'crash' || scenario === 'chase' ? 23 : 13), '');
    u.testTools.freeze();
    u.testTools.setRain(snow ? 'snow' : scenario === 'night' ? 'on' : 'off');
    u.fastForward(6);
    if (at && (scenario === 'day' || scenario === 'night')) {
      // A car on the road nearest `at`, driven along the roads: aim at the road point nearest 14 m ahead.
      const [ax, az] = at.split(',').map(Number);
      const pts = [];
      let best = null;
      for (const e of u.world.island.graph.edges) {
        for (let i = 1; i < e.xs.length; i++) {
          if (Math.abs(e.xs[i] - ax) > 500 || Math.abs(e.zs[i] - az) > 500) continue;
          pts.push(e.xs[i], e.zs[i]);
          const d = Math.hypot(e.xs[i] - ax, e.zs[i] - az);
          if (!best || d < best.d) best = { d, x: e.xs[i], z: e.zs[i], h: Math.atan2(e.xs[i] - e.xs[i - 1], e.zs[i] - e.zs[i - 1]) };
        }
      }
      const v = u.progress.spawnCar('sedan', 0x3366ff, best.x, best.z, best.h);
      u.progress.board(v);
      const ctl = { throttle: 0, steer: 0, handbrake: false, boost: false };
      const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      u.input.readVehicle = (car) => {
        car = car ?? u.player.driving?.sim;
        if (!car) return ctl;
        const lx = car.x + Math.sin(car.heading) * 14, lz = car.z + Math.cos(car.heading) * 14;
        let tx = lx, tz = lz, bd = Infinity;
        for (let i = 0; i < pts.length; i += 2) {
          const d = (pts[i] - lx) ** 2 + (pts[i + 1] - lz) ** 2;
          if (d < bd) (bd = d), (tx = pts[i]), (tz = pts[i + 1]);
        }
        const err = wrap(Math.atan2(tx - car.x, tz - car.z) - car.heading);
        ctl.steer = Math.max(-1, Math.min(1, -err * 2.2));
        ctl.throttle = Math.hypot(car.vx, car.vz) > 13 ? 0.3 : 1;
        return ctl;
      };
    } else if (scenario === 'day' || scenario === 'night' || scenario === 'chase') {
      const me = u.player.position;
      const near = u.vehicles
        .filter((v) => !v.damage.wrecked && !v.pursuit)
        .map((v) => ({ v, d: Math.hypot(v.sim.x - me.x, v.sim.z - me.z) }))
        .sort((a, b) => a.d - b.d)[0];
      if (near) u.progress.board(near.v);
      // Weave past the nearest traffic (mayhem.mjs's bot), easing off at speed.
      const ctl = { throttle: 0, steer: 0, handbrake: false, boost: false };
      const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      u.input.readVehicle = (car) => {
        const mine = u.player.driving;
        car = car ?? mine?.sim;
        if (!car) return ctl;
        let best = null;
        let bd = 90;
        for (const v of u.vehicles) {
          if (v === mine || v.damage?.wrecked || v.sim.y > 0.5) continue;
          const d = Math.hypot(v.sim.x - car.x, v.sim.z - car.z);
          if (d < bd && d > 6) (bd = d), (best = v);
        }
        const tx = best ? best.sim.x + Math.cos(best.sim.heading) * 3 : car.x;
        const tz = best ? best.sim.z - Math.sin(best.sim.heading) * 3 : car.z + 10;
        const err = wrap(Math.atan2(tx - car.x, tz - car.z) - car.heading);
        ctl.steer = Math.max(-1, Math.min(1, -err * 2.2));
        ctl.throttle = Math.hypot(car.vx, car.vz) > 14 ? 0.3 : 1;
        return ctl;
      };
    }
    if (scenario === 'chase') {
      u.testTools.wanted(3);
      u.fastForward(14);
    }
    if (scenario === 'crash') {
      const me = u.player.position;
      const cars = u.vehicles
        .filter((v) => !v.damage.wrecked)
        .map((v) => ({ v, d: Math.hypot(v.sim.x - me.x, v.sim.z - me.z) }))
        .filter((c) => c.d < 40)
        .sort((a, b) => a.d - b.d)
        .slice(0, 4);
      for (const { v } of cars) {
        v.damage.health = 0;
        v.damage.wrecked = true;
        u.explode(v);
      }
    }
    if (scenario === 'observe') u.observe.enterFromRun();
    const wild = u.wildlife?.wild;
    if (herd && wild) {
      const p = u.player.driving?.sim ?? u.player.position;
      const h = p.heading ?? 0;
      const fx = Math.sin(h), fz = Math.cos(h);
      // Either side of the way ahead.
      wild.put('deer', p.x + fx * 16 + fz * 12, p.z + fz * 16 - fx * 12, 5);
      wild.put('elk', p.x + fx * 24 - fz * 16, p.z + fz * 24 + fx * 16, 5);
      wild.put('rabbit', p.x + fx * 8 - fz * 9, p.z + fz * 8 + fx * 9, 3);
    }
    if (scenario === 'scene' && scene && scene !== 'none') {
      // Started, played a while, and the player on foot at what's worth watching.
      const sc = u.testTools.starter.people(scene);
      const sub = { x: 0, z: 0, vx: 0, vz: 0 };
      const note = u.testTools.scene(scene);
      let t = 0;
      for (; t < 120 && !(sc?.subject?.(sub) ?? false); t++) u.fastForward(1);
      u.fastForward(settle);
      if (sc?.subject?.(sub)) u.testTools.teleport(sub.x, sub.z);
      console.log(`scene ${scene}: ${note}, ${t} s to start, at ${sub.x.toFixed(0)},${sub.z.toFixed(0)}`);
    }
  },
  { scenario: opt.scenario, world: opt.world, at: String(opt.at || ''), scene: String(opt.scene || ''), hour: Number(opt.hour) || 0, settle: Number(opt.settle), snow: !!opt.snow, herd: !!opt.herd },
);
// Warm: programs, uploads, particles under way.
await page.evaluate((observe) => {
  const u = window.__ub;
  for (let i = 0; i < 40; i++) {
    if (observe) u.observe.cam.height = 1e3; // clamped to the tier's widest
    u.stepFrame(1000 / 60);
  }
}, opt.scenario === 'observe');

let cdp = null;
if (opt.heap) {
  cdp = await ctx.newCDPSession(page);
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.startSampling', { samplingInterval: 1024, includeObjectsCollectedByMinorGC: true, includeObjectsCollectedByMajorGC: true });
}

const r = await page.evaluate((frames) => {
  const u = window.__ub;
  const gl = u.renderer.getContext();
  const px = new Uint8Array(4);
  const js = [], gpu = [], calls = [], tris = [];
  let render = 0;
  const draw = u.look.render.bind(u.look);
  u.look.render = (cam) => {
    const t = performance.now();
    draw(cam);
    render += performance.now() - t;
  };
  u.simProfile.start();
  for (let i = 0; i < frames; i++) {
    const t0 = performance.now();
    u.stepFrame(1000 / 60);
    const t1 = performance.now();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    js.push(t1 - t0);
    gpu.push(performance.now() - t1);
    calls.push(u.renderer.info.render.calls);
    tris.push(u.renderer.info.render.triangles);
  }
  u.look.render = draw;
  u.simProfile.enabled = false;
  const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
  const sections = {};
  for (const s of u.simProfile.summary()) sections[s.name] = +s.mean.toFixed(3);
  return {
    tier: u.resolution.summary(),
    jsMs: +med(js).toFixed(2),
    renderJsMs: +(render / frames).toFixed(2),
    gpuWaitMs: +med(gpu).toFixed(1),
    calls: med(calls),
    callsMax: Math.max(...calls),
    triangles: med(tris),
    programs: u.renderer.info.programs.length,
    sections,
  };
}, opt.frames);

if (opt.heap) {
  const { profile } = await cdp.send('HeapProfiler.stopSampling');
  const byFn = new Map();
  let total = 0;
  const walk = (n) => {
    total += n.selfSize;
    const cf = n.callFrame;
    const k = `${cf.functionName || '(anon)'} ${(cf.url || '').split('/').pop()}:${cf.lineNumber}`;
    if (n.selfSize) byFn.set(k, (byFn.get(k) ?? 0) + n.selfSize);
    for (const c of n.children) walk(c);
  };
  walk(profile.head);
  r.allocKBPerFrame = +(total / opt.frames / 1024).toFixed(1);
  r.topAlloc = [...byFn].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${(v / opt.frames / 1024).toFixed(1)} KB/frame ${k}`);
  await cdp.send('HeapProfiler.collectGarbage');
  r.heapAfterGcMB = +((await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0)) / 1e6).toFixed(1);
}

if (opt.gpu) {
  r.gpuParts = await page.evaluate(() => {
    const u = window.__ub;
    const gl = u.renderer.getContext();
    const px = new Uint8Array(4);
    const scene = u.look.scene;
    const cam = u.rig.camera;
    const parts = {
      street: (n) => n === 'island-ground' || n === 'island-paving',
      buildings: (n) => n === 'city' || n === 'island',
      props: (n) => n.startsWith('props_'),
      people: (n) => n.startsWith('characters-'),
      cars: (n) => n === 'cars',
      glows: (n) => n === 'glows',
      particles: (n) => n.startsWith('fx') || n === 'rain',
    };
    const hide = (test) => {
      const hidden = [];
      for (const top of scene.children) {
        if (top.isLight || !test(top.name)) continue;
        top.traverse((o) => {
          if (o.layers.mask) hidden.push([o, o.layers.mask]), (o.layers.mask = 0);
        });
      }
      return () => hidden.forEach(([o, m]) => (o.layers.mask = m));
    };
    const time = () => {
      const t = [];
      for (let i = 0; i < 9; i++) {
        const t0 = performance.now();
        u.look.render(cam);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        if (i >= 2) t.push(performance.now() - t0);
      }
      return t.sort((a, b) => a - b)[t.length >> 1];
    };
    const all = time();
    const out = { all: +all.toFixed(1) };
    for (const [k, test] of Object.entries(parts)) {
      const back = hide(test);
      out[k] = +(all - time()).toFixed(1);
      back();
    }
    const auto = u.renderer.shadowMap.autoUpdate;
    u.renderer.shadowMap.autoUpdate = false;
    out.shadowPass = +(all - time()).toFixed(1);
    u.renderer.shadowMap.autoUpdate = auto;
    return out;
  });
}

if (opt.overdraw) {
  r.fragmentsPerPixel = await page.evaluate(() => {
    const u = window.__ub;
    const gl = u.renderer.getContext();
    const scene = u.look.scene;
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    const buf = new Uint8Array(W * H * 4);
    const meshes = [];
    scene.traverse((o) => (o.name === 'island-ground' || o.name === 'island-paving') && meshes.push(o));
    const hidden = [];
    scene.traverse((o) => {
      if (o.isLight || !o.layers.mask || meshes.includes(o) || !(o.isMesh || o.isPoints || o.isLine)) return;
      hidden.push([o, o.layers.mask]);
      o.layers.mask = 0;
    });
    // Each fragment adds 1/255 to red (stencil kept: what the game really shades).
    const saved = meshes.map((o) => {
      const m = o.material;
      const s = { m, ob: m.onBeforeCompile, key: m.customProgramCacheKey, blending: m.blending, transparent: m.transparent };
      const ob = m.onBeforeCompile;
      const key = m.customProgramCacheKey();
      m.onBeforeCompile = (sh, rr) => {
        ob.call(m, sh, rr);
        sh.fragmentShader = sh.fragmentShader.replace(/}\s*$/, 'gl_FragColor = vec4(1.0 / 255.0, 0.0, 0.0, 1.0);\n}');
      };
      m.customProgramCacheKey = () => 'count-' + key;
      m.blending = 2; // additive
      m.transparent = true;
      m.needsUpdate = true;
      return s;
    });
    const auto = u.renderer.shadowMap.autoUpdate;
    u.renderer.shadowMap.autoUpdate = false;
    // Counted from black.
    const bg = scene.background;
    const clear = scene.fog.color.clone();
    u.renderer.getClearColor(clear);
    const alpha = u.renderer.getClearAlpha();
    scene.background = null;
    u.renderer.setClearColor(0x000000, 1);
    u.look.render(u.rig.camera);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    scene.background = bg;
    u.renderer.setClearColor(clear, alpha);
    u.renderer.shadowMap.autoUpdate = auto;
    let frags = 0;
    for (let i = 0; i < W * H; i++) frags += buf[i * 4];
    hidden.forEach(([o, m]) => (o.layers.mask = m));
    for (const s of saved) {
      Object.assign(s.m, { onBeforeCompile: s.ob, customProgramCacheKey: s.key, blending: s.blending, transparent: s.transparent });
      s.m.needsUpdate = true;
    }
    u.look.render(u.rig.camera);
    return +(frags / (W * H)).toFixed(2);
  });
}

if (opt.shot) {
  const url = await page.evaluate(() => {
    window.__ub.stepFrame(1000 / 60);
    return window.__ub.renderer.domElement.toDataURL('image/jpeg', 0.9);
  });
  writeFileSync(opt.shot, Buffer.from(url.split(',')[1], 'base64'));
}
r.errors = errors;
await browser.close();

if (opt.json) console.log(JSON.stringify({ world: opt.world, scenario: opt.scenario, ...r }));
else {
  console.log(`${opt.world} ${opt.scenario} · ${r.tier} · JS ${r.jsMs} ms (render ${r.renderJsMs}) · GPU wait ${r.gpuWaitMs} ms · ${r.calls} calls (max ${r.callsMax}) · ${r.triangles} triangles · ${r.programs} programs`);
  console.log('JS by section (ms/frame):', Object.entries(r.sections).map(([k, v]) => `${k} ${v}`).join(', '));
  if (r.gpuParts) console.log('GPU, ms each part costs:', Object.entries(r.gpuParts).map(([k, v]) => `${k} ${v}`).join(', '));
  if (r.fragmentsPerPixel !== undefined) console.log('ground and paving, fragments per pixel:', r.fragmentsPerPixel);
  if (r.allocKBPerFrame !== undefined) console.log(`allocated ${r.allocKBPerFrame} KB/frame, heap after GC ${r.heapAfterGcMB} MB\n  ${r.topAlloc.join('\n  ')}`);
  if (errors.length) console.log('errors:', errors.join(' | '));
}
