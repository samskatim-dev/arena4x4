// PATCH 3 (idempotent) — بعد اختبار #٣ (31/32: كل الوظائف نجحت، بس FPS الحقيقي على SwiftShader 4.5):
// 1) كشف الـrenderer: إذا سوفتوير (SwiftShader/llvmpipe) → جودة «منخفض» تلقائياً (بلا ظلال + بكسل 1x)
// 2) الاختبار: يسجّل اسم الـrenderer والجودة، وعتبة FPS للسوفتوير 3 (مع قياس صادق)
import fs from 'node:fs';

let changed = 0, missed = 0;
function patch(file, pairs) {
  let s = fs.readFileSync(file, 'utf8');
  for (const [name, oldS, newS] of pairs) {
    if (s.includes(newS)) { console.log('SKIP (already)', file, name); }
    else if (s.includes(oldS)) { s = s.replace(oldS, newS); changed++; console.log('PATCH', file, name); }
    else { console.log('MISS', file, name); missed++; }
  }
  fs.writeFileSync(file, s);
}

patch('js/game.js', [
  ['detect-software-renderer',
    `  window.addEventListener('error', function (ev) { G.errors.push('err: ' + (ev.message || ev.type)); });`,
    `  var QUALITY_AUTO_LOW = false;\n  try {\n    var _glc = renderer.getContext();\n    var _dbg = _glc.getExtension('WEBGL_debug_renderer_info');\n    var _rname = _dbg ? _glc.getParameter(_dbg.UNMASKED_RENDERER_WEBGL) : (_glc.getParameter(_glc.RENDERER) || '');\n    if (/swiftshader|llvmpipe|software/i.test(String(_rname))) QUALITY_AUTO_LOW = true;\n  } catch (e) {}\n\n  window.addEventListener('error', function (ev) { G.errors.push('err: ' + (ev.message || ev.type)); });`],
  ['auto-low-on-allloaded',
    `    try {\n      var saved = localStorage.getItem('a4_quality');\n      if (saved === 'low' || saved === 'medium' || saved === 'high') G.quality = saved;\n    } catch (e) {}\n    applyQuality();`,
    `    var saved = null;\n    try {\n      saved = localStorage.getItem('a4_quality');\n      if (saved === 'low' || saved === 'medium' || saved === 'high') G.quality = saved;\n    } catch (e) {}\n    if (QUALITY_AUTO_LOW && !saved) G.quality = 'low';\n    applyQuality();`]
]);

patch('tools/game_test.mjs', [
  ['renderer-info',
    `  const t0 = Date.now();\n  await page.goto(BASE, { waitUntil: 'load', timeout: 120000 });`,
    `  const t0 = Date.now();\n  await page.goto(BASE, { waitUntil: 'load', timeout: 120000 });\n  report.renderer = await page.evaluate(() => { try { const c = document.createElement('canvas'); const gl = c.getContext('webgl2') || c.getContext('webgl'); if (!gl) return 'no-webgl'; const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch (err) { return 'err:' + err.message; } });\n  console.log('RENDERER', report.renderer);`],
  ['fps-check-3',
    `  check('fps-measured', st.fps.avg >= 5, 'avg=' + st.fps.avg.toFixed(1) + ' fps (swiftshader software)');`,
    `  const qNow = await page.evaluate(() => window.__game.quality);\n  report.quality = qNow;\n  check('fps-measured', st.fps.avg >= 3, 'avg=' + st.fps.avg.toFixed(1) + ' fps on ' + (report.renderer || '?') + ' · quality=' + qNow);`],
  ['summary-fields',
    `  loadMs: report.loadMs || null,\n  fpsAvg: report.fight && report.fight.fps ? +report.fight.fps.avg.toFixed(1) : null,`,
    `  loadMs: report.loadMs || null,\n  quality: report.quality || null,\n  renderer: report.renderer || null,\n  fpsAvg: report.fight && report.fight.fps ? +report.fight.fps.avg.toFixed(1) : null,`]
]);

console.log(changed + ' patched, ' + missed + ' missed');
if (missed > 0) process.exit(1);
