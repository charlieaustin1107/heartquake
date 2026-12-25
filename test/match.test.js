import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim, step, hashSim, canDeploy } from '../src/sim/sim.js';
import { CARDS, CARD_IDS, GIANT_IDS, WARBANDS, TICK, H, W } from '../src/sim/data.js';
import { createMatch, createMemoryNet, snapshot, restore, cleanCmd, STEP_MS, HASH_STEPS } from '../src/game/match.js';
import { createRoom, joinRoom, cleanName, cleanEntry, cleanStart, cleanState, cleanCode, roomFromUrl, linkFor, MODES, joiner, PART } from '../src/net/net.js';
import { MAX_LEVEL } from '../src/progress.js';

const rng = s => () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
const cfg = (seed, n = 1, mods) => ({ seed, arena: 'moor', players: [0, 1].flatMap(side => Array.from({ length: n }, (_, i) => { const g = GIANT_IDS[(seed + side * 3 + i) % 6]; return { side, giant: g, deck: WARBANDS[g].cards, mods }; })) });
// A clumsy person: a random legal-looking play now and then.
function clumsyPlay(match, p, r) {
  const S = match.S, P = S.players[p], x = r() * W, y = r() * H;
  if (P.wrath >= 100 && r() < 0.5) return match.play({ p, c: 'wrath', x, y });
  const c = P.hand[Math.floor(r() * 4)];
  if (P.blood < CARDS[c].cost) return false;
  if (CARDS[c].type === 'spell') { const f = S.units.filter(u => !u.struct); const t = f[Math.floor(r() * f.length)]; return t ? match.play({ p, c, x: t.x, y: t.y, u: t.side === P.side ? t.id : 0 }) : false; }
  return canDeploy(S, P.side, x, y, 0.7) ? match.play({ p, c, x, y }) : false;
}
// Several devices on one pretend network. Each has its own frame rate and its own clock offset.
function rig(seed, perSide, link, opts = {}) {
  const c = cfg(seed, perSide, opts.mods), net = createMemoryNet({ seed, ...link }), n = perSide * 2, devs = [];
  const humans = opts.humans || Array.from({ length: n }, (_, i) => i), bots = opts.bots || {};
  humans.forEach((p, i) => {
    const transport = i === 0 ? net.host : net.join('d' + p, [p], opts.links && opts.links[i]);
    const d = { p, i, frame: [16, 33, 11, 25][i % 4], offset: i * 977, r: rng(seed * 31 + p), seen: new Map(), desync: [], peer: [], steps: 0, maxSteps: 0, next: 0, quiet: false };
    d.match = createMatch({ cfg: c, local: [p], bots, transport, autoTick: false });
    d.match.onDesync = e => d.desync.push(e);
    d.match.onPeer = e => d.peer.push(e);
    devs.push(d);
  });
  let clock = 0;
  const run = (ms, each) => {
    for (const end = clock + ms; clock < end;) {
      clock += 1; net.advance(1);
      for (const d of devs) {
        if (d.off || clock % d.frame) continue;
        const before = d.match.S.t, out = d.match.update(clock + d.offset);
        d.steps += out.steps; d.maxSteps = Math.max(d.maxSteps, out.steps);
        assert.equal(d.match.S.t - before >= 0, true);
        assert.ok(out.alpha >= 0 && out.alpha <= 1);
        if (out.steps === 1 && d.match.S.t % 5 === 0) d.seen.set(d.match.S.t, hashSim(d.match.S));
        if (!d.quiet && !d.match.result && clock >= d.next) { d.next = clock + 300 + Math.floor(d.r() * 900); clumsyPlay(d.match, d.p, d.r); }
      }
      if (each) each(clock);
      if (opts.stopWhenOver !== false && devs.every(d => d.off || d.match.result)) break;
    }
  };
  // Wherever two devices recorded the same step, their battles must be identical.
  const sameWhereSeen = (from = 0) => {
    let n = 0;
    for (const d of devs.slice(1)) for (const [t, h] of d.seen) if (t >= from && devs[0].seen.has(t)) { assert.equal(h, devs[0].seen.get(t), `device ${d.i} differs at step ${t}`); n++; }
    return n;
  };
  return { net, devs, run, sameWhereSeen, cfg: c };
}

test('offline: a whole battle against the computer, fixed steps, pause, and no spiral', () => {
  const m = createMatch({ cfg: cfg(3), local: [0], bots: { 1: 1 } }), r = rng(3);
  let now = 1000, got = null, events = 0;
  m.onResult = x => { got = x; };
  assert.equal(m.update(now).steps, 0);
  assert.equal(m.update(now += 50).steps, 1);
  assert.equal(m.S.t, 1);
  assert.equal(m.update(now += 20).steps, 0);
  assert.ok(Math.abs(m.update(now += 5).alpha - 0.5) < 1e-9);
  assert.ok(m.update(now += 60000).steps <= 5, 'a long freeze must not spiral');   // the tab was asleep for a minute
  const t = m.S.t;
  assert.equal(m.pause(true), true);
  assert.equal(m.update(now += 500).steps, 0);
  assert.equal(m.play({ c: m.S.players[0].hand[0], x: 3, y: 5 }), false, 'no plays while paused');
  m.pause(false);
  assert.equal(m.update(now += 500).steps, 0, 'time spent paused is not made up');
  assert.equal(m.S.t, t);
  assert.equal(m.play({ p: 1, c: m.S.players[1].hand[0], x: 3, y: 20 }), false, 'cannot play for the other seat');
  assert.equal(m.play({ c: 'nonsense', x: 3, y: 5 }), false);
  assert.equal(m.play({ c: m.S.players[0].hand[0], x: NaN, y: 5 }), false);
  for (let i = 0; i < 400 * TICK && !m.result; i++) { const out = m.update(now += 50); events += out.events.length; if (i % 14 === 0) clumsyPlay(m, 0, r); }
  assert.ok(m.result && got === m.result, 'the battle ended');
  assert.ok([0, 1, 2].includes(m.result.winner));
  assert.equal(m.result.reason, 'heart');
  assert.ok(['win', 'loss', 'draw'].includes(m.result.outcome));
  assert.equal(m.result.stats.length, 2);
  assert.ok(m.result.stats[0].played > 5 && m.result.stats[1].played > 5 && m.result.stats[1].bot && !m.result.stats[0].bot);
  assert.ok(m.result.stats[0].dealt > 0 && events > 100 && m.result.time > 10);
  assert.equal(m.update(now += 50).steps, 0);
  const q = createMatch({ cfg: cfg(4), local: [0], bots: { 1: 0 } });
  q.update(0); q.update(500); q.surrender();
  assert.equal(q.result.outcome, 'loss'); assert.equal(q.result.winner, 1); assert.equal(q.result.reason, 'surrender');
});

test('offline matches with the same seed and plays are the same battle', () => {
  const run = () => { const m = createMatch({ cfg: cfg(9, 2), local: [0], bots: { 1: 2, 2: 1, 3: 0 } }), r = rng(9); for (let i = 0, now = 0; i < 60 * TICK; i++) { m.update(now += 50); if (i % 20 === 0) clumsyPlay(m, 0, r); } return hashSim(m.S); };
  assert.equal(run(), run());
});

