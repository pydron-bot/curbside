/**
 * Browser smoke test: build the game as Pages does (/curbside/), serve it,
 * and play it headless (Chromium + SwiftShader) on desktop 1280×720 and the
 * iPhone 15 Pro landscape profile at 852×393 and 852×340 (Safari's toolbar
 * showing): it must boot, start a run and simulate 30 s with no page or
 * console errors, and draw under the 150-call budget. A fresh save's title
 * is PLAY, the other maps, MY MAPS and SETTINGS (OBSERVE too with Test tools
 * on), all on screen, and has OBSERVE, CHARACTER and HOW TO PLAY too once the
 * cold open has run (MY MAPS empty, and it closes); PLAY is the cold open: the player must be in
 * the getaway within 20 s, then again with chases forced off (the fallback),
 * and a second PLAY must not replay it. Then the PWA: the
 * manifest is installable, and once the service worker has the game cached,
 * it boots, plays and crosses the bridge both ways offline. On the 852×393 profile, REPORT BUG too: the
 * screenshot, the report and the share sheet (mocked: shared, cancelled,
 * refused). On every profile, a named-mayhem stamp (and on the phones one
 * in a Chaos Run) must stay clear of the stars, radar, activity card and
 * score feed, and the police scanner's subtitle clear of all that, the
 * radio's card and the thumbs, on foot and in a car. OBSERVE, from the pause
 * menu and from the title: no HUD, under the budget at the widest zoom, and
 * back out to the paused run or the title. On desktop, the map editor:
 * open on the City's file, EXPORT, close, and the crossing: over the bridge
 * to Low Key in a car and back on foot, then NORTHRIDGE from the title
 * (straight into a run there) and its pass to Low Key and back (offline too, in the PWA check). The best-moment picture: a
 * stamp, then WASTED shows its photo and caption clear of WASTED and the
 * controls, and SHARE hands the (mocked) share sheet a JPEG. Catches the wiring crashes
 * `npm test` can't.
 *
 *   npx -y -p playwright@1.63.0 node tools/smoke.mjs [--no-build] [--port 4318] [--out smoke-out]
 *     [--only desktop|852x393|852x340|pwa] [--jobs 2] [--scale 0.35]
 *
 * SwiftShader runs at ~1 fps, so it judges draw calls and errors, never
 * frame times. Exit code 1 on any failure; screenshots land in --out.
 *
 * Speed: the canvas is drawn at --scale of its pixel ratio (`?renderScale=`,
 * render/dynamicResolution.ts): software rendering costs by the pixel, and
 * draw calls, tiers and the HUD are the same at any scale. --scale 1 for
 * sharp screenshots of the 3D view. --jobs N builds once and runs the
 * profiles N at a time as child runs (each with its own port and
 * --out/<profile>); CI runs them as separate jobs instead.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { args, launch, playwright } from './tune/lib.mjs';

const opt = args({ build: true, port: 4318, out: 'smoke-out', only: '', jobs: 1, scale: 0.35 });
/** --only desktop | 852x393 | 852x340 | pwa: one profile (CI runs them as parallel jobs). */
const ONLY = ['', 'desktop', '852x393', '852x340', 'pwa'];
if (!ONLY.includes(String(opt.only))) {
  console.error(`--only must be one of ${ONLY.slice(1).join(', ')}`);
  process.exit(2);
}
const BASE = '/curbside/';
const SCALE = Math.min(1, Math.max(0.1, Number(opt.scale) || 1));
const URL = `http://localhost:${opt.port}${BASE}${SCALE < 1 ? `?renderScale=${SCALE}` : ''}`;
const started = Date.now();
const seconds = (since) => `${Math.round((Date.now() - since) / 1000)} s`;
const DRAW_BUDGET = 150;
const env = { ...process.env, CURBSIDE_BASE: BASE };
const failures = [];
mkdirSync(opt.out, { recursive: true });

function run(cmd, argv) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, argv, { env, stdio: 'inherit' });
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${argv.join(' ')} exited ${code}`))));
  });
}

async function waitForServer(url, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`no server at ${url}`);
}

/** Errors from the page: uncaught exceptions and console.error. */
function watch(page, label) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${label} console.error: ${m.text()}`);
  });
  // The console's "Failed to load resource" doesn't say which; this does.
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(`${label} HTTP ${r.status()}: ${r.url()}`);
  });
  return errors;
}

const check = (ok, what) => {
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

/**
 * PLAY into the cold open (a save that hasn't had it): the getaway crashes at
 * the kerb, the bot walks to its door at a walking pace and presses E. In
 * the getaway within 20 s of PLAY, with the 2 stars. `fallback`: chases
 * forced off first, so the crashed getaway is already there.
 */
async function coldOpen(page, label, fallback) {
  const crash = await page.evaluate(async (fallback) => {
    const u = window.__ub;
    const o = u.progress.opening;
    if (fallback) {
      u.progress.opening.forget();
      u.cityLife.chases.enabled = false;
      u.enterTitle();
    }
    u.startGame();
    window.__openAt = u.simTime;
    for (let i = 0; i < 60 && o.phase !== 'crashed'; i++) u.fastForward(0.25);
    // Drawn as it stands: the getaway at the kerb, GET IN up.
    for (let i = 0; i < 2; i++) await new Promise((res) => requestAnimationFrame(() => res()));
    return { crashedAt: u.simTime - window.__openAt, phase: o.phase };
  }, fallback);
  if (!fallback) await page.screenshot({ path: path.join(opt.out, `${label}-cold-open.png`), timeout: 120000 });
  const r = await page.evaluate(() => {
    const u = window.__ub;
    const o = u.progress.opening;
    const car = o.car;
    if (!car || o.phase !== 'crashed') return { inCarAt: Infinity };
    // To the driver's door (the left of the car), 5 m/s.
    const p = u.player.ped;
    for (let i = 0; i < 200; i++) {
      const s = car.sim;
      const dx = s.x + Math.cos(s.heading) * 1.6 - p.x;
      const dz = s.z - Math.sin(s.heading) * 1.6 - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.8) break;
      const k = Math.min(1, 0.5 / d);
      p.x += dx * k;
      p.z += dz * k;
      u.fastForward(0.1);
    }
    u.input.keyboard.actionPresses++;
    u.stepFrame();
    u.fastForward(0.5);
    u.cityLife.chases.enabled = true;
    return {
      inCarAt: u.simTime - window.__openAt,
      driving: u.player.driving === car,
      stars: u.heat.wanted.level,
      fallback: o.fallback,
      opened: u.progress.progress.data.opening,
      job: u.progress.missions.running?.id ?? null,
    };
  });
  const what = fallback ? 'fallback (chases off)' : 'cold open';
  check(
    r.driving && r.inCarAt < 20 && crash.crashedAt < 10 && r.fallback === fallback && r.stars >= 2 && r.opened && r.job === 's1-wrongstop',
    `${label}: ${what}: at the kerb ${crash.crashedAt.toFixed(1)} s, in the getaway ${r.inCarAt.toFixed(1)} s after PLAY, ${r.stars ?? '?'}★${r.driving ? '' : ` (${JSON.stringify({ ...crash, ...r })})`}`,
  );
}

