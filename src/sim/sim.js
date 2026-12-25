// The battle engine. Fully deterministic: same setup + same commands = same battle on every phone.
// Rules for this folder: only + - * / and Math.sqrt/abs/min/max/floor/imul. No Math.random, no trig, no clocks, no DOM.
import { TICK, DT, W, H, MAX_BLOOD, BLOOD_EVERY, T_RUSH, T_QUAKE, HAND_SIZE, ROCK, HAND_HP, HEART_HP, CARDS, TOKENS, GIANTS } from './data.js';

const sec = s => Math.max(1, Math.floor(s * TICK + 0.5));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const levelMul = l => { let m = 1; for (let i = 1; i < l; i++) m *= 1.07; return m; };

// ---------- hex ground ----------
export const HEX_W = W / 8, HEX_ROW = 1.5155, HEX_R = 1.0104, ROWS = 17;
export const HEXES = [];
const rowStart = [];
for (let r = 0; r < ROWS; r++) {
  rowStart.push(HEXES.length);
  const odd = r & 1, n = odd ? 7 : 8;
  for (let c = 0; c < n; c++) HEXES.push({ i: HEXES.length, r, c, x: (c + (odd ? 1 : 0.5)) * HEX_W, y: H / 2 + (r - 8) * HEX_ROW });
}
for (const h of HEXES) h.near = HEXES.filter(o => o !== h && d2(h, o) < 3.4).map(o => o.i);
export function hexAt(x, y) {
  const r0 = Math.floor((y - H / 2) / HEX_ROW + 8);
  let best = -1, bd = 1e9;
  for (let r = Math.max(0, r0); r <= Math.min(ROWS - 1, r0 + 1); r++) {
    const odd = r & 1, c = clamp(Math.floor(x / HEX_W - (odd ? 0.5 : 0)), 0, odd ? 6 : 7);
    const h = HEXES[rowStart[r] + c], d = (h.x - x) * (h.x - x) + (h.y - y) * (h.y - y);
    if (d < bd) { bd = d; best = h.i; }
  }
  return best < 0 ? (y < H / 2 ? 0 : HEXES.length - 1) : best;
}
function d2(a, b) { const x = a.x - b.x, y = a.y - b.y; return x * x + y * y; }
const dist = (a, b) => Math.sqrt(d2(a, b));

function rnd(S) { // mulberry32 on integer state
  S.rng = (S.rng + 0x6D2B79F5) | 0;
  let t = Math.imul(S.rng ^ (S.rng >>> 15), 1 | S.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const ev = (S, k, o) => { if (S.events) { o.k = k; S.events.push(o); } };

// ---------- setup ----------
// cfg: { seed, arena, players: [{ side:0|1, giant, deck:[9 ids], lv:{cardId:level}, glv, mods:{} }] }  (1 or 2 players a side)
export function createSim(cfg) {
  const S = { t: 0, rng: cfg.seed | 0, arena: cfg.arena, units: [], proj: [], zones: [], own: [], cap: [], cut: [], players: [], nextId: 1, over: false, winner: -1, events: [], drop: null, horn: 0, tide: 0, team: cfg.players.length > 2 };
  for (const p of cfg.players) {
    const deck = p.deck.slice();
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rnd(S) * (i + 1)); const t = deck[i]; deck[i] = deck[j]; deck[j] = t; }
    S.players.push({ i: S.players.length, side: p.side, giant: p.giant, lv: p.lv || {}, glv: p.glv || 1, mods: p.mods || {}, blood: 5, hand: deck.slice(0, HAND_SIZE), queue: deck.slice(HAND_SIZE), wrath: 0, dealt: 0, kills: 0, played: 0 });
  }
  S.side = [0, 1].map(s => S.players.filter(p => p.side === s).map(p => p.i));
  for (const h of HEXES) { S.own.push(h.r <= 6 ? 1 : h.r >= 10 ? 2 : 0); S.cap.push(0); S.cut.push(0); }
  for (let s = 0; s < 2; s++) {
    const [a, b] = [S.players[S.side[s][0]], S.players[S.side[s][1] ?? S.side[s][0]]];
    const y = v => (s ? H - v : v);
    // The first player owns the hand on their own left, the second the one on their right.
    const xs = s ? [W - 2.6, 2.6] : [2.6, W - 2.6];
    [a, b].forEach((p, i) => {
      const g = GIANTS[p.giant].hd, m = levelMul(p.glv);
      const u = mk(S, 'hand', { ...g, hp: HAND_HP, air: true, r: 1.15, mass: 999, spd: 0, struct: true }, p.i, xs[i], y(5.2), m);
      u.giant = p.giant; u.slot = i; u.dep = 0;
    });
    const m = (levelMul(a.glv) + levelMul(b.glv)) / 2;
    const h = mk(S, 'heart', { hp: HEART_HP * (S.team ? 1.4 : 1), dmg: 70, int: 1.2, range: 3.4, air: true, r: 1.25, mass: 999, spd: 0, struct: true }, a.i, W / 2, y(1.9), m);
    h.giant = a.giant; h.dep = 0;
  }
  return S;
}

export const specOf = id => CARDS[id] || TOKENS[id];

function mk(S, card, sp, pi, x, y, mul) {
  const u = {
    id: S.nextId++, card, p: pi, side: S.players[pi].side, x, y, px: x, py: y, z: sp.fly ? 1 : 0, fx: 0, fy: S.players[pi].side ? -1 : 1,
    hp: sp.hp * mul, max: sp.hp * mul, dmg: (sp.dmg || 0) * mul, int: sp.int || 1, range: sp.range || 0, min: sp.min || 0, spd: sp.spd || 0, r: sp.r, mass: sp.mass,
    fly: !!sp.fly, air: !!sp.air, only: sp.tg === 'struct', struct: !!sp.struct || sp.type === 'building', proj: sp.proj || 0, lob: !!sp.lob, splash: sp.splash || 0,
    chain: sp.chain || 0, push: sp.push || 0, slowHit: sp.slow || 0, leech: sp.leech || 0, mul,
    cd: 6, wind: 0, at: -999, tgt: 0, dep: sec(1), born: S.t, life: sp.life ? sec(sp.life) : 0,
    shield: 0, stun: 0, root: 0, slow: 0, haste: 0, burn: 0, burnD: 0, burnBy: 0, blaze: 0, ice: 0, wing: 0, huge: false, second: false, rage: false,
    kx: 0, ky: 0, kt: 0, hurt: -999, a: 0, b: 0, c: 0, link: 0, linkT: 0, poss: 0, op: -1, dead: false, moving: false, tag: 0,
  };
  S.units.push(u);
  return u;
}
function spawn(S, card, pi, x, y, mul) {
  const sp = specOf(card), u = mk(S, card, sp, pi, clamp(x, 0.4, W - 0.4), clamp(y, 0.4, H - 0.4), mul);
  if (card === 'coffin') u.a = 4;
  if (card === 'scorch') { u.a = 1; u.b = 0; u.dep = sec(1); }
  if (card === 'gallows') u.a = 6;
  ev(S, 'spawn', { id: u.id, card, x: u.x, y: u.y, side: u.side });
  return u;
}
const byId = (S, id) => { if (id) for (const u of S.units) if (u.id === id) return u.dead ? null : u; return null; };

