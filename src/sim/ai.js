// Computer players. They play through the same commands as people and never cheat.
// Easy levels follow instinct; the top levels copy the battle, try several plays and keep the best outcome.
import { CARDS, TICK, W, H } from './data.js';
import { canDeploy, cloneSim, step, costOf } from './sim.js';

export const LEVELS = [
  { name: 'Hungover', wait: 5.5, sloppy: 0.55, look: 0 },
  { name: 'Angry', wait: 3, sloppy: 0.2, look: 0 },
  { name: 'Bloodthirsty', wait: 1.4, sloppy: 0.05, look: 4 },
  { name: 'Unhinged', wait: 0.7, sloppy: 0, look: 8 },
];
export function createAI(pi, level = 1, seed = 1) {
  let s = (seed * 7919 + pi * 104729) | 0, next = 40 + pi * 9;
  const L = LEVELS[level], r = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return function think(S) {
    if (S.over || S.t < next) return null;
    next = S.t + Math.floor(TICK * L.wait * (0.6 + r() * 0.8));
    const opts = options(S, pi, r, L);
    if (!opts.length) { next = S.t + 6; return null; }
    if (L.sloppy && r() < L.sloppy) return opts[Math.floor(r() * opts.length)].cmd || null;
    opts.sort((a, b) => b.v - a.v);
    if (!L.look) return opts[0].v > 0 ? opts[0].cmd : null;
    let best = null, bv = -1e9;
    for (const o of [{ cmd: null, v: 0 }, ...opts.slice(0, L.look)]) {
      const C = cloneSim(S); step(C, o.cmd ? [o.cmd] : null); for (let i = 0; i < 110 && !C.over; i++) step(C);
      // blood saved is worth something, more so when nearly full it is wasted
      const v = score(C, S.players[pi].side) + (o.cmd ? 0 : S.players[pi].blood > 9 ? -160 : 0) + o.v * 2;
      if (v > bv) { bv = v; best = o.cmd; }
    }
    return best;
  };
}
function score(S, side) {
  let v = 0; if (S.over) return S.winner === side ? 1e5 : S.winner === 2 ? 0 : -1e5;
  for (const u of S.units) {
    const k = u.side === side ? 1 : -1;
    if (u.card === 'heart') v += k * (u.hp / u.max) * 3400;
    else if (u.card === 'hand') v += k * (500 + u.hp / u.max * 1100);
    else v += k * (u.hp * 0.22 + u.dmg / u.int * 1.1) * (0.6 + 0.4 * u.hp / u.max);
  }
  for (const p of S.players) v += (p.side === side ? 1 : -1) * p.blood * 62;
  for (const o of S.own) if (o) v += o === side + 1 ? 2.5 : -2.5;
  return v;
}
const val = u => (u.max * 0.25 + u.dmg / u.int) * (0.4 + 0.6 * u.hp / u.max);
function options(S, pi, r) {
  const P = S.players[pi], side = P.side, f = side ? -1 : 1, out = [], Y = v => (side ? H - v : v);
  const foes = S.units.filter(u => !u.dead && u.side !== side && !u.gone), mine = S.units.filter(u => !u.dead && u.side === side && !u.gone);
  const troops = foes.filter(u => !u.struct), pals = mine.filter(u => !u.struct && !u.dep);
  const depth = u => (side ? H - u.y : u.y); // small = close to my heart
  const threat = [0, 1].map(l => troops.filter(u => (u.x < W / 2 ? 0 : 1) === l && depth(u) < 14).reduce((a, u) => a + val(u) * (1.6 - depth(u) / 16), 0) - pals.filter(u => (u.x < W / 2 ? 0 : 1) === l && depth(u) < 15).reduce((a, u) => a + val(u) * 0.8, 0));
  const cluster = (list, rad) => { let b = null, bv = 0; for (const a of list) { let v = 0; for (const o of list) if ((a.x - o.x) ** 2 + (a.y - o.y) ** 2 < rad * rad) v += val(o); if (v > bv) { bv = v; b = a; } } return [b, bv]; };
  if (P.wrath >= 100) {
    const [t, v] = cluster(troops, 3), hand = foes.find(u => u.card === 'hand') || foes.find(u => u.card === 'heart');
    if (t && v > 320) out.push({ v: v / 6, cmd: { p: pi, c: 'wrath', x: t.x, y: t.y } });
    else if (hand && pals.length > 4) out.push({ v: 40, cmd: { p: pi, c: 'wrath', x: hand.x, y: hand.y } });
  }
  const spare = P.blood;
  for (const id of new Set(P.hand)) {
    const C = CARDS[id]; if (costOf(S, pi, id) > spare) continue;
    if (C.type === 'spell') {
      if (id === 'fist' || id === 'hellfire' || id === 'icetomb' || id === 'frenzy' || id === 'wings') {
        const [t, v] = cluster(troops, C.rad); if (t && v > C.cost * 75) out.push({ v: v / 9 - C.cost * 6, cmd: { p: pi, c: id, x: t.x, y: t.y, u: 0 } });
      }
      if (id === 'possess') { const t = troops.slice().sort((a, b) => val(b) - val(a))[0]; if (t && val(t) > 300) out.push({ v: val(t) / 8, cmd: { p: pi, c: id, x: t.x, y: t.y, u: 0 } }); }
      const pal = pals.filter(u => u.hp > u.max * 0.6 && !u.huge && depth(u) > 8).sort((a, b) => val(b) - val(a))[0];
      if (pal && val(pal) > 230) out.push({ v: val(pal) / 12 - 4, cmd: { p: pi, c: id, x: pal.x, y: pal.y, u: pal.id } });
      continue;
    }
    for (let k = 0; k < 4; k++) {
      const lane = k & 1, def = threat[lane] > 60;
      const atk = pals.filter(u => (u.x < W / 2 ? 0 : 1) === lane && depth(u) > 9).sort((a, b) => depth(b) - depth(a))[0];
      const front = troops.filter(u => (u.x < W / 2 ? 0 : 1) === lane && depth(u) < 15).sort((a, b) => depth(a) - depth(b))[0];
      let x = lane ? 10.8 : 3.2, d = 4 + r() * 3, v = 2;
      if (C.type === 'building') { x = lane ? 9 : 5; d = 7.4; v = def ? threat[lane] / 10 : -6; }
      else if (def && front) { x = front.x + (r() - 0.5); d = Math.max(2.6, depth(front) - (C.range > 3 ? 4 : 1.2)); v = 14 + Math.min(40, threat[lane] / 9) - (C.tg ? 25 : 0) + (front.fly && !C.air ? -40 : 0) + (troops.length > 3 && (C.splash || C.n) ? 8 : 0); }
      else if (atk) { x = atk.x + (r() - 0.5) * 1.6; d = depth(atk) - (C.range > 3 ? 2.2 : 0.8); v = 12 + (C.range > 3 || C.fly ? 5 : 0); }
      else { v = P.blood > 8 ? 6 + (C.tg || C.hp > 900 ? 5 : 0) : P.blood > 6 && (C.tg || C.cost < 4) ? 2 : -3; if (P.blood > 8 && C.tg) d = 9; }
      x = Math.max(0.8, Math.min(W - 0.8, x + (r() - 0.5) * 0.8));
      let y = Y(d); for (let i = 0; i < 12 && !canDeploy(S, side, x, y, 0.7); i++) y -= f * 0.7;
      if (canDeploy(S, side, x, y, 0.7)) out.push({ v: v + r() * 3 - C.cost * 0.4, cmd: { p: pi, c: id, x, y } });
    }
  }
  return out.filter(o => o.v > -2);
}
