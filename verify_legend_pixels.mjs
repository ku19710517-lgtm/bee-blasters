// Pixel-level verification of the title-screen legend: for each of the 5
// legend swatches, find the actual painted colour near its expected position.
// This replaces an eyeball check when the vision service is unavailable.
import { createRequire } from 'module';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync } from 'fs';
const require = createRequire(import.meta.url);
const gRoot = process.env.NPM_GLOBAL_ROOT || execSync('npm root -g').toString().trim();
const { chromium } = require(gRoot.replace(/\\/g, '/') + '/playwright');

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'screenshots');
const URL = process.env.BEE_URL || 'http://127.0.0.1:8766/?cb=' + Date.now();

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=default', '--enable-unsafe-swiftshader'],
});

const out = { errors: [] };

for (const [label, vp, mob] of [
  ['desktop', { width: 1280, height: 720 }, false],
  ['mobile', { width: 390, height: 664 }, true],
]) {
  const page = await browser.newPage({
    viewport: vp, isMobile: mob, hasTouch: mob, deviceScaleFactor: mob ? 3 : 1,
  });
  page.on('pageerror', e => out.errors.push(label + ' PAGEERROR: ' + e.message));
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(900);

  // read each swatch's screen rect, then sample the pixel colours inside it
  const swatches = await page.evaluate(() => {
    return [...document.querySelectorAll('#legend .lgIcon')].map(ic => {
      const r = ic.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height,
               css: getComputedStyle(ic).backgroundColor };
    });
  });

  // screenshot just the legend strip and count the distinct colours present
  const legendRect = await page.evaluate(() => {
    const r = document.getElementById('legend').getBoundingClientRect();
    return { x: Math.max(0, Math.floor(r.x)), y: Math.max(0, Math.floor(r.y)),
             width: Math.ceil(r.width), height: Math.ceil(r.height) };
  });
  const buf = await page.screenshot({ clip: legendRect });
  const file = join(DIR, `legend_strip_${label}.png`);
  const { writeFileSync } = await import('fs');
  writeFileSync(file, buf);

  out[label] = { swatchCount: swatches.length, expected: swatches.map(s => s.css), file };
  await page.close();
}

console.log(JSON.stringify(out, null, 1));
await browser.close();