test('a full snapshot restores bit for bit and plays on identically', () => {
  for (const seed of [2, 6, 11]) {
    const c = cfg(seed, seed % 2 ? 2 : 1), A = createSim(c), r = rng(seed), plays = S => { const out = []; for (const p of S.players) if (S.t % 15 === p.i * 3) { const x = r() * W, y = r() * H, id = p.hand[Math.floor(r() * 4)]; if (p.wrath >= 100) out.push({ p: p.i, c: 'wrath', x, y }); else if (p.blood >= CARDS[id].cost) out.push({ p: p.i, c: id, x, y, u: 0 }); } return out; };
    let B = null;
    for (let i = 0; i < 300 * TICK && !A.over; i++) {
      if (i > 0 && i % 317 === 0) {
        const text = snapshot(A);
        B = restore(text);
        assert.ok(B, 'restores');
        assert.equal(snapshot(B), text, 'a second snapshot is the same text');
        for (const k of Object.keys(A)) assert.ok(k in B, 'kept ' + k);
        // every field of everything is the same bits (a field that is `undefined` may simply be absent)
        const same = (a, b, where) => {
          if (a && typeof a === 'object') { assert.ok(b && typeof b === 'object' && Array.isArray(a) === Array.isArray(b), where); for (const k in a) if (a[k] !== undefined) same(a[k], b[k], where + '.' + k); for (const k in b) assert.ok(k in a, where + '.' + k + ' appeared'); }
          else assert.ok(Object.is(a, b), `${where}: ${a} became ${b}`);
        };
        same({ ...A, events: [] }, B, 'S');
      }
      const cmds = plays(A);
      step(A, cmds);
      if (B) { step(B, JSON.parse(JSON.stringify(cmds))); assert.equal(hashSim(B), hashSim(A), `seed ${seed} step ${A.t}`); }
    }
    assert.ok(A.over && B.over && A.winner === B.winner);
  }
  // the numbers JSON cannot carry
  const S = createSim(cfg(1)); S.units[0].kx = -0; S.units[0].ky = Infinity; S.units[1].kx = NaN;
  const R = restore(snapshot(S));
  assert.ok(Object.is(R.units[0].kx, -0) && R.units[0].ky === Infinity && Number.isNaN(R.units[1].kx));
  // refilling in place keeps the object
  const T = createSim(cfg(1)); for (let i = 0; i < 50; i++) step(S); S.units[0].kx = S.units[0].ky = S.units[1].kx = 0;
  assert.equal(restore(snapshot(S), T), T); assert.equal(hashSim(T), hashSim(S));
  for (const bad of ['', 'null', '{}', '[1]', '{"t":1}', snapshot(S).slice(0, 900), JSON.stringify({ ...S, units: [{ card: 'x' }] }), JSON.stringify({ ...S, own: [1] })]) assert.equal(restore(bad, T), null);
  assert.equal(hashSim(T), hashSim(S), 'a bad snapshot changes nothing');
});

test('two devices stay identical with delay, jitter and reordering', () => {
  for (const [seed, link] of [[5, { delay: 40, jitter: 0 }], [6, { delay: 90, jitter: 70, reorder: true }], [7, { delay: 260, jitter: 180, reorder: true }]]) {
    const R = rig(seed, 1, link);
    R.run(400000);
    const [a, b] = R.devs;
    assert.ok(a.match.result && b.match.result, 'both finished');
    assert.equal(a.match.result.winner, b.match.result.winner);
    assert.equal(a.match.S.t, b.match.S.t);
    assert.equal(hashSim(a.match.S), hashSim(b.match.S));
    assert.equal(snapshot(a.match.S), snapshot(b.match.S), 'the whole battle is the same, not only its fingerprint');
    assert.deepEqual(a.desync, []); assert.deepEqual(b.desync, []);
    assert.ok(R.sameWhereSeen() > 100, 'compared along the way');
    assert.ok(a.match.result.stats[0].played > 3 && a.match.result.stats[1].played > 3, 'both people got plays through');
    assert.deepEqual(a.match.result.stats.map(s => [s.dealt, s.kills, s.played]), b.match.result.stats.map(s => [s.dealt, s.kills, s.played]));
    assert.notEqual(a.match.result.outcome, b.match.result.winner === 2 ? 'x' : b.match.result.outcome);
    assert.ok(b.maxSteps <= 12);
  }
});

test('four devices (2v2) stay identical with delay, jitter and reordering, each on its own connection', () => {
  const R = rig(8, 2, { delay: 60, jitter: 90, reorder: true }, { links: [null, { delay: 20, jitter: 10 }, { delay: 150, jitter: 120 }, { delay: 320, jitter: 60 }] });
  R.run(400000);
  const h = hashSim(R.devs[0].match.S);
  for (const d of R.devs) {
    assert.ok(d.match.result, 'device ' + d.i + ' finished');
    assert.equal(hashSim(d.match.S), h); assert.equal(d.match.S.t, R.devs[0].match.S.t);
    assert.deepEqual(d.desync, []);
    assert.equal(d.match.result.outcome, d.match.result.winner === 2 ? 'draw' : d.match.S.players[d.p].side === d.match.result.winner ? 'win' : 'loss');
    assert.ok(d.match.result.stats[d.p].played > 3, 'device ' + d.i + ' played');
  }
  assert.ok(R.sameWhereSeen() > 300);
});

test('bots are run by the host only and reach every device (co-op: two people against two bots)', () => {
  const R = rig(12, 2, { delay: 70, jitter: 50, reorder: true }, { humans: [0, 1], bots: { 2: 2, 3: 1 } });
  R.run(400000);
  const [a, b] = R.devs;
  assert.ok(a.match.result && b.match.result);
  assert.equal(snapshot(a.match.S), snapshot(b.match.S));
  assert.ok(a.match.result.stats[2].played > 5 && a.match.result.stats[3].played > 5 && b.match.result.stats[2].bot);
  assert.deepEqual(b.desync, []);
});

test('a client that falls far behind catches up smoothly; a starved one waits and resumes', () => {
  const R = rig(13, 1, { delay: 30, jitter: 10 });
  const [a, b] = R.devs;
  R.run(3000);
  b.off = true; R.run(4000); b.off = false;            // 4 seconds without a frame, messages still arrive
  const behind = a.match.S.t - b.match.S.t;
  assert.ok(behind > 60, 'fell behind');
  b.maxSteps = 0; R.run(2500);
  assert.ok(a.match.S.t - b.match.S.t <= 6, 'caught up');
  assert.ok(b.maxSteps <= 12 && b.maxSteps >= 2);
  b.maxSteps = 0; R.run(3000);
  assert.ok(b.maxSteps <= 2, 'runs at normal pace once level');
  a.off = true; R.run(2000);                           // the host freezes: nothing to run
  assert.ok(b.peer.some(e => e.type === 'stall'));
  const held = b.match.S.t; R.run(500); assert.equal(b.match.S.t, held);
  a.off = false; R.run(2000);
  assert.ok(b.peer.some(e => e.type === 'resume') && b.match.S.t > held);
  assert.deepEqual(b.desync, []); assert.ok(R.sameWhereSeen() > 20);
});