// ---------- playing cards ----------
export function costOf(S, pi, id) { return S.players[pi].mods.free ? 0 : CARDS[id].cost; }
export function canDeploy(S, side, x, y, r = 0.3) {
  if (x < 0.2 || x > W - 0.2 || y < 0.2 || y > H - 0.2) return false;
  if (S.own[hexAt(x, y)] !== side + 1) return false;
  if ((x - ROCK.x) * (x - ROCK.x) + (y - ROCK.y) * (y - ROCK.y) < ROCK.r * ROCK.r) return false;
  for (const u of S.units) if (u.struct && !u.dead && d2(u, { x, y }) < (u.r + r) * (u.r + r)) return false;
  return true;
}
export function imbueTarget(S, side, x, y) {
  let best = null, bd = 1.1 * 1.1;
  for (const u of S.units) if (!u.dead && u.side === side && !u.struct && !u.dep) { const d = d2(u, { x, y }); if (d < bd) { bd = d; best = u; } }
  return best;
}
// cmd: { p, c:cardId | 'wrath', x, y, u:unit id when a spell powers up your own fighter }
export function applyCmd(S, cmd) {
  const P = S.players[cmd.p];
  if (!P || S.over || !(cmd.x >= 0 && cmd.x <= W && cmd.y >= 0 && cmd.y <= H)) return false;
  if (cmd.c === 'wrath') {
    if (P.wrath < 100) return false;
    P.wrath = P.mods.wrath ? 100 : 0; castWrath(S, P, cmd.x, cmd.y); return true;
  }
  const slot = P.hand.indexOf(cmd.c), C = CARDS[cmd.c];
  if (slot < 0 || !C) return false;
  const cost = costOf(S, cmd.p, cmd.c);
  if (P.blood < cost) return false;
  if (C.type !== 'spell' && !canDeploy(S, P.side, cmd.x, cmd.y, C.type === 'building' ? C.r : 0.3)) return false;
  P.blood -= cost; P.played++;
  P.hand[slot] = P.queue.shift(); P.queue.push(cmd.c);
  const m = levelMul(P.lv[cmd.c] || 1);
  ev(S, 'play', { p: cmd.p, card: cmd.c, x: cmd.x, y: cmd.y });
  if (C.type === 'spell') castSpell(S, P, cmd.c, cmd.x, cmd.y, m, byId(S, cmd.u));
  else deploy(S, P, cmd.c, cmd.x, cmd.y, m);
  return true;
}
const FORM = { scabs: [[-.5, -.4], [.5, -.4], [-.5, .5], [.5, .5]], crows: [[0, .7], [-.7, .2], [.7, .2], [-.4, -.6], [.4, -.6]] };
function deploy(S, P, id, x, y, m) {
  const f = P.side ? -1 : 1, brass = groundGiant(S, P.side, x) === 'ironmaw';
  const made = [];
  if (FORM[id]) for (const o of FORM[id]) made.push(spawn(S, id, P.i, x + o[0] * f, y + o[1] * f, m));
  else if (id === 'brothers') {
    const a = spawn(S, 'brothers', P.i, x - 0.5 * f, y + 0.3 * f, m), b = spawn(S, 'bolter', P.i, x + 0.5 * f, y - 0.3 * f, m);
    a.link = b.id; b.link = a.id; made.push(a, b);
  } else made.push(spawn(S, id, P.i, x, y, m));
  if (brass) for (const u of made) u.dep = sec(0.7);
}

function castSpell(S, P, id, x, y, m, own) {
  const C = CARDS[id], foe = 1 - P.side;
  if (own && (own.side !== P.side || own.struct)) own = null;
  ev(S, 'spell', { card: id, x: own ? own.x : x, y: own ? own.y : y, side: P.side, on: own ? own.id : 0 });
  const area = (rad, f) => { for (const u of S.units) if (!u.dead && u.side === foe && d2(u, { x, y }) < (rad + u.r) * (rad + u.r)) f(u); };
  if (id === 'fist') {
    if (own) { if (!own.huge) { own.huge = true; own.hp += own.max * 0.6; own.max *= 1.6; own.dmg *= 1.5; own.r *= 1.35; own.mass *= 2; own.range += 0.3; } else own.hp = own.max; }
    else area(C.rad, u => { hurt(S, u, C.dmg * m * (u.struct ? 0.35 : 1), P.i, 'spell'); shove(S, u, x, y, 0.8); });
  } else if (id === 'icetomb') {
    if (own) own.ice = sec(3);
    else area(C.rad, u => { hurt(S, u, C.dmg * m, P.i, 'spell'); u.stun = Math.max(u.stun, sec(u.card === 'hand' || u.card === 'heart' ? 1.6 : C.dur)); });
  } else if (id === 'hellfire') {
    if (own) own.blaze = sec(10); else zone(S, 'fire', P.i, x, y, C.rad, C.dur, C.dmg * m);
  } else if (id === 'frenzy') {
    if (own) own.haste = sec(8); else zone(S, 'gunk', P.i, x, y, C.rad, C.dur, 0);
  } else if (id === 'possess') {
    if (own) own.second = true;
    else {
      let b = null; area(C.rad, u => { if (!u.struct && !u.poss && (!b || u.hp > b.hp)) b = u; });
      if (b) { b.op = b.p; b.p = P.i; b.side = P.side; b.poss = sec(C.dur); b.tgt = 0; b.wind = 0; }
    }
  } else if (id === 'wings') {
    if (own) { own.wing = sec(8); own.fly = true; }
    else area(C.rad, u => { hurt(S, u, C.dmg * m, P.i, 'spell'); if (!u.struct) toss(u, 0, foe ? 4 : -4, sec(0.7)); });
  }
}
function zone(S, kind, pi, x, y, rad, dur, dmg, extra) {
  const z = { id: S.nextId++, kind, p: pi, side: S.players[pi].side, x, y, px: x, py: y, rad, end: S.t + sec(dur), born: S.t, dmg, ...extra };
  S.zones.push(z); return z;
}
function castWrath(S, P, x, y) {
  const m = levelMul(P.glv), g = P.giant, foe = 1 - P.side;
  ev(S, 'wrath', { p: P.i, giant: g, x, y, side: P.side });
  if (g === 'vulkar') zone(S, 'erupt', P.i, x, y, 2.9, 2.4, 165 * m);
  if (g === 'thalgrim') zone(S, 'wave', P.i, W / 2, P.side ? H : 0, 1, 2.6, 200 * m);
  if (g === 'rotwald') {
    for (const u of S.units) if (!u.dead && d2(u, { x, y }) < 3.4 * 3.4) {
      if (u.side === foe) { hurt(S, u, 130 * m * (u.struct ? 0.5 : 1), P.i, 'spell'); u.root = sec(3); if (!u.struct) u.stun = Math.max(u.stun, sec(0.8)); }
      else if (!u.struct) u.hp = Math.min(u.max, u.hp + u.max * 0.25);
    }
    for (const o of [[0, 1], [-1, -0.6], [1, -0.6]]) spawn(S, 'hangman', P.i, x + o[0], y + o[1], m);
  }
  if (g === 'ironmaw') for (const u of S.units) if (!u.dead && u.side === foe) u.stun = Math.max(u.stun, sec(3.5));
  if (g === 'noxgar') P.eclipse = S.t + sec(6);
  if (g === 'skarn') zone(S, 'storm', P.i, x, y, 2.9, 6, 112 * m);
}

