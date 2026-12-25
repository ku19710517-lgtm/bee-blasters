// Mobile boss check: on a 390px phone the boss must fit on screen, its health
// bar must stay visible, and the title screen must still fit with the boss
// added to the legend.
import { createRequire } from 'module';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
const require = createRequire(import.meta.url);
const gRoot = process.env.NPM_GLOBAL_ROOT || execSync('npm root -g').toString().trim();
const { chromium } = require(gRoot.replace(/\\/g, '/') + '/playwright');

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'screenshots');
const URL = process.env.BEE_URL || 'http://127.0.0.1:8766/?cb=' + Date.now();

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({
  viewport: { width: 390, height: 664 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
});
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);

const out = { errors: [] };
await page.evaluate(() => window.__bee.start());
await page.waitForTimeout(250);

// the boss must fit inside a 390px wide screen.
// Only the hover phase is measured: the entry animation slides it in from
// above the top edge on purpose.
out.fit = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.gotoWave(5);
  b.godMode(true);
  b.sim(3.0);                       // let the entry animation finish
  const samples = [];
  for (let i=0;i<30;i++){
    b.sim(0.25);
    const bo = b.boss();
    if (bo && bo.state === 'hover') samples.push({ x:bo.x, y:bo.y, r:bo.r });
  }
  const minX = Math.min(...samples.map(s => s.x - s.r));
  const maxX = Math.max(...samples.map(s => s.x + s.r));
  const minY = Math.min(...samples.map(s => s.y - s.r));
  const maxY = Math.max(...samples.map(s => s.y + s.r));
  return { samples: samples.length, minX:Math.round(minX), maxX:Math.round(maxX),
           minY:Math.round(minY), maxY:Math.round(maxY), vw: innerWidth, vh: innerHeight,
           insideX: minX >= -2 && maxX <= innerWidth + 2,
           belowHud: minY > 40 };
});
out.bossFitsPhone = out.fit.insideX && out.fit.belowHud;

// the health bar sits above the boss - it must stay under the gear bar
out.bar = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.gotoWave(5);
  b.sim(3.0);
  const bo = b.boss();
  const R = bo.r;
  const barTop = bo.y - R - 30;
  const labelY = barTop - 8;
  const gear = document.getElementById('gear').getBoundingClientRect();
  return { barTop: Math.round(barTop), labelY: Math.round(labelY),
           gearBottom: Math.round(gear.bottom),
           barLeft: Math.round(bo.x - R), barRight: Math.round(bo.x + R), vw: innerWidth,
           onScreen: (bo.x - R) >= -2 && (bo.x + R) <= innerWidth + 2,
           clearsGear: labelY > gear.bottom };
});
out.barFits = out.bar.onScreen && out.bar.clearsGear;

// the title screen still fits with the 7th legend entry
out.title = await page.evaluate(() => {
  const lg = document.getElementById('legend').getBoundingClientRect();
  const card = document.querySelector('#overlay .card') || document.getElementById('overlay');
  const r = card.getBoundingClientRect();
  return { legendCount: document.querySelectorAll('#legend .lg').length,
           legendBottom: Math.round(lg.bottom), cardBottom: Math.round(r.bottom),
           vh: innerHeight, fits: r.bottom <= innerHeight + 1,
           scrollNeeded: card.scrollHeight > card.clientHeight };
});
out.titleFits = out.title.fits && !out.title.scrollNeeded && out.title.legendCount === 7;

// screenshot of the boss on a phone
await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.gotoWave(5);
  b.godMode(true);
  b.sim(2.2);
});
await page.waitForTimeout(250);
await page.screenshot({ path: DIR + '/bee_mobile_boss.png' });

out.errors = errors.slice(0, 8);
console.log(JSON.stringify(out, null, 1));
await browser.close();
