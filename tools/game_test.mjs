// اختبار حقيقي بالمتصفح (puppeteer-core + Chrome في GitHub Actions):
// ردهة ١٢ شخصية + اختيار الفرق + غرفة انتظار ٣ ضد ٣ + الحلبة + لمس/كيبورد + FPS + لقطات
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = process.env.DEMO_ROOT || process.cwd();
const BASE = process.env.DEMO_URL || 'http://127.0.0.1:8123/';
const SHOTS = path.join(ROOT, 'shots');
const REPORT = path.join(ROOT, 'test_report.json');
const SUMMARY = path.join(ROOT, 'test_summary.json');

function chromePath() {
  for (const p of ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium-browser', '/usr/bin/chromium', '/opt/google/chrome/chrome']) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Chrome not found');
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  console.log((ok ? 'PASS' : 'FAIL'), name, detail === undefined ? '' : '— ' + detail);
}

async function rectOf(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, left: r.left, top: r.top };
  }, selector);
}
async function clickSel(page, selector) {
  const r = await rectOf(page, selector);
  if (!r) throw new Error('missing selector ' + selector);
  await page.mouse.move(r.x, r.y);
  await page.mouse.down();
  await sleep(50);
  await page.mouse.up();
  await sleep(180);
}
async function shot(page, name, list) {
  const file = path.join(SHOTS, name + '.jpg');
  await page.screenshot({ path: file, type: 'jpeg', quality: 86 });
  list.push({ name, file: 'shots/' + name + '.jpg', size: fs.statSync(file).size });
  console.log('SHOT', name, fs.statSync(file).size);
}

fs.mkdirSync(SHOTS, { recursive: true });
const report = {
  when: new Date().toISOString(), url: BASE, viewport: '844x390 @2x landscape (mobile touch)',
  checks, shots: [], consoleErrors: [], pageErrors: [], requestFailed: []
};
const shots = report.shots;

const browser = await puppeteer.launch({
  executablePath: chromePath(),
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--use-gl=angle',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl',
    '--autoplay-policy=no-user-gesture-required']
});
report.browser = await browser.version();