// ---------- damage ----------
const eclipsed = (S, side) => S.side[side].some(i => (S.players[i].eclipse || 0) > S.t);
export function groundGiant(S, side, x) { // which giant's half of the ground this is
  const right = side ? x < W / 2 : x >= W / 2, ids = S.side[side];
  return S.players[right && ids.length > 1 ? ids[1] : ids[0]].giant;
}
const onOwn = (S, u, g) => S.own[hexAt(u.x, u.y)] === u.side + 1 && groundGiant(S, u.side, u.x) === g;

function hurt(S, u, dmg, by, kind, src) {
  if (u.dead || u.ice > 0 || dmg <= 0 || S.players[u.p].mods.god && (u.card === 'heart' || u.card === 'hand')) return 0;
  if (u.card === 'coffin' && u.a > 0 && kind !== 'burn' && kind !== 'link') { u.a--; ev(S, 'block', { id: u.id, x: u.x, y: u.y, left: u.a }); return 0; }
  if (u.card === 'gallows' && kind === 'melee') {
    u.a--; ev(S, 'chop', { id: u.id, x: u.x, y: u.y }); u.hurt = S.t;
    if (u.a <= 0) { u.hp = 0; u.toppled = true; u.killer = by; }
    return 1;
  }
  if (u.card === 'mortar') { if (kind === 'melee') u.b = S.t + sec(2); if (u.b > S.t) dmg *= 0.3; }
  if (u.card === 'heart' && kind !== 'bleed') {
    if (S.units.filter(h => h.card === 'hand' && !h.dead && h.side === u.side).length === 2) dmg *= 0.25; // ribs still closed
  }
  if (!u.struct && onOwn(S, u, 'noxgar')) dmg *= 0.82;
  if (u.shield > 0) { const a = Math.min(u.shield, dmg); u.shield -= a; dmg -= a; }
  u.hp -= dmg; u.hurt = S.t; u.killer = by;
  const P = by >= 0 ? S.players[by] : null;
  if (P) {
    P.dealt += dmg;
    if (u.card === 'hand' || u.card === 'heart') P.wrath = Math.min(100, P.wrath + dmg / 55);
    if (src && !src.dead && (P.eclipse || 0) > S.t) src.hp = Math.min(src.max, src.hp + dmg * 0.5);
    if (src && src.leech) src.hp = Math.min(src.max, src.hp + dmg * src.leech);
  }
  if (dmg > 4 && kind !== 'bleed') ev(S, 'hit', { id: u.id, x: u.x, y: u.y, z: u.z, dmg, kind: kind || 'hit', card: u.card, side: u.side });
  if (u.card === 'hivemaw' && kind !== 'burn' && S.t - u.b > sec(0.7) && u.hp > 0) { u.b = S.t; const h = spawn(S, 'hornet', u.p, u.x, u.y, u.mul); h.dep = 0; }
  if (u.linkT > S.t && kind !== 'link') for (const o of S.units) if (o !== u && !o.dead && o.linkT > S.t && o.tag === u.tag) hurt(S, o, dmg * 0.5, by, 'link');
  return dmg;
}
function toss(u, dx, dy, t) { if (u.struct || u.ice > 0) return; const w = u.mass > 15 ? 0.4 : 1; u.kx = dx * w / t; u.ky = dy * w / t; u.kt = t; u.wind = 0; u.hop = t; }
function shove(S, u, x, y, d) {
  if (u.struct || u.kt > 0) return;
  let dx = u.x - x, dy = u.y - y; const l = Math.sqrt(dx * dx + dy * dy) || 1; d *= u.mass > 15 ? 0.3 : u.mass > 6 ? 0.6 : 1;
  const t = 5; u.kx = dx / l * d / t; u.ky = dy / l * d / t; u.kt = t; u.hop = 0;
}

