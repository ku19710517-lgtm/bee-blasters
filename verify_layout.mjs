// Layout check for the gear system: the legend on the title screen, the gear
// chip row under the HUD, and the shield aura - on desktop AND on a phone.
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

const out = { errors: [] };

// ---------- DESKTOP ----------
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', m => { if (m.type() === 'error') out.errors.push('desktop: ' + m.text()); });
  page.on('pageerror', e => out.errors.push('desktop PAGEERROR: ' + e.message));
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);

  // legend must be visible and show all 5 items
  out.legend = await page.evaluate(() => {
    const lg = document.getElementById('legend');
    const r = lg.getBoundingClientRect();
    const items = [...lg.querySelectorAll('.lg')];
    const icons = items.map(i => {
      const ic = i.querySelector('.lgIcon');
      const cs = getComputedStyle(ic);
      return { bg: cs.backgroundColor, w: ic.getBoundingClientRect().width };
    });
    return {
      count: items.length,
      visible: r.height > 0 && r.width > 0,
      texts: items.map(i => i.textContent.trim()),
      icons,
      allIconsSized: icons.every(i => i.w >= 8),
      onScreen: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
    };
  });
  await page.screenshot({ path: DIR + '/bee_title_gear.png' });

  // the title screen must not overflow the viewport
  out.titleFits = await page.evaluate(() => {
    const card = document.querySelector('#overlay .card') || document.getElementById('overlay');
    const r = card.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight,
             fits: r.top >= -1 && r.bottom <= innerHeight + 1,
             scrollNeeded: card.scrollHeight > card.clientHeight };
  });

  // gear chips + shield aura while playing
  await page.evaluate(() => {
    const b = window.__bee;
    b.start();
    b.giveWeapon('spread');
    b.giveShield(2);
    b.aimAt(640, 300);
    b.sim(0.4);
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: DIR + '/bee_gear.png' });

  out.desktopGear = await page.evaluate(() => {
    const gw = document.getElementById('gear').getBoundingClientRect();
    const cards = ['scoreCard','waveCard','bestCard','lifeCard'].map(id => {
      const r = document.getElementById(id).getBoundingClientRect();
      return { id, x: r.x, right: r.right, y: r.y, bottom: r.bottom };
    });
    const overlaps = cards.filter(c =>
      gw.x < c.right && c.x < gw.right && gw.y < c.bottom && c.y < gw.bottom).map(c => c.id);
    const w = document.getElementById('gearWeapon');
    const s = document.getElementById('gearShields');
    return {
      overlaps,
      weaponChip: { text: w.textContent, on: w.classList.contains('on'),
                    color: getComputedStyle(w.querySelector('.gearIcon') || w).backgroundColor },
      shieldChip: { text: s.textContent, on: s.classList.contains('on') },
    };
  });
  await page.close();
}

// ---------- MOBILE ----------
{
  const page = await browser.newPage({
    viewport: { width: 390, height: 664 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });
  page.on('console', m => { if (m.type() === 'error') out.errors.push('mobile: ' + m.text()); });
  page.on('pageerror', e => out.errors.push('mobile PAGEERROR: ' + e.message));
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);

  out.mobileLegend = await page.evaluate(() => {
    const lg = document.getElementById('legend');
    const r = lg.getBoundingClientRect();
    const items = [...lg.querySelectorAll('.lg')];
    return {
      count: items.length,
      visible: r.height > 0,
      wrapped: items.length > 1 && items[1].getBoundingClientRect().top > items[0].getBoundingClientRect().top,
      onScreen: r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
      bottom: Math.round(r.bottom), vh: innerHeight,
    };
  });
  await page.screenshot({ path: DIR + '/bee_mobile_title_gear.png' });

  // mobile: title screen must still fit without scrolling
  out.mobileTitleFits = await page.evaluate(() => {
    const card = document.querySelector('#overlay .card') || document.getElementById('overlay');
    const r = card.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight,
             fits: r.top >= -1 && r.bottom <= innerHeight + 1,
             scrollNeeded: card.scrollHeight > card.clientHeight };
  });

  // mobile: gear row must sit under the HUD cards, not on top of them
  await page.evaluate(() => {
    const b = window.__bee;
    b.start();
    b.giveWeapon('shotgun');
    b.giveShield(1);
    b.aimAt(195, 300);
    b.sim(0.3);
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: DIR + '/bee_mobile_gear.png' });

  out.mobileGear = await page.evaluate(() => {
    const gw = document.getElementById('gear').getBoundingClientRect();
    const cards = ['scoreCard','waveCard','bestCard','lifeCard'].map(id => {
      const r = document.getElementById(id).getBoundingClientRect();
      return { id, x: r.x, right: r.right, y: r.y, bottom: r.bottom };
    });
    const overlaps = cards.filter(c =>
      gw.x < c.right && c.x < gw.right && gw.y < c.bottom && c.y < gw.bottom).map(c => c.id);
    return { gearY: Math.round(gw.y), gearBottom: Math.round(gw.bottom), overlaps,
             inViewport: gw.x >= 0 && gw.right <= innerWidth };
  });

  // mobile: can you still reach the restart button with a finger?
  await page.evaluate(() => {
    const b = window.__bee;
    b.reset();
    b.setLives(0);
    b.hurt();
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: DIR + '/bee_mobile_gameover_gear.png' });
  out.mobileRestart = await page.evaluate(async () => {
    const btn = document.getElementById('go');
    const r = btn.getBoundingClientRect();
    const before = window.__bee.gear ? 'n/a' : 'n/a';
    // real touch tap on the button
    const cx = r.x + r.width/2, cy = r.y + r.height/2;
    const opts = { bubbles: true, cancelable: true, clientX: cx, clientY: cy,
                   pointerType: 'touch', isPrimary: true, pointerId: 1 };
    btn.dispatchEvent(new PointerEvent('pointerdown', opts));
    btn.dispatchEvent(new PointerEvent('pointerup', opts));
    btn.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true,
      touches: [new Touch({ identifier: 1, target: btn, clientX: cx, clientY: cy })],
      changedTouches: [new Touch({ identifier: 1, target: btn, clientX: cx, clientY: cy })] }));
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: cx, clientY: cy }));
    await new Promise(r2 => setTimeout(r2, 300));
    const st = window.__bee.state;
    return { btnText: btn.textContent, rect: { x: Math.round(r.x), y: Math.round(r.y),
             w: Math.round(r.width), h: Math.round(r.height) }, state: st };
  });

  await page.close();
}

console.log(JSON.stringify(out, null, 1));
await browser.close();