/** The title's buttons on screen, by label (INSTALL comes and goes with the browser's offer: left out). */
const titleButtons = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('#title .mbtn')]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => el.querySelector('b').textContent)
      .filter((t) => t !== 'INSTALL'),
  );

/** The title's buttons that aren't wholly on screen (none, on every profile). */
const titleOffScreen = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('#title .mbtn')]
      .filter((el) => el.getClientRects().length > 0)
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth;
      })
      .map((el) => el.querySelector('b').textContent),
  );

/** Boot, start a run (the cold open on a fresh save), simulate, draw: the checks every profile gets. `full`: the fallback and a second PLAY too. */
async function play(page, label, full = true, testTools = false) {
  await page.goto(URL, { timeout: 120000 });
  await page.waitForFunction(() => window.__ub, null, { timeout: 90000 });
  await page.waitForTimeout(2000);
  const fresh = await page.evaluate(() => ({
    titleModes: [...document.querySelectorAll('#title [data-mode]')].map((el) => el.dataset.mode),
    due: !window.__ub.progress.progress.data.opening,
  }));
  check(fresh.titleModes.length === 0 && fresh.due, `${label}: a fresh save: no side modes on the title (${fresh.titleModes.join(', ') || 'none'}), the cold open due`);
  // PLAY, the maps and SETTINGS only (OBSERVE too with Test tools on, as a testing mode).
  const freshButtons = (await titleButtons(page)).join(', ');
  // LOW KEY, NORTHRIDGE: the other maps (mapChoice.ts titleWorlds); MY MAPS from the start.
  const want = testTools ? 'PLAY, LOW KEY, NORTHRIDGE, MY MAPS, OBSERVE, SETTINGS' : 'PLAY, LOW KEY, NORTHRIDGE, MY MAPS, SETTINGS';
  const freshOff = await titleOffScreen(page);
  check(freshButtons === want && freshOff.length === 0, `${label}: a fresh save's title: ${freshButtons}${freshButtons === want ? '' : ` (want ${want})`}${freshOff.length ? `, off screen: ${freshOff.join(', ')}` : ''}`);
  await coldOpen(page, label, false);
  const r = await page.evaluate(async () => {
    const u = window.__ub;
    const side = u.progress.sideModes;
    // On to 30 s of play: in the getaway, the chase's cops after you.
    u.fastForward(Math.max(0, 30 - u.simTime));
    // A few real frames, so the renderer draws the scene as it stands.
    for (let i = 0; i < 3; i++) await new Promise((res) => requestAnimationFrame(() => res()));
    return { sim: u.simTime, calls: u.renderer.info.render.calls, alive: u.player.ped !== undefined, paused: u.paused, side };
  });
  check(!r.side, `${label}: no frenzies, races, exports or fares offered before story job 2`);
  check(r.sim >= 29, `${label}: simulated 30 s (simTime ${r.sim.toFixed(1)})`);
  check(r.calls > 0 && r.calls < DRAW_BUDGET, `${label}: ${r.calls} draw calls (budget ${DRAW_BUDGET})`);
  // A 1280×720 'high' frame on SwiftShader takes ~20 s to capture on a busy runner (main and branches
  // alike), so the default 30 s ran out now and then; a hung renderer still fails here.
  await page.screenshot({ path: path.join(opt.out, `${label}.png`), timeout: 120000 });
  // In the getaway, the cold open has run: OBSERVE (and CHARACTER, HOW TO PLAY) on the title from now on.
  await page.evaluate(() => window.__ub.enterTitle());
  const after = (await titleButtons(page)).join(', ');
  const wantAfter = 'PLAY, LOW KEY, NORTHRIDGE, MY MAPS, OBSERVE, CHARACTER, SETTINGS, HOW TO PLAY';
  const afterOff = await titleOffScreen(page);
  check(after === wantAfter && afterOff.length === 0, `${label}: after the cold open, the title: ${after}${after === wantAfter ? '' : ` (want ${wantAfter})`}${afterOff.length ? `, off screen: ${afterOff.join(', ')}` : ''}`);
  // MY MAPS: none kept on a fresh device; it says how to get one, fits the screen, and Back closes it.
  await page.locator('#title .mbtn', { hasText: 'MY MAPS' }).click({ timeout: 30000 });
  const maps = await page.evaluate(() => {
    const card = document.querySelector('#my-maps .ui-card').getBoundingClientRect();
    return { empty: !!document.querySelector('#my-maps .mm-empty'), fits: card.top >= 0 && card.bottom <= innerHeight && card.left >= 0 && card.right <= innerWidth };
  });
  await page.screenshot({ path: path.join(opt.out, `${label}-my-maps.png`), timeout: 120000 });
  await page.evaluate(() => window.__ub.myMaps.sheet.back());
  const mapsShut = await page.evaluate(() => document.querySelector('#my-maps').hidden && window.__ub.frontDoor.inTitle);
  check(maps.empty && maps.fits && mapsShut, `${label}: MY MAPS opens (empty, says how to get a map), fits, and closes (${JSON.stringify({ ...maps, mapsShut })})`);
  if (!full) return r;
  const again = await page.evaluate(() => {
    const u = window.__ub;
    u.startGame();
    u.fastForward(1);
    return { phase: u.progress.opening.phase, d: Math.hypot(u.player.ped.x - 9.5, u.player.ped.z - 9.5) };
  });
  check(again.phase === 'idle' && again.d < 4, `${label}: a second PLAY starts at the spawn corner, no cold open (${JSON.stringify(again)})`);
  await coldOpen(page, label, true);
  return r;
}

