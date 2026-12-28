// PATCH 1 (idempotent) — يطبّق إصلاحات بعد أول اختبار:
// 1) قياس أبعاد الشخصيات من العظام الحقيقية (SkinnedMesh.boneTransform) بدل Box3 الخام
// 2) إصلاح closure على data-slot للخانات
// 3) نقاط spawn أبعد عن الجدار + حدود كاميرا أوسع
// 4) تهدئة إضاءة الحلبة + خلفية الصور المصغّرة
// 5) status يعرض respawnT/invuln للتشخيص
// 6) favicon data URL (بلا 404) + اختبار respawn مع تشخيص
import fs from 'node:fs';

let changed = 0, missed = 0;
function patch(file, pairs) {
  let s = fs.readFileSync(file, 'utf8');
  for (const [name, oldS, newS] of pairs) {
    if (s.includes(oldS)) { s = s.replace(oldS, newS); changed++; console.log('PATCH', file, name); }
    else if (s.includes(newS)) { console.log('SKIP (already)', file, name); }
    else { console.log('MISS', file, name); missed++; }
  }
  fs.writeFileSync(file, s);
}

const PM_OLD = `  // ---------- model prep ----------
  function prepModel(scene, def) {
    var wrap = new THREE.Group();
    wrap.add(scene);
    scene.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(scene);
    var size = box.getSize(new THREE.Vector3());
    var h = size.y > 0.0001 ? size.y : 1;
    var s = PLAYER_HEIGHT / h;
    scene.scale.multiplyScalar(s);
    scene.updateMatrixWorld(true);
    box.setFromObject(scene);
    var ctr = box.getCenter(new THREE.Vector3());
    scene.position.x -= ctr.x;
    scene.position.z -= ctr.z;
    scene.position.y -= box.min.y;
    wrap.rotation.y = (def.yawFix || 0) * Math.PI / 180;`;

const PM_NEW = `  // ---------- model prep ----------
  function measureBox(root) {
    root.updateMatrixWorld(true);
    var box = new THREE.Box3(); box.makeEmpty();
    var v = new THREE.Vector3();
    root.traverse(function (o) {
      if (o.isSkinnedMesh && o.geometry && o.geometry.attributes && o.geometry.attributes.position) {
        var pos = o.geometry.attributes.position;
        var step = Math.max(1, Math.floor(pos.count / 900));
        for (var i = 0; i < pos.count; i += step) {
          v.fromBufferAttribute(pos, i);
          if (o.boneTransform) o.boneTransform(i, v);
          v.applyMatrix4(o.matrixWorld);
          box.expandByPoint(v);
        }
      } else if (o.isMesh && o.geometry) {
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        var b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
        box.union(b);
      }
    });
    if (box.isEmpty()) box = new THREE.Box3().setFromObject(root);
    return box;
  }

  function prepModel(scene, def) {
    var wrap = new THREE.Group();
    wrap.add(scene);
    var box = measureBox(wrap);
    var size = box.getSize(new THREE.Vector3());
    var h = size.y > 0.0001 ? size.y : 1;
    var s = PLAYER_HEIGHT / h;
    scene.scale.multiplyScalar(s);
    wrap.updateMatrixWorld(true);
    box = measureBox(wrap);
    var ctr = box.getCenter(new THREE.Vector3());
    scene.position.x -= ctr.x;
    scene.position.z -= ctr.z;
    scene.position.y -= box.min.y;
    wrap.rotation.y = (def.yawFix || 0) * Math.PI / 180;`;