// ---------- attacks ----------
function canHit(S, u, o) {
  if (o.dead || o.side === u.side || o.gone) return false;
  if (o.fly && !u.air) return false;
  if (u.only && !o.struct) return false;
  if ((u.card === 'hand' || u.card === 'heart') && !o.struct && eclipsed(S, o.side)) return false;
  return true;
}
function pick(S, u) {
  const sight = Math.max(u.range + 0.5, u.struct ? u.range : 5.2);
  let best = null, bd = 1e9;
  for (const o of S.units) {
    if (!canHit(S, u, o)) continue;
    const d = dist(u, o) - o.r - (u.struct ? 0 : u.r);
    if (d > sight || d < u.min - 0.3) continue;
    const s = d + (o.struct && !u.only ? 1.5 : 0);
    if (s < bd) { bd = s; best = o; }
  }
  return best;
}
function march(S, u) { // nothing in sight: head for the hand in this lane, then the heart
  let hand = null, heart = null;
  for (const o of S.units) if (!o.dead && o.side !== u.side) {
    if (o.card === 'heart') heart = o;
    else if (o.card === 'hand' && (o.x < W / 2) === (u.x < W / 2)) hand = o;
  }
  return hand || heart;
}
function strike(S, u, t) {
  let dmg = u.dmg;
  if (onOwn(S, u, 'skarn') && !u.struct) dmg *= 1.15;
  if (u.card === 'gorewheel' && u.a > 0) { dmg = u.mul * Math.min(360, 60 + u.a * 34); u.stun = sec(1); u.a = 0; ev(S, 'boom', { x: t.x, y: t.y, r: 1, kind: 'wheel' }); }
  if (u.card === 'crows') { splash(S, u, u.x, u.y, u.splash, dmg, 'melee'); u.hp = 0; u.killer = -1; ev(S, 'boom', { x: u.x, y: u.y, r: 0.9, kind: 'crow' }); return; }
  if (u.card === 'kevin') { u.hp = 0; u.killer = -1; return; }
  if (u.chain) {
    let from = u; const hit = [t]; dmgTo(S, u, t, dmg, 'zap');
    const pts = [[u.x, u.y], [t.x, t.y]];
    while (hit.length < u.chain) {
      let n = null, nd = 9; from = hit[hit.length - 1];
      for (const o of S.units) if (!o.dead && o.side !== u.side && !hit.includes(o) && !(o.fly && !u.air)) { const d = d2(o, from); if (d < nd) { nd = d; n = o; } }
      if (!n) break; hit.push(n); pts.push([n.x, n.y]); dmgTo(S, u, n, dmg * 0.75, 'zap');
    }
    ev(S, 'zap', { pts, id: u.id }); return;
  }
  if (u.proj) {
    S.proj.push({ id: S.nextId++, card: u.card, giant: u.giant, src: u.id, p: u.p, side: u.side, x: u.x, y: u.y, px: u.x, py: u.y, sx: u.x, sy: u.y, tid: t.id, tx: t.x, ty: t.y, v: u.proj * DT, dmg, splash: u.splash, lob: u.lob, push: u.push, slow: u.slowHit, blaze: u.blaze > 0, born: S.t });
    ev(S, 'shoot', { id: u.id, card: u.card, giant: u.giant, x: u.x, y: u.y }); return;
  }
  dmgTo(S, u, t, dmg, 'melee');
  if (u.card === 'hulk' && !t.struct) splash(S, u, t.x, t.y, 1, dmg * 0.4, 'melee', t);
  if (u.card === 'thief' && !t.struct && t.card !== 'thief' && t.hp > 0) {
    const sp = specOf(t.card), n = spawn(S, t.card, u.p, u.x, u.y, u.mul * 0.8);
    n.dep = 0; n.skin = true; n.hp *= Math.max(0.5, u.hp / u.max); if (sp.fly) n.z = 1; n.huge = false;
    u.dead = true; u.gone = true; ev(S, 'skin', { x: u.x, y: u.y, card: t.card, id: n.id });
  }
}
function dmgTo(S, u, t, dmg, kind) {
  hurt(S, t, dmg, u.p, kind, u);
  if (u.blaze > 0) { t.burn = sec(3); t.burnD = Math.max(t.burnD, 30 * u.mul); t.burnBy = u.p; }
}
function splash(S, u, x, y, rad, dmg, kind, skip) {
  for (const o of S.units) if (o !== skip && !o.dead && o.side !== u.side && !(o.fly && u.air === false) && d2(o, { x, y }) < (rad + o.r) * (rad + o.r)) hurt(S, o, dmg, u.p, kind, u.max ? u : null);
}
function land(S, q, t) {
  const src = byId(S, q.src), x = q.x, y = q.y, C = specOf(q.card);
  if (q.card === 'surgeon') {
    for (const o of S.units) if (!o.dead && d2(o, { x, y }) < (q.splash + o.r) * (q.splash + o.r)) {
      if (o.side !== q.side) hurt(S, o, q.dmg, q.p, 'blood', src); else if (!o.struct) { o.hp = Math.min(o.max, o.hp + q.dmg * 1.25); ev(S, 'heal', { id: o.id, x: o.x, y: o.y }); }
    }
    ev(S, 'boom', { x, y, r: q.splash, kind: 'blood' }); return;
  }
  if (t && t.card === 'obsidian' && !q.back && !t.stun) {
    hurt(S, t, q.dmg * 0.35, q.p, 'proj', src);
    if (src) { S.proj.push({ ...q, id: S.nextId++, p: t.p, side: t.side, src: t.id, x, y, px: x, py: y, sx: x, sy: y, tid: src.id, tx: src.x, ty: src.y, back: true, born: S.t }); ev(S, 'reflect', { x, y, id: t.id }); }
    return;
  }
  const o = { side: q.side, p: q.p, air: !C || !!C.air, max: 0 };
  if (q.splash) { splash(S, src || o, x, y, q.splash, q.dmg, 'proj'); ev(S, 'boom', { x, y, r: q.splash, kind: q.giant || q.card }); }
  else if (t) {
    hurt(S, t, q.dmg, q.p, 'proj', src);
    if (q.push) shove(S, t, q.sx, q.sy, q.push);
    if (q.slow) t.slow = Math.max(t.slow, sec(q.slow));
    if (q.blaze) { t.burn = sec(3); t.burnD = Math.max(t.burnD, 30); t.burnBy = q.p; }
    if (q.card === 'splinter') {
      const near = S.units.filter(n => n !== t && !n.dead && n.side !== q.side && d2(n, t) < 9).sort((a, b) => d2(a, t) - d2(b, t) || a.id - b.id).slice(0, 2);
      for (const n of near) { hurt(S, n, q.dmg * 0.5, q.p, 'proj'); ev(S, 'shard', { x: t.x, y: t.y, tx: n.x, ty: n.y }); }
    }
    if (q.card === 'chain') {
      const near = S.units.filter(n => !n.dead && n.side !== q.side && !n.struct && d2(n, t) < 12).sort((a, b) => d2(a, t) - d2(b, t) || a.id - b.id).slice(0, 3);
      if (near.length > 1) for (const n of near) { n.linkT = S.t + sec(4); n.tag = q.id; }
    }
  }
}

// ---------- death ----------
function die(S, u) {
  u.dead = true;
  const K = u.killer >= 0 ? S.players[u.killer] : null;
  if (K && K.side !== u.side) K.kills++;
  if (u.second && !u.struct) {
    u.second = false; u.dead = false; u.hp = u.max * 0.5; u.stun = sec(1); u.burn = 0; ev(S, 'rise', { id: u.id, x: u.x, y: u.y }); return;
  }
  ev(S, 'die', { id: u.id, card: u.card, giant: u.giant, x: u.x, y: u.y, z: u.z, side: u.side, r: u.r, struct: u.struct, p: u.p });
  const me = S.players[u.p];
  if (u.card === 'heart') { S.over = true; S.winner = S.winner === -1 ? 1 - u.side : 2; return; } // both in one tick = draw (2)
  if (u.card === 'hand') { for (const i of S.side[u.side]) S.players[i].wrath = Math.min(100, S.players[i].wrath + 40); }
  if (u.card === 'scabs') { const h = hexAt(u.x, u.y); if (!anchored(S, h, u.side)) flip(S, h, u.side + 1); }
  if (u.card === 'kevin') { splash(S, u, u.x, u.y, u.splash, u.dmg, 'burst'); for (const o of S.units) if (!o.dead && o.side !== u.side && d2(o, u) < 2.5) o.stun = Math.max(o.stun, sec(0.5)); ev(S, 'boom', { x: u.x, y: u.y, r: u.splash, kind: 'kevin' }); }
  if ((u.card === 'brothers' || u.card === 'bolter') && u.link) { const o = byId(S, u.link); if (o) { o.rage = true; o.dmg *= 1.35; ev(S, 'rage', { id: o.id, x: o.x, y: o.y }); } }
  if (u.card === 'hulk') for (const dx of [-0.5, 0.5]) spawn(S, 'maniac', u.p, u.x + dx, u.y, u.mul).dep = 6;
  if (u.toppled) { const x = u.x + u.fx * 1.8, y = u.y + u.fy * 1.8; splash(S, { ...u, air: false }, x, y, 1.9, 290 * u.mul, 'burst'); ev(S, 'boom', { x, y, r: 1.9, kind: 'topple', id: u.id, fx: u.fx, fy: u.fy }); }
  if (!u.struct && !['risen', 'hornet', 'crows', 'kevin'].includes(u.card)) for (const b of S.units) if (b.card === 'bonepit' && !b.dead && b.side !== u.side && d2(b, u) < 20) { spawn(S, 'risen', b.p, u.x, u.y, b.mul).dep = 12; break; }
  if (me && u.card === 'digger') u.link = 0;
}

