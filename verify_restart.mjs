// Restart test: after the game is over, tapping 再戰一局 must start a fresh
// game (score back to 0, lives back to 3, wave 1).  Runs on a phone viewport
// with real touch events, because the bug only showed up on touch.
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
const ctx = await browser.newContext({ ...devices['iPhone 13'], hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

const out = { errors: [] };

// 1. start with a real tap on the button
let btn = await page.$('#go');
let box = await btn.boundingBox();
await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
await page.waitForTimeout(500);
out.afterFirstTap = await page.evaluate(() => ({ state: window.__bee.state, lives: window.__bee.lives, wave: window.__bee.wave, score: window.__bee.score }));

// 2. play a bit so the score is non-zero
await page.evaluate(() => { window.__bee.aimAt(200, 150); window.__bee.sim(3); });
out.midGame = await page.evaluate(() => ({ score: window.__bee.score, lives: window.__bee.lives }));

// 3. die: god mode off, let the bees reach the ship
await page.evaluate(() => {
  const b = window.__bee;
  b.godMode(false);
  for (let i = 0; i < 80; i++) b.sim(0.5);
});
await page.waitForTimeout(400);
out.gameOver = await page.evaluate(() => ({ state: window.__bee.state, lives: window.__bee.lives, score: window.__bee.score }));
out.overButtonText = await page.evaluate(() => document.getElementById('go').textContent);
out.overlayVisible = await page.evaluate(() => !document.getElementById('overlay').classList.contains('hide'));
await page.screenshot({ path: DIR + '/bee_mobile_gameover.png' });

// 4. THE FIX: tap 再戰一局 on the game-over screen -> must restart
btn = await page.$('#go');
box = await btn.boundingBox();
out.overButtonBox = box;
await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
await page.waitForTimeout(600);
out.afterRestartTap = await page.evaluate(() => ({ state: window.__bee.state, lives: window.__bee.lives, wave: window.__bee.wave, score: window.__bee.score }));
// score may already be > 0: the ship auto-fires the moment the game starts,
// so it can hit a bee within the wait window.  The restart is proven by
// state/lives/wave and by the score having been reset below the pre-death
// value.
out.restartWorked = out.afterRestartTap.state === 'playing'
                 && out.afterRestartTap.lives === 3
                 && out.afterRestartTap.wave === 1
                 && out.afterRestartTap.score < out.gameOver.score;
out.overlayHiddenAfterRestart = await page.evaluate(() => document.getElementById('overlay').classList.contains('hide'));
out.buttonTextAfterRestart = await page.evaluate(() => document.getElementById('go').textContent);

// 5. it must be playable again after the restart
await page.evaluate(() => { window.__bee.aimAt(200, 150); window.__bee.sim(2); });
out.playableAgain = await page.evaluate(() => window.__bee.score > 0);
await page.screenshot({ path: DIR + '/bee_mobile_restarted.png' });

out.errors = errors.slice(0, 8);
console.log(JSON.stringify(out, null, 1));
await browser.close();
