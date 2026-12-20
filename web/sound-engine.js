/**
 * NeedleDrop: Professional Web Audio API Sound Engine
 * Standalone, zero-dependency, low-overhead audio synthesis engine
 * Compatible with Android WebView, Fire TV Silk, Chrome, Safari & mobile browsers.
 *
 * Exposes: window.NeedleDropAudio
 */
(function (global) {
  'use strict';

  var VERSION = '1.0.0';

  // ==================== SHARED AUDIO GRAPH STATE ====================
  var ctx = null;
  var masterGain = null;
  var compressor = null;
  var buzzerGain = null;
  var effectsGain = null;
  var noiseBuffer = null;

  var volumes = {
    master: 0.85,
    buzzer: 0.90,
    effects: 0.80
  };
  var isMuted = false;

  // Track active nodes for clean stopAll() and memory cleanup
  var activeBuzzerNodes = [];
  var activeEffectNodes = [];
  var activeTimers = [];

  function clamp(v, min, max) {
    v = Number(v);
    if (isNaN(v)) return min;
    return Math.max(min, Math.min(max, v));
  }

  function init() {
    if (ctx) return ctx;
    var AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) {
      console.warn('[NeedleDropAudio] Web Audio API not supported in this browser.');
      return null;
    }
    try {
      ctx = new AC();
    } catch (e) {
      console.warn('[NeedleDropAudio] Failed to create AudioContext:', e);
      return null;
    }

    // Dynamics compressor to prevent clipping when layers stack on TV speakers
    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-12, ctx.currentTime);
    compressor.knee.setValueAtTime(18, ctx.currentTime);
    compressor.ratio.setValueAtTime(6, ctx.currentTime);
    compressor.attack.setValueAtTime(0.005, ctx.currentTime);
    compressor.release.setValueAtTime(0.12, ctx.currentTime);

    masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(isMuted ? 0 : volumes.master, ctx.currentTime);

    buzzerGain = ctx.createGain();
    buzzerGain.gain.setValueAtTime(volumes.buzzer, ctx.currentTime);

    effectsGain = ctx.createGain();
    effectsGain.gain.setValueAtTime(volumes.effects, ctx.currentTime);

    buzzerGain.connect(compressor);
    effectsGain.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    // Pre-generate 2.5 seconds of reusable white noise buffer (CPU-friendly for Fire TV)
    var sampleRate = ctx.sampleRate;
    var length = Math.floor(sampleRate * 2.5);
    noiseBuffer = ctx.createBuffer(1, length, sampleRate);
    var data = noiseBuffer.getChannelData(0);
    for (var i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    return ctx;
  }

  function unlock() {
    init();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(function () {});
    }
    // Silent 1-sample buffer unlock for iOS / Android WebView / Silk
    try {
      var buf = ctx.createBuffer(1, 1, 22050);
      var src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch (e) {}
    return ctx.state === 'running';
  }

  function applyVolumes() {
    if (!ctx) return;
    var t = ctx.currentTime;
    masterGain.gain.setTargetAtTime(isMuted ? 0 : volumes.master, t, 0.015);
    buzzerGain.gain.setTargetAtTime(volumes.buzzer, t, 0.015);
    effectsGain.gain.setTargetAtTime(volumes.effects, t, 0.015);
  }

  function setMasterVolume(value) {
    volumes.master = clamp(value, 0, 1);
    applyVolumes();
  }

  function setBuzzerVolume(value) {
    volumes.buzzer = clamp(value, 0, 1);
    applyVolumes();
  }

  function setEffectsVolume(value) {
    volumes.effects = clamp(value, 0, 1);
    applyVolumes();
  }

  function setMuted(flag) {
    isMuted = !!flag;
    applyVolumes();
  }

  function registerNode(bucket, node) {
    bucket.push(node);
    node.onended = function () {
      try { node.disconnect(); } catch (e) {}
      var idx = bucket.indexOf(node);
      if (idx !== -1) bucket.splice(idx, 1);
    };
  }

  function stopBucket(bucket) {
    var copy = bucket.slice();
    bucket.length = 0;
    for (var i = 0; i < copy.length; i++) {
      try {
        if (typeof copy[i].stop === 'function') copy[i].stop(0);
        copy[i].disconnect();
      } catch (e) {}
    }
  }

  function stopAll() {
    for (var i = 0; i < activeTimers.length; i++) {
      clearTimeout(activeTimers[i]);
    }
    activeTimers.length = 0;
    stopBucket(activeBuzzerNodes);
    stopBucket(activeEffectNodes);
  }

  function makeNoise(startTime, duration, bucket) {
    var src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;
    src.start(startTime);
    src.stop(startTime + duration);
    registerNode(bucket, src);
    return src;
  }

  function makeOsc(type, freq, startTime, duration, bucket) {
    var osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    osc.start(startTime);
    osc.stop(startTime + duration);
    registerNode(bucket, osc);
    return osc;
  }

  function makeEnv(startTime, attack, peak, decay, endTime, dest) {
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(peak, startTime + attack);
    if (decay > 0) {
      g.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.65), startTime + attack + decay);
    }
    g.gain.exponentialRampToValueAtTime(0.0001, endTime);
    g.connect(dest);
    return g;
  }

  // ==================== 30 DISTINCT BUZZER SYNTHESIZERS ====================
  var BUZZERS = [
    {
      id: 'wet-fart',
      name: 'Wet Fart',
      category: 'Comedy',
      play: function (dest, t, bucket) {
        // Low sputtering sawtooth flutter + wet bandpass noise bursts
        var osc = makeOsc('sawtooth', 88, t, 0.72, bucket);
        var lfo = makeOsc('square', 22, t, 0.72, bucket);
        var lfoG = ctx.createGain();
        lfoG.gain.setValueAtTime(34, t);
        lfo.connect(lfoG);
        lfoG.connect(osc.frequency);
        osc.frequency.setValueAtTime(92, t);
        osc.frequency.exponentialRampToValueAtTime(42, t + 0.65);

        var lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.Q.setValueAtTime(7, t);
        lp.frequency.setValueAtTime(420, t);
        lp.frequency.exponentialRampToValueAtTime(140, t + 0.68);

        var env = makeEnv(t, 0.02, 0.55, 0.2, t + 0.70, dest);
        osc.connect(lp); lp.connect(env);

        // Squelchy noise layer
        var n = makeNoise(t, 0.68, bucket);
        var bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.setValueAtTime(5.5, t);
        bp.frequency.setValueAtTime(380, t);
        bp.frequency.linearRampToValueAtTime(620, t + 0.14);
        bp.frequency.linearRampToValueAtTime(220, t + 0.32);
        bp.frequency.linearRampToValueAtTime(500, t + 0.48);
        bp.frequency.exponentialRampToValueAtTime(160, t + 0.66);
        var nEnv = makeEnv(t, 0.02, 0.42, 0.25, t + 0.67, dest);
        n.connect(bp); bp.connect(nEnv);
      }
    },
    {
      id: 'long-squeaky-fart',
      name: 'Long Squeaky Fart',
      category: 'Comedy',
      play: function (dest, t, bucket) {
        var osc = makeOsc('sawtooth', 320, t, 1.05, bucket);
        osc.frequency.setValueAtTime(260, t);
        osc.frequency.linearRampToValueAtTime(680, t + 0.28);
        osc.frequency.linearRampToValueAtTime(440, t + 0.50);
        osc.frequency.linearRampToValueAtTime(780, t + 0.78);
        osc.frequency.exponentialRampToValueAtTime(210, t + 1.02);

        var lfo = makeOsc('sine', 30, t, 1.05, bucket);
        var lfoG = ctx.createGain();
        lfoG.gain.setValueAtTime(28, t);
        lfo.connect(lfoG);
        lfoG.connect(osc.frequency);

        var bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.setValueAtTime(8.5, t);
        bp.frequency.setValueAtTime(900, t);
        bp.frequency.linearRampToValueAtTime(1400, t + 0.5);
        bp.frequency.exponentialRampToValueAtTime(500, t + 1.0);

        var env = makeEnv(t, 0.03, 0.45, 0.4, t + 1.03, dest);
        osc.connect(bp); bp.connect(env);
      }
    },
    {
      id: 'monster-burp',
      name: 'Monster Burp',
      category: 'Comedy',
      play: function (dest, t, bucket) {
        // Sub-bass resonant formant sweep with throat rattle
        var osc = makeOsc('sawtooth', 76, t, 0.85, bucket);
        osc.frequency.setValueAtTime(68, t);
        osc.frequency.linearRampToValueAtTime(118, t + 0.18);
        osc.frequency.linearRampToValueAtTime(82, t + 0.45);
        osc.frequency.exponentialRampToValueAtTime(48, t + 0.82);

        var lfo = makeOsc('sine', 28, t, 0.85, bucket);
        var lfoG = ctx.createGain();
        lfoG.gain.setValueAtTime(16, t);
        lfo.connect(lfoG);
        lfoG.connect(osc.frequency);

        var f1 = ctx.createBiquadFilter();
        f1.type = 'bandpass';
        f1.Q.setValueAtTime(4.5, t);
        f1.frequency.setValueAtTime(290, t);
        f1.frequency.linearRampToValueAtTime(540, t + 0.25);
        f1.frequency.exponentialRampToValueAtTime(220, t + 0.80);

        var env = makeEnv(t, 0.04, 0.65, 0.35, t + 0.83, dest);
        osc.connect(f1); f1.connect(env);

        var n = makeNoise(t, 0.78, bucket);
        var nlp = ctx.createBiquadFilter();
        nlp.type = 'bandpass';
        nlp.frequency.setValueAtTime(420, t);
        nlp.Q.setValueAtTime(3.0, t);
        var nEnv = makeEnv(t, 0.05, 0.24, 0.3, t + 0.76, dest);
        n.connect(nlp); nlp.connect(nEnv);
      }
    },
    {
      id: 'rubber-chicken',
      name: 'Rubber Chicken',
      category: 'Comedy',
      play: function (dest, t, bucket) {
        // Classic squeeze-and-release nasally reed bend
        var osc = makeOsc('sawtooth', 520, t, 0.68, bucket);
        osc.frequency.setValueAtTime(460, t);
        osc.frequency.exponentialRampToValueAtTime(980, t + 0.14);
        osc.frequency.linearRampToValueAtTime(840, t + 0.28);
        osc.frequency.exponentialRampToValueAtTime(390, t + 0.66);

        var bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.setValueAtTime(6.0, t);
        bp.frequency.setValueAtTime(1100, t);
        bp.frequency.linearRampToValueAtTime(1950, t + 0.16);
        bp.frequency.exponentialRampToValueAtTime(680, t + 0.65);

        var env = makeEnv(t, 0.02, 0.55, 0.25, t + 0.67, dest);
        osc.connect(bp); bp.connect(env);
      }
    },
    {
      id: 'screaming-goat',
      name: 'Screaming Goat',
      category: 'Comedy',
      play: function (dest, t, bucket) {
        var osc = makeOsc('sawtooth', 620, t, 0.92, bucket);
        osc.frequency.setValueAtTime(590, t);
        osc.frequency.linearRampToValueAtTime(720, t + 0.15);
        osc.frequency.linearRampToValueAtTime(640, t + 0.72);
        osc.frequency.exponentialRampToValueAtTime(460, t + 0.90);

        var vib = makeOsc('sine', 16, t, 0.92, bucket);
        var vibG = ctx.createGain();
        vibG.gain.setValueAtTime(68, t);
        vib.connect(vibG);
        vibG.connect(osc.frequency);

        var bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.setValueAtTime(5.2, t);
        bp.frequency.setValueAtTime(1550, t);
        var env = makeEnv(t, 0.03, 0.45, 0.5, t + 0.91, dest);
        osc.connect(bp); bp.connect(env);
      }
    },
    {
      id: 'duck-quack',
      name: 'Duck Quack',
      category: 'Comedy',
      play: function (dest, t, bucket) {
        for (var q = 0; q < 2; q++) {
          var qt = t + q * 0.22;
          var osc = makeOsc('sawtooth', 360, qt, 0.18, bucket);
          osc.frequency.setValueAtTime(440, qt);
          osc.frequency.exponentialRampToValueAtTime(290, qt + 0.16);
          var bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.Q.setValueAtTime(4.8, qt);
          bp.frequency.setValueAtTime(980, qt);
          bp.frequency.exponentialRampToValueAtTime(1520, qt + 0.05);
          bp.frequency.exponentialRampToValueAtTime(720, qt + 0.17);
          var env = makeEnv(qt, 0.015, 0.55, 0.06, qt + 0.18, dest);
          osc.connect(bp); bp.connect(env);
        }
      }
    },
    {
      id: 'angry-chicken',
      name: 'Angry Chicken',
      category: 'Comedy',
      play: function (dest, t, bucket) {
        var times = [0, 0.11, 0.22, 0.34];
        var freqs = [580, 740, 640, 920];
        for (var i = 0; i < times.length; i++) {
          var st = t + times[i];
          var dur = (i === 3) ? 0.26 : 0.09;
          var osc = makeOsc('sawtooth', freqs[i], st, dur, bucket);
          osc.frequency.exponentialRampToValueAtTime(freqs[i] * 1.45, st + dur * 0.45);
          osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.72, st + dur);
          var bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.Q.setValueAtTime(5.0, st);
          bp.frequency.setValueAtTime(1400, st);
          var env = makeEnv(st, 0.01, 0.48, 0.03, st + dur, dest);
          osc.connect(bp); bp.connect(env);
        }
      }
    },
    {
      id: 'cartoon-boing',
      name: 'Cartoon Boing',
      category: 'Cartoon',
      play: function (dest, t, bucket) {
        var osc = makeOsc('triangle', 150, t, 0.78, bucket);
        osc.frequency.setValueAtTime(140, t);
        osc.frequency.exponentialRampToValueAtTime(420, t + 0.09);
        osc.frequency.exponentialRampToValueAtTime(210, t + 0.72);
        var vib = makeOsc('sine', 15, t, 0.78, bucket);
        var vibG = ctx.createGain();
        vibG.gain.setValueAtTime(95, t);
        vibG.gain.exponentialRampToValueAtTime(8, t + 0.74);
        vib.connect(vibG);
        vibG.connect(osc.frequency);
        var env = makeEnv(t, 0.008, 0.65, 0.28, t + 0.76, dest);
        osc.connect(env);
      }
    },
    {
      id: 'toilet-flush',
      name: 'Toilet Flush',
      category: 'Comedy',
      play: function (dest, t, bucket) {
        var n = makeNoise(t, 1.35, bucket);
        var bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.setValueAtTime(2.6, t);
        bp.frequency.setValueAtTime(320, t);
        bp.frequency.exponentialRampToValueAtTime(1250, t + 0.45);
        bp.frequency.exponentialRampToValueAtTime(220, t + 1.30);

        var env = makeEnv(t, 0.10, 0.55, 0.5, t + 1.34, dest);
        n.connect(bp); bp.connect(env);

        // Gurgle layer
        var gurgle = makeOsc('sine', 160, t + 0.65, 0.65, bucket);
        var lfo = makeOsc('sine', 14, t + 0.65, 0.65, bucket);
        var lfoG = ctx.createGain();
        lfoG.gain.setValueAtTime(55, t + 0.65);
        lfo.connect(lfoG);
        lfoG.connect(gurgle.frequency);
        var gEnv = makeEnv(t + 0.65, 0.05, 0.16, 0.2, t + 1.28, dest);
        gurgle.connect(gEnv);
      }
    },
    {
      id: 'air-horn',
      name: 'Air Horn',
      category: 'Party',
      play: function (dest, t, bucket) {
        var freqs = [349.23, 440, 523.25, 698.46]; // Stacked stadium chord
        var bursts = [0, 0.17, 0.34];
        for (var b = 0; b < bursts.length; b++) {
          var bt = t + bursts[b];
          var dur = (b === 2) ? 0.52 : 0.13;
          var env = makeEnv(bt, 0.008, 0.30, 0.05, bt + dur, dest);
          var lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(3200, bt);
          lp.connect(env);
          for (var i = 0; i < freqs.length; i++) {
            var osc = makeOsc('sawtooth', freqs[i], bt, dur, bucket);
            osc.detune.setValueAtTime((i - 1.5) * 9, bt);
            osc.connect(lp);
          }
        }
      }
    },
    {
      id: 'dj-record-scratch',
      name: 'DJ Record Scratch',
      category: 'DJ',
      play: function (dest, t, bucket) {
        // Two fast forward/back vinyl scrubs
        var osc = makeOsc('sawtooth', 180, t, 0.36, bucket);
        osc.frequency.setValueAtTime(160, t);
        osc.frequency.exponentialRampToValueAtTime(980, t + 0.07);
        osc.frequency.exponentialRampToValueAtTime(140, t + 0.16);
        osc.frequency.exponentialRampToValueAtTime(1120, t + 0.25);
        osc.frequency.exponentialRampToValueAtTime(120, t + 0.35);

        var n = makeNoise(t, 0.36, bucket);
        var bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.setValueAtTime(3.8, t);
        bp.frequency.setValueAtTime(800, t);
        bp.frequency.exponentialRampToValueAtTime(2800, t + 0.08);
        bp.frequency.exponentialRampToValueAtTime(600, t + 0.18);
        bp.frequency.exponentialRampToValueAtTime(3100, t + 0.26);
        bp.frequency.exponentialRampToValueAtTime(500, t + 0.35);

        var env = makeEnv(t, 0.008, 0.45, 0.1, t + 0.36, dest);
        osc.connect(env);
        var nEnv = makeEnv(t, 0.008, 0.38, 0.1, t + 0.36, dest);
        n.connect(bp); bp.connect(nEnv);
      }
    },
    {
      id: 'dj-rewind',
      name: 'DJ Rewind',
      category: 'DJ',
      play: function (dest, t, bucket) {
        var osc = makeOsc('sawtooth', 140, t, 0.58, bucket);
        osc.frequency.setValueAtTime(120, t);
        osc.frequency.exponentialRampToValueAtTime(2400, t + 0.54);
        var osc2 = makeOsc('triangle', 280, t, 0.58, bucket);
        osc2.frequency.setValueAtTime(240, t);
        osc2.frequency.exponentialRampToValueAtTime(4200, t + 0.54);
        var n = makeNoise(t, 0.56, bucket);
        var hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(600, t);
        hp.frequency.exponentialRampToValueAtTime(3800, t + 0.54);
        var env = makeEnv(t, 0.015, 0.36, 0.15, t + 0.57, dest);
        osc.connect(env); osc2.connect(env);
        var nEnv = makeEnv(t, 0.015, 0.22, 0.12, t + 0.56, dest);
        n.connect(hp); hp.connect(nEnv);
      }
    },
    {
      id: 'bass-drop',
      name: 'Bass Drop',
      category: 'DJ',
      play: function (dest, t, bucket) {
        var osc = makeOsc('sine', 155, t, 0.85, bucket);
        osc.frequency.setValueAtTime(155, t);
        osc.frequency.exponentialRampToValueAtTime(38, t + 0.72);
        var env = makeEnv(t, 0.008, 0.85, 0.3, t + 0.84, dest);
        osc.connect(env);

        var punch = makeOsc('triangle', 220, t, 0.14, bucket);
        punch.frequency.exponentialRampToValueAtTime(55, t + 0.13);
        var pEnv = makeEnv(t, 0.005, 0.5, 0.05, t + 0.14, dest);
        punch.connect(pEnv);
      }
    },
    {
      id: 'sad-trombone',
      name: 'Sad Trombone',
      category: 'Comedy',
      play: function (dest, t, bucket) {
        var notes = [
          { f: 293.66, d: 0.28, slide: false },
          { f: 277.18, d: 0.28, slide: false },
          { f: 261.63, d: 0.28, slide: false },
          { f: 246.94, d: 0.72, slide: true }
        ];
        var cur = t;
        for (var i = 0; i < notes.length; i++) {
          var nt = notes[i];
          var osc = makeOsc('sawtooth', nt.f, cur, nt.d, bucket);
          if (nt.slide) {
            osc.frequency.linearRampToValueAtTime(nt.f * 0.90, cur + nt.d * 0.9);
            var vib = makeOsc('sine', 6.5, cur, nt.d, bucket);
            var vg = ctx.createGain();
            vg.gain.setValueAtTime(6, cur);
            vib.connect(vg); vg.connect(osc.frequency);
          }
          var lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(1150, cur);
          var env = makeEnv(cur, 0.025, 0.42, 0.08, cur + nt.d, dest);
          osc.connect(lp); lp.connect(env);
          cur += nt.d + 0.02;
        }
      }
    },
    {
      id: 'dramatic-orchestra-hit',
      name: 'Dramatic Orchestra Hit',
      category: 'Classic',
      play: function (dest, t, bucket) {
        var freqs = [130.81, 196.00, 261.63, 311.13, 392.00, 523.25]; // Cm drama chord
        var env = makeEnv(t, 0.008, 0.42, 0.14, t + 0.72, dest);
        var lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(4200, t);
        lp.frequency.exponentialRampToValueAtTime(750, t + 0.68);
        lp.connect(env);
        for (var i = 0; i < freqs.length; i++) {
          var o = makeOsc(i < 2 ? 'sawtooth' : 'square', freqs[i], t, 0.72, bucket);
          o.detune.setValueAtTime((i % 2 === 0 ? -6 : 6), t);
          o.connect(lp);
        }
        var n = makeNoise(t, 0.22, bucket);
        var nEnv = makeEnv(t, 0.005, 0.25, 0.06, t + 0.22, dest);
        n.connect(nEnv);
      }
    },
    {
      id: 'retro-arcade',
      name: 'Retro Arcade',
      category: 'Retro',
      play: function (dest, t, bucket) {
        var notes = [523.25, 659.25, 783.99, 1046.50, 783.99, 1318.51];
        for (var i = 0; i < notes.length; i++) {
          var st = t + i * 0.055;
          var osc = makeOsc('square', notes[i], st, 0.06, bucket);
          var env = makeEnv(st, 0.004, 0.30, 0.02, st + 0.058, dest);
          osc.connect(env);
        }
      }
    },
    {
      id: 'alien-invasion',
      name: 'Alien Invasion',
      category: 'Sci-Fi',
      play: function (dest, t, bucket) {
        var osc = makeOsc('sine', 780, t, 0.75, bucket);
        var lfo = makeOsc('sine', 9.5, t, 0.75, bucket);
        var lfoG = ctx.createGain();
        lfoG.gain.setValueAtTime(280, t);
        lfo.connect(lfoG);
        lfoG.connect(osc.frequency);
        osc.frequency.setValueAtTime(720, t);
        osc.frequency.exponentialRampToValueAtTime(1180, t + 0.36);
        osc.frequency.exponentialRampToValueAtTime(480, t + 0.74);
        var env = makeEnv(t, 0.02, 0.44, 0.25, t + 0.74, dest);
        osc.connect(env);
      }
    },
    {
      id: 'robot-malfunction',
      name: 'Robot Malfunction',
      category: 'Sci-Fi',
      play: function (dest, t, bucket) {
        var steps = [880, 210, 640, 140, 960, 180, 420, 95];
        for (var i = 0; i < steps.length; i++) {
          var st = t + i * 0.058;
          var osc = makeOsc('sawtooth', steps[i], st, 0.055, bucket);
          var env = makeEnv(st, 0.003, 0.34, 0.02, st + 0.053, dest);
          osc.connect(env);
        }
      }
    },
    {
      id: 'car-alarm',
      name: 'Car Alarm',
      category: 'Sound FX',
      play: function (dest, t, bucket) {
        for (var i = 0; i < 3; i++) {
          var st = t + i * 0.21;
          var osc = makeOsc('square', 720, st, 0.17, bucket);
          osc.frequency.setValueAtTime(700, st);
          osc.frequency.linearRampToValueAtTime(1160, st + 0.15);
          var lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(2400, st);
          var env = makeEnv(st, 0.008, 0.32, 0.04, st + 0.165, dest);
          osc.connect(lp); lp.connect(env);
        }
      }
    },
    {
      id: 'spring-explosion',
      name: 'Spring Explosion',
      category: 'Cartoon',
      play: function (dest, t, bucket) {
        // Low boom
        var n = makeNoise(t, 0.55, bucket);
        var lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(900, t);
        lp.frequency.exponentialRampToValueAtTime(120, t + 0.52);
        var nEnv = makeEnv(t, 0.006, 0.65, 0.2, t + 0.54, dest);
        n.connect(lp); lp.connect(nEnv);
        // Sproing tail
        var sp = makeOsc('triangle', 220, t + 0.04, 0.68, bucket);
        var lfo = makeOsc('sine', 20, t + 0.04, 0.68, bucket);
        var lg = ctx.createGain();
        lg.gain.setValueAtTime(140, t + 0.04);
        lg.gain.exponentialRampToValueAtTime(12, t + 0.70);
        lfo.connect(lg); lg.connect(sp.frequency);
        var sEnv = makeEnv(t + 0.04, 0.01, 0.44, 0.25, t + 0.71, dest);
        sp.connect(sEnv);
      }
    },
    {
      id: 'disco-stab',
      name: 'Disco Stab',
      category: 'Party',
      play: function (dest, t, bucket) {
        var chords = [0, 0.18];
        var freqs = [392, 493.88, 587.33, 739.99]; // Gmaj7 funky stab
        for (var c = 0; c < chords.length; c++) {
          var st = t + chords[c];
          var lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(3400, st);
          lp.frequency.exponentialRampToValueAtTime(650, st + 0.16);
          var env = makeEnv(st, 0.006, 0.34, 0.06, st + 0.17, dest);
          lp.connect(env);
          for (var i = 0; i < freqs.length; i++) {
            var o = makeOsc('sawtooth', freqs[i], st, 0.17, bucket);
            o.connect(lp);
          }
        }
      }
    },
    {
      id: 'sleigh-bells',
      name: 'Sleigh Bells',
      category: 'Holiday',
      play: function (dest, t, bucket) {
        var shakes = [0, 0.09, 0.18, 0.27, 0.38];
        for (var s = 0; s < shakes.length; s++) {
          var st = t + shakes[s];
          var n = makeNoise(st, 0.16, bucket);
          var hp = ctx.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.setValueAtTime(5200 + (s % 2) * 900, st);
          var env = makeEnv(st, 0.004, 0.24, 0.04, st + 0.15, dest);
          n.connect(hp); hp.connect(env);
          // Metallic jingle overtones
          var chime = makeOsc('sine', 3800 + (s * 240), st, 0.14, bucket);
          var cEnv = makeEnv(st, 0.003, 0.10, 0.04, st + 0.13, dest);
          chime.connect(cEnv);
        }
      }
    },
    {
      id: 'cartoon-slip',
      name: 'Cartoon Slip',
      category: 'Cartoon',
      play: function (dest, t, bucket) {
        var osc = makeOsc('sine', 340, t, 0.42, bucket);
        osc.frequency.setValueAtTime(320, t);
        osc.frequency.exponentialRampToValueAtTime(1680, t + 0.18);
        osc.frequency.exponentialRampToValueAtTime(260, t + 0.40);
        var env = makeEnv(t, 0.01, 0.52, 0.12, t + 0.41, dest);
        osc.connect(env);
      }
    },
    {
      id: 'laser-blast',
      name: 'Laser Blast',
      category: 'Sci-Fi',
      play: function (dest, t, bucket) {
        var osc = makeOsc('sawtooth', 1650, t, 0.28, bucket);
        osc.frequency.setValueAtTime(1650, t);
        osc.frequency.exponentialRampToValueAtTime(110, t + 0.26);
        var env = makeEnv(t, 0.004, 0.46, 0.08, t + 0.27, dest);
        osc.connect(env);
      }
    },
    {
      id: 'electric-guitar-riff',
      name: 'Electric Guitar Riff',
      category: 'Classic',
      play: function (dest, t, bucket) {
        var notes = [164.81, 164.81, 196.00, 220.00]; // E-E-G-A power chord riff
        var times = [0, 0.13, 0.26, 0.40];
        var durs = [0.11, 0.11, 0.12, 0.34];
        for (var i = 0; i < notes.length; i++) {
          var st = t + times[i];
          var d = durs[i];
          var lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(2200, st);
          lp.frequency.exponentialRampToValueAtTime(900, st + d);
          var env = makeEnv(st, 0.006, 0.36, 0.05, st + d, dest);
          lp.connect(env);
          var root = makeOsc('sawtooth', notes[i], st, d, bucket);
          var fifth = makeOsc('sawtooth', notes[i] * 1.498, st, d, bucket);
          root.connect(lp); fifth.connect(lp);
        }
      }
    },
    {
      id: 'circus-horn',
      name: 'Circus Horn',
      category: 'Comedy',
      play: function (dest, t, bucket) {
        var times = [0, 0.20];
        for (var i = 0; i < times.length; i++) {
          var st = t + times[i];
          var o1 = makeOsc('sawtooth', 330, st, 0.16, bucket);
          var o2 = makeOsc('sawtooth', 415, st, 0.16, bucket);
          var bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.Q.setValueAtTime(4.0, st);
          bp.frequency.setValueAtTime(980, st);
          var env = makeEnv(st, 0.01, 0.42, 0.06, st + 0.16, dest);
          o1.connect(bp); o2.connect(bp); bp.connect(env);
        }
      }
    },
    {
      id: 'boxing-bell',
      name: 'Boxing Bell',
      category: 'Classic',
      play: function (dest, t, bucket) {
        for (var d = 0; d < 2; d++) {
          var st = t + d * 0.28;
          var partials = [820, 1630, 2410, 3190];
          for (var i = 0; i < partials.length; i++) {
            var o = makeOsc('sine', partials[i], st, 0.65, bucket);
            var env = makeEnv(st, 0.002, 0.28 / (i + 1), 0.12, st + 0.64, dest);
            o.connect(env);
          }
        }
      }
    },
    {
      id: 'cash-register',
      name: 'Cash Register',
      category: 'Classic',
      play: function (dest, t, bucket) {
        // Mechanical drawer clink
        var n = makeNoise(t, 0.08, bucket);
        var bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2200, t);
        var nEnv = makeEnv(t, 0.003, 0.40, 0.02, t + 0.08, dest);
        n.connect(bp); bp.connect(nEnv);
        // Cha-ching bell
        var bell = makeOsc('sine', 2093, t + 0.07, 0.62, bucket);
        var bell2 = makeOsc('sine', 4186, t + 0.07, 0.50, bucket);
        var bEnv = makeEnv(t + 0.07, 0.003, 0.42, 0.16, t + 0.68, dest);
        var bEnv2 = makeEnv(t + 0.07, 0.003, 0.18, 0.12, t + 0.56, dest);
        bell.connect(bEnv); bell2.connect(bEnv2);
      }
    },
    {
      id: 'comical-whistle',
      name: 'Comical Whistle',
      category: 'Cartoon',
      play: function (dest, t, bucket) {
        // Upward chirp then silly downward drop
        var osc = makeOsc('sine', 1100, t, 0.62, bucket);
        osc.frequency.setValueAtTime(1050, t);
        osc.frequency.exponentialRampToValueAtTime(2200, t + 0.14);
        osc.frequency.setValueAtTime(1950, t + 0.22);
        osc.frequency.exponentialRampToValueAtTime(680, t + 0.58);
        var env = makeEnv(t, 0.015, 0.46, 0.18, t + 0.60, dest);
        osc.connect(env);
      }
    },
    {
      id: 'epic-fanfare',
      name: 'Epic Fanfare',
      category: 'Party',
      play: function (dest, t, bucket) {
        var seq = [
          { f: 523.25, st: 0.00, d: 0.11 },
          { f: 523.25, st: 0.12, d: 0.11 },
          { f: 523.25, st: 0.24, d: 0.11 },
          { f: 659.25, st: 0.36, d: 0.18 },
          { f: 783.99, st: 0.56, d: 0.48 }
        ];
        for (var i = 0; i < seq.length; i++) {
          var s = seq[i];
          var o = makeOsc('sawtooth', s.f, t + s.st, s.d, bucket);
          var lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(2200, t + s.st);
          var env = makeEnv(t + s.st, 0.01, 0.36, 0.06, t + s.st + s.d, dest);
          o.connect(lp); lp.connect(env);
        }
      }
    }
  ];

  // Lookup map by id
  var BUZZER_MAP = {};
  for (var b = 0; b < BUZZERS.length; b++) {
    BUZZER_MAP[BUZZERS[b].id] = BUZZERS[b];
  }

  function listBuzzers() {
    return BUZZERS.map(function (b) {
      return { id: b.id, name: b.name, category: b.category };
    });
  }

  function playBuzzer(id) {
    unlock();
    if (!ctx || isMuted) return false;
    var entry = BUZZER_MAP[id];
    if (!entry) {
      console.warn('[NeedleDropAudio] Unknown buzzer id:', id);
      return false;
    }
    // Prevent overlapping buzzers from piling up
    stopBucket(activeBuzzerNodes);
    try {
      entry.play(buzzerGain, ctx.currentTime + 0.01, activeBuzzerNodes);
      return true;
    } catch (e) {
      console.warn('[NeedleDropAudio] Error playing buzzer:', id, e);
      return false;
    }
  }

  function previewBuzzer(id) {
    return playBuzzer(id);
  }

  // ==================== 13 GAME-SHOW SOUND EFFECTS ====================
  var EFFECTS = {
    'player-joins': function (dest, t, bucket) {
      var o1 = makeOsc('triangle', 440, t, 0.12, bucket);
      var o2 = makeOsc('triangle', 659.25, t + 0.09, 0.22, bucket);
      o1.connect(makeEnv(t, 0.01, 0.38, 0.04, t + 0.12, dest));
      o2.connect(makeEnv(t + 0.09, 0.01, 0.42, 0.08, t + 0.31, dest));
    },
    'player-ready': function (dest, t, bucket) {
      var notes = [523.25, 659.25, 783.99];
      for (var i = 0; i < notes.length; i++) {
        var st = t + i * 0.055;
        var o = makeOsc('sine', notes[i], st, 0.16, bucket);
        o.connect(makeEnv(st, 0.008, 0.36, 0.05, st + 0.16, dest));
      }
    },
    'round-introduction': function (dest, t, bucket) {
      var chord = [261.63, 329.63, 392.00, 523.25];
      for (var i = 0; i < chord.length; i++) {
        var st = t + i * 0.08;
        var o = makeOsc('sawtooth', chord[i], st, 0.55, bucket);
        var lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1800, st);
        lp.frequency.exponentialRampToValueAtTime(600, st + 0.52);
        o.connect(lp);
        lp.connect(makeEnv(st, 0.015, 0.26, 0.18, st + 0.54, dest));
      }
      var n = makeNoise(t, 0.42, bucket);
      var bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(600, t);
      bp.frequency.exponentialRampToValueAtTime(3200, t + 0.38);
      n.connect(bp);
      bp.connect(makeEnv(t, 0.02, 0.22, 0.15, t + 0.40, dest));
    },
    'countdown': function (dest, t, bucket) {
      var o = makeOsc('sine', 880, t, 0.11, bucket);
      o.connect(makeEnv(t, 0.004, 0.42, 0.03, t + 0.11, dest));
    },
    'correct-answer': function (dest, t, bucket) {
      var notes = [523.25, 659.25, 783.99, 1046.50];
      for (var i = 0; i < notes.length; i++) {
        var st = t + i * 0.075;
        var o = makeOsc('triangle', notes[i], st, 0.28, bucket);
        o.connect(makeEnv(st, 0.008, 0.40, 0.08, st + 0.28, dest));
      }
    },
    'incorrect-answer': function (dest, t, bucket) {
      var o1 = makeOsc('sawtooth', 195, t, 0.22, bucket);
      var o2 = makeOsc('sawtooth', 145, t + 0.18, 0.36, bucket);
      var lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(900, t);
      o1.connect(lp); o2.connect(lp);
      lp.connect(makeEnv(t, 0.01, 0.40, 0.15, t + 0.54, dest));
    },
    'unassisted-correct-bonus': function (dest, t, bucket) {
      var notes = [659.25, 880, 1174.66, 1318.51, 1760];
      for (var i = 0; i < notes.length; i++) {
        var st = t + i * 0.05;
        var o = makeOsc('sine', notes[i], st, 0.32, bucket);
        o.connect(makeEnv(st, 0.005, 0.30, 0.10, st + 0.32, dest));
      }
    },
    'song-and-artist-jackpot': function (dest, t, bucket) {
      var notes = [523.25, 659.25, 783.99, 1046.50, 1318.51, 1567.98];
      for (var i = 0; i < notes.length; i++) {
        var st = t + i * 0.065;
        var o = makeOsc('sawtooth', notes[i], st, 0.45, bucket);
        var lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(3000, st);
        o.connect(lp);
        lp.connect(makeEnv(st, 0.008, 0.28, 0.14, st + 0.45, dest));
      }
      // Shimmer bell tail
      var bell = makeOsc('sine', 2093, t + 0.32, 0.72, bucket);
      bell.connect(makeEnv(t + 0.32, 0.005, 0.28, 0.22, t + 1.02, dest));
    },
    'choice-elimination': function (dest, t, bucket) {
      var o = makeOsc('sine', 420, t, 0.15, bucket);
      o.frequency.exponentialRampToValueAtTime(140, t + 0.14);
      o.connect(makeEnv(t, 0.006, 0.36, 0.05, t + 0.15, dest));
    },
    'steal-opportunity': function (dest, t, bucket) {
      for (var i = 0; i < 2; i++) {
        var st = t + i * 0.12;
        var o = makeOsc('square', 740, st, 0.09, bucket);
        o.frequency.exponentialRampToValueAtTime(1100, st + 0.08);
        var lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(2200, st);
        o.connect(lp);
        lp.connect(makeEnv(st, 0.005, 0.26, 0.03, st + 0.09, dest));
      }
    },
    'leaderboard-movement': function (dest, t, bucket) {
      var o = makeOsc('triangle', 320, t, 0.24, bucket);
      o.frequency.exponentialRampToValueAtTime(680, t + 0.22);
      o.connect(makeEnv(t, 0.01, 0.38, 0.08, t + 0.24, dest));
    },
    'final-victory': function (dest, t, bucket) {
      var seq = [
        { f: 523.25, st: 0.00, d: 0.14 },
        { f: 659.25, st: 0.14, d: 0.14 },
        { f: 783.99, st: 0.28, d: 0.14 },
        { f: 1046.50, st: 0.42, d: 0.72 }
      ];
      for (var i = 0; i < seq.length; i++) {
        var s = seq[i];
        var o = makeOsc('sawtooth', s.f, t + s.st, s.d, bucket);
        var lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(2600, t + s.st);
        o.connect(lp);
        lp.connect(makeEnv(t + s.st, 0.01, 0.30, 0.12, t + s.st + s.d, dest));
      }
      var harm = makeOsc('triangle', 523.25, t + 0.42, 0.72, bucket);
      harm.connect(makeEnv(t + 0.42, 0.02, 0.24, 0.2, t + 1.14, dest));
    },
    'button-press': function (dest, t, bucket) {
      var o = makeOsc('sine', 620, t, 0.045, bucket);
      o.frequency.exponentialRampToValueAtTime(340, t + 0.04);
      o.connect(makeEnv(t, 0.003, 0.28, 0.015, t + 0.045, dest));
    }
  };

