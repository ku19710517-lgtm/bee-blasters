// Mobile viewport check: does the game look right and play right on a phone?
// Uses a real iPhone-sized viewport with touch enabled, drives the game with
// synthetic touch events, and captures a screenshot.
import { createRequire } from 'module';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
const require = createRequire(import.meta.url);
const gRoot = process.env.NPM_GLOBAL_ROOT || execSync('npm root -g').toString().trim();
const { chromium, devices } = require(gRoot.replace(/\\/g, '/') + '/playwright');

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'screenshots');
const URL = process.env.BEE_URL || 'http://127.0.0.1:8766/?cb=' + Date.now();

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'],
});
const ctx = await browser.newContext({
  ...devices['iPhone 13'],
  hasTouch: true,
  isMobile: true,
});
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

const out = { errors: [], url: URL };
const vp = page.viewportSize();
out.viewport = vp;

// 1. TITLE screen on a phone
await page.screenshot({ path: DIR + '/bee_mobile_title.png' });
out.titleReady = await page.evaluate(() => !!window.__bee && window.__bee.ready);

// 2. Tap the 開始出擊 button with a real touch
const btn = await page.$('#go');
const box = await btn.boundingBox();
out.buttonBox = box;
await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
await page.waitForTimeout(500);
out.afterTap = await page.evaluate(() => ({ state: window.__bee.state, lives: window.__bee.lives, wave: window.__bee.wave }));

// 3. THUMB MODE: drag a finger along the bottom third.  The ship must slide
//    sideways to follow the finger and must keep shooting.
await page.evaluate(() => { window.__bee.godMode(true); });
const start = await page.evaluate(() => ({ px: Math.round(window.__bee.player().x), score: window.__bee.score }));
// drag from x=60 to x=330 along the bottom (y = 560 of 664)
await page.touchscreen.tap(60, 560);
await page.waitForTimeout(150);
await page.evaluate(() => window.__bee.sim(0.4));
for (const x of [110, 170, 230, 290, 330]) {
  await page.touchscreen.tap(x, 560);
  await page.waitForTimeout(60);
  await page.evaluate(() => window.__bee.sim(0.25));
}
const end = await page.evaluate(() => ({ px: Math.round(window.__bee.player().x), score: window.__bee.score }));
out.thumbMode = {
  start, end,
  shipFollowedFinger: end.px > start.px + 40,
  stillShooting: end.score > start.score,
};

// 4. Gameplay screenshot on the phone (in thumb mode)
await page.evaluate(() => { window.__bee.forceDive(); window.__bee.sim(1.2); });
await page.waitForTimeout(300);
await page.screenshot({ path: DIR + '/bee_mobile_gameplay.png' });

// 5. Does the HUD fit?  Every top card must be inside the viewport.
const hud = await page.evaluate(() => {
  const ids = ['scoreCard','waveCard','bestCard','lifeCard'];
  return ids.map(id => {
    const r = document.getElementById(id).getBoundingClientRect();
    return { id, x: Math.round(r.x), right: Math.round(r.right), y: Math.round(r.y), bottom: Math.round(r.bottom) };
  });
});
out.hud = hud;
out.hudFits = hud.every(c => c.x >= 0 && c.right <= vp.width && c.y >= 0);
out.hudOverlaps = [];
for (let i = 0; i < hud.length; i++) for (let j = i + 1; j < hud.length; j++) {
  const a = hud[i], b = hud[j];
  if (a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom) out.hudOverlaps.push([a.id, b.id]);
}

// 6. Brightness of the phone canvas
const px = await page.evaluate(() => {
  const cv = document.getElementById('game');
  const t = document.createElement('canvas');
  t.width = cv.width; t.height = cv.height;
  const g = t.getContext('2d');
  g.drawImage(cv, 0, 0);
  const d = g.getImageData(0, 0, t.width, t.height).data;
  let sum = 0, n = 0, yellow = 0;
  for (let i = 0; i < d.length; i += 4 * 37) {
    const L = 0.2126*d[i] + 0.7152*d[i+1] + 0.0722*d[i+2];
    sum += L; n++;
    if (d[i] > 180 && d[i+1] > 130 && d[i+2] < 110) yellow++;
  }
  return { meanLum: +(sum/n).toFixed(1), beeYellowPx: yellow };
});
out.pixels = px;

// 7. Mouse path must be UNCHANGED: on a desktop the ship aims at the cursor.
out.mouseAimStillWorks = await page.evaluate(() => {
  const b = window.__bee;
  b.aimAt(200, 150);
  const before = b.score;
  b.sim(2.0);
  return { before, after: b.score, moved: b.score > before };
});

out.errors = errors.slice(0, 8);
console.log(JSON.stringify(out, null, 1));
await browser.close();