// ---------- ground ----------
function anchored(S, i, side) { // ground an enemy (of `side`) can never take while the hand or heart holding it lives
  const h = HEXES[i];
  for (const u of S.units) if (!u.dead && u.side !== side) {
    if (u.card === 'hand' && d2(u, h) < 3.7 * 3.7) return true;
    if (u.card === 'heart' && d2(u, h) < 3.4 * 3.4) return true;
  }
  return false;
}
function flip(S, i, o) { if (S.own[i] === o) return; S.own[i] = o; S.cap[i] = 0; S.cut[i] = 0; ev(S, 'flip', { i, o }); }
function claim(S, u, i, rate) {
  const me = u.side + 1;
  if (S.own[i] === me || HEXES[i].r < 0 || anchored(S, i, u.side)) return;
  if (S.units.some(o => !o.dead && o.side !== u.side && !o.fly && !o.struct && hexAt(o.x, o.y) === i)) return;
  S.cap[i] += rate; if (S.cap[i] >= (S.own[i] ? 14 : 8)) flip(S, i, me);
}
function supply(S) { // ground cut off from your heart withers
  for (let s = 0; s < 2; s++) {
    const seen = new Array(HEXES.length).fill(false), q = [];
    for (const h of HEXES) if ((s ? h.r >= 15 : h.r <= 1) && S.own[h.i] === s + 1) { seen[h.i] = true; q.push(h.i); }
    while (q.length) for (const n of HEXES[q.pop()].near) if (!seen[n] && S.own[n] === s + 1) { seen[n] = true; q.push(n); }
    for (const h of HEXES) if (S.own[h.i] === s + 1) { if (seen[h.i]) S.cut[h.i] = 0; else if (++S.cut[h.i] > 8) flip(S, h.i, 0); }
  }
}

// ---------- one step ----------
export function step(S, cmds) {
  S.events = []; S.t++;
  if (S.over) return S;
  if (cmds) for (const c of cmds) applyCmd(S, c);
  const now = S.t, time = now * DT;
  for (const P of S.players) {
    const rate = (time >= T_QUAKE ? 2.6 : time >= T_RUSH ? 2 : 1) * (S.team ? 0.85 : 1) * (P.mods.blood ? 4 : 1);
    P.blood = Math.min(MAX_BLOOD, P.blood + DT / BLOOD_EVERY * rate);
    if (P.mods.free) P.blood = MAX_BLOOD;
    P.wrath = P.mods.wrath ? 100 : Math.min(100, P.wrath + DT * 0.85);
  }
  if (now === sec(T_RUSH)) ev(S, 'phase', { n: 1 });
  if (now === sec(T_QUAKE)) ev(S, 'phase', { n: 2 });
  if (time > T_QUAKE && now % 5 === 0) for (const u of S.units) if (u.card === 'heart') {
    const lost = 2 - S.units.filter(o => o.card === 'hand' && !o.dead && o.side === u.side).length;
    hurt(S, u, u.max * (0.006 + 0.006 * lost) * (1 + (time - T_QUAKE) / 25) * 5 * DT, -1, 'bleed');
  }
  arena(S, now);
  const N = S.units.length;
  for (let k = 0; k < N; k++) { const u = S.units[k]; if (!u.dead) stepUnit(S, u, now); }
  separate(S);
  stepProj(S); stepZones(S, now);
  if (now % 5 === 0) supply(S);
  for (let k = 0; k < S.units.length; k++) { const u = S.units[k]; if (!u.dead && u.hp <= 0) die(S, u); }
  S.units = S.units.filter(u => !u.dead);
  return S;
}

function arena(S, now) {
  const c = now % sec(42), start = now > sec(20) && c === sec(24);
  if (S.arena === 'moor' && start) { S.horn = now + sec(8); ev(S, 'arena', { kind: 'moor' }); }
  if (S.arena === 'marsh' && start) { S.tide = now + sec(5); ev(S, 'arena', { kind: 'marsh' }); for (const h of HEXES) if (h.r >= 7 && h.r <= 9) flip(S, h.i, 0); }
  if (S.arena === 'ossuary') {
    if (start) { const x = rnd(S) < 0.5 ? 4.2 : W - 4.2; S.drop = { x, y: H / 2 }; ev(S, 'arena', { kind: 'ossuary', x, y: H / 2 }); }
    if (S.drop) {
      let b = null, bd = 1.44;
      for (const u of S.units) if (!u.dead && !u.struct && !u.dep) { const d = d2(u, S.drop); if (d < bd) { bd = d; b = u; } }
      if (b) { for (const i of S.side[b.side]) S.players[i].blood = Math.min(MAX_BLOOD, S.players[i].blood + 2); ev(S, 'grab', { x: S.drop.x, y: S.drop.y, side: b.side }); S.drop = null; }
    }
  }
  if (S.arena === 'ashfall' && start) {
    const x = 1.5 + rnd(S) * (W - 3), y = 6.8 + rnd(S) * 4; ev(S, 'arena', { kind: 'ashfall' });
    zone(S, 'star', 0, x, y, 1.7, 1.6, 190, { side: -1 }); zone(S, 'star', 0, W - x, H - y, 1.7, 1.6, 190, { side: -1 });
  }
}