patch('js/game.js', [
  ['prepModel-measureBox', PM_OLD, PM_NEW],
  ['slot-closure',
    `        el.addEventListener('click', function () { setActiveSlot(idx); });\n        host.appendChild(el);`,
    `        (function (slotIdx) { el.addEventListener('click', function () { setActiveSlot(slotIdx); }); })(idx);\n        host.appendChild(el);`],
  ['spawnsA',
    `    [[-4.8, 12.6], [0, 13.1], [4.8, 12.6]].forEach(function (p) { spawnsA.push({ x: p[0], z: p[1] }); pad(p[0], p[1], 0x3aa8ff); });\n    [[4.8, -12.6], [0, -13.1], [-4.8, -12.6]].forEach(function (p) { spawnsB.push({ x: p[0], z: p[1] }); pad(p[0], p[1], 0xff5647); });`,
    `    [[-4.8, 11.6], [0, 12.1], [4.8, 11.6]].forEach(function (p) { spawnsA.push({ x: p[0], z: p[1] }); pad(p[0], p[1], 0x3aa8ff); });\n    [[4.8, -11.6], [0, -12.1], [-4.8, -11.6]].forEach(function (p) { spawnsB.push({ x: p[0], z: p[1] }); pad(p[0], p[1], 0xff5647); });`],
  ['camera-clamp',
    `    dx = clamp(dx, -19.3, 19.3); dz = clamp(dz, -14.3, 14.3); dy = Math.max(0.7, dy);`,
    `    dx = clamp(dx, -19.5, 19.5); dz = clamp(dz, -14.55, 14.55); dy = Math.max(0.7, dy);`],
  ['status-player',
    `player: p ? { id: p.id, x: p.x, y: p.y, z: p.z, hp: p.hp, alive: p.alive, yaw: p.yaw, fireCd: p.fireCd } : null,`,
    `player: p ? { id: p.id, x: p.x, y: p.y, z: p.z, hp: p.hp, alive: p.alive, yaw: p.yaw, fireCd: p.fireCd, respawnT: p.respawnT, invuln: p.invuln } : null,`],
  ['sun-tone',
    `    var hemi = new THREE.HemisphereLight(0xeaf6ff, 0x9a8a6c, 0.9);\n    arenaScene.add(hemi);\n    arenaSun = new THREE.DirectionalLight(0xfff0d2, 1.25);`,
    `    var hemi = new THREE.HemisphereLight(0xeaf6ff, 0x9a8a6c, 0.72);\n    arenaScene.add(hemi);\n    arenaSun = new THREE.DirectionalLight(0xfff0d2, 1.02);`],
  ['ground-tone',
    `      x.fillStyle = '#d9c9a6'; x.fillRect(0, 0, w, h);\n      var n = 4, s = w / n;\n      for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) {\n        var v = 205 + Math.floor(Math.random() * 26);`,
    `      x.fillStyle = '#c6b48e'; x.fillRect(0, 0, w, h);\n      var n = 4, s = w / n;\n      for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) {\n        var v = 176 + Math.floor(Math.random() * 22);`],
  ['lobby-floor',
    `    var floorMat = new THREE.MeshStandardMaterial({ color: 0xc8d8e8, roughness: 0.95, metalness: 0 });`,
    `    var floorMat = new THREE.MeshStandardMaterial({ color: 0xa9bdd3, roughness: 0.95, metalness: 0 });`],
  ['thumb-bg',
    `    var thumbRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });\n    thumbRenderer.setSize(200, 240);`,
    `    var thumbRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });\n    thumbRenderer.setClearColor(0x2c3f5c, 1);\n    thumbRenderer.setSize(200, 240);`]
]);

if (!fs.readFileSync('index.html', 'utf8').includes('rel="icon"')) {
  patch('index.html', [
    ['favicon',
      `<title>ساحة ٣ ضد ٣ — أنمي أرينا</title>`,
      `<title>ساحة ٣ ضد ٣ — أنمي أرينا</title>\n<link rel="icon" href="data:,">`]
  ]);
} else console.log('SKIP (already) index.html favicon');

patch('tools/game_test.mjs', [
  ['respawn-diagnostics',
    "  await page.waitForFunction('window.__game.status.player.alive === true && window.__game.status.player.hp === 100', { timeout: 8000 });\n  check('player-respawns', true, 'hp=100');",
    "  try {\n    await page.waitForFunction('window.__game.status.player.alive === true && window.__game.status.player.hp === 100', { timeout: 8000 });\n    check('player-respawns', true, 'hp=100');\n  } catch (e) {\n    const d = await page.evaluate(() => JSON.stringify({ player: window.__game.status.player, state: window.__game.state, scores: window.__game.status.scores, time: window.__game.status.time, ended: window.__game.status.ended }));\n    check('player-respawns', false, 'timeout ' + d);\n    throw e;\n  }"]
]);

console.log(changed + ' patched, ' + missed + ' missed');
if (missed > 0) process.exit(1);