test('a forced divergence is found by the fingerprint and healed by state transfer', () => {
  const R = rig(14, 2, { delay: 80, jitter: 60, reorder: true }, { humans: [0, 2], bots: { 1: 1, 3: 1 } });
  const [a, b] = R.devs;
  R.run(9000);
  assert.deepEqual(b.desync, []);
  const S = b.match.S, keep = S;
  S.units.find(u => u.card === 'heart' && u.side === 0).hp -= 333;          // this phone computed something else
  S.rng ^= 0x5bd1e995;
  const at = S.t;
  R.run(6000);
  assert.equal(b.desync.length, 1, 'healed once');
  assert.ok(b.desync[0].healed && b.desync[0].t > at);
  assert.ok(a.desync.length === 1 && a.desync[0].peer === 'd2');
  assert.equal(b.match.S, keep, 'the battle object is refilled in place');
  const from = b.desync[0].t;
  b.seen.forEach((_, t) => { if (t <= from) b.seen.delete(t); });
  R.run(400000);
  assert.ok(a.match.result && b.match.result);
  assert.equal(snapshot(a.match.S), snapshot(b.match.S));
  assert.equal(b.desync.length, 1);
  assert.ok(R.sameWhereSeen(from + 1) > 50);
  assert.ok(b.match.result.stats[2].played > 3, 'the healed device kept playing');
});

test('a late mismatch right at the end is healed too', () => {
  const R = rig(15, 1, { delay: 50, jitter: 30 }, { stopWhenOver: false, mods: { blood: true } });
  const [a, b] = R.devs;
  R.run(400000);                                        // a first run only to learn when this battle ends
  assert.ok(a.match.result && b.match.result);
  const R2 = rig(15, 1, { delay: 50, jitter: 30 }, { stopWhenOver: false, mods: { blood: true } });
  const [c, d] = R2.devs, endT = a.match.S.t;
  let hit = false;
  R2.run(400000, () => {
    if (!hit && d.match.S.t >= endT - 30) { hit = true; for (const u of d.match.S.units) if (u.card === 'heart') { u.hp = u.max; } }   // the client's hearts refuse to die
    if (c.match.result && d.match.result) R2.devs.forEach(x => { x.off = true; });
  });
  assert.ok(hit && c.match.result && d.match.result, 'both ended');
  assert.equal(c.match.result.winner, d.match.result.winner);
  assert.equal(hashSim(c.match.S), hashSim(d.match.S));
  assert.ok(d.desync.some(e => e.healed));
});

test('a client dropping: their seat becomes a bot, everyone else plays on, and they can come back', () => {
  const R = rig(16, 2, { delay: 60, jitter: 40, reorder: true });
  const [a, b, c, d] = R.devs;
  R.run(8000);
  const played = a.match.S.players[3].played;
  R.net.drop('d3'); d.off = true;
  R.run(200);
  assert.ok(a.match.isBot(3) && !a.match.isBot(1));
  assert.deepEqual(a.peer.filter(e => e.type === 'drop').map(e => e.players), [[3]]);
  R.run(25000);
  assert.ok(b.peer.some(e => e.type === 'drop' && e.players[0] === 3) && b.match.isBot(3), 'the others are told');
  assert.ok(a.match.S.players[3].played > played, 'the bot plays the seat');
  R.net.back('d3'); d.off = false; d.seen.clear();
  R.run(3000);
  assert.ok(!a.match.isBot(3), 'the seat is handed back');
  assert.ok(d.desync.length === 1 && d.desync[0].healed, 'they got the whole battle');
  assert.ok(a.match.S.t - d.match.S.t <= 8, 'and are level again');
  R.net.drop('d2'); c.off = true;                       // this one never returns
  R.run(400000);
  for (const x of [a, b, d]) { assert.ok(x.match.result); assert.equal(hashSim(x.match.S), hashSim(a.match.S)); }
  assert.equal(c.match.result, null);
  assert.ok(a.match.result.stats[2].bot && !a.match.result.stats[3].bot);
  assert.ok(R.sameWhereSeen() > 100);
});

test('the host dropping ends the match cleanly for everyone else', () => {
  const R = rig(17, 2, { delay: 40, jitter: 20 });
  R.run(5000);
  R.net.dropHost(); R.devs[0].off = true;
  R.run(1000);
  for (const d of R.devs.slice(1)) {
    assert.equal(d.match.result.reason, 'host-lost'); assert.equal(d.match.result.winner, -1); assert.equal(d.match.result.outcome, 'none');
    assert.match(d.match.result.message, /host left/i);
    assert.equal(d.match.result.stats.length, 4);
    const t = d.match.S.t; d.match.update(1e7); assert.equal(d.match.S.t, t); assert.equal(d.match.play({ c: d.match.S.players[d.p].hand[0], x: 3, y: 3 }), false);
  }
});

test('surrender online: a duel ends for both at the same step; in a team battle a bot takes the seat', () => {
  const R = rig(18, 1, { delay: 70, jitter: 50, reorder: true });
  R.run(4000); R.devs[1].match.surrender(); R.run(3000);
  const [a, b] = R.devs;
  assert.equal(a.match.result.reason, 'surrender'); assert.equal(a.match.result.outcome, 'win'); assert.equal(b.match.result.outcome, 'loss');
  assert.equal(a.match.S.t, b.match.S.t); assert.equal(hashSim(a.match.S), hashSim(b.match.S));
  const T = rig(19, 2, { delay: 40, jitter: 20 });
  T.run(4000); T.devs[1].match.surrender(); T.devs[1].off = true; T.run(2000);
  assert.equal(T.devs[1].match.result.reason, 'left');
  assert.ok(T.devs[0].match.isBot(1) && !T.devs[0].match.result && T.devs[2].match.isBot(1));
});

