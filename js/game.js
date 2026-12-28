/* ساحة ٣ ضد ٣ — أنمي أرينا
   three.js r128 + GLTFLoader — ردهة ١٢ شخصية أنمي + غرفة انتظار ٣ ضد ٣ + حلبة ٣ ضد ٣ */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var ROSTER = window.ROSTER || [];
  var BY_ID = {};
  ROSTER.forEach(function (r) { BY_ID[r.id] = r; });

  // ---------- helpers ----------
  function arNum(n) {
    var s = String(n);
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 48 && c <= 57) out += String.fromCharCode(0x0660 + (c - 48)); else out += s[i];
    }
    return out;
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function dist2(ax, az, bx, bz) { var dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; }

  var WIN_SCORE = 10;
  var PLAYER_RADIUS = 0.42;
  var PLAYER_HEIGHT = 1.75;
  var EYE_H = 1.18;

  // ---------- state ----------
  var G = {
    state: 'loading',      // loading | lobby | waiting | arena | result
    loaded: false,
    loadProgress: 0,
    loadMs: 0,
    quality: 'medium',
    activeSlot: 0,
    lineup: [['naruto', 'luffy', 'gojo'], ['itachi', 'zoro', 'sukuna']],
    assets: {},            // id -> {ok, wrap, baseYaw, mixer, actions, map, thumb, err}
    selectedPreview: null,
    waitingToken: 0,
    paused: false,
    errors: [],
    time0: Date.now()
  };

  var input = {
    joyX: 0, joyY: 0, btnFire: false, mouseFire: false, jumpReq: false,
    keys: {}, camYaw: Math.PI, camYawTarget: Math.PI
  };

  var match = null;

  // ---------- renderer ----------
  var canvas = $('gl');
  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    $('loadMsg').textContent = 'المتصفح ما شغّل WebGL — جرّب متصفح تاني';
    G.errors.push('webgl: ' + e.message);
    return;
  }
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(1);
  renderer.setSize(window.innerWidth, window.innerHeight, false);

  window.addEventListener('error', function (ev) { G.errors.push('err: ' + (ev.message || ev.type)); });
  window.addEventListener('unhandledrejection', function (ev) { G.errors.push('rej: ' + (ev.reason && ev.reason.message || ev.reason)); });

  // ---------- procedural textures ----------
  function makeCanvasTex(w, h, draw, repX, repY) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var x = c.getContext('2d'); draw(x, w, h);
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (repX) t.repeat.set(repX, repY || repX);
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 4;
    return t;
  }
  function gradientTex(top, bottom) {
    var c = document.createElement('canvas'); c.width = 16; c.height = 256;
    var x = c.getContext('2d');
    var g = x.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, top); g.addColorStop(0.62, bottom); g.addColorStop(1, bottom);
    x.fillStyle = g; x.fillRect(0, 0, 16, 256);
    var t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    return t;
  }

  var TEX = {};
  function buildTextures() {
    TEX.ground = makeCanvasTex(256, 256, function (x, w, h) {
      x.fillStyle = '#c6b48e'; x.fillRect(0, 0, w, h);
      var n = 4, s = w / n;
      for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) {
        var v = 176 + Math.floor(Math.random() * 22);
        x.fillStyle = 'rgb(' + v + ',' + (v - 16) + ',' + (v - 46) + ')';
        x.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
        x.fillStyle = 'rgba(120,100,70,' + (0.05 + Math.random() * 0.05) + ')';
        for (var k = 0; k < 6; k++) x.fillRect(i * s + Math.random() * s, j * s + Math.random() * s, 3 + Math.random() * 8, 2 + Math.random() * 5);
      }
      x.strokeStyle = 'rgba(120,100,70,.55)'; x.lineWidth = 3;
      for (var q = 0; q <= n; q++) { x.beginPath(); x.moveTo(q * s, 0); x.lineTo(q * s, h); x.stroke(); x.beginPath(); x.moveTo(0, q * s); x.lineTo(w, q * s); x.stroke(); }
    }, 13, 10);

    TEX.wall = makeCanvasTex(256, 128, function (x, w, h) {
      x.fillStyle = '#e4d7bc'; x.fillRect(0, 0, w, h);
      x.fillStyle = 'rgba(255,255,255,.35)'; x.fillRect(0, 0, w, 12);
      x.fillStyle = 'rgba(140,120,85,.35)'; x.fillRect(0, h - 16, w, 16);
      x.strokeStyle = 'rgba(150,130,95,.32)'; x.lineWidth = 2;
      for (var r = 0; r < 4; r++) {
        var y = 16 + r * 28; x.beginPath(); x.moveTo(0, y); x.lineTo(w, y); x.stroke();
        for (var c = 0; c < 8; c++) { var xx = ((r % 2) * 16) + c * 32; x.beginPath(); x.moveTo(xx, y); x.lineTo(xx, y + 28); x.stroke(); }
      }
      for (var k = 0; k < 50; k++) { x.fillStyle = 'rgba(120,100,70,.08)'; x.fillRect(Math.random() * w, Math.random() * h, 10 + Math.random() * 20, 3); }
    }, 6, 1.6);

    TEX.crate = makeCanvasTex(128, 128, function (x, w, h) {
      x.fillStyle = '#b07b45'; x.fillRect(0, 0, w, h);
      for (var i = 0; i < 4; i++) {
        x.fillStyle = i % 2 ? '#a06e3b' : '#ba854d'; x.fillRect(0, i * 32 + 1, w, 30);
        x.fillStyle = 'rgba(60,35,15,.25)'; x.fillRect(0, i * 32, w, 2);
      }
      x.strokeStyle = '#7a5326'; x.lineWidth = 12; x.strokeRect(6, 6, w - 12, h - 12);
      x.strokeStyle = 'rgba(90,60,25,.6)'; x.lineWidth = 6; x.beginPath(); x.moveTo(10, 10); x.lineTo(w - 10, h - 10); x.stroke();
      x.fillStyle = '#5d4a2e'; [[14, 14], [w - 18, 14], [14, h - 18], [w - 18, h - 18]].forEach(function (p) { x.beginPath(); x.arc(p[0], p[1], 3, 0, 6.3); x.fill(); });
    }, 1, 1);

    TEX.concrete = makeCanvasTex(128, 128, function (x, w, h) {
      x.fillStyle = '#b9bfc4'; x.fillRect(0, 0, w, h);
      for (var k = 0; k < 90; k++) { x.fillStyle = 'rgba(' + (90 + Math.random() * 90 | 0) + ',' + (95 + Math.random() * 90 | 0) + ',105,.12)'; x.fillRect(Math.random() * w, Math.random() * h, 4 + Math.random() * 14, 3 + Math.random() * 8); }
      x.strokeStyle = 'rgba(90,100,110,.45)'; x.lineWidth = 3; x.strokeRect(1.5, 1.5, w - 3, h - 3);
    }, 1, 1);
  }

  // ---------- model prep ----------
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
    wrap.rotation.y = (def.yawFix || 0) * Math.PI / 180;
    wrap.traverse(function (o) {
      if (o.isMesh || o.isSkinnedMesh) {
        o.frustumCulled = false;
        o.castShadow = false;
        o.receiveShadow = false;
        var mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(function (m) {
          if (!m) return;
          if (m.map) m.map.encoding = THREE.sRGBEncoding;
          if (m.isMeshStandardMaterial) {
            if (m.metalness !== undefined) m.metalness = Math.min(m.metalness, 0.35);
            if (m.roughness !== undefined) m.roughness = Math.max(m.roughness, 0.55);
          }
          m.needsUpdate = true;
        });
      }
    });
    return wrap;
  }

  function mapClips(clips) {
    var find = function (re) { for (var i = 0; i < clips.length; i++) if (re.test(clips[i].name || '')) return clips[i]; return null; };
    return {
      idle: find(/idle/i) || clips[0] || null,
      run: find(/run/i) || find(/walk/i) || null,
      attack: find(/attack|swing|punch|slash|hit/i) || null
    };
  }

  // ---------- asset loading ----------
  var gltfLoader = new THREE.GLTFLoader();
  THREE.Cache.enabled = true;

  function loadGLB(url) {
    return new Promise(function (resolve, reject) {
      gltfLoader.load(url, function (g) { resolve(g); }, undefined, function (e) {
        reject(new Error('فشل تحميل ' + url + (e && e.message ? ' — ' + e.message : '')));
      });
    });
  }

  function renderThumb(asset, def, thumbRenderer, thumbScene, thumbCam) {
    try {
      var wrap = asset.wrap;
      var oldY = wrap.rotation.y;
      wrap.rotation.y = asset.baseYaw + 0.42;
      wrap.position.set(0, 0, 0);
      thumbScene.add(wrap);
      if (asset.mixer) { asset.mixer.update(0.01); }
      thumbRenderer.render(thumbScene, thumbCam);
      asset.thumb = thumbRenderer.domElement.toDataURL('image/png');
      thumbScene.remove(wrap);
      wrap.rotation.y = oldY;
    } catch (e) {
      asset.thumb = null;
      G.errors.push('thumb ' + def.id + ': ' + e.message);
    }
  }

  function loadAllAssets() {
    var t0 = Date.now();
    buildTextures();
    buildLobbyScene();
    buildArenaStatic();

    var list = ROSTER.slice();
    var done = 0;
    var total = list.length;

    var thumbRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
    thumbRenderer.setClearColor(0x2c3f5c, 1);
    thumbRenderer.setSize(200, 240);
    thumbRenderer.outputEncoding = THREE.sRGBEncoding;
    thumbRenderer.setPixelRatio(1);
    var thumbScene = new THREE.Scene();
    var th = new THREE.HemisphereLight(0xffffff, 0x445566, 1.05); thumbScene.add(th);
    var td = new THREE.DirectionalLight(0xffffff, 1.0); td.position.set(1.5, 3, 2.5); thumbScene.add(td);
    var thumbCam = new THREE.PerspectiveCamera(27, 200 / 240, 0.1, 40);
    thumbCam.position.set(0.25, 1.25, 4.35);
    thumbCam.lookAt(0, 0.95, 0);

    function next() {
      if (!list.length) {
        try { thumbRenderer.dispose(); if (thumbRenderer.forceContextLoss) thumbRenderer.forceContextLoss(); } catch (e) {}
        onAllLoaded(t0);
        return;
      }
      var def = list.shift();
      loadGLB(def.url).then(function (gltf) {
        var wrap = prepModel(gltf.scene, def);
        var clips = gltf.animations || [];
        var map = mapClips(clips);
        var mixer = new THREE.AnimationMixer(wrap);
        var actions = {};
        if (map.idle) {
          var a = mixer.clipAction(map.idle); a.play(); actions.idle = a;
        }
        var asset = {
          ok: true, wrap: wrap, baseYaw: wrap.rotation.y, mixer: mixer, actions: actions,
          map: map, clips: clips, thumb: null, err: null
        };
        mixer.update(0.25);
        renderThumb(asset, def, thumbRenderer, thumbScene, thumbCam);
        G.assets[def.id] = asset;
      }).catch(function (err) {
        G.assets[def.id] = { ok: false, err: String(err && err.message || err), thumb: null };
        G.errors.push('model ' + def.id + ': ' + (err && err.message || err));
      }).then(function () {
        done++;
        G.loadProgress = Math.round(done / total * 100);
        $('loadBar').style.width = G.loadProgress + '%';
        $('loadPct').textContent = arNum(G.loadProgress) + '٪';
        $('loadMsg').textContent = 'تحميل الشخصيات ' + arNum(done) + '/' + arNum(total) + '…';
        next();
      });
    }
    next();
  }

  // =====================================================================
  //  LOBBY SCENE
  // =====================================================================
  var lobbyScene, lobbyCam, lobbyStage, lobbyT = 0, lobbySun = null;

  function buildLobbyScene() {
    lobbyScene = new THREE.Scene();
    lobbyScene.background = gradientTex('#4c8fd6', '#e9f4fd');
    lobbyScene.fog = new THREE.Fog(0xdfeefa, 14, 34);

    var hemi = new THREE.HemisphereLight(0xffffff, 0x8f8a7a, 0.95);
    lobbyScene.add(hemi);
    var sun = new THREE.DirectionalLight(0xfff1d6, 1.15);
    sun.position.set(3.5, 6, 5.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -5; sun.shadow.camera.right = 5;
    sun.shadow.camera.top = 5; sun.shadow.camera.bottom = -5;
    sun.shadow.camera.near = 1; sun.shadow.camera.far = 20;
    sun.shadow.bias = -0.001;
    lobbyScene.add(sun);
    lobbySun = sun;
    var rim = new THREE.DirectionalLight(0x8ec8ff, 0.5);
    rim.position.set(-4, 3, -4);
    lobbyScene.add(rim);

    var floorMat = new THREE.MeshStandardMaterial({ color: 0xa9bdd3, roughness: 0.95, metalness: 0 });
    var floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    lobbyScene.add(floor);

    lobbyStage = new THREE.Group();
    var podium = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.55, 0.22, 40),
      new THREE.MeshStandardMaterial({ color: 0x25445f, roughness: 0.5, metalness: 0.3 }));
    podium.position.y = 0.11; podium.receiveShadow = true; podium.castShadow = true;
    lobbyStage.add(podium);
    var ring = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.38, 0.05, 40),
      new THREE.MeshStandardMaterial({ color: 0xffc23c, roughness: 0.35, metalness: 0.65 }));
    ring.position.y = 0.235; lobbyStage.add(ring);
    var glowDisc = new THREE.Mesh(new THREE.CircleGeometry(1.2, 36),
      new THREE.MeshBasicMaterial({ color: 0x6fd0ff, transparent: true, opacity: 0.25 }));
    glowDisc.rotation.x = -Math.PI / 2; glowDisc.position.y = 0.262; lobbyStage.add(glowDisc);
    lobbyStage.position.set(-0.55, 0.25, 0);
    lobbyScene.add(lobbyStage);

    var pilMat = new THREE.MeshStandardMaterial({ color: 0xe8eef5, roughness: 0.8 });
    [-4.6, -3.0, 3.0, 4.6].forEach(function (x) {
      var p = new THREE.Mesh(new THREE.BoxGeometry(0.5, 5.2, 0.5), pilMat);
      p.position.set(x, 2.6, -4.5); p.castShadow = true; lobbyScene.add(p);
    });
    var back = new THREE.Mesh(new THREE.BoxGeometry(13, 0.5, 0.5), pilMat);
    back.position.set(0, 4.7, -4.5); lobbyScene.add(back);

    lobbyCam = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 100);
    layoutLobbyCamera();
  }

  function layoutLobbyCamera() {
    if (!lobbyCam) return;
    var a = window.innerWidth / Math.max(1, window.innerHeight);
    lobbyCam.aspect = a;
    if (a >= 1.2) {
      lobbyStage.position.x = -0.55;
      lobbyCam.position.set(0.95, 1.55, 4.55);
      lobbyCam.lookAt(0.95, 1.05, 0);
    } else {
      lobbyStage.position.x = 0;
      lobbyCam.position.set(0, 1.55, 5.3);
      lobbyCam.lookAt(0, 1.02, 0);
    }
    lobbyCam.updateProjectionMatrix();
  }

  // =====================================================================
  //  ARENA — static scene
  // =====================================================================
  var arenaScene, arenaCam, arenaSun, colliders = [], coverPoints = [], spawnsA = [], spawnsB = [];
  var fx = { tracers: [], sparks: [] };

  function addCollider(cx, cz, w, d, h, kind) {
    var c = { minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, maxY: h, kind: kind || 'box' };
    colliders.push(c);
    return c;
  }

  function buildArenaStatic() {
    arenaScene = new THREE.Scene();
    arenaScene.background = gradientTex('#4f93d8', '#e8f4fb');
    arenaScene.fog = new THREE.Fog(0xcfe6f5, 52, 96);

    var hemi = new THREE.HemisphereLight(0xeaf6ff, 0x9a8a6c, 0.72);
    arenaScene.add(hemi);
    arenaSun = new THREE.DirectionalLight(0xfff0d2, 1.02);
    arenaSun.position.set(16, 26, 10);
    arenaSun.castShadow = true;
    arenaSun.shadow.mapSize.set(1024, 1024);
    arenaSun.shadow.camera.left = -28; arenaSun.shadow.camera.right = 28;
    arenaSun.shadow.camera.top = 24; arenaSun.shadow.camera.bottom = -24;
    arenaSun.shadow.camera.near = 2; arenaSun.shadow.camera.far = 75;
    arenaSun.shadow.bias = -0.0012;
    arenaScene.add(arenaSun);
    arenaScene.add(arenaSun.target);
    var amb = new THREE.AmbientLight(0xffffff, 0.22);
    arenaScene.add(amb);

    var gm = new THREE.MeshStandardMaterial({ map: TEX.ground, roughness: 0.96, metalness: 0 });
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(70, 56), gm);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    arenaScene.add(ground);

    var wallMat = new THREE.MeshStandardMaterial({ map: TEX.wall, roughness: 0.92, metalness: 0 });
    var trimMat = new THREE.MeshStandardMaterial({ color: 0x2c7c8c, roughness: 0.6, metalness: 0.25 });
    var trimGold = new THREE.MeshStandardMaterial({ color: 0xf0b53c, roughness: 0.4, metalness: 0.55 });
    var crateMat = new THREE.MeshStandardMaterial({ map: TEX.crate, roughness: 0.88, metalness: 0.02 });
    var concMat = new THREE.MeshStandardMaterial({ map: TEX.concrete, roughness: 0.9, metalness: 0.05 });
    var stoneMat = new THREE.MeshStandardMaterial({ color: 0xcfc3a8, roughness: 0.9 });
    var pillarMat = new THREE.MeshStandardMaterial({ color: 0xb9ad92, roughness: 0.8 });

    function box(w, h, d, mat, x, y, z, shadow) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      if (shadow !== false) { m.castShadow = true; m.receiveShadow = true; }
      arenaScene.add(m);
      return m;
    }

    function wall(cx, cz, w, d) {
      var H = 3.2;
      box(w, H, d, wallMat, cx, H / 2, cz);
      box(w + 0.3, 0.34, d + 0.3, trimMat, cx, H + 0.12, cz);
      addCollider(cx, cz, w, d, H, 'wall');
    }
    wall(0, -15.6, 42.4, 1.2);
    wall(0, 15.6, 42.4, 1.2);
    wall(-20.6, 0, 1.2, 32.4);
    wall(20.6, 0, 1.2, 32.4);

    for (var px = -16; px <= 16; px += 8) {
      box(0.9, 3.9, 1.6, pillarMat, px, 1.95, -15.55);
      box(0.9, 3.9, 1.6, pillarMat, px, 1.95, 15.55);
      box(0.95, 0.35, 1.65, trimGold, px, 3.95, -15.55);
      box(0.95, 0.35, 1.65, trimGold, px, 3.95, 15.55);
    }
    for (var pz = -12; pz <= 12; pz += 8) {
      box(1.6, 3.9, 0.9, pillarMat, -20.55, 1.95, pz);
      box(1.6, 3.9, 0.9, pillarMat, 20.55, 1.95, pz);
    }
    var banB = new THREE.MeshStandardMaterial({ color: 0x2f7fd6, roughness: 0.8, side: THREE.DoubleSide });
    var banR = new THREE.MeshStandardMaterial({ color: 0xc63a2e, roughness: 0.8, side: THREE.DoubleSide });
    [-8, 8].forEach(function (bx) {
      box(1.7, 2.1, 0.08, banB, bx, 1.9, 15.05, false);
      box(1.7, 2.1, 0.08, banR, bx, 1.9, -15.05, false);
    });

    function platform(cx, cz, w, d) {
      box(w, 1.0, d, concMat, cx, 0.5, cz);
      box(w + 0.16, 0.12, d + 0.16, trimMat, cx, 1.04, cz);
      addCollider(cx, cz, w, d, 1.0, 'platform');
    }
    platform(-13.5, -9.5, 5.2, 5.2);
    platform(13.5, 9.5, 5.2, 5.2);

    (function () {
      var base = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.7, 0.35, 28), stoneMat);
      base.position.set(0, 0.175, 0); base.castShadow = true; base.receiveShadow = true; arenaScene.add(base);
      var col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 2.0, 20), pillarMat);
      col.position.set(0, 1.35, 0); col.castShadow = true; arenaScene.add(col);
      var cap = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.62, 0.3, 20), trimGold);
      cap.position.set(0, 2.45, 0); cap.castShadow = true; arenaScene.add(cap);
      var orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 1), new THREE.MeshStandardMaterial({ color: 0x57c8ff, emissive: 0x2a86c9, emissiveIntensity: 0.8, roughness: 0.2 }));
      orb.position.set(0, 3.05, 0); arenaScene.add(orb);
      addCollider(0, 0, 2.4, 2.4, 2.4, 'monument');
    })();

    function crate(cx, cz, w, d, h, stack) {
      box(w, h, d, crateMat, cx, h / 2, cz);
      var total = h;
      if (stack) {
        var h2 = 1.1;
        box(w * 0.82, h2, d * 0.82, crateMat, cx + 0.08, h + h2 / 2, cz - 0.06);
        total = h + h2;
      }
      addCollider(cx, cz, w, d, total, 'crate');
      var off = 1.15;
      [[cx + w / 2 + off, cz], [cx - w / 2 - off, cz], [cx, cz + d / 2 + off], [cx, cz - d / 2 - off]].forEach(function (p) {
        if (Math.abs(p[0]) < 19 && Math.abs(p[1]) < 14) coverPoints.push({ x: p[0], z: p[1] });
      });
    }
    function barrier(cx, cz, w, d) {
      box(w, 1.28, d, concMat, cx, 0.64, cz);
      box(w, 0.14, d + 0.06, trimMat, cx, 1.3, cz);
      addCollider(cx, cz, w, d, 1.28, 'barrier');
      var hw = w / 2 + 1.0, hd = d / 2 + 1.0;
      [[cx + hw, cz], [cx - hw, cz], [cx, cz + hd], [cx, cz - hd]].forEach(function (p) {
        if (Math.abs(p[0]) < 19 && Math.abs(p[1]) < 14) coverPoints.push({ x: p[0], z: p[1] });
      });
    }

    crate(-8.2, -5.2, 1.6, 1.6, 1.5, false);
    crate(8.2, 5.2, 1.6, 1.6, 1.5, false);
    crate(-8.2, -3.0, 1.5, 1.4, 1.15, false);
    crate(8.2, 3.0, 1.5, 1.4, 1.15, false);
    crate(-14.6, 5.2, 1.5, 1.5, 1.5, true);
    crate(14.6, -5.2, 1.5, 1.5, 1.5, true);
    crate(-3.4, 5.4, 1.45, 1.45, 1.45, false);
    crate(3.4, -5.4, 1.45, 1.45, 1.45, false);
    crate(-12.2, 0.6, 1.4, 1.4, 1.4, false);
    crate(12.2, -0.6, 1.4, 1.4, 1.4, false);
    barrier(-4.2, -10.2, 3.2, 0.8);
    barrier(4.2, 10.2, 3.2, 0.8);
    barrier(-13.8, 8.6, 0.8, 3.0);
    barrier(13.8, -8.6, 0.8, 3.0);
    barrier(0, 6.6, 3.6, 0.8);
    barrier(0, -6.6, 3.6, 0.8);

    function pad(x, z, color) {
      var m = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.9, 28),
        new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.65, side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2; m.position.set(x, 0.03, z); arenaScene.add(m);
    }
    [[-4.8, 11.6], [0, 12.1], [4.8, 11.6]].forEach(function (p) { spawnsA.push({ x: p[0], z: p[1] }); pad(p[0], p[1], 0x3aa8ff); });
    [[4.8, -11.6], [0, -12.1], [-4.8, -11.6]].forEach(function (p) { spawnsB.push({ x: p[0], z: p[1] }); pad(p[0], p[1], 0xff5647); });

    var silMat = new THREE.MeshStandardMaterial({ color: 0xd9ccb4, roughness: 0.95 });
    [[-26, -6, 4, 6], [-25, 8, 5, 4], [26, -4, 5, 7], [25, 10, 4, 5], [-10, -23, 8, 5], [12, -23, 6, 8], [6, 23, 8, 4], [-12, 22, 5, 6]].forEach(function (s) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(s[2], s[3], s[2]), silMat);
      m.position.set(s[0], s[3] / 2, s[1]); arenaScene.add(m);
    });

    for (var i = 0; i < 22; i++) {
      var geo = new THREE.BufferGeometry();
      var pos = new Float32Array(6);
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      var mat = new THREE.LineBasicMaterial({ color: 0xffd257, transparent: true, opacity: 0, depthWrite: false });
      var line = new THREE.Line(geo, mat);
      line.frustumCulled = false; line.visible = false;
      arenaScene.add(line);
      fx.tracers.push({ line: line, mat: mat, geo: geo, life: 0, max: 0.09 });
    }
    var sparkTex = makeCanvasTex(64, 64, function (x, w, h) {
      var g = x.createRadialGradient(32, 32, 2, 32, 32, 30);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,225,140,.9)'); g.addColorStop(1, 'rgba(255,140,40,0)');
      x.fillStyle = g; x.fillRect(0, 0, w, h);
    });
    sparkTex.encoding = THREE.sRGBEncoding;
    for (var j = 0; j < 16; j++) {
      var sm = new THREE.SpriteMaterial({ map: sparkTex, transparent: true, opacity: 0, depthWrite: false, color: 0xffdd88 });
      var sp = new THREE.Sprite(sm); sp.scale.set(0.5, 0.5, 1); sp.visible = false;
      arenaScene.add(sp);
      fx.sparks.push({ sp: sp, mat: sm, life: 0, max: 0.16 });
    }

    arenaCam = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 140);
  }

  function spawnTracer(x0, y0, z0, x1, y1, z1, team) {
    var t = null;
    for (var i = 0; i < fx.tracers.length; i++) { if (fx.tracers[i].life <= 0) { t = fx.tracers[i]; break; } }
    if (!t) t = fx.tracers[0];
    var p = t.geo.attributes.position.array;
    p[0] = x0; p[1] = y0; p[2] = z0; p[3] = x1; p[4] = y1; p[5] = z1;
    t.geo.attributes.position.needsUpdate = true;
    t.mat.color.setHex(team === 0 ? 0x7fd0ff : 0xffa070);
    t.mat.opacity = 0.95;
    t.life = t.max;
    t.line.visible = true;
    t.line.frustumCulled = false;
  }
  function spawnSpark(x, y, z, big) {
    var s = null;
    for (var i = 0; i < fx.sparks.length; i++) { if (fx.sparks[i].life <= 0) { s = fx.sparks[i]; break; } }
    if (!s) s = fx.sparks[0];
    s.sp.position.set(x, y, z);
    s.sp.scale.setScalar(big ? 0.7 : 0.45);
    s.mat.opacity = 1;
    s.life = s.max;
    s.sp.visible = true;
  }
  function updateFx(dt) {
    for (var i = 0; i < fx.tracers.length; i++) {
      var t = fx.tracers[i];
      if (t.life > 0) {
        t.life -= dt;
        t.mat.opacity = Math.max(0, t.life / t.max) * 0.95;
        if (t.life <= 0) t.line.visible = false;
      }
    }
    for (var j = 0; j < fx.sparks.length; j++) {
      var s = fx.sparks[j];
      if (s.life > 0) {
        s.life -= dt;
        var k = 1 - s.life / s.max;
        s.sp.scale.setScalar(0.4 + k * 0.7);
        s.mat.opacity = Math.max(0, 1 - k);
        if (s.life <= 0) s.sp.visible = false;
      }
    }
  }

  // =====================================================================
  //  UI — LOBBY
  // =====================================================================
  function buildLobbyUI() {
    var cardsEl = $('cards');
    cardsEl.innerHTML = '';
    ROSTER.forEach(function (def) {
      var asset = G.assets[def.id];
      var card = document.createElement('div');
      card.className = 'card' + (asset && asset.ok ? '' : ' fail');
      card.setAttribute('data-id', def.id);
      card.innerHTML = '<span class="use useA"></span><span class="use useB"></span>' +
        (asset && asset.thumb ? '<img alt="' + def.ar + '" src="' + asset.thumb + '">' : '<img alt="" style="background:#22314a">') +
        '<b>' + def.ar + '</b>';
      card.addEventListener('click', function () { onCardClick(def.id); });
      cardsEl.appendChild(card);
    });
    $('rosterCount').textContent = arNum(ROSTER.length) + ' شخصية';
    renderSlots();
    refreshCards();
    $('qualityBtn').innerHTML = 'الرسوميات: <b>' + qLabel(G.quality) + '</b>';
  }

  function qLabel(q) { return q === 'low' ? 'منخفض' : (q === 'high' ? 'عالي' : 'متوسط'); }

  function slotName(teamIdx, slotIdx) {
    if (teamIdx === 0) return slotIdx === 0 ? 'أنت' : ('رفيق ' + arNum(slotIdx));
    return 'خصم ' + arNum(slotIdx + 1);
  }

  function renderSlots() {
    ['A', 'B'].forEach(function (key, t) {
      var host = $('slots' + key);
      host.innerHTML = '';
      for (var s = 0; s < 3; s++) {
        var idx = t * 3 + s;
        var id = G.lineup[t][s];
        var def = BY_ID[id];
        var asset = def ? G.assets[id] : null;
        var el = document.createElement('div');
        el.className = 'slot' + (G.activeSlot === idx ? ' on' : '') + (!def ? ' empty' : '');
        el.setAttribute('data-slot', String(idx));
        if (def) {
          var img = (asset && asset.thumb) ? asset.thumb : '';
          el.innerHTML = '<span class="tag">' + slotName(t, s) + '</span>' +
            (img ? '<img src="' + img + '" alt="">' : '<img alt="">') +
            '<span class="sn"><b>' + def.ar + '</b><span>' + (asset && asset.ok ? def.tag : 'غير متوفر') + '</span></span>';
        } else {
          el.innerHTML = '<span class="tag">' + slotName(t, s) + '</span>اختر شخصية';
        }
        (function (slotIdx) { el.addEventListener('click', function () { setActiveSlot(slotIdx); }); })(idx);
        host.appendChild(el);
      }
    });
  }

  function refreshCards() {
    var cur = G.lineup[Math.floor(G.activeSlot / 3)][G.activeSlot % 3];
    var nodes = $('cards').children;
    for (var i = 0; i < nodes.length; i++) {
      var id = nodes[i].getAttribute('data-id');
      nodes[i].classList.toggle('sel', id === cur);
      var inA = G.lineup[0].indexOf(id) >= 0, inB = G.lineup[1].indexOf(id) >= 0;
      nodes[i].querySelector('.useA').style.display = inA ? 'block' : 'none';
      nodes[i].querySelector('.useB').style.display = inB ? 'block' : 'none';
    }
  }

  function setActiveSlot(idx) {
    G.activeSlot = clamp(idx, 0, 5);
    renderSlots();
    refreshCards();
    var t = Math.floor(G.activeSlot / 3), s = G.activeSlot % 3;
    var id = G.lineup[t][s];
    if (id) showPreview(id);
    Sfx.ui();
  }

  function onCardClick(id) {
    var asset = G.assets[id];
    if (!asset || !asset.ok) { toast('هذي الشخصية ما تحمّلت'); return; }
    assignToSlot(G.activeSlot, id);
  }

  function assignToSlot(slotIdx, id) {
    var asset = G.assets[id];
    if (!asset || !asset.ok) { toast('هذي الشخصية ما تحمّلت'); return; }
    var t = Math.floor(slotIdx / 3), s = slotIdx % 3;
    var team = G.lineup[t];
    var existing = team.indexOf(id);
    if (existing >= 0 && existing !== s) {
      team[existing] = team[s];
    }
    team[s] = id;
    G.activeSlot = t * 3 + ((s + 1) % 3);
    renderSlots();
    refreshCards();
    showPreview(id);
    Sfx.select();
  }

  function showPreview(id) {
    var def = BY_ID[id], asset = G.assets[id];
    if (!def) return;
    $('heroName').textContent = def.ar;
    $('heroTag').textContent = def.tag + ' · ' + def.en;
    if (!asset || !asset.ok) return;
    if (G.selectedPreview && G.selectedPreview.wrap.parent) G.selectedPreview.wrap.parent.remove(G.selectedPreview.wrap);
    G.selectedPreview = asset;
    asset.wrap.rotation.y = asset.baseYaw;
    asset.wrap.position.set(0, 0, 0);
    lobbyStage.add(asset.wrap);
    asset.wrap.traverse(function (o) { o.visible = true; });
    if (asset.mixer && asset.map.idle && asset.actions.idle) {
      asset.actions.idle.reset().play();
    }
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.style.opacity = '1';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.style.opacity = '0'; }, 1600);
  }

  // =====================================================================
  //  MATCH — waiting room + arena
  // =====================================================================
  var BOT_NAMES = [['محمد', 'رامي', 'كريم'], ['جاد', 'عمر', 'زياد']];

  function showScreen(name) {
    ['loading', 'lobby', 'waiting', 'hud', 'pause', 'result'].forEach(function (s) {
      var el = $(s);
      if (el) el.classList.toggle('hidden', s !== name);
    });
  }

  function startWaiting() {
    Sfx.start();
    for (var t = 0; t < 2; t++) for (var s = 0; s < 3; s++) {
      var id = G.lineup[t][s];
      if (!id || !G.assets[id] || !G.assets[id].ok) { toast('في خانة فاضية أو شخصية ناقصة'); return; }
    }
    G.state = 'waiting';
    G.waitingToken++;
    var token = G.waitingToken;
    showScreen('waiting');
    buildWaitingRows();

    var order = [['A', 0], ['B', 0], ['A', 1], ['B', 1], ['A', 2], ['B', 2]];
    var ready = 0;
    var rowsA = $('waitA').children, rowsB = $('waitB').children;
    var arenaPromise = prepareArenaMatch(token);

    order.forEach(function (pair, i) {
      setTimeout(function () {
        if (token !== G.waitingToken) return;
        var row = (pair[0] === 'A' ? rowsA : rowsB)[pair[1]];
        if (row) { row.classList.remove('pending'); row.classList.add('ready'); row.querySelector('.st').textContent = 'جاهز ✓'; }
        ready++;
        $('waitTitle').textContent = 'جاري البحث عن لاعبين… ' + arNum(ready) + '/٦';
        recountWaiting();
        $('waitFill').style.width = (ready / 6 * 100) + '%';
        Sfx.beep(false);
        if (ready >= 6) {
          $('waitTitle').textContent = 'اكتمل الفريقان ٦/٦ — جاري بدء المعركة…';
          arenaPromise.then(function (m) {
            if (token !== G.waitingToken) return;
            if (m) beginArena(m);
          }).catch(function (e) {
            toast('صار خطأ بتحميل شخصيات الحلبة');
            returnToLobby();
          });
        }
      }, 220 + i * 280);
    });
  }

  function recountWaiting() {
    var ca = 0, cb = 0;
    var ra = $('waitA').children, rb = $('waitB').children;
    for (var i = 0; i < ra.length; i++) if (ra[i].classList.contains('ready')) ca++;
    for (var j = 0; j < rb.length; j++) if (rb[j].classList.contains('ready')) cb++;
    $('cntA').textContent = arNum(ca) + '/٣';
    $('cntB').textContent = arNum(cb) + '/٣';
  }

  function buildWaitingRows() {
    [['waitA', 0], ['waitB', 1]].forEach(function (pair) {
      var host = $(pair[0]); host.innerHTML = '';
      var t = pair[1];
      for (var s = 0; s < 3; s++) {
        var def = BY_ID[G.lineup[t][s]];
        var asset = def ? G.assets[def.id] : null;
        var row = document.createElement('div');
        row.className = 'wrow pending' + (t === 0 && s === 0 ? ' me' : '');
        row.innerHTML = '<img src="' + ((asset && asset.thumb) || '') + '" alt="">' +
          '<div class="wn"><b>' + BOT_NAMES[t][s] + (t === 0 && s === 0 ? ' (أنت)' : '') + '</b><span>' + (def ? def.ar + ' — ' + def.tag : '') + '</span></div>' +
          '<div class="st">…</div>';
        host.appendChild(row);
      }
    });
    $('waitTitle').textContent = 'جاري البحث عن لاعبين… ٠/٦';
    $('waitFill').style.width = '0%';
    $('cntA').textContent = '٠/٣'; $('cntB').textContent = '٠/٣';
  }

  // ---------- fighters ----------
  var fighters = [];

  function makeHpBar(team) {
    var c = document.createElement('canvas'); c.width = 128; c.height = 20;
    var ctx = c.getContext('2d');
    var tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    var mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: true });
    var sp = new THREE.Sprite(mat);
    sp.scale.set(1.05, 0.165, 1);
    sp.renderOrder = 5;
    var color = team === 0 ? '#4db4ff' : '#ff6a5a';
    function roundRect(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
    function update(hp, max) {
      var r = Math.max(0, Math.min(1, hp / max));
      ctx.clearRect(0, 0, 128, 20);
      ctx.fillStyle = 'rgba(6,12,22,0.78)';
      roundRect(ctx, 0, 2, 128, 16, 7); ctx.fill();
      ctx.strokeStyle = color; ctx.lineWidth = 2.5;
      roundRect(ctx, 1.5, 3.5, 125, 13, 6); ctx.stroke();
      var fw = Math.max(0, 121 * r);
      if (fw > 2) {
        var grad = ctx.createLinearGradient(4, 0, 124, 0);
        if (r > 0.5) { grad.addColorStop(0, '#3fdd8a'); grad.addColorStop(1, '#b8f26d'); }
        else if (r > 0.25) { grad.addColorStop(0, '#ffb23c'); grad.addColorStop(1, '#ffe066'); }
        else { grad.addColorStop(0, '#ff4d3d'); grad.addColorStop(1, '#ff8a5c'); }
        ctx.fillStyle = grad;
        roundRect(ctx, 4, 5.5, fw, 9, 4.5); ctx.fill();
      }
      tex.needsUpdate = true;
    }
    update(100, 100);
    return { sprite: sp, update: update };
  }

  var blobGeo = null, blobMat = null;
  function makeBlob() {
    if (!blobGeo) {
      blobGeo = new THREE.CircleGeometry(0.52, 18);
      blobMat = new THREE.MeshBasicMaterial({ color: 0x0a1420, transparent: true, opacity: 0.34, depthWrite: false });
    }
    var m = new THREE.Mesh(blobGeo, blobMat);
    m.rotation.x = -Math.PI / 2;
    m.renderOrder = 1;
    return m;
  }

  function spawnFighter(defId, team, slot, isPlayer) {
    var def = BY_ID[defId];
    return loadGLB(def.url).then(function (gltf) {
      var wrap = prepModel(gltf.scene, def);
      var clips = gltf.animations || [];
      var map = mapClips(clips);
      var holder = new THREE.Group();
      holder.add(wrap);
      arenaScene.add(holder);
      var mixer = new THREE.AnimationMixer(wrap);
      var f = {
        id: defId, def: def, team: team, slot: slot, isPlayer: !!isPlayer,
        holder: holder, wrap: wrap, mixer: mixer, actions: {}, curAct: null, curKey: null, anims: map,
        x: 0, y: 0, z: 0, vy: 0, yaw: team === 0 ? Math.PI : 0, onGround: true, moving: false,
        hp: 100, maxHp: 100, alive: true, respawnT: 0, invuln: 0, fireCd: rand(0.2, 0.6),
        lastDamageT: -99, attackT: 0, bobT: Math.random() * 10,
        hpBar: makeHpBar(team),
        ai: { t: 0, state: 'advance', strafe: Math.random() < 0.5 ? 1 : -1, avoid: rand(-0.6, 0.6), cover: null, forceCover: 0 }
      };
      arenaScene.add(f.hpBar.sprite);
      f.blob = makeBlob();
      arenaScene.add(f.blob);
      f.hpBar.update(f.hp, f.maxHp);
      return f;
    });
  }

  function placeFighter(f, p) {
    f.x = p.x; f.z = p.z; f.y = 0; f.vy = 0; f.onGround = true;
    f.holder.position.set(f.x, 0, f.z);
    f.holder.rotation.y = f.yaw;
    f.hpBar.sprite.position.set(f.x, 2.15, f.z);
    if (f.blob) f.blob.position.set(f.x, 0.03, f.z);
  }

  function prepareArenaMatch(token) {
    cleanupFighters();
    var jobs = [];
    for (var s = 0; s < 3; s++) {
      (function (slot) {
        jobs.push(spawnFighter(G.lineup[0][slot], 0, slot, slot === 0));
      })(s);
    }
    for (var s2 = 0; s2 < 3; s2++) {
      (function (slot) {
        jobs.push(spawnFighter(G.lineup[1][slot], 1, slot, false));
      })(s2);
    }
    return Promise.all(jobs).then(function (list) {
      if (token !== G.waitingToken) {
        list.forEach(function (f) { arenaScene.remove(f.holder); arenaScene.remove(f.hpBar.sprite); if (f.blob) arenaScene.remove(f.blob); });
        return null;
      }
      fighters = list;
      var pa = 0, pb = 0;
      fighters.forEach(function (f) {
        if (f.team === 0) { f.yaw = Math.PI; placeFighter(f, spawnsA[pa++ % 3]); }
        else { f.yaw = 0; placeFighter(f, spawnsB[pb++ % 3]); }
      });
      var player = fighters.filter(function (f) { return f.isPlayer; })[0];
      var m = {
        player: player, score: [0, 0], time: 0, countdown: 3.4, ended: false, pendingEnd: 0,
        shots: 0, hits: 0, kills: 0, spawnCursor: [3, 3], winner: -1,
        fps: { frames: 0, elapsed: 0, avg: 0, min: 999, max: 0, lastT: 0 },
        camPos: new THREE.Vector3(), camInit: false
      };
      return m;
    });
  }

  function cleanupFighters() {
    fighters.forEach(function (f) {
      try { arenaScene.remove(f.holder); arenaScene.remove(f.hpBar.sprite); if (f.blob) arenaScene.remove(f.blob); } catch (e) {}
      f.alive = false;
    });
    fighters = [];
  }

  function endMatch(winner) {
    if (!match) return;
    match.ended = true;
    match.winner = winner;
    match.running = false;
    G.state = 'result';
    var win = winner === 0;
    $('resTitle').textContent = win ? 'فزت! 🏆' : 'خسرت';
    $('resTitle').className = win ? 'win' : 'lose';
    $('resScore').textContent = match.score[0] + ' — ' + match.score[1];
    $('resMeta').textContent = 'الوقت ' + fmtTime(match.time) + ' · قتلاتك ' + match.kills + ' · أول فريق لـ١٠';
    showScreen('result');
    if (win) Sfx.win(); else Sfx.lose();
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    return pad2(Math.floor(sec / 60)) + ':' + pad2(sec % 60);
  }

  function beginArena(m) {
    match = m;
    G.state = 'arena';
    G.paused = false;
    input.camYaw = Math.PI; input.camYawTarget = Math.PI;
    input.joyX = 0; input.joyY = 0; input.btnFire = false; input.mouseFire = false; input.jumpReq = false;
    input.keys = {};
    resetJoystick();
    showScreen('hud');
    $('scoreA').textContent = '0'; $('scoreB').textContent = '0';
    $('timer').textContent = '00:00';
    $('feed').innerHTML = '';
    $('hpLabel').textContent = m.player.def.ar + ' • 100';
    $('hpFill').style.width = '100%';
    $('hpBar').classList.remove('low');
    $('respawnMsg').style.display = 'none';
    $('countdown').style.display = 'flex';
    $('cdNum').textContent = '3';
    $('cdTxt').textContent = 'استعد!';
    match._lastCd = 99;
    match._beep = 4;
    var p = m.player;
    match.camPos.set(p.x, 2.1, p.z + 4.2);
    match.camInit = true;
    match.running = true;
  }

  // ---------- shooting helpers ----------
  function segHitsBox(x0, z0, x1, z1, b) {
    var dx = x1 - x0, dz = z1 - z0;
    var tmin = 0, tmax = 1, t1, t2, tmp;
    if (Math.abs(dx) < 1e-9) { if (x0 < b.minX || x0 > b.maxX) return false; }
    else {
      t1 = (b.minX - x0) / dx; t2 = (b.maxX - x0) / dx;
      if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    }
    if (Math.abs(dz) < 1e-9) { if (z0 < b.minZ || z0 > b.maxZ) return false; }
    else {
      t1 = (b.minZ - z0) / dz; t2 = (b.maxZ - z0) / dz;
      if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    }
    return true;
  }

  function losClear(ax, az, bx, bz) {
    for (var i = 0; i < colliders.length; i++) {
      var b = colliders[i];
      if (b.maxY < EYE_H) continue;
      if (segHitsBox(ax, az, bx, bz, b)) return false;
    }
    return true;
  }

  function shotRaycast(ox, oz, dx, dz, range, shooterTeam) {
    var tBest = range;
    for (var i = 0; i < colliders.length; i++) {
      var b = colliders[i];
      if (b.maxY < EYE_H) continue;
      var tmin = 0, tmax = 1, t1, t2, tmp, dx0 = dx * range, dz0 = dz * range;
      var ok = true;
      if (Math.abs(dx0) < 1e-9) { if (ox < b.minX || ox > b.maxX) ok = false; }
      else {
        t1 = (b.minX - ox) / dx0; t2 = (b.maxX - ox) / dx0;
        if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; }
        tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
        if (tmin > tmax) ok = false;
      }
      if (ok) {
        if (Math.abs(dz0) < 1e-9) { if (oz < b.minZ || oz > b.maxZ) ok = false; }
        else {
          t1 = (b.minZ - oz) / dz0; t2 = (b.maxZ - oz) / dz0;
          if (t1 > t2) { tmp = t1; t1 = t2; t2 = tmp; }
          tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
          if (tmin > tmax) ok = false;
        }
      }
      if (ok && tmin > 0) { var tb = tmin * range; if (tb < tBest) tBest = tb; }
    }
    var hitF = null, hitT = tBest;
    for (var j = 0; j < fighters.length; j++) {
      var f = fighters[j];
      if (!f.alive || f.team === shooterTeam) continue;
      var ex = f.x - ox, ez = f.z - oz;
      var bq = ex * dx + ez * dz;
      var cq = ex * ex + ez * ez - 0.5 * 0.5;
      var disc = bq * bq - cq;
      if (disc < 0) continue;
      var sq = Math.sqrt(disc);
      var tt = bq - sq; if (tt < 0) tt = bq + sq;
      if (tt >= 0 && tt < hitT) { hitT = tt; hitF = f; }
    }
    return { t: hitT, fighter: hitF };
  }

  function fireShot(shooter, dx, dz, dmg) {
    match.shots++;
    var ox = shooter.x + dx * 0.55, oz = shooter.z + dz * 0.55;
    var res = shotRaycast(ox, oz, dx, dz, 42, shooter.team);
    var hx = ox + dx * res.t, hz = oz + dz * res.t;
    spawnTracer(ox, shooter.y + EYE_H, oz, hx, EYE_H, hz, shooter.team);
    if (res.fighter) {
      match.hits++;
      spawnSpark(hx, EYE_H, hz, false);
      damageFighter(res.fighter, dmg, shooter);
      if (res.fighter.ai && !res.fighter.isPlayer && res.fighter.hp < 70) res.fighter.ai.forceCover = 1.8;
    } else {
      spawnSpark(hx, EYE_H, hz, false);
    }
    shooter.attackT = 0.22;
    triggerAttackAnim(shooter);
    Sfx.shoot(shooter !== match.player);
  }

  function playerAim(p) {
    var fx0 = Math.sin(p.yaw), fz0 = Math.cos(p.yaw);
    var best = null, bestAng = 0.24;
    for (var i = 0; i < fighters.length; i++) {
      var e = fighters[i];
      if (!e.alive || e.team === p.team) continue;
      var dx = e.x - p.x, dz = e.z - p.z;
      var d = Math.sqrt(dx * dx + dz * dz);
      if (d < 0.01 || d > 36) continue;
      var dot = (dx * fx0 + dz * fz0) / d;
      if (dot <= 0) continue;
      var ang = Math.acos(clamp(dot, -1, 1));
      if (ang < bestAng && losClear(p.x, p.z, e.x, e.z)) { bestAng = ang; best = e; }
    }
    if (best) {
      var bx = best.x - p.x, bz = best.z - p.z;
      var bl = Math.sqrt(bx * bx + bz * bz) || 1;
      return { x: bx / bl, z: bz / bl, target: best };
    }
    return { x: fx0, z: fz0, target: null };
  }

  function damageFighter(target, dmg, attacker) {
    if (!target.alive || target.invuln > 0 || !match || match.ended) return;
    target.hp -= dmg;
    target.lastDamageT = match.time;
    target.hpBar.update(Math.max(0, target.hp), target.maxHp);
    if (target.isPlayer) {
      updateHudHp();
      flashDamage();
      Sfx.hurt();
    } else if (attacker && attacker.isPlayer) {
      Sfx.hit();
    }
    if (target.hp <= 0) {
      target.hp = 0;
      killFighter(target, attacker);
    }
  }

  function killFighter(victim, attacker) {
    if (!victim.alive) return;
    victim.alive = false;
    victim.respawnT = 3.0;
    victim.holder.visible = false;
    victim.hpBar.sprite.visible = false;
    if (victim.blob) victim.blob.visible = false;
    var kt = attacker ? attacker.team : 1 - victim.team;
    match.score[kt]++;
    if (attacker === match.player) match.kills++;
    addFeed(attacker, victim);
    updateScoreHud();
    if (victim.isPlayer) { Sfx.death(); $('respawnMsg').style.display = 'block'; }
    if (attacker === match.player) Sfx.kill(); else if (!victim.isPlayer) Sfx.hit();
    if (match.score[kt] >= WIN_SCORE && !match.ended) {
      match.pendingEnd = 1.0;
    }
  }

  function respawnFighter(f) {
    var team = f.team;
    var idx = match.spawnCursor[team]++;
    var sp = (team === 0 ? spawnsA : spawnsB)[idx % 3];
    f.x = sp.x; f.z = sp.z; f.y = 0; f.vy = 0; f.onGround = true;
    f.hp = f.maxHp; f.alive = true; f.invuln = 1.6; f.respawnT = 0;
    f.attackT = 0; f.fireCd = 0.6;
    f.yaw = team === 0 ? Math.PI : 0;
    if (f.isPlayer) { input.camYaw = Math.PI; input.camYawTarget = Math.PI; $('respawnMsg').style.display = 'none'; }
    f.ai.state = 'advance'; f.ai.t = 0; f.ai.cover = null;
    f.holder.visible = true; f.hpBar.sprite.visible = true;
    if (f.blob) { f.blob.visible = true; f.blob.position.set(f.x, 0.03, f.z); }
    f.hpBar.update(f.hp, f.maxHp);
    f.holder.position.set(f.x, 0, f.z);
    f.holder.rotation.y = f.yaw;
    f.hpBar.sprite.position.set(f.x, 2.15, f.z);
    spawnSpark(f.x, 1.0, f.z, true);
    Sfx.respawn();
    if (f.isPlayer) updateHudHp();
  }

  function triggerAttackAnim(f) {
    if (f.anims.attack && f.mixer) {
      var act = f.actions.attack;
      if (!act) { act = f.mixer.clipAction(f.anims.attack); f.actions.attack = act; act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; }
      act.reset(); act.fadeIn(0.05).play();
      if (f.curAct && f.curAct !== act) f.curAct.fadeOut(0.08);
      f.curAct = act; f.curKey = 'attack';
    }
  }

  function setAction(f, key) {
    var clip = f.anims[key];
    if (!clip) { f.curKey = key; return; }
    if (f.curKey === key) return;
    var act = f.actions[key];
    if (!act) { act = f.mixer.clipAction(clip); f.actions[key] = act; }
    act.reset();
    if (key === 'attack') { act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true; }
    else act.setLoop(THREE.LoopRepeat, Infinity);
    act.fadeIn(0.12).play();
    if (f.curAct && f.curAct !== act) f.curAct.fadeOut(0.12);
    f.curAct = act; f.curKey = key;
  }

  function updateAnim(f, dt) {
    if (f.attackT > 0) f.attackT -= dt;
    var running = f.moving;
    var want = 'idle';
    if (f.attackT > 0 && f.anims.attack) want = 'attack';
    else if (running) want = 'run';
    if (want === 'run' && !f.anims.run) want = 'idle';
    if (want === 'attack' && f.curKey !== 'attack') { /* handled in trigger */ }
    else if (want !== 'attack') setAction(f, want);
    if (f.mixer) f.mixer.update(dt);

    f.bobT += dt;
    var wrap = f.wrap;
    wrap.position.z = 0;
    if (f.attackT > 0 && !f.anims.attack) {
      var k = Math.sin(Math.PI * clamp(1 - f.attackT / 0.22, 0, 1));
      wrap.position.z = k * 0.22;
    }
    if (running && !f.anims.run) {
      wrap.position.y = Math.abs(Math.sin(f.bobT * 11)) * 0.07;
      wrap.rotation.x = 0.1;
    } else {
      wrap.position.y = Math.sin(f.bobT * 1.8) * 0.012;
      wrap.rotation.x = 0;
    }
    if (!f.alive) return;
    f.holder.position.set(f.x, f.y, f.z);
    f.holder.rotation.y = f.yaw;
    f.hpBar.sprite.position.set(f.x, f.y + 2.15, f.z);
    if (f.blob) f.blob.position.set(f.x, f.y + 0.03, f.z);
  }

  // ---------- movement & collision ----------
  function blockedAt(x, z, yFeet) {
    for (var i = 0; i < colliders.length; i++) {
      var b = colliders[i];
      if (yFeet + 0.12 >= b.maxY) continue;
      var cx = clamp(x, b.minX, b.maxX), cz = clamp(z, b.minZ, b.maxZ);
      var dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz < PLAYER_RADIUS * PLAYER_RADIUS) return true;
    }
    return false;
  }

  function moveFighter(f, dx, dz) {
    if (dx !== 0) {
      var nx = f.x + dx;
      if (!blockedAt(nx, f.z, f.y)) f.x = nx;
      else {
        var sx = f.x + dx * 0.35;
        if (!blockedAt(sx, f.z, f.y)) f.x = sx;
      }
    }
    if (dz !== 0) {
      var nz = f.z + dz;
      if (!blockedAt(f.x, nz, f.y)) f.z = nz;
      else {
        var sz = f.z + dz * 0.35;
        if (!blockedAt(f.x, sz, f.y)) f.z = sz;
      }
    }
    f.x = clamp(f.x, -19.4, 19.4);
    f.z = clamp(f.z, -14.4, 14.4);
  }

  function supportAt(x, z, yFeet) {
    var h = 0;
    for (var i = 0; i < colliders.length; i++) {
      var b = colliders[i];
      if (b.kind === 'wall') continue;
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) {
        if (b.maxY <= yFeet + 0.4 && b.maxY > h) h = b.maxY;
      }
    }
    return h;
  }

  function verticalUpdate(f, dt) {
    var sup = supportAt(f.x, f.z, f.y);
    if (f.onGround && f.y <= sup + 0.02) {
      f.y = sup; f.vy = 0; f.onGround = true;
    } else {
      f.vy -= 22 * dt;
      f.y += f.vy * dt;
      if (f.y <= sup) { f.y = sup; f.vy = 0; f.onGround = true; }
      else f.onGround = false;
      if (f.y < 0) { f.y = 0; f.vy = 0; f.onGround = true; }
    }
  }

  // ---------- bots ----------
  function pickTarget(bot) {
    var best = null, bd = 1e9;
    for (var i = 0; i < fighters.length; i++) {
      var f = fighters[i];
      if (!f.alive || f.team === bot.team) continue;
      var d = dist2(bot.x, bot.z, f.x, f.z);
      if (d < bd) { bd = d; best = f; }
    }
    return best;
  }

  function pickCover(bot, target) {
    var best = null, bd = 1e9;
    for (var i = 0; i < coverPoints.length; i++) {
      var c = coverPoints[i];
      var d = dist2(bot.x, bot.z, c.x, c.z);
      if (d > bd) continue;
      if (dist2(c.x, c.z, target.x, target.z) < 81) continue;
      if (losClear(c.x, c.z, target.x, target.z)) continue;
      bd = d; best = c;
    }
    return best;
  }

  function botShoot(bot, target) {
    bot.fireCd = rand(0.55, 0.9);
    var dx = target.x - bot.x, dz = target.z - bot.z;
    var ang = Math.atan2(dx, dz) + rand(-0.11, 0.11);
    bot.yaw = Math.atan2(dx, dz);
    fireShot(bot, Math.sin(ang), Math.cos(ang), 15);
  }

  function updateBot(b, dt) {
    if (!b.alive) return;
    b.ai.t -= dt;
    b.fireCd -= dt;
    if (b.invuln > 0) b.invuln -= dt;
    if (match.time - b.lastDamageT > 5 && b.hp < b.maxHp) {
      b.hp = Math.min(b.maxHp, b.hp + 9 * dt);
      b.hpBar.update(b.hp, b.maxHp);
    }
    if (b.ai.t <= 0) {
      b.ai.t = 0.32 + Math.random() * 0.18;
      b.target = pickTarget(b);
      if (Math.random() < 0.35) b.ai.strafe = (Math.random() < 0.5 ? 1 : -1);
    }
    if (b.ai.forceCover > 0) b.ai.forceCover -= dt;
    var target = b.target && b.target.alive ? b.target : (b.target = pickTarget(b));
    if (!target) { b.moving = false; return; }

    var dx = target.x - b.x, dz = target.z - b.z;
    var dist = Math.sqrt(dx * dx + dz * dz) || 0.001;
    var nx = dx / dist, nz = dz / dist;
    var los = losClear(b.x, b.z, target.x, target.z);

    if (b.hp < 32) b.ai.state = 'flee';
    else if (b.ai.forceCover > 0 || (b.hp < 62 && los && dist < 15)) {
      if (b.ai.state !== 'cover') { b.ai.cover = null; b.ai.state = 'cover'; }
    } else if (b.ai.state === 'flee' && b.hp < 48) { /* stay fleeing */ }
    else if (los && dist < 24) b.ai.state = 'fight';
    else b.ai.state = 'advance';

    var vx = 0, vz = 0, speed = 4.2, faceTarget = false;
    if (b.ai.state === 'flee') {
      if (dist < 3) { b.ai.strafe = (Math.random() < 0.5 ? 1 : -1); }
      vx = -nx + (nz * b.ai.strafe * 0.5); vz = -nz + (-nx * b.ai.strafe * 0.5);
      speed = 4.8;
      if (dist > 15 && match.time - b.lastDamageT > 2.5) { b.ai.state = 'advance'; }
    } else if (b.ai.state === 'cover') {
      if (!b.ai.cover || dist2(b.x, b.z, b.ai.cover.x, b.ai.cover.z) < 0.64) {
        b.ai.cover = pickCover(b, target);
      }
      if (b.ai.cover) {
        var cdx = b.ai.cover.x - b.x, cdz = b.ai.cover.z - b.z;
        var cd = Math.sqrt(cdx * cdx + cdz * cdz) || 1;
        vx = cdx / cd; vz = cdz / cd; speed = 4.4;
        if (cd < 0.6) { vx = 0; vz = 0; b.moving = false; }
      } else {
        vx = -nx + nz * b.ai.strafe * 0.8; vz = -nz - nx * b.ai.strafe * 0.8; speed = 4.4;
      }
      faceTarget = true;
    } else if (b.ai.state === 'fight') {
      var radial = dist > 11 ? 1 : (dist < 5.5 ? -0.9 : 0);
      vx = nx * radial + (-nz) * b.ai.strafe;
      vz = nz * radial + (nx) * b.ai.strafe;
      speed = 3.5;
      faceTarget = true;
    } else {
      var av = Math.cos(b.ai.avoid), sv = Math.sin(b.ai.avoid);
      vx = nx * av - nz * sv;
      vz = nz * av + nx * sv;
      speed = 4.5;
      if ((match.time + b.slot) % 1.4 < 0.05) b.ai.avoid = rand(-0.7, 0.7);
    }

    for (var i = 0; i < fighters.length; i++) {
      var o = fighters[i];
      if (o === b || !o.alive || o.team !== b.team) continue;
      var sx = b.x - o.x, sz = b.z - o.z;
      var sd2 = sx * sx + sz * sz;
      if (sd2 < 1.7 * 1.7 && sd2 > 0.0001) {
        var sd = Math.sqrt(sd2);
        vx += (sx / sd) * 0.7; vz += (sz / sd) * 0.7;
      }
    }

    var vl = Math.sqrt(vx * vx + vz * vz);
    if (vl > 0.05) {
      vx /= vl; vz /= vl;
      moveFighter(b, vx * speed * dt, vz * speed * dt);
      b.moving = true;
    } else b.moving = false;
    verticalUpdate(b, dt);
    if (faceTarget) b.yaw = Math.atan2(dx, dz);
    else if (vl > 0.05) b.yaw = Math.atan2(vx, vz);

    if (los && dist < 25 && b.fireCd <= 0 && !match.ended) {
      botShoot(b, target);
    } else if (los && dist < 9 && b.ai.state === 'flee' && b.fireCd <= 0) {
      botShoot(b, target);
    }
    updateAnim(b, dt);
  }

  // ---------- player ----------
  function updatePlayer(p, dt) {
    if (p.invuln > 0) p.invuln -= dt;
    if (match.time - p.lastDamageT > 5 && p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + 10 * dt);
      updateHudHp();
    }
    p.yaw = input.camYaw;
    var fwdX = Math.sin(p.yaw), fwdZ = Math.cos(p.yaw);
    var rgtX = -Math.cos(p.yaw), rgtZ = Math.sin(p.yaw);
    var mx = input.joyX, my = input.joyY;
    var k = input.keys;
    if (k['KeyW'] || k['ArrowUp']) my += 1;
    if (k['KeyS'] || k['ArrowDown']) my -= 1;
    if (k['KeyD'] || k['ArrowRight']) mx += 1;
    if (k['KeyA'] || k['ArrowLeft']) mx -= 1;
    var l = Math.sqrt(mx * mx + my * my);
    if (l > 1) { mx /= l; my /= l; }
    var spd = 5.5;
    var vx = fwdX * my + rgtX * mx, vz = fwdZ * my + rgtZ * mx;
    if (Math.abs(vx) + Math.abs(vz) > 0.05) {
      moveFighter(p, vx * spd * dt, vz * spd * dt);
      p.moving = true;
    } else p.moving = false;

    if (input.jumpReq) {
      input.jumpReq = false;
      if (p.onGround) { p.vy = 7.7; p.onGround = false; Sfx.jump(); }
    }
    verticalUpdate(p, dt);

    p.fireCd -= dt;
    if ((input.btnFire || input.mouseFire || k['KeyF']) && p.fireCd <= 0) {
      p.fireCd = 0.26;
      var aim = playerAim(p);
      fireShot(p, aim.x, aim.z, 22);
    }
    updateAnim(p, dt);
  }

  function updateCamera(p, dt) {
    input.camYaw += (input.camYawTarget - input.camYaw) * Math.min(1, dt * 16);
    var fwdX = Math.sin(input.camYaw), fwdZ = Math.cos(input.camYaw);
    var rgtX = -Math.cos(input.camYaw), rgtZ = Math.sin(input.camYaw);
    var dist = 3.9, height = 1.85, shoulder = 0.55;
    var tx = p.x + fwdX * 5.2 + rgtX * 0.55;
    var ty = p.y + 1.15;
    var tz = p.z + fwdZ * 5.2 + rgtZ * 0.55;
    var dx = p.x - fwdX * dist + rgtX * shoulder;
    var dy = p.y + height;
    var dz = p.z - fwdZ * dist + rgtZ * shoulder;
    dx = clamp(dx, -19.5, 19.5); dz = clamp(dz, -14.55, 14.55); dy = Math.max(0.7, dy);
    if (!match.camInit) { match.camPos.set(dx, dy, dz); match.camInit = true; }
    var k = 1 - Math.exp(-dt * 12);
    match.camPos.x += (dx - match.camPos.x) * k;
    match.camPos.y += (dy - match.camPos.y) * k;
    match.camPos.z += (dz - match.camPos.z) * k;
    arenaCam.position.copy(match.camPos);
    arenaCam.lookAt(tx, ty, tz);
  }

  // ---------- HUD ----------
  function updateHudHp() {
    if (!match || !match.player) return;
    var p = match.player;
    var hp = Math.max(0, Math.round(p.hp));
    $('hpLabel').textContent = p.def.ar + ' • ' + hp;
    $('hpFill').style.width = clamp(p.hp, 0, 100) + '%';
    $('hpBar').classList.toggle('low', p.hp < 35);
  }
  var dmgFlashT = 0;
  function flashDamage() {
    dmgFlashT = 0.22;
    $('dmgFlash').style.opacity = '1';
  }
  function updateScoreHud() {
    $('scoreA').textContent = String(match.score[0]);
    $('scoreB').textContent = String(match.score[1]);
  }
  function addFeed(killer, victim) {
    var kName = killer ? killer.def.ar : '؟', vName = victim.def.ar;
    var kCls = killer && killer.team === 1 ? 'kb' : 'ka';
    var vCls = victim.team === 1 ? 'kb' : 'ka';
    var row = document.createElement('div');
    row.className = 'feedRow';
    row.innerHTML = '<span class="' + kCls + '">' + kName + '</span><span class="x">⚔</span><span class="' + vCls + '">' + vName + '</span>';
    var f = $('feed');
    f.appendChild(row);
    while (f.children.length > 3) f.removeChild(f.firstChild);
    setTimeout(function () { if (row.parentNode) row.parentNode.removeChild(row); }, 4500);
  }

  // =====================================================================
  //  INPUT
  // =====================================================================
  var joyPointer = null, joyCenter = { x: 0, y: 0 };

  function resetJoystick() {
    input.joyX = 0; input.joyY = 0;
    var knob = $('joyKnob');
    if (knob) knob.style.transform = 'translate(0px,0px)';
    var j = $('joy'); if (j) j.classList.remove('on');
  }

  function bindInput() {
    window.addEventListener('keydown', function (e) {
      if (e.repeat) return;
      input.keys[e.code] = true;
      if (e.code === 'Space' && G.state === 'arena') { input.jumpReq = true; e.preventDefault(); }
      if (e.code === 'Escape' && G.state === 'arena') togglePause();
      Sfx.init();
    });
    window.addEventListener('keyup', function (e) { input.keys[e.code] = false; });
    window.addEventListener('blur', function () { input.keys = {}; input.btnFire = false; input.mouseFire = false; });

    var dragId = null, lastX = 0;
    canvas.addEventListener('pointerdown', function (e) {
      Sfx.init();
      if (G.state !== 'arena' || G.paused) return;
      dragId = e.pointerId; lastX = e.clientX;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      if (e.pointerType === 'mouse') input.mouseFire = true;
      e.preventDefault();
    });
    canvas.addEventListener('pointermove', function (e) {
      if (dragId !== e.pointerId) return;
      var dx = e.clientX - lastX; lastX = e.clientX;
      input.camYawTarget -= dx * 0.0052;
    });
    function endDrag(e) {
      if (dragId !== e.pointerId) return;
      dragId = null;
      if (e.pointerType === 'mouse') input.mouseFire = false;
    }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    var joy = $('joy'), knob = $('joyKnob');
    joy.addEventListener('pointerdown', function (e) {
      Sfx.init();
      if (G.state !== 'arena' || G.paused) return;
      joyPointer = e.pointerId;
      var r = joy.getBoundingClientRect();
      joyCenter.x = r.left + r.width / 2; joyCenter.y = r.top + r.height / 2;
      try { joy.setPointerCapture(e.pointerId); } catch (err) {}
      joy.classList.add('on');
      updateJoy(e);
      e.preventDefault(); e.stopPropagation();
    });
    joy.addEventListener('pointermove', function (e) {
      if (joyPointer !== e.pointerId) return;
      updateJoy(e);
      e.preventDefault(); e.stopPropagation();
    });
    function joyEnd(e) {
      if (joyPointer !== e.pointerId) return;
      joyPointer = null;
      resetJoystick();
    }
    joy.addEventListener('pointerup', joyEnd);
    joy.addEventListener('pointercancel', joyEnd);
    function updateJoy(e) {
      var max = 40;
      var dx = e.clientX - joyCenter.x, dy = e.clientY - joyCenter.y;
      var len = Math.sqrt(dx * dx + dy * dy);
      if (len > max) { dx = dx / len * max; dy = dy / len * max; len = max; }
      knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      input.joyX = dx / max;
      input.joyY = -dy / max;
    }

    var fireBtn = $('fireBtn');
    fireBtn.addEventListener('pointerdown', function (e) {
      Sfx.init();
      input.btnFire = true; fireBtn.classList.add('on');
      try { fireBtn.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault(); e.stopPropagation();
    });
    function fireEnd(e) { input.btnFire = false; fireBtn.classList.remove('on'); if (e) e.preventDefault(); }
    fireBtn.addEventListener('pointerup', fireEnd);
    fireBtn.addEventListener('pointercancel', fireEnd);
    fireBtn.addEventListener('pointerleave', function () { input.btnFire = false; fireBtn.classList.remove('on'); });

    var jumpBtn = $('jumpBtn');
    jumpBtn.addEventListener('pointerdown', function (e) {
      Sfx.init();
      input.jumpReq = true;
      e.preventDefault(); e.stopPropagation();
    });

    $('startBtn').addEventListener('click', function () { startWaiting(); });
    $('waitCancel').addEventListener('click', function () { G.waitingToken++; returnToLobby(); });
    $('pauseBtn').addEventListener('click', function () { togglePause(); });
    $('resumeBtn').addEventListener('click', function () { togglePause(false); });
    $('pauseLobbyBtn').addEventListener('click', function () { togglePause(false); returnToLobby(); });
    $('againBtn').addEventListener('click', function () { rematch(); });
    $('lobbyBtn').addEventListener('click', function () { returnToLobby(); });
    $('qualityBtn').addEventListener('click', function () {
      var order = ['low', 'medium', 'high'];
      var nq = order[(order.indexOf(G.quality) + 1) % 3];
      G.quality = nq;
      try { localStorage.setItem('a4_quality', nq); } catch (e) {}
      applyQuality();
      $('qualityBtn').innerHTML = 'الرسوميات: <b>' + qLabel(nq) + '</b>';
      Sfx.ui();
    });
    window.addEventListener('resize', onResize);
  }

  function onResize() {
    var w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    if (lobbyCam) { layoutLobbyCamera(); }
    if (arenaCam) { arenaCam.aspect = w / Math.max(1, h); arenaCam.updateProjectionMatrix(); }
  }

  function applyQuality() {
    var q = G.quality;
    var dpr = Math.min(window.devicePixelRatio || 1, q === 'low' ? 1 : (q === 'medium' ? 1.25 : 1.75));
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    if (arenaSun) {
      arenaSun.castShadow = q !== 'low';
      var ms = q === 'high' ? 2048 : 1024;
      if (arenaSun.shadow.mapSize.x !== ms) {
        arenaSun.shadow.mapSize.set(ms, ms);
        if (arenaSun.shadow.map) { arenaSun.shadow.map.dispose(); arenaSun.shadow.map = null; }
      }
    }
    if (lobbySun) lobbySun.castShadow = q !== 'low';
  }

  function togglePause(force) {
    if (G.state !== 'arena') return;
    G.paused = force === undefined ? !G.paused : !!force;
    $('pause').classList.toggle('hidden', !G.paused);
    if (G.paused) { input.btnFire = false; input.mouseFire = false; resetJoystick(); }
  }

  function findIdByAsset(asset) {
    for (var k in G.assets) if (G.assets[k] === asset) return k;
    return 'naruto';
  }

  function returnToLobby() {
    G.paused = false;
    match = null;
    cleanupFighters();
    G.state = 'lobby';
    $('pause').classList.add('hidden');
    $('result').classList.add('hidden');
    showScreen('lobby');
    showPreview(findIdByAsset(G.selectedPreview));
  }

  function rematch() {
    $('result').classList.add('hidden');
    showScreen('waiting');
    G.state = 'waiting';
    G.waitingToken++;
    var token = G.waitingToken;
    buildWaitingRows();
    var rowsA = $('waitA').children, rowsB = $('waitB').children;
    var order = [['A', 0], ['B', 0], ['A', 1], ['B', 1], ['A', 2], ['B', 2]];
    var ready = 0;
    var arenaPromise = prepareArenaMatch(token);
    order.forEach(function (pair, i) {
      setTimeout(function () {
        if (token !== G.waitingToken) return;
        var row = (pair[0] === 'A' ? rowsA : rowsB)[pair[1]];
        if (row) { row.classList.remove('pending'); row.classList.add('ready'); row.querySelector('.st').textContent = 'جاهز ✓'; }
        ready++;
        $('waitTitle').textContent = 'جاري البحث عن لاعبين… ' + arNum(ready) + '/٦';
        recountWaiting();
        $('waitFill').style.width = (ready / 6 * 100) + '%';
        Sfx.beep(false);
        if (ready >= 6) {
          $('waitTitle').textContent = 'اكتمل الفريقان ٦/٦ — جاري بدء المعركة…';
          arenaPromise.then(function (m) { if (token === G.waitingToken && m) beginArena(m); });
        }
      }, 140 + i * 150);
    });
  }

  // =====================================================================
  //  MAIN LOOP
  // =====================================================================
  var lastT = performance.now();

  function frame(now) {
    requestAnimationFrame(frame);
    var rawDt = (now - lastT) / 1000;
    lastT = now;
    var dt = Math.min(0.1, rawDt);

    if (G.state === 'lobby') {
      lobbyT += dt;
      if (G.selectedPreview) {
        var ap = G.selectedPreview;
        ap.wrap.rotation.y = ap.baseYaw + Math.sin(lobbyT * 0.8) * 0.55;
        if (ap.mixer) ap.mixer.update(dt);
      }
      renderer.render(lobbyScene, lobbyCam);
      return;
    }

    if (G.state === 'arena' || G.state === 'result') {
      if (match) {
        var paused = G.paused || G.state === 'result';
        if (!paused) {
          if (match.countdown > 0) {
            match.countdown -= dt;
            var n = Math.ceil(match.countdown);
            if (n !== match._lastCd) {
              match._lastCd = n;
              if (n > 0) { $('cdNum').textContent = String(n); $('cdTxt').textContent = n === 1 ? 'استعد!' : '…'; Sfx.beep(false); }
            }
            if (match.countdown <= 0) {
              $('countdown').style.display = 'none';
              Sfx.beep(true);
            }
          } else {
            match.time += dt;
            if (match.pendingEnd > 0 && match.score[0] < WIN_SCORE && match.score[1] < WIN_SCORE) match.pendingEnd = 0;
            if (match.pendingEnd > 0) {
              match.pendingEnd -= dt;
              if (match.pendingEnd <= 0) {
                var w = match.score[0] >= WIN_SCORE ? 0 : (match.score[1] >= WIN_SCORE ? 1 : (match.score[0] >= match.score[1] ? 0 : 1));
                endMatch(w);
              }
            }
            for (var i = 0; i < fighters.length; i++) {
              var f = fighters[i];
              if (f.isPlayer) {
                if (f.alive) updatePlayer(f, dt);
              } else if (f.alive) {
                updateBot(f, dt);
              }
              if (!f.alive) {
                f.respawnT -= dt;
                if (f.isPlayer) {
                  var rn = Math.max(0, Math.ceil(f.respawnT));
                  $('respawnNum').textContent = String(rn);
                }
                if (f.respawnT <= 0) respawnFighter(f);
              }
            }
            if (match.player) updateCamera(match.player, dt);
            match._hudT = (match._hudT || 0) + dt;
            if (match._hudT > 0.2) { match._hudT = 0; $('timer').textContent = fmtTime(match.time); }
            var fp = match.fps;
            if (match.countdown <= 0) {
              fp.frames++; fp.elapsed += rawDt;
              var ms = rawDt * 1000;
              if (ms < fp.min) fp.min = ms;
              if (ms > fp.max) fp.max = ms;
              if (fp.elapsed >= 1) { fp.avg = fp.frames / fp.elapsed; fp.frames = 0; fp.elapsed = 0; }
            }
          }
          updateFx(dt);
        }
        if (dmgFlashT > 0) {
          dmgFlashT -= dt;
          if (dmgFlashT <= 0) $('dmgFlash').style.opacity = '0';
        }
        renderer.render(arenaScene, arenaCam);
      }
      return;
    }

    if (G.state === 'waiting') {
      renderer.render(lobbyScene, lobbyCam);
      return;
    }
  }

  // =====================================================================
  //  BOOT
  // =====================================================================
  function onAllLoaded(t0) {
    G.loadMs = Date.now() - t0;
    $('loadMsg').textContent = 'جهّزنا الردهة!';
    buildLobbyUI();
    showPreview(G.lineup[0][0] || ROSTER[0].id);
    try {
      var saved = localStorage.getItem('a4_quality');
      if (saved === 'low' || saved === 'medium' || saved === 'high') G.quality = saved;
    } catch (e) {}
    applyQuality();
    G.loaded = true;
    G.state = 'lobby';
    showScreen('lobby');
    setTimeout(function () { $('loading').classList.add('hidden'); }, 60);
  }

  bindInput();
  loadAllAssets();
  requestAnimationFrame(frame);

  // ---------------- test API ----------------
  window.__game = {
    get loaded() { return G.loaded; },
    get state() { return G.state; },
    get progress() { return G.loadProgress; },
    get loadMs() { return G.loadMs; },
    get quality() { return G.quality; },
    get roster() { return ROSTER.map(function (r) { var a = G.assets[r.id]; return { id: r.id, ar: r.ar, ok: !!(a && a.ok), thumb: !!(a && a.thumb), err: a && a.err || null }; }); },
    get lineup() { return [G.lineup[0].slice(), G.lineup[1].slice()]; },
    get activeSlot() { return G.activeSlot; },
    get errors() { return G.errors.slice(); },
    get status() {
      if (!match) return { state: G.state, match: null };
      var p = match.player;
      return {
        state: G.state, scores: match.score.slice(), time: match.time, countdown: match.countdown,
        shots: match.shots, hits: match.hits, kills: match.kills, ended: match.ended, winner: match.winner,
        player: p ? { id: p.id, x: p.x, y: p.y, z: p.z, hp: p.hp, alive: p.alive, yaw: p.yaw, fireCd: p.fireCd, respawnT: p.respawnT, invuln: p.invuln } : null,
        fighters: fighters.map(function (f) { return { id: f.id, team: f.team, isPlayer: f.isPlayer, x: +f.x.toFixed(2), z: +f.z.toFixed(2), y: +f.y.toFixed(2), hp: +f.hp.toFixed(0), alive: f.alive, state: f.ai.state, yaw: +f.yaw.toFixed(2) }; }),
        fps: { avg: match.fps.avg, minMs: match.fps.min, maxMs: match.fps.max },
        render: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles },
        camera: { x: arenaCam.position.x, y: arenaCam.position.y, z: arenaCam.position.z, yaw: input.camYaw },
        feed: $('feed').children.length
      };
    },
    api: {
      activate: function (slot) { setActiveSlot(slot); },
      assign: function (id) { assignToSlot(G.activeSlot, id); },
      fire: function (on) { input.btnFire = !!on; },
      move: function (x, y) { input.joyX = x || 0; input.joyY = y || 0; },
      look: function (yaw) { input.camYawTarget = yaw; input.camYaw = yaw; },
      jump: function () { input.jumpReq = true; },
      start: function () { startWaiting(); },
      rematch: function () { rematch(); },
      lobby: function () { G.waitingToken++; returnToLobby(); },
      endMatch: function (winner) {
        if (!match) return;
        match.score[winner] = WIN_SCORE;
        updateScoreHud();
        endMatch(winner);
      }
    },
    debug: {
      killPlayer: function () {
        if (!match) return;
        var e = null;
        for (var i = 0; i < fighters.length; i++) if (fighters[i].team === 1 && fighters[i].alive) { e = fighters[i]; break; }
        damageFighter(match.player, 9999, e);
      },
      hurtPlayer: function (n) { if (match) damageFighter(match.player, n || 20, null); }
    }
  };
})();