/** HUD pieces a stamp must never cover (the touch buttons too: it once sat on NOS under two cards). */
const STAMP_CLEAR_OF = ['#wanted', '#radar', '#activity', '#score', '.hud-status', '#act-banner', '.tbtn'];

/**
 * A named-mayhem stamp (the longest label, with stars up) held mid-show:
 * on screen, inside the view and clear of the stars, radar, status,
 * activity card and score feed. `chaos`: in a Chaos Run (its card up).
 */
async function stampCheck(page, label, chaos) {
  const r = await page.evaluate(
    async ({ chaos, clearOf }) => {
      const u = window.__ub;
      const frames = async (n) => {
        for (let i = 0; i < n; i++) await new Promise((res) => requestAnimationFrame(() => res()));
      };
      // Back from REPORT BUG's pause card.
      if (u.paused) u.setPaused(false);
      if (chaos) {
        u.frontDoor.play(u.progress.chaos.titleMode);
        u.fastForward(5);
        // Past GO: the count's banner goes on the frame clock.
        for (let i = 0; i < 20 && !document.querySelector('#act-banner').hidden; i++) await frames(1);
      }
      u.testTools.wanted(3);
      u.stamp('neighbourhoodWatch');
      await frames(3);
      // The stars, card and stamp glide when the radio's card comes or goes: measure them settled.
      await Promise.race([Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => {}))), new Promise((res) => setTimeout(res, 5000))]);
      const box = document.querySelector('#stamp .stamp-box');
      // Hold the slam at full size (SwiftShader frames take longer than the whole show).
      for (const a of box.getAnimations()) {
        a.pause();
        a.currentTime = 800;
      }
      const rect = (el) => {
        const b = el.getBoundingClientRect();
        return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height };
      };
      const s = rect(box);
      const hits = [];
      for (const sel of clearOf) {
        for (const el of document.querySelectorAll(sel)) {
          const b = rect(el);
          if (b.w === 0 || b.h === 0) continue;
          if (s.left < b.right && b.left < s.right && s.top < b.bottom && b.top < s.bottom) hits.push(`${sel} ${Math.round(b.left)},${Math.round(b.top)}–${Math.round(b.right)},${Math.round(b.bottom)}`);
        }
      }
      return {
        text: box.textContent,
        opacity: Number(getComputedStyle(box).opacity),
        inside: s.left >= 0 && s.right <= innerWidth && s.top >= 0 && s.bottom <= innerHeight,
        activity: !document.querySelector('#activity')?.hidden,
        stars: !document.querySelector('#wanted')?.hidden,
        hits,
        s,
      };
    },
    { chaos, clearOf: STAMP_CLEAR_OF },
  );
  const where = `${label}${chaos ? ' (Chaos Run)' : ''}`;
  check(r.text.startsWith('NEIGHBOURHOOD WATCH') && r.opacity > 0.9 && r.inside, `${where}: stamp shows inside the view (${Math.round(r.s.left)},${Math.round(r.s.top)} ${Math.round(r.s.w)}×${Math.round(r.s.h)})`);
  check(r.hits.length === 0 && r.stars && (!chaos || r.activity), `${where}: stamp clear of the HUD${r.hits.length ? ` (covers ${r.hits.join(', ')})` : ''}`);
  await page.screenshot({ path: path.join(opt.out, `${label}${chaos ? '-chaos' : ''}-stamp.png`), timeout: 120000 });
}

/**
 * The sticky charge's BOOM (DETONATE) button (W3-B), phones: with a charge
 * out it shows, inside the view and clear of every other button, the
 * radar and the pedal pad, on foot and in a car; a tap sets the charge off.
 */
async function chargeCheck(page, label) {
  const r = await page.evaluate(async () => {
    const u = window.__ub;
    const frames = async (n) => {
      for (let i = 0; i < n; i++) await new Promise((res) => requestAnimationFrame(() => res()));
    };
    if (u.paused) u.setPaused(false);
    const me = u.player.position;
    u.combat.charges.lay(me.x + 3, me.z, true);
    await frames(3);
    const boom = document.querySelector('.btn-detonate');
    const rect = (el) => el.getBoundingClientRect();
    const measure = (mode) => {
      // main.ts sets the mode again next frame: measured straight away.
      u.touch.setMode(mode, true);
      const b = rect(boom);
      const hits = [];
      for (const sel of ['.tbtn', '.pedal-pad', '#radar']) {
        for (const el of document.querySelectorAll(sel)) {
          if (el === boom || getComputedStyle(el).visibility === 'hidden' || getComputedStyle(el).display === 'none') continue;
          const o = rect(el);
          if (o.width === 0 || o.height === 0) continue;
          if (b.left < o.right && o.left < b.right && b.top < o.bottom && o.top < b.bottom) hits.push(`${sel}${el.className ? `.${String(el.className).split(' ').join('.')}` : ''}`);
        }
      }
      return { shown: getComputedStyle(boom).visibility === 'visible', inside: b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight, hits, at: `${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}×${Math.round(b.height)}` };
    };
    const car = measure('car');
    const foot = measure('foot');
    return { live: u.combat.charges.live, foot, car };
  });
  for (const m of ['foot', 'car']) {
    const x = r[m];
    check(r.live && x.shown && x.inside, `${label}: BOOM shows inside the view ${m === 'car' ? 'in a car' : 'on foot'} while a charge is out (${x.at})`);
    check(x.hits.length === 0, `${label}: BOOM clear of the other buttons ${m === 'car' ? 'in a car' : 'on foot'}${x.hits.length ? ` (covers ${x.hits.join(', ')})` : ''}`);
  }
  await page.screenshot({ path: path.join(opt.out, `${label}-charge.png`), timeout: 120000 });
  await page.tap('.btn-detonate');
  const gone = await page.evaluate(async () => {
    for (let i = 0; i < 10 && window.__ub.combat.charges.live; i++) await new Promise((res) => requestAnimationFrame(() => res()));
    return !window.__ub.combat.charges.live && getComputedStyle(document.querySelector('.btn-detonate')).visibility === 'hidden';
  });
  check(gone, `${label}: tapping BOOM sets the charge off and the button goes`);
}

/** What the scanner's subtitle must stay clear of: the stamp's list, the stamp itself, the radio's card, the prompts, the thumbs. */
const SCANNER_CLEAR_OF = [...STAMP_CLEAR_OF, '#stamp .stamp-box', '#radio', '#act-prompt', '.hud-prompt', '.speedo', '.pedal-pad', '.stick-base', '.aim-base'];