test('hostile match data: the host ignores what a client may not do, and a client survives a hostile host', () => {
  const R = rig(20, 1, { delay: 20, jitter: 10 });
  const [a, b] = R.devs, send = m => R.net.host.onMessage(m, 'd1');
  R.run(6000);
  const P0 = a.match.S.players[0], before = P0.played, blood = P0.blood, t0 = a.match.S.t;
  b.quiet = a.quiet = true;
  // plays for the host's seat, junk, wrong types, out of bounds, a flood, a forged surrender for the other seat
  send({ k: 'c', c: { p: 0, c: P0.hand[0], x: 3, y: 4 } });
  send({ k: 'c', c: { p: 0, c: 'wrath', x: 3, y: 4 } });
  send({ k: 'c', c: { p: '1', c: 'scabs', x: 3, y: 20 } });
  send({ k: 'c', c: { p: 1, c: 'scabs', x: '3', y: 20 } });
  send({ k: 'c', c: { p: 1, c: 'scabs', x: 1e9, y: 20 } });
  send({ k: 'c', c: { p: 1, c: '__proto__', x: 3, y: 20 } });
  send({ k: 'c', c: { p: 1, c: 'surrender', x: 3, y: 20 } });
  send({ k: 'c', c: null }); send({ k: 'c' }); send(null); send('x'); send(7); send([]); send({ k: 'toString' }); send({ k: 't', n: 1, c: [] });
  send({ k: 'q', p: 0 });                                         // may only give up their own seat: this ends THEIR battle, see below
  send({ k: 'h', t: -40, h: 1 }); send({ k: 'h', t: 1e12, h: 1 }); send({ k: 'h', t: 'x', h: {} }); send({ k: 'h', t: 41, h: 1 });
  R.net.host.onMessage({ k: 'c', c: { p: 1, c: 'wrath', x: 3, y: 4 } }, 'stranger');
  for (let i = 0; i < 500; i++) send({ k: 'c', c: { p: 1, c: a.match.S.players[1].hand[i % 4], x: 3 + (i % 7), y: 20 } });
  R.run(1000);
  assert.equal(P0.played, before, 'nobody played the host\'s cards');
  assert.ok(P0.blood >= blood);
  assert.ok(a.match.S.players[1].played <= 12, 'a flood buys no extra plays');
  assert.equal(a.match.result.reason, 'surrender'); assert.equal(a.match.result.winner, 0, 'a forged surrender only ever gives up the sender\'s own seat');
  assert.ok(a.match.S.t > t0);
  assert.equal(hashSim(a.match.S), hashSim(b.match.S));
  // a hostile host
  const N = createMemoryNet(), tr = N.join('x', [1]), m = createMatch({ cfg: cfg(21), local: [1], transport: tr, autoTick: false }), bad = [];
  m.onDesync = e => bad.push(e);
  const from = x => tr.onMessage(x, 'host');
  for (const x of [null, 5, 'q', {}, { k: 't' }, { k: 't', n: -1 }, { k: 't', n: 1.5 }, { k: 't', n: 1e9 }, { k: 't', n: 3, c: 'x' }, { k: 's' }, { k: 's', s: '{}', n: 0, c: [] }, { k: 's', s: 'x'.repeat(700000), n: 0, c: [] }, { k: 's', s: snapshot(createSim(cfg(21, 2))), n: 0, c: [] }, { k: 'b', p: 'x' }, { k: 'b', p: [99, -1, 'a'] }, { k: 'e', t: 'x' }]) from(x);
  tr.onMessage({ k: 't', n: 0 }, 'someone else');
  assert.equal(m.update(0).steps, 0); assert.equal(m.update(500).steps, 0);
  assert.equal(m.S.t, 0); assert.equal(bad.filter(e => e.healed).length, 0); assert.equal(bad.length, 4);
  from({ k: 't', n: 0, c: [{ p: 9, c: 'scabs', x: 1, y: 1 }, { p: 0, c: 'nope', x: 1, y: 1 }, 'x', null, { p: 0, c: m.S.players[0].hand[0], x: 3, y: 4, u: 'x', extra: { deep: 1 } }] });
  from({ k: 't', n: 0, c: [{ p: 1, c: 'wrath', x: 1, y: 1 }] });   // a second turn 0 is ignored
  m.update(600); m.update(700);
  assert.equal(m.S.t, 2); assert.equal(m.S.players[0].played, 1); assert.equal(m.S.players[1].played, 0);
  assert.equal(cleanCmd({ p: 0, c: 'scabs', x: 1, y: 2, u: 5, z: 1 }, 2).z, undefined);
  for (const c of [{ p: 2, c: 'scabs', x: 1, y: 1 }, { p: 0.5, c: 'scabs', x: 1, y: 1 }, { p: 0, c: 'scabs', x: -1, y: 1 }, { p: 0, c: 'scabs', x: 1, y: H + 1 }, { p: 0, c: 'scabs', x: Infinity, y: 1 }, { p: 0, c: ['scabs'], x: 1, y: 1 }]) assert.equal(cleanCmd(c, 2), null);
  assert.equal(HASH_STEPS, 2 * TICK); assert.equal(STEP_MS, 50);
});