function stepUnit(S, u, now) {
  u.px = u.x; u.py = u.y; u.moving = false;
  if (u.dep > 0) { u.dep--; if (u.dep === 0 && u.card === 'digger' && !u.c) burrow(S, u); return; }
  if (u.life && --u.life <= 0) { u.hp = 0; u.killer = -1; return; }
  if (u.type === undefined && u.struct && u.life) u.hp -= 0; // timed buildings simply expire
  if (u.poss && --u.poss === 0) { u.p = u.op; u.side = S.players[u.p].side; u.op = -1; u.tgt = 0; }
  if (u.burn > 0) { u.burn--; if (now % 5 === 0) hurt(S, u, u.burnD * 0.25, u.burnBy, 'burn'); if (!u.burn) u.burnD = 0; }
  if (u.wing > 0 && --u.wing === 0) u.fly = !!specOf(u.card).fly;
  if (u.blaze > 0) u.blaze--; if (u.haste > 0) u.haste--; if (u.slow > 0) u.slow--; if (u.root > 0) u.root--;
  if (u.ice > 0 && --u.ice === 0) {
    ev(S, 'boom', { x: u.x, y: u.y, r: 2.2, kind: 'ice' });
    for (const o of S.units) if (!o.dead && o.side !== u.side && d2(o, u) < 5.8) { hurt(S, o, 180, u.p, 'spell'); o.stun = Math.max(o.stun, sec(1)); }
  }
  u.z += ((u.fly ? 1 : 0) - u.z) * 0.2;
  if (u.kt > 0) {
    u.kt--; u.x = clamp(u.x + u.kx, u.r, W - u.r); u.y = clamp(u.y + u.ky, u.r, H - u.r);
    if (u.kt === 0 && u.slam) { u.slam = false; splash(S, { ...u, air: false }, u.x, u.y, 1.3, 70 * u.mul, 'burst'); for (const o of S.units) if (!o.dead && o.side !== u.side && !o.struct && d2(o, u) < 2.6) o.stun = Math.max(o.stun, 8); ev(S, 'boom', { x: u.x, y: u.y, r: 1.2, kind: 'slam' }); }
    return;
  }
  if (u.gone) { // digging
    if (u.c > 0) { u.c--; const f = u.side ? -1 : 1; u.y = clamp(u.y + 8 / sec(1.7) * f, 1, H - 1); if (blockedAt(S, u)) u.c = 0; }
    if (u.c === 0) {
      u.gone = false; u.c = -1; ev(S, 'boom', { x: u.x, y: u.y, r: 1.3, kind: 'dig' });
      zone(S, 'tunnel', u.p, u.a, u.b, 0.9, 8, 0, { ex: u.x, ey: u.y }); splash(S, u, u.x, u.y, 1.3, 90 * u.mul, 'burst');
      for (const o of S.units) if (!o.dead && o.side !== u.side && d2(o, u) < 3) o.stun = Math.max(o.stun, sec(o.struct ? 0.5 : 1));
    }
    return;
  }
  if (!u.struct) {
    const hx = hexAt(u.x, u.y), mine = S.own[hx] === u.side + 1;
    if (!u.fly) { claim(S, u, hx, 1); if (u.card === 'corpselight') for (const n of HEXES[hx].near) claim(S, u, n, 1); }
    if (now % 5 === 0) {
      if (mine && u.hp < u.max && groundGiant(S, u.side, u.x) === 'rotwald') u.hp = Math.min(u.max, u.hp + u.max * 0.0025);
      if (!u.fly && S.own[hx] === 2 - u.side && groundGiant(S, 1 - u.side, u.x) === 'vulkar') { const o = S.side[1 - u.side]; hurt(S, u, 3.2, o[0], 'burn'); }
    }
  }
  if (u.stun > 0) { u.stun--; u.wind = 0; return; }

  const slowed = u.slow > 0 || (S.tide > now && u.y > 10.5 && u.y < 15.5 && !u.fly);
  const quick = (u.haste > 0 ? 1.7 : 1) * (u.rage ? 1.5 : 1) * (slowed ? 0.5 : 1);
  const aspd = quick * (u.blaze > 0 ? 1.35 : 1) * (!u.struct && onOwn(S, u, 'ironmaw') ? 1.18 : 1);
  if (u.cd > 0) u.cd -= aspd;
  if (u.struct) { if (building(S, u, now)) return; }
  special(S, u, now);

  let t = byId(S, u.tgt);
  if (t && (!canHit(S, u, t) || dist(u, t) - t.r - u.r > Math.max(u.range + 1, 6))) t = null;
  if (!t || (now + u.id) % 6 === 0 && u.wind <= 0) t = pick(S, u) || (t && !t.struct ? t : null);
  u.tgt = t ? t.id : 0;
  const goal = t || (u.struct ? null : march(S, u));
  if (!goal) return;
  const dx = goal.x - u.x, dy = goal.y - u.y, d = Math.sqrt(dx * dx + dy * dy) || 1, gap = d - goal.r - (u.struct ? 0 : u.r);
  if (u.wind > 0) {
    u.fx = dx / d; u.fy = dy / d;
    if (--u.wind === 0) { if (t) strike(S, u, t); }
    return;
  }
  if (t && gap <= u.range && gap >= u.min - 0.3) {
    u.fx = dx / d; u.fy = dy / d;
    if (u.card === 'gorewheel' && u.a > 0) { strike(S, u, t); u.cd = u.int * TICK; return; }
    if (u.cd <= 0) { u.cd = u.int * TICK; u.wind = Math.max(2, Math.floor(Math.min(0.4, u.int * 0.35) * TICK)); u.at = now; ev(S, 'swing', { id: u.id, card: u.card }); }
    return;
  }
  if (u.struct || u.root > 0) return;
  // walk
  let sp = u.spd * DT * quick * (S.horn > now ? 1.35 : 1) * (onOwn(S, u, 'thalgrim') ? 1.25 : 1) * (u.wing ? 1.3 : 1);
  if (u.card === 'gorewheel') { u.a = Math.min(9, u.a + sp); sp *= 1 + u.a * 0.17; }
  let mx = dx / d, my = dy / d;
  if (!u.fly) {
    const around = (ox, oy, or) => {
      const ax = u.x - ox, ay = u.y - oy, l = Math.sqrt(ax * ax + ay * ay) || 1, R = or + u.r;
      if (l < R + 0.55 && ax * mx + ay * my < 0) {
        let tx = -ay / l, ty = ax / l; if (tx * mx + ty * my < 0 || (tx * mx + ty * my < 0.05 && ox === u.x)) { tx = -tx; ty = -ty; }
        const k = clamp((R + 0.55 - l) / 0.55, 0, 1); mx = mx * (1 - k) + tx * k + ax / l * k * 0.25; my = my * (1 - k) + ty * k + ay / l * k * 0.25;
      }
    };
    around(ROCK.x, ROCK.y, ROCK.r);
    for (const o of S.units) if (o.struct && !o.dead && o !== goal) around(o.x, o.y, o.r);
    const l = Math.sqrt(mx * mx + my * my) || 1; mx /= l; my /= l;
  }
  u.x = clamp(u.x + mx * sp, u.r, W - u.r); u.y = clamp(u.y + my * sp, u.r, H - u.r);
  u.fx = u.fx * 0.7 + mx * 0.3; u.fy = u.fy * 0.7 + my * 0.3; u.moving = true;
}
function blockedAt(S, u) { return S.units.some(o => o.struct && !o.dead && o.side !== u.side && d2(o, u) < (o.r + 1) * (o.r + 1)); }
function burrow(S, u) { u.gone = true; u.a = u.x; u.b = u.y; u.c = sec(1.7); ev(S, 'dig', { x: u.x, y: u.y, id: u.id }); }

