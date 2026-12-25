// Spare-life pickup test: collecting it adds a life, the heart row grows,
// the cap holds, and the run survives one extra hit.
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
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));

await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);

const out = { errors: [] };
await page.evaluate(() => window.__bee.start());
await page.waitForTimeout(300);

// 1. the heart row starts at 3 and all three are alive
out.start = await page.evaluate(() => window.__bee.hearts());

// 2. picking up a life adds one life and grows the heart row
out.pickup = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  const before = b.hearts();
  b.dropItem('life', b.player().x, b.player().y);
  b.sim(0.05);
  const after = b.hearts();
  return { before, after };
});
out.lifeAdds = out.pickup.after.lives === out.pickup.before.lives + 1
             && out.pickup.after.count === out.pickup.before.count + 1
             && out.pickup.after.alive === out.pickup.after.count;

// 3. stacking three lives gives 6 lives and 6 hearts
out.stack = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  for (let i=0;i<3;i++){
    b.dropItem('life', b.player().x, b.player().y);
    b.sim(0.05);
  }
  return b.hearts();
});
out.stackingWorks = out.stack.lives === 6 && out.stack.count === 6 && out.stack.alive === 6;

// 4. the cap holds: more lives do not push past maxLives
out.cap = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  for (let i=0;i<8;i++){
    b.dropItem('life', b.player().x, b.player().y);
    b.sim(0.05);
  }
  const h = b.hearts();
  return { hearts: h, overCap: h.lives > 6, countBeyond6: h.count > 6 };
});
out.capHolds = !out.cap.overCap && !out.cap.countBeyond6 && out.cap.hearts.lives === 6;

// 5. at the cap the drop still pays points (never a dead pickup)
out.capBonus = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  for (let i=0;i<6;i++){ b.dropItem('life', b.player().x, b.player().y); b.sim(0.05); }
  const livesAtCap = b.hearts().lives;
  const scoreBefore = b.score;
  b.dropItem('life', b.player().x, b.player().y);
  b.sim(0.05);
  return { livesAtCap, scoreBefore, scoreAfter: b.score, livesAfter: b.hearts().lives };
});
out.capPays = out.capBonus.livesAtCap === 6 && out.capBonus.livesAfter === 6
            && out.capBonus.scoreAfter > out.capBonus.scoreBefore;

// 6. the extra life actually saves you: 6 lives -> 6 hits -> still alive
out.survives = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.giveLife(3);
  const results = [];
  for (let i=0;i<5;i++) results.push(b.hurt().lives);
  const sixth = b.hurt();
  return { sequence: results, afterSixth: sixth.lives, state: sixth.state };
});
out.extraLifeHelps = out.survives.afterSixth === 0 && out.survives.state === 'over';

// 7. the heart row must stay inside the life card and not push other HUD cards
out.layout = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.giveLife(3);          // 6 hearts
  const hearts = document.getElementById('hearts').getBoundingClientRect();
  const life = document.getElementById('lifeCard').getBoundingClientRect();
  const top = document.getElementById('top').getBoundingClientRect();
  const others = ['scoreCard','waveCard','bestCard'].map(id => {
    const r = document.getElementById(id).getBoundingClientRect();
    return { id, x:r.x, right:r.right, y:r.y, bottom:r.bottom };
  });
  const overlaps = others.filter(c =>
    hearts.x < c.right && c.x < hearts.right && hearts.y < c.bottom && c.y < hearts.bottom).map(c=>c.id);
  return { hearts: {x:Math.round(hearts.x), right:Math.round(hearts.right),
                     w:Math.round(hearts.width), h:Math.round(hearts.height)},
           lifeCardRight: Math.round(life.right), topRight: Math.round(top.right),
           vw: innerWidth, overlaps, insideCard: hearts.right <= life.right + 1 };
});
out.layoutOk = out.layout.overlaps.length === 0 && out.layout.insideCard
            && out.layout.hearts.right <= out.layout.vw;

// 8. visual: take a screenshot with 6 hearts and a live pickup on screen
await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.giveLife(3);
  b.dropItem('life', 640, 260);
  b.aimAt(640, 260);
  b.sim(0.35);
});
await page.waitForTimeout(250);
await page.screenshot({ path: DIR + '/bee_life.png' });

// 9. the legend must list every pickup plus the boss
out.legend = await page.evaluate(() => {
  const items = [...document.querySelectorAll('#legend .lg')];
  return { count: items.length,
           texts: items.map(i => i.textContent.trim()),
           hasLife: items.some(i => i.textContent.includes('額外生命')),
           hasBoss: items.some(i => i.textContent.includes('大魔王')) };
});
out.legendOk = out.legend.count === 7 && out.legend.hasLife && out.legend.hasBoss;

out.errors = errors.slice(0, 8);
console.log(JSON.stringify(out, null, 1));
await browser.close();