// ---------- the lobby ----------
test('names, warbands and levels from a peer are checked', () => {
  assert.equal(cleanName('  Gor<script>alert(1)</script>e  '), 'Gorscriptalert1s');
  assert.equal(cleanName('<img src=x onerror=1>'), 'img srcx onerror');
  assert.equal(cleanName('a\u0000b\u202Ec\u200Bd\n\te  f'), 'abcde f');
  assert.equal(cleanName('x'.repeat(5000)).length, 16);
  assert.equal(cleanName('Jörg the Çruel!'), 'Jörg the Çruel!');
  for (const v of [null, undefined, 5, {}, [], '', '   ', '<<<>>>', '\u0007']) assert.equal(cleanName(v), 'Nameless');
  const good = cleanEntry({ name: 'Mad Olaf', giant: 'skarn', deck: WARBANDS.skarn.cards, lv: { wyrm: 7, crows: 99, bloat: -4, hound: 2.5, chain: '9', hellfire: NaN, scabs: 15 }, glv: 400, mods: { god: true, free: 'yes', blood: 1, evil: true } });
  assert.deepEqual(good.deck, WARBANDS.skarn.cards); assert.equal(good.giant, 'skarn');
  assert.equal(good.lv.wyrm, 7); assert.equal(good.lv.crows, MAX_LEVEL); assert.equal(good.lv.bloat, 1); assert.equal(good.lv.hound, 1); assert.equal(good.lv.chain, 1); assert.equal(good.lv.hellfire, 1);
  assert.equal(good.lv.scabs, undefined, 'levels only for cards in the warband');
  assert.equal(Object.keys(good.lv).length, 9); assert.equal(good.glv, MAX_LEVEL); assert.deepEqual(good.mods, { god: true });
  const fair = cleanEntry({ giant: 'skarn', deck: WARBANDS.skarn.cards, lv: { wyrm: 15 }, glv: 15, mods: { god: true } }, true);
  assert.ok(Object.values(fair.lv).every(v => v === 9) && fair.glv === 9); assert.deepEqual(fair.mods, {});
  for (const deck of [null, 'scabs', [], CARD_IDS, CARD_IDS.slice(0, 8), Array(9).fill('scabs'), [...CARD_IDS.slice(0, 8), 'heart'], [...CARD_IDS.slice(0, 8), 'kevin'], [...CARD_IDS.slice(0, 8), { toString: () => 'scabs' }], { length: 9 }]) {
    const e = cleanEntry({ giant: 'nobody', deck });
    assert.equal(e.giant, GIANT_IDS[0]); assert.deepEqual(e.deck, WARBANDS[GIANT_IDS[0]].cards);
  }
  for (const raw of [null, 7, 'x', [], { lv: 'x', mods: 'y', glv: {} }, JSON.parse('{"__proto__":{"giant":"skarn"},"lv":{"__proto__":{"hulk":15}}}')]) { const e = cleanEntry(raw); assert.equal(e.glv, 1); assert.ok(Object.values(e.lv).every(v => v === 1)); assert.equal(e.name, 'Nameless'); }
  const e = cleanEntry(null), start = { g: 3, cfg: { seed: 77, arena: 'marsh', players: [{ side: 0, ...e }, { side: 1, ...e, lv: { hulk: 900 }, glv: -5, mods: { god: 'x' } }] }, you: [1, 1, 7, 'a'], bots: { 0: 99, 1: 2, 5: 1 }, names: ['<b>A</b>', 5] };
  const s = cleanStart(start);
  assert.deepEqual(s.local, [1]); assert.deepEqual(s.bots, { 0: 3 }); assert.deepEqual(s.names, ['bAb', 'Nameless']); assert.equal(s.cfg.players[1].lv.hulk, MAX_LEVEL); assert.equal(s.cfg.players[1].glv, 1); assert.deepEqual(s.cfg.players[1].mods, {});
  createSim(s.cfg);
  for (const bad of [null, {}, { cfg: 1 }, { ...start, cfg: { ...start.cfg, seed: 1.5 } }, { ...start, cfg: { ...start.cfg, arena: 'moon' } }, { ...start, cfg: { ...start.cfg, players: [start.cfg.players[0]] } }, { ...start, cfg: { ...start.cfg, players: [start.cfg.players[0], { ...start.cfg.players[1], side: 0 }] } }, { ...start, cfg: { ...start.cfg, players: [start.cfg.players[0], { ...start.cfg.players[1], deck: ['heart'] }] } }, { ...start, you: [] }, { ...start, you: [5] }, { ...start, cfg: { ...start.cfg, players: Array(3).fill(start.cfg.players[0]) } }]) assert.equal(cleanStart(bad), null);
  const st = cleanState({ mode: '2v2', arena: 'x', fair: 'yes', botLevel: 50, phase: 'pwn', count: 1e9, seats: [{ id: 'p1'.repeat(99), name: '<i>x</i>', giant: 'zz', ready: 1, ping: -5 }, 'junk', null], waiting: ['<u>', 2] });
  assert.equal(st.seats.length, 4); assert.equal(st.seats[0].name, 'ixi'); assert.equal(st.seats[0].ready, false); assert.equal(st.seats[0].id.length, 24); assert.equal(st.seats[1], null);
  assert.equal(st.arena, 'random'); assert.equal(st.fair, false); assert.equal(st.botLevel, 3); assert.equal(st.phase, 'lobby'); assert.equal(st.count, 9); assert.deepEqual(st.waiting, ['u', 'Nameless']);
  for (const bad of [null, {}, { mode: 'toString', seats: [] }, { mode: '1v1' }]) assert.equal(cleanState(bad), null);
  assert.equal(cleanCode(' ab-cd e'), 'ABCDE'); assert.equal(cleanCode('abc'), ''); assert.equal(cleanCode(5), '');
  assert.equal(roomFromUrl('https://x.test/game/?room=qwert#a'), 'QWERT'); assert.equal(roomFromUrl('https://x.test/?room=<script>'), ''); assert.equal(linkFor('QWERT', 'https://x.test/game/?a=1#z'), 'https://x.test/game/?room=QWERT');
});

// A pretend PeerJS: the same events and calls net.js uses, delivered as JSON text on the next turn of the event loop.
function fakeBroker() {
  const peers = new Map(); let n = 0;
  class Emitter { constructor() { this.h = {}; } on(k, f) { (this.h[k] ||= []).push(f); } emit(k, v) { for (const f of (this.h[k] || []).slice()) f(v); } }
  class Conn extends Emitter {
    constructor(peer) { super(); this.peer = peer; this.open = false; this.other = null; }
    send(m) {
      const text = JSON.stringify(m), o = this.other;
      // Real PeerJS sends nothing at all when one JSON message reaches 16 300 bytes, and raises an error on the connection.
      if (Buffer.byteLength(text) >= 16300) { Conn.tooBig = (Conn.tooBig || 0) + 1; return; }
      setImmediate(() => { if (o.open) o.emit('data', JSON.parse(text)); });
    }
    close() { if (!this.open) return; this.open = false; this.emit('close'); const o = this.other; setImmediate(() => { if (o.open) { o.open = false; o.emit('close'); } }); }
  }
  class Peer extends Emitter {
    constructor(id, opts) {
      super(); if (typeof id !== 'string') { opts = id; id = 'anon' + ++n; }
      this.id = id; this.opts = opts; this.open = false; this.disconnected = false; this.destroyed = false; this.conns = [];
      setImmediate(() => {
        if (this.destroyed) return;
        if (Peer.down) return this.emit('error', Object.assign(new Error('Lost connection to server.'), { type: 'network' }));
        if (peers.has(id)) return this.emit('error', Object.assign(new Error('taken'), { type: 'unavailable-id' }));
        peers.set(id, this); this.open = true; this.emit('open', id);
      });
    }
    connect(to) {
      const a = new Conn(to), target = peers.get(to); this.conns.push(a);
      setImmediate(() => {
        if (this.destroyed) return;
        if (!target || target.destroyed || Peer.blocked) return this.emit('error', Object.assign(new Error('Could not connect to peer ' + to), { type: 'peer-unavailable' }));
        const b = new Conn(this.id); a.other = b; b.other = a; target.conns.push(b);
        target.emit('connection', b);
        setImmediate(() => { a.open = b.open = true; b.emit('open'); a.emit('open'); });
      });
      return a;
    }
    reconnect() { this.disconnected = false; }
    destroy() { if (this.destroyed) return; this.destroyed = true; this.open = false; if (peers.get(this.id) === this) peers.delete(this.id); for (const c of this.conns) if (c.open) c.close(); this.emit('close'); }
  }
  return { Peer, peers, Conn };
}
const tick = (n = 1) => new Promise(r => { const go = () => (n-- > 0 ? setImmediate(go) : r()); go(); });
const until = async (f, what) => { if (process.env.DBG) console.error('..', what); for (const end = Date.now() + 5000; Date.now() < end;) { if (f()) return; await tick(); } assert.fail('never happened: ' + what); };
const profile = (name, giant, extra = {}) => ({ name, giant, deck: WARBANDS[giant].cards.slice(), lv: Object.fromEntries(CARD_IDS.map(c => [c, 4])), glv: Object.fromEntries(GIANT_IDS.map(g => [g, 6])), mods: { god: true, free: false }, ...extra });