function special(S, u, now) {
  const age = now - u.born;
  switch (u.card) {
    case 'drummer': if (age % sec(3.5) === 0) {
      ev(S, 'boom', { x: u.x, y: u.y, r: 3, kind: 'drum', id: u.id });
      for (const o of S.units) if (!o.dead && !o.struct && !o.gone && d2(o, u) < 9) { if (o.side === u.side) o.shield = Math.max(o.shield, 80 * u.mul); else { shove(S, o, u.x, u.y, 1.5); hurt(S, o, 25 * u.mul, u.p, 'burst', u); } }
    } break;
    case 'bloat': if (age % sec(4.5) === sec(1.5)) spawn(S, 'kevin', u.p, u.x, u.y + (u.side ? -0.6 : 0.6), u.mul).dep = 8; break;
    case 'voidpriest': if (now >= u.a) { const t = byId(S, u.tgt); if (t && !t.struct && dist(u, t) < 6.5) { u.a = now + sec(5); zone(S, 'hole', u.p, t.x, t.y, 3, 1.6, 45 * u.mul); u.at = now; } } break;
    case 'hulk': if (now >= u.a) {
      let b = null, bd = 6.2; for (const o of S.units) if (!o.dead && !o.gone && o.side !== u.side) { const d = dist(o, u) - o.r; if (d < bd) { bd = d; b = o; } }
      if (b) { u.a = now + sec(0.5); u.b ^= 1; S.proj.push({ id: S.nextId++, card: 'maniac', src: u.id, p: u.p, side: u.side, x: u.x, y: u.y, px: u.x, py: u.y, sx: u.x, sy: u.y, tid: b.id, tx: b.x, ty: b.y, v: 13 * DT, dmg: 46 * u.mul, splash: 0, lob: false, high: true, born: now }); }
    } break;
    case 'hound': if (!u.a) { const t = byId(S, u.tgt); if (t) { const d = dist(u, t); if (d < 4.2 && d > 1.2) {
      u.a = 1; const dx = (t.x - u.x) / d, dy = (t.y - u.y) / d, L = d + 0.9;
      for (const o of S.units) if (!o.dead && o.side !== u.side && !o.fly) { const px = o.x - u.x, py = o.y - u.y, al = px * dx + py * dy, off = Math.abs(px * dy - py * dx); if (al > -0.3 && al < L + 0.3 && off < 0.7 + o.r) { hurt(S, o, 95 * u.mul, u.p, 'fire', u); o.burn = sec(2); o.burnD = 22 * u.mul; o.burnBy = u.p; } }
      zone(S, 'trail', u.p, u.x + dx * L / 2, u.y + dy * L / 2, 0.8, 1.5, 0, { x0: u.x, y0: u.y, x1: u.x + dx * L, y1: u.y + dy * L });
      if (!t.struct) { u.kx = dx * L / 6; u.ky = dy * L / 6; u.kt = 6; } else { u.kx = dx * (d - t.r - u.r) / 6; u.ky = dy * (d - t.r - u.r) / 6; u.kt = 6; }
      ev(S, 'lunge', { id: u.id, x: u.x, y: u.y });
    } } } break;
  }
}
// returns true when the building does not use the normal attack code
function building(S, u, now) {
  if (u.card === 'heart') {
    if (u.cd <= 0) {
      const near = S.units.filter(o => canHit(S, u, o) && dist(o, u) - o.r < u.range + u.r);
      if (near.length) { u.cd = u.int * TICK; u.at = now; for (const o of near) { hurt(S, o, u.dmg, u.p, 'pulse', u); shove(S, o, u.x, u.y, 0.4); } ev(S, 'boom', { x: u.x, y: u.y, r: u.range + u.r, kind: 'heart' }); }
    }
    return true;
  }
  if (u.card === 'geyser') {
    if (u.cd <= 0) {
      u.cd = u.int * TICK; u.at = now; ev(S, 'boom', { x: u.x, y: u.y, r: 1.7, kind: 'geyser' });
      for (const o of S.units) if (!o.dead && !o.struct && !o.fly && !o.gone && !o.dep && d2(o, u) < (1.7 + o.r) * (1.7 + o.r)) {
        if (o.side === u.side) { if (o.card !== 'hulk' && S.t - (o.jump || -999) > sec(3)) { o.jump = S.t; const f = u.side ? -1 : 1; toss(o, 0, f * Math.min(6.5, Math.max(0, f > 0 ? H - 3 - o.y : o.y - 3)), sec(0.9)); o.slam = true; } }
        else { hurt(S, o, 75 * u.mul, u.p, 'burst'); toss(o, 0, 0, sec(0.7)); }
      }
    }
    return true;
  }
  if (u.card === 'scorch') { // beam (a,b) turns once every 4s; constants are cos/sin of 360/80 degrees
    const c = 0.996917333733128, s = 0.0784590957278449, a = u.a * c - u.b * s, b = u.a * s + u.b * c, l = Math.sqrt(a * a + b * b);
    u.a = a / l; u.b = b / l; u.fx = u.a; u.fy = u.b;
    for (const o of S.units) if (!o.dead && !o.gone && o.side !== u.side && now - (o.lit || -99) > 24) {
      const px = o.x - u.x, py = o.y - u.y, al = px * u.a + py * u.b;
      if (al > 0 && al < u.range + o.r && Math.abs(px * u.b - py * u.a) < o.r + 0.3) { o.lit = now; hurt(S, o, u.dmg, u.p, 'fire', u); }
    }
    return true;
  }
  return false;
}