/**
 * The police scanner's subtitle (V2-11) with everything else up at once:
 * three stars, a stamp held mid-show, the radio's card in, on foot and
 * then in a car (the touch layout changes). On screen and clear of all of
 * it; a screenshot in the car.
 */
async function scannerCheck(page, label) {
  for (const inCar of [false, true]) {
    const r = await page.evaluate(
      async ({ inCar, clearOf }) => {
        const u = window.__ub;
        const frames = async (n) => {
          for (let i = 0; i < n; i++) await new Promise((res) => requestAnimationFrame(() => res()));
        };
        if (u.paused) u.setPaused(false);
        if (inCar && !u.player.driving) u.testTools.spawn('sedan');
        // The cold open's checks leave the player in the getaway.
        if (!inCar && u.player.driving) u.player.exit();
        u.testTools.wanted(3);
        u.stamp('neighbourhoodWatch');
        await frames(3);
        // The stamp sends the radio's card off; bring it back once it has gone, the stars and stamp step down for it.
        await new Promise((res) => setTimeout(res, 600));
        const radio = document.querySelector('#radio');
        radio.hidden = false;
        radio.classList.add('in');
        // Held on screen while it's measured and shot (SwiftShader frames are slow enough to run its time out).
        u.scannerHud.update = () => {};
        u.scanner.say('fire');
        await frames(3);
        await Promise.race([Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => {}))), new Promise((res) => setTimeout(res, 5000))]);
        for (const a of document.querySelector('#stamp .stamp-box').getAnimations()) {
          a.pause();
          a.currentTime = 800;
        }
        const rect = (el) => {
          const b = el.getBoundingClientRect();
          return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height };
        };
        const box = document.querySelector('#scanner .sc-box');
        const s = rect(box);
        const hits = [];
        for (const sel of clearOf) {
          for (const el of document.querySelectorAll(sel)) {
            const b = rect(el);
            if (b.w === 0 || b.h === 0 || getComputedStyle(el).visibility === 'hidden') continue;
            if (s.left < b.right && b.left < s.right && s.top < b.bottom && b.top < s.bottom) hits.push(`${sel} ${Math.round(b.left)},${Math.round(b.top)}–${Math.round(b.right)},${Math.round(b.bottom)}`);
          }
        }
        return {
          text: box.textContent,
          opacity: Number(getComputedStyle(box).opacity),
          inside: s.left >= 0 && s.right <= innerWidth && s.top >= 0 && s.bottom <= innerHeight,
          driving: !!u.player.driving,
          ping: u.scanner.feed.pinging,
          hits,
          s,
        };
      },
      { inCar, clearOf: SCANNER_CLEAR_OF },
    );
    const where = `${label} ${inCar ? 'in a car' : 'on foot'}`;
    check(r.text.includes('SCANNER') && r.opacity > 0.9 && r.inside && r.ping && r.driving === inCar, `${where}: scanner line and ping show (${Math.round(r.s.left)},${Math.round(r.s.top)} ${Math.round(r.s.w)}×${Math.round(r.s.h)})`);
    check(r.hits.length === 0, `${where}: scanner line clear of the HUD, stamp, radio card and thumbs${r.hits.length ? ` (covers ${r.hits.join(', ')})` : ''}`);
    if (inCar) await page.screenshot({ path: path.join(opt.out, `${label}-scanner.png`), timeout: 120000 });
  }
  await page.evaluate(() => {
    const u = window.__ub;
    delete u.scannerHud.update;
  });
}

/**
 * REPORT BUG from the pause card (test tools on): a screenshot is taken, the
 * share sheet gets a JPEG and the JSON report, and a cancelled or refused
 * share never throws (refused falls back to saving the files).
 */
async function bugReport(page, label) {
  await page.evaluate(() => {
    window.__shareMode = 'ok';
    navigator.canShare = () => true;
    navigator.share = async (data) => {
      window.__shared = await Promise.all(
        data.files.map(async (f) => ({ name: f.name, type: f.type, report: f.type.startsWith('image/') ? null : JSON.parse(await f.text()) })),
      );
      if (window.__shareMode === 'cancel') throw new DOMException('Share canceled', 'AbortError');
      if (window.__shareMode === 'deny') throw new DOMException('Not allowed', 'NotAllowedError');
    };
    window.__ub.setPaused(true);
  });
  await page.click('.pause-corner-btn', { timeout: 30000 });
  await page.waitForSelector('#bug-report .bug-shot img:not([hidden])', { timeout: 60000 });
  await page.fill('#bug-report .bug-note', 'smoke test');
  const share = async (mode) => {
    await page.evaluate((m) => {
      window.__shareMode = m;
      document.querySelector('#bug-report .diag-status').textContent = '';
    }, mode);
    await page.locator('#bug-report .tabs button', { hasText: 'SHARE' }).click();
    await page.waitForFunction(() => document.querySelector('#bug-report .diag-status').textContent !== '', null, { timeout: 30000 });
    return page.evaluate(() => document.querySelector('#bug-report .diag-status').textContent);
  };
  const shared = await share('ok');
  const files = await page.evaluate(() => window.__shared);
  const report = files?.find((f) => f.report)?.report;
  check(
    /Shared/.test(shared) && files.length === 2 && files[0].type === 'image/jpeg' && report?.note === 'smoke test' && report.events.length > 0 && report.diagnostics?.build,
    `${label}: REPORT BUG shares a screenshot and the report (${files?.map((f) => f.name).join(', ')})`,
  );
  check(/cancelled/.test(await share('cancel')), `${label}: a cancelled share is just noted`);
  check(/Saved/.test(await share('deny')), `${label}: a refused share saves the files instead`);
  await page.click('#bug-report .sheet-close');
}

/**
 * Observe mode, from the paused run and from the title: it opens with no
 * HUD (no stars, radar, score or touch controls), only its strip inside the
 * view; at the widest zoom, turned 45°, it draws under the budget; and
 * leaving puts back the paused run (same place, same stars) or the title.
 */
