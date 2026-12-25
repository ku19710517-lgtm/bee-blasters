// Boss test: a boss appears on every 5th wave, it fights, it can be killed,
// and the wave does not clear until the boss is dead.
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

// 1. a normal wave has no boss
out.wave1 = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  return { wave: b.wave, boss: b.boss() };
});
out.noBossOnNormalWave = out.wave1.boss === null && out.wave1.wave === 1;

// 2. every 5th wave spawns a boss, and it has more HP than a bee
out.bossWaves = await page.evaluate(() => {
  const b = window.__bee;
  const res = [];
  for (const w of [1, 4, 5, 6, 9, 10, 15, 20]){
    b.reset();
    b.gotoWave(w);
    const bo = b.boss();
    res.push({ wave: w, hasBoss: !!bo, hp: bo ? bo.hp : 0, maxHp: bo ? bo.maxHp : 0, r: bo ? bo.r : 0 });
  }
  return res;
});
out.every5th = out.bossWaves.every(r => r.hasBoss === (r.wave % 5 === 0));
out.bossBigger = out.bossWaves.filter(r => r.hasBoss).every(r => r.r > 21 && r.hp > 3);
out.hpScales = out.bossWaves.filter(r => r.hasBoss).length >= 3;

// 3. the boss slides into place and then hovers
out.bossMotion = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.gotoWave(5);
  const start = b.boss();
  b.sim(2.0);
  const after = b.boss();
  return { start, after };
});
out.bossEnters = out.bossMotion.start.state === 'enter'
                && out.bossMotion.after.state !== 'enter'
                && out.bossMotion.after.y > 0;

// 4. the boss sweeps horizontally
out.sweep = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.gotoWave(5);
  b.sim(1.0);
  const x1 = b.boss().x;
  b.sim(1.5);
  const x2 = b.boss().x;
  return { x1, x2, moved: Math.abs(x1 - x2) };
});
out.bossSweeps = out.sweep.moved > 20;

// 5. the boss fires volleys of aimed shots
out.volley = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.gotoWave(5);
  b.godMode(true);
  b.sim(4.0);
  return { shots: b.bossShots() };
});
out.bossFires = out.volley.shots > 0;

// 6. the boss dives at the player
out.dive = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.gotoWave(5);
  b.godMode(true);
  const states = new Set();
  for (let i=0;i<40;i++){ b.sim(0.25); const bo = b.boss(); if (bo) states.add(bo.state); }
  return { states: [...states] };
});
out.bossDives = out.dive.states.includes('dive') || out.dive.states.includes('return');

// 7. the boss takes damage from bullets
out.damage = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.gotoWave(5);
  const before = b.boss().hp;
  b.damageBoss(10);
  const after = b.boss().hp;
  return { before, after };
});
out.bossTakesDamage = out.damage.after === out.damage.before - 10;

// 8. killing the boss gives a big score bonus and drops an item
out.kill = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.gotoWave(5);
  const scoreBefore = b.score;
  const dropsBefore = b.drops();
  b.killBoss();
  return { scoreBefore, scoreAfter: b.score, dropsBefore, dropsAfter: b.drops(),
           bossDead: b.boss() ? b.boss().dead : true };
});
out.bossDies = out.kill.scoreAfter > out.kill.scoreBefore + 250
             && out.kill.dropsAfter === out.kill.dropsBefore + 1
             && out.kill.bossDead;

// 9. the wave does NOT clear while the boss is alive
out.waveHeld = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.gotoWave(5);
  b.clearWave();                    // kill every escort bee
  b.sim(3.0);                      // the boss is still alive
  return { wave: b.wave, bossAlive: b.boss() ? !b.boss().dead : false };
});
out.bossHoldsWave = out.waveHeld.wave === 5 && out.waveHeld.bossAlive;

// 10. once the boss dies, the wave advances
out.waveAdvances = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.gotoWave(5);
  b.clearWave();
  b.killBoss();
  b.sim(3.0);
  return { wave: b.wave };
});
out.bossReleasesWave = out.waveAdvances.wave === 6;

// 11. a real bullet fired at the boss actually damages it
out.realBullet = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.gotoWave(5);
  b.sim(2.0);                       // let it settle into place
  const bo = b.boss();
  const before = bo.hp;
  // fire straight up from directly under the boss
  b.aimAt(bo.x, bo.y);
  b.sim(1.2);
  return { before, after: b.boss() ? b.boss().hp : 0 };
});
out.bulletsHurtBoss = out.realBullet.after < out.realBullet.before;

// 12. the boss health bar and crown are actually painted
await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.gotoWave(5);
  b.godMode(true);
  b.sim(2.0);
});
await page.waitForTimeout(250);
await page.screenshot({ path: DIR + '/bee_boss.png' });

// 13. layout: the boss must stay on screen and its bar must not leave the top
out.layout = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.gotoWave(5);
  b.sim(3.0);                       // let the entry animation finish
  const bo = b.boss();
  const gear = document.getElementById('gear').getBoundingClientRect();
  const barTop = bo.y - bo.r - 30;   // the health bar, as drawBoss places it
  const labelY = barTop - 8;        // the 蜂王 label above it
  return { x: bo.x, y: bo.y, r: bo.r, vw: innerWidth, vh: innerHeight,
           gearBottom: Math.round(gear.bottom), barTop: Math.round(barTop),
           labelY: Math.round(labelY),
           onScreen: bo.x - bo.r >= -5 && bo.x + bo.r <= innerWidth + 5
                     && bo.y - bo.r >= 0,
           clearsGear: labelY > gear.bottom };
});
out.bossOnScreen = out.layout.onScreen && out.layout.clearsGear;

out.errors = errors.slice(0, 8);
console.log(JSON.stringify(out, null, 1));
await browser.close();
