// The match loop: fixed 20 steps a second, local plays, computer players, results, and online lockstep.
//
//   const match = createMatch({ cfg, local: [playerIndex...], bots: { playerIndex: level }, transport });
//   match.S                       the live battle (the same object all match long, also after a heal)
//   match.update(nowMs)           -> { events, alpha, steps, waiting }   call every animation frame; the returned
//                                    object and its events array are reused: read them before the next update
//   match.play({ p, c, x, y, u }) -> true if the play was accepted for sending (the engine has the last word)
//   match.pause(bool)             offline only
//   match.surrender(p)            ends the match as a loss (online team battles: a bot takes the seat instead)
//   match.result                  null until over, then { winner, reason, message, time, outcome, outcomes, stats, hearts }
//   match.onResult(result), match.onDesync(info), match.onPeer(info)   optional callbacks
//   match.close()
//
// Online play is lockstep through the host. Everyone sends plays to the host. Every 2 steps the host sends one
// turn { n, c } (plays of all people and bots). The host sends turns 3 steps (150 ms) before it runs them itself,
// so a device with a normal connection runs level with the host. A device steps only through turns it holds,
// waits when it has none and catches up by running a little faster. Every 2 seconds each device sends a
// fingerprint of its battle to the host; on a mismatch the host sends its whole battle and the device adopts it.
//
// TRANSPORT (net.js provides one; createMemoryNet below is the one for tests):
//   { host: boolean,
//     seats: { peerId: [playerIndex...] },   host only: which players each other device controls
//     send(msg, to),                         client: to the host. host: to one device, or to all without `to`
//     onMessage(msg, from), onDrop(from), onBack(from) }   set by the match; from = peerId, or 'host' on a client
// Messages are plain JSON data. Nothing received is trusted: every field is checked before use.
import { TICK, W, H, CARD_IDS } from '../sim/data.js';
import { createSim, step, hashSim } from '../sim/sim.js';
import { createAI } from '../sim/ai.js';

export const STEP_MS = 1000 / TICK;
export const TURN_STEPS = 2;   // steps per turn
export const LEAD_STEPS = 3;   // the host sends a turn this many steps before running it: the input delay (150 ms)
export const HASH_STEPS = 2 * TICK;
const MAX_STATE = 600000;      // characters: a full battle is about 60 000
const CARD_SET = new Set(CARD_IDS);
const int = v => typeof v === 'number' && v === Math.floor(v);

// ---------- full state transfer ----------
// Plain JSON, except the few numbers JSON cannot carry (-0, NaN, infinities), so a restored battle is bit-exact.
const odd = v => v !== v || v === Infinity || v === -Infinity || (v === 0 && 1 / v < 0);
export function snapshot(S) {
  return JSON.stringify(S, (k, v) => (k === 'events' ? undefined : typeof v === 'number' && odd(v) ? { $n: v === 0 ? '-0' : String(v) } : v));
}
// Returns the restored battle, or null if the text is not a battle. With `into`, that object is refilled in place.
export function restore(text, into) {
  let o;
  try { o = JSON.parse(text, (k, v) => (v && typeof v === 'object' && typeof v.$n === 'string' ? Number(v.$n) : v)); } catch { return null; }
  if (!o || typeof o !== 'object' || !int(o.t) || o.t < 0 || !int(o.rng) || !int(o.nextId)) return null;
  for (const k of ['units', 'proj', 'zones', 'own', 'cap', 'cut', 'players', 'side']) if (!Array.isArray(o[k])) return null;
  if (into && (o.own.length !== into.own.length || o.players.length !== into.players.length)) return null;
  for (const u of o.units) if (!u || typeof u !== 'object' || typeof u.card !== 'string' || !int(u.p) || !o.players[u.p] || !(u.x >= 0 && u.x <= W && u.y >= 0 && u.y <= H) || typeof u.hp !== 'number') return null;
  for (const p of o.players) if (!p || typeof p !== 'object' || !Array.isArray(p.hand) || !Array.isArray(p.queue) || !p.mods || !p.lv) return null;
  o.events = [];
  if (!into) return o;
  for (const k in into) delete into[k];
  return Object.assign(into, o);
}