test('rooms: join by code, seats, ready, countdown, a whole battle, emotes, ping and a rematch', async () => {
  const { Peer } = fakeBroker(), o = { Peer, countMs: 1, pingMs: 5, href: 'https://play.test/hq/', floodLimit: 1e9 };   // the test plays far faster than real time
  const host = await createRoom({ ...o, profile: profile('  Olaf <b>the</b> Wet ', 'vulkar'), code: 'GRIMM' });
  assert.equal(host.code, 'GRIMM'); assert.equal(host.link, 'https://play.test/hq/?room=GRIMM'); assert.ok(host.isHost);
  assert.equal(host.state.seats[0].name, 'Olaf bthe/b Wet'.replace('/', '')); assert.equal(host.state.fair, true); assert.equal(host.state.mode, '1v1');
  assert.match(host.blocker(), /friend/); assert.equal(host.start(), false);
  const guest = await joinRoom('grimm', { ...o, profile: profile('Skarn Fan', 'skarn') });
  assert.equal(guest.code, 'GRIMM'); assert.equal(guest.me, 'p1');
  await until(() => host.state.seats[1] && guest.state.seats[1], 'seated');
  assert.equal(guest.state.seats[1].name, 'Skarn Fan'); assert.equal(guest.state.seats[1].giant, 'skarn'); assert.equal(guest.state.seats[1].glv, 9, 'fair fight shows level 9');
  assert.equal(JSON.stringify(guest.state).includes('deck'), false, 'warbands stay hidden in the lobby');
  assert.match(host.blocker(), /ready/);
  const emotes = [], starts = [];
  host.on('emote', e => emotes.push(['host', e.seat, e.e, e.name])); guest.on('emote', e => emotes.push(['guest', e.seat, e.e, e.name]));
  guest.emote(4); guest.emote(2); host.emote(1); guest.emote(99);
  await until(() => emotes.length >= 4, 'emotes');
  await tick(5);
  assert.deepEqual(emotes.sort(), [['guest', 0, 1, 'Olaf bthe/b Wet'.replace('/', '')], ['guest', 1, 4, 'Skarn Fan'], ['host', 0, 1, 'Olaf bthe/b Wet'.replace('/', '')], ['host', 1, 4, 'Skarn Fan']].sort(), 'relayed to all, rate limited');
  await until(() => guest.ping >= 0 && guest.state, 'ping'); let pinged = false; guest.on('ping', () => { pinged = true; }); await until(() => pinged, 'ping measured');
  // a third person finds the duel full of seats but may wait; switching to 2v2 seats them
  const third = await joinRoom('GRIMM', { ...o, profile: profile('Third', 'noxgar') });
  await until(() => host.state.waiting.length === 1, 'waiting');
  host.setMode('2v2'); await until(() => third.state && third.state.mode === '2v2' && third.state.seats[2], 'reseated');
  assert.equal(third.setSeat(3), true); await until(() => host.state.seats[3] && !host.state.seats[2], 'moved seat');
  third.setSeat(0); third.setSeat(-1); third.setSeat(1e9); third.setSeat('x'); await tick(6);
  assert.equal(host.state.seats[0].host, true); assert.equal(host.state.seats[3].name, 'Third');
  third.leave(); await until(() => !host.state.seats[3], 'left');
  host.setMode('1v1'); host.setFair(false); host.setArena('ossuary');
  host.on('start', s => starts.push(s)); guest.on('start', s => starts.push(s));
  guest.setReady(true); await until(() => host.blocker() === '', 'ready');
  assert.equal(host.start(), true); assert.equal(host.state.phase, 'countdown'); assert.equal(host.state.count, 3);
  guest.setReady(false); await until(() => host.state.phase === 'lobby', 'unready cancels the countdown');
  assert.equal(starts.length, 0);
  guest.setReady(true); await until(() => host.blocker() === '', 'ready again'); host.start();
  await until(() => starts.length === 2, 'both started');
  const [hs, gs] = starts[0].transport.host ? starts : starts.slice().reverse();
  assert.deepEqual(hs.cfg, gs.cfg); assert.deepEqual(hs.local, [0]); assert.deepEqual(gs.local, [1]); assert.deepEqual(hs.names, gs.names);
  assert.equal(hs.cfg.arena, 'ossuary'); assert.equal(hs.cfg.players[1].lv.wyrm, 4); assert.equal(hs.cfg.players[0].glv, 6); assert.deepEqual(hs.cfg.players[0].mods, { god: true }, 'not a fair fight: levels and mods count');
  assert.equal(host.state.phase, 'match');
  const A = createMatch({ ...hs, autoTick: false }), B = createMatch({ ...gs, autoTick: false }), ra = rng(1), rb = rng(2);
  let healed = 0; B.onDesync = () => healed++;
  for (let now = 0, i = 0; !(A.result && B.result) && i < 20000; i++) {
    now += 25; A.update(now); B.update(now + 7);
    if (i % 23 === 0) clumsyPlay(A, 0, ra); if (i % 29 === 0) clumsyPlay(B, 1, rb);
    if (i === 400) B.S.players[0].blood = 0;            // a divergence, over the real room this time
    if (i % 2 === 0) await tick();
    if (i === 3000) B.surrender();
  }
  assert.ok(A.result && B.result, 'the battle ended on both'); assert.equal(A.result.reason, 'surrender');
  assert.equal(A.result.outcome, 'win'); assert.equal(B.result.outcome, 'loss'); assert.equal(hashSim(A.S), hashSim(B.S)); assert.equal(healed, 1);
  assert.ok(A.result.stats[0].played > 3 && A.result.stats[1].played > 3);
  A.close(); B.close();
  guest.rematch(); await until(() => host.state.seats[1].again, 'asked for a rematch');
  host.rematch(); await until(() => guest.state.phase === 'lobby', 'back in the lobby');
  assert.equal(guest.state.seats[1].ready, true); assert.equal(host.blocker(), '');
  host.setMode('coop'); await until(() => guest.state.mode === 'coop', 'co-op');
  guest.setReady(true); await until(() => host.blocker() === '', 'ready for co-op'); host.setBotLevel(3); host.setFair(true);
  await until(() => guest.state.fair && !guest.state.seats[1].ready, 'changing the rules unreadies'); guest.setReady(true); await until(() => host.blocker() === '', 'ready'); host.start();
  await until(() => starts.length === 4, 'co-op started');
  const co = starts[3].transport.host ? starts[3] : starts[2];
  assert.deepEqual(co.cfg.players.map(p => p.side), [0, 0, 1, 1]); assert.deepEqual(co.bots, { 2: 3, 3: 3 }); assert.deepEqual(co.transport.seats, { p1: [1] });
  assert.ok(co.cfg.players.every(p => p.glv === 9 && Object.keys(p.mods).length === 0 && Object.values(p.lv).every(v => v === 9)), 'fair fight');
  assert.equal(co.names.length, 4);
  // the host leaves: the guest is told plainly and its match ends
  const C = createMatch({ ...(starts[3].transport.host ? starts[2] : starts[3]), autoTick: false }); let closed = null; guest.on('closed', e => { closed = e; });
  host.leave(); await until(() => closed, 'closed');
  assert.equal(closed.code, 'lost'); assert.match(closed.message, /host closed/i); assert.equal(C.result.reason, 'host-lost');
  guest.leave(); await tick(20);
});