async function observeCheck(page, label) {
  const frames = (n) => page.evaluate(async (n) => {
    for (let i = 0; i < n; i++) await new Promise((res) => requestAnimationFrame(() => res()));
  }, n);
  const state = () => page.evaluate(() => {
    // Laid out on screen (not display:none or hidden).
    const shown = (sel) => {
      const el = document.querySelector(sel);
      const b = el?.getBoundingClientRect();
      return !!el && getComputedStyle(el).display !== 'none' && b.width > 0 && b.height > 0;
    };
    const u = window.__ub;
    const strip = document.querySelector('.observe-strip').getBoundingClientRect();
    return {
      active: u.observe.active,
      paused: u.paused,
      title: shown('#title'),
      hud: ['#hud', '#radar', '#wanted', '#score', '.touch-layer', '#activity'].filter((s) => shown(s)),
      strip: shown('.observe-strip') && strip.left >= 0 && strip.right <= innerWidth && strip.bottom <= innerHeight,
      at: [Math.round(u.player.position.x * 100), Math.round(u.player.position.z * 100), u.heat.wanted.level, u.player.health],
    };
  });
  // From the run: paused, then OBSERVE in the pause menu.
  await page.evaluate(() => window.__ub.paused || window.__ub.setPaused(true));
  const before = await state();
  await page.locator('#paused .mbtn', { hasText: 'OBSERVE' }).click({ timeout: 30000 });
  await frames(2);
  const run = await state();
  check(run.active && !run.paused && run.hud.length === 0 && run.strip, `${label}: OBSERVE from the pause menu, no HUD${run.hud.length ? ` (showing ${run.hud.join(', ')})` : ''}`);
  const wide = await page.evaluate(async () => {
    const u = window.__ub;
    u.observe.cam.height = 1000;
    u.observe.cam.yaw = Math.PI / 4;
    let calls = 0;
    for (let i = 0; i < 8; i++) {
      await new Promise((res) => requestAnimationFrame(() => res()));
      if (i >= 5) calls = Math.max(calls, u.renderer.info.render.calls);
    }
    return { calls, height: Math.round(u.rig.currentHeight), tier: u.observe.d.tier() };
  });
  check(wide.calls > 0 && wide.calls < DRAW_BUDGET, `${label}: observe at the widest zoom (${wide.height} m, ${wide.tier}, turned 45°): ${wide.calls} draw calls (budget ${DRAW_BUDGET})`);
  await page.screenshot({ path: path.join(opt.out, `${label}-observe.png`), timeout: 120000 });
  await page.keyboard.press('Escape');
  await frames(2);
  const back = await state();
  check(!back.active && back.paused && JSON.stringify(back.at) === JSON.stringify(before.at), `${label}: leaving OBSERVE puts back the paused run (${JSON.stringify(back.at)})`);
  // From the title.
  await page.evaluate(() => {
    const u = window.__ub;
    u.setPaused(false);
    u.enterTitle();
  });
  await frames(2);
  await page.locator('#title .mbtn', { hasText: 'OBSERVE' }).click({ timeout: 30000 });
  await frames(2);
  const title = await state();
  check(title.active && !title.title && title.hud.length === 0 && title.strip, `${label}: OBSERVE from the title, no HUD or menu${title.hud.length ? ` (showing ${title.hud.join(', ')})` : ''}`);
  await page.locator('.observe-exit').click({ timeout: 30000 });
  await frames(2);
  const out = await state();
  check(!out.active && out.title && !out.paused, `${label}: EXIT goes back to the title`);
}

/**
 * The map editor (desktop): open it on a run (paused), the City's file in
 * it, EXPORT's text a clean map file of it, and Esc closes it to the
 * paused run.
 */
async function mapEditorCheck(page, label) {
  const before = await page.evaluate(async () => {
    const u = window.__ub;
    if (u.observe?.active) u.observe.exit();
    u.startGame();
    u.fastForward(1);
    await u.mapEditor.open();
    return { open: u.mapEditor.editor.isOpen, paused: u.paused };
  });
  check(before.open && before.paused, `${label}: MAP EDITOR opens and pauses the run`);
  await page.locator('#grapheditor [data-act="export"]').click({ timeout: 30000 });
  const text = await page.evaluate(() => document.querySelector('#grapheditor .me-export').value);
  let map = null;
  try {
    map = JSON.parse(text);
  } catch {
    // checked below
  }
  check(map?.format === 'curbside-map' && map.id === 'city' && map.lots.length > 1000, `${label}: EXPORT gives the City's map file (${map ? `${map.id}, ${map.lots.length} lots` : 'unreadable'})`);
  await page.keyboard.press('Escape'); // the editor (its export with it)
  const after = await page.evaluate(() => {
    const u = window.__ub;
    const r = { open: u.mapEditor.editor.isOpen, paused: u.paused };
    u.setPaused(false);
    return r;
  });
  check(!after.open && after.paused, `${label}: Esc closes the editor to the paused run (${JSON.stringify(after)})`);
}

/**
 * The crossing (docs/systems/crossing.md): put in a car on the City's bridge
 * to Low Key just short of the mist's middle, wanted at 3 stars; the page
 * reloads into Low Key with the same car and 2 stars, in play (no title);
 * then back again on foot. Reloads the page: the last check of a profile.
 */
/** Put the player near the end of the road linked to `toward` (the first, if left out), heading out (in a car, or on foot), and let the frames run. */
const setOff = (page, car, toward) =>
  page.evaluate(
    ({ car, toward }) => {
      const u = window.__ub;
      if (u.observe?.active) u.observe.exit();
      if (u.paused) u.setPaused(false);
      u.startGame();
      const r = u.crossing.d.roads.find((q) => q.to === toward) ?? u.crossing.d.roads[0];
      let k = 0;
      // In a car rolling in from 33 m; on foot (they stop without input) already inside the 30 m it takes.
      while (r.ds[k] < (car ? 33 : 26)) k++;
      const x = r.xs[k], z = r.zs[k];
      const h = Math.atan2(r.xs[k - 1] - x, r.zs[k - 1] - z);
      if (car) {
        const v = u.progress.spawnCar('van', 0x3366ff, x, z, h);
        v.damage.health = v.damage.maxHealth * 0.5;
        u.progress.board(v);
        u.progress.unpin(v);
        v.sim.vx = Math.sin(h) * 10;
        v.sim.vz = Math.cos(h) * 10;
        u.heat.wanted.force(3);
      } else {
        u.player.respawn(x, z, h);
        u.player.ped.vx = Math.sin(h) * 4;
        u.player.ped.vz = Math.cos(h) * 4;
      }
      return r.to;
    },
    { car, toward },
  );

