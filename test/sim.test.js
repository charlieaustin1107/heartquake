import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createSim, step, hashSim, cloneSim, canDeploy, imbueTarget } from '../src/sim/sim.js';
import { CARDS, CARD_IDS, GIANT_IDS, ARENA_IDS, WARBANDS, TICK, H, W } from '../src/sim/data.js';
import * as P from '../src/progress.js';

const rng = s => () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
const cfg = (seed, n = 1, arena = 'moor') => ({ seed, arena, players: [0, 1].flatMap(side => Array.from({ length: n }, (_, i) => { const g = GIANT_IDS[(seed + side * 3 + i) % 6]; return { side, giant: g, deck: WARBANDS[g].cards }; })) });
// A clumsy player: random legal plays.
function clumsy(S, r) {
  const out = [];
  for (const p of S.players) if (S.t % 15 === p.i * 3) {
    const x = r() * W, y = r() * H;
    if (p.wrath >= 100) { out.push({ p: p.i, c: 'wrath', x, y }); continue; }
    const c = p.hand[Math.floor(r() * 4)]; if (p.blood < CARDS[c].cost) continue;
    if (CARDS[c].type === 'spell') { const f = S.units.filter(u => !u.struct); const t = f[Math.floor(r() * f.length)]; if (t) out.push({ p: p.i, c, x: t.x, y: t.y, u: t.side === p.side ? t.id : 0 }); }
    else if (canDeploy(S, p.side, x, y, 0.7)) out.push({ p: p.i, c, x, y });
  }
  return out;
}
test('every match ends, stays sane, and replays bit for bit (1v1 and 2v2)', () => {
  for (let seed = 1; seed <= 24; seed++) {
    const c = cfg(seed, seed % 3 === 0 ? 2 : 1, ARENA_IDS[seed % 4]), A = createSim(c), B = createSim(c), r = rng(seed); let n = 0;
    while (!A.over && n++ < 330 * TICK) {
      const cmds = clumsy(A, r); step(A, cmds); step(B, JSON.parse(JSON.stringify(cmds)));
      for (const u of A.units) assert.ok(Number.isFinite(u.x + u.y + u.hp) && u.x >= 0 && u.x <= W && u.y >= 0 && u.y <= H, `${u.card} went bad`);
      assert.ok(A.units.length < 260, 'too many units');
      if (n % 50 === 0) assert.equal(hashSim(A), hashSim(B));
    }
    assert.ok(A.over, 'seed ' + seed + ' never ended');
  }
});
test('cloning does not disturb the original', () => {
  const S = createSim(cfg(5)), r = rng(5); for (let i = 0; i < 600; i++) step(S, clumsy(S, r));
  const h = hashSim(S), C = cloneSim(S); assert.equal(hashSim(C), h); for (let i = 0; i < 100; i++) step(C); assert.equal(hashSim(S), h);
});
test('every card can be played and does something', () => {
  for (const id of CARD_IDS) {
    const S = createSim({ seed: 1, arena: 'moor', players: [{ side: 0, giant: 'vulkar', deck: [id, ...CARD_IDS.filter(c => c !== id).slice(0, 8)], mods: { free: true } }, { side: 1, giant: 'skarn', deck: WARBANDS.skarn.cards, mods: { free: true } }] });
    S.players[0].hand[0] = id; S.players[1].hand[0] = 'coffin';
    step(S, [{ p: 1, c: 'coffin', x: 3, y: 16 }]); for (let i = 0; i < 25; i++) step(S);
    const foe = S.units.find(u => u.card === 'coffin'); foe.a = 0; const n = S.units.length, hp = foe.hp;
    step(S, [CARDS[id].type === 'spell' ? { p: 0, c: id, x: foe.x, y: foe.y } : { p: 0, c: id, x: 3, y: 9 }]);
    assert.ok(S.units.length > n || foe.side === 0 || foe.stun || foe.hp < hp || S.zones.length, id + ' did nothing');
    for (let i = 0; i < 400; i++) step(S);
  }
});
test('spells power up your own fighters', () => {
  for (const [id, ok] of [['fist', u => u.huge], ['icetomb', u => u.ice > 0], ['hellfire', u => u.blaze > 0], ['frenzy', u => u.haste > 0], ['possess', u => u.second], ['wings', u => u.fly]]) {
    const S = createSim(cfg(2)); S.players[0].hand = ['coffin', id, 'scabs', 'crows']; S.players[0].blood = 10; S.players[0].mods = { free: true };
    step(S, [{ p: 0, c: 'coffin', x: 4, y: 9 }]); for (let i = 0; i < 25; i++) step(S);
    const u = S.units.find(x => x.card === 'coffin'); assert.equal(imbueTarget(S, 0, u.x, u.y), u); step(S, [{ p: 0, c: id, x: u.x, y: u.y, u: u.id }]); assert.ok(ok(u), id);
  }
});
test('illegal plays are refused', () => {
  const S = createSim(cfg(3)); S.players[0].hand[0] = 'coffin'; const n = S.units.length;
  step(S, [{ p: 0, c: 'coffin', x: 3, y: 20 }, { p: 0, c: 'nope', x: 3, y: 5 }, { p: 9, c: 'coffin', x: 3, y: 3 }, { p: 0, c: 'coffin', x: NaN, y: 3 }, { p: 0, c: 'wrath', x: 3, y: 3 }]);
  assert.equal(S.units.length, n);
});
test('levels make fighters stronger', () => {
  const S = createSim({ seed: 1, arena: 'moor', players: [{ side: 0, giant: 'vulkar', deck: WARBANDS.vulkar.cards, lv: { coffin: 15 }, glv: 15 }, { side: 1, giant: 'skarn', deck: WARBANDS.skarn.cards }] });
  S.players[0].hand[0] = 'coffin'; step(S, [{ p: 0, c: 'coffin', x: 3, y: 9 }]); assert.ok(S.units.find(u => u.card === 'coffin').max > CARDS.coffin.hp * 2.4);
});
test('battle code uses nothing that differs between phones', () => {
  const src = fs.readFileSync(new URL('../src/sim/sim.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(src, /Math\.(random|sin|cos|tan|atan|atan2|pow|exp|log|hypot|cbrt)|Date|performance|\*\*/);
});
test('rewards, coffins, upgrades and the mod menu', () => {
  const p = P.freshProfile(), r = rng(9);
  const g = P.reward(p, 'win', r); assert.ok(g.gold > 0 && p.coffins[g.coffin] > 0 && p.trophies === 30);
  const l = P.reward(p, 'loss', r); assert.equal(l.coffin, 'pine'); assert.ok(p.trophies >= 0);
  const o = P.openCoffin(p, 'pine', r); assert.equal(o.cards.length, 2); assert.equal(P.openCoffin({ ...p, coffins: { ...p.coffins, black: 0 } }, 'black', r), null);
  assert.equal(P.upgrade({ ...p, gold: 0 }, 'coffin'), false);
  p.gold = 1e9; p.copies.coffin = 1e6; while (P.upgrade(p, 'coffin')); assert.equal(p.lv.coffin, P.MAX_LEVEL);
  P.cheat.maxAll(p); assert.ok(Object.values(p.lv).every(v => v === 15)); P.cheat.coffins(p, 'black'); assert.ok(P.openCoffin(p, 'black', r));
  assert.deepEqual(P.loadout({ ...p, mods: { god: true } }, 0, true).mods, {});
  assert.equal(P.cleanProfile({ gold: 'x', lv: { coffin: 99 }, deck: ['a'] }).lv.coffin, 15); assert.equal(P.cleanProfile(null).gold, 200);
});