test('rooms: hostile peers, wrong codes, full rooms, version mismatch, broker down and reconnecting', async () => {
  const { Peer, peers } = fakeBroker(), o = { Peer, countMs: 1, pingMs: 1e6, retryMs: 1, timeout: 400, graceMs: 30 };
  await assert.rejects(joinRoom('ABCDE', o), e => e.code === 'no-room' && /No room with that code/.test(e.message));
  await assert.rejects(joinRoom('12', o), e => e.code === 'no-room');
  Peer.down = true;
  await assert.rejects(createRoom(o), e => e.code === 'broker' && /matchmaking server/.test(e.message));
  await assert.rejects(joinRoom('ABCDE', o), e => e.code === 'broker');
  Peer.down = false;
  const host = await createRoom({ ...o, code: 'BLOOD', profile: profile('Host', 'rotwald'), mode: '2v2' });
  await assert.rejects(createRoom({ ...o, code: 'BLOOD' }), e => e.code === 'full');
  const other = await createRoom(o); assert.match(other.code, /^[A-HJ-NP-Z]{5}$/); other.leave();
  // a raw peer that speaks the protocol badly
  const raw = new Peer({}); await tick(2);
  const talk = async (...msgs) => { const c = raw.connect('heartquake-BLOOD'), got = []; c.on('data', m => got.push(m)); await until(() => c.open, 'raw open'); for (const m of msgs) c.send(m); await tick(8); return { c, got }; };
  let r = await talk({ k: 'seat', s: 1 }, { k: 'ready', r: true }, 'hello', null, 5, { k: 'hello', v: 1 }, { k: 'hello', v: 1, token: 'short' }, { k: 'hello', v: 1, token: 5 });
  assert.deepEqual(r.got, [], 'no hello, no answer'); assert.equal(host.state.seats.filter(Boolean).length, 1);
  r = await talk({ k: 'hello', v: 999, token: 'aaaaaaaaaaaa', entry: {} });
  assert.deepEqual(r.got, [{ k: 'bye', why: 'version' }]);
  r = await talk({ k: 'hello', v: 1, token: 'bbbbbbbbbbbb', entry: { name: '<img onerror=alert(1) src=x>' + 'A'.repeat(999), giant: 'constructor', deck: Array(9).fill('hulk'), lv: { hulk: 1e9 }, glv: 1e9, mods: { god: true, free: true } } });
  assert.equal(r.got[0].k, 'welcome');
  const seat = host.state.seats[1];
  assert.equal(seat.name, 'img onerroralert'); assert.equal(seat.giant, GIANT_IDS[0]); assert.equal(seat.glv, 9);
  const c = r.c;
  for (const m of [{ k: 'seat', s: 0 }, { k: 'seat', s: 4 }, { k: 'seat', s: -1 }, { k: 'seat', s: 2.5 }, { k: 'seat', s: '3' }, { k: 'seat' }, { k: 'emote', e: 99 }, { k: 'emote', e: 'x' }, { k: 'start' }, { k: 'state', state: { mode: '1v1', seats: [] } }, { k: 'welcome' }, { k: 'm', g: 0, d: { k: 'c' } }, { k: 'ready', r: 'yes' }, { k: 'ping', n: 'x', p: -1 }, { k: 'entry', entry: 'x' }, { k: '__proto__' }, { k: 'constructor' }, { k: 'again' }, { k: 'hello', v: 1, token: 'cccccccccccc' }]) c.send(m);
  await tick(10);
  assert.equal(host.state.seats[0].host, true); assert.equal(host.state.seats[1].id, 'p1'); assert.equal(host.state.seats[1].ready, false); assert.equal(host.state.seats[1].name, 'Nameless');
  assert.equal(host.state.phase, 'lobby'); assert.equal(host.state.mode, '2v2'); assert.equal(host.state.seats.filter(Boolean).length, 2);
  c.send({ k: 'seat', s: 3 }); c.send({ k: 'ready', r: true }); await until(() => host.state.seats[3] && host.state.seats[3].ready, 'a proper seat change works');
  // not a fair fight: hostile levels are clamped, mods limited to the real ones, the warband replaced
  host.setFair(false); c.send({ k: 'entry', entry: { giant: 'skarn', deck: [...WARBANDS.skarn.cards.slice(0, 8), 'heart'], lv: { wyrm: 1e9, hulk: 1e9 }, glv: -3, mods: { god: true, admin: true } } }); c.send({ k: 'ready', r: true });
  await until(() => host.blocker() === '', 'ready');
  let started = null; host.on('start', s => { started = s; }); host.start(); await until(() => started, 'started');
  const evil = started.cfg.players[3];
  assert.deepEqual(evil.deck, WARBANDS.skarn.cards); assert.ok(Object.values(evil.lv).every(v => v >= 1 && v <= MAX_LEVEL) && evil.lv.wyrm === MAX_LEVEL && evil.lv.hulk === undefined); assert.equal(evil.glv, 1); assert.deepEqual(evil.mods, { god: true });
  assert.deepEqual(started.bots, { 1: 1, 2: 1 }); assert.deepEqual(started.transport.seats, { p1: [3] });
  createSim(started.cfg);
  // in the match: junk through the room does no harm, a flood gets the sender removed, their seat goes to a bot
  const M = createMatch({ ...started, autoTick: false }); const seen = []; M.onPeer = e => seen.push(e);
  for (let i = 0, now = 0; i < 40; i++) M.update(now += 50);
  c.send({ k: 'm', g: 999, d: { k: 'c', c: { p: 0, c: 'wrath', x: 1, y: 1 } } }); c.send({ k: 'm', g: started.transport.seats && 1, d: { k: 'c', c: { p: 0, c: M.S.players[0].hand[0], x: 3, y: 4 } } }); c.send({ k: 'm', g: 1, d: null }); c.send({ k: 'm' });
  await tick(6); for (let i = 0, now = 2000; i < 20; i++) M.update(now += 50);
  assert.equal(M.S.players[0].played, 0);
  for (let i = 0; i < 600; i++) c.send({ k: 'ping', n: i, p: 1 });
  await until(() => seen.some(e => e.type === 'drop'), 'flood removed'); assert.ok(M.isBot(3));
  await until(() => !c.open, 'kicked');
  M.close(); host.rematch(); assert.equal(host.state.seats.filter(Boolean).length, 1);
  // full: four more want in to a room that holds four connections besides the host
  host.setMode('1v1');
  const guests = []; for (let i = 0; i < 4; i++) guests.push(await joinRoom('BLOOD', { ...o, profile: profile('G' + i, 'skarn') }));
  await assert.rejects(joinRoom('BLOOD', o), e => e.code === 'full' && /full/.test(e.message));
  assert.equal(host.state.waiting.length, 3);
  for (const g of guests.slice(1)) g.leave();
  await until(() => host.state.waiting.length === 0, 'left');
  // reconnecting: the connection dies, the guest comes back by itself and keeps its seat
  const g = guests[0], notes = []; g.on('peer', e => notes.push(e.type)); host.on('peer', e => notes.push('host:' + e.type));
  g.setReady(true); await until(() => host.state.seats[1].ready, 'ready');
  const hp = peers.get('heartquake-BLOOD'); hp.conns.filter(x => x.open).forEach(x => x.close());
  await until(() => notes.includes('reconnected') && host.state.seats[1] && !host.state.seats[1].away, 'reconnected');
  assert.ok(notes.includes('reconnecting') && notes.includes('host:away') && notes.includes('host:back')); assert.equal(host.state.seats[1].id, g.me); assert.equal(host.state.seats[1].name, 'G0');
  // and when the host is really gone, the guest gives up with a plain message
  let closed = null; g.on('closed', e => { closed = e; });
  Peer.blocked = true; hp.conns.filter(x => x.open).forEach(x => x.close());
  await until(() => closed, 'gave up');
  assert.equal(closed.code, 'lost'); assert.match(closed.message, /Lost the connection to the host/);
  await new Promise(r => setTimeout(r, 60)); assert.equal(host.state.seats[1], null, 'the seat is freed after the grace time');
  host.leave(); raw.destroy(); await new Promise(r => setTimeout(r, 200));
  assert.ok(Object.keys(MODES).length === 3);
});

