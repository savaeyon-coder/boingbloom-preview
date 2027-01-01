/* Boingbloom – original synthesized audio (WebAudio). No external files.
   Separate Music / Effects buses, master mute, original looping music with chords, bass, melody and soft drums. */
(function () {
  "use strict";
  var ctx = null, master = null, sfxBus = null, musicBus = null, musicFilter = null, pauseGain = null, noiseBuf = null;
  var enabled = true, vMusic = 0.7, vSfx = 0.9, musicPaused = false;
  var MUSIC_MAX = 0.34, SFX_MAX = 1.0;
  var musicTimer = null, musicStep = 0, nextTime = 0;

  function init() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume().catch(function () {}); return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
      var out = ctx.destination;
      try { var comp = ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 4; comp.connect(ctx.destination); out = comp; } catch (e) {}
      master = ctx.createGain(); master.gain.value = enabled ? 0.9 : 0; master.connect(out);
      sfxBus = ctx.createGain(); sfxBus.gain.value = vSfx * SFX_MAX; sfxBus.connect(master);
      musicBus = ctx.createGain(); musicBus.gain.value = vMusic * MUSIC_MAX;
      musicFilter = ctx.createBiquadFilter(); musicFilter.type = "lowpass"; musicFilter.frequency.value = 6000; musicFilter.Q.value = 0.7;
      pauseGain = ctx.createGain(); pauseGain.gain.value = musicPaused ? 0 : 1;
      musicBus.connect(musicFilter); musicFilter.connect(pauseGain); pauseGain.connect(master);
      var len = Math.floor(ctx.sampleRate * 1.0);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      startMusic();
    } catch (e) { ctx = null; }
  }

  function ramp(param, v, tc) { if (!ctx) return; if (ctx.state !== "running" || ctx.currentTime < 0.05) { param.cancelScheduledValues(0); param.value = v; return; } var t = ctx.currentTime; param.cancelScheduledValues(t); param.setValueAtTime(param.value, t); param.setTargetAtTime(v, t, tc || 0.03); }

  function tone(o) {
    if (!ctx) return;
    var t = ctx.currentTime + (o.delay || 0);
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.detune) osc.detune.value = o.detune;
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + (o.slide || o.dur));
    var att = o.att || 0.012;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.vol || 0.3, t + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    osc.connect(g); g.connect(o.music ? musicBus : sfxBus);
    osc.start(t); osc.stop(t + o.dur + 0.05);
  }

  function noise(o) {
    if (!ctx || !noiseBuf) return;
    var t = ctx.currentTime + (o.delay || 0);
    var src = ctx.createBufferSource(); src.buffer = noiseBuf;
    var f = ctx.createBiquadFilter(); f.type = o.filter || "bandpass"; f.frequency.setValueAtTime(o.freq || 1800, t); f.Q.value = o.q || 1;
    if (o.freq1) f.frequency.exponentialRampToValueAtTime(o.freq1, t + o.dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.vol || 0.2, t + (o.att || 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f); f.connect(g); g.connect(o.music ? musicBus : sfxBus);
    src.start(t, Math.random() * 0.5); src.stop(t + o.dur + 0.05);
  }

  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  // ---- original music: I–vi–IV–V in C, 8 steps per chord, 32-step phrase, A/B sections alternate
  var CHORDS = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
  var ROOTS = [36, 33, 41, 43];
  var MEL_A = [76, 0, 79, 0, 81, 79, 76, 0,  72, 0, 76, 0, 79, 0, 76, 74,  72, 0, 69, 72, 74, 0, 72, 0,  74, 0, 79, 0, 77, 76, 74, 0];
  var MEL_B = [84, 0, 81, 79, 81, 0, 76, 0,  79, 0, 76, 72, 76, 0, 0, 0,   77, 0, 76, 74, 72, 0, 74, 76,  79, 0, 0, 74, 79, 81, 83, 0];
  var STEP_DUR = 0.2;
  function scheduleStep(step, time) {
    var delay = Math.max(0, time - ctx.currentTime);
    var s32 = step % 32, section = Math.floor(step / 32) % 2;
    var chord = CHORDS[Math.floor(s32 / 8)];
    if (s32 % 8 === 0) {
      chord.forEach(function (n, i) { tone({ f0: mtof(n), dur: STEP_DUR * 8, vol: 0.05, type: "triangle", att: 0.25, delay: delay, music: true, detune: i === 1 ? 6 : -4 }); });
    }
    if (s32 % 4 === 0) tone({ f0: mtof(ROOTS[Math.floor(s32 / 8)] + (s32 % 8 === 4 ? 12 : 0)), dur: 0.34, vol: 0.2, type: "sine", delay: delay, music: true });
    var mel = (section ? MEL_B : MEL_A)[s32];
    if (mel) tone({ f0: mtof(mel), dur: 0.26, vol: 0.12, type: "triangle", delay: delay, music: true });
    if (mel && section) tone({ f0: mtof(mel + 12), dur: 0.12, vol: 0.025, type: "sine", delay: delay + 0.01, music: true });
    // soft drums
    if (s32 % 8 === 0 || s32 % 8 === 5) tone({ f0: 130, f1: 48, slide: 0.12, dur: 0.16, vol: 0.28, type: "sine", delay: delay, music: true });
    if (s32 % 8 === 4) noise({ dur: 0.1, vol: 0.06, freq: 2200, q: 0.8, delay: delay, music: true });
    if (s32 % 2 === 1) noise({ dur: 0.04, vol: 0.025, freq: 8000, filter: "highpass", delay: delay, music: true });
  }
  function startMusic() {
    if (musicTimer) return;
    nextTime = ctx.currentTime + 0.1;
    musicTimer = setInterval(function () {
      if (!ctx || ctx.state !== "running") return;
      if (nextTime < ctx.currentTime - 0.5) nextTime = ctx.currentTime + 0.05;
      while (nextTime < ctx.currentTime + 0.3) { scheduleStep(musicStep, nextTime); musicStep++; nextTime += STEP_DUR; }
    }, 80);
  }

  var lastPreview = 0;
  window.SFX = {
    init: init,
    setEnabled: function (v) { enabled = !!v; if (master) ramp(master.gain, enabled ? 0.9 : 0, 0.02); },
    isEnabled: function () { return enabled; },
    setVolumes: function (m, s) {
      vMusic = Math.max(0, Math.min(1, +m)); vSfx = Math.max(0, Math.min(1, +s));
      if (musicBus) ramp(musicBus.gain, vMusic * MUSIC_MAX, 0.03);
      if (sfxBus) ramp(sfxBus.gain, vSfx * SFX_MAX, 0.03);
    },
    levels: function () {
      return { ctx: ctx ? ctx.state : null, vMusic: vMusic, vSfx: vSfx, enabled: enabled,
        musicGain: musicBus ? musicBus.gain.value : null, sfxGain: sfxBus ? sfxBus.gain.value : null, masterGain: master ? master.gain.value : null,
        musicMax: MUSIC_MAX, sfxMax: SFX_MAX };
    },
    pauseMusic: function (p) { musicPaused = !!p; if (pauseGain) ramp(pauseGain.gain, musicPaused ? 0 : 1, 0.05); },
    suspend: function () { if (ctx && ctx.state === "running") ctx.suspend().catch(function () {}); },
    resume: function () { if (ctx && ctx.state === "suspended") ctx.resume().catch(function () {}); },
    slowmo: function (on) { if (musicFilter) ramp(musicFilter.frequency, on ? 700 : 6000, on ? 0.05 : 0.3); },
    launch: function (p) {
      p = p || 0.6;
      tone({ f0: 200, f1: 520 + 300 * p, dur: 0.2, vol: 0.22, type: "sine" });
      noise({ dur: 0.28, vol: 0.12 + 0.1 * p, freq: 600, freq1: 3200, q: 0.9 });
    },
    stretch: function (p) { tone({ f0: 240 + 520 * p, dur: 0.05, vol: 0.06, type: "triangle" }); },
    boing: function (strength) {
      strength = strength || 0;
      tone({ f0: 170, f1: 480 + 140 * strength, slide: 0.16, dur: 0.26, vol: 0.3, type: "triangle" });
      tone({ f0: 95, f1: 60, dur: 0.12, vol: 0.22, type: "sine" });
      noise({ dur: 0.06, vol: 0.07, freq: 900 });
    },
    hop: function () { tone({ f0: 300, f1: 420, dur: 0.1, vol: 0.08, type: "sine" }); },
    bloom: function () { tone({ f0: 880, f1: 1320, dur: 0.16, vol: 0.15, type: "sine" }); tone({ f0: 1320, dur: 0.22, vol: 0.06, type: "sine", delay: 0.06 }); },
    perfect: function (combo) {
      var semis = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24][Math.min(combo, 10)];
      var base = 523.25 * Math.pow(2, semis / 12);
      tone({ f0: base, dur: 0.24, vol: 0.28, type: "triangle" });
      tone({ f0: base * 1.5, dur: 0.32, vol: 0.16, type: "sine", delay: 0.05 });
      tone({ f0: base * 2, dur: 0.4, vol: 0.08, type: "sine", delay: 0.1 });
      noise({ dur: 0.25, vol: 0.05, freq: 7000, filter: "highpass", delay: 0.02 });
    },
    comboBreak: function () { tone({ f0: 420, f1: 210, dur: 0.2, vol: 0.13, type: "sine" }); },
    fall: function () { tone({ f0: 520, f1: 90, dur: 0.7, vol: 0.24, type: "sawtooth" }); tone({ f0: 260, f1: 60, dur: 0.7, vol: 0.12, type: "sine" }); },
    outOfThrows: function () { tone({ f0: 330, f1: 160, dur: 0.5, vol: 0.2, type: "triangle" }); tone({ f0: 250, f1: 120, dur: 0.5, vol: 0.12, type: "triangle", delay: 0.18 }); },
    win: function () {
      [523, 659, 784, 1046].forEach(function (f, i) { tone({ f0: f, dur: 0.3, vol: 0.24, type: "triangle", delay: i * 0.1 }); });
      [523, 659, 784].forEach(function (f) { tone({ f0: f * 2, dur: 0.8, vol: 0.08, type: "sine", delay: 0.42, att: 0.05 }); });
    },
    star: function (i) { var f = [784, 988, 1175][i % 3]; tone({ f0: f, dur: 0.3, vol: 0.2, type: "triangle" }); tone({ f0: f * 2, dur: 0.2, vol: 0.06, type: "sine", delay: 0.03 }); },
    ring: function (n) {
      var notes = [72, 76, 79, 84, 88, 91];
      for (var i = 0; i < notes.length; i++) tone({ f0: mtof(notes[i]), dur: 0.28, vol: 0.16, type: "triangle", delay: i * 0.055 });
      noise({ dur: 0.7, vol: 0.06, freq: 6000, filter: "highpass", att: 0.1 });
      tone({ f0: mtof(60), f1: mtof(72), dur: 0.5, vol: 0.12, type: "sine" });
    },
    budPop: function (i) { var f = mtof(79 + [0, 2, 4, 7, 9, 12, 14][i % 7]); tone({ f0: f, dur: 0.18, vol: 0.18, type: "triangle" }); noise({ dur: 0.05, vol: 0.08, freq: 3000 }); },
    click: function () { tone({ f0: 700, f1: 900, dur: 0.07, vol: 0.16, type: "square" }); },
    cancel: function () { tone({ f0: 500, f1: 350, dur: 0.08, vol: 0.12, type: "sine" }); },
    preview: function () { var n = performance.now(); if (n - lastPreview < 140) return; lastPreview = n; this.boing(0.5); }
  };
})();