function track(node) {
        activeEffectNodes.push(node);
        node.onended = function () {
          try { node.disconnect(); } catch (e) {}
          var idx = activeEffectNodes.indexOf(node);
          if (idx !== -1) activeEffectNodes.splice(idx, 1);
        };
        return node;
      }

      function kick(t, peak, pitchStart, pitchEnd, dur) {
        var osc = track(ctx.createOscillator());
        var g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(pitchStart || 150, t);
        osc.frequency.exponentialRampToValueAtTime(pitchEnd || 42, t + (dur || 0.16));
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak || 0.72, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + (dur || 0.22));
        osc.connect(g); g.connect(effectsGain);
        osc.start(t); osc.stop(t + (dur || 0.22) + 0.02);
      }

      function snare(t, peak, dur) {
        var d = dur || 0.14;
        var src = track(ctx.createBufferSource());
        src.buffer = noiseBuffer;
        var hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(1100, t);
        var g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak || 0.34, t + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        src.connect(hp); hp.connect(g); g.connect(effectsGain);
        src.start(t); src.stop(t + d + 0.02);

        // Snare body tone
        var body = track(ctx.createOscillator());
        var bg = ctx.createGain();
        body.type = 'triangle';
        body.frequency.setValueAtTime(195, t);
        body.frequency.exponentialRampToValueAtTime(110, t + 0.08);
        bg.gain.setValueAtTime((peak || 0.34) * 0.65, t);
        bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
        body.connect(bg); bg.connect(effectsGain);
        body.start(t); body.stop(t + 0.1);
      }

      function hihat(t, peak, dur) {
        var d = dur || 0.045;
        var src = track(ctx.createBufferSource());
        src.buffer = noiseBuffer;
        var hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(6500, t);
        var g = ctx.createGain();
        g.gain.setValueAtTime(peak || 0.14, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        src.connect(hp); hp.connect(g); g.connect(effectsGain);
        src.start(t); src.stop(t + d + 0.01);
      }

      function crash(t, peak, dur) {
        var d = dur || 1.1;
        var src = track(ctx.createBufferSource());
        src.buffer = noiseBuffer;
        src.loop = true;
        var hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(3800, t);
        var g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak || 0.22, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        src.connect(hp); hp.connect(g); g.connect(effectsGain);
        src.start(t); src.stop(t + d + 0.02);
      }

      function bassNote(t, freq, dur, peak, type, slideTo) {
        var osc = track(ctx.createOscillator());
        osc.type = type || 'sawtooth';
        osc.frequency.setValueAtTime(freq, t);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
        var lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(480, t);
        lp.frequency.exponentialRampToValueAtTime(190, t + dur);
        var g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak || 0.36, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(lp); lp.connect(g); g.connect(effectsGain);
        osc.start(t); osc.stop(t + dur + 0.02);
      }

      function chordStab(t, freqs, dur, peak, filterStart, filterEnd) {
        var lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.Q.setValueAtTime(1.8, t);
        lp.frequency.setValueAtTime(filterStart || 3400, t);
        lp.frequency.exponentialRampToValueAtTime(filterEnd || 720, t + dur);

        var g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak || 0.16, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        lp.connect(g); g.connect(effectsGain);

        for (var i = 0; i < freqs.length; i++) {
          var osc = track(ctx.createOscillator());
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freqs[i], t);
          osc.detune.setValueAtTime((i % 2 === 0 ? -5 : 5), t);
          osc.connect(lp);
          osc.start(t); osc.stop(t + dur + 0.02);
        }
      }

      // ==================== 5 DISTINCT MUSICAL CUES ====================
      var CUES = {
        win: {
          label: 'Short Win (~1.1s)',
          durMs: 1150,
          play: function (t) {
            // Upbeat G-major pop sting
            kick(t, 0.72, 160, 46, 0.2);
            hihat(t, 0.14, 0.05);
            snare(t + 0.18, 0.30, 0.12);
            kick(t + 0.36, 0.75, 170, 44, 0.26);
            crash(t + 0.36, 0.14, 0.7);

            // Punchy G - B - D - G bass
            bassNote(t + 0.00, 98.00, 0.16, 0.38, 'triangle');
            bassNote(t + 0.18, 123.47, 0.16, 0.36, 'triangle');
            bassNote(t + 0.36, 146.83, 0.14, 0.36, 'triangle');
            bassNote(t + 0.44, 196.00, 0.56, 0.40, 'triangle');

            // Crisp Gmaj7 / G chord stabs
            chordStab(t + 0.00, [392.00, 493.88, 587.33], 0.16, 0.18, 3200, 1200);
            chordStab(t + 0.18, [493.88, 587.33, 739.99], 0.16, 0.18, 3400, 1400);
            chordStab(t + 0.36, [392.00, 493.88, 587.33, 783.99], 0.68, 0.20, 4000, 950);
          }
        },

        miss: {
          label: 'Funny Miss (~1.4s)',
          durMs: 1450,
          play: function (t) {
            // Comedic descending tuba-style miss
            kick(t, 0.48, 110, 48, 0.18);
            snare(t + 0.28, 0.22, 0.10);
            snare(t + 0.56, 0.18, 0.10);
            kick(t + 0.84, 0.58, 95, 36, 0.34);

            // Chromatic "wah-wah-wah-waaah" bass
            bassNote(t + 0.00, 146.83, 0.25, 0.42, 'sawtooth');
            bassNote(t + 0.28, 138.59, 0.25, 0.42, 'sawtooth');
            bassNote(t + 0.56, 130.81, 0.25, 0.42, 'sawtooth');
            bassNote(t + 0.84, 123.47, 0.56, 0.44, 'sawtooth', 102.00);

            // Sour muted brass stabs
            chordStab(t + 0.00, [293.66, 349.23, 440.00], 0.24, 0.16, 1300, 520);
            chordStab(t + 0.28, [277.18, 329.63, 415.30], 0.24, 0.16, 1250, 490);
            chordStab(t + 0.56, [261.63, 311.13, 392.00], 0.24, 0.16, 1200, 460);
            chordStab(t + 0.84, [246.94, 293.66, 369.99], 0.55, 0.17, 1100, 320);
          }
        },

        steal: {
          label: 'Steal Opportunity (~1.5s)',
          durMs: 1550,
          play: function (t) {
            // Tense syncopated E-minor groove
            kick(t, 0.72, 165, 44, 0.18);
            hihat(t + 0.125, 0.16, 0.04);
            snare(t + 0.25, 0.34, 0.12);
            hihat(t + 0.375, 0.16, 0.04);
            kick(t + 0.50, 0.72, 165, 44, 0.18);
            kick(t + 0.625, 0.60, 150, 42, 0.15);
            snare(t + 0.75, 0.38, 0.14);
            crash(t + 1.00, 0.16, 0.5);
            kick(t + 1.00, 0.75, 175, 42, 0.28);

            // Driving octave bass in E minor
            bassNote(t + 0.00, 82.41, 0.20, 0.42, 'sawtooth');
            bassNote(t + 0.25, 164.81, 0.18, 0.36, 'sawtooth');
            bassNote(t + 0.50, 82.41, 0.18, 0.42, 'sawtooth');
            bassNote(t + 0.625, 98.00, 0.14, 0.38, 'sawtooth');
            bassNote(t + 0.75, 110.00, 0.20, 0.40, 'sawtooth');
            bassNote(t + 1.00, 123.47, 0.46, 0.42, 'sawtooth');

            // Sharp minor-7th tension stabs
            chordStab(t + 0.00, [329.63, 392.00, 493.88, 587.33], 0.16, 0.16, 2600, 900);
            chordStab(t + 0.375, [329.63, 392.00, 493.88, 587.33], 0.14, 0.14, 2400, 850);
            chordStab(t + 0.75, [349.23, 440.00, 523.25], 0.18, 0.17, 2900, 1000);
            chordStab(t + 1.00, [392.00, 493.88, 587.33, 739.99], 0.48, 0.20, 3800, 1100);
          }
        },

        disco: {
          label: '3-Second Disco Jackpot (~3.0s)',
          durMs: 3050,
          play: function (t) {
            // 120 BPM (0.5s per beat) four-on-the-floor disco groove
            var beat = 0.5;
            var bassLine = [110, 220, 110, 220, 146.83, 293.66, 164.81, 329.63, 110, 220, 110, 220];
            for (var b = 0; b < 6; b++) {
              var bt = t + b * beat;
              kick(bt, 0.76, 155, 44, 0.20);
              hihat(bt + 0.25, 0.18, 0.09); // Open offbeat disco hat
              if (b % 2 === 1) snare(bt, 0.34, 0.13);

              // Octave slap bass
              bassNote(bt, bassLine[b * 2], 0.22, 0.40, 'sawtooth');
              bassNote(bt + 0.25, bassLine[b * 2 + 1], 0.20, 0.36, 'sawtooth');
            }
            // Funky disco 7th-chord stabs
            chordStab(t + 0.00, [440.00, 554.37, 659.25, 783.99], 0.18, 0.15, 3400, 900);
            chordStab(t + 0.25, [440.00, 554.37, 659.25, 783.99], 0.14, 0.13, 3000, 850);
            chordStab(t + 0.75, [493.88, 622.25, 739.99, 880.00], 0.18, 0.15, 3600, 950);
            chordStab(t + 1.00, [587.33, 739.99, 880.00, 1046.50], 0.22, 0.16, 3800, 1050);
            chordStab(t + 1.50, [659.25, 830.61, 987.77, 1174.66], 0.22, 0.17, 4000, 1100);
            chordStab(t + 2.00, [440.00, 554.37, 659.25, 880.00], 0.36, 0.19, 4200, 1200);
            // Big jackpot finale crash
            kick(t + 2.50, 0.80, 175, 42, 0.35);
            crash(t + 2.50, 0.24, 0.52);
            chordStab(t + 2.50, [440.00, 554.37, 659.25, 880.00, 1108.73], 0.50, 0.22, 4600, 1200);
          }
        },

        podium: {
          label: 'Final Podium (~3.6s)',
          durMs: 3650,
          play: function (t) {
            // Grand TV-show brass & timpani cadence in C major
            // Snare roll build
            for (var r = 0; r < 6; r++) {
              snare(t + r * 0.09, 0.12 + r * 0.03, 0.07);
            }
            kick(t + 0.55, 0.78, 130, 42, 0.28);
            crash(t + 0.55, 0.18, 0.9);
            kick(t + 1.10, 0.74, 130, 42, 0.26);
            kick(t + 1.65, 0.78, 140, 40, 0.28);
            snare(t + 1.65, 0.30, 0.15);
            kick(t + 2.20, 0.82, 155, 38, 0.45);
            crash(t + 2.20, 0.26, 1.35);

            // Timpani/brass bass progression: C -> F -> G -> C
            bassNote(t + 0.55, 65.41, 0.50, 0.46, 'triangle');
            bassNote(t + 1.10, 87.31, 0.50, 0.46, 'triangle');
            bassNote(t + 1.65, 98.00, 0.50, 0.46, 'triangle');
            bassNote(t + 2.20, 65.41, 1.30, 0.50, 'triangle');

            // Triumphant brass chord stabs
            chordStab(t + 0.55, [261.63, 329.63, 392.00, 523.25], 0.48, 0.19, 3200, 1100);
            chordStab(t + 1.10, [349.23, 440.00, 523.25, 698.46], 0.48, 0.19, 3400, 1200);
            chordStab(t + 1.65, [392.00, 493.88, 587.33, 783.99], 0.48, 0.20, 3800, 1300);
            chordStab(t + 2.20, [261.63, 329.63, 392.00, 523.25, 659.25, 783.99], 1.35, 0.23, 4400, 950);
          }
        }
      };

      
  const fanfares={'correct-answer':'win','unassisted-correct-bonus':'win','incorrect-answer':'miss','steal-opportunity':'steal','song-and-artist-jackpot':'disco','final-victory':'podium'};
  for(const [id,cue] of Object.entries(fanfares)){
    EFFECTS[id]=function(dest,t){stopBucket(activeEffectNodes); CUES[cue].play(t)};
  }
  function normalizeEffectName(name) {
    return String(name || '')
      .toLowerCase()
      .trim()
      .replace(/[_\s]+/g, '-');
  }

  function playEffect(name) {
    unlock();
    if (!ctx || isMuted) return false;
    var key = normalizeEffectName(name);
    var fn = EFFECTS[key];
    if (!fn) {
      console.warn('[NeedleDropAudio] Unknown effect name:', name);
      return false;
    }
    try {
      fn(effectsGain, ctx.currentTime + 0.01, activeEffectNodes);
      return true;
    } catch (e) {
      console.warn('[NeedleDropAudio] Error playing effect:', name, e);
      return false;
    }
  }

  // ==================== PUBLIC API ====================
  global.NeedleDropAudio = {
    version: VERSION,
    init: init,
    unlock: unlock,
    listBuzzers: listBuzzers,
    previewBuzzer: previewBuzzer,
    playBuzzer: playBuzzer,
    playEffect: playEffect,
    setMasterVolume: setMasterVolume,
    setBuzzerVolume: setBuzzerVolume,
    setEffectsVolume: setEffectsVolume,
    setMuted: setMuted,
    stopAll: stopAll
  };
})(window);
