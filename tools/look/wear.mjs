// node wear.mjs <out.png> hour [height]: the cars round the start junction at set wear/damage levels (car wear checks).
import { createRequire } from 'module';
const pw = createRequire(import.meta.url)('playwright');
const [out, hour, height = "16"] = process.argv.slice(2);
const browser = await pw.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
await ctx.addInitScript(() => localStorage.setItem('curbside.settings', JSON.stringify({ testTools: true })));
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('ERR', String(e)));
await page.goto('http://localhost:5343/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__ub, null, { timeout: 180000 });
await page.evaluate(() => window.__ub.startGame());
await page.waitForFunction(() => window.__ub.look.props.loaded, null, { timeout: 180000 });
await page.evaluate(([h, ht]) => {
  const u = window.__ub;
  u.testTools.teleport(0, 0);
  u.testTools.setHour(h, 'x');
  u.look.time.speed = 0;
  u.rig.setHeights(ht, ht);
  u.fastForward(2);
  // Line the nearest cars up across the junction, clean to wrecked.
  const levels = [[0, 0], [0.3, 0], [0.6, 0], [1, 0], [0.2, 0.4], [0.2, 0.78]];
  const p = u.player.ped;
  const vs = u.vehicles.filter((v) => v.mesh.root.visible && v.archetype !== 'scooter').sort((a, b) => ((a.sim.x - p.x) ** 2 + (a.sim.z - p.z) ** 2) - ((b.sim.x - p.x) ** 2 + (b.sim.z - p.z) ** 2));
  vs.slice(0, levels.length).forEach((v, i) => {
    v.sim.x = v.prev.x = p.x - 5 + (i % 2) * -5; v.sim.z = v.prev.z = p.z - 12 + Math.floor(i / 2) * 8; v.sim.heading = v.prev.heading = 0; v.sim.vx = v.sim.vz = 0;
    v.ai = null;
    v.damage.health = v.damage.maxHealth * (1 - levels[i][1]);
    u.look.cars.restyle(v.mesh, v.archetype, v.paint);
  });
  u.fastForward(0.1);
  vs.slice(0, levels.length).forEach((v, i) => { v.mesh.wear = levels[i][0]; });
}, [Number(hour), Number(height)]);
await page.waitForTimeout(3000);
await page.screenshot({ path: out, timeout: 180000 });
await browser.close();
