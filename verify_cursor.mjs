// Verify the mouse reticle: the OS pointer is hidden during play, so the
// game MUST draw its own.  This proves the reticle is rendered where the
// mouse is, and that the real pointer comes back on the menus.
import { createRequire } from 'module';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
const require = createRequire(import.meta.url);
const gRoot = process.env.NPM_GLOBAL_ROOT || execSync('npm root -g').toString().trim();
const { chromium } = require(gRoot.replace(/\\/g, '/') + '/playwright');

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'screenshots');
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

await page.route('**/game.js*', async route => {
  const resp = await route.fetch({ headers: { ...route.request().headers(), 'Cache-Control': 'no-cache' } });
  await route.fulfill({ response: resp, headers: { ...resp.headers(), 'Cache-Control': 'no-store' } });
});
await page.goto('http://127.0.0.1:8766/?cb=' + Date.now(), { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);

const out = { errors: [] };

// 1. TITLE screen: the real OS pointer must be back, otherwise the button
//    is unfindable.
out.title = await page.evaluate(() => ({
  reticle: window.__bee.reticle(),
  menu: document.body.classList.contains('menu'),
}));
await page.mouse.move(640, 300);
await page.waitForTimeout(200);
await page.screenshot({ path: DIR + '/bee_menu_cursor.png' });

// 2. PLAY: cursor hidden, game draws its own reticle at the mouse position.
await page.evaluate(() => window.__bee.start());
await page.mouse.move(820, 240);
await page.waitForTimeout(300);
out.play = await page.evaluate(() => ({
  reticle: window.__bee.reticle(),
  menu: document.body.classList.contains('menu'),
}));
await page.waitForTimeout(300);
await page.screenshot({ path: DIR + '/bee_reticle.png' });

// 3. Pixel proof: the reticle must be drawn AT the mouse position.
const px = await page.evaluate(() => {
  const cv = document.getElementById('game');
  const t = document.createElement('canvas');
  t.width = cv.width; t.height = cv.height;
  const g = t.getContext('2d');
  g.drawImage(cv, 0, 0);
  const dpr = cv.width / innerWidth;
  const bx = 820 * dpr, by = 240 * dpr;
  // sample a 70px box centred on the reticle and a box far away
  function sample(cx, cy, r){
    const d = g.getImageData(Math.max(0,cx-r), Math.max(0,cy-r), r*2, r*2).data;
    let sum=0,n=0, bright=0, yellow=0;
    for (let i=0;i<d.length;i+=4){
      const L=0.2126*d[i]+0.7152*d[i+1]+0.0722*d[i+2];
      sum+=L;n++;
      if (L>120) bright++;
      if (d[i]>200 && d[i+1]>170 && d[i+2]<140) yellow++;
    }
    return { mean:+(sum/n).toFixed(1), brightPx:bright, yellowPx:yellow };
  }
  return {
    atReticle: sample(bx, by, 35),
    farAway:  sample(bx-330, by, 35),
  };
});
out.pixels = px;

// 4. GAME OVER: pointer must return.
await page.evaluate(() => { const b=window.__bee; b.godMode(false); for(let i=0;i<60;i++) b.sim(0.5); });
await page.waitForTimeout(300);
out.over = await page.evaluate(() => ({
  state: window.__bee.state,
  reticle: window.__bee.reticle(),
}));
await page.screenshot({ path: DIR + '/bee_over_cursor.png' });

out.errors = errors.slice(0, 8);
console.log(JSON.stringify(out, null, 1));
await browser.close();
