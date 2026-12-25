// Headless verification for 小蜜蜂出擊 (BEE BLASTERS).
// Proves the game actually works: score rises when you shoot a bee,
// lives drop when a bee hits you, waves advance.  Also grabs screenshots.
import { createRequire } from 'module';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
const require = createRequire(import.meta.url);
const gRoot = process.env.NPM_GLOBAL_ROOT || execSync('npm root -g').toString().trim();
const { chromium } = require(gRoot.replace(/\\/g, '/') + '/playwright');

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'screenshots');
const URL = 'http://127.0.0.1:8766/?cb=' + Date.now();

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

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

const out = { errors: [] };

// 1. title screen
out.titleReady = await page.evaluate(() => !!window.__bee && window.__bee.ready);
out.titleBees = await page.evaluate(() => window.__bee.bees);
await page.screenshot({ path: DIR + '/bee_title.png' });

// 2. start the game
await page.evaluate(() => window.__bee.start());
await page.waitForTimeout(600);
out.afterStart = await page.evaluate(() => ({ state: window.__bee.state, wave: window.__bee.wave, lives: window.__bee.lives }));

// 3. GAMEPLAY screenshot FIRST, while the game is still alive and the
//    player cannot die yet.  A screenshot of the game-over overlay would
//    prove nothing about the sprites.
await page.evaluate(() => {
  const b = window.__bee;
  b.godMode(true);
  b.forceDive();
  b.aimAt(620, 170);
  b.sim(1.4);
});
await page.waitForTimeout(400);
await page.screenshot({ path: DIR + '/bee_gameplay.png' });
out.gameplayShot = await page.evaluate(() => ({
  state: window.__bee.state, bees: window.__bee.bees,
  bullets: window.__bee.bullets(), ebullets: window.__bee.ebullets(),
  blasts: window.__bee.blasts(), score: window.__bee.score,
}));

// 4. aim at a bee and let auto-fire run -> score must rise
const shot = await page.evaluate(() => {
  const b = window.__bee;
  const before = b.score;
  b.aimAt(640, 200);
  b.sim(3);
  return { before, after: b.score, bullets: b.bullets(), bees: b.bees };
});
out.shooting = shot;

// 5. wave advance: wipe the wave through the real dead-flag path
const waveAdv = await page.evaluate(() => {
  const b = window.__bee;
  const w0 = b.wave, beesBefore = b.bees;
  b.clearWave();
  b.sim(2.8);
  return { waveBefore: w0, waveAfter: b.wave, beesBefore, beesAfter: b.bees, score: b.score };
});
out.waveAdvance = waveAdv;

// 6. the player MUST be able to die: turn off invulnerability and let a
//    bee reach the ship.
const death = await page.evaluate(() => {
  const b = window.__bee;
  b.godMode(false);
  const livesBefore = b.lives;
  for (let i = 0; i < 60; i++) b.sim(0.5);   // up to 30 s of real play
  return { livesBefore, livesAfter: b.lives, state: b.state, score: b.score };
});
out.death = death;
await page.screenshot({ path: DIR + '/bee_gameover.png' });

// 7. pixel check: is anything actually drawn?
const px = await page.evaluate(() => {
  const cv = document.getElementById('game');
  const t = document.createElement('canvas');
  t.width = cv.width; t.height = cv.height;
  const g = t.getContext('2d');
  g.drawImage(cv, 0, 0);
  const d = g.getImageData(0, 0, t.width, t.height).data;
  let sum = 0, n = 0, yellow = 0;
  for (let i = 0; i < d.length; i += 4 * 37) {   // sample every 37th pixel
    const L = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    sum += L; n++;
    if (d[i] > 180 && d[i + 1] > 130 && d[i + 2] < 110) yellow++;  // bee yellow
  }
  return { meanLum: +(sum / n).toFixed(1), beeYellowPx: yellow, sampled: n };
});
out.pixels = px;

out.errors = errors.slice(0, 8);
console.log(JSON.stringify(out, null, 1));
await browser.close();