let failed = 0;
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page.on('console', m => { if (m.type() === 'error') report.consoleErrors.push(m.text()); });
  page.on('pageerror', e => report.pageErrors.push(e.message));
  page.on('requestfailed', r => report.requestFailed.push(r.url() + ' ' + (r.failure() && r.failure().errorText)));

  const t0 = Date.now();
  await page.goto(BASE, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction('window.__game && window.__game.loaded === true', { timeout: 240000 });
  const loadWall = Date.now() - t0;
  const loadMs = await page.evaluate(() => window.__game.loadMs);
  report.loadMs = loadMs; report.loadWallMs = loadWall;
  check('loaded', true, 'loadMs=' + loadMs + ' wallMs=' + loadWall);

  await sleep(900);
  await shot(page, '01_lobby', shots);

  const roster = await page.evaluate(() => window.__game.roster);
  report.roster = roster;
  check('roster-12', roster.length === 12, 'count=' + roster.length);
  check('roster-all-loaded', roster.every(r => r.ok), roster.filter(r => !r.ok).map(r => r.id + ':' + r.err).join(' | ') || 'all ok');
  check('roster-thumbs', roster.every(r => r.thumb), roster.filter(r => !r.thumb).map(r => r.id).join(',') || 'all thumbs');
  const must = ['ناروتو', 'إيتاتشي', 'لوفي', 'زورو', 'غوجو', 'سوكونا', 'غوكو', 'فيجيتا'];
  const names = roster.map(r => r.ar);
  check('roster-required-8', must.every(m => names.includes(m)), must.filter(m => !names.includes(m)).join(',') || 'all present');
  const cardCount = await page.evaluate(() => document.querySelectorAll('#cards .card').length);
  const imgOk = await page.evaluate(() => Array.from(document.querySelectorAll('#cards .card img')).filter(i => i.src && i.src.startsWith('data:image')).length);
  check('lobby-cards-dom', cardCount === 12 && imgOk === 12, 'cards=' + cardCount + ' dataURLimgs=' + imgOk);

  await clickSel(page, '#cards .card[data-id="gojo"]');
  let line = await page.evaluate(() => window.__game.lineup);
  let hero = await page.evaluate(() => document.getElementById('heroName').textContent);
  check('assign-slot0-gojo', line[0][0] === 'gojo' && hero.includes('غوجو'), JSON.stringify(line) + ' hero=' + hero);
  await sleep(600);
  await shot(page, '02_lobby_gojo', shots);
  report.lineupAfterAssign1 = line;

  await clickSel(page, '.slot[data-slot="4"]');
  const act = await page.evaluate(() => window.__game.activeSlot);
  await clickSel(page, '#cards .card[data-id="sukuna"]');
  line = await page.evaluate(() => window.__game.lineup);
  check('assign-opponent-sukuna', act === 4 && line[1][1] === 'sukuna', 'active=' + act + ' lineup=' + JSON.stringify(line));
  check('teams-3v3-distinct', new Set(line[0]).size === 3 && new Set(line[1]).size === 3 && line[0].length === 3 && line[1].length === 3, JSON.stringify(line));
  await sleep(400);
  await shot(page, '03_lobby_lineups', shots);

  await clickSel(page, '#startBtn');
  await page.waitForFunction('window.__game.state === "waiting"', { timeout: 5000 });
  await sleep(350);
  await shot(page, '04_waiting_progress', shots);
  const partial = await page.evaluate(() => document.querySelectorAll('.wrow').length);
  check('waiting-dom-6rows', partial === 6, 'rows=' + partial);
  await page.waitForFunction('document.querySelectorAll(".wrow.ready").length === 6', { timeout: 20000 });
  await sleep(120);
  await shot(page, '05_waiting_full', shots);
  const wtext = await page.evaluate(() => document.getElementById('waitTitle').textContent);
  check('waiting-full-6of6', wtext.includes('٦/٦'), wtext);

  await page.waitForFunction('window.__game.state === "arena"', { timeout: 45000 });
  await sleep(500);
  await shot(page, '06_arena_countdown', shots);
  const arenaT0 = Date.now();
  await page.waitForFunction('window.__game.state === "arena" && window.__game.status.countdown <= 0', { timeout: 30000 });
  report.countdownMs = Date.now() - arenaT0;
  await sleep(400);
  await shot(page, '07_arena_start', shots);

  let st = await page.evaluate(() => window.__game.status);
  check('arena-spawn-3v3', st.fighters.length === 6 && st.fighters.filter(f => f.team === 0).length === 3 && st.fighters.filter(f => f.team === 1).length === 3, JSON.stringify(st.fighters.map(f => f.id + '@' + f.team)));
  check('arena-player-char', st.player && st.player.id === (await page.evaluate(() => window.__game.lineup[0][0])), st.player && st.player.id);
  report.arenaStart = st;

  const before = st.player;
  const jr = await rectOf(page, '#joy');
  await page.mouse.move(jr.x, jr.y - 10);
  await page.mouse.down();
  await page.mouse.move(jr.x, jr.y - 44, { steps: 4 });
  await sleep(950);
  await page.mouse.up();
  await sleep(250);
  st = await page.evaluate(() => window.__game.status);
  const moved = Math.hypot(st.player.x - before.x, st.player.z - before.z);
  check('joystick-moves-player', moved > 0.7, 'moved=' + moved.toFixed(2));

  const kb0 = st.player;
  await page.keyboard.down('KeyD');
  await sleep(650);
  await page.keyboard.up('KeyD');
  await sleep(150);
  st = await page.evaluate(() => window.__game.status);
  const kbMoved = Math.hypot(st.player.x - kb0.x, st.player.z - kb0.z);
  check('keyboard-moves-player', kbMoved > 0.5, 'moved=' + kbMoved.toFixed(2));

  await page.evaluate(() => {
    window.__jumpMax = 0;
    window.__jumpWatch = setInterval(() => { try { const s = window.__game.status; if (s.player) window.__jumpMax = Math.max(window.__jumpMax, s.player.y); } catch (e) {} }, 16);
  });
  await clickSel(page, '#jumpBtn');
  await sleep(1300);
  const jmax = await page.evaluate(() => { clearInterval(window.__jumpWatch); return window.__jumpMax; });
  check('jump-works', jmax > 0.4, 'maxY=' + jmax.toFixed(2));

  const yaw0 = (await page.evaluate(() => window.__game.status)).camera.yaw;
  await page.mouse.move(430, 170);
  await page.mouse.down();
  await page.mouse.move(560, 170, { steps: 6 });
  await page.mouse.up();
  await sleep(350);
  const yaw1 = (await page.evaluate(() => window.__game.status)).camera.yaw;
  check('mouse-drag-aims', Math.abs(yaw1 - yaw0) > 0.3, 'yaw ' + yaw0.toFixed(2) + ' → ' + yaw1.toFixed(2));

  const sh0 = (await page.evaluate(() => window.__game.status)).shots;
  const fr = await rectOf(page, '#fireBtn');
  await page.mouse.move(fr.x, fr.y);
  await page.mouse.down();
  await sleep(1900);
  await page.mouse.up();
  await sleep(200);
  st = await page.evaluate(() => window.__game.status);
  check('fire-button-shoots', st.shots - sh0 >= 2, 'shots +' + (st.shots - sh0));
  await shot(page, '08_arena_play', shots);

  const bots0 = st.fighters.filter(f => !f.isPlayer).map(f => ({ id: f.id, team: f.team, x: f.x, z: f.z }));
  await sleep(2600);
  st = await page.evaluate(() => window.__game.status);
  const bots1 = st.fighters.filter(f => !f.isPlayer).map(f => ({ id: f.id, team: f.team, x: f.x, z: f.z }));
  let movedBots = 0;
  for (const b0 of bots0) {
    const b1 = bots1.find(b => b.id === b0.id && b.team === b0.team);
    if (b1 && Math.hypot(b1.x - b0.x, b1.z - b0.z) > 0.4) movedBots++;
  }
  check('bots-move', movedBots >= 2, 'movedBots=' + movedBots + '/6');

  try {
    await page.waitForFunction('(() => { const s = window.__game.status; return s.scores && (s.scores[0] + s.scores[1] >= 2 || s.time > 16); })()', { timeout: 32000 });
  } catch (e) {}
  await sleep(4200);
  st = await page.evaluate(() => window.__game.status);
  report.fight = {
    scores: st.scores, time: st.time, shots: st.shots, hits: st.hits, kills: st.kills,
    fps: st.fps, render: st.render, fighters: st.fighters.map(f => ({ id: f.id, team: f.team, hp: f.hp, alive: f.alive, state: f.state, x: f.x, z: f.z }))
  };
  check('combat-happens', st.shots >= 10 && (st.scores[0] + st.scores[1] >= 1 || st.hits >= 1), 'shots=' + st.shots + ' hits=' + st.hits + ' score=' + JSON.stringify(st.scores));
  check('bots-shoot-or-hit', st.shots >= 8, 'shots=' + st.shots);
  check('fps-measured', st.fps.avg >= 5, 'avg=' + st.fps.avg.toFixed(1) + ' fps (swiftshader software)');
  await shot(page, '09_arena_fight', shots);

  await page.evaluate(() => window.__game.debug.killPlayer());
  await sleep(350);
  st = await page.evaluate(() => window.__game.status);
  check('player-dies', st.player.alive === false, 'alive=' + st.player.alive);
  await sleep(300);
  await shot(page, '10_respawn', shots);
  try {
    await page.waitForFunction('window.__game.status.player.alive === true && window.__game.status.player.hp === 100', { timeout: 15000 });
    check('player-respawns', true, 'hp=100');
  } catch (e) {
    const d = await page.evaluate(() => JSON.stringify({ player: window.__game.status.player, state: window.__game.state, scores: window.__game.status.scores, time: window.__game.status.time, ended: window.__game.status.ended }));
    check('player-respawns', false, 'timeout ' + d);
    throw e;
  }

  await page.evaluate(() => window.__game.api.endMatch(0));
  await sleep(500);
  let res = await page.evaluate(() => ({ hidden: document.getElementById('result').classList.contains('hidden'), title: document.getElementById('resTitle').textContent, score: document.getElementById('resScore').textContent, state: window.__game.state }));
  check('result-win-overlay', !res.hidden && res.title.includes('فزت'), JSON.stringify(res));
  await shot(page, '11_result_win', shots);

  await clickSel(page, '#againBtn');
  await page.waitForFunction('window.__game.state === "arena"', { timeout: 40000 });
  await page.waitForFunction('window.__game.status.countdown <= 0', { timeout: 20000 });
  await sleep(300);
  st = await page.evaluate(() => window.__game.status);
  check('rematch-starts', st.state === 'arena' && st.scores[0] === 0 && st.scores[1] === 0, 'scores=' + JSON.stringify(st.scores));
  await shot(page, '12_rematch', shots);

  await page.evaluate(() => window.__game.api.endMatch(1));
  await sleep(500);
  res = await page.evaluate(() => ({ hidden: document.getElementById('result').classList.contains('hidden'), title: document.getElementById('resTitle').textContent }));
  check('result-lose-overlay', !res.hidden && res.title.includes('خسرت'), JSON.stringify(res));
  await shot(page, '13_result_lose', shots);

  await clickSel(page, '#lobbyBtn');
  await sleep(700);
  const back = await page.evaluate(() => ({ state: window.__game.state, lobbyVisible: !document.getElementById('lobby').classList.contains('hidden') }));
  check('back-to-lobby', back.state === 'lobby' && back.lobbyVisible, JSON.stringify(back));
  await shot(page, '14_lobby_back', shots);

  const gerrs = await page.evaluate(() => window.__game.errors || []);
  report.gameErrors = gerrs;
  check('no-console-errors', report.consoleErrors.length === 0, report.consoleErrors.slice(0, 3).join(' | ') || 'clean');
  check('no-page-errors', report.pageErrors.length === 0, report.pageErrors.slice(0, 3).join(' | ') || 'clean');
  check('no-game-errors', gerrs.length === 0, gerrs.slice(0, 3).join(' | ') || 'clean');
  check('no-request-failed', report.requestFailed.length === 0, report.requestFailed.slice(0, 3).join(' | ') || 'clean');

  await page.close();
} catch (e) {
  check('test-crashed', false, e && e.stack || String(e));
} finally {
  try { await browser.close(); } catch (e) {}
}

failed = checks.filter(c => !c.ok).length;
report.summary = { total: checks.length, passed: checks.length - failed, failed };
report.ok = failed === 0;
fs.writeFileSync(REPORT, JSON.stringify(report, null, 1));
fs.writeFileSync(SUMMARY, JSON.stringify({
  ok: report.ok, passed: report.summary.passed, total: report.summary.total,
  loadMs: report.loadMs || null,
  fpsAvg: report.fight && report.fight.fps ? +report.fight.fps.avg.toFixed(1) : null,
  scores: report.fight ? report.fight.scores : null,
  render: report.fight ? report.fight.render : null,
  failedChecks: checks.filter(c => !c.ok).map(c => c.name + ': ' + c.detail)
}, null, 1));
console.log('SUMMARY', JSON.stringify(report.summary), 'fps=', report.fight && report.fight.fps && report.fight.fps.avg);
process.exit(failed ? 1 : 0);
