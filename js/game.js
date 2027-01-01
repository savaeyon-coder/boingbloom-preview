/* Boingbloom – release build: 30 levels, 3 worlds, ring bloom, obstacles. Vanilla Canvas 2D, no dependencies.
   All art is original and drawn in code. */
(function () {
  "use strict";

  // ---------------------------------------------------------------- constants
  var WORLD_W = 720;
  var GRAVITY = 1900;
  var MAX_PULL = 230;          // world px of drag for full power
  var MIN_PULL = 22;
  var MAX_SPEED = 1560;
  var BOUNCE_V = 800;
  var R = 27;                  // creature radius
  var STEP = 1 / 120;
  var PERFECT_HALF = 23;       // half width of perfect zone
  var SAVE_KEY = "boingbloom_v1";
  var OLD_SAVE_KEY = "boingbloom_preview_v1";
  var RING_CLOSE_DIST = 120;   // landing this close to an earlier point of the glowing trail closes a ring
  var RING_FLY_DIST = 64;      // flying this close to an earlier trail point closes a ring
  var RING_READY_DIST = 190;   // feedback: trail points this close to the creature are "ready to close"
  var RING_MIN_AREA = 3000;    // world px^2
  var PATH_LIFE = 20;          // seconds a trail point stays usable for a ring
  var MAX_PARTICLES = 420;

  var canvas = document.getElementById("game");
  var ctx = canvas.getContext("2d");
  var $ = function (id) { return document.getElementById(id); };

  var PALETTE = [
    { a: "#ffc9de", b: "#f0609a", c: "#fff0f6" },
    { a: "#ffd6b8", b: "#ff7a59", c: "#fff3ea" },
    { a: "#e0ccff", b: "#9a6cf0", c: "#f5efff" },
    { a: "#c6ecff", b: "#3fa2dc", c: "#eef9ff" },
    { a: "#fff2a8", b: "#f0a91a", c: "#fffbe6" }
  ];

  // ---------------------------------------------------------------- levels
  // Flowers: x, y (top of petals), w, optional move {ax, ay, sp, ph}. y grows downward. Start flower is flowers[0].
  // Buds: floating buds that only bloom when the glowing trail closes a ring around them.
  var LEVELS = window.BB_LEVELS;
  var WORLDS = window.BB_WORLDS;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function num01(v, d) { v = Number(v); return isFinite(v) ? clamp(v, 0, 1) : d; }

  // ---------------------------------------------------------------- save
  var reducePref = false;
  try { reducePref = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) {}
  var save = { unlocked: 1, stars: {}, sound: true, music: 0.7, sfx: 0.9, reduce: reducePref };
  function loadSave() {
    try {
      var raw = localStorage.getItem(SAVE_KEY) || localStorage.getItem(OLD_SAVE_KEY);
      if (!raw) return;
      var o = JSON.parse(raw);
      if (!o || typeof o !== "object") return;
      save.unlocked = clamp(parseInt(o.unlocked, 10) || 1, 1, LEVELS.length);
      save.stars = (o.stars && typeof o.stars === "object") ? o.stars : {};
      if (o.sound === false) save.sound = false;
      save.music = num01(o.music, 0.7); save.sfx = num01(o.sfx, 0.9);
      if (typeof o.reduce === "boolean") save.reduce = o.reduce;
      // levels added after an older save: unlock the one after the last completed level
      for (var k in save.stars) { var i = parseInt(k, 10); if (save.stars[k] > 0 && i + 2 > save.unlocked) save.unlocked = Math.min(LEVELS.length, i + 2); }
    } catch (e) { /* storage unavailable: play without saving */ }
  }
  function writeSave() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {} }
  loadSave();
  function applyAudio() { window.SFX.setEnabled(save.sound); window.SFX.setVolumes(save.music, save.sfx); }
  applyAudio();

  // ---------------------------------------------------------------- state
  var view = { w: 0, h: 0, dpr: 1, scale: 1, ox: 0 };
  var state = "menu";          // menu | levels | settings | play | pause | result
  var settingsFrom = "menu";
  var levelIndex = 0;
  var flowers = [], buds = [], spikes = [], maws = [], winds = [], portals = [];
  var curLevel = null, curWorld = 0, ringReady = null, wiltWarned = {};
  var levelTime = 0;
  var throwsLeft = 0, throwsUsed = 0;
  var score = 0, petals = 0, combo = 0, bestCombo = 0, perfects = 0, rings = 0;
  var player = null;
  var particles = [], floaters = [], ringFx = [];
  var loopPath = [], flightStart = 0;
  var cam = { y: 0 }, camStart = 0;
  var shake = 0, hitStop = 0, slowmo = 0, flash = 0;
  var aim = null;              // { sx, sy, cx, cy, pointerId, key }
  var keyAim = { angle: -Math.PI / 2, power: 0.7 };
  var resultTimer = 0, hintTimer = 0, endReason = "", won = false;
  var sparkleTimer = 0, ambientTimer = 0, confettiTimer = 0, lastPowerStep = -1;
  var motes = [];
  var layers = {};
  var stats = { hitStops: 0, flashes: 0, rings: 0, budBlooms: 0, maxParticles: 0, emptyLoops: 0 };

  // ---------------------------------------------------------------- resize + pre-rendered background layers
  function resize() {
    view.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    view.w = window.innerWidth; view.h = window.innerHeight;
    canvas.width = Math.round(view.w * view.dpr);
    canvas.height = Math.round(view.h * view.dpr);
    view.scale = Math.min(view.w / WORLD_W, view.h / 760);
    if (view.w / view.h < 0.8) view.scale = view.w / WORLD_W; // portrait: use full width
    view.ox = (view.w - WORLD_W * view.scale) / 2;
    buildLayers();
    initMotes();
  }
  function rnd(i) { var x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function mkLayer(h) {
    var c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(view.w * view.dpr)); c.height = Math.max(1, Math.round(h * view.dpr));
    var g = c.getContext("2d"); g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    return { c: c, g: g, h: h };
  }
  function hillY(x, h, amp, ph) { return h * 0.28 + Math.sin(x * 0.0055 + ph) * amp + Math.sin(x * 0.013 + ph * 2.1) * amp * 0.35; }
  function buildLayers() {
    var W = view.w, u = clamp(Math.min(view.w, view.h) / 600, 0.6, 1.5), i, x;
    // far mountains
    var hM = Math.max(160, view.h * 0.5), L = mkLayer(hM), g = L.g;
    var peaks = [], stp = 170 * u;
    for (x = -stp, i = 0; x <= W + stp; x += stp, i++) peaks.push([x + rnd(i) * stp * 0.5, hM * (0.12 + rnd(i + 50) * 0.3)]);
    var mp = new Path2D();
    mp.moveTo(-stp, hM);
    for (i = 0; i < peaks.length; i++) {
      var pk = peaks[i], nx = peaks[i + 1] || [W + stp * 2, hM * 0.4];
      mp.lineTo(pk[0], pk[1]);
      mp.quadraticCurveTo((pk[0] + nx[0]) / 2, Math.max(pk[1], nx[1]) + hM * 0.2, nx[0], nx[1]);
    }
    mp.lineTo(W + stp * 2, hM); mp.closePath();
    var grd = g.createLinearGradient(0, 0, 0, hM); grd.addColorStop(0, "#cdb8ef"); grd.addColorStop(0.6, "#e6cdea"); grd.addColorStop(1, "#f7dde4");
    g.fillStyle = grd; g.fill(mp);
    g.save(); g.clip(mp);
    g.fillStyle = "rgba(255,255,255,0.8)";
    for (i = 0; i < peaks.length; i++) { pk = peaks[i]; var cw = 34 * u; g.beginPath(); g.moveTo(pk[0] - cw * 2, pk[1] - 2); g.lineTo(pk[0] + cw * 2, pk[1] - 2); g.lineTo(pk[0] + cw, pk[1] + cw * 0.7); g.lineTo(pk[0] + cw * 0.3, pk[1] + cw * 0.45); g.lineTo(pk[0] - cw * 0.2, pk[1] + cw * 0.8); g.lineTo(pk[0] - cw, pk[1] + cw * 0.6); g.closePath(); g.fill(); }
    g.fillStyle = "rgba(120,90,170,0.12)";
    for (i = 0; i < peaks.length; i++) { pk = peaks[i]; g.beginPath(); g.moveTo(pk[0], pk[1]); g.lineTo(pk[0] + 140 * u, hM); g.lineTo(pk[0] + 20 * u, hM); g.closePath(); g.fill(); }
    g.restore();
    var mist = g.createLinearGradient(0, hM * 0.55, 0, hM); mist.addColorStop(0, "rgba(255,240,245,0)"); mist.addColorStop(1, "rgba(255,240,245,0.85)");
    g.fillStyle = mist; g.fillRect(0, hM * 0.55, W, hM * 0.45);
    layers.mountains = L;
    // mid hills with round trees
    var hH = Math.max(140, view.h * 0.45); L = mkLayer(hH); g = L.g;
    var hp = new Path2D(); hp.moveTo(0, hH);
    for (x = 0; x <= W + 10; x += 10) hp.lineTo(x, hillY(x, hH, 26 * u, 0.7));
    hp.lineTo(W, hH); hp.closePath();
    grd = g.createLinearGradient(0, 0, 0, hH); grd.addColorStop(0, "#b4e59a"); grd.addColorStop(1, "#8fcf78");
    for (i = 0, x = 20 * u; x < W; x += (60 + rnd(i + 9) * 70) * u, i++) {
      var ty = hillY(x, hH, 26 * u, 0.7) + 6 * u, tr = (14 + rnd(i + 3) * 12) * u;
      g.fillStyle = "#7a5a44"; g.fillRect(x - 2 * u, ty - tr * 0.6, 4 * u, tr * 0.9);
      g.fillStyle = i % 3 === 0 ? "#6fbf62" : "#7ccb6a";
      g.beginPath(); g.arc(x, ty - tr, tr, 0, Math.PI * 2); g.arc(x - tr * 0.6, ty - tr * 0.6, tr * 0.7, 0, Math.PI * 2); g.arc(x + tr * 0.6, ty - tr * 0.6, tr * 0.7, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(255,255,255,0.18)"; g.beginPath(); g.arc(x - tr * 0.3, ty - tr * 1.3, tr * 0.4, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = grd; g.fill(hp);
    g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = 2 * u; g.stroke(hp);
    layers.hills = L;
    // near meadow with grass tufts and tiny flowers
    var hN = Math.max(120, view.h * 0.38); L = mkLayer(hN); g = L.g;
    var np = new Path2D(); np.moveTo(0, hN);
    for (x = 0; x <= W + 10; x += 10) np.lineTo(x, hillY(x, hN, 18 * u, 2.4) + hN * 0.05);
    np.lineTo(W, hN); np.closePath();
    grd = g.createLinearGradient(0, 0, 0, hN); grd.addColorStop(0, "#8fd86c"); grd.addColorStop(1, "#5fb84a");
    g.fillStyle = grd; g.fill(np);
    g.save(); g.clip(np);
    for (i = 0; i < W / (9 * u); i++) {
      x = rnd(i + 100) * W; var gy = hillY(x, hN, 18 * u, 2.4) + hN * 0.05 + rnd(i + 7) * hN * 0.6;
      g.strokeStyle = i % 2 ? "rgba(60,140,50,0.55)" : "rgba(170,230,130,0.6)"; g.lineWidth = 1.6 * u;
      g.beginPath(); g.moveTo(x, gy); g.quadraticCurveTo(x - 2 * u, gy - 7 * u, x - 4 * u, gy - 12 * u); g.moveTo(x, gy); g.quadraticCurveTo(x + 2 * u, gy - 6 * u, x + 4 * u, gy - 10 * u); g.stroke();
      if (i % 5 === 0) { g.fillStyle = ["#ffffff", "#ffb3d1", "#fff08a", "#c9b3ff"][i % 4]; g.beginPath(); g.arc(x + 3 * u, gy - 12 * u, 2.6 * u, 0, Math.PI * 2); g.fill(); g.fillStyle = "#ffcf33"; g.beginPath(); g.arc(x + 3 * u, gy - 12 * u, 1 * u, 0, Math.PI * 2); g.fill(); }
    }
    g.restore();
    g.strokeStyle = "rgba(255,255,255,0.4)"; g.lineWidth = 2.5 * u; g.stroke(np);
    layers.near = L;
    // vignette
    L = mkLayer(view.h); g = L.g;
    var vg = g.createRadialGradient(view.w / 2, view.h / 2, Math.min(view.w, view.h) * 0.35, view.w / 2, view.h / 2, Math.max(view.w, view.h) * 0.75);
    vg.addColorStop(0, "rgba(70,30,90,0)"); vg.addColorStop(1, "rgba(70,30,90,0.22)");
    g.fillStyle = vg; g.fillRect(0, 0, view.w, view.h);
    layers.vignette = L;
  }
  function initMotes() {
    motes = [];
    var n = save.reduce ? 12 : 34;
    for (var i = 0; i < n; i++) motes.push({ x: Math.random() * view.w, y: Math.random() * view.h, r: 1 + Math.random() * 2.2, sp: 8 + Math.random() * 22, ph: Math.random() * 6 });
  }
  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", function () { setTimeout(resize, 150); });
  resize();

  function screenToWorld(sx, sy) { return { x: (sx - view.ox) / view.scale, y: sy / view.scale + cam.y }; }
  function viewH() { return view.h / view.scale; }
  function wx(x) { return view.ox + x * view.scale; }
  function wy(y) { return (y - cam.y) * view.scale; }
  function fx(n) { return save.reduce ? Math.ceil(n * 0.5) : n; }

  // ---------------------------------------------------------------- level setup
  function buildLevel(i) {
    var L = LEVELS[i];
    flowers = L.flowers.map(function (f, k) {
      return { bx: f.x, by: f.y, x: f.x, y: f.y, w: f.w, move: f.move || null, bloom: k === 0 ? 1 : 0, bloomed: k === 0, squash: 0, wob: 0, wobV: 0, start: k === 0, species: (k + i * 2) % PALETTE.length };
    });
    flowers.forEach(function (f, k) { f.wilt = L.flowers[k].wilt || 0; f.wiltMax = f.wilt; f.wilted = false; f.visits = k === 0 ? 1 : 0; });
    buds = (L.buds || []).map(function (b, k) { return { x: b.x, y: b.y, ringed: false, pending: 0, open: 0, ph: k * 1.7 }; });
    spikes = (L.spikes || []).map(function (o) { return { x: o.x, y: o.y, w: o.w, h: o.h }; });
    maws = (L.maws || []).map(function (o) { return { bx: o.x, by: o.y, x: o.x, y: o.y, w: o.w, h: o.h, move: o.move || null }; });
    winds = (L.wind || []).map(function (o) { return { x: o.x, y: o.y, w: o.w, h: o.h, fx: o.fx || 0, fy: o.fy || 0 }; });
    portals = (L.portals || []).map(function (o, k) { return { x: o.x, y: o.y, pair: o.pair, r: 34, color: k < 2 ? 0 : 1, cool: 0, spin: 0 }; });
    curLevel = L; curWorld = L.world || 0; ringReady = null; wiltWarned = {};
    levelIndex = i;
    throwsLeft = L.throws; throwsUsed = 0;
    score = 0; combo = 0; bestCombo = 0; perfects = 0; rings = 0;
    levelTime = 0;
    particles = []; floaters = []; ringFx = []; loopPath = []; flightStart = 0;
    var s = flowers[0];
    player = { x: s.x, y: s.y - R * 0.85 + 4, vx: 0, vy: 0, on: s, state: "rest", hopT: 0, hopDur: 0.42, hopH: 62, hopY: 0, sx: 1, sy: 1, svx: 0, svy: 0, face: 1, blink: 0, mood: "idle", moodT: 0, rot: 0, lookX: 0, lookY: 0, sprout: 0 };
    cam.y = player.y - viewH() * 0.70; camStart = cam.y;
    aim = null; shake = 0; hitStop = 0; slowmo = 0; flash = 0; confettiTimer = 0;
    window.SFX.slowmo(false);
    resultTimer = 0; won = false; endReason = "";
    hintTimer = buds.length ? 9 : 6;
    updateHud();
  }

  function updateFlowers(dt) {
    for (var i = 0; i < flowers.length; i++) {
      var f = flowers[i];
      if (f.move) {
        var t = levelTime * f.move.sp + f.move.ph;
        f.x = f.bx + Math.sin(t) * f.move.ax;
        f.y = f.by + Math.sin(t) * f.move.ay;
      }
      if (f.bloomed && f.bloom < 1) f.bloom = Math.min(1, f.bloom + dt / 0.5);
      if (f.wilt > 0 && !f.bloomed && !f.wilted && state === "play" && !won) {
        if (!(player && player.on === f)) f.wiltLeft = (f.wiltLeft == null ? f.wilt : f.wiltLeft) - dt;
        if (f.wiltLeft <= 0) { f.wilted = true; petalBurst(f.x, f.y, { a: "#b9a58a", b: "#7d6a55", c: "#d8cbb8" }); floater(f.x, f.y - 60, "wilted!", "#8a7460", 0.9); window.SFX.wilt && window.SFX.wilt(); }
      }
    }
    for (i = 0; i < maws.length; i++) {
      var m = maws[i];
      if (m.move) { var mt = levelTime * m.move.sp + m.move.ph; m.x = m.bx + Math.sin(mt) * m.move.ax; m.y = m.by + Math.sin(mt) * m.move.ay; }
    }
    for (i = 0; i < portals.length; i++) { portals[i].spin += dt * 2.2; if (portals[i].cool > 0) portals[i].cool -= dt; }
    // a wilted flower that is still needed makes the level impossible: end it kindly
    if (state === "play" && !won && resultTimer <= 0 && player && player.state !== "dead") {
      for (i = 0; i < flowers.length; i++) if (flowers[i].wilted && !flowers[i].bloomed && player.on !== flowers[i]) { fail("wilt"); break; }
    }
    for (i = 0; i < flowers.length; i++) {
      f = flowers[i];
      if (f.squash > 0) f.squash = Math.max(0, f.squash - dt * 6);
      f.wobV += (-f.wob * 170 - f.wobV * 7) * dt;
      f.wob += f.wobV * dt;
    }
  }

  function bloomedCount() {
    var n = 0, i;
    for (i = 0; i < flowers.length; i++) if (flowers[i].bloomed && !flowers[i].start) n++;
    for (i = 0; i < buds.length; i++) if (buds[i].ringed) n++;
    return n;
  }
  function targetCount() { return flowers.length - 1 + buds.length; }

  // ---------------------------------------------------------------- screens
  function show(id, on) { $(id).classList.toggle("hidden", !on); }
  function worldVisible() { return !!player && (state === "play" || state === "pause" || state === "result" || (state === "settings" && settingsFrom === "pause")); }
  function setScreen(s) {
    state = s;
    show("support", false);
    show("menu", s === "menu");
    show("levels", s === "levels");
    show("settings", s === "settings");
    show("pause", s === "pause");
    show("result", s === "result");
    show("hud", s === "play" || s === "pause" || s === "result" || (s === "settings" && settingsFrom === "pause"));
    if (s !== "play") show("hint", false);
    if (s === "levels") renderLevels();
    if (s === "menu" || s === "levels") { cam.y = 0; camStart = 0; shake = 0; flash = 0; window.SFX.slowmo(false); }
    window.SFX.pauseMusic(s === "pause" || (s === "settings" && settingsFrom === "pause"));
  }
  function renderLevels() {
    var g = $("levelGrid"); g.innerHTML = "";
    var total = 0; for (var k in save.stars) total += save.stars[k] || 0;
    $("levelsTotal").textContent = "\u2605 " + total + " / " + (LEVELS.length * 3);
    WORLDS.forEach(function (W, wi) {
      var sec = document.createElement("div"); sec.className = "world-sec w" + wi;
      var head = document.createElement("div"); head.className = "world-head";
      head.innerHTML = "<b>World " + (wi + 1) + " \u00b7 " + W.name + "</b><small>" + W.sub + "</small>";
      sec.appendChild(head);
      var grid = document.createElement("div"); grid.className = "level-grid";
      LEVELS.forEach(function (L, i) {
        if ((L.world || 0) !== wi) return;
        var b = document.createElement("button");
        var locked = i + 1 > save.unlocked;
        b.className = "lvl" + (locked ? " locked" : "") + (L.buds ? " ringlvl" : "");
        var st = save.stars[i] || 0;
        b.innerHTML = "<b>" + (locked ? "&#128274;" : (i + 1)) + "</b><span class=\"st\">" + (locked ? "" : starStr(st)) + "</span><small>" + L.name + "</small>";
        if (!locked) b.addEventListener("click", function () { window.SFX.init(); window.SFX.click(); startLevel(i); });
        grid.appendChild(b);
      });
      sec.appendChild(grid);
      g.appendChild(sec);
    });
  }
  function starStr(n) { var s = ""; for (var i = 0; i < 3; i++) s += i < n ? "\u2605" : "\u2606"; return s; }

  function startLevel(i) {
    buildLevel(i);
    setScreen("play");
    updateHint();
  }

  function updateHud() {
    $("hudLevel").textContent = String(levelIndex + 1);
    $("hudFlowers").textContent = bloomedCount() + "/" + targetCount();
    $("hudThrows").textContent = String(throwsLeft);
    var c = $("hudCombo");
    c.querySelector("b").textContent = "x" + combo;
    c.classList.toggle("on", combo > 0);
  }
  function popHud(id) { var c = $(id); c.classList.remove("pop"); void c.offsetWidth; c.classList.add("pop"); setTimeout(function () { c.classList.remove("pop"); }, 160); }
  function updateHint() {
    var h = $("hint");
    if (state !== "play" || hintTimer <= 0 || !player || player.state !== "rest") { show("hint", false); return; }
    var txt = levelIndex === 0 ? "Drag back and release to launch!" : "Drag back & release to launch";
    if (curLevel && curLevel.hint && throwsUsed === 0) txt = curLevel.hint;
    if (buds.length && rings === 0 && !(curLevel && curLevel.hint && throwsUsed === 0)) txt = "Fly over the buds, then come back under them: close a glowing ring!";
    if (ringReady && ringReady.close && player.state === "fly") txt = "Ring ready! Cross or land on the glowing trail to close the loop";
    if (h.textContent !== txt) h.textContent = txt;
    show("hint", true);
  }

  // ---------------------------------------------------------------- aiming
  function canAim() { return state === "play" && player && (player.state === "rest" || player.state === "hop") && !won && resultTimer <= 0; }

  function aimVector() {
    if (!aim) return null;
    if (aim.key) {
      var p = keyAim.power;
      return { vx: Math.cos(keyAim.angle) * MAX_SPEED * p, vy: Math.sin(keyAim.angle) * MAX_SPEED * p, power: p };
    }
    var dx = aim.sx - aim.cx, dy = aim.sy - aim.cy;   // pull back => launch opposite to drag
    var len = Math.hypot(dx, dy) / view.scale;          // world units, so power feels the same on every screen
    if (len < MIN_PULL) return null;
    var power = clamp(len / MAX_PULL, 0.18, 1);
    var ang = Math.atan2(dy, dx);
    return { vx: Math.cos(ang) * MAX_SPEED * power, vy: Math.sin(ang) * MAX_SPEED * power, power: power };
  }

  function launch() {
    var v = aimVector();
    if (!v) { if (aim) window.SFX.cancel(); aim = null; canvas.classList.remove("aiming"); lastPowerStep = -1; return; }
    if (player.state === "hop") { player.state = "rest"; player.hopY = 0; player.y = player.on.y - R * 0.85 + 4; }
    var from = player.on;
    player.vx = v.vx; player.vy = v.vy;
    player.state = "fly";
    player.ignoreFlower = from;
    player.on = null;
    player.sx = 0.7; player.sy = 1.35; player.svx = 0; player.svy = 0;
    player.mood = "excited"; player.moodT = 0;
    if (from) { from.squash = 0.8; from.wobV -= 6 * v.power; }
    throwsLeft--; throwsUsed++;
    startFlightPath();
    dustPuff(player.x, player.y + R * 0.8, fx(10));
    aim = null; lastPowerStep = -1;
    canvas.classList.remove("aiming");
    hintTimer = 0; updateHint();
    window.SFX.launch(v.power);
    updateHud();
  }

  // ---------------------------------------------------------------- ring bloom (glowing trail loops)
  function pathPush(x, y, f) { loopPath.push({ x: x, y: y, t: levelTime, f: f || null }); }
  function prunePath() {
    var cut = 0;
    while (cut < loopPath.length - 1 && levelTime - loopPath[cut].t > PATH_LIFE) cut++;
    if (loopPath.length - cut > 520) cut = loopPath.length - 520;
    if (cut > 0) { loopPath.splice(0, cut); flightStart = Math.max(0, flightStart - cut); }
  }
  function startFlightPath() {
    prunePath();
    var l = loopPath[loopPath.length - 1];
    if (!l || Math.hypot(l.x - player.x, l.y - player.y) > 4) pathPush(player.x, player.y);
    else l.t = levelTime;
    flightStart = loopPath.length - 1;
  }
  function segInter(a, b, c, d) {
    var d1x = b.x - a.x, d1y = b.y - a.y, d2x = d.x - c.x, d2y = d.y - c.y;
    var den = d1x * d2y - d1y * d2x;
    if (Math.abs(den) < 1e-6) return null;
    var t = ((c.x - a.x) * d2y - (c.y - a.y) * d2x) / den;
    var u = ((c.x - a.x) * d1y - (c.y - a.y) * d1x) / den;
    if (t > 0 && t < 1 && u > 0 && u < 1) return { x: a.x + d1x * t, y: a.y + d1y * t };
    return null;
  }
  function polyArea(p) { var a = 0; for (var i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j].x + p[i].x) * (p[j].y - p[i].y); return Math.abs(a / 2); }
  function inPoly(x, y, p) {
    var c = false;
    for (var i = 0, j = p.length - 1; i < p.length; j = i++) {
      if (((p[i].y > y) !== (p[j].y > y)) && (x < (p[j].x - p[i].x) * (y - p[i].y) / (p[j].y - p[i].y) + p[i].x)) c = !c;
    }
    return c;
  }
  function budsInside(poly) {
    var hit = [];
    for (var i = 0; i < buds.length; i++) if (!buds[i].ringed && inPoly(buds[i].x, buds[i].y, poly)) hit.push(buds[i]);
    return hit;
  }
  // returns {poly, pt, hit} for the best closable loop from the current position, or null
  function findClosable(dist, flying) {
    var n = loopPath.length; if (n < 6 || !buds.length) return null;
    var c = loopPath[n - 1];
    var lim = flying ? Math.min(flightStart, n - 3) : flightStart;
    var best = null, i;
    // 1) the current flight segment crosses an earlier trail segment
    if (flying && n >= 2) {
      var a = loopPath[n - 2], b = loopPath[n - 1];
      for (var j = 0; j < lim; j++) {
        var p = segInter(a, b, loopPath[j], loopPath[j + 1]);
        if (p) { var poly = [p].concat(loopPath.slice(j + 1, n - 1)); if (poly.length >= 4 && polyArea(poly) >= RING_MIN_AREA) { var h = budsInside(poly); if (!best || h.length > best.hit.length) best = { poly: poly, pt: p, hit: h }; } }
      }
    }
    // 2) close to an earlier trail point (generous tolerance)
    for (i = 0; i < lim; i++) {
      var q = loopPath[i];
      if (n - 1 - i < 14) continue;            // ignore the trail just behind the creature
      var d = Math.hypot(q.x - c.x, q.y - c.y);
      if (d < dist) {
        var poly2 = loopPath.slice(i);
        if (poly2.length >= 4 && polyArea(poly2) >= RING_MIN_AREA) { var h2 = budsInside(poly2); if (!best || h2.length > best.hit.length) best = { poly: poly2, pt: c, hit: h2, d: d }; }
      }
    }
    return best;
  }
  // 3) landing back on a flower visited earlier: the trail between the two visits is the loop
  function findReturnLoop() {
    var f = player.on; if (!f || !buds.length) return null;
    var n = loopPath.length;
    for (var i = flightStart - 1; i >= 0; i--) {
      var q = loopPath[i];
      if (q.f === f && flightStart - i >= 6) {
        var poly = loopPath.slice(i);
        if (poly.length >= 4 && polyArea(poly) >= RING_MIN_AREA) return { poly: poly, pt: loopPath[n - 1], hit: budsInside(poly) };
      }
    }
    return null;
  }
  function closeRing(poly, pt) {
    if (poly.length < 4 || polyArea(poly) < RING_MIN_AREA) return false;
    var hit = [];
    for (var i = 0; i < buds.length; i++) if (!buds[i].ringed && inPoly(buds[i].x, buds[i].y, poly)) hit.push(buds[i]);
    // an empty loop must not erase the trail: the player may still be building a bigger loop around the buds
    if (!hit.length) {
      if (buds.some(function (b) { return !b.ringed; })) { ringFx.push({ poly: poly.map(function (q) { return { x: q.x, y: q.y }; }), t: 0, life: 0.6, ok: false }); stats.emptyLoops++; }
      return false;
    }
    var copy = poly.map(function (q) { return { x: q.x, y: q.y }; });
    loopPath = [{ x: pt.x, y: pt.y, t: levelTime, f: null }];
    if (Math.hypot(player.x - pt.x, player.y - pt.y) > 1) pathPush(player.x, player.y, player.on);
    else loopPath[0].f = player.on || null;
    flightStart = 0;
    if (!hit.length) {
      if (buds.length) { ringFx.push({ poly: copy, t: 0, life: 0.6, ok: false }); stats.emptyLoops++; }
      return true;
    }
    rings++; stats.rings++;
    hit.sort(function (a, b) { return Math.hypot(a.x - pt.x, a.y - pt.y) - Math.hypot(b.x - pt.x, b.y - pt.y); });
    var maxDelay = 0;
    hit.forEach(function (b, k) { b.ringed = true; b.pending = 0.18 + k * 0.16; b.chain = k; maxDelay = Math.max(maxDelay, b.pending); });
    var cx = 0, cy = 0; hit.forEach(function (b) { cx += b.x; cy += b.y; }); cx /= hit.length; cy /= hit.length;
    var bonus = 150 * hit.length * (hit.length > 1 ? 2 : 1);
    score += bonus;
    ringFx.push({ poly: copy, t: 0, life: 1.1, ok: true });
    floater(cx, cy - 70, hit.length > 1 ? "RING BLOOM x" + hit.length + "!" : "RING BLOOM!", "#ff6fae", 1.25);
    floater(cx, cy - 30, "+" + bonus, "#5fbf4a", 0.9);
    for (i = 0; i < copy.length; i += (save.reduce ? 10 : 5)) addP({ x: copy[i].x, y: copy[i].y, vx: (Math.random() - 0.5) * 60, vy: -40 - Math.random() * 60, life: 0.6 + Math.random() * 0.5, size: 3 + Math.random() * 3, color: i % 2 ? "#fff3b0" : "#ffc2e0", kind: "glow", g: -20 });
    hitStop = Math.max(hitStop, save.reduce ? 0.03 : 0.07); stats.hitStops++;
    flashAdd(0.35); shakeAdd(6);
    player.mood = "happy"; player.moodT = 1.2;
    window.SFX.ring(hit.length);
    updateHud(); popHud("hudFlowers");
    checkWin(maxDelay + 0.5);
    return true;
  }

  function checkRingFlight() {
    if (!buds.length || won) return;
    var r = findClosable(RING_FLY_DIST, true);
    if (r) closeRing(r.poly, r.pt);
  }
  function checkRingLanding() {
    if (!buds.length) return;
    var r = findClosable(RING_CLOSE_DIST, false) || findReturnLoop();
    if (r) closeRing(r.poly, r.pt);
  }
  function updateRingReady() {
    ringReady = null;
    if (!buds.length || won || !player) return;
    if (player.state !== "fly") return;
    var n = loopPath.length; if (n < 6) return;
    var c = loopPath[n - 1], bestD = RING_READY_DIST, bestI = -1;
    for (var i = 0; i < Math.min(flightStart, n - 3); i++) {
      if (n - 1 - i < 14) continue;
      var d = Math.hypot(loopPath[i].x - c.x, loopPath[i].y - c.y);
      if (d < bestD) { bestD = d; bestI = i; }
    }
    if (bestI < 0) return;
    var poly = loopPath.slice(bestI);
    if (poly.length < 4 || polyArea(poly) < RING_MIN_AREA) return;
    ringReady = { x: loopPath[bestI].x, y: loopPath[bestI].y, d: bestD, close: bestD < RING_READY_DIST * 0.6, hit: budsInside(poly) };
  }

  // ---------------------------------------------------------------- physics
  function flowerAt(x, y, prevBottom) {
    for (var i = 0; i < flowers.length; i++) {
      var f = flowers[i];
      if (f.wilted) continue;
      if (f === player.ignoreFlower) {
        if (Math.abs(x - f.x) > f.w * 0.5 + R || y + R * 0.85 < f.y - 30) player.ignoreFlower = null;
        continue;
      }
      var half = f.w * 0.5;
      if (x > f.x - half - R * 0.35 && x < f.x + half + R * 0.35) {
        var bottom = y + R * 0.85;
        if (prevBottom <= f.y + 4 && bottom >= f.y - 2 && bottom <= f.y + 70) return f;
      }
    }
    return null;
  }

  function land(f) {
    var perfect = Math.abs(player.x - f.x) <= PERFECT_HALF;
    pathPush(player.x, f.y - R * 0.85 + 4, f);
    f.visits = (f.visits || 0) + 1;
    if (f.wilt > 0 && !f.bloomed) f.wiltLeft = f.wilt;   // landing refreshes a wilting flower
    player.y = f.y - R * 0.85 + 4;
    player.vx = 0; player.vy = 0;
    player.on = f;
    f.squash = 1; f.wobV += perfect ? 10 : 7;
    player.sx = 1.45; player.sy = 0.6; player.svx = 0; player.svy = 0;
    var firstBloom = !f.bloomed;
    if (firstBloom) { f.bloomed = true; f.bloom = 0; }
    player.state = "hop";
    player.hopT = 0;
    player.hopDur = perfect ? 0.62 : 0.42;
    player.hopH = perfect ? 150 : 62;
    player.hopY = 0;
    if (perfect) {
      combo++; bestCombo = Math.max(bestCombo, combo);
      perfects++;
      player.sx = 1.6; player.sy = 0.48;
      player.mood = "happy"; player.moodT = 1.0;
      score += 100 + combo * 25;
      hitStop = save.reduce ? 0.03 : Math.min(0.1, 0.05 + combo * 0.01); stats.hitStops++;
      flashAdd(Math.min(0.42, 0.2 + combo * 0.04));
      shakeAdd(Math.min(10, 4 + combo));
      burst(player.x, f.y, fx(18 + combo * 3), true);
      sparks(f.x, f.y - 4, fx(10 + combo * 2));
      ring(f.x, f.y, "#fff3b0", 1);
      if (combo > 1) ring(f.x, f.y, "#ffb3d9", 1.5);
      addP({ x: f.x, y: f.y, vx: 0, vy: 0, life: 0.55, size: 1, color: "#fff6c8", kind: "rays", g: 0 });
      floater(player.x, f.y - 70, combo > 1 ? "PERFECT x" + combo : "PERFECT!", "#ff9f1c", 1.15 + Math.min(0.5, combo * 0.08));
      window.SFX.perfect(combo - 1);
      popHud("hudCombo");
    } else {
      if (combo > 0) { window.SFX.comboBreak(); floater(player.x, f.y - 60, "combo lost", "#9a82a3", 0.75); }
      combo = 0;
      player.mood = "smile"; player.moodT = 0.6;
      score += 20;
      shakeAdd(2.5);
      burst(player.x, f.y, fx(10), false);
      window.SFX.boing(0);
    }
    dustPuff(player.x, f.y, fx(6));
    if (firstBloom) {
      score += 50; petals++;
      floater(f.x + 40, f.y - 20, "+50", "#5fbf4a", 0.85);
      if (!perfect) window.SFX.bloom();
      petalBurst(f.x, f.y, PALETTE[f.species]);
      popHud("hudFlowers");
    }
    checkRingLanding();
    updateHud();
    checkWin(0);
  }

  function checkWin(extra) {
    if (bloomedCount() >= targetCount() && !won) {
      won = true;
      resultTimer = 1.0 + (extra || 0);
      confettiTimer = 0.25 + (extra || 0) * 0.6;
    } else if (won && extra) resultTimer = Math.max(resultTimer, 1.0 + extra);
  }

  function nearestTarget() {
    var best = null, bd = 1e9, i, d;
    for (i = 0; i < flowers.length; i++) if (!flowers[i].bloomed) { d = Math.hypot(flowers[i].x - player.x, flowers[i].y - player.y); if (d < bd) { bd = d; best = flowers[i]; } }
    for (i = 0; i < buds.length; i++) if (!buds[i].ringed) { d = Math.hypot(buds[i].x - player.x, buds[i].y - player.y); if (d < bd) { bd = d; best = buds[i]; } }
    return best;
  }

  function stepPhysics(dt) {
    levelTime += dt;
    updateFlowers(dt);
    if (!player) return;
    var i;
    if (player.state === "fly") {
      var prevBottom = player.y + R * 0.85;
      player.vy += GRAVITY * dt;
      applyWind(dt);
      player.x += player.vx * dt;
      player.y += player.vy * dt;
      if (player.vx !== 0) player.face = player.vx > 0 ? 1 : -1;
      if (hitSpike()) fail("spike");
      else collideWalls();
      if (player.state === "fly") checkPortals();
      var lp = loopPath[loopPath.length - 1];
      if (!lp || Math.hypot(lp.x - player.x, lp.y - player.y) > 9) { pathPush(player.x, player.y); if (!won) checkRingFlight(); }
      if (player.vy > 0) {
        var f = flowerAt(player.x, player.y, prevBottom);
        if (f) land(f);
      }
      if (player.state === "fly") {
        var lowest = -1e9;
        for (i = 0; i < flowers.length; i++) lowest = Math.max(lowest, flowers[i].y);
        if (player.y > Math.max(lowest + 420, cam.y + viewH() + 200)) fail("fell");
        if (player.x < -260 || player.x > WORLD_W + 260) fail("fell");
      }
    } else if ((player.state === "rest" || player.state === "hop") && player.on) {
      player.x = player.on.x;
      var baseY = player.on.y - R * 0.85 + 4;
      if (player.state === "hop") {
        player.hopT += dt;
        var u = Math.min(1, player.hopT / player.hopDur);
        player.hopY = -player.hopH * 4 * u * (1 - u);
        if (u >= 1) { player.state = "rest"; player.hopY = 0; player.sx = 1.25; player.sy = 0.8; player.on.squash = 0.5; player.on.wobV += 3; window.SFX.hop(); }
      } else player.hopY = 0;
      player.y = baseY + (player.hopY || 0);
    }
    // squash spring
    var k = 260, d = 16;
    player.svx += ((1 - player.sx) * k - player.svx * d) * dt;
    player.svy += ((1 - player.sy) * k - player.svy * d) * dt;
    player.sx += player.svx * dt; player.sy += player.svy * dt;
    if (player.state === "hop") {
      var u2 = Math.min(1, player.hopT / player.hopDur);
      var st = Math.sin(u2 * Math.PI) * (player.hopH > 100 ? 0.3 : 0.18);
      player.sx += (1 - st - player.sx) * Math.min(1, dt * 10);
      player.sy += (1 + st - player.sy) * Math.min(1, dt * 10);
      player.rot = 0;
    } else if (player.state === "fly") {
      var sp = Math.hypot(player.vx, player.vy);
      var stretch = clamp(sp / 2600, 0, 0.35);
      player.rot = Math.atan2(player.vy, player.vx);
      player.sx += (1 - stretch - player.sx) * Math.min(1, dt * 8);
      player.sy += (1 + stretch - player.sy) * Math.min(1, dt * 8);
    } else player.rot = 0;
    // eyes: follow the aim, the flight direction, or glance at the next target
    var lx = 0, ly = 0;
    if (aim) { var v = aimVector(); if (v) { var vl = Math.hypot(v.vx, v.vy) || 1; lx = v.vx / vl; ly = v.vy / vl; } else ly = 0.3; }
    else if (player.state === "fly") { var fl = Math.hypot(player.vx, player.vy) || 1; lx = player.vx / fl; ly = player.vy / fl; }
    else if (player.state === "dead") { lx = 0; ly = 1; }
    else { var tg = nearestTarget(); if (tg) { var tl = Math.hypot(tg.x - player.x, tg.y - player.y) || 1; lx = (tg.x - player.x) / tl * 0.8; ly = (tg.y - player.y) / tl * 0.8; } lx += Math.sin(levelTime * 0.7) * 0.2; }
    player.lookX += (lx - player.lookX) * Math.min(1, dt * 12);
    player.lookY += (ly - player.lookY) * Math.min(1, dt * 12);
    var sproutT = player.state === "fly" ? clamp(-player.vx / 1800, -0.7, 0.7) : Math.sin(levelTime * 2) * 0.12;
    player.sprout += (sproutT - player.sprout) * Math.min(1, dt * 8);
    player.blink += dt;
    if (player.moodT > 0) { player.moodT -= dt; if (player.moodT <= 0) player.mood = "idle"; }
    if (player.state === "fly") { sparkleTimer -= dt; if (sparkleTimer <= 0) { sparkleTimer = save.reduce ? 0.08 : 0.035; addP({ x: player.x + (Math.random() - 0.5) * 14, y: player.y + (Math.random() - 0.5) * 14, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30, life: 0.5 + Math.random() * 0.3, size: 2 + Math.random() * 2.5, color: buds.length ? "#ffe27a" : "#fff7d6", kind: "glow", g: 0 }); } }
    // out of launches: last launch used and creature at rest without completing the level
    if (!won && throwsLeft <= 0 && player.state === "rest" && resultTimer <= 0) {
      endReason = "throws";
      player.state = "dead";
      player.mood = "sad";
      window.SFX.outOfThrows();
      resultTimer = 0.8;
    }
  }

  function inZone(z, x, y, pad) { pad = pad || 0; return x > z.x - pad && x < z.x + z.w + pad && y > z.y - pad && y < z.y + z.h + pad; }
  function applyWind(dt) {
    for (var i = 0; i < winds.length; i++) {
      var z = winds[i];
      if (inZone(z, player.x, player.y)) { player.vx += z.fx * dt; player.vy += z.fy * dt; player.inWind = 0.2; }
    }
    if (player.inWind > 0) player.inWind -= dt;
  }
  function hitSpike() {
    for (var i = 0; i < spikes.length; i++) {
      var k = spikes[i], pad = 6;   // slightly forgiving hitbox
      var nx = clamp(player.x, k.x + pad, k.x + k.w - pad), ny = clamp(player.y, k.y - k.h * 0.3, k.y + k.h * 0.7);   // matches the drawn spikes
      if (Math.hypot(player.x - nx, player.y - ny) < R * 0.8) return true;
    }
    return false;
  }
  function collideWalls() {
    for (var i = 0; i < maws.length; i++) {
      var m = maws[i], r = R * 0.85;
      var nx = clamp(player.x, m.x, m.x + m.w), ny = clamp(player.y, m.y, m.y + m.h);
      var dx = player.x - nx, dy = player.y - ny, d = Math.hypot(dx, dy);
      if (d >= r) continue;
      if (d < 0.001) { dx = 0; dy = -1; d = 1; }
      var px = dx / d, py = dy / d;
      player.x = nx + px * r; player.y = ny + py * r;
      var vn = player.vx * px + player.vy * py;
      if (vn < 0) { player.vx -= 1.25 * vn * px; player.vy -= 1.25 * vn * py; }
      player.sx = 1.3; player.sy = 0.75;
      burst(player.x - px * r, player.y - py * r, fx(6), false);
      window.SFX.wall && window.SFX.wall();
      shakeAdd(3);
    }
  }
  function checkPortals() {
    for (var i = 0; i < portals.length; i++) {
      var a = portals[i];
      if (a.cool > 0) continue;
      if (Math.hypot(player.x - a.x, player.y - a.y) < a.r + R * 0.3) {
        var b = portals[a.pair]; if (!b) return;
        ring(a.x, a.y, PORTAL_COLORS[a.color], 1.4);
        var sp = Math.hypot(player.vx, player.vy) || 1;
        player.x = b.x + player.vx / sp * (b.r + R + 6);
        player.y = b.y + player.vy / sp * (b.r + R + 6);
        a.cool = 0.6; b.cool = 0.6;
        pathPush(player.x, player.y);
        ring(b.x, b.y, PORTAL_COLORS[b.color], 1.6);
        burst(player.x, player.y, fx(12), true);
        window.SFX.portal && window.SFX.portal();
        return;
      }
    }
  }

  function fail(reason) {
    if (player.state === "dead" || won) return;
    player.state = "dead";
    player.mood = "scared";
    endReason = reason;
    slowmo = 0.45;
    window.SFX.slowmo(true);
    shakeAdd(8);
    if (combo > 0) combo = 0;
    window.SFX.fall();
    resultTimer = 1.0;
  }

  function starsFor() {
    var L = LEVELS[levelIndex];
    if (throwsUsed <= L.par) return 3;
    if (throwsUsed <= L.par + 2) return 2;
    return 1;
  }

  function renderStars(n) {
    var el = $("resStars"); el.innerHTML = "";
    for (var i = 0; i < 3; i++) {
      var sp = document.createElement("span");
      sp.className = "star" + (i < n ? "" : " empty");
      sp.textContent = i < n ? "\u2605" : "\u2605";
      sp.style.animationDelay = (0.15 + i * 0.2) + "s";
      el.appendChild(sp);
      if (i < n) (function (k) { setTimeout(function () { if (state === "result") window.SFX.star(k); }, 150 + k * 200); })(i);
    }
  }

  function finishLevel() {
    var s = starsFor();
    var prev = save.stars[levelIndex] || 0;
    save.stars[levelIndex] = Math.max(prev, s);
    if (levelIndex + 2 > save.unlocked) save.unlocked = Math.min(LEVELS.length, levelIndex + 2);
    writeSave();
    window.SFX.slowmo(false);
    window.SFX.win();
    $("resTitle").textContent = levelIndex === LEVELS.length - 1 ? "ALL LEVELS DONE!" : "LEVEL COMPLETE!";
    renderStars(s);
    var info = "Score " + score + "  \u00b7  Launches " + throwsUsed + "  \u00b7  Perfects " + perfects;
    info += "\nBest combo x" + bestCombo + (rings ? "  \u00b7  Rings " + rings : "");
    if (s > prev && prev > 0) info += "\nNew best!";
    $("resInfo").textContent = info;
    show("btnNext", levelIndex < LEVELS.length - 1);
    $("btnRetry").textContent = "RETRY";
    $("resTapHint").textContent = "";
    $("result").classList.remove("fail"); $("result").classList.add("win");
    setScreen("result");
  }

  function showFail() {
    window.SFX.slowmo(false);
    var titles = { throws: "OUT OF LAUNCHES", spike: "OUCH, SPIKES!", wilt: "A FLOWER WILTED!" };
    $("resTitle").textContent = titles[endReason] || "OOPS, YOU FELL!";
    $("resStars").innerHTML = "";
    $("resInfo").textContent = "Flowers bloomed " + bloomedCount() + "/" + targetCount() + "\nTap RETRY or press Space to try again";
    show("btnNext", false);
    $("btnRetry").textContent = "RETRY";
    $("resTapHint").textContent = "Tip: land in the glowing center for a Perfect Bloom";
    $("result").classList.remove("win"); $("result").classList.add("fail");
    setScreen("result");
  }

  // ---------------------------------------------------------------- particles & effects
  function addP(p) {
    if (particles.length >= (save.reduce ? 220 : MAX_PARTICLES)) return;
    p.t = 0; if (p.g == null) p.g = 500; if (p.drag == null) p.drag = 0; if (p.rot == null) p.rot = 0; if (p.vr == null) p.vr = 0;
    particles.push(p);
    if (particles.length > stats.maxParticles) stats.maxParticles = particles.length;
  }
  function shakeAdd(v) { if (!save.reduce) shake = Math.max(shake, v); }
  function flashAdd(v) { if (!save.reduce) { flash = Math.max(flash, v); stats.flashes++; } }
  function burst(x, y, n, perfect) {
    for (var i = 0; i < n; i++) {
      var a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3;
      var sp = 120 + Math.random() * (perfect ? 400 : 220);
      addP({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.5 + Math.random() * 0.45, size: 3 + Math.random() * 4,
        color: perfect ? ["#fff3b0", "#ffd166", "#ffffff", "#ffb703"][i % 4] : ["#ffd6e8", "#ffffff", "#d4f5b8"][i % 3], kind: "dot", drag: 1.2 });
    }
  }
  function sparks(x, y, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 180 + Math.random() * 320;
      addP({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.7 - 80, life: 0.45 + Math.random() * 0.35, size: 6 + Math.random() * 6, color: i % 3 ? "#fff6c8" : "#ffb3d9", kind: "spark", g: 200, drag: 3, vr: (Math.random() - 0.5) * 10 });
    }
  }
  function petalBurst(x, y, pal) {
    for (var i = 0; i < fx(14); i++) {
      var a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 200;
      addP({ x: x, y: y - 6, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 110, life: 1.0 + Math.random() * 0.7, size: 6 + Math.random() * 5,
        color: i % 2 ? pal.a : pal.b, kind: "petal", rot: Math.random() * 6, vr: (Math.random() - 0.5) * 9, g: 260, drag: 1.4 });
    }
  }
  function dustPuff(x, y, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.PI + Math.random() * Math.PI, sp = 40 + Math.random() * 90;
      addP({ x: x + (Math.random() - 0.5) * 20, y: y, vx: Math.cos(a) * sp * 1.6, vy: Math.sin(a) * sp * 0.5, life: 0.35 + Math.random() * 0.3, size: 6 + Math.random() * 6, color: "rgba(255,255,255,0.8)", kind: "dust", g: -30, drag: 3 });
    }
  }
  function ring(x, y, color, size) { addP({ x: x, y: y, vx: 0, vy: 0, life: 0.5, size: size || 1, color: color || "#fff3b0", kind: "ring", g: 0 }); }
  function confetti(n) {
    var cols = ["#ff6fae", "#ffd166", "#7ed957", "#6ecbff", "#b48cff", "#ff9f59"];
    for (var i = 0; i < n; i++) {
      addP({ x: Math.random() * WORLD_W, y: cam.y - 20 - Math.random() * 120, vx: (Math.random() - 0.5) * 120, vy: 80 + Math.random() * 160, life: 2.2 + Math.random(), size: 5 + Math.random() * 5,
        color: cols[i % cols.length], kind: "confetti", rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12, g: 160, drag: 0.6 });
    }
  }
  function floater(x, y, text, color, size) { floaters.push({ x: x, y: y, text: text, color: color, t: 0, life: 1.1, size: size || 1 }); }

  function updateFx(dt) {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.t += dt;
      if (p.t >= p.life) { particles.splice(i, 1); continue; }
      if (p.drag) { var dk = Math.max(0, 1 - p.drag * dt); p.vx *= dk; p.vy *= dk; }
      p.vy += p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind === "confetti") p.vx += Math.sin((p.t + p.rot) * 5) * 60 * dt;
      p.rot += p.vr * dt;
    }
    for (var j = floaters.length - 1; j >= 0; j--) {
      var f = floaters[j]; f.t += dt; f.y -= 46 * dt;
      if (f.t >= f.life) floaters.splice(j, 1);
    }
    for (j = ringFx.length - 1; j >= 0; j--) { ringFx[j].t += dt; if (ringFx[j].t >= ringFx[j].life) ringFx.splice(j, 1); }
    for (j = 0; j < buds.length; j++) {
      var b = buds[j];
      if (b.ringed && b.pending > 0) {
        b.pending -= dt;
        if (b.pending <= 0) {
          b.pending = 0; b.open = 0.001; stats.budBlooms++;
          petalBurst(b.x, b.y, { a: "#fff3b0", b: "#ff8fc7" });
          sparks(b.x, b.y, fx(8)); ring(b.x, b.y, "#ffd6ef", 0.8);
          floater(b.x, b.y - 30, "+150", "#ff6fae", 0.8);
          window.SFX.budPop(b.chain || 0);
          shakeAdd(3);
        }
      }
      if (b.open > 0 && b.open < 1) b.open = Math.min(1, b.open + dt / 0.5);
    }
    if (confettiTimer > 0) { confettiTimer -= dt; if (confettiTimer <= 0) { confetti(fx(70)); } }
    if (state === "play") {
      ambientTimer -= dt;
      if (ambientTimer <= 0) {
        ambientTimer = save.reduce ? 0.9 : 0.35;
        var fl = flowers[(Math.random() * flowers.length) | 0];
        if (fl && fl.bloomed) addP({ x: fl.x + (Math.random() - 0.5) * fl.w * 0.6, y: fl.y - 8, vx: (Math.random() - 0.5) * 20, vy: -20 - Math.random() * 25, life: 1.4 + Math.random(), size: 2 + Math.random() * 2, color: "#fff2a0", kind: "glow", g: -6 });
      }
    }
    if (shake > 0) shake = Math.max(0, shake - dt * 30);
    if (flash > 0) flash = Math.max(0, flash - dt * 2.6);
  }
  function updateMotes(dt) {
    for (var i = 0; i < motes.length; i++) {
      var m = motes[i];
      m.y -= m.sp * dt; m.x += Math.sin(performance.now() / 1000 * 0.8 + m.ph) * 10 * dt;
      if (m.y < -10) { m.y = view.h + 10; m.x = Math.random() * view.w; }
    }
  }

  // ---------------------------------------------------------------- update loop
  var last = performance.now();
  var acc = 0;
  function frame(now) {
    var dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (state === "play") {
      if (hitStop > 0) { hitStop -= dt; }
      else {
        var simDt = dt;
        if (slowmo > 0) { slowmo -= dt; simDt = dt * 0.35; }
        acc += simDt;
        var guard = 0;
        while (acc >= STEP && guard++ < 12) { stepPhysics(STEP); acc -= STEP; }
        if (acc > STEP * 4) acc = 0;
        if (resultTimer > 0) {
          resultTimer -= dt;
          if (resultTimer <= 0) { if (won) finishLevel(); else showFail(); }
        }
      }
      updateRingReady();
      if (hintTimer > 0 || ringReady) updateHint();
      if (hintTimer > 0) hintTimer -= dt;
      if (player) {
        var target = player.y - viewH() * 0.70;
        cam.y += (target - cam.y) * Math.min(1, dt * 4);
      }
      updateFx(dt);
    } else if (state === "menu" || state === "levels" || state === "result" || (state === "settings" && settingsFrom === "menu")) {
      levelTime += dt;
      updateFx(dt);
    }
    if (state !== "pause") updateMotes(dt);
    draw();
    requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------- drawing: background
  var WORLD_SKY = [
    ["#86cdfb", "#ffdcc0", "#ffc6da"],   // Dawn Meadow
    ["#5fd3d0", "#bff3ea", "#e8fbff"],   // Crystal Greenhouse
    ["#0f1440", "#2a2a6e", "#4b3a86"]    // Night Garden
  ];
  function activeWorld() { return worldVisible() ? curWorld : 0; }
  function drawBackground() {
    var lift = clamp((camStart - cam.y) * view.scale, -300, 6000);
    var Wd = activeWorld(), sky = WORLD_SKY[Wd];
    var g = ctx.createLinearGradient(0, 0, 0, view.h);
    g.addColorStop(0, sky[0]); g.addColorStop(0.5, sky[1]); g.addColorStop(1, sky[2]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, view.w, view.h);
    if (Wd === 2) {
      // stars
      ctx.save();
      for (var si = 0; si < 70; si++) {
        var stx = rnd(si + 300) * view.w, sty = rnd(si + 900) * view.h * 0.8;
        var tw = 0.45 + 0.45 * Math.sin(performance.now() / 700 + si);
        ctx.fillStyle = "rgba(255,255,230," + tw.toFixed(2) + ")";
        ctx.beginPath(); ctx.arc(stx, sty, (si % 5 === 0 ? 1.8 : 1.1), 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    var hi = clamp(lift / (view.h * 1.6), 0, 0.55) * (Wd === 2 ? 0.25 : 1);
    if (hi > 0 && Wd !== 1) { var g2 = ctx.createLinearGradient(0, 0, 0, view.h); g2.addColorStop(0, "rgba(70,150,235," + hi + ")"); g2.addColorStop(1, "rgba(150,200,255," + hi * 0.5 + ")"); ctx.fillStyle = g2; ctx.fillRect(0, 0, view.w, view.h); }
    var t = performance.now() / 1000;
    var u = Math.min(view.w, view.h);
    // sun with slow rays
    var sx = view.w * 0.82, sy = view.h * 0.16 + lift * 0.03, sr = u * 0.085;
    ctx.save();
    var sg = ctx.createRadialGradient(sx, sy, sr * 0.6, sx, sy, sr * 3.2);
    sg.addColorStop(0, "rgba(255,246,200,0.75)"); sg.addColorStop(1, "rgba(255,246,200,0)");
    ctx.fillStyle = sg; ctx.fillRect(sx - sr * 3.2, sy - sr * 3.2, sr * 6.4, sr * 6.4);
    if (!save.reduce) {
      ctx.translate(sx, sy); ctx.rotate(t * 0.05);
      ctx.fillStyle = "rgba(255,250,215,0.22)";
      for (var i = 0; i < 12; i++) { ctx.rotate(Math.PI / 6); ctx.beginPath(); ctx.moveTo(sr * 1.15, -sr * 0.12); ctx.lineTo(sr * 2.6, -sr * 0.28); ctx.lineTo(sr * 2.6, sr * 0.28); ctx.lineTo(sr * 1.15, sr * 0.12); ctx.closePath(); ctx.fill(); }
      ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    }
    ctx.restore();
    ctx.fillStyle = Wd === 2 ? "#f4f1d0" : Wd === 1 ? "#fffbe8" : "#fff5cf"; ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
    if (Wd === 2) { ctx.fillStyle = sky[0]; ctx.globalAlpha = 0.0; ctx.globalAlpha = 1; ctx.fillStyle = "#1b1f55"; ctx.beginPath(); ctx.arc(sx + sr * 0.45, sy - sr * 0.25, sr * 0.85, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = "rgba(255,255,255,0.6)"; ctx.beginPath(); ctx.arc(sx - sr * 0.3, sy - sr * 0.3, sr * 0.35, 0, Math.PI * 2); ctx.fill();
    // far clouds
    for (i = 0; i < 5; i++) {
      var cx = ((i * 263 + t * (6 + i)) % (view.w + 260)) - 130;
      var cy = ((i * 173 + 40 + lift * 0.12) % (view.h * 0.8 + 200)) - 60;
      cloud(cx, cy, u / 900 * (0.6 + (i % 2) * 0.2), 0.55);
    }
    var Lm = layers.mountains, Lh = layers.hills, Ln = layers.near;
    if (Wd === 1) ctx.globalAlpha = 0.85;
    var my = view.h * 0.40 + lift * 0.06; if (Lm && my < view.h) ctx.drawImage(Lm.c, 0, my, view.w, Lm.h);
    var hy = view.h * 0.60 + lift * 0.14; if (Lh && hy < view.h) ctx.drawImage(Lh.c, 0, hy, view.w, Lh.h);
    var ny = view.h * 0.76 + lift * 0.3; if (Ln && ny < view.h) ctx.drawImage(Ln.c, 0, ny, view.w, Ln.h);
    var fillTop = Math.min(view.h, Math.min(my + (Lm ? Lm.h : 0), hy + (Lh ? Lh.h : 0), ny + (Ln ? Ln.h : 0)));
    if (ny + (Ln ? Ln.h : 0) < view.h) { ctx.fillStyle = "#5fb84a"; ctx.fillRect(0, ny + Ln.h - 1, view.w, view.h); }
    else if (hy + (Lh ? Lh.h : 0) < view.h && ny >= view.h) { ctx.fillStyle = "#8fcf78"; ctx.fillRect(0, hy + Lh.h - 1, view.w, view.h); }
    if (Wd !== 0) {
      // world tint over the parallax layers
      var top = Math.min(my, hy, ny), tint = Wd === 1 ? "rgba(120,230,220,0.38)" : "rgba(20,18,70,0.62)";
      ctx.save(); ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = tint; ctx.fillRect(0, Math.max(0, top), view.w, view.h);
      ctx.restore();
      if (Wd === 1) drawCrystals(lift);
    }
    ctx.globalAlpha = 1;
    // near clouds (faster parallax)
    for (i = 0; i < 4; i++) {
      var cx2 = ((i * 347 + 120 + t * (10 + i * 3)) % (view.w + 320)) - 160;
      var cy2 = ((i * 281 + lift * 0.45) % (view.h * 0.62 + 300)) - 150;
      cloud(cx2, cy2, u / 700 * (0.9 + (i % 3) * 0.25), 0.85);
    }
    // floating pollen motes
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    for (i = 0; i < motes.length; i++) { var m = motes[i]; ctx.fillStyle = (Wd === 2 ? "rgba(190,255,170," : "rgba(255,240,170,") + (0.35 + 0.25 * Math.sin(t * 2 + m.ph)) + ")"; ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }
  function drawCrystals(lift) {
    var u = Math.min(view.w, view.h) / 700;
    ctx.save();
    for (var i = 0; i < 7; i++) {
      var x = (i * 0.147 + 0.05) * view.w, base = view.h * 0.86 + lift * 0.2 + (i % 3) * 30 * u;
      if (base < -100) continue;
      var hgt = (70 + rnd(i + 40) * 90) * u, wdt = (16 + rnd(i + 70) * 14) * u;
      var g = ctx.createLinearGradient(x, base - hgt, x, base);
      g.addColorStop(0, "rgba(235,255,255,0.9)"); g.addColorStop(0.5, "rgba(140,220,240,0.75)"); g.addColorStop(1, "rgba(90,170,220,0.6)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(x, base - hgt); ctx.lineTo(x + wdt, base - hgt * 0.55); ctx.lineTo(x + wdt * 0.7, base); ctx.lineTo(x - wdt * 0.7, base); ctx.lineTo(x - wdt, base - hgt * 0.5); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.7)"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, base - hgt); ctx.lineTo(x - wdt * 0.15, base); ctx.stroke();
    }
    ctx.restore();
  }
  function cloud(x, y, s, a) {
    ctx.globalAlpha = a;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    var c = [[0, 0, 26], [30, -14, 32], [64, -4, 27], [90, 6, 19], [-22, 8, 17]];
    for (var i = 0; i < c.length; i++) { ctx.moveTo(x + (c[i][0] + c[i][2]) * s, y + c[i][1] * s); ctx.arc(x + c[i][0] * s, y + c[i][1] * s, c[i][2] * s, 0, Math.PI * 2); }
    ctx.rect(x - 22 * s, y + 4 * s, 112 * s, 20 * s);
    ctx.fill();
    ctx.fillStyle = "rgba(205,215,245,0.55)";
    ctx.beginPath(); ctx.ellipse(x + 34 * s, y + 20 * s, 60 * s, 7 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- drawing: flowers and buds
  function easeOutBack(t) { var c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
  function petal(cx, cy, ang, len, wid, colTip, colBase) {
    if (len <= 0.5) return;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(ang);
    var g = ctx.createLinearGradient(0, 0, len, 0); g.addColorStop(0, colBase); g.addColorStop(1, colTip);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.bezierCurveTo(len * 0.3, -wid, len * 0.85, -wid * 0.95, len, 0);
    ctx.bezierCurveTo(len * 0.85, wid * 0.95, len * 0.3, wid, 0, 0);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.lineWidth = Math.max(0.8, wid * 0.08);
    ctx.beginPath(); ctx.moveTo(len * 0.15, 0); ctx.lineTo(len * 0.75, 0); ctx.stroke();
    ctx.restore();
  }
  function leaf(x, y, len, ang, col, vein) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * 0.5, -len * 0.4, len, 0); ctx.quadraticCurveTo(len * 0.5, len * 0.4, 0, 0); ctx.fill();
    ctx.strokeStyle = vein; ctx.lineWidth = Math.max(1, len * 0.05);
    ctx.beginPath(); ctx.moveTo(len * 0.05, 0); ctx.lineTo(len * 0.85, 0); ctx.stroke();
    ctx.restore();
  }
  function drawFlower(f) {
    var s = view.scale, x = wx(f.x), y = wy(f.y), w = f.w * s;
    if (y < -70 * s || y > view.h + 40 * s) return;
    var stemVisible = y > -4 * s;
    var pal = f.wilted ? { a: "#c9b79c", b: "#8a7458", c: "#e6dccb" } : PALETTE[f.species || 0];
    var t = levelTime;
    var sway = Math.sin(t * 1.3 + f.bx * 0.01) * 3 * s;
    var wob = f.wob || 0, sq = f.squash || 0;
    ctx.save();
    ctx.translate(x, y);
    // stem (hidden when the flower head is above the screen, so no stem peeks in from the top)
    if (stemVisible) {
    ctx.strokeStyle = "#3f9a45"; ctx.lineWidth = 9 * s; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(0, 8 * s); ctx.bezierCurveTo(12 * s + sway, 45 * s, -10 * s + sway, 85 * s, sway * 1.5, 130 * s); ctx.stroke();
    ctx.strokeStyle = "rgba(170,235,140,0.55)"; ctx.lineWidth = 2.5 * s;
    ctx.beginPath(); ctx.moveTo(-2 * s, 10 * s); ctx.bezierCurveTo(9 * s + sway, 45 * s, -12 * s + sway, 85 * s, sway * 1.5 - 2 * s, 128 * s); ctx.stroke();
    leaf(6 * s + sway * 0.6, 48 * s, 34 * s, -0.45 + wob * 0.04, "#6cc24a", "rgba(230,255,200,0.6)");
    leaf(-4 * s + sway * 0.9, 84 * s, 30 * s, Math.PI + 0.4 - wob * 0.04, "#56b042", "rgba(230,255,200,0.5)");
    }
    // head
    ctx.save();
    ctx.translate(0, sq * 10 * s);
    ctx.scale(1 + sq * 0.1, 1 - sq * 0.3);
    var open = f.bloomed ? easeOutBack(clamp(f.bloom, 0, 1)) : 0;
    var i, a;
    if (f.bloomed) {
      for (i = 0; i < 7; i++) {
        a = -Math.PI + (i + 0.5) / 7 * Math.PI;
        var wig = Math.sin(i * 1.9 + t * 2) * 0.025 + wob * 0.025 * Math.sin(i * 2.3 + 1);
        petal(0, -2 * s, a + wig, w * (0.18 + 0.26 * open), w * 0.125 * (0.6 + 0.4 * open), pal.a, pal.b);
      }
      for (i = 0; i < 5; i++) {
        a = -Math.PI + (i + 0.5) / 5 * Math.PI;
        petal(0, -3 * s, a - wob * 0.02, w * (0.1 + 0.17 * open), w * 0.085, pal.c, pal.a);
      }
      petal(-w * 0.12, 4 * s, Math.PI - 0.22 - wob * 0.02, w * 0.34 * open, 12 * s, pal.a, pal.b);
      petal(w * 0.12, 4 * s, 0.22 + wob * 0.02, w * 0.34 * open, 12 * s, pal.a, pal.b);
    } else {
      ctx.fillStyle = "#7cc35c";
      ctx.beginPath(); ctx.ellipse(-w * 0.22, -4 * s, w * 0.18, 9 * s, -0.3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(w * 0.22, -4 * s, w * 0.18, 9 * s, 0.3, 0, Math.PI * 2); ctx.fill();
    }
    // landing pad
    var padGrad = ctx.createLinearGradient(0, -14 * s, 0, 15 * s);
    if (f.bloomed) { padGrad.addColorStop(0, pal.c); padGrad.addColorStop(0.5, pal.a); padGrad.addColorStop(1, pal.b); }
    else { padGrad.addColorStop(0, "#c2eea0"); padGrad.addColorStop(1, "#63b443"); }
    ctx.fillStyle = padGrad;
    ctx.beginPath(); ctx.ellipse(0, 0, w * 0.5, 15 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = f.bloomed ? "rgba(120,40,90,0.28)" : "rgba(50,120,40,0.4)"; ctx.lineWidth = 2 * s; ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.beginPath(); ctx.ellipse(-w * 0.12, -6 * s, w * 0.22, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
    if (!f.bloomed) {
      var bt = Math.sin(t * 2.2 + f.bx) * 0.07;
      ctx.save(); ctx.rotate(bt);
      var bg = ctx.createLinearGradient(0, -46 * s, 0, 0); bg.addColorStop(0, "#ffc2da"); bg.addColorStop(1, "#f27aa6");
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.moveTo(-14 * s, -4 * s); ctx.quadraticCurveTo(-19 * s, -36 * s, 0, -48 * s); ctx.quadraticCurveTo(19 * s, -36 * s, 14 * s, -4 * s); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#e0588e";
      ctx.beginPath(); ctx.moveTo(0, -4 * s); ctx.quadraticCurveTo(-5 * s, -32 * s, 0, -48 * s); ctx.quadraticCurveTo(7 * s, -30 * s, 0, -4 * s); ctx.fill();
      ctx.fillStyle = "#6cc24a";
      ctx.beginPath(); ctx.moveTo(-14 * s, -3 * s); ctx.quadraticCurveTo(-10 * s, -18 * s, -4 * s, -20 * s); ctx.quadraticCurveTo(-4 * s, -8 * s, 0, -3 * s); ctx.fill();
      ctx.beginPath(); ctx.moveTo(14 * s, -3 * s); ctx.quadraticCurveTo(10 * s, -18 * s, 4 * s, -20 * s); ctx.quadraticCurveTo(4 * s, -8 * s, 0, -3 * s); ctx.fill();
      ctx.restore();
    } else {
      var cg = ctx.createRadialGradient(-3 * s, -1 * s, 1 * s, 0, 1 * s, 15 * s); cg.addColorStop(0, "#ffe680"); cg.addColorStop(1, "#ff9f1c");
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.ellipse(0, 1 * s, 15 * s, 7 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(160,80,0,0.45)";
      for (i = 0; i < 7; i++) { a = i / 7 * Math.PI * 2; ctx.beginPath(); ctx.arc(Math.cos(a) * 8 * s, 1 * s + Math.sin(a) * 3.2 * s, 1.3 * s, 0, Math.PI * 2); ctx.fill(); }
    }
    var pulse = 0.75 + 0.25 * Math.sin(t * 4);
    ctx.strokeStyle = "rgba(255,255,255," + pulse + ")";
    ctx.lineWidth = 2.5 * s;
    ctx.setLineDash([5 * s, 4 * s]); ctx.lineDashOffset = -t * 12 * s;
    ctx.beginPath(); ctx.ellipse(0, -1 * s, PERFECT_HALF * s, 7.5 * s, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(255,255,255," + (0.3 * pulse) + ")";
    ctx.beginPath(); ctx.ellipse(0, -1 * s, PERFECT_HALF * s, 7.5 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  function drawBud(b) {
    var s = view.scale, t = levelTime;
    var x = wx(b.x), y = wy(b.y + Math.sin(t * 2 + b.ph) * 4);
    ctx.save(); ctx.translate(x, y);
    if (b.open > 0) {
      var o = easeOutBack(clamp(b.open, 0, 1));
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      var gg = ctx.createRadialGradient(0, 0, 2 * s, 0, 0, 34 * s); gg.addColorStop(0, "rgba(255,220,240,0.6)"); gg.addColorStop(1, "rgba(255,220,240,0)");
      ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(0, 0, 34 * s, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.rotate(t * 0.6 + b.ph);
      for (var i = 0; i < 6; i++) petal(0, 0, i / 6 * Math.PI * 2, 22 * s * o, 9 * s, "#fff6d0", "#ff7fbf");
      ctx.fillStyle = "#ffd166"; ctx.beginPath(); ctx.arc(0, 0, 7 * s * o, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.7)"; ctx.beginPath(); ctx.arc(-2 * s, -2 * s, 2.2 * s * o, 0, Math.PI * 2); ctx.fill();
    } else {
      var pulse = 0.5 + 0.5 * Math.sin(t * 3 + b.ph);
      if (b.ringed) ctx.translate((Math.random() - 0.5) * 3 * s, (Math.random() - 0.5) * 3 * s);
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      var hg = ctx.createRadialGradient(0, 0, 4 * s, 0, 0, 30 * s); hg.addColorStop(0, "rgba(255,230,150," + (0.35 + 0.25 * pulse) + ")"); hg.addColorStop(1, "rgba(255,230,150,0)");
      ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(0, 0, 30 * s, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      leaf(0, 10 * s, 15 * s, Math.PI - 0.5, "#6cc24a", "rgba(230,255,200,0.6)");
      leaf(0, 10 * s, 15 * s, 0.5, "#5db544", "rgba(230,255,200,0.6)");
      var bg = ctx.createLinearGradient(0, -20 * s, 0, 12 * s); bg.addColorStop(0, "#ffe0ef"); bg.addColorStop(1, "#f06aa4");
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.moveTo(0, 12 * s); ctx.bezierCurveTo(-14 * s, 6 * s, -13 * s, -11 * s, 0, -20 * s); ctx.bezierCurveTo(13 * s, -11 * s, 14 * s, 6 * s, 0, 12 * s); ctx.fill();
      ctx.strokeStyle = "rgba(160,40,100,0.35)"; ctx.lineWidth = 1.5 * s; ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.6)"; ctx.lineWidth = 1.6 * s;
      ctx.beginPath(); ctx.moveTo(0, 10 * s); ctx.quadraticCurveTo(-3 * s, -4 * s, 0, -18 * s); ctx.stroke();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- drawing: glowing trail, ring fx, aim
  function drawLoopPath() {
    var n = loopPath.length; if (n < 2) return;
    var s = view.scale, life = buds.length ? PATH_LIFE : 1.6;
    ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.globalCompositeOperation = "lighter";
    var passes = buds.length ? [[16, 0.16, "255,200,90"], [7, 0.35, "255,230,170"], [2.5, 0.8, "255,255,255"]] : [[10, 0.12, "255,240,200"], [3, 0.55, "255,255,255"]];
    for (var p = 0; p < passes.length; p++) {
      ctx.lineWidth = passes[p][0] * s;
      for (var i = 1; i < n; i++) {
        var q0 = loopPath[i - 1], q1 = loopPath[i];
        if (Math.hypot(q1.x - q0.x, q1.y - q0.y) > 80) continue;
        var age = levelTime - q1.t;
        var al = passes[p][1] * clamp(1 - age / life, 0, 1);
        if (i >= flightStart && player && player.state === "fly") al = Math.max(al, passes[p][1]);
        if (al <= 0.01) continue;
        ctx.strokeStyle = "rgba(" + passes[p][2] + "," + al.toFixed(3) + ")";
        ctx.beginPath(); ctx.moveTo(wx(q0.x), wy(q0.y)); ctx.lineTo(wx(q1.x), wy(q1.y)); ctx.stroke();
      }
    }
    ctx.restore();
  }
  function drawRingFx() {
    for (var k = 0; k < ringFx.length; k++) {
      var r = ringFx[k], a = 1 - r.t / r.life, p = r.poly;
      ctx.save();
      ctx.beginPath(); ctx.moveTo(wx(p[0].x), wy(p[0].y));
      for (var i = 1; i < p.length; i++) ctx.lineTo(wx(p[i].x), wy(p[i].y));
      ctx.closePath();
      if (r.ok) {
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = "rgba(255,190,150," + (0.16 * a) + ")"; ctx.fill();
        ctx.lineWidth = (5 + 12 * (1 - a)) * view.scale; ctx.strokeStyle = "rgba(255,150,210," + (0.55 * a) + ")"; ctx.stroke();
      } else {
        ctx.setLineDash([8 * view.scale, 8 * view.scale]);
        ctx.lineWidth = 3 * view.scale; ctx.strokeStyle = "rgba(255,255,255," + (0.6 * a) + ")"; ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawAim() {
    if (!aim || !player) return;
    var v = aimVector();
    var pullX, pullY;
    if (aim.key) {
      pullX = player.x - Math.cos(keyAim.angle) * MAX_PULL * keyAim.power * 0.5;
      pullY = player.y - Math.sin(keyAim.angle) * MAX_PULL * keyAim.power * 0.5;
    } else {
      var dx = aim.cx - aim.sx, dy = aim.cy - aim.sy;
      var len = Math.hypot(dx, dy) / view.scale;
      var k = len > MAX_PULL ? MAX_PULL / len : 1;
      pullX = player.x + dx * k * 0.5 / view.scale; pullY = player.y + dy * k * 0.5 / view.scale;
    }
    var pw = v ? v.power : 0;
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(120,60,40,0.8)"; ctx.lineWidth = (6 - 2.5 * pw) * view.scale;
    ctx.beginPath(); ctx.moveTo(wx(player.x - 20), wy(player.y + 8)); ctx.lineTo(wx(pullX), wy(pullY)); ctx.lineTo(wx(player.x + 20), wy(player.y + 8)); ctx.stroke();
    ctx.fillStyle = "#8a4a2e"; ctx.beginPath(); ctx.arc(wx(pullX), wy(pullY), 6 * view.scale, 0, Math.PI * 2); ctx.fill();
    if (!v) return;
    var x = player.x, y = player.y, vx = v.vx, vy = v.vy;
    var dt = 1 / 60, t0 = performance.now() / 1000;
    for (var i = 0; i < 110; i++) {
      vy += GRAVITY * dt; x += vx * dt; y += vy * dt;
      if (i % 3 === 0) {
        var a = 1 - i / 110;
        var bob = 1 + 0.25 * Math.sin(t0 * 10 - i * 0.4);
        ctx.fillStyle = "rgba(255,255,255," + (0.35 + 0.6 * a) + ")";
        ctx.beginPath(); ctx.arc(wx(x), wy(y), (2.2 + 3 * a) * bob * view.scale, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "rgba(120,70,140," + (0.25 * a) + ")"; ctx.lineWidth = 1.2 * view.scale; ctx.stroke();
      }
      if (vy > 0) {
        var hit = false;
        for (var j = 0; j < flowers.length; j++) {
          var f = flowers[j];
          if (f === player.on && i < 12) continue;
          if (Math.abs(x - f.x) < f.w * 0.5 + R * 0.35 && y + R * 0.85 >= f.y - 2 && y < f.y + 70) { hit = true; break; }
        }
        if (hit) break;
      }
      if (y > cam.y + viewH() + 100) break;
    }
    var bx = wx(player.x - 32), by = wy(player.y + 48), bw = 64 * view.scale, bh = 9 * view.scale;
    ctx.fillStyle = "rgba(255,255,255,0.75)"; roundRect(bx - 2, by - 2, bw + 4, bh + 4, bh); ctx.fill();
    var pg = ctx.createLinearGradient(bx, 0, bx + bw, 0); pg.addColorStop(0, "#7ed957"); pg.addColorStop(0.6, "#ffb703"); pg.addColorStop(1, "#ff5a5f");
    ctx.fillStyle = pg; roundRect(bx, by, Math.max(bh, bw * v.power), bh, bh / 2); ctx.fill();
  }
  function roundRect(x, y, w, h, r) {
    r = Math.min(r, h / 2, w / 2);
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r); ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r); ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r); ctx.closePath();
  }

  // ---------------------------------------------------------------- drawing: the creature
  function drawCreature(p, aiming) {
    var s = view.scale, t = levelTime;
    var v = aiming ? aimVector() : null;
    var pw = v ? v.power : 0;
    ctx.save();
    ctx.translate(wx(p.x), wy(p.y));
    var sx = p.sx, sy = p.sy;
    if (p.state === "rest" && !aiming) { var br = Math.sin(t * 3.2) * 0.035; sx *= 1 + br; sy *= 1 - br; }
    var rot = p.state === "fly" ? p.rot : 0;
    if (v) {
      var ang = Math.atan2(v.vy, v.vx);
      ctx.translate(-Math.cos(ang) * 7 * pw * s, -Math.sin(ang) * 7 * pw * s);
      ctx.rotate(ang); ctx.scale(1 - 0.2 * pw, 1 + 0.12 * pw); ctx.rotate(-ang);
      ctx.translate((Math.random() - 0.5) * pw * pw * 2 * s, 0);
    }
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    // soft shadow glow for readability
    ctx.fillStyle = "rgba(40,90,30,0.18)";
    ctx.beginPath(); ctx.ellipse(0, R * 0.2 * s, R * 1.08 * s, R * 0.98 * s, 0, 0, Math.PI * 2); ctx.fill();
    var grd = ctx.createRadialGradient(-9 * s, -11 * s, 3 * s, 0, 0, R * 1.2 * s);
    grd.addColorStop(0, "#d8ffae"); grd.addColorStop(0.55, "#7ed957"); grd.addColorStop(1, "#3f9f36");
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.ellipse(0, 0, R * s, R * 0.92 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2.5 * s; ctx.strokeStyle = "rgba(30,90,30,0.45)"; ctx.stroke();
    ctx.fillStyle = "rgba(240,255,210,0.45)";
    ctx.beginPath(); ctx.ellipse(0, 10 * s, R * 0.6 * s, R * 0.38 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.65)";
    ctx.beginPath(); ctx.ellipse(-10 * s, -14 * s, 7 * s, 4 * s, -0.6, 0, Math.PI * 2); ctx.fill();
    // sprout on the head, lags behind motion
    ctx.save();
    ctx.translate(0, -R * 0.85 * s);
    ctx.rotate((p.sprout || 0) - rot * 0.0);
    ctx.strokeStyle = "#3f9a45"; ctx.lineWidth = 3 * s; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(2 * s, -7 * s, 0, -12 * s); ctx.stroke();
    leaf(0, -12 * s, 13 * s, Math.PI + 0.5, "#6fd14f", "rgba(230,255,200,0.7)");
    leaf(0, -12 * s, 13 * s, -0.5, "#5cc23e", "rgba(230,255,200,0.7)");
    ctx.restore();
    // face stays upright
    ctx.rotate(-rot);
    var mood = p.mood || "idle";
    if (p.state === "fly") { mood = (p.vy > 900) ? "scared" : (mood === "happy" ? "happy" : "excited"); }
    if (p.state === "dead") mood = p.mood === "sad" ? "sad" : "dead";
    if (v) mood = "aim";
    var blink = (p.blink % 3.4) > 3.25 && mood !== "dead";
    var lx = clamp(p.lookX || 0, -1, 1), ly = clamp(p.lookY || 0, -1, 1);
    var eyes = [-10, 10];
    for (var e = 0; e < 2; e++) {
      var ex = eyes[e];
      if (mood === "dead") {
        ctx.strokeStyle = "#2b2140"; ctx.lineWidth = 3 * s; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo((ex - 4) * s, -9 * s); ctx.lineTo((ex + 4) * s, -1 * s); ctx.moveTo((ex + 4) * s, -9 * s); ctx.lineTo((ex - 4) * s, -1 * s); ctx.stroke();
      } else if (mood === "happy") {
        ctx.strokeStyle = "#2b2140"; ctx.lineWidth = 3 * s; ctx.lineCap = "round";
        ctx.beginPath(); ctx.arc(ex * s, -3 * s, 5 * s, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      } else if (blink) {
        ctx.strokeStyle = "#2b2140"; ctx.lineWidth = 2.5 * s;
        ctx.beginPath(); ctx.moveTo((ex - 5) * s, -4 * s); ctx.quadraticCurveTo(ex * s, -1 * s, (ex + 5) * s, -4 * s); ctx.stroke();
      } else {
        var big = mood === "scared" ? 1.18 : mood === "excited" ? 1.08 : 1;
        ctx.fillStyle = "#fff";
        ctx.beginPath(); ctx.ellipse(ex * s, -5 * s, 6.6 * big * s, 8.2 * big * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "rgba(43,33,64,0.25)"; ctx.lineWidth = 1 * s; ctx.stroke();
        var pr = mood === "scared" ? 2.5 : mood === "aim" ? 3.9 : 3.5;
        var px = ex + lx * 2.8, py = -5 + ly * 3.4;
        ctx.fillStyle = "#2b2140";
        ctx.beginPath(); ctx.arc(px * s, py * s, pr * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.beginPath(); ctx.arc((px - 1.2) * s, (py - 1.4) * s, 1.3 * s, 0, Math.PI * 2); ctx.fill();
        if (mood === "aim") {
          ctx.fillStyle = "#6fcf4f";
          ctx.beginPath(); ctx.ellipse(ex * s, -13.5 * s, 8 * s, 5.5 * s, 0, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "#2b2140"; ctx.lineWidth = 2.6 * s; ctx.lineCap = "round";
          var dir = e ? -1 : 1; ctx.beginPath(); ctx.moveTo((ex - 6 * dir) * s, -16 * s); ctx.lineTo((ex + 5 * dir) * s, (-12 + 1.5 * pw) * s); ctx.stroke();
        }
        if (mood === "sad") {
          ctx.strokeStyle = "#2b2140"; ctx.lineWidth = 2.2 * s;
          ctx.beginPath(); ctx.moveTo((ex - 5) * s, (-14 + (e ? -2 : 2)) * s); ctx.lineTo((ex + 5) * s, (-14 + (e ? 2 : -2)) * s); ctx.stroke();
        }
      }
    }
    ctx.fillStyle = "rgba(255,110,140," + (0.4 + 0.35 * pw + (mood === "happy" ? 0.2 : 0)) + ")";
    ctx.beginPath(); ctx.ellipse(-17 * s, 5 * s, 5 * s, 3 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(17 * s, 5 * s, 5 * s, 3 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#2b2140"; ctx.fillStyle = "#4a1f3a"; ctx.lineWidth = 2.5 * s; ctx.lineCap = "round";
    ctx.beginPath();
    if (mood === "dead" || mood === "sad") { ctx.arc(0, 13 * s, 6 * s, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke(); }
    else if (mood === "happy") {
      ctx.moveTo(-9 * s, 4 * s); ctx.quadraticCurveTo(0, 18 * s, 9 * s, 4 * s); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#ff7a9a"; ctx.beginPath(); ctx.ellipse(0, 9.5 * s, 4 * s, 2.6 * s, 0, 0, Math.PI * 2); ctx.fill();
    }
    else if (mood === "scared") { ctx.ellipse(0, 8 * s, 4.5 * s, 6 * s, 0, 0, Math.PI * 2); ctx.fill(); }
    else if (mood === "excited") { ctx.ellipse(0, 7 * s, 4.5 * s, 4 * s, 0, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "#ff7a9a"; ctx.beginPath(); ctx.ellipse(0, 9 * s, 2.6 * s, 1.6 * s, 0, 0, Math.PI * 2); ctx.fill(); }
    else if (mood === "aim") { ctx.ellipse(0, 7 * s, (2 + 2.5 * pw) * s, (1.5 + 2.5 * pw) * s, 0, 0, Math.PI * 2); ctx.fill(); }
    else { ctx.arc(0, 5 * s, 6 * s, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke(); }
    ctx.restore();
  }

  function drawParticles() {
    var s = view.scale;
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var a = 1 - p.t / p.life;
      if (a <= 0) continue;
      var px = wx(p.x), py = wy(p.y);
      if (py < -60 || py > view.h + 60) continue;
      ctx.globalAlpha = a;
      if (p.kind === "ring") {
        ctx.strokeStyle = p.color; ctx.lineWidth = 5 * s * a;
        ctx.beginPath(); ctx.ellipse(px, py, (10 + p.t * 240 * p.size) * s, (4 + p.t * 85 * p.size) * s, 0, 0, Math.PI * 2); ctx.stroke();
      } else if (p.kind === "rays") {
        ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.translate(px, py); ctx.rotate(p.t * 1.5);
        ctx.fillStyle = "rgba(255,246,200," + (0.5 * a) + ")";
        var L = (60 + p.t * 260) * s;
        for (var k = 0; k < 10; k++) { ctx.rotate(Math.PI / 5); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(L, -7 * s); ctx.lineTo(L, 7 * s); ctx.closePath(); ctx.fill(); }
        ctx.restore();
      } else if (p.kind === "petal") {
        ctx.save(); ctx.translate(px, py); ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.ellipse(0, 0, p.size * s, p.size * 0.5 * s * Math.abs(Math.cos(p.rot * 1.7)) + 0.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else if (p.kind === "confetti") {
        ctx.save(); ctx.translate(px, py); ctx.rotate(p.rot);
        ctx.fillStyle = p.color; ctx.fillRect(-p.size * s * 0.5, -p.size * s * 0.3 * Math.abs(Math.sin(p.rot * 2)) - 0.5, p.size * s, p.size * s * 0.6 * Math.abs(Math.sin(p.rot * 2)) + 1);
        ctx.restore();
      } else if (p.kind === "spark") {
        ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.translate(px, py); ctx.rotate(p.rot);
        var r = p.size * s * (0.5 + 0.5 * a);
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.moveTo(0, -r); ctx.quadraticCurveTo(0, 0, r, 0); ctx.quadraticCurveTo(0, 0, 0, r); ctx.quadraticCurveTo(0, 0, -r, 0); ctx.quadraticCurveTo(0, 0, 0, -r); ctx.fill();
        ctx.restore();
      } else if (p.kind === "glow") {
        ctx.save(); ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(px, py, p.size * s, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = a * 0.35; ctx.beginPath(); ctx.arc(px, py, p.size * 2.4 * s, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else if (p.kind === "dust") {
        ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(px, py, p.size * s * (1.6 - a * 0.6), 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(px, py, p.size * s * a, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (var j = 0; j < floaters.length; j++) {
      var f = floaters[j];
      var al = f.t < f.life * 0.6 ? 1 : 1 - (f.t - f.life * 0.6) / (f.life * 0.4);
      var pop = f.t < 0.12 ? 0.4 + f.t / 0.12 * 0.9 : 1.3 - Math.min(0.3, (f.t - 0.12) * 2.5);
      ctx.globalAlpha = Math.max(0, al);
      ctx.save(); ctx.translate(wx(f.x), wy(f.y)); ctx.scale(pop, pop); ctx.rotate(Math.sin(f.t * 8) * 0.03);
      ctx.font = "bold " + Math.round(26 * f.size * s) + "px Trebuchet MS, sans-serif";
      ctx.lineJoin = "round"; ctx.lineWidth = 6 * s; ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1; ctx.textBaseline = "alphabetic";
  }

  function drawTutorialHand() {
    if (state !== "play" || !player || player.state !== "rest" || aim) return;
    if (buds.length && rings === 0 && !won) { drawRingGuide(); return; }
    if (levelIndex !== 0 || throwsUsed > 0) return;
    var t = (levelTime % 2.2) / 2.2;
    var pull = Math.sin(Math.min(1, t / 0.6) * Math.PI / 2) * (t < 0.75 ? 1 : 0);
    var hx = player.x + 70 * pull, hy = player.y + 90 * pull;
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.setLineDash([6, 6]); ctx.lineWidth = 3 * view.scale;
    ctx.beginPath(); ctx.moveTo(wx(player.x + 10), wy(player.y + 30)); ctx.lineTo(wx(player.x + 70), wy(player.y + 90)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = Math.round(34 * view.scale) + "px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("\uD83D\uDC46", wx(hx) - 6 * view.scale, wy(hy) + 30 * view.scale);
    ctx.restore();
  }
  function drawRingGuide() {
    var cx = 0, cy = 0, n = 0;
    for (var i = 0; i < buds.length; i++) if (!buds[i].ringed) { cx += buds[i].x; cy += buds[i].y; n++; }
    if (!n) return;
    cx /= n; cy /= n;
    var s = view.scale, t = levelTime;
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.75)"; ctx.lineWidth = 3 * s; ctx.setLineDash([10 * s, 9 * s]); ctx.lineDashOffset = -t * 40 * s;
    ctx.beginPath(); ctx.ellipse(wx(cx), wy(cy), 110 * s, 95 * s, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    var a = -t * 2.2;
    ctx.fillStyle = "#fff3b0";
    ctx.beginPath(); ctx.arc(wx(cx) + Math.cos(a) * 110 * s, wy(cy) + Math.sin(a) * 95 * s, 7 * s, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  var PORTAL_COLORS = ["#3fd0ff", "#ff8a3d"];
  function drawWinds() {
    var s = view.scale, t = levelTime;
    for (var i = 0; i < winds.length; i++) {
      var z = winds[i], x = wx(z.x), y = wy(z.y), w = z.w * s, h = z.h * s;
      if (y > view.h || y + h < 0) continue;
      var dir = z.fx >= 0 ? 1 : -1, speed = Math.abs(z.fx) || 300;
      ctx.save();
      ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      var zg = ctx.createLinearGradient(x, 0, x + w, 0);
      zg.addColorStop(0, "rgba(255,255,255,0)"); zg.addColorStop(0.15, "rgba(225,245,255,0.20)"); zg.addColorStop(0.85, "rgba(225,245,255,0.20)"); zg.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = zg; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 2 * s; ctx.setLineDash([10 * s, 8 * s]);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.moveTo(x, y + h); ctx.lineTo(x + w, y + h); ctx.stroke(); ctx.setLineDash([]);
      var rows = Math.max(3, Math.round(z.h / 46)), cols = 4;
      ctx.lineCap = "round";
      for (var r = 0; r < rows; r++) {
        for (var c = 0; c < cols; c++) {
          var ph = ((t * speed * 0.9 + c * (z.w / cols) + r * 73 + i * 41) % (z.w + 120)) - 60;
          var sx = dir > 0 ? x + ph * s : x + w - ph * s;
          var sy = y + (r + 0.5) * h / rows + Math.sin(t * 2 + r) * 3 * s;
          var len = (46 + (r % 3) * 16) * s;
          ctx.strokeStyle = "rgba(255,255,255," + (0.55 + 0.2 * Math.sin(t * 3 + r + c)) + ")";
          ctx.lineWidth = 3 * s;
          ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(sx + dir * len * 0.5, sy - 5 * s, sx + dir * len, sy); ctx.stroke();
          // arrow head
          var ax = sx + dir * len;
          ctx.beginPath(); ctx.moveTo(ax - dir * 9 * s, sy - 6 * s); ctx.lineTo(ax, sy); ctx.lineTo(ax - dir * 9 * s, sy + 6 * s); ctx.stroke();
        }
      }
      ctx.restore();
    }
  }
  function drawPortals() {
    var s = view.scale;
    for (var i = 0; i < portals.length; i++) {
      var p = portals[i], x = wx(p.x), y = wy(p.y), r = p.r * s, col = PORTAL_COLORS[p.color];
      if (y < -80 || y > view.h + 80) continue;
      ctx.save();
      var g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r * 1.25);
      g.addColorStop(0, "rgba(255,255,255,0.95)"); g.addColorStop(0.45, col); g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.globalAlpha = p.cool > 0 ? 0.55 : 1;
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 1.25, 0, Math.PI * 2); ctx.fill();
      ctx.translate(x, y); ctx.rotate(p.spin * (i % 2 ? -1 : 1));
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 4 * s;
      for (var k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(0, 0, r * (0.45 + k * 0.18), k * 2.1, k * 2.1 + 1.5); ctx.stroke(); }
      ctx.strokeStyle = col; ctx.lineWidth = 5 * s; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      // link line to partner, faint
      var q = portals[p.pair];
      if (q && i < p.pair) {
        ctx.save(); ctx.setLineDash([4 * s, 10 * s]); ctx.strokeStyle = col; ctx.globalAlpha = 0.45; ctx.lineWidth = 3 * s;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(wx(q.x), wy(q.y)); ctx.stroke(); ctx.restore();
      }
    }
  }
  function drawSpikes() {
    var s = view.scale;
    for (var i = 0; i < spikes.length; i++) {
      var k = spikes[i], x = wx(k.x), y = wy(k.y), w = k.w * s, h = k.h * s;
      if (y < -60 || y > view.h + 60) continue;
      var n = Math.max(3, Math.round(k.w / 22)), tw = w / n;
      ctx.save();
      ctx.fillStyle = "#4b3a2a"; roundRect(x - 4 * s, y + h * 0.55, w + 8 * s, h * 0.6, 6 * s); ctx.fill();
      for (var j = 0; j < n; j++) {
        var bx = x + j * tw;
        var g = ctx.createLinearGradient(0, y - h * 0.6, 0, y + h);
        g.addColorStop(0, "#f4f0ff"); g.addColorStop(0.35, "#b9a7d6"); g.addColorStop(1, "#5d4a78");
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(bx, y + h * 0.8); ctx.lineTo(bx + tw * 0.5, y - h * 0.55); ctx.lineTo(bx + tw, y + h * 0.8); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "rgba(60,30,80,0.55)"; ctx.lineWidth = 1.5 * s; ctx.stroke();
      }
      ctx.restore();
    }
  }
  function drawWalls() {
    var s = view.scale;
    for (var i = 0; i < maws.length; i++) {
      var m = maws[i], x = wx(m.x), y = wy(m.y), w = m.w * s, h = m.h * s;
      if (y < -80 || y > view.h + 80) continue;
      ctx.save();
      // motion range hint
      if (m.move) {
        ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.setLineDash([6 * s, 8 * s]); ctx.lineWidth = 2 * s;
        ctx.beginPath(); ctx.moveTo(wx(m.bx - m.move.ax) + w / 2, wy(m.by - m.move.ay) + h / 2); ctx.lineTo(wx(m.bx + m.move.ax) + w / 2, wy(m.by + m.move.ay) + h / 2); ctx.stroke(); ctx.setLineDash([]);
      }
      var g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, "#6b4a2e"); g.addColorStop(1, "#3e2a1a");
      ctx.fillStyle = g; roundRect(x, y, w, h, 12 * s); ctx.fill();
      ctx.strokeStyle = "#2a1b10"; ctx.lineWidth = 3 * s; ctx.stroke();
      ctx.fillStyle = "#d9c7a3";
      var horiz = w > h;
      var n = Math.max(2, Math.round((horiz ? w : h) / 26));
      for (var j = 0; j < n; j++) {
        if (horiz) {
          var tx = x + (j + 0.5) * w / n;
          ctx.beginPath(); ctx.moveTo(tx - 7 * s, y + 2 * s); ctx.lineTo(tx, y - 12 * s); ctx.lineTo(tx + 7 * s, y + 2 * s); ctx.fill();
          ctx.beginPath(); ctx.moveTo(tx - 7 * s, y + h - 2 * s); ctx.lineTo(tx, y + h + 12 * s); ctx.lineTo(tx + 7 * s, y + h - 2 * s); ctx.fill();
        } else {
          var ty = y + (j + 0.5) * h / n;
          ctx.beginPath(); ctx.moveTo(x + 2 * s, ty - 7 * s); ctx.lineTo(x - 12 * s, ty); ctx.lineTo(x + 2 * s, ty + 7 * s); ctx.fill();
          ctx.beginPath(); ctx.moveTo(x + w - 2 * s, ty - 7 * s); ctx.lineTo(x + w + 12 * s, ty); ctx.lineTo(x + w - 2 * s, ty + 7 * s); ctx.fill();
        }
      }
      ctx.strokeStyle = "rgba(160,220,120,0.5)"; ctx.lineWidth = 2 * s;
      ctx.beginPath(); ctx.moveTo(x + w * 0.3, y + 6 * s); ctx.lineTo(x + w * 0.7, y + h - 6 * s); ctx.stroke();
      ctx.restore();
    }
  }
  function drawWiltTimers() {
    var s = view.scale;
    for (var i = 0; i < flowers.length; i++) {
      var f = flowers[i];
      if (!f.wilt || f.bloomed) continue;
      var x = wx(f.x), y = wy(f.y) - 78 * s;
      if (y < -40 || y > view.h + 40) continue;
      var left = f.wilted ? 0 : (f.wiltLeft == null ? f.wilt : f.wiltLeft);
      var frac = clamp(left / f.wilt, 0, 1);
      ctx.save();
      ctx.lineWidth = 6 * s; ctx.strokeStyle = "rgba(40,20,50,0.35)";
      ctx.beginPath(); ctx.arc(x, y, 17 * s, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = f.wilted ? "#8a7460" : frac < 0.3 ? "#ff4d5e" : frac < 0.6 ? "#ffb703" : "#7ed957";
      ctx.beginPath(); ctx.arc(x, y, 17 * s, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.9)"; ctx.beginPath(); ctx.arc(x, y, 12 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#4a2d5c"; ctx.font = "bold " + Math.round(13 * s) + "px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(f.wilted ? "\u2715" : String(Math.ceil(left)), x, y + 1 * s);
      ctx.restore();
    }
  }
  function drawRingReady() {
    if (!ringReady || !player) return;
    var s = view.scale, t = levelTime;
    var pulse = 1 + 0.18 * Math.sin(t * (ringReady.close ? 14 : 7));
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = ringReady.close ? "rgba(255,240,150,0.95)" : "rgba(255,230,170,0.6)";
    ctx.lineWidth = (ringReady.close ? 5 : 3) * s;
    ctx.beginPath(); ctx.arc(wx(ringReady.x), wy(ringReady.y), 34 * s * pulse, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([6 * s, 8 * s]); ctx.lineWidth = 2 * s;
    ctx.beginPath(); ctx.moveTo(wx(player.x), wy(player.y)); ctx.lineTo(wx(ringReady.x), wy(ringReady.y)); ctx.stroke();
    ctx.restore();
    // highlight buds that the loop would bloom
    for (var i = 0; i < ringReady.hit.length; i++) {
      var b = ringReady.hit[i];
      ctx.save(); ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 3 * s;
      ctx.beginPath(); ctx.arc(wx(b.x), wy(b.y), (30 + 4 * Math.sin(t * 8)) * s, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    if (ringReady.close) {
      ctx.save(); ctx.font = "bold " + Math.round(18 * s) + "px sans-serif"; ctx.textAlign = "center";
      ctx.lineWidth = 4 * s; ctx.strokeStyle = "rgba(90,40,80,0.7)"; ctx.fillStyle = "#fff3b0";
      var tx = wx(ringReady.x), ty = wy(ringReady.y) - 46 * s;
      ctx.strokeText("CLOSE THE RING!", tx, ty); ctx.fillText("CLOSE THE RING!", tx, ty);
      ctx.restore();
    }
  }

  function draw() {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.save();
    if (shake > 0 && state === "play" && !save.reduce) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    drawBackground();
    if (worldVisible()) {
      if (view.ox > 0) { var ew = Math.min(view.ox, 120); var lg = ctx.createLinearGradient(view.ox - ew, 0, view.ox, 0); lg.addColorStop(0, "rgba(70,40,110,0)"); lg.addColorStop(1, "rgba(70,40,110,0.10)"); ctx.fillStyle = lg; ctx.fillRect(view.ox - ew, 0, ew, view.h); var rx = view.ox + WORLD_W * view.scale; var rg = ctx.createLinearGradient(rx, 0, rx + ew, 0); rg.addColorStop(0, "rgba(70,40,110,0.10)"); rg.addColorStop(1, "rgba(70,40,110,0)"); ctx.fillStyle = rg; ctx.fillRect(rx, 0, ew, view.h); }
      drawWinds();
      drawPortals();
      drawLoopPath();
      drawRingFx();
      drawRingReady();
      for (var i = 0; i < flowers.length; i++) drawFlower(flowers[i]);
      drawWiltTimers();
      drawSpikes();
      drawWalls();
      for (i = 0; i < buds.length; i++) drawBud(buds[i]);
      drawAim();
      drawCreature(player, !!aim);
      drawParticles();
      drawTutorialHand();
    } else {
      drawIdleScene();
    }
    ctx.restore();
    if (layers.vignette) { ctx.globalAlpha = player && player.state === "dead" && state === "play" ? 1 : 0.7; ctx.drawImage(layers.vignette.c, 0, 0, view.w, view.h); ctx.globalAlpha = 1; }
    if (slowmo > 0 && state === "play") { ctx.fillStyle = "rgba(60,30,90," + Math.min(0.18, slowmo * 0.4) + ")"; ctx.fillRect(0, 0, view.w, view.h); }
    if (flash > 0) { ctx.fillStyle = "rgba(255,250,225," + flash.toFixed(3) + ")"; ctx.fillRect(0, 0, view.w, view.h); }
  }

  var demoFlowers = null, demoBuds = null;
  function drawIdleScene() {
    var t = performance.now() / 1000;
    var baseY = cam.y + viewH() * 0.8;
    if (!demoFlowers) {
      demoFlowers = [
        { x: 150, bx: 150, y: 0, w: 140, bloomed: true, bloom: 1, squash: 0, wob: 0, species: 0 },
        { x: 375, bx: 375, y: 0, w: 130, bloomed: true, bloom: 1, squash: 0, wob: 0, species: 2 },
        { x: 590, bx: 590, y: 0, w: 130, bloomed: false, bloom: 0, squash: 0, wob: 0, species: 3 }
      ];
      demoBuds = [{ x: 520, y: 0, open: 1, ph: 0 }, { x: 250, y: 0, open: 0, ph: 2 }];
    }
    demoFlowers[0].y = baseY; demoFlowers[1].y = baseY - 150; demoFlowers[2].y = baseY - 30;
    demoBuds[0].y = baseY - 260; demoBuds[1].y = baseY - 300;
    var hopPh = (t * 1.1) % 1;
    var hop = 4 * hopPh * (1 - hopPh);
    demoFlowers[1].squash = hopPh < 0.08 ? 1 - hopPh / 0.08 : 0;
    demoFlowers.forEach(drawFlower);
    demoBuds.forEach(drawBud);
    var sq = hopPh < 0.1 ? 0.3 * (1 - hopPh / 0.1) : 0;
    var demo = { x: 375, y: baseY - 150 - R * 0.85 + 4 - hop * 130, state: "rest", sx: 1 + sq - hop * 0.08, sy: 1 - sq + hop * 0.1, rot: 0, mood: hop > 0.55 ? "happy" : "idle", blink: t, lookX: Math.sin(t * 0.9) * 0.6, lookY: -0.3, sprout: Math.sin(t * 3) * 0.3 };
    drawCreature(demo, false);
  }

  // ---------------------------------------------------------------- input
  function pointerDown(e) {
    window.SFX.init();
    if (!canAim()) return;
    if (e.target !== canvas) return;
    e.preventDefault();
    if (player.state === "hop") { player.state = "rest"; player.hopY = 0; player.y = player.on.y - R * 0.85 + 4; }
    aim = { sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, pointerId: e.pointerId, key: false };
    lastPowerStep = -1;
    canvas.classList.add("aiming");
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  }
  function powerTick() {
    var v = aimVector();
    var stp = v ? Math.round(v.power * 8) : -1;
    if (stp !== lastPowerStep) { if (stp > 0) window.SFX.stretch(v.power); lastPowerStep = stp; }
  }
  function pointerMove(e) {
    if (!aim || aim.key || e.pointerId !== aim.pointerId) return;
    aim.cx = e.clientX; aim.cy = e.clientY;
    powerTick();
  }
  function pointerUp(e) {
    if (!aim || aim.key || e.pointerId !== aim.pointerId) return;
    aim.cx = e.clientX; aim.cy = e.clientY;
    if (!canAim()) { aim = null; canvas.classList.remove("aiming"); return; }
    launch();
  }
  function pointerCancel() {
    if (!aim || aim.key) return;
    aim = null; canvas.classList.remove("aiming");
  }
  canvas.addEventListener("pointerdown", pointerDown);
  window.addEventListener("pointermove", pointerMove);
  window.addEventListener("pointerup", pointerUp);
  window.addEventListener("pointercancel", pointerCancel);
  canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });

  window.addEventListener("keydown", function (e) {
    window.SFX.init();
    var k = e.key;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " ", "Spacebar"].indexOf(k) >= 0) e.preventDefault();
    if (k === "p" || k === "P") { togglePause(); return; }
    if (state === "result") {
      if (k === " " || k === "Enter" || k === "r" || k === "R") { $("btnRetry").click(); }
      return;
    }
    if (state === "menu" && (k === " " || k === "Enter")) { $("btnPlay").click(); return; }
    if (!canAim()) return;
    if (k === "ArrowLeft" || k === "a" || k === "A") { ensureKeyAim(); keyAim.angle -= 0.05; clampAngle(); powerTick(); }
    if (k === "ArrowRight" || k === "d" || k === "D") { ensureKeyAim(); keyAim.angle += 0.05; clampAngle(); powerTick(); }
    if (k === "ArrowUp" || k === "w" || k === "W") { ensureKeyAim(); keyAim.power = clamp(keyAim.power + 0.04, 0.2, 1); powerTick(); }
    if (k === "ArrowDown" || k === "s" || k === "S") { ensureKeyAim(); keyAim.power = clamp(keyAim.power - 0.04, 0.2, 1); powerTick(); }
    if (k === " " || k === "Spacebar") { if (aim && aim.key) launch(); }
    if (k === "Escape" && aim && aim.key) { aim = null; }
  });
  function ensureKeyAim() {
    if (player.state === "hop") { player.state = "rest"; player.hopY = 0; player.y = player.on.y - R * 0.85 + 4; }
    if (!aim) aim = { key: true }; else aim.key = true;
  }
  function clampAngle() {
    var a = keyAim.angle;
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    keyAim.angle = clamp(a, -Math.PI + 0.15, -0.15);
  }

  function togglePause() {
    if (state === "play") { aim = null; canvas.classList.remove("aiming"); setScreen("pause"); }
    else if (state === "pause") { window.SFX.resume(); setScreen("play"); last = performance.now(); }
  }

  // ---------------------------------------------------------------- settings
  function syncSettingsUI() {
    $("volMusic").value = String(Math.round(save.music * 100));
    $("volSfx").value = String(Math.round(save.sfx * 100));
    $("volMusicVal").textContent = Math.round(save.music * 100) + "%";
    $("volSfxVal").textContent = Math.round(save.sfx * 100) + "%";
    $("optReduce").checked = !!save.reduce;
    $("optSound").checked = !!save.sound;
  }
  function openSettings(from) { settingsFrom = from; syncSettingsUI(); setScreen("settings"); }
  $("volMusic").addEventListener("input", function () {
    window.SFX.init();
    save.music = num01(this.value / 100, 0.7); $("volMusicVal").textContent = Math.round(save.music * 100) + "%";
    window.SFX.setVolumes(save.music, save.sfx); writeSave();
  });
  $("volSfx").addEventListener("input", function () {
    window.SFX.init();
    save.sfx = num01(this.value / 100, 0.9); $("volSfxVal").textContent = Math.round(save.sfx * 100) + "%";
    window.SFX.setVolumes(save.music, save.sfx); writeSave();
    window.SFX.preview();
  });
  $("optReduce").addEventListener("change", function () { save.reduce = !!this.checked; writeSave(); initMotes(); if (save.reduce) { shake = 0; flash = 0; } });
  $("optSound").addEventListener("change", function () { save.sound = !!this.checked; writeSave(); window.SFX.setEnabled(save.sound); $("btnSound").classList.toggle("off", !save.sound); });

  function bind(id, fn) { $(id).addEventListener("click", function (e) { e.stopPropagation(); window.SFX.init(); window.SFX.click(); fn(); }); }
  bind("btnPlay", function () {
    var i = Math.min(save.unlocked, LEVELS.length) - 1;
    startLevel(Math.max(0, i));
  });
  function refreshPlayLabel() {
    var b = $("btnPlay");
    b.textContent = save.unlocked > 1 && save.unlocked <= LEVELS.length && Object.keys(save.stars).length ? "CONTINUE \u00b7 LEVEL " + save.unlocked : (save.unlocked > LEVELS.length ? "PLAY AGAIN" : "PLAY");
  }
  refreshPlayLabel();
  bind("btnLevels", function () { setScreen("levels"); });
  bind("btnSupport", function () { show("support", true); });
  bind("btnSupportBack", function () { show("support", false); });
  Array.prototype.forEach.call(document.querySelectorAll(".copy-btn"), function (b) {
    b.addEventListener("click", function (e) {
      e.stopPropagation(); window.SFX.init(); window.SFX.click();
      var txt = $(b.getAttribute("data-copy")).textContent.trim();
      var done = function () { b.textContent = "COPIED!"; setTimeout(function () { b.textContent = "COPY"; }, 1400); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, function () { fallbackCopy(txt); done(); });
      else { fallbackCopy(txt); done(); }
    });
  });
  function fallbackCopy(txt) {
    try { var ta = document.createElement("textarea"); ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); document.body.removeChild(ta); } catch (e) {}
  }
  bind("btnSettings", function () { openSettings("menu"); });
  bind("btnPauseSettings", function () { openSettings("pause"); });
  bind("btnSettingsBack", function () { setScreen(settingsFrom === "pause" ? "pause" : "menu"); });
  bind("btnLevelsBack", function () { setScreen("menu"); });
  bind("btnPause", function () { togglePause(); });
  bind("btnResume", function () { togglePause(); });
  bind("btnPauseRetry", function () { window.SFX.resume(); startLevel(levelIndex); });
  bind("btnPauseMenu", function () { window.SFX.resume(); setScreen("menu"); });
  bind("btnRetry", function () { startLevel(levelIndex); });
  bind("btnNext", function () { startLevel(Math.min(LEVELS.length - 1, levelIndex + 1)); });
  bind("btnResMenu", function () { setScreen("menu"); });
  bind("btnSound", function () {
    save.sound = !save.sound; writeSave();
    window.SFX.setEnabled(save.sound);
    $("btnSound").classList.toggle("off", !save.sound);
  });
  $("btnSound").classList.toggle("off", !save.sound);

  $("result").addEventListener("pointerdown", function (e) {
    if (e.target === $("result") && !won) { window.SFX.init(); startLevel(levelIndex); }
  });

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { if (state === "play") setScreen("pause"); window.SFX.suspend(); }
    else if (state !== "play") window.SFX.resume();
  });

  // debug hook for automated tests (no effect on gameplay)
  window.__boing = {
    state: function () { return state; },
    info: function () {
      return { state: state, level: levelIndex, levels: LEVELS.length, throwsLeft: throwsLeft, bloomed: bloomedCount(), targets: targetCount(), combo: combo, rings: rings, score: score,
        player: player && { x: player.x, y: player.y, state: player.state, mood: player.mood, lookX: player.lookX, lookY: player.lookY }, won: won, levelTime: levelTime,
        flowers: flowers.map(function (f) { return { x: f.x, y: f.y, w: f.w, bloomed: f.bloomed, bx: f.bx, by: f.by, move: f.move }; }),
        buds: buds.map(function (b) { return { x: b.x, y: b.y, ringed: b.ringed, open: b.open }; }),
        particles: particles.length, pathLen: loopPath.length, hitStop: hitStop, flash: flash, world: curWorld, endReason: endReason,
        wilted: flowers.map(function (f) { return f.wilted; }), wiltLeft: flowers.map(function (f) { return f.wilt ? (f.wiltLeft == null ? f.wilt : f.wiltLeft) : null; }),
        maws: maws.map(function (m) { return { x: m.x, y: m.y, w: m.w, h: m.h }; }), spikes: spikes, winds: winds, portals: portals.map(function (q) { return { x: q.x, y: q.y, pair: q.pair }; }),
        ringReady: ringReady ? { d: ringReady.d, close: ringReady.close } : null, unlocked: save.unlocked, stars: save.stars, levelDef: curLevel };
    },
    stats: function () { return JSON.parse(JSON.stringify(stats)); },
    settings: function () { return { music: save.music, sfx: save.sfx, sound: save.sound, reduce: save.reduce }; },
    audio: function () { return window.SFX.levels(); },
    start: startLevel,
    scale: function () { return view.scale; },
    cam: function () { return cam.y; },
    ox: function () { return view.ox; },
    worldToScreen: function (x, y) { return { x: wx(x), y: wy(y) }; },
    path: function () { return loopPath.map(function (q) { return { x: q.x, y: q.y, fi: q.f ? flowers.indexOf(q.f) : -1 }; }); },
    launchVel: function (vx, vy) { if (!canAim()) return false; player.state = "rest"; player.vx = vx; player.vy = vy; player.state = "fly"; player.ignoreFlower = player.on; player.on = null; throwsLeft--; throwsUsed++; startFlightPath(); updateHud(); return true; }
  };

  setScreen("menu");
  requestAnimationFrame(frame);
})();
