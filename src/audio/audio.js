// Heartquake sound engine. Everything is synthesised with the Web Audio API: no audio files, no libraries.
//
//   import { audio } from './audio/audio.js';
//   audio.unlock()                      call inside the first tap (creates and resumes the context; safe to call on every tap)
//   audio.onEvents(events, S, viewSide) after every sim step: plays the fight (panned by field x, quieter at the far end)
//   audio.ui(name)                      click back select deny noblood ready wrathready coin coins creak open reveal levelup
//                                       count go horn trophy toggle emote0..emote5
//   audio.music(mode)                   'menu' | 'battle' | 'rush' | 'quake' | 'win' | 'loss' | null (changes land on the bar)
//   audio.set({ sound, music, haptics, volume })   applied at once
//   audio.haptic(name)                  tap deploy spell wrath hit sever burst deny coin win loss (navigator.vibrate, else nothing)
// Extras: audio.play(name, x, y, vol) any sound by name, audio.names() -> [{ name, cat }], audio.heat (0..1 fight intensity),
// audio.ready, createAudio({ context }) for an OfflineAudioContext (tools/audio-test.html renders every sound that way),
// audio.pump(seconds) schedules music ahead on an offline context.
// Battle music follows the sim's phase events by itself (battle -> rush -> quake); the UI only starts and ends it.

const VOW = { a: [730, 1090, 2440], e: [530, 1840, 2480], i: [290, 2250, 2900], o: [500, 850, 2400], u: [320, 800, 2240], uh: [620, 1180, 2390], er: [490, 1350, 1700], ae: [660, 1700, 2400] };
const R = Math.random;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const MAX_VOICES = 20;

// what a fighter is made of, for hit sounds (default: flesh)
const MATERIAL = { coffin: 'wood', obsidian: 'metal', mortar: 'metal', gorewheel: 'metal', hulk: 'stone', risen: 'bone', bonepit: 'bone', wyrm: 'bone', geyser: 'stone', scorch: 'stone', gallows: 'wood', hand: 'hand', heart: 'heart', crows: 'soft', hornet: 'soft', kevin: 'soft' };
const SHOT = { corpselight: 'sh_corpselight', splinter: 'sh_splinter', chain: 'sh_chain', bolter: 'sh_bolt', maniac: 'sh_bolt', bloat: 'sh_bloat', mortar: 'sh_mortar', voidpriest: 'sh_void', surgeon: 'sh_surgeon', bonepit: 'sh_bonepit' };
const HEAVY = { hulk: 1, hivemaw: 1, gallows: 1, coffin: 1, drummer: 1, obsidian: 1, hangman: 1, hand: 2 };
const HAPTIC = { tap: 8, deploy: 18, spell: [22, 30, 36], wrath: [60, 40, 130], hit: 28, sever: [90, 50, 170], burst: [200, 60, 320], deny: [12, 40, 12], coin: 6, win: [40, 60, 40, 60, 160], loss: [260, 120, 120] };

// loudness trims, measured with tools/audio-test.html (peak targets per category)
const TRIM = { d_scabs: 0.94, d_hound: 0.47, d_corpselight: 1.23, d_coffin: 0.66, d_splinter: 1.09, d_crows: 0.76, d_thief: 0.47, d_digger: 1.06, d_chain: 0.86, d_gorewheel: 0.58, d_drummer: 0.44, d_brothers: 0.94, d_bloat: 0.9, d_obsidian: 0.77, d_hivemaw: 0.43, d_mortar: 0.62, d_voidpriest: 0.46, d_gallows: 0.75, d_wyrm: 0.36, d_hulk: 0.43, d_surgeon: 1.28, d_geyser: 0.66, d_bonepit: 0.67, d_scorch: 0.84, t_hornet: 0.93, t_kevin: 0.75, t_risen: 0.64, t_hangman: 0.69, t_maniac: 0.99, rise: 0.8, s_fist: 0.35, s_fist_self: 0.44, s_icetomb: 1.31, s_hellfire: 0.93, s_frenzy: 0.87, s_possess: 0.66, s_wings: 1.35, empower: 0.91, w_vulkar: 0.4, w_thalgrim: 0.68, w_rotwald: 0.66, w_ironmaw: 0.35, w_noxgar: 0.73, w_skarn: 0.54, h_vulkar: 0.96, h_thalgrim: 1.64, h_rotwald: 1.36, h_ironmaw: 2.37, h_noxgar: 0.45, sh_corpselight: 1.26, sh_splinter: 2.3, sh_chain: 1.27, sh_bolt: 2.2, sh_bloat: 1.78, sh_mortar: 0.85, sh_void: 0.45, sh_surgeon: 1.76, sh_bonepit: 3.63, sh_any: 2.45, hit_flesh: 2.03, hit_wood: 2.15, hit_metal: 1.77, hit_bone: 2.84, hit_stone: 2.22, hit_hand: 1.16, hit_heart: 1.11, hit_soft: 3.92, sizzle: 2.41, link: 4.53, block: 2.57, lidbreak: 1.17, chop: 1.31, swing: 1.69, swing_hand: 1.24, b_wheel: 0.92, b_crow: 1.84, b_blood: 1.51, b_vulkar: 0.93, b_mortar: 0.9, b_voidpriest: 0.36, b_bonepit: 1.49, b_kevin: 0.5, b_topple: 0.46, b_ice: 1.76, b_slam: 0.71, b_dig: 0.92, b_drum: 0.54, b_heart: 0.74, b_geyser: 0.81, b_lava: 1.25, b_star: 0.53, b_any: 0.74, zap: 0.87, bolt: 0.85, reflect: 2.57, shard: 2.61, heal: 0.4, skin: 0.51, second: 0.82, rage: 0.34, lunge: 0.47, dig: 1.28, tunnel: 0.59, grab: 1.42, flip: 2.61, beat: 0.83, die_s: 1.7, die_m: 0.97, die_l: 0.71, die_bird: 1.94, die_bug: 3.59, die_struct: 0.91, die_hand: 0.51, die_heart: 0.39, horn: 0.44, phase1: 0.56, phase2: 0.5, arena_moor: 0.45, arena_marsh: 0.84, arena_ossuary: 0.7, arena_ashfall: 0.99, click: 1.93, back: 1.95, toggle: 1.8, select: 1.13, deny: 0.69, noblood: 1.25, ready: 1.2, wrathready: 0.61, coin: 0.9, coins: 0.85, creak: 1.14, open: 0.69, reveal: 0.82, levelup: 0.43, count: 0.9, go: 0.39, trophy: 0.95, emote0: 1.19, emote1: 0.38, emote2: 1.34, emote3: 0.55, emote4: 0.8, emote5: 0.62 };

