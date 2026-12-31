/* Boingbloom – original synthesized audio (WebAudio). No external files. */
(function () {
  "use strict";
  var ctx = null, master = null, sfx = null, music = null;
  var enabled = true;
  var musicTimer = null, musicStep = 0, nextTime = 0;

  function init() {
    if (ctx) { if (ctx.state === "suspended") ctx.resume().catch(function () {}); return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = enabled ? 0.9 : 0; master.connect(ctx.destination);
      sfx = ctx.createGain(); sfx.gain.value = 0.8; sfx.connect(master);
      music = ctx.createGain(); music.gain.value = 0.22; music.connect(master);
      startMusic();
    } catch (e) { ctx = null; }
  }

  function tone(o) {
    if (!ctx) return;
    var t = ctx.currentTime + (o.delay || 0);
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + o.dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.vol || 0.3, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    osc.connect(g); g.connect(o.music ? music : sfx);
    osc.start(t); osc.stop(t + o.dur + 0.05);
  }

  function noise(dur, vol, freq) {
    if (!ctx) return;
    var t = ctx.currentTime;
    var len = Math.floor(ctx.sampleRate * dur);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = ctx.createBufferSource(); src.buffer = buf;
    var f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq || 1800;
    var g = ctx.createGain(); g.gain.value = vol || 0.2;
    src.connect(f); f.connect(g); g.connect(sfx);
    src.start(t);
  }

  // Simple original pentatonic loop (C major pentatonic), 16 steps.
  var MEL = [72, 76, 79, 76, 74, 72, 69, 72, 76, 79, 81, 79, 76, 74, 72, 67];
  var BASS = [48, 48, 53, 53, 45, 45, 43, 43];
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function startMusic() {
    if (musicTimer) return;
    nextTime = ctx.currentTime + 0.1;
    musicTimer = setInterval(function () {
      if (!ctx) return;
      var stepDur = 0.24;
      while (nextTime < ctx.currentTime + 0.3) {
        var s = musicStep % 16;
        var delay = nextTime - ctx.currentTime;
        tone({ f0: mtof(MEL[s]), dur: 0.22, vol: 0.18, type: "triangle", delay: Math.max(0, delay), music: true });
        if (s % 2 === 0) tone({ f0: mtof(BASS[(Math.floor(musicStep / 2)) % 8]), dur: 0.4, vol: 0.22, type: "sine", delay: Math.max(0, delay), music: true });
        musicStep++;
        nextTime += stepDur;
      }
    }, 80);
  }

  window.SFX = {
    init: init,
    setEnabled: function (v) { enabled = !!v; if (master) master.gain.setTargetAtTime(enabled ? 0.9 : 0, ctx.currentTime, 0.02); },
    isEnabled: function () { return enabled; },
    suspend: function () { if (ctx && ctx.state === "running") ctx.suspend().catch(function () {}); },
    resume: function () { if (ctx && ctx.state === "suspended") ctx.resume().catch(function () {}); },
    launch: function () { tone({ f0: 220, f1: 620, dur: 0.18, vol: 0.25, type: "sine" }); },
    boing: function (strength) { tone({ f0: 180, f1: 520 + 120 * (strength || 0), dur: 0.26, vol: 0.32, type: "triangle" }); noise(0.06, 0.08, 900); },
    bloom: function () { tone({ f0: 880, f1: 1320, dur: 0.16, vol: 0.16, type: "sine" }); },
    perfect: function (combo) {
      var semis = Math.min(combo, 12);
      var base = 523.25 * Math.pow(2, semis / 12);
      tone({ f0: base, dur: 0.22, vol: 0.3, type: "triangle" });
      tone({ f0: base * 1.5, dur: 0.3, vol: 0.18, type: "sine", delay: 0.05 });
    },
    comboBreak: function () { tone({ f0: 400, f1: 200, dur: 0.18, vol: 0.14, type: "sine" }); },
    fall: function () { tone({ f0: 500, f1: 90, dur: 0.6, vol: 0.28, type: "sawtooth" }); },
    outOfThrows: function () { tone({ f0: 330, f1: 160, dur: 0.5, vol: 0.22, type: "triangle" }); },
    win: function () { [523, 659, 784, 1046].forEach(function (f, i) { tone({ f0: f, dur: 0.28, vol: 0.26, type: "triangle", delay: i * 0.11 }); }); },
    click: function () { tone({ f0: 700, f1: 900, dur: 0.07, vol: 0.18, type: "square" }); },
    cancel: function () { tone({ f0: 500, f1: 350, dur: 0.08, vol: 0.12, type: "sine" }); }
  };
})();