/** Wait for the page to come up in `to` after a crossing, in play; what came across. */
async function arrived(page, to) {
  await page.waitForFunction((to) => window.__ub?.crossing?.d.world === to && window.__ub.progress.frozen === false, to, { timeout: 180000 });
  return page.evaluate(() => {
    const u = window.__ub;
    const v = u.player.driving;
    return { world: u.crossing.d.world, title: u.frontDoor.inTitle, car: v ? v.archetype : null, health: v ? v.damage.health / v.damage.maxHealth : null, stars: u.heat.wanted.level };
  });
}

async function crossingCheck(page, label) {
  // Waiting for the reload before setting off: on foot it can come before setOff returns.
  let nav = page.waitForNavigation({ timeout: 120000 });
  let to = await setOff(page, true);
  await nav;
  let a = await arrived(page, to);
  check(a.world === 'lowkey' && !a.title && a.car === 'van' && Math.abs(a.health - 0.5) < 0.05 && a.stars === 2, `${label}: over the bridge to Low Key in the same car, a star down (${JSON.stringify(a)})`);
  await page.screenshot({ path: path.join(opt.out, `${label}-crossed.png`), timeout: 120000 });
  nav = page.waitForNavigation({ timeout: 120000 });
  to = await setOff(page, false);
  await nav;
  a = await arrived(page, to);
  check(a.world === 'city' && !a.title && a.car === null, `${label}: and back to the City on foot (${JSON.stringify(a)})`);
}

/**
 * Northridge from the title, and the road between it and Low Key: NORTHRIDGE
 * on the City's title reloads straight into a run there (OBSERVE watches the
 * valley); a car out through the south pass
 * (wanted at 3 stars) comes out on Low Key's east causeway with 2; back on
 * foot into Northridge. Reloads the page: the last check of a profile.
 */
async function ridgeCrossingCheck(page, label) {
  await page.goto(URL, { timeout: 120000 });
  await page.waitForFunction(() => window.__ub?.frontDoor?.inTitle, null, { timeout: 120000 });
  let nav = page.waitForNavigation({ timeout: 120000 });
  await page.locator('.title-world', { hasText: 'NORTHRIDGE' }).click();
  await nav;
  await page.waitForFunction(() => window.__ub?.startGame && window.__ub.look.props.loaded && window.__ub.crossing?.d.world === 'northridge', null, { timeout: 180000 });
  const picked = await page.evaluate(() => ({
    title: window.__ub.frontDoor.inTitle,
    playing: !window.__ub.attract.active,
    roads: window.__ub.crossing.d.roads.map((r) => r.to),
    observe: document.querySelector('#title .title-observe small')?.textContent,
  }));
  check(
    !picked.title && picked.playing && picked.roads.join() === 'lowkey' && picked.observe === 'Watch the valley',
    `${label}: NORTHRIDGE on the title loads it straight into a run, its pass linked to Low Key, OBSERVE watching the valley (${JSON.stringify(picked)})`,
  );
  nav = page.waitForNavigation({ timeout: 120000 });
  let to = await setOff(page, true, 'lowkey');
  await nav;
  let a = await arrived(page, to);
  check(a.world === 'lowkey' && !a.title && a.car === 'van' && Math.abs(a.health - 0.5) < 0.05 && a.stars === 2, `${label}: down the pass to Low Key's east causeway in the same car, a star down (${JSON.stringify(a)})`);
  await page.screenshot({ path: path.join(opt.out, `${label}-to-lowkey.png`), timeout: 120000 });
  nav = page.waitForNavigation({ timeout: 120000 });
  to = await setOff(page, false, 'northridge');
  await nav;
  a = await arrived(page, to);
  check(a.world === 'northridge' && !a.title && a.car === null, `${label}: and up the causeway to Northridge on foot (${JSON.stringify(a)})`);
  await page.screenshot({ path: path.join(opt.out, `${label}-to-northridge.png`), timeout: 120000 });
}

/**
 * Northridge (docs/systems/northridge.md), the third map: it boots
 * from ?world=northridge, and a drive down a gravel road through the dense
 * forest draws under the budget with no tree dropped for want of room.
 * Reloads the page: the last check of a profile.
 */
async function northridgeCheck(page, label) {
  await page.goto(`${URL}${URL.includes('?') ? '&' : '?'}world=northridge`, { timeout: 120000 });
  await page.waitForFunction(() => window.__ub?.startGame && window.__ub.look.props.loaded, null, { timeout: 120000 });
  const r = await page.evaluate(async () => {
    const u = window.__ub;
    u.startGame();
    // The gravel road nearest (300, 300), in the deep forest: a car on it, heading along it.
    const g = u.world.island.graph;
    let best = null;
    for (const e of g.edges) {
      if (e.kind !== 'gravel') continue;
      for (let i = 1; i < e.xs.length; i++) {
        const d = Math.hypot(e.xs[i] - 300, e.zs[i] - 300);
        if (!best || d < best.d) best = { d, x: e.xs[i], z: e.zs[i], h: Math.atan2(e.xs[i] - e.xs[i - 1], e.zs[i] - e.zs[i - 1]) };
      }
    }
    const v = u.progress.spawnCar('sedan', 0x3366ff, best.x, best.z, best.h);
    u.progress.board(v);
    const ctl = { throttle: 0.7, steer: 0, handbrake: false, boost: false };
    u.input.readVehicle = () => ctl;
    u.fastForward(3);
    let calls = 0;
    for (let i = 0; i < 4; i++) {
      await new Promise((res) => requestAnimationFrame(() => res()));
      calls = Math.max(calls, u.renderer.info.render.calls);
    }
    const f = u.look.props.forest;
    return { calls, trees: f ? f.mesh.count : -1, dropped: f ? f.dropped : -1, driving: u.player.driving === v, speed: Math.round(Math.hypot(v.sim.vx, v.sim.vz)) };
  });
  check(r.driving && r.trees > 0 && r.dropped === 0 && r.calls > 0 && r.calls < DRAW_BUDGET, `${label}: Northridge, driving a gravel road through the forest: ${r.calls} draw calls (budget ${DRAW_BUDGET}), ${r.trees} tree chunks drawn, ${r.dropped} dropped (${JSON.stringify(r)})`);
  await page.screenshot({ path: path.join(opt.out, `${label}-northridge.png`), timeout: 120000 });
}