function separate(S) {
  const U = S.units, n = U.length;
  for (let i = 0; i < n; i++) {
    const a = U[i]; if (a.dead || a.gone || a.kt > 0) continue;
    if (!a.struct && !a.fly) {
      const dx = a.x - ROCK.x, dy = a.y - ROCK.y, l = Math.sqrt(dx * dx + dy * dy) || 0.01, R = ROCK.r + a.r;
      if (l < R) { a.x += dx / l * (R - l); a.y += dy / l * (R - l); }
    }
    for (let j = i + 1; j < n; j++) {
      const b = U[j]; if (b.dead || b.gone || b.kt > 0 || a.fly !== b.fly || (a.struct && b.struct)) continue;
      let dx = b.x - a.x, dy = b.y - a.y; const R = (a.r + b.r) * (a.struct || b.struct ? 1 : 0.92), q = dx * dx + dy * dy;
      if (q >= R * R) continue;
      let l = Math.sqrt(q); if (l < 0.01) { dx = 0.01 * ((a.id & 1) * 2 - 1); dy = 0.005; l = 0.0112; }
      const pen = (R - l) * 0.5, wa = a.struct ? 0 : b.struct ? 2 : 2 * b.mass / (a.mass + b.mass), wb = b.struct ? 0 : a.struct ? 2 : 2 * a.mass / (a.mass + b.mass);
      a.x -= dx / l * pen * wa * 0.5; a.y -= dy / l * pen * wa * 0.5; b.x += dx / l * pen * wb * 0.5; b.y += dy / l * pen * wb * 0.5;
    }
  }
  for (const u of U) if (!u.struct) { u.x = clamp(u.x, u.r, W - u.r); u.y = clamp(u.y, u.r, H - u.r); }
}
function stepProj(S) {
  const keep = [], list = S.proj; S.proj = [];
  for (const q of list) {
    q.px = q.x; q.py = q.y;
    const t = byId(S, q.tid); if (t && !q.lob && !t.gone) { q.tx = t.x; q.ty = t.y; }
    const dx = q.tx - q.x, dy = q.ty - q.y, d = Math.sqrt(dx * dx + dy * dy);
    if (d <= q.v + (t && !q.lob ? t.r * 0.5 : 0)) { q.x = q.tx; q.y = q.ty; land(S, q, q.splash ? (t && t.card === 'obsidian' && d2(t, q) < 1 ? t : null) : t && !t.gone ? t : null); }
    else { q.x += dx / d * q.v; q.y += dy / d * q.v; keep.push(q); }
  }
  S.proj = keep.concat(S.proj);
}
function stepZones(S, now) {
  const list = S.zones; S.zones = [];
  for (const z of list) {
    z.px = z.x; z.py = z.y;
    const age = now - z.born, foes = f => { for (const u of S.units) if (!u.dead && !u.gone && u.side !== z.side && d2(u, z) < (z.rad + u.r) * (z.rad + u.r)) f(u); };
    if (z.kind === 'fire' && age % 5 === 0) foes(u => hurt(S, u, z.dmg * 0.25 * (u.struct ? 0.4 : 1), z.p, 'burn'));
    if (z.kind === 'gunk') foes(u => { u.slow = Math.max(u.slow, 24); });   // it clings for a moment after they wade out
    if (z.kind === 'hole') foes(u => { if (!u.struct && u.mass < 15) { const d = dist(u, z); if (d > 0.3) { u.x += (z.x - u.x) / d * 0.11; u.y += (z.y - u.y) / d * 0.11; } } if (age % 5 === 0) hurt(S, u, z.dmg * 0.25, z.p, 'void'); });
    if (z.kind === 'erupt' && age % 5 === 2) {
      let ox, oy; do { ox = rnd(S) * 2 - 1; oy = rnd(S) * 2 - 1; } while (ox * ox + oy * oy > 1);
      const x = z.x + ox * z.rad, y = z.y + oy * z.rad;
      for (const u of S.units) if (!u.dead && !u.gone && u.side !== z.side && d2(u, { x, y }) < (1.35 + u.r) * (1.35 + u.r)) hurt(S, u, z.dmg * (u.struct ? 0.5 : 1), z.p, 'fire');
      ev(S, 'boom', { x, y, r: 1.35, kind: 'lava' }); zone(S, 'fire', z.p, x, y, 1.1, 3, 40);
    }
    if (z.kind === 'wave') {
      const f = z.side ? -1 : 1; z.y += f * H / sec(2.6);
      for (const u of S.units) if (!u.dead && !u.gone && u.side !== z.side && Math.abs(u.y - z.y) < 0.7) { if (!u.struct && !u.fly && !u.kt) { hurt(S, u, z.dmg, z.p, 'water'); toss(u, 0, f * 4.5, sec(0.8)); } }
      if (age % 4 === 0) for (const h of HEXES) if (Math.abs(h.y - z.y) < 0.9 && !anchored(S, h.i, z.side)) flip(S, h.i, z.side + 1);
    }
    if (z.kind === 'storm') {
      z.y = clamp(z.y + (z.side ? -1 : 1) * 0.055, 1, H - 1);
      if (age % 8 === 0) {
        const near = []; foes(u => near.push(u));
        if (near.length) { const u = near[Math.floor(rnd(S) * near.length)]; hurt(S, u, z.dmg * (u.struct ? 0.6 : 1), z.p, 'zap'); u.stun = Math.max(u.stun, 6); ev(S, 'bolt', { x: u.x, y: u.y }); }
      }
    }
    if (z.kind === 'star' && now + 1 >= z.end) { foes(u => hurt(S, u, z.dmg * (u.struct ? 0.3 : 1), -1, 'fire')); ev(S, 'boom', { x: z.x, y: z.y, r: z.rad, kind: 'star' }); }
    if (z.kind === 'tunnel' && now % 4 === 0) for (const u of S.units) if (!u.dead && u.side === z.side && !u.struct && !u.fly && !u.gone && !u.dep && u.card !== 'digger' && u.card !== 'hulk' && d2(u, z) < 1.3 && S.t - (u.tun || -999) > sec(9)) {
      u.tun = S.t; u.x = u.px = z.ex; u.y = u.py = z.ey; u.tgt = 0; ev(S, 'tunnel', { x: z.x, y: z.y, ex: z.ex, ey: z.ey, id: u.id });
    }
    if (now < z.end) S.zones.push(z);
  }
}

// ---------- tools ----------
export function cloneSim(S) {
  const c = x => x.map(o => ({ ...o }));
  return { ...S, units: c(S.units), proj: c(S.proj), zones: c(S.zones), own: S.own.slice(), cap: S.cap.slice(), cut: S.cut.slice(), players: S.players.map(p => ({ ...p, hand: p.hand.slice(), queue: p.queue.slice() })), events: [], drop: S.drop && { ...S.drop } };
}
const buf = new DataView(new ArrayBuffer(8));
export function hashSim(S) { // bit-exact fingerprint, compared between phones
  let h = 2166136261 | 0; const add = v => { buf.setFloat64(0, v); h = Math.imul(h ^ buf.getInt32(0), 16777619); h = Math.imul(h ^ buf.getInt32(4), 16777619); };
  add(S.t); add(S.rng); for (const u of S.units) { add(u.id); add(u.x); add(u.y); add(u.hp); } for (const p of S.players) { add(p.blood); add(p.wrath); } for (const o of S.own) add(o);
  return h >>> 0;
}