test('rooms: a big battle crosses the message size limit in parts; a guest whose page reloads gets seat and battle back; a silent guest is replaced', async () => {
  // parts: order, limits and junk
  const j = joiner(4), big = { k: 'm', d: 'x'.repeat(PART * 2 + 10) }, text = JSON.stringify(big), parts = [];
  for (let i = 0; i < 3; i++) parts.push({ k: 'part', id: 7, i, n: 3, s: text.slice(i * PART, (i + 1) * PART) });
  assert.deepEqual(j({ k: 'x' }), { k: 'x' }); assert.equal(j(parts[0]), null); assert.equal(j(parts[1]), null); assert.deepEqual(j(parts[2]), big);
  assert.equal(j(parts[1]), null, 'a part without its start'); assert.equal(j(parts[0]), null); assert.equal(j(parts[2]), null, 'out of order drops the lot'); assert.equal(j(parts[1]), null);
  for (const bad of [{ k: 'part' }, { k: 'part', id: 1, i: 0, n: 99, s: '' }, { k: 'part', id: 1, i: 0, n: 2, s: 5 }, { k: 'part', id: 1, i: 0, n: 2, s: 'y'.repeat(PART + 1) }, { k: 'part', id: 1.5, i: 0, n: 2, s: '' }]) assert.equal(j(bad), null);
  assert.equal(j({ k: 'part', id: 2, i: 0, n: 2, s: '{"k":"pa' }), null); assert.equal(j({ k: 'part', id: 2, i: 1, n: 2, s: 'rt"}' }), null, 'parts cannot nest');
  assert.equal(j({ k: 'part', id: 3, i: 0, n: 2, s: '{"k":' }), null); assert.equal(j({ k: 'part', id: 3, i: 1, n: 2, s: 'oops' }), null, 'broken text');

  const { Peer, peers, Conn } = fakeBroker(), o = { Peer, countMs: 1, pingMs: 20, silenceMs: 400, retryMs: 1, timeout: 400, floodLimit: 1e9 };
  const rich = { mods: { free: true, blood: true, wrath: true, god: true } };
  const host = await createRoom({ ...o, code: 'PARTS', profile: profile('Host', 'rotwald', rich), fair: false });
  let guest = await joinRoom('PARTS', { ...o, token: 'the-same-tab-token', profile: profile('Guest', 'skarn', rich) });
  let hs = null, gs = null; host.on('start', s => { hs = s; }); guest.on('start', s => { gs = s; });
  guest.setReady(true); await until(() => host.blocker() === '', 'ready'); host.start(); await until(() => hs && gs, 'started');
  const A = createMatch({ ...hs, autoTick: false }); let B = createMatch({ ...gs, autoTick: false }); const ra = rng(3), rb = rng(4);
  let now = 0, healed = 0; B.onDesync = e => { if (e.healed) healed++; };
  const run = async (n, play = true) => { for (let i = 0; i < n; i++) { now += 25; A.update(now); B.update(now + 7); if (play && i % 5 === 0) { clumsyPlay(A, 0, ra); clumsyPlay(B, 1, rb); } if (i % 2 === 0) await tick(); } };
  await run(1600);
  assert.ok(snapshot(A.S).length > 30000, 'a battle far bigger than one message may be: ' + snapshot(A.S).length);
  // 1. a divergence in a big battle is healed through the room
  B.S.players[0].blood = 0; B.S.rng ^= 77;
  await run(200);
  assert.equal(healed, 1, 'healed once'); assert.equal(Conn.tooBig || 0, 0, 'no message was too big to send');
  // 2. the guest's page reloads: the old page is gone without a word, a new one arrives with the tab's token
  const seen = []; A.onPeer = e => seen.push(e.type);
  const old = [...peers.values()].find(p => p.id !== 'heartquake-PARTS'); B.close(); old.destroy();
  await until(() => seen.includes('drop'), 'the host noticed'); assert.ok(A.isBot(1), 'a computer holds the seat meanwhile');
  await run(60, false);
  gs = null; guest = await joinRoom('PARTS', { ...o, silenceMs: 1e9, token: 'the-same-tab-token', profile: profile('Guest', 'skarn', rich) });   // (this page never gives up on a quiet host: part 3 needs it to sit still)
  guest.on('start', s => { gs = s; });
  assert.equal(guest.me, 'p1', 'the same seat'); assert.equal(guest.state.phase, 'match');
  await until(() => gs, 'the battle setup was sent again'); assert.deepEqual(gs.cfg, hs.cfg); assert.deepEqual(gs.local, [1]);
  B = createMatch({ ...gs, autoTick: false });           // made a moment late on purpose: what the host sent meanwhile was kept
  await until(() => seen.includes('back') && B.S.t > 100, 'the whole battle arrived'); assert.ok(!A.isBot(1), 'the seat is handed back');
  await run(100);
  const played = A.S.players[1].played; for (let i = 0; i < 40 && A.S.players[1].played === played; i++) { clumsyPlay(B, 1, rb); await run(10, false); }
  assert.ok(A.S.players[1].played > played, 'the returned guest can play');
  for (let i = 0; i < 400 && A.S.t !== B.S.t; i++) { now += 25; if (A.S.t < B.S.t) A.update(now); else { B.update(now + 7); await tick(); } }
  assert.equal(A.S.t, B.S.t); assert.equal(hashSim(A.S), hashSim(B.S), 'the same battle again');
  assert.equal(Conn.tooBig || 0, 0);
  // 3. the guest goes silent (phone locked): no close event ever comes, yet the seat goes to a computer; when it speaks again it is back
  seen.length = 0;
  const gp = [...peers.values()].find(p => p.id !== 'heartquake-PARTS' && !p.destroyed), gc = gp.conns.find(c => c.open), realSend = gc.send;
  gc.send = () => {};
  await new Promise(r => setTimeout(r, 600)); await run(20, false);
  assert.ok(seen.includes('drop') && A.isBot(1), 'silence counts as a drop: ' + seen);
  gc.send = realSend;
  await until(() => seen.includes('back'), 'speaking again is coming back'); assert.ok(!A.isBot(1));
  A.close(); B.close(); guest.leave(); host.leave(); await new Promise(r => setTimeout(r, 200));
});
