// لقطات معاينة الردهة لكل شخصية (12 صورة) — تشتغل بعد game_test بنفس كروم SwiftShader
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = process.env.DEMO_ROOT || process.cwd();
const BASE = process.env.DEMO_URL || 'http://127.0.0.1:8123/';
const SHOTS = path.join(ROOT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
function chromePath() {
  for (const p of ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium-browser', '/usr/bin/chromium', '/opt/google/chrome/chrome']) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Chrome not found');
}
const ids = (process.env.CHAR_IDS || 'naruto,itachi,luffy,zoro,gojo,sukuna,goku,vegeta,tanjiro,sanji,anya,rimuru').split(',');
const browser = await puppeteer.launch({
  executablePath: chromePath(), headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--use-gl=angle',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl',
    '--autoplay-policy=no-user-gesture-required']
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(BASE, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction('window.__game && window.__game.loaded === true', { timeout: 240000 });
  await sleep(600);
  for (const id of ids) {
    try {
      await page.evaluate((cid) => { const c = document.querySelector('#cards .card[data-id="' + cid + '"]'); if (c) c.click(); }, id);
    } catch (e) { console.log('preview err', id, e.message); }
    await sleep(650);
    const file = path.join(SHOTS, 'char_' + id + '.jpg');
    await page.screenshot({ path: file, type: 'jpeg', quality: 86 });
    console.log('CHARSHOT', id, fs.statSync(file).size);
  }
  const errs = await page.evaluate(() => window.__game.errors || []);
  console.log('gameErrors', JSON.stringify(errs));
} finally {
  await browser.close();
}