// A play as plain checked data, or null. `n` = number of players.
export function cleanCmd(c, n) {
  if (!c || typeof c !== 'object' || !int(c.p) || c.p < 0 || c.p >= n) return null;
  if (c.c !== 'wrath' && c.c !== 'surrender' && !CARD_SET.has(c.c)) return null;
  if (typeof c.x !== 'number' || typeof c.y !== 'number' || !(c.x >= 0 && c.x <= W && c.y >= 0 && c.y <= H)) return null;
  return { p: c.p, c: c.c, x: c.x, y: c.y, u: int(c.u) && c.u > 0 && c.u < 1e9 ? c.u : 0 };
}

export function createMatch(o) {
  const cfg = o.cfg, tr = o.transport || null, online = !!tr, host = !online || !!tr.host;
  const local = (o.local || [0]).slice(), S = createSim(cfg), N = S.players.length;
  const ais = [], botLv = [];                    // per player: think function or null (run by the host or offline only)
  for (let i = 0; i < N; i++) { ais.push(null); botLv.push(-1); }
  const setBot = (p, lv) => { botLv[p] = lv; ais[p] = lv >= 0 && host ? createAI(p, Math.max(0, Math.min(3, lv | 0)), cfg.seed) : null; };
  for (const k in o.bots || {}) if (ais[k] !== undefined) setBot(+k, o.bots[k]);

  const pending = [];                            // plays waiting for the next step (offline) or the next turn (host)
  const turns = [];                              // turns[n] = plays, 0 for none, undefined = not here yet
  let emitted = 0, have = 0;                     // host: turns sent. client: turns held in an unbroken run from 0
  let acc = 0, last = -1, paused = false, closed = false, carry = false, callNow = 0, callWall = -1;
  const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  let starved = 0, stalled = false, lastSync = -1e9, endInfo = null, quit = false, wall = 0;
  const evBuf = [], out = { events: evBuf, alpha: 0, steps: 0, waiting: false };
  let timer = null;
  const hashes = new Map(), claims = {}, healed = {}, asked = {}, budget = {};

  const match = {
    S, cfg, local, online, host, result: null, paused: false, onResult: null, onDesync: null, onPeer: null,
    update, play, pause, surrender, close, stats,
    isBot: p => botLv[p] >= 0,
    get turn() { return host ? emitted : have; },
  };

  function stats() {
    return S.players.map(p => ({ p: p.i, side: p.side, giant: p.giant, bot: botLv[p.i] >= 0, local: local.includes(p.i), dealt: Math.round(p.dealt), kills: p.kills, played: p.played }));
  }
  function finish(winner, reason, message) {
    if (match.result) return;
    const outcomes = S.players.map(p => (winner === 2 ? 'draw' : winner < 0 ? 'none' : p.side === winner ? 'win' : 'loss'));
    const hearts = [0, 0];
    for (const u of S.units) if (u.card === 'heart') hearts[u.side] = Math.max(0, u.hp / u.max);
    match.result = { winner, reason, message: message || '', time: S.t / TICK, outcome: local.length ? outcomes[local[0]] : 'none', outcomes, stats: stats(), hearts };
    if (host && online) tr.send({ k: 'e', t: S.t, w: winner, r: reason, h: hashSim(S) });
    if (match.onResult) match.onResult(match.result);
  }

  // ---------- one step, the same on every device ----------
  function one(cmds) {
    if (cmds) for (let i = 0; i < cmds.length; i++) if (cmds[i].c === 'surrender' && !match.result && !S.over) {
      step(S, null); push();
      return finish(1 - S.players[cmds[i].p].side, 'surrender', 'Surrender.');
    }
    step(S, cmds); push();
    if (S.over) finish(S.winner, 'heart');
    else if (online && S.t % HASH_STEPS === 0) fingerprint();
  }
  function push() { const e = S.events; for (let i = 0; i < e.length; i++) evBuf.push(e[i]); out.steps++; }
  function think() { for (let p = 0; p < N; p++) if (ais[p]) { const c = cleanCmd(ais[p](S), N); if (c && c.p === p) pending.push(c); } }

  // ---------- host ----------
  function emit(upTo) {
    while (emitted <= upTo) {
      const c = pending.length ? pending.splice(0, 64) : 0;
      turns[emitted] = c;
      tr.send(c ? { k: 't', n: emitted, c } : { k: 't', n: emitted });
      emitted++;
      for (const id in budget) budget[id] = 0;
    }
  }
  function hostStep() {
    think();
    emit((S.t + LEAD_STEPS) >> 1);
    one(S.t & 1 ? null : turns[S.t >> 1] || null);
  }
  function sendState(id) {
    const n = (S.t + 1) >> 1, c = [];
    for (let i = n; i < emitted; i++) c.push(turns[i] || 0);
    healed[id] = S.t; delete claims[id];
    tr.send({ k: 's', t: S.t, s: snapshot(S), n, c, b: botLv.map(v => v >= 0), e: match.result ? { w: match.result.winner, r: match.result.reason } : 0 }, id);
  }
  function fingerprint() {
    const h = hashSim(S);
    if (!host) return tr.send({ k: 'h', t: S.t, h });
    hashes.set(S.t, h);
    if (hashes.size > 12) hashes.delete(S.t - 12 * HASH_STEPS);
    for (const id in claims) if (claims[id].t === S.t) { const c = claims[id]; delete claims[id]; compare(id, c.t, c.h); }
  }
  function compare(id, t, h) {
    if (hashes.get(t) === h) return;
    sendState(id);
    if (match.onDesync) match.onDesync({ peer: id, t, healed: true });
  }
  function fromClient(m, id) {
    const mine = tr.seats && tr.seats[id];
    if (!mine || !m || typeof m !== 'object') return;
    if (m.k === 'c') {
      const c = cleanCmd(m.c, N);
      if (!c || c.c === 'surrender' || !mine.includes(c.p) || ais[c.p] || match.result) return;
      budget[id] = (budget[id] || 0) + 1;
      if (budget[id] <= 6 && pending.length < 64) pending.push(c);
    } else if (m.k === 'h') {
      if (!int(m.t) || !int(m.h) || m.t <= 0 || m.t % HASH_STEPS || m.t <= (healed[id] ?? -1)) return;
      if (hashes.has(m.t)) compare(id, m.t, m.h);
      else if (m.t > S.t && m.t - S.t <= HASH_STEPS) claims[id] = { t: m.t, h: m.h };
    } else if (m.k === 'y') {
      if (wall - (asked[id] ?? -1e9) < 1000) return;
      asked[id] = wall; sendState(id);
    } else if (m.k === 'q') {
      const p = int(m.p) && mine.includes(m.p) ? m.p : mine[0];
      if (match.result || ais[p]) return;
      if (S.team) seatToBot([p], id, 'left'); else pending.push({ p, c: 'surrender', x: 0, y: 0, u: 0 });
    }
  }
  function seatToBot(players, id, why) {
    const list = players.filter(p => !ais[p]);
    for (const p of list) setBot(p, o.dropLevel ?? 1);
    if (!list.length) return;
    tr.send({ k: 'b', p: list, on: true });
    if (match.onPeer) match.onPeer({ type: why, peer: id, players: list });
  }

  // ---------- client ----------
  function takeTurn(n, c) {
    if (!int(n) || n < 0 || n > 1e6 || turns[n] !== undefined) return;
    let list = 0;
    if (Array.isArray(c) && c.length && c.length <= 64) { list = []; for (const x of c) { const k = cleanCmd(x, N); if (k) list.push(k); } if (!list.length) list = 0; }
    turns[n] = list;
    while (turns[have] !== undefined) have++;
  }
  function askSync() { if (wall - lastSync > 3000) { lastSync = wall; tr.send({ k: 'y' }); } }
  function fromHost(m) {
    if (!m || typeof m !== 'object') return;
    if (m.k === 't') takeTurn(m.n, m.c);
    else if (m.k === 's') {
      if (typeof m.s !== 'string' || m.s.length > MAX_STATE || !int(m.n) || m.n < 0 || !Array.isArray(m.c) || m.c.length > 4096 || !restore(m.s, S)) { if (match.onDesync) match.onDesync({ t: S.t, healed: false }); return; }
      for (let i = 0; i < m.c.length; i++) { turns[m.n + i] = undefined; takeTurn(m.n + i, m.c[i]); }
      have = Math.max(m.n, 0); while (turns[have] !== undefined) have++;
      if (Array.isArray(m.b)) for (let p = 0; p < N; p++) botLv[p] = m.b[p] ? Math.max(botLv[p], 0) : -1;
      acc = 0; stalled = false; starved = 0; endInfo = null;
      if (match.onDesync) match.onDesync({ t: S.t, healed: true });
      if (S.over) finish(S.winner, 'heart');
      else if (m.e && int(m.e.w)) finish(m.e.w, m.e.r === 'surrender' ? 'surrender' : 'heart');
    } else if (m.k === 'b') {
      if (!Array.isArray(m.p)) return;
      const list = m.p.filter(p => int(p) && p >= 0 && p < N);
      for (const p of list) botLv[p] = m.on ? 1 : -1;
      if (match.onPeer) match.onPeer({ type: m.on ? 'drop' : 'back', players: list });
    } else if (m.k === 'e') {
      if (int(m.t) && int(m.h)) endInfo = { t: m.t, h: m.h };
    }
  }
  function clientSteps(dt) {
    const back = have * TURN_STEPS - S.t;                      // steps we hold but have not run
    if (back > 200) askSync();                                 // far behind (the app was asleep): take the host's battle instead
    const speed = back > 40 ? 8 : back > 12 ? 2.5 : Math.max(0.85, Math.min(1.6, 1 + (back - acc / STEP_MS - 2) * 0.06));
    acc += dt * speed;
    let n = 0;
    while (acc >= STEP_MS && S.t < have * TURN_STEPS && n < 12 && !match.result) { acc -= STEP_MS; n++; one(S.t & 1 ? null : turns[S.t >> 1] || null); }
    if (S.t >= have * TURN_STEPS && !match.result) {           // nothing to run: hold the last pose
      if (acc > STEP_MS) acc = STEP_MS;
      starved += dt;
      if (starved > 600 && !stalled) { stalled = true; if (match.onPeer) match.onPeer({ type: 'stall' }); }
    } else {
      if (acc > STEP_MS * 3) acc = STEP_MS * 3;
      if (n) { starved = 0; if (stalled) { stalled = false; if (match.onPeer) match.onPeer({ type: 'resume' }); } }
    }
    if (endInfo && !match.result && S.t >= endInfo.t) askSync(); // the host's battle ended and ours did not
    out.waiting = stalled;
  }

  // ---------- the loop ----------
  function update(now, background) {
    if (!carry) evBuf.length = 0; else if (evBuf.length > 6000) evBuf.length = 0;
    carry = !!background; out.steps = 0; out.waiting = false;
    if (!background && timer) { callNow = now; callWall = clock(); }
    if (last < 0) last = now;
    let dt = now - last; last = now;
    if (!(dt > 0)) dt = 0;
    wall += dt;
    if (closed || paused || match.result) { out.alpha = match.result ? 1 : Math.min(1, acc / STEP_MS); return out; }
    if (online && !host) clientSteps(Math.min(dt, 1000));
    else {
      const max = online ? 30 : 5;                             // never spiral: time we cannot make up is dropped
      acc += Math.min(dt, max * STEP_MS);
      let n = 0;
      while (acc >= STEP_MS && n < max && !match.result) {
        acc -= STEP_MS; n++;
        if (online) hostStep();
        else { think(); one(pending.length ? pending : null); pending.length = 0; }
      }
      if (acc >= STEP_MS) acc = STEP_MS - 0.001;
    }
    out.alpha = match.result ? 1 : Math.min(1, acc / STEP_MS);
    return out;
  }
  function play(cmd) {
    if (closed || paused || match.result || quit || !cmd) return false;
    const c = cleanCmd({ p: cmd.p ?? local[0], c: cmd.c, x: cmd.x, y: cmd.y, u: cmd.u }, N);
    if (!c || c.c === 'surrender' || !local.includes(c.p)) return false;
    if (online && !host) tr.send({ k: 'c', c }); else if (pending.length < 64) pending.push(c); else return false;
    return true;
  }
  function pause(on) { if (online) return false; paused = match.paused = !!on; last = -1; return true; }
  function surrender(p = local[0]) {
    if (match.result || !local.includes(p)) return;
    if (!online) return finish(1 - S.players[p].side, 'surrender', 'You gave up.');
    if (!host) { tr.send({ k: 'q', p }); if (S.team) { quit = true; finish(1 - S.players[p].side, 'left', 'You left the battle.'); } return; }
    if (S.team) { seatToBot([p], 'host', 'left'); quit = true; } else pending.push({ p, c: 'surrender', x: 0, y: 0, u: 0 });
  }
  function close() { closed = true; if (timer) clearInterval(timer); timer = null; if (tr) tr.onMessage = tr.onDrop = tr.onBack = null; }

  if (online) {
    tr.onMessage = (m, from) => { if (closed) return; if (host) fromClient(m, from); else if (from === 'host') fromHost(m); };
    tr.onDrop = from => {
      if (closed) return;
      if (!host) { if (!match.result) finish(-1, 'host-lost', 'The host left the battle. Nobody wins this one.'); if (match.onPeer) match.onPeer({ type: 'host-lost' }); return; }
      const mine = tr.seats && tr.seats[from];
      if (mine && !match.result) seatToBot(mine, from, 'drop');
    };
    tr.onBack = from => {
      if (closed || !host) return;
      const mine = tr.seats && tr.seats[from];
      if (!mine) return;
      const list = mine.filter(p => ais[p]);
      for (const p of list) setBot(p, -1);
      sendState(from);
      if (list.length) { tr.send({ k: 'b', p: list, on: false }); if (match.onPeer) match.onPeer({ type: 'back', peer: from, players: list }); }
    };
    // A hidden browser tab gets no animation frames. The host must keep the battle moving for everyone,
    // so it also ticks from a timer whenever the frames stop.
    if (host && (o.autoTick ?? typeof document !== 'undefined') && typeof setInterval === 'function') {
      // The caller's clock is its own business: continue it from its last frame by real time passed.
      timer = setInterval(() => { const gap = clock() - callWall; if (callWall >= 0 && gap > 300) update(callNow + gap, true); }, 200);
    }
  }
  return match;
}

