/* Jungle Roam — Pass 1. Pop-art toon jungle, one playable tiger.
   Everything (geometry, textures) is generated procedurally — no asset loads. */
'use strict';
(function () {

  var errEl = document.getElementById('err');
  window.onerror = function (msg, src, line) {
    errEl.style.display = 'block';
    errEl.textContent = 'Error: ' + msg + ' @ ' + (src || '') + ':' + line;
  };
  if (!window.THREE) { window.onerror('three.min.js failed to load', 'index.html', 0); return; }

  // ---------------------------------------------------------------- palette
  var C = {
    emerald: 0x0F5A32, green: 0x1B7A3D, lime: 0x7FC241,
    magenta: 0xE0218A, purple: 0x7B2FBE, red: 0xE23B2E,
    cobalt: 0x1E63C4, gold: 0xF5C518, orange: 0xF26522,
    ink: 0x2A0E3A, deepPurple: 0x3A1157, cream: 0xF6E7C1,
    sky: 0xA6DCE8, fog: 0x0E5030, waterHi: 0x6FB1F0,
    sand: 0xE7B33C, trunkDark: 0xC64B14
  };

  // ---------------------------------------------------------------- rng
  var seed = 9;
  function rnd() {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }
  function rr(a, b) { return a + rnd() * (b - a); }
  function pick(arr) { return arr[Math.floor(rnd() * arr.length)]; }
  function M4() { return new THREE.Matrix4(); }

  // ---------------------------------------------------------------- renderer / scene
  var renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  document.body.appendChild(renderer.domElement);

  var scene = new THREE.Scene();
  scene.background = new THREE.Color(C.sky);
  scene.fog = new THREE.Fog(C.fog, 42, 125);

  var camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 320);

  // flat ambient (no gradient) + one directional => hard cel bands only
  scene.add(new THREE.AmbientLight(0xE6F8EC, 0.72));
  var sun = new THREE.DirectionalLight(0xFFF2D8, 0.85);
  sun.position.set(28, 42, 18);
  scene.add(sun);

  // 3-step toon gradient => hard cel bands
  var gtex = new THREE.DataTexture(new Uint8Array([115, 185, 255]), 3, 1, THREE.RedFormat);
  gtex.minFilter = THREE.NearestFilter; gtex.magFilter = THREE.NearestFilter;
  gtex.needsUpdate = true;

  function toon(color, opts) {
    var p = Object.assign({ color: color, gradientMap: gtex }, opts || {});
    return new THREE.MeshToonMaterial(p);
  }
  var toonVC = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: gtex, side: THREE.DoubleSide });

  // Inverted-hull thin ink outline for 3D meshes
  function outlineMat(th) {
    var m = new THREE.MeshBasicMaterial({ color: C.ink, side: THREE.BackSide, fog: true });
    m.onBeforeCompile = function (sh) {
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>',
        'vec3 transformed = vec3(position) + normal * ' + th.toFixed(4) + ';');
    };
    m.customProgramCacheKey = function () { return 'outline' + th; };
    return m;
  }
  var OUT_M = outlineMat(0.030), OUT_S = outlineMat(0.018), OUT_T = outlineMat(0.011), OUT_XS = outlineMat(0.006);

  function hull(mesh, mat) { var o = new THREE.Mesh(mesh.geometry, mat || OUT_S); mesh.add(o); return o; }
  function instHull(inst, mat) {
    var h = new THREE.InstancedMesh(inst.geometry, mat || OUT_S, inst.count);
    h.instanceMatrix = inst.instanceMatrix; h.frustumCulled = false;
    scene.add(h); return h;
  }

  // Merge {geom,color,matrix} parts into one vertex-colored geometry
  function mergeParts(parts) {
    var geoms = [], total = 0, i, j;
    for (i = 0; i < parts.length; i++) {
      var p = parts[i];
      var g = p.geom.index ? p.geom.toNonIndexed() : p.geom.clone();
      if (p.matrix) g.applyMatrix4(p.matrix);
      var n = g.attributes.position.count;
      var cols = new Float32Array(n * 3);
      var c = new THREE.Color(p.color);
      for (j = 0; j < n; j++) { cols[j * 3] = c.r; cols[j * 3 + 1] = c.g; cols[j * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      total += n; geoms.push(g);
    }
    var pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
    var o = 0;
    for (i = 0; i < geoms.length; i++) {
      var gg = geoms[i];
      pos.set(gg.attributes.position.array, o);
      nor.set(gg.attributes.normal.array, o);
      col.set(gg.attributes.color.array, o);
      o += gg.attributes.position.array.length;
    }
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return out;
  }

  // Flat 2D shape -> 3 stacked layers (color / bigger ink outline / color) so the
  // thin contour reads from both sides. Returns parts for mergeParts.
  function flatParts(geom, color, outer, opts) {
    opts = opts || {};
    geom.computeBoundingBox();
    var bb = geom.boundingBox;
    var cx = (bb.min.x + bb.max.x) / 2, cy = (bb.min.y + bb.max.y) / 2;
    var size = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y);
    var line = opts.line !== undefined ? opts.line : 0.04;
    var e = opts.e !== undefined ? opts.e : 0.012;
    var k = 1 + line / Math.max(size, 0.001);
    var O = M4().makeTranslation(cx, cy, 0)
      .multiply(M4().makeScale(k, k, 1))
      .multiply(M4().makeTranslation(-cx, -cy, 0));
    function mk(m) { return outer ? M4().multiplyMatrices(outer, m) : m; }
    return [
      { geom: geom, color: color, matrix: mk(M4().makeTranslation(0, 0, e)) },
      { geom: geom, color: C.ink, matrix: mk(O) },
      { geom: geom, color: color, matrix: mk(M4().makeTranslation(0, 0, -e)) }
    ];
  }

  // ---------------------------------------------------------------- terrain
  var WATER_Y = -0.55, WORLD_R = 52;
  var SPAWN = { x: -8, z: 20 };

  function riverX(z) { return Math.sin(z * 0.05) * 9 + Math.sin(z * 0.013 + 2) * 4 + 6; }
  function baseHeight(x, z) {
    return Math.sin(x * 0.07) * Math.cos(z * 0.06) * 0.55
      + Math.sin(x * 0.16 + z * 0.09) * 0.25
      + Math.cos(z * 0.05 + x * 0.02) * 0.3 + 0.6;
  }
  function groundHeight(x, z) {
    var h = baseHeight(x, z);
    var d = Math.abs(x - riverX(z)), w = 6.0;
    if (d < w) { var t = 1 - d / w; h -= (t * t * (3 - 2 * t)) * 2.9; }
    return h;
  }

  // ---------------------------------------------------------------- ground + water
  (function buildGround() {
    var geo = new THREE.PlaneGeometry(150, 150, 140, 140);
    geo.rotateX(-Math.PI / 2);
    var posA = geo.attributes.position;
    for (var i = 0; i < posA.count; i++) {
      posA.setY(i, groundHeight(posA.getX(i), posA.getZ(i)));
    }
    // hard flat color per face — screen-printed patches, no gradients
    geo = geo.toNonIndexed();
    posA = geo.attributes.position;
    var cols = new Float32Array(posA.count * 3);
    var cGreen = new THREE.Color(C.green), cLime = new THREE.Color(C.lime),
      cDeep = new THREE.Color(C.emerald), cSand = new THREE.Color(C.sand),
      cBed = new THREE.Color(0x1B5CB8); // near water blue: shoreline reads as zigzag edge
    for (i = 0; i < posA.count; i += 3) {
      var x = (posA.getX(i) + posA.getX(i + 1) + posA.getX(i + 2)) / 3;
      var z = (posA.getZ(i) + posA.getZ(i + 1) + posA.getZ(i + 2)) / 3;
      var h = (posA.getY(i) + posA.getY(i + 1) + posA.getY(i + 2)) / 3;
      var hMax = Math.max(posA.getY(i), posA.getY(i + 1), posA.getY(i + 2));
      var c = cGreen;
      if (hMax < WATER_Y + 0.02) c = cBed; // only fully submerged faces read as riverbed
      else if (h < WATER_Y + 0.2 && Math.abs(x - riverX(z)) < 9) c = cSand;
      else {
        var v = Math.sin(x * 0.26 + 1.7) * Math.sin(z * 0.21 + 0.4) + Math.sin((x - z) * 0.11 + 3.1);
        if (v > 1.0) c = cLime;
        else if (v < -1.05) c = cDeep;
      }
      for (var j = 0; j < 3; j++) {
        cols[(i + j) * 3] = c.r; cols[(i + j) * 3 + 1] = c.g; cols[(i + j) * 3 + 2] = c.b;
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();
    scene.add(new THREE.Mesh(geo, toonVC));

    var water = new THREE.Mesh(new THREE.PlaneGeometry(150, 150),
      new THREE.MeshBasicMaterial({ color: C.cobalt }));
    water.rotation.x = -Math.PI / 2;
    water.position.y = WATER_Y;
    scene.add(water);
  })();

  // drifting flat highlight streaks on the river
  var waterStripes = [];
  (function buildStripes() {
    var mat = new THREE.MeshBasicMaterial({ color: C.waterHi });
    for (var z = -64; z <= 64; z += 7) {
      var x = riverX(z) + rr(-2.4, 2.4);
      if (groundHeight(x, z) > WATER_Y - 0.2) continue;
      var m = new THREE.Mesh(new THREE.PlaneGeometry(rr(1.5, 3.2), 0.15), mat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = rr(-0.2, 0.2);
      m.position.set(x, WATER_Y + 0.02, z);
      scene.add(m);
      waterStripes.push({ mesh: m, x0: x, ph: rr(0, 6) });
    }
  })();

  // ---------------------------------------------------------------- placement helpers
  var colliders = []; // {x,z,r}
  function distSpawn(x, z) { return Math.hypot(x - SPAWN.x, z - SPAWN.z); }
  function findSpot(minR, maxR, opts) {
    opts = opts || {};
    for (var k = 0; k < 50; k++) {
      var a = rr(0, Math.PI * 2), r = Math.sqrt(rnd()) * (maxR - minR) + minR;
      var x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (opts.dry !== false && groundHeight(x, z) < WATER_Y + 0.45) continue;
      if (distSpawn(x, z) < (opts.spawnClear || 3)) continue;
      if (opts.riverClear && Math.abs(x - riverX(z)) < opts.riverClear) continue;
      if (opts.apart) {
        var ok = true;
        for (var i = 0; i < colliders.length; i++) {
          if (Math.hypot(x - colliders[i].x, z - colliders[i].z) < opts.apart) { ok = false; break; }
        }
        if (!ok) continue;
      }
      return { x: x, z: z };
    }
    return null;
  }
  function composeMat(x, y, z, ry, s, sy) {
    var m = M4();
    m.compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)),
      new THREE.Vector3(s, (sy === undefined ? s : sy), s));
    return m;
  }

  // ---------------------------------------------------------------- trees (orange trunks + canopy)
  var treeTops = [];
  (function buildTrees() {
    var trunkGeo = (function () {
      var cyl = new THREE.CylinderGeometry(0.34, 0.52, 1, 8);
      cyl.translate(0, 0.5, 0);
      var streak = new THREE.BoxGeometry(0.1, 0.86, 0.06);
      streak.translate(0.41, 0.48, 0.1);
      return mergeParts([
        { geom: cyl, color: C.orange },
        { geom: streak, color: C.trunkDark }
      ]);
    })();

    var N = 30, mats = [], canopyMats = [], canopyCols = [];
    var canopyPalette = [C.deepPurple, C.deepPurple, C.emerald, C.green];
    for (var i = 0; i < N; i++) {
      var s = findSpot(8, 46, { riverClear: 7.5, apart: 4, spawnClear: 5 });
      if (!s) continue;
      var h = rr(8, 13), sxz = rr(0.8, 1.3);
      mats.push(composeMat(s.x, groundHeight(s.x, s.z) - 0.3, s.z, rr(0, 6.28), sxz, h));
      colliders.push({ x: s.x, z: s.z, r: 0.5 * sxz + 0.2 });
      treeTops.push({ x: s.x, y: groundHeight(s.x, s.z) + h - 0.5, z: s.z });
      var nb = 3 + Math.floor(rnd() * 3);
      for (var b = 0; b < nb; b++) {
        var bs = rr(1.9, 3.3);
        canopyMats.push(composeMat(
          s.x + rr(-2.2, 2.2) * sxz, groundHeight(s.x, s.z) + h + rr(-1.2, 1.4),
          s.z + rr(-2.2, 2.2) * sxz, rr(0, 6.28), bs, bs * 0.55));
        canopyCols.push(pick(canopyPalette));
      }
    }

    var trunks = new THREE.InstancedMesh(trunkGeo, toonVC, mats.length);
    for (i = 0; i < mats.length; i++) trunks.setMatrixAt(i, mats[i]);
    trunks.frustumCulled = false;
    scene.add(trunks);
    instHull(trunks, OUT_M);

    var blobGeo = new THREE.SphereGeometry(1, 8, 6);
    var canopy = new THREE.InstancedMesh(blobGeo, toon(0xffffff), canopyMats.length);
    for (i = 0; i < canopyMats.length; i++) {
      canopy.setMatrixAt(i, canopyMats[i]);
      canopy.setColorAt(i, new THREE.Color(canopyCols[i]));
    }
    canopy.frustumCulled = false;
    scene.add(canopy);
    instHull(canopy, OUT_S);

    // hanging vines under canopies
    var vineCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.35, -1.3, 0.15),
      new THREE.Vector3(0.15, -2.7, 0.45), new THREE.Vector3(0.55, -4.0, 0.25)]);
    var vineGeo = new THREE.TubeGeometry(vineCurve, 10, 0.05, 5);
    var vineMats = [], vineCols = [], vinePalette = [C.lime, C.lime, C.green, C.purple];
    for (i = 0; i < treeTops.length; i++) {
      var t = treeTops[i], nv = 2 + Math.floor(rnd() * 2);
      for (var v = 0; v < nv; v++) {
        vineMats.push(composeMat(t.x + rr(-2, 2), t.y + rr(-0.5, 1), t.z + rr(-2, 2), rr(0, 6.28), rr(0.7, 1.3)));
        vineCols.push(pick(vinePalette));
      }
    }
    var vines = new THREE.InstancedMesh(vineGeo, toon(0xffffff), vineMats.length);
    for (i = 0; i < vineMats.length; i++) {
      vines.setMatrixAt(i, vineMats[i]);
      vines.setColorAt(i, new THREE.Color(vineCols[i]));
    }
    vines.frustumCulled = false;
    scene.add(vines);

    // lianas strung between canopies
    var lianaPalette = [C.magenta, C.purple, C.lime];
    var made = 0;
    for (i = 0; i < treeTops.length && made < 8; i++) {
      for (var j = i + 1; j < treeTops.length && made < 8; j++) {
        var A = treeTops[i], B = treeTops[j];
        var d = Math.hypot(A.x - B.x, A.z - B.z);
        if (d < 8 || d > 24 || rnd() < 0.6) continue;
        var mid = new THREE.Vector3((A.x + B.x) / 2, Math.min(A.y, B.y) - d * 0.22, (A.z + B.z) / 2);
        var curve = new THREE.CatmullRomCurve3([new THREE.Vector3(A.x, A.y, A.z), mid, new THREE.Vector3(B.x, B.y, B.z)]);
        var lm = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.06, 5), toon(lianaPalette[made % 3]));
        lm.frustumCulled = false;
        scene.add(lm);
        made++;
      }
    }
  })();

  // ---------------------------------------------------------------- flat foliage builders
  function makeBlade(L, w0, w1) {
    var v = [
      [-w0, 0], [w0, 0], [-w1, L * 0.55], [w1, L * 0.55], [0, L]
    ];
    var tris = [0, 1, 3, 0, 3, 2, 2, 3, 4];
    var pos = new Float32Array(tris.length * 3), nor = new Float32Array(tris.length * 3);
    for (var i = 0; i < tris.length; i++) {
      pos[i * 3] = v[tris[i]][0]; pos[i * 3 + 1] = v[tris[i]][1]; pos[i * 3 + 2] = 0;
      nor[i * 3] = 0; nor[i * 3 + 1] = 0; nor[i * 3 + 2] = 1;
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    return g;
  }

  function palmGeom(color) {
    var parts = [], fans = [0, 1.15];
    for (var f = 0; f < fans.length; f++) {
      var n = 9;
      for (var i = 0; i < n; i++) {
        var a = -1.25 + 2.5 * i / (n - 1);
        var blade = makeBlade(rr(0.85, 1.15), 0.022, 0.085);
        var outer = M4().makeRotationY(fans[f]).multiply(M4().makeRotationZ(a));
        parts.push.apply(parts, flatParts(blade, color, outer, { line: 0.028, e: 0.008 }));
      }
    }
    return mergeParts(parts);
  }

  function fernGeom() {
    var parts = [], fans = [0, 1.35];
    for (var f = 0; f < fans.length; f++) {
      var n = 7;
      for (var i = 0; i < n; i++) {
        var a = -1.65 + 3.3 * i / (n - 1);
        var blade = makeBlade(rr(0.45, 0.7), 0.02, 0.06);
        var col = (i % 2 === 0) ? C.lime : C.emerald;
        var outer = M4().makeRotationY(fans[f]).multiply(M4().makeRotationZ(a));
        parts.push.apply(parts, flatParts(blade, col, outer, { line: 0.02, e: 0.006 }));
      }
    }
    return mergeParts(parts);
  }

  function monsteraShape(L, W) {
    function edge(t, phase) {
      var r = Math.pow(Math.max(Math.sin(Math.PI * t), 0), 0.7) * W;
      var k = t * 5 + phase, f = k - Math.floor(k);
      if (t > 0.18 && t < 0.9 && f > 0.55) r *= 0.45 + 0.55 * Math.abs((f - 0.775) / 0.225);
      return Math.max(r, 0.006);
    }
    var pts = [], N = 40, i, t;
    for (i = 0; i <= N; i++) { t = i / N; pts.push(new THREE.Vector2(-edge(t, 0), t * L)); }
    for (i = N; i >= 0; i--) { t = i / N; pts.push(new THREE.Vector2(edge(t, 0.5), t * L)); }
    return new THREE.Shape(pts);
  }

  function monsteraGeom(color) {
    var parts = [];
    var stemH = rr(0.5, 0.9);
    var stem = new THREE.PlaneGeometry(0.07, stemH);
    parts.push.apply(parts, flatParts(stem, C.emerald, M4().makeTranslation(0, stemH / 2, 0), { line: 0.018, e: 0.006 }));
    var leaf = new THREE.ShapeGeometry(monsteraShape(1.15, 0.42), 8);
    var outer = M4().makeTranslation(0, stemH, 0)
      .multiply(M4().makeRotationX(rr(-0.35, -0.1)))
      .multiply(M4().makeRotationZ(rr(-0.15, 0.15)));
    parts.push.apply(parts, flatParts(leaf, color, outer, { line: 0.045, e: 0.012 }));
    return mergeParts(parts);
  }

  function flowerGeom(petalColor, centerColor) {
    var parts = [];
    var stemH = rr(0.45, 0.8);
    var stem = new THREE.PlaneGeometry(0.05, stemH);
    parts.push.apply(parts, flatParts(stem, C.emerald, M4().makeTranslation(0, stemH / 2, 0), { line: 0.014, e: 0.005 }));
    var pts = [], N = 60, R = 0.17;
    for (var i = 0; i < N; i++) {
      var a = i / N * Math.PI * 2;
      var r = R * (0.62 + 0.38 * Math.cos(5 * a));
      pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r));
    }
    var head = new THREE.ShapeGeometry(new THREE.Shape(pts), 4);
    var outer = M4().makeTranslation(0, stemH + 0.12, 0);
    parts.push.apply(parts, flatParts(head, petalColor, outer, { line: 0.02, e: 0.006 }));
    var cc = new THREE.CircleGeometry(0.055, 12);
    parts.push({ geom: cc, color: centerColor, matrix: M4().makeTranslation(0, stemH + 0.12, 0.02) });
    return mergeParts(parts);
  }

  function scatterSet(geom, count, minR, maxR, sMin, sMax, opts) {
    var mats = [];
    for (var i = 0; i < count; i++) {
      var s = findSpot(minR, maxR, opts);
      if (!s) continue;
      mats.push(composeMat(s.x, groundHeight(s.x, s.z) - 0.04, s.z, rr(0, 6.28), rr(sMin, sMax)));
    }
    var inst = new THREE.InstancedMesh(geom, toonVC, mats.length);
    for (i = 0; i < mats.length; i++) inst.setMatrixAt(i, mats[i]);
    inst.frustumCulled = false;
    scene.add(inst);
    return inst;
  }

  (function buildFoliage() {
    var palmLime = palmGeom(C.lime), palmGreen = palmGeom(C.green);
    scatterSet(palmLime, 55, 3, 48, 0.9, 1.9, { riverClear: 3 });
    scatterSet(palmGreen, 35, 3, 48, 0.9, 1.8, { riverClear: 3 });
    scatterSet(palmGreen, 26, 47, 53, 2.3, 3.2, { dry: false });           // dense boundary wall
    scatterSet(monsteraGeom(C.emerald), 45, 3, 48, 1.0, 1.7, { riverClear: 2.5 });
    scatterSet(monsteraGeom(C.deepPurple), 14, 6, 46, 2.6, 3.6, { riverClear: 4 }); // giant silhouettes
    scatterSet(fernGeom(), 120, 2, 50, 0.6, 1.3, { riverClear: 1.5 });
    scatterSet(flowerGeom(C.magenta, C.gold), 24, 3, 46, 0.9, 1.5, { riverClear: 2 });
    scatterSet(flowerGeom(C.red, C.gold), 18, 3, 46, 0.9, 1.5, { riverClear: 2 });
    scatterSet(flowerGeom(C.gold, C.red), 18, 3, 46, 0.9, 1.5, { riverClear: 2 });
  })();

  // ---------------------------------------------------------------- rocks
  (function buildRocks() {
    var geo = new THREE.DodecahedronGeometry(1, 0);
    var mats = [], cols = [], palette = [0x6B3FA6, 0x4B2A78, 0x5A2B86];
    for (var i = 0; i < 10; i++) {
      var s = findSpot(6, 46, { riverClear: 4, apart: 3, spawnClear: 5 });
      if (!s) continue;
      var sc = rr(0.6, 1.4);
      mats.push(composeMat(s.x, groundHeight(s.x, s.z) + sc * 0.2, s.z, rr(0, 6.28), sc, sc * 0.62));
      cols.push(pick(palette));
      colliders.push({ x: s.x, z: s.z, r: sc * 0.95 });
    }
    var inst = new THREE.InstancedMesh(geo, toon(0xffffff), mats.length);
    for (i = 0; i < mats.length; i++) {
      inst.setMatrixAt(i, mats[i]);
      inst.setColorAt(i, new THREE.Color(cols[i]));
    }
    inst.frustumCulled = false;
    scene.add(inst);
    instHull(inst, OUT_S);
  })();

  // ---------------------------------------------------------------- backdrop skyline + sun
  function skylineTexture(colorHex) {
    var cv = document.createElement('canvas');
    cv.width = 1024; cv.height = 256;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = '#' + new THREE.Color(colorHex).getHexString();
    ctx.fillRect(0, 236, 1024, 20);
    var x = 0;
    while (x < 1024) {
      var w = rr(40, 90), h = rr(70, 210);
      if (rnd() < 0.5) { // blob canopy
        ctx.beginPath();
        ctx.ellipse(x + w / 2, 256 - h * 0.4, w * 0.7, h * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(x + w / 2 - 6, 256 - h * 0.5, 12, h * 0.5);
      } else { // spiky palm
        for (var s = 0; s < 6; s++) {
          var a = -1.1 + 2.2 * s / 5;
          ctx.beginPath();
          ctx.moveTo(x + w / 2 - 8, 256 - h * 0.55);
          ctx.lineTo(x + w / 2 + Math.sin(a) * w * 0.8, 256 - h * 0.55 - Math.cos(a) * h * 0.5);
          ctx.lineTo(x + w / 2 + 8, 256 - h * 0.5);
          ctx.closePath(); ctx.fill();
        }
        ctx.fillRect(x + w / 2 - 5, 256 - h * 0.55, 10, h * 0.55);
      }
      x += w * rr(0.55, 0.8);
    }
    var tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  (function buildBackdrop() {
    var rings = [
      { r: 63, y: 8, w: 40, h: 24, tex: skylineTexture(0x0B4527) },
      { r: 75, y: 11, w: 52, h: 30, tex: skylineTexture(0x093A20) }
    ];
    for (var ri = 0; ri < rings.length; ri++) {
      var R = rings[ri];
      var mat = new THREE.MeshBasicMaterial({ map: R.tex, alphaTest: 0.5, side: THREE.DoubleSide });
      var n = Math.ceil(2 * Math.PI * R.r / (R.w * 0.8));
      for (var i = 0; i < n; i++) {
        var a = i / n * Math.PI * 2 + ri * 0.3;
        var m = new THREE.Mesh(new THREE.PlaneGeometry(R.w, R.h), mat);
        m.position.set(Math.cos(a) * R.r, R.y, Math.sin(a) * R.r);
        m.lookAt(0, R.y, 0);
        scene.add(m);
      }
    }
  })();

  var sunGroup = new THREE.Group();
  (function buildSun() {
    var spikes = 14, R0 = 6.4, R1 = 4.3;
    var star = new THREE.Shape();
    for (var i = 0; i < spikes * 2; i++) {
      var a = i / (spikes * 2) * Math.PI * 2, r = (i % 2 === 0) ? R0 : R1;
      if (i === 0) star.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else star.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    star.closePath();
    var starGeo = new THREE.ShapeGeometry(star);
    var inkStar = new THREE.Mesh(starGeo, new THREE.MeshBasicMaterial({ color: C.ink, fog: false }));
    inkStar.scale.set(1.05, 1.05, 1); inkStar.position.z = -0.1;
    var gold = new THREE.Mesh(starGeo, new THREE.MeshBasicMaterial({ color: C.gold, fog: false }));
    var inkC = new THREE.Mesh(new THREE.CircleGeometry(3.6, 32), new THREE.MeshBasicMaterial({ color: C.ink, fog: false }));
    inkC.position.z = 0.05;
    var red = new THREE.Mesh(new THREE.CircleGeometry(3.42, 32), new THREE.MeshBasicMaterial({ color: C.red, fog: false }));
    red.position.z = 0.1;
    sunGroup.add(inkStar, gold, inkC, red);
    sunGroup.position.set(30, 41, -70);
    sunGroup.scale.setScalar(1.5);
    scene.add(sunGroup);
  })();

  // ---------------------------------------------------------------- drifting motes
  var motes = null, moteBase = null;
  (function buildMotes() {
    var n = 80;
    var pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    moteBase = new Float32Array(n * 3);
    var palette = [new THREE.Color(C.gold), new THREE.Color(C.magenta), new THREE.Color(C.lime)];
    for (var i = 0; i < n; i++) {
      var a = rr(0, 6.28), r = Math.sqrt(rnd()) * 48;
      moteBase[i * 3] = Math.cos(a) * r;
      moteBase[i * 3 + 1] = rr(0.5, 7);
      moteBase[i * 3 + 2] = Math.sin(a) * r;
      pos[i * 3] = moteBase[i * 3]; pos[i * 3 + 1] = moteBase[i * 3 + 1]; pos[i * 3 + 2] = moteBase[i * 3 + 2];
      var c = pick(palette);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    motes = new THREE.Points(g, new THREE.PointsMaterial({
      size: 0.13, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false
    }));
    motes.frustumCulled = false;
    scene.add(motes);
  })();

  // ---------------------------------------------------------------- tiger (player)
  function tigerTexture() {
    var cv = document.createElement('canvas');
    cv.width = 512; cv.height = 512;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = '#E0218A';
    ctx.fillRect(0, 0, 512, 512);
    // stripes only across the cylinder side of the capsule (v ~ [0.2..0.8]);
    // the end caps stay solid so no bullseye rings appear on chest/rump
    ctx.strokeStyle = '#3A1157';
    ctx.lineCap = 'round';
    for (var i = 0; i < 5; i++) {
      var y = 145 + i * 48 + rr(-6, 6);
      ctx.lineWidth = rr(20, 30);
      ctx.beginPath();
      ctx.moveTo(-10, y + rr(-10, 10));
      ctx.bezierCurveTo(150, y + rr(-22, 22), 340, y + rr(-22, 22), 522, y + rr(-10, 10));
      ctx.stroke();
    }
    var tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  var tiger, tigerRig, tigerLegs, tigerTail, shadowBlob;
  (function buildTiger() {
    tiger = new THREE.Group();
    tigerRig = new THREE.Group();
    tiger.add(tigerRig);

    var bodyMat = new THREE.MeshToonMaterial({ map: tigerTexture(), gradientMap: gtex });
    var mag = toon(C.magenta), pur = toon(C.purple), cream = toon(C.cream),
      goldM = toon(C.gold), inkM = toon(C.ink);

    var body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.85, 6, 14), bodyMat);
    body.rotation.x = Math.PI / 2;
    body.position.y = 0.68;
    tigerRig.add(body); hull(body, OUT_T);

    var belly = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), cream);
    belly.scale.set(0.75, 0.6, 1.5);
    belly.position.set(0, 0.57, 0.05);
    tigerRig.add(belly);

    var hg = new THREE.Group();
    hg.position.set(0, 1.02, 0.6);
    tigerRig.add(hg);
    var skull = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 12), mag);
    hg.add(skull); hull(skull, OUT_T);
    var muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.18), cream);
    muzzle.position.set(0, -0.07, 0.2);
    hg.add(muzzle); hull(muzzle, OUT_XS);
    var nose = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.05), inkM);
    nose.position.set(0, -0.02, 0.3);
    hg.add(nose);
    for (var e = -1; e <= 1; e += 2) {
      var eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), goldM);
      eye.position.set(0.115 * e, 0.06, 0.235);
      hg.add(eye);
      var pupil = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), inkM);
      pupil.position.set(0.115 * e, 0.06, 0.278);
      hg.add(pupil);
      var ear = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.16, 6), pur);
      ear.position.set(0.16 * e, 0.25, -0.06);
      ear.rotation.x = -0.15;
      hg.add(ear); hull(ear, OUT_XS);
    }

    var legGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.6, 8);
    var pawGeo = new THREE.SphereGeometry(0.1, 10, 8);
    function makeLeg(x, z) {
      var p = new THREE.Group();
      p.position.set(x, 0.68, z);
      var c = new THREE.Mesh(legGeo, mag);
      c.position.y = -0.3;
      p.add(c); hull(c, OUT_T);
      var paw = new THREE.Mesh(pawGeo, pur);
      paw.position.y = -0.58;
      p.add(paw); hull(paw, OUT_XS);
      tigerRig.add(p);
      return p;
    }
    tigerLegs = [makeLeg(0.18, 0.34), makeLeg(-0.18, 0.34), makeLeg(0.18, -0.32), makeLeg(-0.18, -0.32)];

    tigerTail = new THREE.Group();
    tigerTail.position.set(0, 0.78, -0.55);
    var tailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.18, -0.22),
      new THREE.Vector3(0, 0.42, -0.34), new THREE.Vector3(0, 0.62, -0.36)]);
    var tail = new THREE.Mesh(new THREE.TubeGeometry(tailCurve, 8, 0.045, 6), pur);
    tigerTail.add(tail); hull(tail, OUT_XS);
    var tip = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), goldM);
    tip.position.set(0, 0.62, -0.36);
    tigerTail.add(tip);
    tigerRig.add(tigerTail);

    tiger.scale.setScalar(1.1);
    scene.add(tiger);

    shadowBlob = new THREE.Mesh(new THREE.CircleGeometry(0.55, 20),
      new THREE.MeshBasicMaterial({ color: C.ink, transparent: true, opacity: 0.25, depthWrite: false }));
    shadowBlob.rotation.x = -Math.PI / 2;
    shadowBlob.renderOrder = 1;
    scene.add(shadowBlob);
  })();

  // ---------------------------------------------------------------- ambient creatures
  var creatures = [];

  function makeBird(colA, colB) {
    var g = new THREE.Group();
    var inner = new THREE.Group();
    inner.position.y = 0.22;
    g.add(inner);
    var a = toon(colA), b = toon(colB), goldM = toon(C.gold), inkM = toon(C.ink);
    var body = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), a);
    body.scale.set(0.85, 0.8, 1.25);
    inner.add(body); hull(body, OUT_XS);
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), b);
    head.position.set(0, 0.17, 0.16);
    inner.add(head); hull(head, OUT_XS);
    var beak = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.13, 6), goldM);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 0.16, 0.28);
    inner.add(beak);
    for (var e = -1; e <= 1; e += 2) {
      var eye = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 5), inkM);
      eye.position.set(0.07 * e, 0.2, 0.22);
      inner.add(eye);
    }
    var tail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.015, 0.24), b);
    tail.position.set(0, 0.08, -0.24);
    tail.rotation.x = 0.5;
    inner.add(tail);
    var wings = [];
    for (e = -1; e <= 1; e += 2) {
      var wp = new THREE.Group();
      wp.position.set(0.12 * e, 0.08, 0);
      var w = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02, 0.16), b);
      w.position.x = 0.1 * e;
      wp.add(w);
      inner.add(wp);
      wings.push(wp);
    }
    g.userData.wings = wings;
    return g;
  }

  (function buildBirds() {
    var palettes = [[C.cobalt, C.red], [C.red, C.gold], [C.magenta, C.cobalt], [C.gold, C.purple]];
    for (var i = 0; i < 7; i++) {
      var s = findSpot(8, 44, { riverClear: 3, spawnClear: 8 });
      if (!s) continue;
      var p = pick(palettes);
      var mesh = makeBird(p[0], p[1]);
      mesh.position.set(s.x, groundHeight(s.x, s.z), s.z);
      scene.add(mesh);
      creatures.push({
        kind: 'bird', mesh: mesh, x: s.x, z: s.z, hx: s.x, hz: s.z,
        tx: s.x, tz: s.z, timer: rr(0, 3), ph: rr(0, 6), speed: 1.4
      });
    }
  })();

  function makeButterfly(col) {
    var g = new THREE.Group();
    var mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    var wingGeo = new THREE.PlaneGeometry(0.17, 0.13);
    var wings = [];
    for (var e = -1; e <= 1; e += 2) {
      var wp = new THREE.Group();
      var w = new THREE.Mesh(wingGeo, mat);
      w.position.x = 0.09 * e;
      wp.add(w);
      g.add(wp);
      wings.push(wp);
    }
    var body = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.14, 5),
      new THREE.MeshBasicMaterial({ color: C.ink }));
    body.rotation.x = Math.PI / 2;
    g.add(body);
    g.userData.wings = wings;
    return g;
  }

  (function buildButterflies() {
    var palette = [C.magenta, C.gold, C.cobalt, C.red];
    for (var i = 0; i < 9; i++) {
      var s = findSpot(5, 46, { spawnClear: 4 });
      if (!s) continue;
      var mesh = makeButterfly(pick(palette));
      var y = groundHeight(s.x, s.z) + rr(1, 2.4);
      mesh.position.set(s.x, y, s.z);
      scene.add(mesh);
      creatures.push({
        kind: 'butterfly', mesh: mesh, x: s.x, z: s.z, y: y,
        ang: rr(0, 6.28), ph: rr(0, 6), timer: 0
      });
    }
  })();

  // ---------------------------------------------------------------- collision
  function resolveCollisions(px, pz, pr) {
    for (var i = 0; i < colliders.length; i++) {
      var c = colliders[i];
      var dx = px - c.x, dz = pz - c.z;
      var d2 = dx * dx + dz * dz, r = c.r + pr;
      if (d2 < r * r && d2 > 1e-6) {
        var d = Math.sqrt(d2);
        px = c.x + dx / d * r;
        pz = c.z + dz / d * r;
      }
    }
    var len = Math.hypot(px, pz);
    if (len > WORLD_R) { px *= WORLD_R / len; pz *= WORLD_R / len; }
    return { x: px, z: pz };
  }

  // ---------------------------------------------------------------- input
  var keys = {};
  var started = false, firstPerson = false;
  var camYaw = -0.4, camPitch = 0.32;
  var overlay = document.getElementById('overlay');
  var cta = document.getElementById('cta');
  var hintEl = document.getElementById('hint');
  var dotEl = document.getElementById('dot');
  var hintTimer = null;

  document.addEventListener('keydown', function (ev) {
    keys[ev.code] = true;
    if (ev.code === 'Space') ev.preventDefault();
    if (ev.code === 'KeyV' && !ev.repeat) {
      firstPerson = !firstPerson;
      tiger.visible = !firstPerson;
      shadowBlob.visible = !firstPerson;
      dotEl.style.display = firstPerson ? 'block' : 'none';
    }
  });
  document.addEventListener('keyup', function (ev) { keys[ev.code] = false; });

  var lastMX = null, lastMY = null, dragging = false;
  document.addEventListener('mousedown', function () { dragging = true; lastMX = null; });
  document.addEventListener('mouseup', function () { dragging = false; });
  document.addEventListener('mousemove', function (ev) {
    var locked = document.pointerLockElement === renderer.domElement;
    if (!started) return;
    var dx = 0, dy = 0;
    if (locked) { dx = ev.movementX || 0; dy = ev.movementY || 0; }
    else if (dragging) {
      if (lastMX !== null) { dx = ev.clientX - lastMX; dy = ev.clientY - lastMY; }
      lastMX = ev.clientX; lastMY = ev.clientY;
    } else return;
    var sens = 0.0023;
    camYaw -= dx * sens;
    camPitch += dy * sens * (firstPerson ? -1 : 1);
    var lo = firstPerson ? -1.2 : -0.3, hi = firstPerson ? 1.2 : 1.15;
    camPitch = Math.max(lo, Math.min(hi, camPitch));
  });

  overlay.addEventListener('click', function () {
    started = true;
    overlay.style.display = 'none';
    try { renderer.domElement.requestPointerLock(); } catch (e) { /* drag-look fallback */ }
    hintEl.classList.add('show');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(function () { hintEl.classList.remove('show'); }, 6000);
  });
  document.addEventListener('pointerlockchange', function () {
    var locked = document.pointerLockElement === renderer.domElement;
    if (!locked && started) {
      overlay.style.display = 'flex';
      cta.textContent = 'paused — click to resume';
    } else if (locked) {
      overlay.style.display = 'none';
    }
  });

  // ---------------------------------------------------------------- HUD meters
  function Meter(id, initial) {
    this.el = document.getElementById(id);
    this.fill = this.el.querySelector('.fill');
    this.value = initial;
    this.timer = null;
    this.fill.style.width = initial + '%';
  }
  Meter.prototype.set = function (v) {
    v = Math.max(0, Math.min(100, v));
    if (v === this.value) return;
    this.value = v;
    this.fill.style.width = v + '%';
    var el = this.el;
    el.classList.add('show');
    clearTimeout(this.timer);
    this.timer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  };
  var healthMeter = new Meter('m-health', 100);
  var hungerMeter = new Meter('m-hunger', 82);
  var hunger = 82, hungerAcc = 0;

  // ---------------------------------------------------------------- player state
  var player = {
    x: SPAWN.x, y: 0, z: SPAWN.z,
    vx: 0, vy: 0, vz: 0,
    yaw: Math.PI, grounded: true, phase: 0
  };
  player.y = groundHeight(player.x, player.z);

  var camPos = new THREE.Vector3(player.x, player.y + 3, player.z + 6);
  var camTarget = new THREE.Vector3(player.x, player.y + 1, player.z);

  function lerpAngle(a, b, t) {
    var d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    return a + d * t;
  }

  // debug hook (harmless in play; used for automated screenshots)
  window.__dbg = {
    cam: function (yaw, pitch) { camYaw = yaw; camPitch = pitch; },
    tp: function (x, z) { player.x = x; player.z = z; player.y = groundHeight(x, z); },
    start: function () { started = true; overlay.style.display = 'none'; },
    bird: function (i) { var c = creatures[i || 0]; return { x: c.x, z: c.z }; }
  };

  // ---------------------------------------------------------------- main loop
  var clock = new THREE.Clock();

  function update(dt, t) {
    // --- movement input
    var f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    var s = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
    var sy = Math.sin(camYaw), cy = Math.cos(camYaw);
    var dirX = -sy, dirZ = -cy, rightX = cy, rightZ = -sy;
    var mx = dirX * f + rightX * s, mz = dirZ * f + rightZ * s;
    var ml = Math.hypot(mx, mz);
    if (ml > 0) { mx /= ml; mz /= ml; }

    var gh = groundHeight(player.x, player.z);
    var support = gh, inWater = false;
    if (gh < WATER_Y - 0.25) { support = WATER_Y - 0.25; inWater = true; }

    var sprint = (keys.ShiftLeft || keys.ShiftRight) && ml > 0;
    var speed = sprint ? 9.5 : 5.5;
    if (inWater) speed *= 0.5;
    if (!started) { mx = 0; mz = 0; ml = 0; }

    var k = 1 - Math.exp(-10 * dt);
    player.vx += (mx * speed - player.vx) * k;
    player.vz += (mz * speed - player.vz) * k;

    if (keys.Space && player.grounded && started) {
      player.vy = 7.8;
      player.grounded = false;
    }
    player.vy -= 21 * dt;
    player.x += player.vx * dt;
    player.z += player.vz * dt;
    player.y += player.vy * dt;

    var res = resolveCollisions(player.x, player.z, 0.45);
    player.x = res.x; player.z = res.z;

    gh = groundHeight(player.x, player.z);
    support = gh < WATER_Y - 0.25 ? WATER_Y - 0.25 : gh;
    if (player.y <= support) {
      player.y = support;
      player.vy = 0;
      player.grounded = true;
    } else {
      player.grounded = false;
    }

    // --- tiger pose
    var speedH = Math.hypot(player.vx, player.vz);
    if (speedH > 0.4) {
      var targetYaw = Math.atan2(player.vx, player.vz);
      player.yaw = lerpAngle(player.yaw, firstPerson ? camYaw : targetYaw, 1 - Math.exp(-12 * dt));
    } else if (firstPerson) {
      player.yaw = lerpAngle(player.yaw, camYaw, 1 - Math.exp(-8 * dt));
    }
    tiger.position.set(player.x, player.y, player.z);
    tiger.rotation.y = player.yaw;

    player.phase += dt * (speedH * 2.4 + 0.8);
    var amp = Math.min(1, speedH / 5.5) * 0.55;
    var offs = [0, Math.PI, Math.PI, 0];
    for (var i = 0; i < 4; i++) {
      tigerLegs[i].rotation.x = player.grounded
        ? Math.sin(player.phase * 2 + offs[i]) * amp
        : -0.45;
    }
    tigerRig.position.y = Math.abs(Math.sin(player.phase * 2)) * 0.05 * amp;
    tigerTail.rotation.y = Math.sin(t * 2.1) * 0.3;
    tigerTail.rotation.x = Math.sin(t * 1.3) * 0.1 - 0.1;

    shadowBlob.position.set(player.x, gh + 0.03, player.z);
    var air = Math.max(0, player.y - support);
    shadowBlob.scale.setScalar(Math.max(0.4, 1 - air * 0.18));

    // --- camera
    var cp = Math.cos(camPitch), sp = Math.sin(camPitch);
    if (firstPerson) {
      var hx = player.x - Math.sin(player.yaw) * -0.28, hz = player.z - Math.cos(player.yaw) * -0.28;
      camera.position.set(player.x - sy * 0.28, player.y + 1.05, player.z - cy * 0.28);
      camera.lookAt(
        camera.position.x - sy * cp,
        camera.position.y + sp,
        camera.position.z - cy * cp);
    } else {
      var dist = 5.2;
      var tx = player.x, ty = player.y + 1.15, tz = player.z;
      var desired = new THREE.Vector3(
        tx + sy * dist * cp,
        ty + sp * dist + 0.3,
        tz + cy * dist * cp);
      var cg = groundHeight(desired.x, desired.z);
      if (desired.y < cg + 0.35) desired.y = cg + 0.35;
      camPos.lerp(desired, 1 - Math.exp(-9 * dt));
      camTarget.lerp(new THREE.Vector3(tx, ty, tz), 1 - Math.exp(-14 * dt));
      camera.position.copy(camPos);
      camera.lookAt(camTarget);
    }
    var fovTarget = sprint && speedH > 4 ? 70 : 62;
    camera.fov += (fovTarget - camera.fov) * (1 - Math.exp(-5 * dt));
    camera.updateProjectionMatrix();

    // --- creatures
    for (i = 0; i < creatures.length; i++) {
      var cr = creatures[i];
      var pd = Math.hypot(player.x - cr.x, player.z - cr.z);
      if (cr.kind === 'bird') {
        var moving = false;
        if (pd < 6.5) { // flee
          var fx = cr.x - player.x, fz = cr.z - player.z;
          var fl = Math.hypot(fx, fz) || 1;
          var nx = cr.x + fx / fl * 7 * dt, nz = cr.z + fz / fl * 7 * dt;
          if (groundHeight(nx, nz) > WATER_Y - 0.1 && Math.hypot(nx, nz) < WORLD_R) {
            cr.x = nx; cr.z = nz;
          }
          cr.mesh.rotation.y = Math.atan2(fx, fz);
          moving = true;
          cr.timer = 0.5;
        } else {
          cr.timer -= dt;
          if (cr.timer <= 0) {
            cr.tx = cr.hx + rr(-7, 7); cr.tz = cr.hz + rr(-7, 7);
            cr.timer = rr(2, 5);
          }
          var wx = cr.tx - cr.x, wz = cr.tz - cr.z;
          var wl = Math.hypot(wx, wz);
          if (wl > 0.4) {
            var nx2 = cr.x + wx / wl * cr.speed * dt, nz2 = cr.z + wz / wl * cr.speed * dt;
            if (groundHeight(nx2, nz2) > WATER_Y - 0.1) { cr.x = nx2; cr.z = nz2; }
            else cr.timer = 0;
            cr.mesh.rotation.y = lerpAngle(cr.mesh.rotation.y, Math.atan2(wx, wz), 1 - Math.exp(-8 * dt));
            moving = true;
          }
        }
        var rc = resolveCollisions(cr.x, cr.z, 0.2);
        cr.x = rc.x; cr.z = rc.z;
        cr.ph += dt * (moving ? 14 : 3);
        var hop = moving ? Math.abs(Math.sin(cr.ph)) * 0.09 : 0;
        cr.mesh.position.set(cr.x, groundHeight(cr.x, cr.z) + hop, cr.z);
        var flap = moving ? Math.sin(cr.ph * 1.6) * 0.7 : Math.sin(cr.ph) * 0.08;
        cr.mesh.userData.wings[0].rotation.z = flap;
        cr.mesh.userData.wings[1].rotation.z = -flap;
      } else { // butterfly
        cr.ang += rr(-1.6, 1.6) * dt;
        var bspeed = 0.9;
        if (pd < 4) {
          cr.ang = Math.atan2(cr.x - player.x, cr.z - player.z) + rr(-0.3, 0.3);
          bspeed = 2.4;
          cr.y += dt * 0.8;
        }
        cr.x += Math.sin(cr.ang) * bspeed * dt;
        cr.z += Math.cos(cr.ang) * bspeed * dt;
        var bl = Math.hypot(cr.x, cr.z);
        if (bl > WORLD_R - 2) cr.ang += Math.PI;
        var gy = groundHeight(cr.x, cr.z);
        cr.y += (gy + 1.7 - cr.y) * dt * 0.4;
        cr.ph += dt;
        cr.mesh.position.set(cr.x, cr.y + Math.sin(cr.ph * 2.6) * 0.18, cr.z);
        cr.mesh.rotation.y = cr.ang;
        var wf = Math.sin(t * 13 + cr.ph) * 0.95;
        cr.mesh.userData.wings[0].rotation.z = wf;
        cr.mesh.userData.wings[1].rotation.z = -wf;
      }
    }

    // --- ambient anim
    for (i = 0; i < waterStripes.length; i++) {
      var ws = waterStripes[i];
      ws.mesh.position.x = ws.x0 + Math.sin(t * 0.7 + ws.ph) * 0.45;
    }
    if (motes) {
      var pa = motes.geometry.attributes.position;
      for (i = 0; i < pa.count; i++) {
        pa.setY(i, moteBase[i * 3 + 1] + Math.sin(t * 0.5 + i * 1.7) * 0.6);
        pa.setX(i, moteBase[i * 3] + Math.sin(t * 0.23 + i) * 0.8);
      }
      pa.needsUpdate = true;
    }
    sunGroup.quaternion.copy(camera.quaternion);

    // --- hunger stub (display-only)
    if (started) {
      hungerAcc += dt * (sprint ? 1.8 : 1);
      if (hungerAcc > 9) {
        hungerAcc = 0;
        hunger = Math.max(0, hunger - 1);
        hungerMeter.set(hunger);
      }
    }
  }

  function loop() {
    requestAnimationFrame(loop);
    var dt = Math.min(clock.getDelta(), 0.05);
    update(dt, clock.elapsedTime);
    renderer.render(scene, camera);
  }
  loop();

  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

})();