export function createAudio(opt = {}) {
  let ctx = null, sr = 44100, offline = false, unlocked = false;
  const on = { sound: true, music: true, haptics: true, volume: opt.volume === undefined ? 1 : opt.volume };
  let white, brown, master, cats = null, duckSmall, musBus, musDuck, musSend, rev;
  let view = 0, pv = 1;
  const curves = {};
  const voices = [];
  const SFX = {};
  const api = { heat: 0, ready: false };

  // ------------------------------------------------------------------ graph
  function noiseBuf(sec, isBrown) {
    const b = ctx.createBuffer(1, Math.floor(sr * sec), sr), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = R() * 2 - 1;
      if (isBrown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return b;
  }
  function impulse() { // a dark stone hall: short pre-delay, a few early slaps, a tail that loses its top as it dies
    const len = Math.floor(sr * 1.9), b = ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c); let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr, k = 0.07 + 0.6 * Math.exp(-t * 3.2);
        lp += ((R() * 2 - 1) - lp) * k;
        d[i] = lp * Math.exp(-t * 3.3) * Math.min(1, t / 0.014);
      }
      for (let e = 0; e < 5; e++) { const at = Math.floor(sr * (0.011 + e * 0.013 + R() * 0.006 + c * 0.002)); d[at] += (0.55 - e * 0.09) * (e & 1 ? -1 : 1); }
    }
    return b;
  }
  function curve(k) {
    if (curves[k]) return curves[k];
    const n = 1024, c = new Float32Array(n), norm = Math.tanh(k);
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / norm; }
    return (curves[k] = c);
  }
  function build() {
    sr = ctx.sampleRate;
    white = noiseBuf(2, false); brown = noiseBuf(2, true);
    // master -> limiter -> safety clip -> out
    master = ctx.createGain(); master.gain.value = on.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -6; comp.knee.value = 5; comp.ratio.value = 14; comp.attack.value = 0.002; comp.release.value = 0.16;
    const post = ctx.createGain(); post.gain.value = 0.85;
    const clip = ctx.createWaveShaper(), cc = new Float32Array(2048);
    for (let i = 0; i < 2048; i++) { const x = i / 2047 * 2 - 1, a = Math.abs(x); cc[i] = Math.sign(x) * (a <= 0.8 ? a : 0.8 + 0.16 * Math.tanh((a - 0.8) / 0.16)); }
    clip.curve = cc;
    master.connect(comp); comp.connect(post); post.connect(clip); clip.connect(ctx.destination);
    rev = ctx.createConvolver(); rev.buffer = impulse();
    const revOut = ctx.createGain(); revOut.gain.value = 0.8; rev.connect(revOut); revOut.connect(master);
    duckSmall = ctx.createGain(); duckSmall.connect(master);
    musDuck = ctx.createGain(); musDuck.connect(master);
    musBus = ctx.createGain(); musBus.gain.value = 0; musBus.connect(musDuck);
    musSend = ctx.createGain(); musSend.gain.value = 0.32; musSend.connect(rev); musBus.connect(musSend);
    const mk = (gain, send, ducked) => {
      const bus = ctx.createGain(), s = ctx.createGain();
      bus.gain.value = on.sound ? gain : 0; bus.connect(ducked ? duckSmall : master);
      s.gain.value = send; bus.connect(s); s.connect(rev);
      return { bus, gain };
    };
    cats = { hit: mk(0.9, 0.1, true), vox: mk(0.9, 0.2, true), amb: mk(0.7, 0.18, true), big: mk(1, 0.28, false), ui: mk(0.8, 0.05, false) };
    api.ready = true;
  }

  // ------------------------------------------------------------------ toolkit
  const envAD = (p, t, a, hold, dur, g) => {
    g = Math.max(g, 1e-4);
    p.setValueAtTime(0, t); p.linearRampToValueAtTime(g, t + a);
    if (hold > 0) p.setValueAtTime(g, t + a + hold);
    p.exponentialRampToValueAtTime(g * 0.001, t + Math.max(dur, a + hold + 0.01));
  };
  const envSw = (p, t, dur, g, pk) => { p.setValueAtTime(0, t); p.linearRampToValueAtTime(g, t + dur * pk); p.linearRampToValueAtTime(0, t + dur); };
  function tone(o, t, type, f0, f1, dur, g, a = 0.004, hold = 0) {
    const s = ctx.createOscillator(), v = ctx.createGain();
    s.type = type; s.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) s.frequency.exponentialRampToValueAtTime(Math.max(8, f1), t + dur);
    envAD(v.gain, t, a, hold, dur, g);
    s.connect(v); v.connect(o); s.start(t); s.stop(t + dur + 0.02);
    return s;
  }
  function noise(o, t, type, f0, f1, q, dur, g, a = 0.003, hold = 0, br = false, swell = 0) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), v = ctx.createGain();
    s.buffer = br ? brown : white; s.loop = true;
    f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
    if (swell) envSw(v.gain, t, dur, g, swell); else envAD(v.gain, t, a, hold, dur, g);
    s.connect(f); f.connect(v); v.connect(o); s.start(t, R() * 1.5); s.stop(t + dur + 0.02);
    return f;
  }
  function fm(o, t, fc0, fc1, ratio, i0, i1, dur, g, a = 0.003, hold = 0) {
    const c = ctx.createOscillator(), m = ctx.createOscillator(), mg = ctx.createGain(), v = ctx.createGain();
    const fmod = fc0 * ratio;
    c.frequency.setValueAtTime(fc0, t); if (fc1 !== fc0) c.frequency.exponentialRampToValueAtTime(Math.max(8, fc1), t + dur);
    m.frequency.value = fmod;
    mg.gain.setValueAtTime(i0 * fmod, t); mg.gain.linearRampToValueAtTime(i1 * fmod, t + dur);
    envAD(v.gain, t, a, hold, dur, g);
    m.connect(mg); mg.connect(c.frequency); c.connect(v); v.connect(o);
    c.start(t); m.start(t); c.stop(t + dur + 0.02); m.stop(t + dur + 0.02);
  }
  const filt = (o, type, f, q = 0.7) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.connect(o); return n; };
  const drive = (o, k, g = 1) => { const w = ctx.createWaveShaper(), v = ctx.createGain(); w.curve = curve(k); v.gain.value = g; w.connect(v); v.connect(o); return w; };
  const amp = (o, g) => { const v = ctx.createGain(); v.gain.value = g; v.connect(o); return v; };

  // Formant voice: a rough glottal saw plus breath through three vowel resonances. Grunts, barks, cackles, roars, rattles.
  // c: { f: [pitch points], v: [vowels], d: seconds, size (formant scale; small = big throat), rough, rhz, breath, jit, vib, g, a, sus, dist }
  function vox(o, t, c) {
    const dur = c.d, size = c.size || 1, f = c.f, vw = c.v, g = c.g || 0.5, n = f.length;
    const end = t + dur + 0.03;
    const src = ctx.createOscillator(); src.type = 'sawtooth';
    src.frequency.setValueAtTime(f[0] * pv, t);
    for (let i = 1; i < n; i++) src.frequency.exponentialRampToValueAtTime(f[i] * pv, t + dur * i / (n - 1));
    const jl = ctx.createOscillator(), jg = ctx.createGain();
    jl.type = 'triangle'; jl.frequency.value = c.vib || 17 + R() * 9; jg.gain.value = f[0] * (c.jit === undefined ? 0.025 : c.jit);
    jl.connect(jg); jg.connect(src.frequency); jl.start(t); jl.stop(end);
    const mix = ctx.createGain(); mix.gain.value = 1;
    if (c.rough) {
      const r = ctx.createOscillator(), rg = ctx.createGain();
      r.type = 'sawtooth'; r.frequency.value = (c.rhz || 38) * (0.9 + R() * 0.2); rg.gain.value = c.rough * 0.7; mix.gain.value = 1 - c.rough * 0.35;
      r.connect(rg); rg.connect(mix.gain); r.start(t); r.stop(end);
    }
    src.connect(mix); src.start(t); src.stop(end);
    const env = ctx.createGain(); envAD(env.gain, t, c.a || 0.02, dur * (c.sus === undefined ? 0.5 : c.sus), dur, g);
    const pre = ctx.createGain(); pre.gain.value = 1; mix.connect(pre);
    if (c.breath) {
      const b = ctx.createBufferSource(), bg = ctx.createGain();
      b.buffer = white; b.loop = true; bg.gain.value = c.breath * 0.35; b.connect(bg); bg.connect(pre); b.start(t, R()); b.stop(end);
    }
    const nv = vw.length;
    for (let k = 0; k < 3; k++) {
      const bp = ctx.createBiquadFilter(), fg = ctx.createGain();
      bp.type = 'bandpass'; bp.Q.value = 6 + k * 2; fg.gain.value = k === 0 ? 3.2 : k === 1 ? 2.2 : 1.1;
      bp.frequency.setValueAtTime(VOW[vw[0]][k] * size, t);
      for (let i = 1; i < nv; i++) bp.frequency.linearRampToValueAtTime(VOW[vw[i]][k] * size, t + dur * i / (nv - 1));
      pre.connect(bp); bp.connect(fg); fg.connect(env);
    }
    const body = ctx.createBiquadFilter(), bg2 = ctx.createGain();
    body.type = 'lowpass'; body.frequency.value = 330 * size; bg2.gain.value = 0.5; pre.connect(body); body.connect(bg2); bg2.connect(env);
    env.connect(c.dist ? drive(o, c.dist, 0.7) : o);
  }

  // ---- composite building blocks
  const thump = (o, t, f, dur, g) => { tone(o, t, 'sine', f * 2.3, f * 0.7, dur, g, 0.002); noise(o, t, 'lowpass', f * 7, f * 2, 0.7, dur * 0.5, g * 0.7, 0.002, 0, true); };
  const squelch = (o, t, dur, g, f = 900) => {
    noise(o, t, 'bandpass', f * 0.5, f * 2, 3, dur * 0.5, g, 0.004);
    noise(o, t + dur * 0.3, 'bandpass', f * 1.7, f * 0.4, 3, dur * 0.7, g * 0.8, 0.012);
    tone(o, t, 'sine', 190, 70, dur * 0.7, g * 0.6, 0.003);
  };
  const PART = [1, 2.76, 5.4, 8.93];
  const clank = (o, t, f, dur, g) => {
    for (let i = 0; i < 4; i++) tone(o, t, i ? 'sine' : 'triangle', f * PART[i] * (1 + R() * 0.004), f * PART[i], dur / (1 + i * 0.6), g / (1 + i * 0.8), 0.001);
    noise(o, t, 'highpass', 3000, 3000, 0.5, 0.02, g * 0.5, 0.001);
  };
  const wood = (o, t, f, g) => { tone(o, t, 'triangle', f * 1.5, f, 0.09, g, 0.001); tone(o, t, 'sine', f * 2.7, f * 2.6, 0.05, g * 0.5, 0.001); noise(o, t, 'bandpass', f * 4, f * 3, 2, 0.03, g * 0.6, 0.001); };
  const whoosh = (o, t, f0, f1, dur, g, q = 1.2, pk = 0.55) => noise(o, t, 'bandpass', f0, f1, q, dur, g, 0, 0, false, pk);
  const crack = (o, t, g, f = 2500) => { noise(o, t, 'highpass', f, f, 0.5, 0.05, g, 0.001); noise(o, t, 'bandpass', f * 0.4, f * 0.3, 1, 0.12, g * 0.6, 0.001); };
  const rumble = (o, t, dur, g, f = 60) => { noise(o, t, 'lowpass', f * 2.4, f * 1.2, 0.7, dur, g * 1.4, 0, 0, true, 0.25); tone(o, t, 'sine', f, f * 0.6, dur, g * 0.7, dur * 0.15); };
  const zapS = (o, t, dur, g) => {
    fm(o, t, 1900, 240, 0.37, 2.2, 0.3, dur, g * 0.5, 0.001);
    noise(o, t, 'highpass', 3500, 2000, 0.5, dur * 0.6, g * 0.6, 0.001);
    const b = filt(o, 'highpass', 900); const s = tone(drive(b, 6, 0.5), t, 'sawtooth', 110, 84, dur, g * 0.5, 0.001, dur * 0.4); s.detune.value = R() * 60;
  };
  const fireS = (o, t, dur, g) => {
    noise(o, t, 'lowpass', 450, 1400, 0.6, dur, g, 0, 0, false, 0.2);
    noise(o, t, 'bandpass', 2600, 1800, 0.7, dur, g * 0.25, 0, 0, false, 0.15);
    tone(o, t, 'sine', 90, 45, Math.min(0.5, dur), g * 0.8, 0.01);
  };
  const crackle = (o, t, n, span, g) => { for (let i = 0; i < n; i++) noise(o, t + R() * span, 'highpass', 2500 + R() * 3000, 2000, 0.5, 0.012 + R() * 0.02, g * (0.4 + R() * 0.6), 0.001); };
  const bell = (o, t, f, dur, g) => { fm(o, t, f, f, 1.41, 2.2, 0.1, dur, g, 0.002); fm(o, t, f * 2.01, f * 2.01, 2.7, 1, 0, dur * 0.5, g * 0.4, 0.002); };
  const horn = (o, t, f, dur, g) => {
    const lp = filt(o, 'lowpass', f * 1.2, 1.2), v = ctx.createGain();
    lp.frequency.setValueAtTime(f * 1.2, t); lp.frequency.linearRampToValueAtTime(f * 4.6, t + 0.14); lp.frequency.linearRampToValueAtTime(f * 2.8, t + dur);
    v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(g, t + 0.09); v.gain.setValueAtTime(g, t + Math.max(0.1, dur - 0.28)); v.gain.linearRampToValueAtTime(0, t + dur);
    v.connect(lp);
    for (let i = 0; i < 3; i++) {
      const s = ctx.createOscillator(); s.type = 'sawtooth';
      const ff = i === 2 ? f / 2 : f * (i ? 1.006 : 0.994);
      s.frequency.setValueAtTime(ff * 0.93, t); s.frequency.exponentialRampToValueAtTime(ff, t + 0.12);
      const sg = ctx.createGain(); sg.gain.value = i === 2 ? 0.5 : 0.6; s.connect(sg); sg.connect(v); s.start(t); s.stop(t + dur + 0.02);
    }
  };
  const drum = (o, t, f, g) => { tone(o, t, 'sine', f * 1.9, f, 0.38, g, 0.002); noise(o, t, 'bandpass', f * 3.2, f * 2.4, 1, 0.07, g * 0.7, 0.001); noise(o, t, 'lowpass', 260, 120, 0.7, 0.22, g * 0.7, 0.002, 0, true); };
  const chainS = (o, t, n, g, gap = 0.05) => { for (let i = 0; i < n; i++) clank(o, t + i * gap + R() * 0.02, 1700 + R() * 1500, 0.07, g * (0.5 + R() * 0.5)); };
  const bones = (o, t, n, g, gap = 0.045) => { for (let i = 0; i < n; i++) wood(o, t + i * gap + R() * 0.02, 480 + R() * 900, g * (0.5 + R() * 0.5)); };
  const creak = (o, t, f0, f1, dur, g, fr = 1100) => {
    const b = filt(o, 'bandpass', fr, 5), b2 = filt(o, 'bandpass', fr * 1.73, 6), d = ctx.createWaveShaper(); d.curve = curve(5); d.connect(b); d.connect(b2);
    const s = tone(d, t, 'sawtooth', f0, f1, dur, g * 2.2, dur * 0.2, dur * 0.4);
    const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 6 + R() * 5; lg.gain.value = f0 * 0.3; l.connect(lg); lg.connect(s.frequency); l.start(t); l.stop(t + dur + 0.02);
  };
  const flap = (o, t, n, g, gap = 0.085) => { for (let i = 0; i < n; i++) noise(o, t + i * gap * (0.8 + R() * 0.4), 'lowpass', 800, 240, 0.8, 0.075, g * (0.6 + R() * 0.4), 0.01); };
  const coin = (o, t, g, f = 2100) => { fm(o, t, f, f, 3.53, 1.2, 0.05, 0.22, g, 0.001); fm(o, t + 0.035, f * 1.34, f * 1.34, 3.53, 1, 0.05, 0.3, g * 0.8, 0.001); };
  const blub = (o, t, f, g) => tone(o, t, 'sine', f, f * 2.1, 0.07, g, 0.008);
  const blubs = (o, t, n, span, f, g) => { for (let i = 0; i < n; i++) blub(o, t + R() * span, f * (0.7 + R() * 0.8), g * (0.5 + R() * 0.5)); };
  const gush = (o, t, dur, g) => { noise(o, t, 'lowpass', 1100, 300, 0.8, dur, g, 0, 0, false, 0.12); squelch(o, t, Math.min(0.4, dur), g * 0.8, 700); blubs(o, t + 0.05, 5, dur * 0.7, 140, g * 0.5); };
  const rasp = (o, t, f, q, rate, dur, g) => {
    const am = ctx.createGain(); am.gain.value = 0.5; am.connect(o);
    const l = ctx.createOscillator(), lg = ctx.createGain(); l.type = 'square'; l.frequency.value = rate; lg.gain.value = 0.5; l.connect(lg); lg.connect(am.gain); l.start(t); l.stop(t + dur + 0.02);
    noise(am, t, 'bandpass', f, f * 0.8, q, dur, g * 2, dur * 0.15, dur * 0.5);
  };
  const buzz = (o, t, f, dur, g) => {
    const b = filt(o, 'bandpass', 1900, 1.4);
    const s = tone(b, t, 'sawtooth', f, f * 0.92, dur, g * 2, dur * 0.25, dur * 0.4);
    const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 27 + R() * 8; lg.gain.value = f * 0.09; l.connect(lg); lg.connect(s.frequency); l.start(t); l.stop(t + dur + 0.02);
  };
  const blast = (o, t, g, size = 1) => { thump(o, t, 55 / size, 0.5 * size, g); noise(o, t, 'lowpass', 2600, 180, 0.5, 0.7 * size, g * 0.8, 0.003); crack(o, t, g * 0.5, 1800); };
  const debris = (o, t, n, span, g, f = 900) => { for (let i = 0; i < n; i++) noise(o, t + R() * span, 'bandpass', f * (0.6 + R()), f * 0.5, 2, 0.04 + R() * 0.05, g * (0.4 + R() * 0.6), 0.002); };
  const caw = (o, t, g) => vox(o, t, { f: [520 + R() * 80, 600, 380], v: ['a', 'ae'], d: 0.19, size: 1.3, rough: 0.9, rhz: 75, g, dist: 4, jit: 0.04 });
  const laugh = (o, t, n, f, gap, g, size = 0.9, rough = 0.4) => { for (let i = 0; i < n; i++) vox(o, t + i * gap, { f: [f * (1 - i * 0.05) * 1.12, f * (1 - i * 0.05)], v: ['a'], d: gap * 0.72, size, rough, rhz: 44, breath: 0.7, g, a: 0.012 }); };
  const beat = (o, t, g) => { tone(o, t, 'sine', 78, 42, 0.16, g, 0.004); tone(o, t + 0.17, 'sine', 62, 36, 0.2, g * 0.75, 0.004); noise(o, t, 'lowpass', 160, 80, 0.7, 0.1, g * 0.5, 0.003, 0, true); };

  // ------------------------------------------------------------------ the sounds
  // D(name, category, priority 1..9, minimum seconds between plays, fn(out, t) -> seconds, duck amount, duck seconds)
  const D = (name, cat, pri, min, fn, duck = 0, duckDur = 0) => { SFX[name] = { name, cat, pri, min, fn, duck, duckDur, last: -9 }; };

  // ---- deploy barks: one per card
  D('d_scabs', 'vox', 5, 0.1, (o, t) => { for (let i = 0; i < 4; i++) vox(o, t + i * 0.075 + R() * 0.03, { f: [250 + R() * 60, 350, 230], v: ['a', 'e'], d: 0.17, size: 1.18, rough: 0.5, rhz: 55, g: 0.4 }); clank(o, t + 0.06, 2300, 0.12, 0.1); return 0.6; });
  D('d_hound', 'vox', 5, 0.1, (o, t) => {
    vox(o, t, { f: [95, 135, 85], v: ['o', 'a', 'uh'], d: 0.2, size: 0.8, rough: 0.8, rhz: 31, breath: 0.3, g: 0.6, dist: 3 });
    vox(o, t + 0.26, { f: [105, 150, 80], v: ['o', 'a', 'uh'], d: 0.3, size: 0.8, rough: 0.8, rhz: 31, breath: 0.3, g: 0.7, dist: 3 });
    fireS(o, t + 0.2, 0.5, 0.25); return 0.8;
  });
  D('d_corpselight', 'vox', 5, 0.1, (o, t) => { clank(o, t, 880, 0.5, 0.22); clank(o, t + 0.3, 830, 0.4, 0.12); vox(filt(o, 'bandpass', 1900, 1.6), t + 0.08, { f: [620, 900, 720, 500], v: ['e', 'i', 'a'], d: 0.85, size: 1.15, vib: 7, jit: 0.05, breath: 0.4, g: 0.6 }); return 1.1; });
  D('d_coffin', 'vox', 5, 0.1, (o, t) => { thump(o, t, 80, 0.3, 0.7); wood(o, t, 140, 0.6); creak(o, t + 0.04, 60, 95, 0.28, 0.2); vox(o, t + 0.14, { f: [108, 126, 80], v: ['uh', 'o'], d: 0.3, size: 0.82, rough: 0.4, g: 0.55 }); return 0.7; });
  D('d_splinter', 'vox', 5, 0.1, (o, t) => {
    creak(o, t, 70, 150, 0.24, 0.22, 1500); tone(o, t + 0.26, 'triangle', 230, 190, 0.22, 0.35, 0.001); noise(o, t + 0.26, 'highpass', 4000, 2500, 0.5, 0.05, 0.25, 0.001);
    vox(o, t + 0.4, { f: [195, 175], v: ['e'], d: 0.1, size: 0.95, breath: 0.6, g: 0.4 }); vox(o, t + 0.53, { f: [180, 160], v: ['e'], d: 0.12, size: 0.95, breath: 0.6, g: 0.4 }); return 0.8;
  });
  D('d_crows', 'vox', 5, 0.1, (o, t) => { flap(o, t, 7, 0.3); for (let i = 0; i < 4; i++) caw(o, t + 0.05 + i * 0.15 + R() * 0.05, 0.35); return 0.9; });
  D('d_thief', 'vox', 5, 0.1, (o, t) => {
    noise(o, t, 'highpass', 5200, 7000, 0.5, 0.3, 0.2, 0.02); fm(o, t, 3100, 3300, 1.9, 0.8, 0.1, 0.4, 0.14, 0.01);
    for (let i = 0; i < 4; i++) vox(o, t + 0.26 + i * 0.095, { f: [340 - i * 14, 300 - i * 14], v: ['i'], d: 0.075, breath: 0.9, size: 1.05, g: 0.42, a: 0.01 }); return 0.75;
  });
  D('d_digger', 'vox', 5, 0.1, (o, t) => { clank(o, t, 640, 0.16, 0.28); noise(o, t, 'bandpass', 1300, 480, 1.5, 0.24, 0.4, 0.004); thump(o, t, 70, 0.2, 0.4); vox(o, t + 0.2, { f: [112, 92, 70], v: ['er', 'uh'], d: 0.36, rough: 0.6, rhz: 28, size: 0.85, g: 0.55 }); return 0.7; });
  D('d_chain', 'vox', 5, 0.1, (o, t) => { chainS(o, t, 8, 0.26); vox(o, t + 0.34, { f: [124, 100], v: ['a'], d: 0.22, size: 0.85, rough: 0.35, g: 0.55 }); return 0.7; });
  D('d_gorewheel', 'vox', 5, 0.1, (o, t) => {
    creak(o, t, 26, 74, 0.75, 0.3, 800); for (let i = 0; i < 5; i++) clank(o, t + 0.7 * (1 - Math.pow(0.72, i + 1)) * 1.3, 1500, 0.06, 0.14);
    vox(o, t + 0.1, { f: [150, 235, 310], v: ['u', 'a'], d: 0.62, rough: 0.5, rhz: 45, size: 0.95, dist: 2, g: 0.5, sus: 0.7 }); return 0.95;
  });
  D('d_drummer', 'vox', 5, 0.1, (o, t) => { drum(o, t, 70, 0.8); drum(o, t + 0.18, 96, 0.5); drum(o, t + 0.36, 66, 0.95); vox(o, t + 0.36, { f: [155, 120], v: ['a'], d: 0.2, size: 0.85, rough: 0.35, g: 0.5 }); return 0.9; });
  D('d_brothers', 'vox', 5, 0.1, (o, t) => { vox(o, t, { f: [118, 96], v: ['o'], d: 0.2, size: 0.82, rough: 0.3, g: 0.6 }); vox(o, t + 0.24, { f: [168, 140], v: ['e', 'i'], d: 0.2, size: 0.95, rough: 0.3, g: 0.55 }); clank(o, t + 0.24, 1150, 0.3, 0.16); return 0.6; });
  D('d_bloat', 'vox', 5, 0.1, (o, t) => { blubs(o, t, 7, 0.5, 95, 0.4); squelch(o, t + 0.1, 0.3, 0.15, 500); vox(o, t + 0.15, { f: [142, 112, 90], v: ['u', 'er'], d: 0.6, breath: 1.4, size: 0.9, g: 0.4, a: 0.1 }); return 0.9; });
  D('d_obsidian', 'vox', 5, 0.1, (o, t) => { bell(o, t, 520, 1.2, 0.3); bell(o, t + 0.02, 777, 0.8, 0.12); vox(o, t + 0.1, { f: [83, 80], v: ['u', 'o'], d: 0.55, size: 0.8, g: 0.55, jit: 0.01, a: 0.06 }); return 1.2; });
  D('d_hivemaw', 'vox', 6, 0.1, (o, t) => { vox(o, t, { f: [70, 96, 60], v: ['o', 'a', 'uh'], d: 0.95, size: 0.62, rough: 0.9, rhz: 24, breath: 0.5, dist: 4, g: 0.7, a: 0.06 }); buzz(o, t + 0.3, 215, 0.8, 0.14); buzz(o, t + 0.45, 244, 0.6, 0.1); return 1.2; });
  D('d_mortar', 'vox', 5, 0.1, (o, t) => { clank(o, t, 300, 0.5, 0.35); clank(o, t + 0.16, 212, 0.6, 0.35); thump(o, t + 0.16, 60, 0.25, 0.5); vox(filt(o, 'lowpass', 900), t + 0.3, { f: [76, 66, 70], v: ['er', 'uh'], d: 0.5, rough: 0.7, rhz: 22, size: 0.75, g: 0.7 }); return 0.9; });
  D('d_voidpriest', 'vox', 5, 0.1, (o, t) => {
    tone(o, t, 'sine', 55, 38, 1.1, 0.5, 0.5); whoosh(o, t, 300, 2200, 0.9, 0.12, 2, 0.9);
    vox(o, t + 0.05, { f: [98, 98], v: ['o', 'u'], d: 1.05, size: 0.85, jit: 0.008, g: 0.4, a: 0.3 }); vox(o, t + 0.05, { f: [138.6, 138.6], v: ['o', 'u'], d: 1.05, size: 0.85, jit: 0.008, g: 0.28, a: 0.4 }); return 1.2;
  });
  D('d_gallows', 'vox', 5, 0.1, (o, t) => { creak(o, t, 35, 82, 0.5, 0.3); creak(o, t + 0.36, 72, 30, 0.42, 0.25, 800); wood(o, t + 0.1, 210, 0.4); wood(o, t + 0.5, 180, 0.4); laugh(o, t + 0.5, 3, 138, 0.15, 0.4); return 1.05; });
  D('d_wyrm', 'vox', 6, 0.1, (o, t) => { zapS(o, t, 0.35, 0.35); vox(o, t + 0.08, { f: [420, 900, 520, 300], v: ['i', 'e', 'a'], d: 0.8, size: 0.9, rough: 0.7, rhz: 63, dist: 5, g: 0.4, sus: 0.6 }); rumble(o, t + 0.2, 0.8, 0.3, 55); return 1.1; });
  D('d_hulk', 'vox', 7, 0.1, (o, t) => {
    thump(o, t, 44, 0.6, 1); thump(o, t + 0.46, 40, 0.6, 0.9); creak(o, t + 0.1, 30, 56, 0.7, 0.2, 700);
    vox(o, t + 0.2, { f: [60, 82, 52], v: ['o', 'a', 'o'], d: 1.1, size: 0.55, rough: 0.8, rhz: 19, dist: 3, g: 0.8, a: 0.08 });
    vox(o, t + 0.9, { f: [300, 420], v: ['i', 'e'], d: 0.14, size: 1.1, rough: 0.4, g: 0.25 }); vox(o, t + 1.05, { f: [340, 470], v: ['i', 'a'], d: 0.16, size: 1.12, rough: 0.4, g: 0.25 }); return 1.4;
  }, 0.25, 0.6);
  D('d_surgeon', 'vox', 5, 0.1, (o, t) => { for (let i = 0; i < 3; i++) rasp(o, t + i * 0.16, 2600 + (i & 1) * 500, 4, 46, 0.13, 0.3); fm(o, t + 0.5, 1500, 1500, 2.3, 1, 0, 0.3, 0.2, 0.001); vox(o, t + 0.62, { f: [152, 132], v: ['uh'], d: 0.09, breath: 0.7, g: 0.45 }); vox(o, t + 0.74, { f: [140, 118], v: ['uh', 'er'], d: 0.13, breath: 0.7, g: 0.45 }); return 0.95; });
  D('d_geyser', 'vox', 5, 0.1, (o, t) => { rumble(o, t, 0.8, 0.6, 50); noise(o, t + 0.3, 'highpass', 2000, 5200, 0.5, 0.7, 0.3, 0, 0, false, 0.25); blubs(o, t, 6, 0.5, 120, 0.35); gush(o, t + 0.35, 0.6, 0.4); return 1.1; });
  D('d_bonepit', 'vox', 5, 0.1, (o, t) => { bones(o, t, 10, 0.32); vox(filt(o, 'bandpass', 420, 1.2), t + 0.2, { f: [92, 70], v: ['o', 'u'], d: 0.75, size: 0.7, breath: 0.7, g: 0.9, a: 0.15 }); return 1; });
  D('d_scorch', 'vox', 5, 0.1, (o, t) => { fm(o, t, 1400, 1900, 1.07, 3, 1, 0.32, 0.1, 0.05); wood(o, t, 190, 0.4); fireS(o, t + 0.2, 0.95, 0.6); noise(o, t + 0.25, 'highpass', 6000, 5000, 0.5, 0.8, 0.08, 0.1, 0.3); return 1.2; });
  // tokens (played when they appear)
  D('t_hornet', 'amb', 2, 0.25, (o, t) => { buzz(o, t, 250 + R() * 40, 0.35, 0.16); return 0.4; });
  D('t_kevin', 'vox', 3, 0.3, (o, t) => { blubs(o, t, 3, 0.15, 110, 0.4); vox(o, t + 0.08, { f: [150, 120], v: ['u', 'er'], d: 0.3, breath: 1.3, size: 0.9, g: 0.35, a: 0.06 }); return 0.45; });
  D('t_risen', 'vox', 3, 0.2, (o, t) => { bones(o, t, 4, 0.3); vox(filt(o, 'bandpass', 500, 1.2), t + 0.08, { f: [100, 82], v: ['o', 'u'], d: 0.35, size: 0.75, breath: 0.8, g: 0.8, a: 0.08 }); return 0.5; });
  D('t_hangman', 'vox', 4, 0.2, (o, t) => { creak(o, t, 40, 90, 0.4, 0.3, 900); vox(o, t + 0.2, { f: [96, 80], v: ['er', 'o'], d: 0.4, size: 0.72, rough: 0.6, rhz: 22, breath: 0.5, g: 0.5 }); return 0.7; });
  D('t_maniac', 'vox', 4, 0.2, (o, t) => { vox(o, t, { f: [310, 450, 380], v: ['i', 'a'], d: 0.22, size: 1.1, rough: 0.45, g: 0.4 }); return 0.3; });
  D('rise', 'amb', 2, 0.12, (o, t) => { squelch(o, t, 0.28, 0.3, 480); blub(o, t + 0.12, 120, 0.3); return 0.35; });

  // ---- spells
  D('s_fist', 'big', 8, 0.2, (o, t) => {
    whoosh(o, t, 2200, 180, 0.34, 0.35, 1, 0.85); const h = t + 0.32;
    thump(o, h, 38, 0.9, 1.2); tone(o, h, 'sine', 70, 27, 0.9, 0.8, 0.004); crack(o, h, 0.6, 1500); rumble(o, h, 1, 0.5, 48); debris(o, h + 0.05, 9, 0.6, 0.3); return 1.5;
  }, 0.5, 0.7);
  D('s_fist_self', 'big', 7, 0.2, (o, t) => { creak(o, t, 40, 120, 0.6, 0.3, 700); tone(o, t, 'sawtooth', 50, 110, 0.6, 0.12, 0.3); vox(o, t + 0.1, { f: [82, 128, 100], v: ['o', 'a'], d: 0.8, size: 0.62, rough: 0.7, rhz: 24, dist: 3, g: 0.7, a: 0.2, sus: 0.6 }); thump(o, t + 0.6, 42, 0.5, 0.9); return 1.2; }, 0.3, 0.5);
  D('s_icetomb', 'big', 7, 0.2, (o, t) => {
    tone(o, t, 'sine', 130, 55, 0.5, 0.7, 0.004); noise(o, t, 'highpass', 3000, 8000, 0.5, 0.6, 0.2, 0, 0, false, 0.2);
    for (let i = 0; i < 4; i++) crack(o, t + i * 0.07 + R() * 0.04, 0.4, 3200); for (let i = 0; i < 5; i++) fm(o, t + 0.05 + R() * 0.3, 1700 + R() * 1900, 1700, 2.31, 1.5, 0, 0.35, 0.09, 0.001); return 1;
  }, 0.35, 0.5);
  D('s_hellfire', 'big', 7, 0.2, (o, t) => { tone(o, t, 'sine', 115, 38, 0.55, 0.9, 0.006); fireS(o, t, 1.7, 0.7); crackle(o, t + 0.1, 14, 1.3, 0.18); return 1.8; }, 0.35, 0.5);
  D('s_frenzy', 'big', 7, 0.2, (o, t) => { gush(o, t, 0.7, 0.6); blubs(o, t, 6, 0.6, 80, 0.4); for (let i = 0; i < 4; i++) beat(o, t + 0.25 + i * (0.26 - i * 0.03), 0.4); vox(o, t + 0.3, { f: [170, 260, 210], v: ['ae', 'a'], d: 0.5, rough: 0.9, rhz: 52, size: 0.9, dist: 4, g: 0.3 }); return 1.3; }, 0.3, 0.4);
  D('s_possess', 'big', 7, 0.2, (o, t) => {
    vox(o, t, { f: [210, 140], v: ['i', 'u'], d: 0.95, breath: 2.2, size: 0.95, g: 0.3, a: 0.6, sus: 0.1 }); vox(o, t + 0.04, { f: [318, 205], v: ['e', 'o'], d: 0.95, breath: 2.2, size: 0.9, g: 0.22, a: 0.6, sus: 0.1 });
    fm(o, t + 0.15, 660, 330, 1.5, 2, 0.2, 1.1, 0.25, 0.2); tone(o, t + 0.6, 'sine', 62, 40, 0.7, 0.6, 0.02); return 1.4;
  }, 0.35, 0.5);
  D('s_wings', 'big', 7, 0.2, (o, t) => { flap(o, t, 13, 0.5, 0.06); whoosh(o, t, 500, 1500, 0.8, 0.25, 0.8); for (let i = 0; i < 3; i++) caw(o, t + 0.1 + i * 0.2 + R() * 0.06, 0.25); return 1; }, 0.3, 0.4);
  D('empower', 'big', 6, 0.2, (o, t) => { fm(o, t, 147, 294, 1.5, 1.5, 0.3, 0.6, 0.3, 0.1, 0.2); fm(o, t + 0.12, 220, 440, 1.5, 1, 0.2, 0.6, 0.2, 0.1, 0.2); thump(o, t + 0.5, 60, 0.3, 0.5); return 0.9; });

  // ---- wraths: each giant's voice and catastrophe
  D('w_vulkar', 'big', 9, 0.5, (o, t) => {
    vox(o, t, { f: [72, 112, 64], v: ['o', 'a', 'o'], d: 1.3, size: 0.5, rough: 0.9, rhz: 21, dist: 5, g: 0.8, a: 0.08, sus: 0.6 }); rumble(o, t, 2.6, 0.7, 44);
    for (let i = 0; i < 5; i++) blast(o, t + 0.5 + i * 0.4 + R() * 0.12, 0.7, 1.1); fireS(o, t + 0.5, 2.2, 0.35); return 3;
  }, 0.7, 2.2);
  D('w_thalgrim', 'big', 9, 0.5, (o, t) => {
    vox(o, t, { f: [66, 84, 58], v: ['u', 'o', 'u'], d: 1.3, size: 0.52, rough: 0.9, rhz: 11, breath: 0.6, dist: 3, g: 0.8, a: 0.1, sus: 0.6 }); blubs(o, t, 10, 1.2, 90, 0.3);
    noise(o, t + 0.2, 'lowpass', 260, 2000, 0.6, 2.4, 0.8, 0, 0, false, 0.8); noise(o, t + 1.4, 'bandpass', 2400, 3600, 0.7, 1.3, 0.3, 0, 0, false, 0.75); thump(o, t + 2.3, 40, 0.7, 0.9); gush(o, t + 2.3, 0.7, 0.5); return 3.1;
  }, 0.7, 2.4);
  D('w_rotwald', 'big', 9, 0.5, (o, t) => {
    vox(o, t, { f: [78, 64, 56], v: ['er', 'o', 'u'], d: 1.4, size: 0.55, rough: 0.7, rhz: 16, breath: 1, g: 0.7, a: 0.15, sus: 0.6 });
    creak(o, t, 24, 60, 1, 0.4, 600); creak(o, t + 0.7, 50, 22, 0.9, 0.35, 900);
    for (let i = 0; i < 9; i++) { const k = t + 0.5 + R() * 1.3; crack(o, k, 0.35, 1300); wood(o, k, 200 + R() * 300, 0.4); }
    for (let i = 0; i < 3; i++) { thump(o, t + 1.1 + i * 0.22, 52, 0.3, 0.8); squelch(o, t + 1.1 + i * 0.22, 0.2, 0.3); } return 2.4;
  }, 0.7, 1.9);
  D('w_ironmaw', 'big', 9, 0.5, (o, t) => {
    const lp = filt(o, 'lowpass', 1400); tone(drive(lp, 4, 0.5), t, 'sawtooth', 230, 28, 1.25, 0.5, 0.02, 0.9);
    let k = 0; for (let i = 0; i < 12; i++) { clank(o, t + k, 900 - i * 30, 0.08, 0.2); k += 0.045 + i * 0.012; }
    clank(o, t + 1.25, 132, 1.8, 0.9); thump(o, t + 1.25, 40, 0.7, 1); noise(o, t + 1.3, 'highpass', 3500, 6000, 0.5, 1.1, 0.22, 0.05, 0.2);
    vox(filt(o, 'lowpass', 1100), t + 0.1, { f: [58, 50, 44], v: ['o', 'u'], d: 1.2, size: 0.5, rough: 0.9, rhz: 30, dist: 6, g: 0.5, jit: 0.003 }); return 2.9;
  }, 0.7, 2);
  D('w_noxgar', 'big', 9, 0.5, (o, t) => {
    bell(o, t, 110, 2.6, 0.6); bell(o, t + 0.01, 164, 1.8, 0.2); tone(o, t, 'sine', 48, 36, 2.2, 0.5, 0.3); whoosh(o, t, 300, 520, 2.6, 0.2, 1.5, 0.5);
    for (const f of [98, 104, 147]) vox(o, t + 0.2, { f: [f, f * 0.97], v: ['u', 'o', 'u'], d: 2.4, size: 0.8, breath: 0.8, jit: 0.006, vib: 5, g: 0.24, a: 0.9, sus: 0.1 }); return 3;
  }, 0.7, 2.4);
  D('w_skarn', 'big', 9, 0.5, (o, t) => {
    crack(o, t, 1, 2800); zapS(o, t, 0.5, 0.6); thump(o, t + 0.02, 46, 0.8, 1);
    noise(o, t + 0.05, 'lowpass', 600, 90, 0.6, 2.6, 0.9, 0.02, 0.2, true); rumble(o, t + 0.6, 1.8, 0.5, 50); zapS(o, t + 0.8, 0.25, 0.3);
    laugh(o, t + 0.5, 6, 330, 0.14, 0.3, 0.85, 0.7); return 3;
  }, 0.7, 2.2);

  // ---- giant hand attacks
  D('h_vulkar', 'hit', 3, 0.15, (o, t) => { tone(o, t, 'sine', 170, 70, 0.26, 0.5, 0.01); noise(o, t, 'lowpass', 500, 1300, 0.7, 0.3, 0.3, 0, 0, false, 0.4); noise(o, t + 0.08, 'highpass', 5000, 4000, 0.5, 0.25, 0.08, 0.02); return 0.4; });
  D('h_thalgrim', 'hit', 3, 0.15, (o, t) => { noise(o, t, 'bandpass', 800, 2700, 1.5, 0.2, 0.45, 0.01); blub(o, t, 150, 0.4); blub(o, t + 0.06, 210, 0.25); return 0.3; });
  D('h_rotwald', 'hit', 3, 0.15, (o, t) => { whoosh(o, t, 500, 4200, 0.14, 0.3, 2, 0.9); crack(o, t + 0.13, 0.5, 3000); creak(o, t, 60, 110, 0.12, 0.1, 1300); return 0.3; });
  D('h_ironmaw', 'hit', 2, 0.1, (o, t) => { clank(o, t, 1800 + R() * 300, 0.05, 0.3); tone(o, t, 'sine', 220, 90, 0.06, 0.5, 0.001); noise(o, t, 'bandpass', 1200, 800, 1, 0.04, 0.3, 0.001); return 0.12; });
  D('h_noxgar', 'hit', 3, 0.15, (o, t) => { const s = tone(o, t, 'sine', 520, 170, 0.4, 0.3, 0.15); s.detune.value = -20; tone(o, t, 'sine', 780, 262, 0.4, 0.12, 0.2); noise(o, t, 'bandpass', 900, 400, 3, 0.4, 0.2, 0, 0, false, 0.7); return 0.45; });
  // ---- fighters' shots
  D('sh_corpselight', 'hit', 2, 0.12, (o, t) => { fm(o, t, 700, 1150, 1.01, 2, 0.5, 0.22, 0.2, 0.03); whoosh(o, t, 900, 2000, 0.2, 0.15); return 0.25; });
  D('sh_splinter', 'hit', 3, 0.1, (o, t) => { tone(o, t, 'triangle', 240, 180, 0.16, 0.4, 0.001); whoosh(o, t + 0.01, 2500, 5500, 0.14, 0.2, 2, 0.3); wood(o, t, 900, 0.2); return 0.2; });
  D('sh_chain', 'hit', 3, 0.15, (o, t) => { chainS(o, t, 5, 0.22, 0.04); whoosh(o, t, 600, 1600, 0.22, 0.2); return 0.3; });
  D('sh_bolt', 'hit', 2, 0.1, (o, t) => { wood(o, t, 520, 0.4); tone(o, t, 'triangle', 320, 210, 0.09, 0.3, 0.001); whoosh(o, t + 0.01, 3000, 5000, 0.1, 0.12, 2, 0.3); return 0.15; });
  D('sh_bloat', 'hit', 2, 0.2, (o, t) => { blub(o, t, 100, 0.5); squelch(o, t, 0.18, 0.2, 500); return 0.2; });
  D('sh_mortar', 'hit', 5, 0.2, (o, t) => { thump(o, t, 52, 0.4, 0.9); noise(o, t, 'lowpass', 1800, 300, 0.6, 0.3, 0.5, 0.002); clank(o, t + 0.02, 400, 0.25, 0.2); return 0.5; });
  D('sh_void', 'hit', 3, 0.2, (o, t) => { tone(o, t, 'sine', 95, 48, 0.3, 0.5, 0.05); fm(o, t, 300, 140, 0.71, 3, 0.5, 0.3, 0.2, 0.1); return 0.35; });
  D('sh_surgeon', 'hit', 2, 0.2, (o, t) => { whoosh(o, t, 700, 1900, 0.2, 0.25); fm(o, t + 0.03, 1700, 1700, 2.3, 0.8, 0, 0.15, 0.1, 0.001); return 0.25; });
  D('sh_bonepit', 'hit', 2, 0.2, (o, t) => { whoosh(o, t, 350, 800, 0.22, 0.3, 4); wood(o, t, 600, 0.3); return 0.25; });
  D('sh_any', 'hit', 1, 0.12, (o, t) => { whoosh(o, t, 900, 2400, 0.13, 0.2); return 0.15; });

  // ---- hits by material
  D('hit_flesh', 'hit', 3, 0.06, (o, t) => { tone(o, t, 'sine', 150, 60, 0.1, 0.6, 0.002); noise(o, t, 'lowpass', 1500, 400, 0.8, 0.07, 0.5, 0.002); squelch(o, t + 0.01, 0.1, 0.25, 800 + R() * 500); return 0.14; });
  D('hit_wood', 'hit', 3, 0.06, (o, t) => { wood(o, t, 190 + R() * 60, 0.7); tone(o, t, 'sine', 120, 70, 0.08, 0.4, 0.002); return 0.12; });
  D('hit_metal', 'hit', 3, 0.06, (o, t) => { clank(o, t, 760 + R() * 300, 0.22, 0.4); noise(o, t, 'bandpass', 3000, 2000, 1, 0.03, 0.3, 0.001); tone(o, t, 'sine', 160, 80, 0.06, 0.3, 0.002); return 0.25; });
  D('hit_bone', 'hit', 3, 0.06, (o, t) => { wood(o, t, 620 + R() * 300, 0.6); crack(o, t, 0.25, 2200); return 0.12; });
  D('hit_stone', 'hit', 3, 0.06, (o, t) => { tone(o, t, 'sine', 110, 52, 0.09, 0.5, 0.001); crack(o, t, 0.32, 3400); noise(o, t, 'bandpass', 1100, 600, 1.2, 0.05, 0.4, 0.001); debris(o, t + 0.03, 4, 0.14, 0.24, 1700); return 0.22; });
  D('hit_hand', 'hit', 4, 0.08, (o, t) => { thump(o, t, 62, 0.2, 0.8); noise(o, t, 'bandpass', 800, 400, 1, 0.07, 0.4, 0.002); squelch(o, t + 0.02, 0.12, 0.15, 600); return 0.25; });
  D('hit_heart', 'hit', 5, 0.08, (o, t) => { thump(o, t, 50, 0.28, 0.9); squelch(o, t, 0.2, 0.35, 550); return 0.32; });
  D('hit_soft', 'hit', 1, 0.08, (o, t) => { noise(o, t, 'lowpass', 1800, 600, 0.8, 0.05, 0.4, 0.002); tone(o, t, 'sine', 300, 150, 0.05, 0.3, 0.002); return 0.07; });
  D('sizzle', 'amb', 1, 0.4, (o, t) => { noise(o, t, 'highpass', 4500, 3000, 0.5, 0.22, 0.2, 0.02); crackle(o, t, 3, 0.15, 0.2); return 0.25; });
  D('link', 'hit', 1, 0.15, (o, t) => { clank(o, t, 2100 + R() * 600, 0.06, 0.25); return 0.08; });
  D('block', 'hit', 5, 0.06, (o, t) => { wood(o, t, 150, 0.8); clank(o, t, 700, 0.1, 0.2); thump(o, t, 70, 0.15, 0.5); return 0.2; });
  D('lidbreak', 'hit', 6, 0.1, (o, t) => { wood(o, t, 130, 0.9); crack(o, t, 0.6, 1500); for (let i = 0; i < 6; i++) wood(o, t + 0.03 + R() * 0.25, 250 + R() * 500, 0.35); return 0.4; });
  D('chop', 'hit', 4, 0.08, (o, t) => { wood(o, t, 260 + R() * 40, 0.8); crack(o, t, 0.35, 1500); creak(o, t + 0.04, 80, 50, 0.14, 0.12, 900); return 0.22; });
  D('swing', 'amb', 1, 0.14, (o, t) => { whoosh(o, t, 300, 900, 0.18, 0.4, 1.5, 0.7); return 0.2; });
  D('swing_hand', 'amb', 2, 0.2, (o, t) => { whoosh(o, t, 120, 500, 0.3, 0.6, 1.2, 0.7); return 0.32; });

  // ---- blasts
  D('b_wheel', 'hit', 6, 0.1, (o, t) => { thump(o, t, 55, 0.4, 1); clank(o, t, 420, 0.4, 0.4); noise(o, t, 'bandpass', 1500, 500, 1, 0.2, 0.5, 0.002); debris(o, t + 0.03, 4, 0.2, 0.25); return 0.5; }, 0.15, 0.2);
  D('b_crow', 'hit', 3, 0.1, (o, t) => { tone(o, t, 'sine', 220, 80, 0.1, 0.5, 0.002); squelch(o, t, 0.16, 0.4, 1100); flap(o, t + 0.03, 2, 0.2); vox(o, t, { f: [560, 300], v: ['a'], d: 0.07, size: 1.3, rough: 0.9, rhz: 80, g: 0.2 }); return 0.25; });
  D('b_blood', 'hit', 4, 0.12, (o, t) => { crack(o, t, 0.35, 4200); for (let i = 0; i < 4; i++) fm(o, t + R() * 0.06, 2300 + R() * 1800, 2000, 2.3, 1, 0, 0.12, 0.07, 0.001); gush(o, t + 0.01, 0.35, 0.45); return 0.42; });
  D('b_vulkar', 'hit', 4, 0.12, (o, t) => { thump(o, t, 60, 0.3, 0.7); noise(o, t, 'lowpass', 1400, 300, 0.7, 0.3, 0.4, 0.003); noise(o, t + 0.03, 'highpass', 4500, 3500, 0.5, 0.35, 0.12, 0.02); return 0.42; });
  D('b_mortar', 'hit', 6, 0.12, (o, t) => { blast(o, t, 0.9, 1.15); debris(o, t + 0.08, 6, 0.4, 0.2); return 0.9; }, 0.25, 0.3);
  D('b_voidpriest', 'hit', 4, 0.12, (o, t) => { noise(o, t, 'bandpass', 300, 2400, 3, 0.16, 0.4, 0, 0, false, 0.95); tone(o, t + 0.15, 'sine', 120, 40, 0.3, 0.8, 0.002); fm(o, t + 0.15, 420, 180, 0.71, 4, 0, 0.3, 0.2, 0.002); return 0.5; });
  D('b_bonepit', 'hit', 3, 0.12, (o, t) => { wood(o, t, 420, 0.7); crack(o, t, 0.3, 2000); bones(o, t + 0.03, 3, 0.3); return 0.22; });
  D('b_kevin', 'hit', 5, 0.1, (o, t) => { crack(o, t, 0.7, 1200); tone(filt(o, 'lowpass', 500), t, 'sawtooth', 84, 38, 0.3, 0.7, 0.002, 0.1); squelch(o, t + 0.02, 0.3, 0.5, 700); gush(o, t + 0.05, 0.4, 0.3); return 0.5; });
  D('b_topple', 'big', 7, 0.2, (o, t) => { creak(o, t, 90, 28, 0.4, 0.4, 900); const h = t + 0.3; thump(o, h, 42, 0.6, 1.1); crack(o, h, 0.6, 1400); for (let i = 0; i < 9; i++) wood(o, h + R() * 0.5, 160 + R() * 380, 0.45); squelch(o, h, 0.3, 0.35); return 1; }, 0.35, 0.5);
  D('b_ice', 'hit', 6, 0.12, (o, t) => { crack(o, t, 0.8, 3200); thump(o, t, 70, 0.3, 0.7); for (let i = 0; i < 10; i++) fm(o, t + R() * 0.35, 1800 + R() * 2600, 1800, 2.31, 1.2, 0, 0.18, 0.08, 0.001); return 0.6; }, 0.2, 0.3);
  D('b_slam', 'hit', 5, 0.1, (o, t) => { thump(o, t, 50, 0.45, 1); noise(o, t, 'bandpass', 900, 300, 0.8, 0.2, 0.5, 0.002); debris(o, t + 0.04, 4, 0.25, 0.2); return 0.5; });
  D('b_dig', 'hit', 6, 0.1, (o, t) => { thump(o, t, 48, 0.5, 1); noise(o, t, 'bandpass', 700, 1800, 0.8, 0.35, 0.6, 0.004); debris(o, t + 0.05, 8, 0.5, 0.3, 700); vox(o, t + 0.05, { f: [130, 160, 100], v: ['a', 'er'], d: 0.3, rough: 0.6, rhz: 28, size: 0.85, g: 0.35 }); return 0.7; }, 0.2, 0.3);
  D('b_drum', 'hit', 6, 0.2, (o, t) => { drum(o, t, 52, 1.1); tone(o, t, 'sine', 100, 34, 0.6, 0.7, 0.003); whoosh(o, t + 0.02, 200, 900, 0.4, 0.3, 0.8, 0.2); return 0.7; }, 0.2, 0.3);
  D('b_heart', 'hit', 5, 0.2, (o, t) => { beat(o, t, 0.9); whoosh(o, t + 0.02, 150, 600, 0.35, 0.3, 0.8, 0.25); squelch(o, t + 0.02, 0.2, 0.2, 500); return 0.5; });
  D('b_geyser', 'hit', 4, 0.2, (o, t) => { thump(o, t, 60, 0.3, 0.7); noise(o, t, 'highpass', 1800, 4800, 0.5, 0.5, 0.25, 0, 0, false, 0.15); gush(o, t + 0.02, 0.5, 0.45); return 0.6; });
  D('b_lava', 'big', 5, 0.14, (o, t) => { blast(o, t, 0.8, 1); noise(o, t + 0.05, 'highpass', 4500, 3500, 0.5, 0.4, 0.1, 0.02); return 0.75; });
  D('b_star', 'big', 8, 0.3, (o, t) => { thump(o, t, 36, 1, 1.2); crack(o, t, 0.9, 1600); noise(o, t, 'lowpass', 3000, 150, 0.5, 1.1, 0.8, 0.003); rumble(o, t + 0.1, 1.4, 0.5, 45); fireS(o, t + 0.1, 1.2, 0.3); debris(o, t + 0.1, 10, 0.8, 0.25); return 1.7; }, 0.5, 0.8);
  D('b_any', 'hit', 3, 0.1, (o, t) => { thump(o, t, 65, 0.3, 0.7); noise(o, t, 'lowpass', 1600, 300, 0.7, 0.25, 0.4, 0.003); return 0.35; });

  // ---- the rest of the fight
  D('zap', 'hit', 4, 0.09, (o, t) => { zapS(o, t, 0.2 + R() * 0.08, 0.5); return 0.3; });
  D('bolt', 'hit', 5, 0.15, (o, t) => { crack(o, t, 0.7, 2800); zapS(o, t, 0.22, 0.4); thump(o, t + 0.01, 60, 0.3, 0.6); return 0.4; });
  D('reflect', 'hit', 4, 0.1, (o, t) => { fm(o, t, 2600, 2600, 1.5, 1.2, 0, 0.3, 0.25, 0.001); fm(o, t, 3470, 3470, 1.5, 1, 0, 0.2, 0.12, 0.001); whoosh(o, t + 0.02, 5000, 2000, 0.14, 0.12, 2, 0.2); return 0.32; });
  D('shard', 'hit', 2, 0.09, (o, t) => { crack(o, t, 0.35, 1900); wood(o, t, 900 + R() * 400, 0.4); return 0.12; });
  D('heal', 'amb', 2, 0.35, (o, t) => { tone(o, t, 'sine', 330, 334, 0.4, 0.2, 0.15); tone(o, t, 'sine', 495, 499, 0.4, 0.12, 0.2); blub(o, t + 0.05, 260, 0.15); return 0.42; });
  D('skin', 'vox', 6, 0.2, (o, t) => { rasp(o, t, 1500, 2, 34, 0.45, 0.4); squelch(o, t + 0.1, 0.4, 0.45, 700); for (let i = 0; i < 3; i++) vox(o, t + 0.5 + i * 0.1, { f: [330 - i * 12, 295], v: ['i'], d: 0.08, breath: 0.9, size: 1.05, g: 0.4, a: 0.01 }); return 0.85; });
  D('second', 'vox', 6, 0.2, (o, t) => { vox(o, t, { f: [90, 190], v: ['u', 'a'], d: 0.6, breath: 1.8, size: 0.85, rough: 0.5, rhz: 20, g: 0.5, a: 0.4, sus: 0.1 }); bell(o, t + 0.1, 196, 1, 0.3); bell(o, t + 0.1, 208, 0.9, 0.2); return 1.1; });
  D('rage', 'vox', 6, 0.2, (o, t) => { vox(o, t, { f: [120, 210, 180], v: ['a', 'ae', 'a'], d: 0.75, size: 0.8, rough: 0.9, rhz: 34, dist: 5, g: 0.7, sus: 0.65 }); thump(o, t, 60, 0.3, 0.6); return 0.85; });
  D('lunge', 'hit', 4, 0.15, (o, t) => { whoosh(o, t, 400, 1800, 0.4, 0.4, 0.8, 0.4); fireS(o, t, 0.5, 0.4); vox(o, t, { f: [110, 170, 120], v: ['a', 'uh'], d: 0.3, size: 0.8, rough: 0.9, rhz: 33, dist: 3, g: 0.4 }); return 0.55; });
  D('dig', 'hit', 4, 0.15, (o, t) => { for (let i = 0; i < 3; i++) { rasp(o, t + i * 0.16, 900 - i * 150, 1.2, 30, 0.14, 0.35); thump(o, t + i * 0.16, 70, 0.12, 0.3); } return 0.5; });
  D('tunnel', 'hit', 3, 0.2, (o, t) => { whoosh(o, t, 250, 600, 0.4, 0.6, 5, 0.5); tone(o, t, 'sine', 140, 70, 0.35, 0.3, 0.1); return 0.42; });
  D('grab', 'big', 6, 0.2, (o, t) => { squelch(o, t, 0.25, 0.5, 600); beat(o, t + 0.05, 0.7); bell(o, t + 0.25, 294, 0.6, 0.25); bell(o, t + 0.38, 440, 0.8, 0.25); return 1.1; });
  D('flip', 'amb', 1, 0.14, (o, t) => { tone(o, t, 'sine', 330, 170, 0.045, 0.3, 0.002); noise(o, t, 'bandpass', 900, 500, 1.5, 0.035, 0.25, 0.002); return 0.06; });
  D('beat', 'amb', 4, 0.3, (o, t) => { beat(o, t, 0.9); return 0.4; });

  // ---- deaths
  const rattle = (o, t, f, d, size, g) => vox(o, t, { f: [f * 1.25, f, f * 0.6], v: [R() < 0.5 ? 'a' : 'e', 'uh', 'er'], d, size, rough: 0.9, rhz: 13 + R() * 6, breath: 1, g, sus: 0.25 });
  D('die_s', 'vox', 3, 0.07, (o, t) => { squelch(o, t, 0.2, 0.5, 1000); tone(o, t, 'sine', 170, 70, 0.1, 0.4, 0.002); rattle(o, t, 250, 0.22, 1.15, 0.3); return 0.3; });
  D('die_m', 'vox', 4, 0.08, (o, t) => { squelch(o, t, 0.3, 0.55, 800); thump(o, t, 70, 0.2, 0.5); rattle(o, t + 0.02, 150, 0.45, 0.9, 0.4); gush(o, t + 0.08, 0.35, 0.25); return 0.55; });
  D('die_l', 'vox', 6, 0.1, (o, t) => { squelch(o, t, 0.4, 0.6, 600); thump(o, t, 50, 0.4, 0.8); rattle(o, t + 0.02, 92, 0.8, 0.62, 0.55); gush(o, t + 0.1, 0.6, 0.35); thump(o, t + 0.55, 44, 0.35, 0.7); return 1; }, 0.2, 0.3);
  D('die_bird', 'vox', 2, 0.08, (o, t) => { squelch(o, t, 0.12, 0.3, 1400); vox(o, t, { f: [600, 320], v: ['a'], d: 0.09, size: 1.3, rough: 0.9, rhz: 80, g: 0.2 }); return 0.15; });
  D('die_bug', 'amb', 1, 0.15, (o, t) => { noise(o, t, 'bandpass', 2400, 1100, 2, 0.07, 0.5, 0.002); tone(o, t, 'sine', 420, 200, 0.06, 0.3, 0.002); return 0.09; });
  D('die_struct', 'big', 6, 0.15, (o, t) => { thump(o, t, 46, 0.6, 1); creak(o, t, 80, 30, 0.5, 0.3, 800); debris(o, t, 14, 0.9, 0.4, 700); noise(o, t, 'lowpass', 900, 200, 0.6, 1, 0.5, 0.01, 0, true); return 1.2; }, 0.3, 0.4);
  D('die_hand', 'big', 9, 0.3, (o, t) => {
    crack(o, t, 0.9, 1400); wood(o, t, 170, 0.8); thump(o, t, 48, 0.5, 1); squelch(o, t, 0.5, 0.7, 600);
    gush(o, t + 0.1, 1.5, 0.6); noise(o, t + 0.15, 'bandpass', 1400, 600, 1, 1.3, 0.3, 0.05, 0.3);
    vox(o, t + 0.08, { f: [130, 190, 150, 80], v: ['a', 'ae', 'a', 'uh'], d: 1.3, size: 0.5, rough: 0.8, rhz: 23, dist: 5, g: 0.8, sus: 0.6 });
    thump(o, t + 1.15, 38, 0.6, 1); squelch(o, t + 1.15, 0.3, 0.4, 450); return 2;
  }, 0.7, 1.6);
  D('die_heart', 'big', 9, 0.5, (o, t) => {
    thump(o, t, 30, 1.5, 1.3); tone(o, t, 'sine', 90, 22, 1.6, 1, 0.004);
    for (let i = 0; i < 6; i++) { crack(o, t + R() * 0.25, 0.5, 1500 + R() * 800); wood(o, t + R() * 0.3, 300 + R() * 300, 0.5); }
    squelch(o, t, 0.6, 0.9, 500); squelch(o, t + 0.12, 0.7, 0.7, 900); gush(o, t + 0.1, 2.2, 0.7); noise(o, t, 'lowpass', 3500, 200, 0.5, 1.2, 0.9, 0.003);
    blubs(o, t + 0.5, 12, 1.6, 110, 0.3); rumble(o, t + 0.2, 2.6, 0.6, 40);
    vox(o, t + 0.15, { f: [110, 150, 90, 48], v: ['a', 'o', 'u', 'uh'], d: 2.4, size: 0.46, rough: 0.9, rhz: 15, breath: 0.6, dist: 5, g: 0.7, sus: 0.5 }); return 3.4;
  }, 0.85, 2.8);

  // ---- phases and arenas
  D('horn', 'big', 8, 0.5, (o, t) => { horn(o, t, 98, 1.1, 0.6); horn(o, t + 0.95, 146.8, 1.7, 0.7); return 2.8; }, 0.4, 2);
  D('phase1', 'big', 9, 1, (o, t) => { horn(o, t, 110, 0.5, 0.6); horn(o, t + 0.5, 110, 0.4, 0.6); horn(o, t + 0.95, 146.8, 1.5, 0.75); for (let i = 0; i < 8; i++) drum(o, t + 0.95 + i * 0.09, 60 + (i & 1) * 20, 0.3 + i * 0.07); drum(o, t + 1.7, 50, 1); return 2.7; }, 0.5, 2);
  D('phase2', 'big', 9, 1, (o, t) => {
    rumble(o, t, 3.2, 0.9, 38); horn(o, t + 0.2, 73.4, 2.4, 0.7); horn(o, t + 0.25, 77.8, 2.3, 0.3);
    for (let i = 0; i < 7; i++) crack(o, t + 0.4 + R() * 2, 0.4, 1200 + R() * 600); debris(o, t + 0.5, 12, 2.2, 0.25, 600); beat(o, t + 2.4, 1); beat(o, t + 2.85, 1); return 3.6;
  }, 0.6, 3);
  D('arena_moor', 'big', 8, 1, (o, t) => SFX.horn.fn(o, t), 0.4, 2);
  D('arena_marsh', 'big', 7, 1, (o, t) => { noise(o, t, 'lowpass', 300, 1500, 0.6, 2, 0.7, 0, 0, false, 0.7); blubs(o, t, 16, 2, 100, 0.35); gush(o, t + 1.2, 0.9, 0.5); tone(o, t, 'sine', 50, 40, 2, 0.4, 0.6); return 2.3; }, 0.35, 1.5);
  D('arena_ossuary', 'big', 7, 1, (o, t) => { whoosh(o, t, 1200, 300, 0.3, 0.2, 1, 0.8); thump(o, t + 0.28, 55, 0.4, 0.9); squelch(o, t + 0.28, 0.4, 0.6, 500); beat(o, t + 0.75, 0.8); beat(o, t + 1.3, 0.7); return 1.8; }, 0.3, 1);
  D('arena_ashfall', 'big', 7, 1, (o, t) => { tone(o, t, 'sine', 1900, 280, 1.3, 0.2, 0.5, 0.5); noise(o, t, 'bandpass', 3000, 600, 2, 1.3, 0.3, 0, 0, false, 0.9); rumble(o, t + 0.3, 1.4, 0.4, 50); return 1.7; }, 0.3, 1);

  // ---- interface
  D('click', 'ui', 5, 0.03, (o, t) => { wood(o, t, 700, 0.4); return 0.08; });
  D('back', 'ui', 5, 0.03, (o, t) => { wood(o, t, 420, 0.4); return 0.08; });
  D('toggle', 'ui', 5, 0.03, (o, t) => { wood(o, t, 560, 0.35); clank(o, t + 0.04, 1400, 0.05, 0.12); return 0.12; });
  D('select', 'ui', 5, 0.03, (o, t) => { noise(o, t, 'bandpass', 1800, 2600, 1.5, 0.07, 0.3, 0.01); wood(o, t + 0.03, 500, 0.35); return 0.12; });
  D('deny', 'ui', 6, 0.1, (o, t) => { const l = filt(o, 'lowpass', 500); tone(l, t, 'square', 110, 104, 0.09, 0.5, 0.003); tone(l, t + 0.12, 'square', 98, 92, 0.12, 0.5, 0.003); return 0.3; });
  D('noblood', 'ui', 6, 0.15, (o, t) => { tone(o, t, 'sine', 80, 46, 0.14, 0.7, 0.004); tone(o, t, 'triangle', 196, 196, 0.12, 0.3, 0.01); tone(o, t + 0.15, 'triangle', 185, 180, 0.2, 0.3, 0.01); return 0.4; });
  D('ready', 'ui', 3, 0.08, (o, t) => { blub(o, t, 300, 0.25); fm(o, t + 0.04, 880, 880, 2, 0.6, 0, 0.25, 0.14, 0.002); return 0.3; });
  D('wrathready', 'ui', 7, 0.5, (o, t) => { horn(o, t, 110, 0.9, 0.5); bell(o, t + 0.1, 220, 1.2, 0.25); thump(o, t, 50, 0.4, 0.6); return 1.4; });
  D('coin', 'ui', 4, 0.04, (o, t) => { coin(o, t, 0.3, 2000 + R() * 300); return 0.35; });
  D('coins', 'ui', 5, 0.2, (o, t) => { for (let i = 0; i < 9; i++) coin(o, t + i * 0.055 + R() * 0.02, 0.22, 1800 + R() * 900); return 0.9; });
  D('creak', 'ui', 7, 0.3, (o, t) => { creak(o, t, 38, 96, 0.7, 0.4, 900); creak(o, t + 0.6, 90, 55, 0.6, 0.35, 1250); chainS(o, t + 0.1, 3, 0.1, 0.2); return 1.3; });
  D('open', 'ui', 8, 0.3, (o, t) => { thump(o, t, 46, 0.5, 1); wood(o, t, 120, 0.9); for (let i = 0; i < 4; i++) wood(o, t + 0.04 + R() * 0.2, 200 + R() * 300, 0.3); whoosh(o, t + 0.05, 400, 1400, 0.7, 0.2, 0.8, 0.2); bell(o, t + 0.1, 146.8, 1.6, 0.3); bell(o, t + 0.12, 220, 1.4, 0.2); return 1.7; });
  D('reveal', 'ui', 6, 0.08, (o, t) => { whoosh(o, t, 1500, 4000, 0.14, 0.2, 2, 0.6); thump(o, t + 0.12, 80, 0.2, 0.6); bell(o, t + 0.12, 294, 0.7, 0.2); return 0.8; });
  D('levelup', 'ui', 8, 0.3, (o, t) => { horn(o, t, 146.8, 0.26, 0.4); horn(o, t + 0.22, 220, 0.26, 0.4); horn(o, t + 0.44, 293.7, 0.9, 0.5); clank(o, t + 0.44, 520, 0.9, 0.3); drum(o, t + 0.44, 60, 0.8); return 1.4; });
  D('count', 'ui', 7, 0.2, (o, t) => { drum(o, t, 82, 0.8); wood(o, t, 900, 0.3); return 0.45; });
  D('go', 'ui', 8, 0.3, (o, t) => { drum(o, t, 55, 1); horn(o, t, 146.8, 1, 0.6); horn(o, t, 220, 1, 0.3); return 1.1; });
  D('trophy', 'ui', 6, 0.1, (o, t) => { bell(o, t, 392, 0.9, 0.3); coin(o, t + 0.08, 0.2); return 0.9; });
  // six taunts: cackle, roar, mocking sing-song, belch, death-rattle impression, war chant
  D('emote0', 'vox', 6, 0.4, (o, t) => { laugh(o, t, 7, 240, 0.13, 0.5, 0.92, 0.6); return 1; });
  D('emote1', 'vox', 6, 0.4, (o, t) => { vox(o, t, { f: [100, 175, 150, 90], v: ['a', 'ae', 'a'], d: 1, size: 0.66, rough: 0.9, rhz: 27, dist: 5, g: 0.8, sus: 0.6 }); return 1.1; });
  D('emote2', 'vox', 6, 0.4, (o, t) => { const n = [262, 220, 262, 220, 196]; for (let i = 0; i < 5; i++) vox(o, t + i * 0.2, { f: [n[i], n[i] * 0.97], v: ['ae', 'e'], d: 0.17, size: 1.12, rough: 0.3, jit: 0.01, g: 0.45, a: 0.015 }); return 1.1; });
  D('emote3', 'vox', 6, 0.4, (o, t) => { vox(o, t, { f: [88, 62, 74, 50], v: ['o', 'uh', 'er'], d: 0.7, size: 0.7, rough: 1, rhz: 17, breath: 0.4, dist: 4, g: 0.7, sus: 0.6 }); blubs(o, t, 4, 0.4, 70, 0.3); return 0.8; });
  D('emote4', 'vox', 6, 0.4, (o, t) => { vox(o, t, { f: [170, 120, 70], v: ['e', 'er', 'uh'], d: 0.9, size: 0.9, rough: 1, rhz: 12, breath: 1.4, g: 0.6, sus: 0.3 }); squelch(o, t + 0.75, 0.2, 0.2, 600); thump(o, t + 0.85, 70, 0.2, 0.5); return 1.1; });
  D('emote5', 'vox', 6, 0.4, (o, t) => { for (let i = 0; i < 3; i++) { for (const f of [98, 104, 147]) vox(o, t + i * 0.3, { f: [f * 1.1, f], v: ['u', 'o'], d: 0.2, size: 0.78, rough: 0.4, g: 0.3, a: 0.015 }); drum(o, t + i * 0.3, 62, 0.5); } return 1; });

  // ------------------------------------------------------------------ mixer
  function duck(amount, dur, now) {
    const a = 1 - amount;
    duckSmall.gain.cancelScheduledValues(now); duckSmall.gain.setTargetAtTime(a, now, 0.03); duckSmall.gain.setTargetAtTime(1, now + dur, 0.25);
    const m = 1 - amount * 0.75;
    musDuck.gain.cancelScheduledValues(now); musDuck.gain.setTargetAtTime(m, now, 0.04); musDuck.gain.setTargetAtTime(1, now + dur, 0.4);
  }
  function play(name, x, y, vol) {
    if (!ctx || !on.sound || (!offline && ctx.state !== 'running')) return false;
    const d = SFX[name]; if (!d) return false;
    const now = ctx.currentTime;
    if (now - d.last < d.min) return false;
    // drop finished voices, then make room: the quietest-priority, oldest voice goes, unless the newcomer matters less
    let low = -1;
    for (let i = voices.length - 1; i >= 0; i--) {
      const v = voices[i];
      if (v.end <= now) { v.g.disconnect(); voices[i] = voices[voices.length - 1]; voices.pop(); }
    }
    if (voices.length >= MAX_VOICES) {
      for (let i = 0; i < voices.length; i++) if (low < 0 || voices[i].pri < voices[low].pri || (voices[i].pri === voices[low].pri && voices[i].t0 < voices[low].t0)) low = i;
      if (voices[low].pri > d.pri) return false;
      const v = voices[low]; v.g.gain.cancelScheduledValues(now); v.g.gain.setTargetAtTime(0, now, 0.012); voices[low] = voices[voices.length - 1]; voices.pop();
    }
    d.last = now;
    const t = now + 0.006, g = ctx.createGain();
    let v = (vol === undefined ? 1 : vol) * (TRIM[name] || 1), pan = 0;
    if (d.cat !== 'ui' && x !== undefined && x !== null) {
      pan = clamp((x - 7) / 7, -1, 1) * 0.75; if (view) pan = -pan;
      if (y !== undefined && y !== null) { const far = clamp((view ? 26 - y : y) / 26, 0, 1); v *= 1 - 0.38 * far; }
    }
    g.gain.value = v;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(cats[d.cat].bus); } else g.connect(cats[d.cat].bus);
    pv = d.cat === 'ui' ? 1 : 0.95 + R() * 0.1;
    const len = d.fn(g, t);
    voices.push({ g, end: t + len + 0.25, pri: d.pri, t0: now });
    if (d.duck) duck(d.duck, d.duckDur, now);
    return true;
  }

  // ------------------------------------------------------------------ sim events
  let hb = null, hbS = null, nextBeat = 0;
  function onEvents(evs, S, viewSide) {
    if (!ctx || (!offline && ctx.state !== 'running')) return;
    view = viewSide ? 1 : 0;
    let hits = 0, heat = api.heat * 0.996;
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i];
      switch (e.k) {
        case 'play': {
          if (SFX['d_' + e.card]) { play('d_' + e.card, e.x, e.y); if (S.players[e.p] && S.players[e.p].side === view) haptic('deploy'); }
          heat += 0.05; break;
        }
        case 'spawn': if (SFX['t_' + e.card]) play('t_' + e.card, e.x, e.y); else play('rise', e.x, e.y, 0.7); break;
        case 'spell':
          play(e.card === 'fist' && e.on ? 's_fist_self' : 's_' + e.card, e.x, e.y, e.on ? 0.8 : 1);
          if (e.on && e.card !== 'fist') play('empower', e.x, e.y);
          if (e.side === view) haptic('spell'); heat += 0.15; break;
        case 'wrath': play('w_' + e.giant, e.x, e.y); haptic('wrath'); heat += 0.5; break;
        case 'hit': {
          heat += 0.006;
          if (e.kind === 'burn' || e.kind === 'fire') { play('sizzle', e.x, e.y, 0.7); break; }
          if (e.kind === 'link') { play('link', e.x, e.y); break; }
          if (e.kind === 'zap') break;
          if (hits >= 3) break;
          const m = MATERIAL[e.card] || 'flesh';
          if (play('hit_' + m, e.x, e.y, clamp(0.5 + e.dmg / 320, 0.5, 1.1))) hits++;
          if ((m === 'hand' || m === 'heart') && e.side === view && e.dmg > 60) haptic('hit');
          break;
        }
        case 'block': play(e.left > 0 ? 'block' : 'lidbreak', e.x, e.y); break;
        case 'chop': play('chop', e.x, e.y); break;
        case 'boom': play(SFX['b_' + e.kind] ? 'b_' + e.kind : 'b_any', e.x, e.y); heat += 0.04; break;
        case 'zap': { const p = e.pts && e.pts[0]; play('zap', p ? p.x : undefined, p ? p.y : undefined); break; }
        case 'shoot': play(e.card === 'hand' ? (SFX['h_' + e.giant] ? 'h_' + e.giant : 'sh_any') : SHOT[e.card] || 'sh_any', e.x, e.y); break;
        case 'reflect': play('reflect', e.x, e.y); break;
        case 'shard': play('shard', e.tx, e.ty); break;
        case 'heal': play('heal', e.x, e.y); break;
        case 'skin': play('skin', e.x, e.y); break;
        case 'rise': play('second', e.x, e.y); break;
        case 'rage': play('rage', e.x, e.y); break;
        case 'die': {
          heat += 0.1;
          if (e.card === 'hand') { play('die_hand', e.x, e.y); haptic('sever'); heat += 0.4; }
          else if (e.card === 'heart') { play('die_heart', e.x, e.y); haptic('burst'); }
          else if (e.card === 'kevin') break;
          else if (e.card === 'hornet') play('die_bug', e.x, e.y);
          else if (e.card === 'crows') play('die_bird', e.x, e.y);
          else if (e.struct) play('die_struct', e.x, e.y);
          else play(e.r < 0.38 ? 'die_s' : e.r < 0.6 ? 'die_m' : 'die_l', e.x, e.y);
          break;
        }
        case 'flip': play('flip', undefined, undefined, 0.6); break;
        case 'phase':
          play(e.n === 1 ? 'phase1' : 'phase2'); haptic('wrath');
          if (e.n === 1 && mus.want === 'battle') music('rush'); else if (e.n === 2 && (mus.want === 'battle' || mus.want === 'rush')) music('quake');
          break;
        case 'arena': play('arena_' + e.kind, e.x, e.y); break;
        case 'grab': play('grab', e.x, e.y); break;
        case 'swing': { const h = HEAVY[e.card]; if (h) play(h === 2 ? 'swing_hand' : 'swing', undefined, undefined, 0.6); break; }
        case 'lunge': play('lunge', e.x, e.y); break;
        case 'dig': play('dig', e.x, e.y); break;
        case 'tunnel': play('tunnel', e.x, e.y); break;
        case 'bolt': play('bolt', e.x, e.y); break;
      }
    }
    api.heat = heat > 1 ? 1 : heat;
    // your own heart: it starts to pound when it is hurt, and faster the closer it is to bursting
    if (hbS !== S || !hb) { hbS = S; hb = null; for (let i = 0; i < S.units.length; i++) { const u = S.units[i]; if (u.card === 'heart' && u.side === view) { hb = u; break; } } }
    if (hb && !hb.dead && hb.hp > 0) {
      let d = clamp((0.6 - hb.hp / hb.max) / 0.6, 0, 1);
      if (S.t >= 3600 && d < 0.3) d = 0.3;
      const now = ctx.currentTime;
      if (d > 0 && now >= nextBeat) { play('beat', undefined, undefined, 0.45 + 0.55 * d); nextBeat = now + 1.15 - 0.75 * d; }
    }
  }

  // ------------------------------------------------------------------ music
  // D phrygian war music. Persistent instruments (drone, a four-voice formant choir, two low brass voices, a low string
  // ostinato) are automated bar by bar; drums are sample buffers computed once. A seeded generator picks drum variations and
  // brass motifs, so it never loops exactly. Mode changes land on the next bar, with a drum roll and swell on the way up.
  const BASE = 73.42; // D2
  const hz = s => BASE * Math.pow(2, s / 12);
  const CH = {
    Dm: { c: [12, 15, 19, 24], r: 0, q: 3 }, Bb: { c: [8, 12, 15, 20], r: -4, q: 4 }, Gm: { c: [7, 10, 14, 19], r: -5, q: 3 }, Eb: { c: [8, 13, 17, 20], r: 1, q: 4 },
    A5: { c: [7, 14, 19, 26], r: -5, q: 7 }, C: { c: [10, 14, 17, 22], r: -2, q: 4 }, F: { c: [10, 15, 19, 22], r: 3, q: 4 }, D: { c: [12, 16, 19, 24], r: 0, q: 4 },
    Dx: { c: [12, 13, 19, 24], r: 0, q: 3 }, Am: { c: [7, 10, 14, 19], r: -5, q: 3 }, Dlow: { c: [0, 7, 12, 13], r: 0, q: 3 },
  };
  const MOTIF = [ // [step, length in 16ths, semitones above the chord root; 99 = the chord's third]
    [[0, 10, 12], [12, 4, 19]], [[0, 4, 12], [4, 4, 19], [8, 8, 24]], [[0, 6, 24], [6, 2, 19], [8, 8, 99]],
    [[0, 3, 12], [3, 3, 12], [6, 2, 12], [8, 8, 19]], [[0, 16, 12]], [[0, 8, 19], [8, 4, 99], [12, 4, 12]], [[0, 3, 12], [3, 3, 19], [6, 10, 24]],
  ];
  const MODES = {
    menu: { bpm: 58, lvl: 0, chords: ['Dm', 'Dm', 'Bb', 'Bb', 'Gm', 'Gm', 'Eb', 'A5'], g: { drone: 0.5, choir: 0.42, brass: 0.26, ost: 0, drums: 0.5 }, vowel: 'u',
      low: ['X..x............', 'X..x............', 'X..x........x...'], mid: null, rim: null, brassEvery: 4, ost: null },
    battle: { bpm: 84, lvl: 1, chords: ['Dm', 'Dm', 'Bb', 'C', 'Dm', 'F', 'Eb', 'A5'], g: { drone: 0.45, choir: 0.36, brass: 0.36, ost: 0, drums: 0.8 }, vowel: 'o',
      low: ['X..x..X...x.X...', 'X..x..X.....X.x.', 'X.....X..x..X...'], mid: ['....o.......o.oo', '....o..o....o...', '....o.......o...'], rim: null, brassEvery: 2, ost: null },
    rush: { bpm: 100, lvl: 2, chords: ['Dm', 'Eb', 'Dm', 'C', 'Dm', 'Eb', 'F', 'A5'], g: { drone: 0.4, choir: 0.42, brass: 0.44, ost: 0.3, drums: 0.95 }, vowel: 'a',
      low: ['X.xX..X.x.X.X.x.', 'X..X..X.x.X...x.', 'X.xX..X...X.X.xx'], mid: ['..o...o...o..ooo', '..o...o..o..o.o.', '....o.o...o...oo'], rim: ['r.r.r.r.r.r.r.r.'], brassEvery: 1,
      ost: [0, null, 0, null, 7, null, 0, null, 0, null, 0, null, 7, null, 12, null], anvil: 2 },
    quake: { bpm: 116, lvl: 3, chords: ['Dm', 'Eb', 'F', 'Eb', 'Dx', 'Eb', 'C', 'A5'], g: { drone: 0.45, choir: 0.5, brass: 0.5, ost: 0.36, drums: 1 }, vowel: 'a', high: true,
      low: ['X.xxX.xxX.xxX.xx', 'X.xxX.x.X.xxX.x.', 'X..xX.xxX..xX.xx'], mid: ['....o.......o..o', '....o..o....o.oo', '..o.o.....o.o...'], rim: ['r.rrr.rrr.rrr.rr'], brassEvery: 1,
      ost: [0, 0, 12, 0, 0, 7, 0, 0, 12, 0, 0, 7, 0, 12, 7, 12], anvil: 1, sub: true },
    rest: { bpm: 50, lvl: 0, chords: ['Dlow'], g: { drone: 0.4, choir: 0.16, brass: 0, ost: 0, drums: 0 }, vowel: 'u', low: null, mid: null, rim: null, brassEvery: 0, ost: null },
    // scored endings: a = first brass (semitones above D2), b = second brass
    win: { bpm: 72, lvl: 4, g: { drone: 0.4, choir: 0.55, brass: 0.55, ost: 0, drums: 1 }, vowel: 'a', then: 'rest', score: [
      { ch: 'Dm', low: 'X.....x.....X.X.', mid: '............o.oo', a: [[0, 6, 7], [6, 6, 12], [12, 4, 15]], b: [[0, 16, 0]], anv: 1 },
      { ch: 'Bb', low: 'X.......x...X.X.', mid: '..........o.o.oo', a: [[0, 10, 15], [10, 6, 12]], b: [[0, 16, -4]] },
      { ch: 'C', low: 'X.....x...x.XXXX', mid: '........o.o.oooo', a: [[0, 6, 17], [6, 6, 14], [12, 4, 17]], b: [[0, 16, -2]] },
      { ch: 'D', low: 'X.......X.......', mid: 'o...............', a: [[0, 30, 19]], b: [[0, 30, 0]], anv: 1, sub: 1, high: 1 },
      { ch: 'D', low: 'X...............', a: [], b: [], anv: 1 }] },
    loss: { bpm: 52, lvl: 4, g: { drone: 0.5, choir: 0.45, brass: 0.42, ost: 0, drums: 0.9 }, vowel: 'u', then: 'rest', score: [
      { ch: 'Dm', low: 'X..x............', a: [[0, 15, 12]], b: [[0, 16, 0]], sub: 1 },
      { ch: 'Am', low: 'X..x............', a: [[0, 8, 10], [8, 8, 8]], b: [[0, 16, -2]] },
      { ch: 'A5', low: 'X...x...........', a: [[0, 16, 7]], b: [[0, 16, -5]] },
      { ch: 'Dlow', low: 'X...............', a: [[0, 14, 0]], b: [], sub: 1 }] },
  };
  const mus = { on: false, mode: null, want: null, wantRaw: null, bar: 0, step: 0, tNext: 0, n: null, seed: 1234567, cur: null, fill: false, timer: 0, kill: 0, lastMotif: -1, drumBufs: null };
  const mrnd = () => { mus.seed = (mus.seed * 1664525 + 1013904223) >>> 0; return mus.seed / 4294967296; };

  function drumBuffers() {
    const mkb = (sec, fn) => { const n = Math.floor(sr * sec), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0); fn(d, n); return b; };
    const hit = (f0, drop, dk, pd, nz, nd) => (d, n) => {
      let ph = 0, lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr; ph += 2 * Math.PI * (f0 + drop * Math.exp(-t * pd)) / sr;
        lp += ((R() * 2 - 1) - lp) * 0.25;
        d[i] = Math.tanh(1.6 * (Math.sin(ph) * Math.exp(-t * dk) + lp * nz * Math.exp(-t * nd))) * Math.min(1, t * 900) * Math.min(1, (n - i) / 400);
      }
    };
    return {
      low: mkb(0.9, hit(47, 75, 5.5, 20, 1.2, 38)), mid: mkb(0.5, hit(92, 95, 9, 26, 1, 50)), sub: mkb(1.6, hit(31, 14, 2.4, 6, 0, 1)),
      rim: mkb(0.09, (d, n) => { for (let i = 0; i < n; i++) { const t = i / sr; d[i] = ((R() * 2 - 1) * Math.exp(-t * 95) * 0.6 + Math.sin(6.283 * 640 * t) * Math.exp(-t * 70) * 0.7 + Math.sin(6.283 * 1730 * t) * Math.exp(-t * 120) * 0.3) * Math.min(1, (n - i) / 200); } }),
      anvil: mkb(1.3, (d, n) => { for (let i = 0; i < n; i++) { const t = i / sr; let s = (R() * 2 - 1) * Math.exp(-t * 300) * 0.5; for (let k = 0; k < 4; k++) s += Math.sin(6.283 * 196 * PART[k] * t) * Math.exp(-t * (3 + k * 2.5)) / (1 + k * 0.7); d[i] = s * 0.5 * Math.min(1, (n - i) / 400); } }),
    };
  }
  function musBuild() {
    const n = { oscs: [] };
    const O = (type, f, dest, det = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det; o.connect(dest); o.start(); n.oscs.push(o); return o; };
    const G = (v, dest) => { const g = ctx.createGain(); g.gain.value = v; g.connect(dest); return g; };
    n.out = G(1, musBus);
    // drone: two low saws and a sub on D, slowly breathing
    n.drone = G(0, n.out); const dl = filt(G(0.3, n.drone), 'lowpass', 300, 0.8);
    O('sawtooth', hz(0), dl, -6); O('sawtooth', hz(-12), dl, 5); O('sawtooth', hz(7), G(0.4, dl), 3); O('sine', hz(-12), G(0.3, n.drone));
    O('sine', 0.07, G(110, dl.frequency));
    // choir: four voices of two saws each through moving vowel formants
    n.choir = G(0, n.out); n.choirHi = G(0, n.choir);
    const cin = G(1, n.choir); cin.disconnect(); n.form = [];
    for (let k = 0; k < 3; k++) { const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 5 + k * 2; bp.frequency.value = VOW.u[k] * 0.9; cin.connect(bp); bp.connect(G(k === 0 ? 1.6 : k === 1 ? 1 : 0.5, n.choir)); n.form.push(bp); }
    const cb = filt(G(0.22, n.choir), 'lowpass', 300); cin.connect(cb);
    const vib = ctx.createGain(); vib.gain.value = 7; O('sine', 4.7, vib); const vib2 = ctx.createGain(); vib2.gain.value = 9; O('sine', 0.31, vib2);
    n.cv = [];
    for (let i = 0; i < 4; i++) {
      const vg = G(0.25, cin), a = O('sawtooth', hz(CH.Dm.c[i]), vg, -9 + i * 3), b = O('sawtooth', hz(CH.Dm.c[i]), vg, 8 - i * 2);
      vib.connect(a.detune); vib2.connect(b.detune); n.cv.push([a, b]);
    }
    // the same choir an octave up, for the quake and the win
    const hin = G(0.5, n.choirHi); hin.disconnect(); hin.connect(cin); n.hv = [];
    for (let i = 1; i < 4; i += 2) { const o = O('sawtooth', hz(CH.Dm.c[i] + 12), hin, 5 - i * 3); vib.connect(o.detune); n.hv.push(o); }
    // brass: two voices, each two saws and a soft octave below, through a filter that opens on every note
    n.brassG = G(0, n.out); n.br = []; const bsum = G(1.5, n.brassG);
    for (let v = 0; v < 2; v++) {
      const g = G(0, bsum), lp = filt(g, 'lowpass', 300, 1.1);
      n.br.push({ g, lp, o: [O('sawtooth', hz(12), G(0.5, lp), -7), O('sawtooth', hz(12), G(0.5, lp), 7), O('sawtooth', hz(0), G(0.35, lp), 0)] });
    }
    // low strings ostinato
    n.ostG = G(0, n.out); n.ostE = G(0, n.ostG); const ol = filt(n.ostE, 'lowpass', 1100, 1.5);
    n.ost = [O('sawtooth', hz(0), ol, -8), O('sawtooth', hz(0), ol, 9)];
    n.drums = G(0, n.out);
    return n;
  }
  function musTear() {
    const n = mus.n; if (!n) return; mus.n = null;
    for (const o of n.oscs) { try { o.stop(); } catch (e) { /* already stopped */ } o.disconnect(); }
    n.out.disconnect();
  }
  function hitDrum(name, t, vel) {
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = mus.drumBufs[name]; s.playbackRate.value = 0.97 + mrnd() * 0.06; g.gain.value = vel * 0.6;
    s.connect(g); g.connect(mus.n.drums); s.start(t + mrnd() * 0.004);
  }
  function brassNote(v, t, len, semis, vel) {
    const b = mus.n.br[v], f = hz(semis);
    b.o[0].frequency.setValueAtTime(f, t); b.o[1].frequency.setValueAtTime(f, t); b.o[2].frequency.setValueAtTime(f / 2, t);
    b.g.gain.setTargetAtTime(vel, t, 0.035); b.g.gain.setTargetAtTime(0, t + Math.max(0.08, len - 0.09), 0.06);
    b.lp.frequency.setValueAtTime(f * 1.4, t); b.lp.frequency.linearRampToValueAtTime(f * (3.6 + vel * 2.5), t + 0.1); b.lp.frequency.setTargetAtTime(f * 2.4, t + 0.12, 0.3);
  }
  function setChord(name, t, glide, high) {
    const c = CH[name], n = mus.n;
    for (let i = 0; i < 4; i++) { const f = hz(c.c[i]); n.cv[i][0].frequency.setTargetAtTime(f, t, glide); n.cv[i][1].frequency.setTargetAtTime(f, t, glide); }
    n.hv[0].frequency.setTargetAtTime(hz(c.c[1] + 12), t, glide); n.hv[1].frequency.setTargetAtTime(hz(c.c[3] + 12), t, glide);
    n.choirHi.gain.setTargetAtTime(high ? 1 : 0, t, 0.5);
  }
  function setVowel(v, t) { for (let k = 0; k < 3; k++) mus.n.form[k].frequency.setTargetAtTime(VOW[v][k] * 0.9, t, 0.18); }
  function enterMode(name, t, fast) {
    const M = MODES[name], n = mus.n, tc = fast ? 0.12 : 0.5;
    mus.mode = name; mus.bar = 0; mus.fill = false;
    n.drone.gain.setTargetAtTime(M.g.drone, t, tc * 2); n.choir.gain.setTargetAtTime(M.g.choir, t, tc);
    n.brassG.gain.setTargetAtTime(M.g.brass, t, 0.1); n.ostG.gain.setTargetAtTime(M.g.ost, t, tc); n.drums.gain.setTargetAtTime(M.g.drums, t, 0.05);
    setVowel(M.vowel, t);
    if (opt.solo) for (const k of ['drone', 'choir', 'brassG', 'ostG', 'drums']) if (k !== opt.solo) { n[k].gain.cancelScheduledValues(t); n[k].gain.setValueAtTime(0, t); }
  }
  function startBar(t) {
    if (mus.want !== mus.mode) enterMode(mus.want, t, false);
    let M = MODES[mus.mode];
    if (M.score && mus.bar >= M.score.length) { mus.want = M.then; enterMode(M.then, t, false); M = MODES[mus.mode]; }
    const sp = 60 / M.bpm / 4, n = mus.n, heat = api.heat;
    let cur;
    if (M.score) cur = M.score[mus.bar];
    else {
      const ch = M.chords[mus.bar % M.chords.length], c = CH[ch];
      cur = { ch, low: M.low && M.low[Math.floor(mrnd() * M.low.length)], mid: M.mid && (M.lvl !== 1 || heat > 0.12 || mus.bar % 8 >= 4) ? M.mid[Math.floor(mrnd() * M.mid.length)] : null,
        rim: M.rim && M.rim[0], a: null, b: null, ost: M.ost, anv: M.anvil && mus.bar % M.anvil === 0, sub: M.sub && mus.bar % 2 === 0, high: M.high };
      // brass: a motif on some bars (always in the late phases), transposed to the chord
      if (M.brassEvery && (mus.bar % M.brassEvery === 0 || heat > 0.5)) {
        let m = Math.floor(mrnd() * MOTIF.length); if (m === mus.lastMotif) m = (m + 1) % MOTIF.length; mus.lastMotif = m;
        cur.a = MOTIF[m].map(x => [x[0], x[1], c.r + (x[2] === 99 ? 12 + c.q : x[2]) - (c.r > 0 ? 12 : 0) + (M.lvl === 0 ? -12 : 0)]);
        if (M.lvl >= 2) cur.b = [[0, 16, c.r + (c.r > 0 ? -12 : 0)]];
      }
    }
    mus.cur = cur; mus.sp = sp;
    const c = CH[cur.ch];
    setChord(cur.ch, t, M.lvl >= 2 ? 0.05 : 0.14, cur.high);
    if (M.lvl >= 2 && !M.score) setVowel(mus.bar & 1 ? 'o' : 'a', t);
    // the choir leans into every bar
    const cg = M.g.choir; n.choir.gain.setTargetAtTime(cg * 1.15, t, 0.08); n.choir.gain.setTargetAtTime(cg * 0.85, t + sp * 6, sp * 5);
    if (cur.a) for (const x of cur.a) brassNote(0, t + x[0] * sp, x[1] * sp, x[2], 0.5);
    if (cur.b) for (const x of cur.b) brassNote(1, t + x[0] * sp, x[1] * sp, x[2], 0.42);
    if (cur.ost) { const r = hz(c.r + (c.r > 0 ? -12 : 0)); n.ost[0].frequency.setValueAtTime(r, t); n.ost[1].frequency.setValueAtTime(r, t); }
  }
  function doStep(t) {
    const st = mus.step;
    if (st === 0) startBar(t);
    const cur = mus.cur, sp = mus.sp, M = MODES[mus.mode], n = mus.n;
    // halfway through the bar, if the fight is about to step up, roll into it
    if (st === 8 && mus.want !== mus.mode && MODES[mus.want].lvl > M.lvl && !M.score) {
      mus.fill = true;
      noise(n.out, t, 'bandpass', 500, 4000, 0.8, sp * 8, 0.12, 0, 0, false, 0.97);
      if (MODES[mus.want].lvl < 4) brassNote(0, t, sp * 8, -5, 0.5);
    }
    if (mus.fill) { hitDrum(st & 1 ? 'mid' : 'low', t, 0.35 + (st - 8) * 0.08); if (st === 15) mus.fill = false; }
    else {
      const l = cur.low && cur.low.charCodeAt(st), m = cur.mid && cur.mid.charCodeAt(st);
      if (l === 88) hitDrum('low', t, 0.85 + mrnd() * 0.15); else if (l === 120) hitDrum('low', t, 0.4 + mrnd() * 0.12);
      if (m === 111) hitDrum('mid', t, 0.5 + mrnd() * 0.2);
      if (cur.rim && cur.rim.charCodeAt(st) === 114) hitDrum('rim', t, st % 4 === 0 ? 0.4 : 0.22);
      if (st === 0 && cur.anv) hitDrum('anvil', t, 0.45);
      if (st === 0 && cur.sub) hitDrum('sub', t, 0.9);
    }
    if (cur.ost && cur.ost[st] !== null) {
      const c = CH[cur.ch], f = hz(c.r + (c.r > 0 ? -12 : 0) + cur.ost[st]);
      n.ost[0].frequency.setValueAtTime(f, t); n.ost[1].frequency.setValueAtTime(f, t);
      n.ostE.gain.setTargetAtTime(st % 4 === 0 ? 1 : 0.65, t, 0.006); n.ostE.gain.setTargetAtTime(0, t + 0.03, sp * 0.3);
    }
    mus.tNext = t + sp;
    if (++mus.step === 16) { mus.step = 0; mus.bar++; }
  }
  function pumpTo(until) { while (mus.on && mus.tNext < until) doStep(mus.tNext); }
  function tick() {
    if (!mus.on || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (mus.tNext < now - 0.05) mus.tNext = now + 0.04; // the page was asleep: carry on from now
    pumpTo(now + 0.3);
  }
  function musStart() {
    if (!ctx || mus.on || !mus.want || !on.music) return;
    const now = ctx.currentTime;
    clearTimeout(mus.kill);
    if (!mus.drumBufs) mus.drumBufs = drumBuffers();
    if (!mus.n) mus.n = musBuild();
    mus.on = true; mus.mode = null; mus.step = 0; mus.bar = 0; mus.tNext = now + 0.08;
    musBus.gain.cancelScheduledValues(now); musBus.gain.setTargetAtTime(0.5, now, 0.25);
    if (!offline) { clearInterval(mus.timer); mus.timer = setInterval(tick, 80); tick(); }
  }
  function musStop() {
    if (!ctx || !mus.on) return;
    const now = ctx.currentTime;
    mus.on = false; clearInterval(mus.timer);
    musBus.gain.cancelScheduledValues(now); musBus.gain.setTargetAtTime(0, now, 0.25);
    if (!offline) mus.kill = setTimeout(() => { if (!mus.on) musTear(); }, 1600);
  }
  function hushParam(p, t) { p.cancelScheduledValues(t); p.setTargetAtTime(0, t, 0.05); }
  function music(mode) {
    if (mode && !MODES[mode]) mode = null;
    mus.wantRaw = mode;
    if (!mode) { mus.want = null; musStop(); return; }
    mus.want = mode;
    if (!ctx || !on.music) return;
    if (!mus.on) { musStart(); return; }
    // endings cut in at once: silence what is already scheduled and restart the bar now
    if (MODES[mode].score && mus.mode !== mode) {
      const now = ctx.currentTime, n = mus.n;
      for (const b of n.br) hushParam(b.g.gain, now);
      hushParam(n.ostE.gain, now); n.drums.gain.cancelScheduledValues(now); n.drums.gain.setTargetAtTime(0, now, 0.03);
      mus.step = 0; mus.bar = 0; mus.fill = false; mus.tNext = now + 0.22;
      if (!offline) tick();
    }
  }

  // ------------------------------------------------------------------ lifecycle
  function resume() { if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } }
  function unlock() {
    if (offline) return;
    if (!ctx) {
      const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
      if (!AC) return;
      try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { try { ctx = new AC(); } catch (e2) { ctx = null; return; } }
      build();
      // iOS: a context can be "interrupted" by a call, the lock screen or another app; bring it back on the next touch or return
      ctx.onstatechange = () => { if (ctx.state === 'running' && mus.want && on.music && !mus.on) musStart(); };
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) { if (ctx.state === 'running') ctx.suspend(); } else resume();
      });
      for (const ev of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(ev, resume, { passive: true, capture: true });
    }
    resume();
    if (!unlocked) { // iOS also wants a buffer started inside the gesture
      unlocked = true;
      const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, sr); s.connect(ctx.destination); s.start(0);
    }
    if (mus.want && on.music && !mus.on) musStart();
  }
  function set(o) {
    if (!o) return;
    if (o.haptics !== undefined) on.haptics = !!o.haptics;
    if (o.volume !== undefined) { on.volume = clamp(+o.volume || 0, 0, 1); if (ctx) master.gain.setTargetAtTime(on.volume, ctx.currentTime, 0.02); }
    if (o.sound !== undefined && !!o.sound !== on.sound) {
      on.sound = !!o.sound;
      if (ctx) { const now = ctx.currentTime; for (const k in cats) { const c = cats[k]; c.bus.gain.cancelScheduledValues(now); c.bus.gain.setTargetAtTime(on.sound ? c.gain : 0, now, 0.012); } }
    }
    if (o.music !== undefined && !!o.music !== on.music) {
      on.music = !!o.music;
      if (!on.music) musStop(); else if (mus.wantRaw) { mus.want = MODES[mus.wantRaw].score ? 'rest' : mus.wantRaw; musStart(); }
    }
  }
  function haptic(name) {
    if (!on.haptics || offline) return;
    const p = HAPTIC[name]; if (!p) return;
    try { if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(p); } catch (e) { /* not supported: stay silent */ }
  }

  if (opt.context) { ctx = opt.context; offline = true; unlocked = true; build(); }

  api.unlock = unlock; api.onEvents = onEvents; api.music = music; api.set = set; api.haptic = haptic; api.play = play;
  api.ui = name => play(name);
  api.names = () => Object.keys(SFX).map(k => ({ name: k, cat: SFX[k].cat }));
  api.pump = seconds => { if (offline) pumpTo(seconds); };
  api.modes = () => Object.keys(MODES).filter(m => m !== 'rest');
  api.state = () => ({ context: ctx ? ctx.state : 'none', voices: voices.length, music: mus.mode, want: mus.want, sound: on.sound, musicOn: on.music });
  return api;
}

export const audio = createAudio();
export default audio;
