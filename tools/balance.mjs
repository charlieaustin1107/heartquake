// node tools/balance.mjs [matches] [level]: computer players fight with random warbands; prints win rates.
import { createSim, step } from '../src/sim/sim.js'; import { createAI } from '../src/sim/ai.js'; import { CARD_IDS, GIANT_IDS, ARENA_IDS } from '../src/sim/data.js';
const N = +process.argv[2] || 300, lv = +(process.argv[3] ?? 1); let seed = 77; const r = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
const deck = () => { const d = CARD_IDS.slice().sort(() => r() - 0.5).slice(0, 9); return d; };
const st = {}, gs = {}, len = []; let side0 = 0, draws = 0; const add = (o, k, w) => { o[k] ??= [0, 0]; o[k][0] += w; o[k][1]++; };
const t0 = Date.now(); let ticks = 0;
for (let m = 0; m < N; m++) {
  const pl = [0, 1].map(side => ({ side, giant: GIANT_IDS[Math.floor(r() * 6)], deck: deck() })), S = createSim({ seed: m + 1, arena: ARENA_IDS[m % 4], players: pl }), ai = [createAI(0, lv, m), createAI(1, lv, m + 999)];
  while (!S.over && S.t < 6000) { step(S, ai.map(a => a(S)).filter(Boolean)); ticks++; }
  len.push(S.t / 20); if (S.winner === 0) side0++; if (S.winner > 1) draws++;
  pl.forEach((p, i) => { const w = S.winner === i ? 1 : S.winner > 1 ? 0.5 : 0; p.deck.forEach(c => add(st, c, w)); add(gs, p.giant, w); });
}
const show = o => Object.entries(o).map(([k, [w, n]]) => [k, Math.round(w / n * 100)]).sort((a, b) => b[1] - a[1]).map(x => x.join(' ')).join(', ');
len.sort((a, b) => a - b); console.log(`side0 ${side0}/${N} draws ${draws} length p10/50/90 ${len[N * .1 | 0]} ${len[N >> 1]} ${len[N * .9 | 0]}s  ${((Date.now() - t0) / ticks).toFixed(3)} ms/tick`); console.log('CARDS ' + show(st)); console.log('GIANTS ' + show(gs));
