// Mobile check for the spare-life pickup: the heart row must fit on a narrow
// screen and must not push the other HUD cards out of the viewport.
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

// hearts with 6 lives on a phone
out.mobile = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.giveLife(3);
  const hearts = document.getElementById('hearts').getBoundingClientRect();
  const life = document.getElementById('lifeCard').getBoundingClientRect();
  const top = document.getElementById('top').getBoundingClientRect();
  const cards = ['scoreCard','waveCard','bestCard','lifeCard'].map(id => {
    const r = document.getElementById(id).getBoundingClientRect();
    return { id, x:Math.round(r.x), right:Math.round(r.right), y:Math.round(r.y), bottom:Math.round(r.bottom) };
  });
  return {
    heartsBox: { x:Math.round(hearts.x), right:Math.round(hearts.right),
                 w:Math.round(hearts.width), h:Math.round(hearts.height) },
    lifeCard: { x:Math.round(life.x), right:Math.round(life.right), bottom:Math.round(life.bottom) },
    topRight: Math.round(top.right), vw: innerWidth,
    cards,
    inViewport: hearts.right <= innerWidth && hearts.x >= 0,
    insideCard: hearts.right <= life.right + 1,
    heartsState: b.hearts(),
  };
});

// the other cards must not be overlapped by the heart row
out.overlaps = await page.evaluate(() => {
  const hearts = document.getElementById('hearts').getBoundingClientRect();
  return ['scoreCard','waveCard','bestCard'].map(id => {
    const r = document.getElementById(id).getBoundingClientRect();
    const hit = hearts.x < r.right && r.x < hearts.right && hearts.y < r.bottom && r.y < hearts.bottom;
    return { id, hit };
  }).filter(x => x.hit);
});

// screenshot with 6 hearts + a life pickup falling
await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.giveLife(3);
  b.dropItem('life', 195, 240);
  b.aimAt(195, 240);
  b.sim(0.35);
});
await page.waitForTimeout(250);
await page.screenshot({ path: DIR + '/bee_mobile_life.png' });

// title screen on a phone must still fit with 6 legend entries
out.titleFits = await page.evaluate(() => {
  const lg = document.getElementById('legend').getBoundingClientRect();
  const card = document.querySelector('#overlay .card') || document.getElementById('overlay');
  const r = card.getBoundingClientRect();
  return { legendBottom: Math.round(lg.bottom), legendCount:
             document.querySelectorAll('#legend .lg').length,
           cardBottom: Math.round(r.bottom), vh: innerHeight,
           fits: r.bottom <= innerHeight + 1,
           scrollNeeded: card.scrollHeight > card.clientHeight };
});

out.errors = errors.slice(0, 8);
console.log(JSON.stringify(out, null, 1));
await browser.close();
