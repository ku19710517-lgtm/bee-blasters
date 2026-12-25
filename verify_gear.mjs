// Gear system test: dropped items fall, can be collected, weapons change the
// shot, and the shield absorbs one hit instead of costing a life.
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
await page.waitForTimeout(1000);

const out = { errors: [] };
await page.evaluate(() => window.__bee.start());
await page.waitForTimeout(300);

// 1. an item FALLS down the screen (measure its y before/after)
out.fall = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.godMode(true);
  b.dropItem('spread', 640, 150);
  const y0 = b.gear().items;
  return { count: y0 };
});
out.fallY = await page.evaluate(async () => {
  const b = window.__bee;
  // read the item's y through a fresh probe
  const before = window.__beeProbeY ? window.__beeProbeY() : null;
  b.sim(0.5);
  return { before };
});
out.fallWorks = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.dropItem('spread', 640, 150);
  const y0 = b.itemY ? b.itemY() : null;
  b.sim(0.5);
  const y1 = b.itemY ? b.itemY() : null;
  return { y0, y1, fell: (y0 !== null && y1 !== null && y1 > y0) };
});

// 2. collecting a weapon sets it and shows in the HUD
out.weapon = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.dropItem('spread', b.player().x, b.player().y);   // straight onto the ship
  b.sim(0.05);
  const g = b.gear();
  const chip = document.getElementById('gearWeapon');
  return { weapon: g.weapon, weaponT: g.weaponT, chipText: chip.textContent,
           chipVisible: chip.classList.contains('on') };
});
out.weaponPicked = out.weapon.weapon === 'spread' && out.weapon.chipVisible;

// 3. each weapon fires a different number of bullets per shot
out.weaponShots = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  const res = {};
  const measure = (key) => {
    b.reset();
    if (key) b.giveWeapon(key); else b.giveWeapon(null);
    b.aimAt(640, 200);
    b.sim(0.5);                 // long enough for several fire ticks
    // the counter holds the bullets produced by the LAST shot
    return b.shot();
  };
  res.normal = measure(null);
  res.spread = measure('spread');
  res.shotgun = measure('shotgun');
  res.pierce = measure('pierce');
  return res;
});
out.weaponsDiffer = out.weaponShots.normal === 1 && out.weaponShots.spread === 3
                 && out.weaponShots.shotgun === 5 && out.weaponShots.pierce === 1;

// 3b. the piercing bullet really passes through several bees
out.pierceWorks = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.giveWeapon('pierce');
  b.aimAt(640, 200);
  b.sim(0.6);
  // count how many bees a single piercing shot can reach: fire straight up
  // through the formation and see the kill count
  const before = b.bees;
  b.sim(1.5);
  return { beesBefore: before, beesAfter: b.bees };
});

// 4. RAPID actually fires faster (more shots in the same time)
out.rapidRate = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.aimAt(640, 200);
  b.sim(1.0);
  const normalShots = b.shotsFired();
  b.giveWeapon('rapid');
  b.sim(1.0);
  const rapidShots = b.shotsFired() - normalShots;
  return { normalShots, rapidShots };
});

// 5. the weapon expires back to normal.
//    Note: picking up another weapon mid-run RESETS the timer, so this test
//    controls the timer directly and clears any stray drops.
out.expiry = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.giveWeapon('rapid');
  const before = b.gear().weapon;
  b.setWeaponTime(0.5);
  b.clearItems();
  b.sim(0.2);
  const mid = b.gear();
  b.clearItems();
  b.sim(0.6);
  const after = b.gear();
  return { before, midWeapon: mid.weapon, midT: mid.weaponT, afterWeapon: after.weapon };
});
out.weaponExpires = out.expiry.before === 'rapid' && out.expiry.midWeapon === 'rapid'
                 && out.expiry.afterWeapon === null;

// 5b. the weapon timer counts down in real time
out.countdown = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.giveWeapon('rapid');
  b.clearItems();
  const t0 = b.gear().weaponT;
  b.clearItems();
  b.sim(2);
  const t1 = b.gear().weaponT;
  b.clearItems();
  return { t0, t1, decreased: t1 < t0 };
});

// 6. THE SHIELD: it must absorb a hit and NOT cost a life
out.shield = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.setLives(3);
  b.giveShield(2);
  const g0 = b.gear();
  const r1 = b.hurt();                 // shield eats it
  const r2 = b.hurt();                 // second shield eats it
  const r3 = b.hurt();                 // now a life is lost
  return { shieldsBefore: g0.shields, afterFirst: r1, afterSecond: r2, afterThird: r3 };
});
out.shieldWorks = out.shield.afterFirst.lives === 3 && out.shield.afterFirst.shields === 1
               && out.shield.afterSecond.lives === 3 && out.shield.afterSecond.shields === 0
               && out.shield.afterThird.lives === 2 && out.shield.afterThird.shields === 0;

// 7. shield visual: the aura must actually be drawn
await page.evaluate(() => { const b = window.__bee; b.reset(); b.giveShield(2); b.aimAt(640,300); b.sim(0.3); });
await page.waitForTimeout(200);
await page.screenshot({ path: DIR + '/bee_gear.png' });

// 8. the gear chips must not overlap the HUD cards
out.gearLayout = await page.evaluate(() => {
  const gw = document.getElementById('gear').getBoundingClientRect();
  const cards = ['scoreCard','waveCard','bestCard','lifeCard'].map(id => {
    const r = document.getElementById(id).getBoundingClientRect();
    return { id, x: r.x, right: r.right, y: r.y, bottom: r.bottom };
  });
  const overlaps = [];
  for (const c of cards){
    if (gw.x < c.right && c.x < gw.right && gw.y < c.bottom && c.y < gw.bottom) overlaps.push(c.id);
  }
  return { gear: {x: gw.x, right: gw.right, y: gw.y, bottom: gw.bottom}, overlaps,
           inViewport: gw.x >= 0 && gw.right <= innerWidth };
});

// 9. a kill actually drops something (probability path) - use the cumulative counter
out.dropRate = await page.evaluate(() => {
  const b = window.__bee;
  b.reset();
  b.godMode(true);
  for (let i = 0; i < 60; i++){
    b.killBee();
    b.sim(0.03);
  }
  return { kills: 60, drops: b.drops() };
});

// 10. all 6 item types can be spawned and collected
out.allTypes = await page.evaluate(() => {
  const b = window.__bee;
  const res = {};
  for (const key of ['spread','rapid','pierce','shotgun','shield','life']){
    b.reset();
    b.dropItem(key, b.player().x, b.player().y);
    b.sim(0.05);
    const g = b.gear();
    if (key === 'shield') res[key] = g.shields === 1;
    else if (key === 'life') res[key] = b.hearts().lives === 4;
    else res[key] = g.weapon === key;
  }
  return res;
});
out.allTypesOk = Object.values(out.allTypes).every(Boolean);

out.errors = errors.slice(0, 8);
console.log(JSON.stringify(out, null, 1));
await browser.close();