/** What the best-moment card must stay clear of on WASTED: its title, numbers and timer, the pause button, the corners' HUD and the thumbs. */
const MOMENT_CLEAR_OF = ['.wasted-title', '.wasted-stats', '.wasted-timer', '.hud-pause', '#radar', '#score', '#wanted', '.tbtn', '.stick-base', '.aim-base', '.pedal-pad'];

/**
 * The best-moment picture (V2-16): a stamp (the longest name) photographed
 * as it lands, then WASTED: the picture and caption show inside the view,
 * clear of WASTED's own pieces and the controls; SHARE hands the share
 * sheet (mocked) a JPEG, a refused share saves it; the respawn lets it go.
 */
async function momentCheck(page, label) {
  const r = await page.evaluate(
    async ({ clearOf }) => {
      const u = window.__ub;
      const frames = async (n) => {
        for (let i = 0; i < n; i++) await new Promise((res) => requestAnimationFrame(() => res()));
      };
      if (u.paused) u.setPaused(false);
      if (u.observe?.active) u.observe.exit();
      u.startGame();
      u.fastForward(1);
      await frames(2);
      u.stamp('neighbourhoodWatch');
      await frames(2);
      const pic = u.moment.picture;
      const shot = pic ? { w: pic.width, h: pic.height, copy: Math.round(u.moment.copyMs * 10) / 10 } : null;
      // Held on WASTED while it's measured (SwiftShader frames are slow enough to run the respawn's 3 s out).
      u.testTools.timeScale = 0;
      u.player.hurt(1e6);
      const btn = document.querySelector('#wasted .moment-share');
      for (let i = 0; i < 60 && btn.disabled; i++) await frames(1);
      // The entrance animations at their end.
      for (const a of document.getAnimations()) {
        if (a instanceof CSSAnimation && a.effect?.target?.closest?.('#wasted')) {
          a.pause();
          a.currentTime = 3000;
        }
      }
      const rect = (el) => {
        const b = el.getBoundingClientRect();
        return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height };
      };
      const card = document.querySelector('#wasted .moment');
      const s = rect(card);
      const hits = [];
      for (const sel of clearOf) {
        for (const el of document.querySelectorAll(sel)) {
          const b = rect(el);
          if (b.w === 0 || b.h === 0 || getComputedStyle(el).visibility === 'hidden') continue;
          if (s.left < b.right && b.left < s.right && s.top < b.bottom && b.top < s.bottom) hits.push(`${sel} ${Math.round(b.left)},${Math.round(b.top)}–${Math.round(b.right)},${Math.round(b.bottom)}`);
        }
      }
      // Every line of the caption inside the card.
      const spill = [...card.querySelectorAll('figcaption > *, .moment-share')].filter((el) => {
        const b = rect(el);
        // (The button's own overflow is its bigger touch target.)
        return b.left < s.left - 1 || b.right > s.right + 1 || b.top < s.top - 1 || b.bottom > s.bottom + 1 || (el.tagName !== 'BUTTON' && el.scrollWidth > el.clientWidth + 1);
      });
      return {
        shot,
        wasted: !document.querySelector('#wasted').hidden,
        shown: !card.hidden && Number(getComputedStyle(card).opacity) > 0.9,
        caption: card.querySelector('figcaption').innerText.replace(/\s+/g, ' '),
        ready: !btn.disabled,
        inside: s.left >= 0 && s.right <= innerWidth && s.top >= 0 && s.bottom <= innerHeight,
        spill: spill.map((el) => el.tagName.toLowerCase()),
        hits,
        s,
      };
    },
    { clearOf: MOMENT_CLEAR_OF },
  );
  check(r.shot && r.shot.w > 0 && r.shot.w <= 800, `${label}: a stamp is photographed as it lands (${r.shot ? `${r.shot.w}×${r.shot.h}, copy ${r.shot.copy} ms` : 'none'})`);
  check(
    r.wasted && r.shown && r.ready && /NEIGHBOURHOOD WATCH three of the crew down/.test(r.caption) && r.inside && r.spill.length === 0,
    `${label}: WASTED shows the picture and caption inside the view (${Math.round(r.s.left)},${Math.round(r.s.top)} ${Math.round(r.s.w)}×${Math.round(r.s.h)}: "${r.caption}"${r.spill.length ? `; spills: ${r.spill.join(', ')}` : ''})`,
  );
  check(r.hits.length === 0, `${label}: the picture is clear of WASTED and the controls${r.hits.length ? ` (covers ${r.hits.join(', ')})` : ''}`);
  await page.screenshot({ path: path.join(opt.out, `${label}-moment.png`), timeout: 120000 });
  await page.evaluate(() => {
    window.__shareMode = 'ok';
    window.__shared = null;
    navigator.canShare = () => true;
    navigator.share = async (data) => {
      window.__shared = { files: data.files.map((f) => ({ name: f.name, type: f.type, size: f.size })), text: data.text };
      if (window.__shareMode === 'deny') throw new DOMException('Not allowed', 'NotAllowedError');
    };
  });
  const share = async (mode) => {
    await page.evaluate((m) => {
      window.__shareMode = m;
      document.querySelector('#wasted .moment-share span').textContent = 'SHARE';
    }, mode);
    await page.click('#wasted .moment-share', { timeout: 30000 });
    await page.waitForFunction(() => document.querySelector('#wasted .moment-share span').textContent !== 'SHARE', null, { timeout: 30000 });
    return page.evaluate(() => ({ said: document.querySelector('#wasted .moment-share span').textContent, shared: window.__shared }));
  };
  const ok = await share('ok');
  const f = ok.shared?.files ?? [];
  check(
    ok.said === 'SHARED' && f.length === 1 && f[0].type === 'image/jpeg' && /^curbside-neighbourhood-watch-.*\.jpg$/.test(f[0].name) && f[0].size > 5000 && ok.shared.text.startsWith('NEIGHBOURHOOD WATCH'),
    `${label}: SHARE sends the picture as a JPEG (${f.map((x) => `${x.name} ${Math.round(x.size / 1024)} KB`).join(', ') || 'nothing'})`,
  );
  check((await share('deny')).said === 'SAVED', `${label}: a refused share saves the picture instead`);
  const gone = await page.evaluate(() => {
    const u = window.__ub;
    u.testTools.timeScale = 1;
    u.fastForward(5);
    return { alive: u.player.alive, picture: u.moment.picture !== null, card: !document.querySelector('#wasted .moment').hidden };
  });
  check(gone.alive && !gone.picture && !gone.card, `${label}: the respawn lets the picture go (${JSON.stringify(gone)})`);
}

