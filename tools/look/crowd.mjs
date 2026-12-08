// node crowd.mjs <out.png> x z hour [height]: a close look at a cluster of passers-by (crowd variety checks).
import { createRequire } from 'module';
const pw = createRequire(import.meta.url)('playwright');
const [out, x, z, hour, height = '7'] = process.argv.slice(2);
const browser = await pw.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
await ctx.addInitScript(() => localStorage.setItem('curbside.settings', JSON.stringify({ testTools: true })));
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('ERR', String(e)));
await page.goto('http://localhost:5343/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__ub, null, { timeout: 180000 });
await page.evaluate(() => window.__ub.startGame());
await page.waitForFunction(() => window.__ub.look.props.loaded, null, { timeout: 180000 });
await page.evaluate(([x, z, h, ht]) => {
  const u = window.__ub;
  u.testTools.teleport(x, z);
  u.testTools.setHour(h, 'x');
  u.look.time.speed = 0;
  u.rig.setHeights(ht, ht);
  u.fastForward(2);
  const p = u.player.ped;
  for (let i = 0; i < 16; i++) u.cityLife.addPed(p.x + ((i % 4) - 1.5) * 1.6 + 3, p.z + (Math.floor(i / 4) - 1.5) * 1.6, (i * 2.1) % 6.28);
  u.fastForward(0.3);
}, [Number(x), Number(z), Number(hour), Number(height)]);
await page.waitForTimeout(3000);
await page.screenshot({ path: out, timeout: 180000 });
await browser.close();
