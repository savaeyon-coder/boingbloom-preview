/* Boingbloom – Day 2 prototype. Vanilla Canvas 2D, no dependencies. Original art drawn in code. */
(function () {
  "use strict";

  // ---------------------------------------------------------------- constants
  var WORLD_W = 720;
  var GRAVITY = 1900;
  var MAX_PULL = 230;          // world px of drag for full power
  var MIN_PULL = 22;
  var MAX_SPEED = 1560;
  var BOUNCE_V = 800;          // normal landing upward speed
  var PERFECT_V = 1180;        // perfect landing upward speed
  var R = 27;                  // creature radius
  var STEP = 1 / 120;
  var PERFECT_HALF = 23;       // half width of perfect zone
  var SAVE_KEY = "boingbloom_preview_v1";

  var canvas = document.getElementById("game");
  var ctx = canvas.getContext("2d");
  var $ = function (id) { return document.getElementById(id); };

  // ---------------------------------------------------------------- levels
  // Flowers: x, y (top of petals), w (width), optional move {ax, ay, sp, ph}, optional thorns.
  // y grows downward. Start flower is flowers[0].
  var LEVELS = [
    { name: "First Hop", throws: 6, par: 3, flowers: [
      { x: 360, y: 1180, w: 150 },
      { x: 215, y: 990, w: 140 },
      { x: 505, y: 800, w: 140 },
      { x: 360, y: 590, w: 140 } ] },
    { name: "Zigzag Garden", throws: 8, par: 4, flowers: [
      { x: 150, y: 1240, w: 140 },
      { x: 520, y: 1060, w: 130 },
      { x: 190, y: 870, w: 130 },
      { x: 540, y: 680, w: 130 },
      { x: 330, y: 470, w: 130 } ] },
    { name: "Long Leaps", throws: 8, par: 4, flowers: [
      { x: 360, y: 1260, w: 140 },
      { x: 130, y: 1040, w: 120 },
      { x: 590, y: 900, w: 120 },
      { x: 150, y: 700, w: 120 },
      { x: 560, y: 520, w: 120 },
      { x: 360, y: 330, w: 130 } ] },
    { name: "Stepping Blooms", throws: 9, par: 5, flowers: [
      { x: 120, y: 1300, w: 130 },
      { x: 330, y: 1150, w: 120 },
      { x: 560, y: 1010, w: 120 },
      { x: 380, y: 830, w: 110 },
      { x: 150, y: 690, w: 110 },
      { x: 360, y: 520, w: 110 },
      { x: 590, y: 380, w: 120 } ] },
    { name: "Moving Petals", throws: 10, par: 5, flowers: [
      { x: 360, y: 1300, w: 140 },
      { x: 200, y: 1100, w: 120, move: { ax: 90, ay: 0, sp: 1.1, ph: 0 } },
      { x: 520, y: 900, w: 120, move: { ax: 0, ay: 60, sp: 1.4, ph: 1 } },
      { x: 230, y: 700, w: 120, move: { ax: 100, ay: 0, sp: 1.3, ph: 2 } },
      { x: 500, y: 500, w: 120 },
      { x: 340, y: 300, w: 130 } ] },
    { name: "Sky Greenhouse", throws: 11, par: 6, flowers: [
      { x: 360, y: 1360, w: 140 },
      { x: 140, y: 1160, w: 110 },
      { x: 420, y: 1010, w: 110, move: { ax: 80, ay: 0, sp: 1.2, ph: 0.5 } },
      { x: 600, y: 800, w: 110 },
      { x: 330, y: 640, w: 100, move: { ax: 0, ay: 50, sp: 1.6, ph: 0 } },
      { x: 120, y: 470, w: 110 },
      { x: 380, y: 290, w: 110, move: { ax: 70, ay: 0, sp: 1.0, ph: 1.5 } },
      { x: 600, y: 130, w: 120 } ] }
  ];

  // ---------------------------------------------------------------- save
  var save = { unlocked: 1, stars: {}, sound: true };
  function loadSave() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (raw) { var o = JSON.parse(raw); if (o && typeof o === "object") { save.unlocked = o.unlocked || 1; save.stars = o.stars || {}; if (o.sound === false) save.sound = false; } }
    } catch (e) { /* storage unavailable: play without saving */ }
  }
  function writeSave() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {} }
  loadSave();
  window.SFX.setEnabled(save.sound);

  // ---------------------------------------------------------------- state
  var view = { w: 0, h: 0, dpr: 1, scale: 1, ox: 0 };
  var state = "menu";          // menu | levels | play | pause | result
  var levelIndex = 0;
  var flowers = [];
  var levelTime = 0;
  var throwsLeft = 0, throwsUsed = 0;
  var score = 0, petals = 0, combo = 0, bestCombo = 0, perfects = 0;
  var player = null;
  var particles = [];
  var floaters = [];
  var trail = [];
  var cam = { y: 0 };
  var shake = 0, hitStop = 0, slowmo = 0;
  var aim = null;              // { sx, sy, cx, cy, pointerId, key }
  var keyAim = { angle: -Math.PI / 2, power: 0.7 };
  var resultTimer = 0;
  var hintTimer = 0;
  var endReason = "";
  var won = false;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // ---------------------------------------------------------------- resize
  function resize() {
    view.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    view.w = window.innerWidth; view.h = window.innerHeight;
    canvas.width = Math.round(view.w * view.dpr);
    canvas.height = Math.round(view.h * view.dpr);
    // Fit world width; on very wide screens limit scale so vertical view stays reasonable.
    view.scale = Math.min(view.w / WORLD_W, view.h / 760);
    if (view.w / view.h < 0.8) view.scale = view.w / WORLD_W; // portrait: use full width
    view.ox = (view.w - WORLD_W * view.scale) / 2;
  }
  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", function () { setTimeout(resize, 150); });
  resize();

  function screenToWorld(sx, sy) { return { x: (sx - view.ox) / view.scale, y: sy / view.scale + cam.y }; }

  // ---------------------------------------------------------------- level setup
  function buildLevel(i) {
    var L = LEVELS[i];
    flowers = L.flowers.map(function (f, k) {
      return { bx: f.x, by: f.y, x: f.x, y: f.y, w: f.w, move: f.move || null, bloom: k === 0 ? 1 : 0, bloomed: k === 0, squash: 0, start: k === 0, hue: (k * 47 + i * 30) % 360 };
    });
    levelIndex = i;
    throwsLeft = L.throws; throwsUsed = 0;
    score = 0; combo = 0; bestCombo = 0; perfects = 0;
    levelTime = 0;
    particles = []; floaters = []; trail = [];
    var s = flowers[0];
    player = { x: s.x, y: s.y - R + 4, vx: 0, vy: 0, on: s, state: "rest", hopT: 0, hopDur: 0.42, hopH: 62, hopY: 0, sx: 1, sy: 1, svx: 0, svy: 0, face: 1, blink: 0, mood: "idle", moodT: 0, rot: 0 };
    cam.y = player.y - viewH() * 0.62;
    aim = null;
    resultTimer = 0; won = false; endReason = "";
    hintTimer = 6;
    updateHud();
  }
  function viewH() { return view.h / view.scale; }
  function viewW() { return view.w / view.scale; }

  function updateFlowers() {
    for (var i = 0; i < flowers.length; i++) {
      var f = flowers[i];
      if (f.move) {
        var t = levelTime * f.move.sp + f.move.ph;
        f.x = f.bx + Math.sin(t) * f.move.ax;
        f.y = f.by + Math.sin(t) * f.move.ay;
      }
      if (f.bloom < 1 && f.bloomed) f.bloom = Math.min(1, f.bloom + 0.04);
      if (f.squash > 0) f.squash = Math.max(0, f.squash - 0.05);
    }
  }

  function bloomedCount() { var n = 0; for (var i = 0; i < flowers.length; i++) if (flowers[i].bloomed && !flowers[i].start) n++; return n; }
  function targetCount() { return flowers.length - 1; }

  // ---------------------------------------------------------------- screens
  function show(id, on) { $(id).classList.toggle("hidden", !on); }
  function setScreen(s) {
    state = s;
    show("menu", s === "menu");
    show("levels", s === "levels");
    show("pause", s === "pause");
    show("result", s === "result");
    show("hud", s === "play" || s === "pause" || (s === "result"));
    if (s !== "play") show("hint", false);
    if (s === "levels") renderLevels();
  }
  function renderLevels() {
    var g = $("levelGrid"); g.innerHTML = "";
    LEVELS.forEach(function (L, i) {
      var b = document.createElement("button");
      var locked = i + 1 > save.unlocked;
      b.className = "lvl" + (locked ? " locked" : "");
      var st = save.stars[i] || 0;
      b.innerHTML = "<b>" + (locked ? "&#128274;" : (i + 1)) + "</b><span class=\"st\">" + (locked ? "" : starStr(st)) + "</span><small>" + L.name + "</small>";
      if (!locked) b.addEventListener("click", function () { window.SFX.init(); window.SFX.click(); startLevel(i); });
      g.appendChild(b);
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
  function updateHint() {
    var h = $("hint");
    if (state !== "play" || hintTimer <= 0 || !player || player.state !== "rest") { show("hint", false); return; }
    h.textContent = levelIndex === 0 ? "Drag back and release to launch!" : "Drag back & release to launch";
    show("hint", true);
  }

  // ---------------------------------------------------------------- aiming
  function canAim() { return state === "play" && player && (player.state === "rest"); }

  function aimVector() {
    // returns launch velocity {vx, vy, power 0..1} or null
    if (!aim) return null;
    var dx, dy, len;
    if (aim.key) {
      var p = keyAim.power;
      return { vx: Math.cos(keyAim.angle) * MAX_SPEED * p, vy: Math.sin(keyAim.angle) * MAX_SPEED * p, power: p };
    }
    dx = aim.sx - aim.cx; dy = aim.sy - aim.cy;   // pull back => launch opposite to drag
    len = Math.hypot(dx, dy) / view.scale;          // world units, so power feels the same on every screen
    if (len < MIN_PULL) return null;
    var power = clamp(len / MAX_PULL, 0.18, 1);
    var ang = Math.atan2(dy, dx);
    return { vx: Math.cos(ang) * MAX_SPEED * power, vy: Math.sin(ang) * MAX_SPEED * power, power: power };
  }

  function launch() {
    var v = aimVector();
    if (!v) { if (aim) window.SFX.cancel(); aim = null; canvas.classList.remove("aiming"); return; }
    player.vx = v.vx; player.vy = v.vy;
    player.state = "fly";
    player.ignoreFlower = player.on;
    player.on = null;
    player.sx = 0.75; player.sy = 1.3;
    throwsLeft--; throwsUsed++;
    trail = [{ x: player.x, y: player.y }];
    aim = null;
    canvas.classList.remove("aiming");
    hintTimer = 0; updateHint();
    window.SFX.launch();
    updateHud();
  }

  // ---------------------------------------------------------------- physics
  function flowerAt(x, y, prevBottom) {
    // landing if falling and crossing flower top
    for (var i = 0; i < flowers.length; i++) {
      var f = flowers[i];
      if (f === player.ignoreFlower) {
        // just launched: skip the flower we left until we are clear of it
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
    player.y = f.y - R * 0.85 + 4;
    player.vx = 0; player.vy = 0;
    player.state = "rest";
    player.on = f;
    f.squash = 1;
    player.sx = 1.45; player.sy = 0.6;
    var firstBloom = !f.bloomed;
    if (firstBloom) { f.bloomed = true; f.bloom = 0.01; }

    player.vy = 0;
    player.state = "hop";
    player.on = f;
    player.hopT = 0;
    player.hopDur = perfect ? 0.62 : 0.42;
    player.hopH = perfect ? 150 : 62;
    player.hopY = 0;
    if (perfect) {
      combo++; bestCombo = Math.max(bestCombo, combo);
      perfects++;
      player.sx = 1.55; player.sy = 0.5;
      score += 100 + combo * 25;
      hitStop = 0.06; shake = Math.min(10, 4 + combo);
      burst(player.x, f.y, 18 + combo * 2, true);
      ring(f.x, f.y);
      floater(player.x, f.y - 60, combo > 1 ? "PERFECT x" + combo : "PERFECT!", "#ff9f1c");
      window.SFX.perfect(combo - 1);
    } else {
      if (combo > 0) window.SFX.comboBreak();
      combo = 0;
      score += 20;
      shake = Math.max(shake, 2.5);
      burst(player.x, f.y, 8, false);
      window.SFX.boing(0);
    }
    trail = [];
    if (firstBloom) {
      score += 50; petals++;
      floater(f.x, f.y - 20, "+50", "#5fbf4a");
      if (!perfect) window.SFX.bloom();
      petalBurst(f.x, f.y, f.hue);
    }
    updateHud();
    var c = $("hudCombo"); c.classList.add("pop"); setTimeout(function () { c.classList.remove("pop"); }, 120);
    checkWin();
  }

  function checkWin() {
    if (bloomedCount() >= targetCount() && !won) {
      won = true;
      resultTimer = 0.9;
    }
  }

  function stepPhysics(dt) {
    levelTime += dt;
    updateFlowers();
    if (!player) return;
    if (player.state === "fly") {
      var prevBottom = player.y + R * 0.85;
      player.vy += GRAVITY * dt;
      player.x += player.vx * dt;
      player.y += player.vy * dt;
      // no side walls: flying off the sides is allowed (you fall)
      if (player.vx !== 0) player.face = player.vx > 0 ? 1 : -1;
      trail.push({ x: player.x, y: player.y });
      if (trail.length > 40) trail.shift();
      if (player.vy > 0) {
        var f = flowerAt(player.x, player.y, prevBottom);
        if (f) land(f);
      }
      // fall
      var lowest = -1e9;
      for (var i = 0; i < flowers.length; i++) lowest = Math.max(lowest, flowers[i].y);
      if (player.y > Math.max(lowest + 420, cam.y + viewH() + 200)) fail("fell");
      if (player.x < -260 || player.x > WORLD_W + 260) fail("fell");
    } else if ((player.state === "rest" || player.state === "hop") && player.on) {
      player.x = player.on.x;
      var base = player.on.y - R * 0.85 + 4;
      if (player.state === "hop") {
        player.hopT += dt;
        var u = Math.min(1, player.hopT / player.hopDur);
        player.hopY = -player.hopH * 4 * u * (1 - u);
        if (u >= 1) { player.state = "rest"; player.hopY = 0; player.sx = 1.25; player.sy = 0.8; window.SFX.boing(0); }
      } else player.hopY = 0;
      player.y = base + (player.hopY || 0);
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
    player.blink += dt;
    if (player.moodT > 0) { player.moodT -= dt; if (player.moodT <= 0) player.mood = "idle"; }
  }

  function fail(reason) {
    if (player.state === "dead" || won) return;
    player.state = "dead";
    endReason = reason;
    slowmo = 0.45;
    shake = 8;
    window.SFX.fall();
    resultTimer = 1.0;
  }

  function starsFor() {
    var L = LEVELS[levelIndex];
    if (throwsUsed <= L.par) return 3;
    if (throwsUsed <= L.par + 2) return 2;
    return 1;
  }

  function finishLevel() {
    var s = starsFor();
    save.stars[levelIndex] = Math.max(save.stars[levelIndex] || 0, s);
    if (levelIndex + 2 > save.unlocked) save.unlocked = Math.min(LEVELS.length, levelIndex + 2);
    writeSave();
    window.SFX.win();
    $("resTitle").textContent = levelIndex === LEVELS.length - 1 ? "ALL LEVELS DONE!" : "LEVEL COMPLETE!";
    $("resStars").textContent = starStr(s);
    $("resInfo").textContent = "Score " + score + "  \u00b7  Launches " + throwsUsed + "  \u00b7  Perfects " + perfects + "\nBest combo x" + bestCombo;
    show("btnNext", levelIndex < LEVELS.length - 1);
    $("btnRetry").textContent = "RETRY";
    $("resTapHint").textContent = "";
    setScreen("result");
  }

  function showFail() {
    $("resTitle").textContent = endReason === "throws" ? "OUT OF LAUNCHES" : "OOPS, YOU FELL!";
    $("resStars").textContent = "";
    $("resInfo").textContent = "Flowers bloomed " + bloomedCount() + "/" + targetCount() + "\nTap RETRY or press Space to try again";
    show("btnNext", false);
    $("btnRetry").textContent = "RETRY";
    $("resTapHint").textContent = "";
    setScreen("result");
  }

  // ---------------------------------------------------------------- particles
  function burst(x, y, n, perfect) {
    for (var i = 0; i < n && particles.length < 260; i++) {
      var a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.2;
      var sp = 120 + Math.random() * (perfect ? 380 : 220);
      particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.5 + Math.random() * 0.4, t: 0, size: 3 + Math.random() * 4,
        color: perfect ? ["#fff3b0", "#ffd166", "#ffffff", "#ffb703"][i % 4] : ["#ffd6e8", "#fff", "#d4f5b8"][i % 3], kind: "dot" });
    }
  }
  function petalBurst(x, y, hue) {
    for (var i = 0; i < 10 && particles.length < 260; i++) {
      var a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 160;
      particles.push({ x: x, y: y - 6, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 80, life: 0.9 + Math.random() * 0.5, t: 0, size: 6 + Math.random() * 4,
        color: "hsl(" + ((330 + hue / 6) % 360) + ",85%," + (70 + Math.random() * 12) + "%)", kind: "petal", rot: Math.random() * 6 });
    }
  }
  function ring(x, y) { particles.push({ x: x, y: y, vx: 0, vy: 0, life: 0.45, t: 0, size: 10, color: "#fff3b0", kind: "ring" }); }
  function floater(x, y, text, color) { floaters.push({ x: x, y: y, text: text, color: color, t: 0, life: 1.0 }); }

  function updateFx(dt) {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.t += dt;
      if (p.t >= p.life) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind !== "ring") p.vy += 500 * dt;
      if (p.kind === "petal") p.rot += dt * 5;
    }
    for (var j = floaters.length - 1; j >= 0; j--) {
      var f = floaters[j]; f.t += dt; f.y -= 50 * dt;
      if (f.t >= f.life) floaters.splice(j, 1);
    }
    if (shake > 0) shake = Math.max(0, shake - dt * 30);
  }

  // ---------------------------------------------------------------- update loop
  var last = performance.now();
  var acc = 0;
  function frame(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (state === "play") {
      if (hitStop > 0) { hitStop -= dt; }
      else {
        var simDt = dt;
        if (slowmo > 0) { slowmo -= dt; simDt = dt * 0.35; }
        acc += simDt;
        var guard = 0;
        while (acc >= STEP && guard++ < 12) {
          stepPhysics(STEP);
          acc -= STEP;
        }
        if (resultTimer > 0) {
          resultTimer -= dt;
          if (resultTimer <= 0) {
            if (won) finishLevel(); else showFail();
          }
        }
      }
      if (hintTimer > 0) { hintTimer -= dt; updateHint(); }
      // camera
      if (player) {
        var target = player.y - viewH() * 0.70;
        // keep lowest start area visible
        cam.y += (target - cam.y) * Math.min(1, dt * 4);
      }
      updateFx(dt);
    } else if (state === "menu" || state === "levels") {
      levelTime += dt;
      updateFx(dt);
    }
    draw();
    requestAnimationFrame(frame);
  }

  // Out of launches: if the creature lands on a flower with no launches left and the level isn't complete,
  // it keeps bouncing on that flower. End the level when it comes to rest... it never rests because it bounces.
  // So: after the last launch, once it lands (bounces) check completion; if not complete and it is going down again toward same? 
  // Simpler rule: after last launch, the first landing that does not complete the level ends the run once the bounce apex passes? 
  // Better: after last launch, allow bounces; if it lands on an already-bloomed flower twice without blooming anything new -> end.
  // Implement via counter.

  // ---------------------------------------------------------------- drawing
  function drawBackground() {
    var g = ctx.createLinearGradient(0, 0, 0, view.h);
    g.addColorStop(0, "#8fd3ff");
    g.addColorStop(0.45, "#ffd9b8");
    g.addColorStop(1, "#ffc3d6");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, view.w, view.h);
    // sun
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = "#fff4c2";
    ctx.beginPath(); ctx.arc(view.w * 0.82, view.h * 0.16, Math.min(view.w, view.h) * 0.09, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // parallax hills
    var par = cam.y * 0.25;
    drawHills(view.h * 0.78 + par * view.scale * 0.0 - (cam.y * 0.08) % 400, "#b8e6a0", 90, 0.0);
    drawHills(view.h * 0.88 - (cam.y * 0.15) % 300, "#8fd47a", 70, 1.7);
    // floating clouds
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    for (var i = 0; i < 6; i++) {
      var cx = ((i * 230 + 80) % (view.w + 200)) - 100 + Math.sin(levelTime * 0.1 + i) * 12;
      var cy = ((i * 310 - cam.y * view.scale * 0.35) % (view.h + 300) + view.h + 300) % (view.h + 300) - 150;
      cloud(cx, cy, 0.7 + (i % 3) * 0.25);
    }
  }
  function drawHills(baseY, color, amp, ph) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, view.h);
    for (var x = 0; x <= view.w; x += 20) {
      var y = baseY + Math.sin(x * 0.006 + ph) * amp + Math.sin(x * 0.013 + ph * 2) * amp * 0.4;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(view.w, view.h);
    ctx.closePath(); ctx.fill();
  }
  function cloud(x, y, s) {
    ctx.beginPath();
    ctx.arc(x, y, 26 * s, 0, Math.PI * 2);
    ctx.arc(x + 28 * s, y - 10 * s, 32 * s, 0, Math.PI * 2);
    ctx.arc(x + 60 * s, y, 24 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  function wx(x) { return view.ox + x * view.scale; }
  function wy(y) { return (y - cam.y) * view.scale; }

  function drawFlower(f) {
    var x = wx(f.x), y = wy(f.y);
    var s = view.scale;
    var w = f.w * s;
    var sq = f.squash;
    var sway = Math.sin(levelTime * 1.3 + f.bx * 0.01) * 3 * s;
    ctx.save();
    ctx.translate(x, y);
    // stem
    ctx.strokeStyle = "#3f9a45"; ctx.lineWidth = 8 * s; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(0, 8 * s); ctx.quadraticCurveTo(10 * s + sway, 50 * s, -2 * s + sway, 100 * s); ctx.stroke();
    // leaves
    ctx.fillStyle = "#5fbf4a";
    ctx.beginPath(); ctx.ellipse(18 * s + sway * 0.5, 50 * s, 24 * s, 9 * s, -0.55, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#4fae42";
    ctx.beginPath(); ctx.ellipse(-16 * s + sway * 0.7, 72 * s, 20 * s, 8 * s, 0.55, 0, Math.PI * 2); ctx.fill();

    var open = f.bloomed ? Math.max(f.bloom, 0.15) : 0;
    ctx.save();
    ctx.translate(0, sq * 10 * s);
    ctx.scale(1 + sq * 0.08, 1 - sq * 0.3);
    var petalA = f.bloomed ? "hsl(" + ((338 + f.hue / 7) % 360) + ",88%,76%)" : "#a9d98a";
    var petalB = f.bloomed ? "hsl(" + ((338 + f.hue / 7) % 360) + ",80%,66%)" : "#8cc56c";
    if (f.bloomed) {
      // back petals (upward fan)
      var n = 6;
      for (var i = 0; i < n; i++) {
        var a = -Math.PI + (i + 0.5) / n * Math.PI;
        var len = w * (0.2 + 0.16 * open);
        ctx.save();
        ctx.rotate(a + Math.PI / 2);
        ctx.fillStyle = i % 2 ? petalB : petalA;
        ctx.beginPath(); ctx.ellipse(0, -len * 0.55 - 4 * s, w * 0.11, len * 0.7, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      // side petals forming the trampoline
      ctx.fillStyle = petalA;
      ctx.beginPath(); ctx.ellipse(-w * 0.36, 2 * s, w * 0.2 * (0.6 + 0.4 * open), 12 * s, -0.15, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(w * 0.36, 2 * s, w * 0.2 * (0.6 + 0.4 * open), 12 * s, 0.15, 0, Math.PI * 2); ctx.fill();
    } else {
      // closed bud leaves
      ctx.fillStyle = "#7cc35c";
      ctx.beginPath(); ctx.ellipse(-w * 0.2, -6 * s, w * 0.16, 9 * s, -0.35, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(w * 0.2, -6 * s, w * 0.16, 9 * s, 0.35, 0, Math.PI * 2); ctx.fill();
    }
    // landing pad (top surface)
    var padGrad = ctx.createLinearGradient(0, -14 * s, 0, 14 * s);
    if (f.bloomed) { padGrad.addColorStop(0, "#fff0b3"); padGrad.addColorStop(1, "#ffc233"); }
    else { padGrad.addColorStop(0, "#b6e88e"); padGrad.addColorStop(1, "#6fbf4c"); }
    ctx.fillStyle = padGrad;
    ctx.beginPath(); ctx.ellipse(0, 0, w * 0.5, 15 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = f.bloomed ? "rgba(200,130,0,0.45)" : "rgba(50,120,40,0.4)"; ctx.lineWidth = 2 * s; ctx.stroke();
    if (!f.bloomed) {
      // bud in the middle
      ctx.fillStyle = "#ff9fc0";
      ctx.beginPath(); ctx.moveTo(-13 * s, -4 * s); ctx.quadraticCurveTo(-18 * s, -36 * s, 0, -46 * s); ctx.quadraticCurveTo(18 * s, -36 * s, 13 * s, -4 * s); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#f27aa6";
      ctx.beginPath(); ctx.moveTo(0, -4 * s); ctx.quadraticCurveTo(-4 * s, -32 * s, 0, -46 * s); ctx.quadraticCurveTo(6 * s, -30 * s, 0, -4 * s); ctx.fill();
    } else {
      // flower center
      ctx.fillStyle = "#ff9f1c";
      ctx.beginPath(); ctx.ellipse(0, 1 * s, 13 * s, 6 * s, 0, 0, Math.PI * 2); ctx.fill();
    }
    // perfect zone marker
    var pulse = 0.75 + 0.25 * Math.sin(levelTime * 4);
    ctx.strokeStyle = "rgba(255,255,255," + pulse + ")";
    ctx.lineWidth = 2.5 * s;
    ctx.setLineDash([5 * s, 4 * s]);
    ctx.beginPath(); ctx.ellipse(0, -1 * s, PERFECT_HALF * s, 7.5 * s, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(255,255,255," + (0.35 * pulse) + ")";
    ctx.beginPath(); ctx.ellipse(0, -1 * s, PERFECT_HALF * s, 7.5 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  function drawTrail() {
    if (!player || player.state !== "fly" || trail.length < 2) return;
    for (var i = 0; i < trail.length; i++) {
      var p = trail[i];
      var a = i / trail.length;
      ctx.fillStyle = "rgba(255,255,255," + (0.15 + a * 0.45) + ")";
      ctx.beginPath(); ctx.arc(wx(p.x), wy(p.y), (2 + a * 4) * view.scale, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawAim() {
    if (!aim || !player) return;
    var v = aimVector();
    // sling bands
    var pullX, pullY;
    if (aim.key) {
      pullX = player.x - Math.cos(keyAim.angle) * MAX_PULL * keyAim.power;
      pullY = player.y - Math.sin(keyAim.angle) * MAX_PULL * keyAim.power;
    } else {
      var dx = aim.cx - aim.sx, dy = aim.cy - aim.sy;
      var len = Math.hypot(dx, dy) / view.scale;
      var k = len > MAX_PULL ? MAX_PULL / len : 1;
      pullX = player.x + dx * k / view.scale; pullY = player.y + dy * k / view.scale;
    }
    ctx.strokeStyle = "rgba(120,60,40,0.75)"; ctx.lineWidth = 5 * view.scale; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(wx(player.x - 18), wy(player.y + 6)); ctx.lineTo(wx(pullX), wy(pullY)); ctx.lineTo(wx(player.x + 18), wy(player.y + 6)); ctx.stroke();
    if (!v) return;
    // predicted trajectory
    var x = player.x, y = player.y, vx = v.vx, vy = v.vy;
    var dt = 1 / 60;
    for (var i = 0; i < 110; i++) {
      vy += GRAVITY * dt; x += vx * dt; y += vy * dt;
      if (i % 3 === 0) {
        var a = 1 - i / 130;
        ctx.fillStyle = "rgba(255,255,255," + (0.35 + 0.55 * a) + ")";
        ctx.beginPath(); ctx.arc(wx(x), wy(y), (5.5 - i * 0.025) * view.scale, 0, Math.PI * 2); ctx.fill();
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
    // power bar near creature
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.fillRect(wx(player.x - 30), wy(player.y + 46), 60 * view.scale, 8 * view.scale);
    ctx.fillStyle = v.power > 0.8 ? "#ff7a59" : "#ffb703";
    ctx.fillRect(wx(player.x - 30), wy(player.y + 46), 60 * v.power * view.scale, 8 * view.scale);
  }

  function drawCreature() {
    if (!player) return;
    var s = view.scale;
    ctx.save();
    ctx.translate(wx(player.x), wy(player.y));
    if (player.state === "fly") ctx.rotate(player.rot);
    ctx.scale(player.sx, player.sy);
    if (player.state === "fly") ctx.rotate(-player.rot * 0.0);
    // body
    var grd = ctx.createRadialGradient(-8 * s, -10 * s, 4 * s, 0, 0, R * 1.2 * s);
    grd.addColorStop(0, "#c8fb9a"); grd.addColorStop(0.6, "#7ed957"); grd.addColorStop(1, "#45a83a");
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.ellipse(0, 0, R * s, R * 0.92 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2.5 * s; ctx.strokeStyle = "rgba(40,100,40,0.35)"; ctx.stroke();
    // sprout
    ctx.strokeStyle = "#3f9a45"; ctx.lineWidth = 3 * s;
    ctx.beginPath(); ctx.moveTo(0, -R * 0.85 * s); ctx.quadraticCurveTo(2 * s, -R * 1.2 * s, 0, -R * 1.35 * s); ctx.stroke();
    ctx.fillStyle = "#6fd14f";
    ctx.beginPath(); ctx.ellipse(-7 * s, -R * 1.35 * s, 8 * s, 4 * s, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(7 * s, -R * 1.4 * s, 8 * s, 4 * s, 0.5, 0, Math.PI * 2); ctx.fill();
    // face (rotate back so face stays upright)
    ctx.rotate(player.state === "fly" ? -player.rot : 0);
    var blink = (player.blink % 3.2) > 3.05;
    var dead = player.state === "dead";
    var happy = player.mood === "happy";
    [-10, 10].forEach(function (ex) {
      if (dead) {
        ctx.strokeStyle = "#2b2140"; ctx.lineWidth = 3 * s;
        ctx.beginPath(); ctx.moveTo((ex - 4) * s, -8 * s); ctx.lineTo((ex + 4) * s, 0); ctx.moveTo((ex + 4) * s, -8 * s); ctx.lineTo((ex - 4) * s, 0); ctx.stroke();
      } else if (blink) {
        ctx.strokeStyle = "#2b2140"; ctx.lineWidth = 2.5 * s;
        ctx.beginPath(); ctx.moveTo((ex - 5) * s, -4 * s); ctx.lineTo((ex + 5) * s, -4 * s); ctx.stroke();
      } else {
        ctx.fillStyle = "#fff";
        ctx.beginPath(); ctx.ellipse(ex * s, -5 * s, 6.5 * s, 8 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#2b2140";
        var look = aim ? 2 : 0;
        ctx.beginPath(); ctx.arc((ex + player.face * 1.5) * s, (-4 + look) * s, 3.4 * s, 0, Math.PI * 2); ctx.fill();
      }
    });
    // cheeks
    ctx.fillStyle = "rgba(255,120,140,0.45)";
    ctx.beginPath(); ctx.ellipse(-17 * s, 4 * s, 5 * s, 3 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(17 * s, 4 * s, 5 * s, 3 * s, 0, 0, Math.PI * 2); ctx.fill();
    // mouth
    ctx.strokeStyle = "#2b2140"; ctx.lineWidth = 2.5 * s; ctx.lineCap = "round";
    ctx.beginPath();
    if (dead) ctx.arc(0, 12 * s, 6 * s, Math.PI * 1.15, Math.PI * 1.85);
    else if (happy || combo > 1) ctx.arc(0, 4 * s, 8 * s, 0.15 * Math.PI, 0.85 * Math.PI);
    else ctx.arc(0, 5 * s, 6 * s, 0.2 * Math.PI, 0.8 * Math.PI);
    ctx.stroke();
    ctx.restore();
  }

  function drawParticles() {
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var a = 1 - p.t / p.life;
      ctx.globalAlpha = Math.max(0, a);
      if (p.kind === "ring") {
        ctx.strokeStyle = p.color; ctx.lineWidth = 5 * view.scale * a;
        ctx.beginPath(); ctx.ellipse(wx(p.x), wy(p.y), (10 + p.t * 220) * view.scale, (4 + p.t * 80) * view.scale, 0, 0, Math.PI * 2); ctx.stroke();
      } else if (p.kind === "petal") {
        ctx.save(); ctx.translate(wx(p.x), wy(p.y)); ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.ellipse(0, 0, p.size * view.scale, p.size * 0.5 * view.scale, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(wx(p.x), wy(p.y), p.size * view.scale * a, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = "center";
    for (var j = 0; j < floaters.length; j++) {
      var f = floaters[j];
      var al = 1 - f.t / f.life;
      ctx.globalAlpha = Math.max(0, al);
      ctx.font = "bold " + Math.round(26 * view.scale) + "px Trebuchet MS, sans-serif";
      ctx.lineWidth = 5 * view.scale; ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.strokeText(f.text, wx(f.x), wy(f.y));
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, wx(f.x), wy(f.y));
    }
    ctx.globalAlpha = 1;
  }

  function drawTutorialHand() {
    if (state !== "play" || levelIndex !== 0 || !player || player.state !== "rest" || aim || throwsUsed > 0) return;
    var t = (levelTime % 2.2) / 2.2;
    var pull = Math.sin(Math.min(1, t / 0.6) * Math.PI / 2) * (t < 0.75 ? 1 : 0);
    var hx = player.x + 70 * pull, hy = player.y + 90 * pull;
    ctx.save();
    ctx.globalAlpha = 0.85;
    // dotted guide
    ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.setLineDash([6, 6]); ctx.lineWidth = 3 * view.scale;
    ctx.beginPath(); ctx.moveTo(wx(player.x + 10), wy(player.y + 30)); ctx.lineTo(wx(player.x + 70), wy(player.y + 90)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = Math.round(34 * view.scale) + "px sans-serif";
    ctx.fillText("\uD83D\uDC46", wx(hx) - 6 * view.scale, wy(hy) + 30 * view.scale);
    ctx.restore();
  }

  function drawMenuScene() {
    // decorative flowers and creature behind menu
    levelTime += 0;
  }

  function draw() {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.save();
    if (shake > 0 && state === "play") ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    drawBackground();
    if (state !== "menu" && state !== "levels" || true) {
      if (player && state !== "menu") {
        // side shading outside world
        if (view.ox > 0) {
          ctx.fillStyle = "rgba(255,255,255,0.12)";
          ctx.fillRect(view.ox, 0, WORLD_W * view.scale, view.h);
        }
        for (var i = 0; i < flowers.length; i++) drawFlower(flowers[i]);
        drawTrail();
        drawAim();
        drawCreature();
        drawParticles();
        drawTutorialHand();
      } else {
        drawIdleScene();
      }
    }
    ctx.restore();
  }

  function drawIdleScene() {
    // menu backdrop: a few flowers and bouncing creature
    var t = performance.now() / 1000;
    var baseY = cam.y + viewH() * 0.78;
    var demo = [
      { x: 160, y: baseY, w: 140, bloomed: true, bloom: 1, squash: 0, hue: 10, start: true },
      { x: 380, y: baseY - 150, w: 130, bloomed: true, bloom: 1, squash: 0, hue: 80 },
      { x: 580, y: baseY - 40, w: 130, bloomed: false, bloom: 0, squash: 0, hue: 140 }
    ];
    demo.forEach(drawFlower);
    var hop = Math.abs(Math.sin(t * 2.2));
    var saved = player;
    player = { x: 380, y: baseY - 150 - R - hop * 120, vx: 0, vy: 0, state: "fly", sx: 1 + (1 - hop) * 0.15, sy: 1 - (1 - hop) * 0.15, face: 1, blink: t, mood: "happy", rot: 0 };
    var rr = player.rot; player.rot = 0;
    drawCreature();
    player = saved;
  }

  // ---------------------------------------------------------------- input
  function pointerDown(e) {
    window.SFX.init();
    if (!canAim()) return;
    if (e.target !== canvas) return;
    e.preventDefault();
    if (player.state === "hop") { player.state = "rest"; player.hopY = 0; }
    aim = { sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, pointerId: e.pointerId, key: false };
    canvas.classList.add("aiming");
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  }
  function pointerMove(e) {
    if (!aim || aim.key || e.pointerId !== aim.pointerId) return;
    aim.cx = e.clientX; aim.cy = e.clientY;
  }
  function pointerUp(e) {
    if (!aim || aim.key || e.pointerId !== aim.pointerId) return;
    aim.cx = e.clientX; aim.cy = e.clientY;
    launch();
  }
  function pointerCancel(e) {
    if (!aim || aim.key) return;
    aim = null; canvas.classList.remove("aiming");
  }
  canvas.addEventListener("pointerdown", pointerDown);
  window.addEventListener("pointermove", pointerMove);
  window.addEventListener("pointerup", pointerUp);
  window.addEventListener("pointercancel", pointerCancel);
  canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });

  var keys = {};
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
    if (k === "ArrowLeft" || k === "a" || k === "A") { ensureKeyAim(); keyAim.angle -= 0.05; clampAngle(); }
    if (k === "ArrowRight" || k === "d" || k === "D") { ensureKeyAim(); keyAim.angle += 0.05; clampAngle(); }
    if (k === "ArrowUp" || k === "w" || k === "W") { ensureKeyAim(); keyAim.power = clamp(keyAim.power + 0.04, 0.2, 1); }
    if (k === "ArrowDown" || k === "s" || k === "S") { ensureKeyAim(); keyAim.power = clamp(keyAim.power - 0.04, 0.2, 1); }
    if (k === " " || k === "Spacebar") { if (aim && aim.key) launch(); }
    if (k === "Escape" && aim && aim.key) { aim = null; }
  });
  function ensureKeyAim() { if (!aim) aim = { key: true }; else aim.key = true; }
  function clampAngle() {
    // keep aiming upward-ish: between -170deg and -10deg
    var a = keyAim.angle;
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    keyAim.angle = clamp(a, -Math.PI + 0.15, -0.15);
  }

  function togglePause() {
    if (state === "play") { setScreen("pause"); window.SFX.suspend(); }
    else if (state === "pause") { setScreen("play"); window.SFX.resume(); last = performance.now(); }
  }

  function bind(id, fn) { $(id).addEventListener("click", function (e) { e.stopPropagation(); window.SFX.init(); window.SFX.click(); fn(); }); }
  bind("btnPlay", function () {
    var i = Math.min(save.unlocked, LEVELS.length) - 1;
    startLevel(Math.max(0, i));
  });
  bind("btnLevels", function () { setScreen("levels"); });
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

  // one-tap retry: tapping outside buttons on result screen retries when failed
  $("result").addEventListener("pointerdown", function (e) {
    if (e.target === $("result") && !won) { window.SFX.init(); startLevel(levelIndex); }
  });

  document.addEventListener("visibilitychange", function () {
    if (document.hidden && state === "play") { setScreen("pause"); window.SFX.suspend(); }
  });

  // Last launch used and creature resting without completing the level -> out of launches.
  var origStep = stepPhysics;
  stepPhysics = function (dt) {
    origStep(dt);
    if (!won && player && throwsLeft <= 0 && player.state === "rest" && resultTimer <= 0) {
      endReason = "throws";
      player.state = "dead";
      window.SFX.outOfThrows();
      resultTimer = 0.7;
    }
  };

  // debug hook for automated tests
  window.__boing = {
    state: function () { return state; },
    info: function () { return { state: state, level: levelIndex, throwsLeft: throwsLeft, bloomed: bloomedCount(), targets: targetCount(), combo: combo, player: player && { x: player.x, y: player.y, state: player.state }, won: won, levelTime: levelTime, flowers: flowers.map(function (f) { return { x: f.x, y: f.y, w: f.w, bloomed: f.bloomed, bx: f.bx, by: f.by, move: f.move }; }) }; },
    start: startLevel,
    scale: function () { return view.scale; },
    cam: function () { return cam.y; },
    ox: function () { return view.ox; },
    worldToScreen: function (x, y) { return { x: wx(x), y: wy(y) }; },
    launchVel: function (vx, vy) { if (!canAim()) return false; player.vx = vx; player.vy = vy; player.state = "fly"; player.ignoreFlower = player.on; player.on = null; throwsLeft--; throwsUsed++; trail = []; updateHud(); return true; }
  };

  setScreen("menu");
  requestAnimationFrame(frame);
})();