let server = null;
/** The profiles, slowest first, as --only names. */
const PROFILE_NAMES = ['desktop', '852x393', '852x340', 'pwa'];

/** --jobs N: build once, then run each profile as a child run, N at a time; each one's output is printed when it ends. */
async function runParallel(jobs) {
  if (opt.build) await run('npx', ['vite', 'build']);
  const queue = PROFILE_NAMES.map((name, i) => ({ name, port: Number(opt.port) + i }));
  const results = [];
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const t0 = Date.now();
      const argv = [process.argv[1], '--only', job.name, '--no-build', '--port', String(job.port), '--out', path.join(opt.out, job.name), '--scale', String(SCALE)];
      const out = [];
      const code = await new Promise((resolve) => {
        const p = spawn(process.execPath, argv, { env: process.env });
        p.stdout.on('data', (d) => out.push(d));
        p.stderr.on('data', (d) => out.push(d));
        p.on('exit', (c) => resolve(c ?? 1));
      });
      // Keep the checks and the summary; Chromium's stderr chatter goes.
      const text = Buffer.concat(out).toString().split('\n').filter((l) => !l.startsWith('[pid=')).join('\n');
      console.log(`\n=== ${job.name} (${seconds(t0)}) ===\n${text.trim()}`);
      results.push({ name: job.name, ok: code === 0 });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, PROFILE_NAMES.length)) }, worker));
  const failed = results.filter((r) => !r.ok).map((r) => r.name);
  console.log(failed.length ? `\nSMOKE FAILED: ${failed.join(', ')} (${seconds(started)})` : `\nSMOKE OK, all profiles (${seconds(started)})`);
  process.exit(failed.length ? 1 : 0);
}
if (Number(opt.jobs) > 1 && !opt.only) await runParallel(Number(opt.jobs));

let browser = null;
try {
  if (opt.build) await run('npx', ['vite', 'build']);
  // Its own process group: npx runs vite preview as a grandchild, which killing npx alone leaves serving.
  server = spawn('npx', ['vite', 'preview', '--port', String(opt.port), '--strictPort'], { env, stdio: 'ignore', detached: process.platform !== 'win32' });
  process.on('exit', stopServer);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));
  await waitForServer(URL);
  browser = await launch();
  const { devices } = await playwright();
  const iphone = devices['iPhone 15 Pro landscape'];

  const profiles = [
    ['desktop-1280x720', { viewport: { width: 1280, height: 720 } }],
    ['iphone-852x393', { ...iphone, viewport: { width: 852, height: 393 } }, { testTools: true }],
    ['iphone-852x340', { ...iphone, viewport: { width: 852, height: 340 } }],
  ].filter(([label]) => !opt.only || label.includes(String(opt.only)));
  for (const [label, ctxOpt, saved] of profiles) {
    console.log(label);
    const t0 = Date.now();
    const ctx = await browser.newContext({ ...ctxOpt, serviceWorkers: 'block', acceptDownloads: true });
    const page = await ctx.newPage();
    const errors = watch(page, label);
    if (saved) await page.addInitScript((s) => localStorage.setItem('curbside.settings', JSON.stringify(s)), saved);
    try {
      await play(page, label, true, !!saved?.testTools);
      if (saved?.testTools) await bugReport(page, label);
      await stampCheck(page, label, false);
      await scannerCheck(page, label);
      // The phones: the Chaos Run's card and stars up too (stamps stay on there).
      if (label.startsWith('iphone')) await stampCheck(page, label, true);
      if (label.startsWith('iphone')) await chargeCheck(page, label);
      await observeCheck(page, label);
      if (label.startsWith('desktop')) await mapEditorCheck(page, label);
      await momentCheck(page, label);
      if (label.startsWith('desktop')) await crossingCheck(page, label);
      if (label.startsWith('desktop')) await ridgeCrossingCheck(page, label);
      // The phone with Test tools: the third map too (a page of its own: last).
      if (saved?.testTools) await northridgeCheck(page, label);
    } catch (e) {
      check(false, `${label}: ${e.message.split('\n')[0]}`);
    }
    check(errors.length === 0, `${label}: no page or console errors${errors.length ? `\n      ${errors.join('\n      ')}` : ''}`);
    await ctx.close();
    console.log(`  ${label} took ${seconds(t0)}`);
  }

  if (!opt.only || opt.only === 'pwa') await pwaCheck();
} catch (e) {
  failures.push(e.message);
  console.error(e);
} finally {
  await browser?.close();
  stopServer();
}

/** Stop vite preview: the whole process group (npx and the server it started). */
function stopServer() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  try {
    if (process.platform === 'win32') server.kill();
    else process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill();
  }
}

/** Installable, then offline once the service worker has precached: the cold open still plays, and the bridge crosses both ways. */
async function pwaCheck() {
  console.log('pwa');
  const t0 = Date.now();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = watch(page, 'pwa');
  await page.goto(URL, { timeout: 120000 });
  await page.waitForFunction(() => window.__ub, null, { timeout: 90000 });
  const cdp = await ctx.newCDPSession(page);
  const inst = await cdp.send('Page.getInstallabilityErrors');
  check(inst.installabilityErrors.length === 0, `pwa: installable${inst.installabilityErrors.length ? ` (${JSON.stringify(inst.installabilityErrors)})` : ''}`);
  // Wait for the service worker to finish precaching, then take the network away.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 60000 });
  await ctx.setOffline(true);
  try {
    await play(page, 'pwa-offline', false);
    // Every world offline: over the bridge to Low Key and back, then Northridge from the title, to Low Key and back.
    await crossingCheck(page, 'pwa-offline');
    await ridgeCrossingCheck(page, 'pwa-offline');
  } catch (e) {
    check(false, `pwa-offline: ${e.message.split('\n')[0]}`);
  }
  check(errors.length === 0, `pwa: no page or console errors${errors.length ? `\n      ${errors.join('\n      ')}` : ''}`);
  await ctx.close();
  console.log(`  pwa took ${seconds(t0)}`);
}

console.log(failures.length ? `\nSMOKE FAILED: ${failures.length} check(s) (${seconds(started)})` : `\nSMOKE OK (${seconds(started)}, canvas at ${SCALE}×)`);
process.exit(failures.length ? 1 : 0);