// ---------- in-memory transport for tests ----------
// const net = createMemoryNet({ delay, jitter, reorder, seed }); net.host -> the host's transport;
// net.join(id, [playerIndex...], { delay, jitter }) -> a client's transport; net.advance(ms) moves time and delivers;
// net.drop(id), net.back(id), net.dropHost(). Messages are copied through JSON, as a real connection would.
export function createMemoryNet({ delay = 0, jitter = 0, reorder = false, seed = 1 } = {}) {
  let now = 0, seq = 0, s = seed | 0, hostUp = true;
  const rand = () => { s = (Math.imul(s, 1103515245) + 12345) | 0; return (s >>> 0) / 4294967296; };
  const queue = [], lastAt = {}, clients = {};
  const post = (key, link, fn, msg) => {
    let at = now + link.delay + rand() * link.jitter;
    if (!reorder) { at = Math.max(at, lastAt[key] || 0); lastAt[key] = at; }
    queue.push({ at, n: seq++, fn, text: JSON.stringify(msg) });
    net.sent++; net.bytes += queue[queue.length - 1].text.length;
  };
  const toClient = (id, msg) => { const c = clients[id]; if (c && c.up && hostUp) post('h>' + id, c.link, m => { if (c.up && hostUp && c.t.onMessage) c.t.onMessage(m, 'host'); }, msg); };
  const host = {
    host: true, seats: {}, onMessage: null, onDrop: null, onBack: null,
    send(msg, to) { if (to !== undefined) toClient(to, msg); else for (const id in clients) toClient(id, msg); },
  };
  const net = {
    host, sent: 0, bytes: 0,
    get now() { return now; },
    join(id, players, link = {}) {
      const c = { up: true, link: { delay: link.delay ?? delay, jitter: link.jitter ?? jitter }, t: null };
      c.t = { host: false, onMessage: null, onDrop: null, onBack: null, send(msg) { if (c.up && hostUp) post(id + '>h', c.link, m => { if (c.up && hostUp && host.onMessage) host.onMessage(m, id); }, msg); } };
      clients[id] = c; host.seats[id] = players.slice();
      return c.t;
    },
    advance(ms) {
      now += ms;
      for (;;) {
        let b = -1;
        for (let i = 0; i < queue.length; i++) if (queue[i].at <= now && (b < 0 || queue[i].at < queue[b].at || (queue[i].at === queue[b].at && queue[i].n < queue[b].n))) b = i;
        if (b < 0) return;
        const m = queue.splice(b, 1)[0];
        m.fn(JSON.parse(m.text));
      }
    },
    drop(id) { const c = clients[id]; if (!c || !c.up) return; c.up = false; if (host.onDrop) host.onDrop(id); },
    back(id) { const c = clients[id]; if (!c || c.up) return; c.up = true; if (host.onBack) host.onBack(id); },
    dropHost() { hostUp = false; for (const id in clients) if (clients[id].up && clients[id].t.onDrop) clients[id].t.onDrop('host'); },
  };
  return net;
}
