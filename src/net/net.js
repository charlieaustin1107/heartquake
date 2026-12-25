// Friend battles: rooms over PeerJS (WebRTC data channels). The player who makes the room is the host; everyone
// else connects to the host only. A room has a 5-letter code (peer id `heartquake-<code>`) and a link `?room=CODE`.
//
//   const room = await createRoom({ profile, mode })        or        await joinRoom(code, { profile })
//   profile: { name, giant, deck, lv, glv, mods }  (progress.js profile fields; sent as plain data and re-checked by the host)
//   room.code, room.link, room.isHost, room.me (your id), room.state (the lobby, below), room.ping (ms, clients)
//   room.on(event, fn) -> off()     events: state(state) start(info) emote({seat,name,e}) ping(ms) peer(info) closed({code,message})
//   room.setProfile(p) room.setSeat(i) room.setReady(bool) room.emote(0..5) room.rematch() room.leave()
//   host only: room.setMode('1v1'|'2v2'|'coop') room.setArena(id|'random') room.setFair(bool) room.setBotLevel(0..3) room.start()
//   start(info): { cfg, local: [playerIndex], bots: { playerIndex: level }, names: [per player], transport }
//                -> createMatch({ cfg: info.cfg, local: info.local, bots: info.bots, transport: info.transport })
//   room.state: { mode, arena, fair, botLevel, phase: 'lobby'|'countdown'|'match', count,
//                 seats: [{ id, name, giant, glv, ready, host, away, ping, again } | null], waiting: [names] }
//   Seats: 1v1 = 2 (one a side); 2v2 = 4 (seats 0,1 against 2,3); coop = 2 on one side against 2 bots.
//   Empty seats in 2v2 and coop are filled with bots at the start. "Fair fight" puts every card and giant on level 9
//   and switches all mods off.
// Options: { Peer (class, for tests), broker: { host, port, path, secure, key }, iceServers, timeout, countMs,
//            floodLimit (messages a second a peer may send, 80), graceMs, retries, retryMs, pingMs, code, href }.
// The broker can also be set with globalThis.HEARTQUAKE_BROKER. By default the public PeerJS broker is used.
// Errors are Error objects with a plain `message` and a `code`: broker, no-room, full, timeout, webrtc, version, lost.
//
// Nothing a peer sends is trusted: every message is checked field by field, names are stripped and cut to 16
// characters, warbands go through validDeck, levels are clamped, and a flood of messages gets the sender removed.
import { GIANT_IDS, ARENA_IDS, WARBANDS } from '../sim/data.js';
import { validDeck, MAX_LEVEL, MODS } from '../progress.js';

export const PROTOCOL = 1;
export const MODES = {
  '1v1': { name: 'Duel', seats: 2, sides: [0, 1], bots: 0, min: 2 },
  '2v2': { name: 'Two a side', seats: 4, sides: [0, 0, 1, 1], bots: 0, min: 2 },
  coop: { name: 'Side by side', seats: 2, sides: [0, 0], bots: 2, min: 1 },
};
export const EMOTES = 6;
export const STUN = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';       // no I or O: they read as 1 and 0
const BOT_NAMES = ['Old Marrow', 'Grudge', 'Wet Tom', 'Skint', 'Uncle Rot', 'Dent'];
const FAIR_LEVEL = 9, MAX_PEERS = 5;
const int = v => typeof v === 'number' && v === Math.floor(v);
const clampInt = (v, a, b, d) => (int(v) ? Math.max(a, Math.min(b, v)) : d);

export const peerIdOf = code => 'heartquake-' + code;
export const cleanCode = v => { const c = typeof v === 'string' ? v.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5) : ''; return c.length === 5 ? c : ''; };
export function randomCode(rand = Math.random) { let c = ''; for (let i = 0; i < 5; i++) c += LETTERS[Math.floor(rand() * LETTERS.length)]; return c; }
export function roomFromUrl(href = typeof location !== 'undefined' ? location.href : '') { try { const v = (new URL(href).searchParams.get('room') || '').trim(); return /^[A-Za-z]{5}$/.test(v) ? v.toUpperCase() : ''; } catch { return ''; } }
export function linkFor(code, href = typeof location !== 'undefined' ? location.href : 'https://example.invalid/') { try { const u = new URL(href); u.search = '?room=' + code; u.hash = ''; return u.toString(); } catch { return '?room=' + code; } }

// ---------- checking what peers send ----------
export function cleanName(v) {
  if (typeof v !== 'string') return 'Nameless';
  // letters, digits, spaces and a little punctuation only: no markup, no control or invisible characters
  const s = v.slice(0, 64).normalize('NFKC').replace(/[^\p{L}\p{N} _.'!?-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16).trim();
  return s || 'Nameless';
}
// A player's loadout as plain checked data: { name, giant, deck, lv, glv, mods }.
export function cleanEntry(raw, fair = false) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const giant = GIANT_IDS.includes(r.giant) ? r.giant : GIANT_IDS[0];
  const deck = validDeck(r.deck) ? r.deck.slice() : WARBANDS[giant].cards.slice();
  const lv = {}, mods = {}, src = r.lv && typeof r.lv === 'object' ? r.lv : {};
  for (const c of deck) lv[c] = fair ? FAIR_LEVEL : clampInt(Object.hasOwn(src, c) ? src[c] : 1, 1, MAX_LEVEL, 1);
  if (!fair && r.mods && typeof r.mods === 'object') for (const k in MODS) if (Object.hasOwn(r.mods, k) && r.mods[k] === true) mods[k] = true;
  return { name: cleanName(r.name), giant, deck, lv, glv: fair ? FAIR_LEVEL : clampInt(r.glv, 1, MAX_LEVEL, 1), mods };
}
// From a progress.js profile to what is sent.
export const entryOf = p => ({ name: p.name, giant: p.giant, deck: p.deck, lv: Object.fromEntries((validDeck(p.deck) ? p.deck : []).map(c => [c, p.lv?.[c] ?? 1])), glv: typeof p.glv === 'object' ? p.glv?.[p.giant] ?? 1 : p.glv, mods: p.mods });
// The start of a battle as the host sent it, checked: null if it cannot be played.
export function cleanStart(m) {
  const c = m && typeof m === 'object' && m.cfg && typeof m.cfg === 'object' ? m.cfg : null;
  if (!c || !int(c.seed) || !ARENA_IDS.includes(c.arena) || !Array.isArray(c.players) || (c.players.length !== 2 && c.players.length !== 4)) return null;
  const n = c.players.length, players = [];
  for (let i = 0; i < n; i++) {
    const p = c.players[i], side = i < n / 2 ? 0 : 1;
    if (!p || typeof p !== 'object' || p.side !== side || !GIANT_IDS.includes(p.giant) || !validDeck(p.deck)) return null;
    const e = cleanEntry(p);
    players.push({ side, giant: e.giant, deck: e.deck, lv: e.lv, glv: e.glv, mods: e.mods });
  }
  const local = Array.isArray(m.you) ? [...new Set(m.you.filter(p => int(p) && p >= 0 && p < n))] : [];
  if (!local.length) return null;
  const bots = {};
  if (m.bots && typeof m.bots === 'object') for (let i = 0; i < n; i++) if (Object.hasOwn(m.bots, i) && !local.includes(i)) bots[i] = clampInt(m.bots[i], 0, 3, 1);
  const names = [];
  for (let i = 0; i < n; i++) names.push(cleanName(Array.isArray(m.names) ? m.names[i] : ''));
  return { cfg: { seed: c.seed | 0, arena: c.arena, players }, local, bots, names, g: clampInt(m.g, 0, 1e9, 0) };
}
// The lobby as the host sent it, checked.
export function cleanState(s) {
  if (!s || typeof s !== 'object' || !Object.hasOwn(MODES, s.mode) || !Array.isArray(s.seats)) return null;
  const M = MODES[s.mode], seats = [];
  for (let i = 0; i < M.seats; i++) {
    const v = s.seats[i];
    seats.push(v && typeof v === 'object' && typeof v.id === 'string' ? { id: v.id.slice(0, 24), name: cleanName(v.name), giant: GIANT_IDS.includes(v.giant) ? v.giant : GIANT_IDS[0], glv: clampInt(v.glv, 1, MAX_LEVEL, 1), ready: v.ready === true, host: v.host === true, away: v.away === true, again: v.again === true, ping: clampInt(v.ping, 0, 9999, 0) } : null);
  }
  return {
    mode: s.mode, arena: ARENA_IDS.includes(s.arena) ? s.arena : 'random', fair: s.fair === true, botLevel: clampInt(s.botLevel, 0, 3, 1),
    phase: s.phase === 'countdown' || s.phase === 'match' ? s.phase : 'lobby', count: clampInt(s.count, 0, 9, 0), seats,
    waiting: Array.isArray(s.waiting) ? s.waiting.slice(0, MAX_PEERS).map(cleanName) : [],
  };
}

// ---------- errors in plain words ----------
function fail(code, message, cause) { const e = new Error(message); e.code = code; if (cause) e.cause = cause; return e; }
export function explain(err, joining) {
  const t = err && err.type;
  if (err && err.code && typeof err.message === 'string' && !t) return err;
  if (t === 'peer-unavailable') return fail('no-room', 'No room with that code. Check the code, or the host has closed the room.', err);
  if (t === 'browser-incompatible') return fail('webrtc', 'This browser cannot play online: it does not allow direct connections (WebRTC).', err);
  if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed' || t === 'disconnected') return fail('broker', 'Cannot reach the matchmaking server. Check your connection and try again.', err);
  if (t === 'negotiation-failed' || t === 'webrtc') return fail('webrtc', joining ? 'Found the room but could not connect to the host. One of your networks is blocking direct connections.' : 'A direct connection failed. One of the networks is blocking it.', err);
  return fail('broker', 'Online play failed: ' + String((err && err.message) || err || 'unknown error').slice(0, 120), err);
}

function emitter() {
  const subs = {};
  return {
    on(k, fn) { (subs[k] ||= []).push(fn); return () => { subs[k] = (subs[k] || []).filter(f => f !== fn); }; },
    emit(k, v) { for (const fn of (subs[k] || []).slice()) { try { fn(v); } catch (e) { if (typeof console !== 'undefined') console.error(e); } } },
  };
}
async function peerClass(opts) {
  if (opts.Peer) return opts.Peer;
  try { return (await import('../../vendor/peerjs.min.js')).Peer; } catch (e) { throw fail('webrtc', 'This browser cannot play online: it does not allow direct connections (WebRTC).', e); }
}
function peerOptions(opts) {
  const b = opts.broker || globalThis.HEARTQUAKE_BROKER || {}, o = { debug: 0, config: { iceServers: opts.iceServers || STUN } };
  for (const k of ['host', 'port', 'path', 'secure', 'key', 'pingInterval']) if (b[k] !== undefined) o[k] = b[k];
  return o;
}
// PeerJS refuses any one message of 16 300 bytes or more on a JSON channel (it raises an error and sends nothing).
// A whole battle is far bigger than that, so a long message travels as numbered parts and is put together again.
export const PART = 5000;                              // characters a part: under the limit even if every one takes 3 bytes
let partId = 0;
const send = (conn, msg) => {
  try {
    if (!conn || !conn.open) return false;
    const text = JSON.stringify(msg);
    if (text.length <= PART) conn.send(msg);
    else { const id = ++partId, n = Math.ceil(text.length / PART); for (let i = 0; i < n; i++) conn.send({ k: 'part', id, i, n, s: text.slice(i * PART, (i + 1) * PART) }); }
    return true;
  } catch { /* the channel died under us: the close event follows */ }
  return false;
};
// One per connection: give it every message; it returns whole messages (parts joined) or null while one is still coming.
export function joiner(maxParts = 200) {
  let cur = null;
  return m => {
    if (!m || typeof m !== 'object' || m.k !== 'part') return m;
    if (!int(m.id) || !int(m.i) || !int(m.n) || m.n < 2 || m.n > maxParts || typeof m.s !== 'string' || m.s.length > PART) { cur = null; return null; }
    if (!cur || cur.id !== m.id) { if (m.i !== 0) return null; cur = { id: m.id, n: m.n, parts: [] }; }
    if (m.i !== cur.parts.length || m.n !== cur.n) { cur = null; return null; }
    cur.parts.push(m.s);
    if (cur.parts.length < cur.n) return null;
    const text = cur.parts.join(''); cur = null;
    try { const v = JSON.parse(text); return v && typeof v === 'object' && v.k !== 'part' ? v : null; } catch { return null; }
  };
}
const token = () => { let s = ''; for (let i = 0; i < 4; i++) s += Math.floor(Math.random() * 0x100000000).toString(36); return s; };
const seed32 = () => { try { const a = new Int32Array(1); crypto.getRandomValues(a); return a[0]; } catch { return (Math.random() * 0x100000000) | 0; } };

// ---------- host ----------
export async function createRoom(opts = {}) {
  const Peer = await peerClass(opts), timeout = opts.timeout || 12000;
  let peer = null, code = '';
  for (let tries = 0; ; tries++) {                       // a code that is taken: pick another
    code = opts.code ? cleanCode(opts.code) : randomCode();
    if (!code) throw fail('no-room', 'A room code is 5 letters.');
    try {
      peer = await new Promise((res, rej) => {
        const p = new Peer(peerIdOf(code), peerOptions(opts));
        const t = setTimeout(() => { p.destroy(); rej(fail('timeout', 'The matchmaking server did not answer. Check your connection and try again.')); }, timeout);
        p.on('open', () => { clearTimeout(t); res(p); });
        p.on('error', e => { clearTimeout(t); if (!p.open) { p.destroy(); rej(e); } });
      });
      break;
    } catch (e) {
      if (e && e.type === 'unavailable-id' && !opts.code && tries < 4) continue;
      if (e && e.type === 'unavailable-id') throw fail('full', 'That room code is already in use.', e);
      throw explain(e, false);
    }
  }

  const flood = opts.floodLimit ?? 80;
  const E = emitter(), peers = new Map();                // id -> { id, conn, token, entry, seat, ready, again, away, ping, n, at, grace }
  const me = { id: 'host', conn: null, entry: cleanEntry(opts.profile ? entryOf(opts.profile) : null), seat: 0, ready: false, again: false, away: false, ping: 0 };
  const L = { mode: Object.hasOwn(MODES, opts.mode) ? opts.mode : '1v1', arena: 'random', fair: opts.fair !== false, botLevel: 1, phase: 'lobby', count: 0 };
  let nextId = 1, stale = false, closed = false, countTimer = null, pingTimer = null, brokerTimer = null, game = 0, transport = null, seatsOf = {}, started = null;
  const everyone = () => [me, ...peers.values()];
  const seated = i => everyone().find(p => p.seat === i) || null;
  const freeSeat = () => { for (let i = 0; i < MODES[L.mode].seats; i++) if (!seated(i)) return i; return -1; };

  function view() {
    const M = MODES[L.mode], seats = [];
    for (let i = 0; i < M.seats; i++) { const p = seated(i); seats.push(p ? { id: p.id, name: p.entry.name, giant: p.entry.giant, glv: L.fair ? FAIR_LEVEL : p.entry.glv, ready: p.ready, host: p === me, away: p.away, again: p.again, ping: p.ping } : null); }
    return { ...L, seats, waiting: everyone().filter(p => p.seat < 0).map(p => p.entry.name) };
  }
  function sync() {
    if (closed) return;
    stale = false; room.state = view();
    for (const p of peers.values()) send(p.conn, { k: 'state', state: room.state });
    E.emit('state', room.state);
  }
  function stopCount() { if (countTimer) clearInterval(countTimer); countTimer = null; if (L.phase === 'countdown') { L.phase = 'lobby'; L.count = 0; } }
  function changed() { stopCount(); sync(); }
  function remove(p, why) {
    if (!peers.has(p.id)) return;
    peers.delete(p.id); clearTimeout(p.grace);
    if (why) send(p.conn, { k: 'bye', why });
    const c = p.conn; p.conn = null;
    if (c) setTimeout(() => { try { c.close(); } catch { /* already gone */ } }, why ? 200 : 0);
    if (L.phase === 'match') { if (!p.away && transport && transport.onDrop) transport.onDrop(p.id); sync(); } else changed();
    E.emit('peer', { type: 'left', id: p.id, name: p.entry.name });
  }
  function lost(p) {                                     // the connection closed without a goodbye: maybe they come back
    if (!peers.has(p.id) || p.away) return;
    p.away = true; p.conn = null; p.idle = null; p.ready = false;
    if (L.phase === 'match') { if (transport && transport.onDrop) transport.onDrop(p.id); p.grace = setTimeout(() => remove(p), 120000); sync(); } else { p.grace = setTimeout(() => remove(p), opts.graceMs ?? 8000); changed(); }
    E.emit('peer', { type: 'away', id: p.id, name: p.entry.name });
  }

  // A phone that locks its screen or walks out of signal goes silent long before its connection closes (that can
  // take half a minute). Each player pings every 2 seconds: after 10 seconds of nothing the seat counts as dropped.
  // If the same connection speaks again, the player is simply back.
  function silent(p) { const c = p.conn; lost(p); if (peers.has(p.id)) p.idle = c; }
  function revive(p, conn) {
    clearTimeout(p.grace); p.conn = conn; p.idle = null; p.away = false; p.seen = Date.now();
    if (L.phase === 'match' && seatsOf[p.id] && transport && transport.onBack) transport.onBack(p.id);
    E.emit('peer', { type: 'back', id: p.id, name: p.entry.name });
    sync();
  }
  function hello(conn, m) {
    if (m.v !== PROTOCOL) { send(conn, { k: 'bye', why: 'version' }); return null; }
    const tk = typeof m.token === 'string' && m.token.length >= 8 && m.token.length <= 40 ? m.token : '';
    if (!tk) return null;
    let p = [...peers.values()].find(x => x.token === tk);
    if (p) {                                             // someone we know, back after a drop
      clearTimeout(p.grace);
      const old = p.conn || p.idle; p.conn = conn; p.idle = null; p.seen = Date.now();
      if (old && old !== conn) { send(old, { k: 'bye', why: 'moved' }); setTimeout(() => { try { old.close(); } catch { /* gone */ } }, 200); }
      p.away = false;
      send(conn, { k: 'welcome', you: p.id, state: view(), g: game, resume: L.phase === 'match' });
      if (L.phase === 'match' && seatsOf[p.id]) {
        // A page that was reloaded mid-battle knows nothing: give it the battle's setup again, then the battle itself.
        if (started && m.g !== game) send(conn, { k: 'start', g: game, cfg: started.cfg, bots: started.bots, names: started.names, you: seatsOf[p.id] });
        if (transport && transport.onBack) transport.onBack(p.id);   // the match hands the seat back and sends the whole battle
      }
      E.emit('peer', { type: 'back', id: p.id, name: p.entry.name });
      sync();
      return p;
    }
    if (peers.size >= MAX_PEERS - 1) { send(conn, { k: 'bye', why: 'full' }); return null; }
    p = { id: 'p' + nextId++, conn, token: tk, entry: cleanEntry(m.entry), seat: -1, ready: false, again: false, away: false, ping: 0, n: 0, at: 0, grace: null, seen: Date.now(), idle: null };
    if (L.phase !== 'match') p.seat = freeSeat();
    peers.set(p.id, p);
    send(conn, { k: 'welcome', you: p.id, state: view(), g: game });
    E.emit('peer', { type: 'joined', id: p.id, name: p.entry.name });
    changed();
    return p;
  }
  function onData(p, m) {
    const now = Date.now();                              // flood guard: 80 messages a second is far more than play needs
    if (now - p.at > 1000) { p.at = now; p.n = 0; }
    if (++p.n > flood) { if (p.n > flood * 5) remove(p, 'flood'); return; }
    switch (m.k) {
      case 'm': if (m.g === game && transport && transport.onMessage && seatsOf[p.id]) transport.onMessage(m.d, p.id); break;
      case 'ping': { const v = clampInt(m.p, 0, 9999, p.ping); if (Math.abs(v - p.ping) > 15) { p.ping = v; stale = true; } } send(p.conn, { k: 'pong', n: clampInt(m.n, 0, 1e9, 0) }); break;
      case 'entry': if (L.phase !== 'lobby') break; p.entry = cleanEntry(m.entry); p.ready = false; changed(); break;
      case 'seat': if (L.phase !== 'lobby' || !int(m.s) || m.s < 0 || m.s >= MODES[L.mode].seats || seated(m.s)) break; p.seat = m.s; p.ready = false; changed(); break;
      case 'ready': if (L.phase === 'match' || p.seat < 0) break; p.ready = m.r === true; if (p.ready) sync(); else changed(); break;
      case 'again': if (L.phase !== 'match') break; p.again = true; sync(); break;
      case 'emote': {
        if (!int(m.e) || m.e < 0 || m.e >= EMOTES || p.seat < 0 || now - (p.emoteAt || 0) < 1500) break;
        p.emoteAt = now; shout(p, m.e); break;
      }
      case 'bye': remove(p); break;
    }
  }
  function shout(p, e) {
    const msg = { k: 'emote', seat: p.seat, e };
    for (const q of peers.values()) send(q.conn, msg);
    E.emit('emote', { seat: p.seat, name: p.entry.name, e });
  }
  peer.on('connection', conn => {
    let p = null;
    const wait = setTimeout(() => { if (!p) { try { conn.close(); } catch { /* gone */ } } }, 6000);   // must say hello
    conn.on('data', m => {
      if (closed || !m || typeof m !== 'object' || typeof m.k !== 'string') return;
      if (!p) { if (m.k === 'hello') { p = hello(conn, m); if (!p) setTimeout(() => { try { conn.close(); } catch { /* gone */ } }, 300); else clearTimeout(wait); } return; }
      if (p.conn === conn) { p.seen = Date.now(); onData(p, m); }
      else if (p.away && p.idle === conn && peers.has(p.id)) { revive(p, conn); onData(p, m); }
    });
    conn.on('close', () => { clearTimeout(wait); if (p && p.conn === conn) lost(p); else if (p && p.idle === conn) p.idle = null; });
    conn.on('error', () => { if (p && p.conn === conn) lost(p); });
  });
  // Losing the matchmaking server does not break connections that already exist, but nobody new can join: reconnect.
  peer.on('disconnected', () => {
    if (closed || brokerTimer) return;
    E.emit('peer', { type: 'broker-lost' });
    brokerTimer = setInterval(() => { if (closed || !peer.disconnected) { clearInterval(brokerTimer); brokerTimer = null; if (!closed) E.emit('peer', { type: 'broker-back' }); } else { try { peer.reconnect(); } catch { /* destroyed */ } } }, 3000);
    try { peer.reconnect(); } catch { /* destroyed */ }
  });
  peer.on('error', e => { if (!closed && e && e.type !== 'peer-unavailable') E.emit('peer', { type: 'error', message: explain(e, false).message }); });
  let tickAt = Date.now();
  const beat = Math.min(2000, opts.pingMs ?? 2000);
  pingTimer = setInterval(() => {
    const now = Date.now(), slept = now - tickAt > beat * 1.6; tickAt = now;   // this timer ran late: our own page was asleep or choking, so nobody was silent, we were deaf
    if (stale && L.phase !== 'match') sync();
    for (const p of [...peers.values()]) { if (slept) p.seen = now; else if (!p.away && p.conn && now - p.seen > (opts.silenceMs ?? 10000)) silent(p); }
  }, beat);

  function begin() {
    const M = MODES[L.mode], seed = seed32(), n = M.seats + M.bots, humans = everyone().filter(p => p.seat >= 0);
    const avg = Math.round(humans.reduce((a, p) => a + Object.values(p.entry.lv).reduce((x, y) => x + y, 0) / 9, 0) / humans.length);
    const avgG = Math.round(humans.reduce((a, p) => a + p.entry.glv, 0) / humans.length);
    const players = [], names = [], bots = {};
    seatsOf = {}; game++;
    for (let i = 0; i < n; i++) {
      const side = i < M.seats ? M.sides[i] : 1, p = i < M.seats ? seated(i) : null;
      if (p) {
        const e = cleanEntry(p.entry, L.fair);
        players.push({ side, giant: e.giant, deck: e.deck, lv: e.lv, glv: e.glv, mods: e.mods }); names.push(e.name);
        if (p !== me) seatsOf[p.id] = [i];
      } else {
        const giant = GIANT_IDS[((seed >>> (i * 5)) & 1023) % GIANT_IDS.length], deck = WARBANDS[giant].cards.slice(), lvl = L.fair ? FAIR_LEVEL : avg;
        players.push({ side, giant, deck, lv: Object.fromEntries(deck.map(c => [c, lvl])), glv: L.fair ? FAIR_LEVEL : avgG, mods: {} });
        names.push(BOT_NAMES[((seed >>> 3) + i) % BOT_NAMES.length]); bots[i] = L.botLevel;
      }
    }
    const cfg = { seed, arena: ARENA_IDS.includes(L.arena) ? L.arena : ARENA_IDS[(seed >>> 8) % ARENA_IDS.length], players };
    L.phase = 'match'; L.count = 0;
    for (const p of everyone()) { p.ready = false; p.again = false; }
    const g = game;
    transport = {
      host: true, seats: seatsOf, onMessage: null, onDrop: null, onBack: null,
      send(msg, to) { if (g !== game) return; const m = { k: 'm', g, d: msg }; if (to !== undefined) { const p = peers.get(to); if (p) send(p.conn, m); } else for (const p of peers.values()) if (seatsOf[p.id]) send(p.conn, m); },
    };
    started = { cfg, bots, names };
    sync();
    for (const p of peers.values()) if (seatsOf[p.id]) send(p.conn, { k: 'start', g, cfg, bots, names, you: seatsOf[p.id] });
    E.emit('start', { cfg, local: [me.seat], bots, names, transport, g });
  }

  const room = {
    code, link: linkFor(code, opts.href), isHost: true, me: 'host', state: null, ping: 0, on: E.on,
    setProfile(p) { if (L.phase !== 'lobby') return; me.entry = cleanEntry(entryOf(p)); me.ready = false; changed(); },
    setSeat(i) { if (L.phase !== 'lobby' || !int(i) || i < 0 || i >= MODES[L.mode].seats || seated(i)) return false; me.seat = i; changed(); return true; },
    setReady(r) { if (L.phase === 'match') return; me.ready = !!r; if (me.ready) sync(); else changed(); },
    setMode(mode) {
      if (L.phase === 'match' || !Object.hasOwn(MODES, mode) || mode === L.mode) return;
      const order = everyone().sort((a, b) => (a.seat < 0 ? 99 : a.seat) - (b.seat < 0 ? 99 : b.seat));
      L.mode = mode;
      order.forEach((p, i) => { p.seat = i < MODES[mode].seats ? i : -1; p.ready = false; });
      changed();
    },
    setArena(a) { if (L.phase === 'match') return; L.arena = ARENA_IDS.includes(a) ? a : 'random'; changed(); },
    setFair(f) { if (L.phase === 'match') return; L.fair = !!f; for (const p of everyone()) p.ready = false; changed(); },
    setBotLevel(v) { if (L.phase === 'match') return; L.botLevel = clampInt(v, 0, 3, 1); changed(); },
    // Why the battle cannot start yet, or '' when it can.
    blocker() {
      const M = MODES[L.mode], humans = everyone().filter(p => p.seat >= 0);
      if (L.phase === 'match') return 'A battle is already running.';
      if (me.seat < 0) return 'Take a seat first.';
      if (humans.length < M.min || (L.mode === '2v2' && humans.length < 2)) return 'Waiting for a friend to join.';
      if (L.mode === '1v1' && humans.length < 2) return 'Waiting for a friend to join.';
      if (humans.some(p => p.away)) return 'Someone lost their connection.';
      if (humans.some(p => p !== me && !p.ready)) return 'Not everyone is ready.';
      return '';
    },
    start() {
      if (room.blocker() || L.phase !== 'lobby') return false;
      me.ready = true; L.phase = 'countdown'; L.count = 3; sync();
      countTimer = setInterval(() => {
        if (room.blocker()) return changed();
        if (--L.count > 0) return sync();
        clearInterval(countTimer); countTimer = null; begin();
      }, opts.countMs ?? 1000);
      return true;
    },
    emote(e) { if (int(e) && e >= 0 && e < EMOTES && me.seat >= 0) shout(me, e); },
    // After a battle: back to the lobby with the same people. Those who asked for a rematch are ready at once.
    rematch() {
      if (L.phase !== 'match') return;
      game++; transport = null; seatsOf = {}; started = null; L.phase = 'lobby';
      for (const p of [...peers.values()]) if (p.away) remove(p);
      for (const p of everyone()) { p.ready = p.again; p.again = false; if (p.seat < 0) p.seat = freeSeat(); }
      me.ready = false;
      sync();
    },
    leave() {
      if (closed) return;
      closed = true; clearInterval(countTimer); clearInterval(pingTimer); clearInterval(brokerTimer);
      for (const p of peers.values()) { clearTimeout(p.grace); send(p.conn, { k: 'bye', why: 'closed' }); }
      peers.clear();
      setTimeout(() => { try { peer.destroy(); } catch { /* gone */ } }, 150);
      E.emit('closed', { code: 'left', message: 'You closed the room.' });
    },
  };
  room.state = view();
  return room;
}

// ---------- everyone else ----------
const BYE = {
  full: ['full', 'That room is full.'], version: ['version', 'Your game and the host\'s are different versions. Reload the page, both of you.'],
  closed: ['lost', 'The host closed the room.'], moved: ['lost', 'This seat was opened in another tab.'], flood: ['lost', 'You were removed from the room.'], kick: ['lost', 'You were removed from the room.'],
};
export async function joinRoom(rawCode, opts = {}) {
  const code = cleanCode(rawCode);
  if (!code) throw fail('no-room', 'A room code is 5 letters.');
  const Peer = await peerClass(opts), timeout = opts.timeout || 12000, E = emitter();
  // The seat token lives in the tab's session storage, so a page reloaded mid-battle gets its own seat back.
  let store = null; try { store = globalThis.sessionStorage || null; } catch { /* storage is blocked: a reload loses the seat */ }
  const tkKey = 'heartquake.seat.' + code, forget = () => { try { store && store.removeItem(tkKey); } catch { /* blocked */ } };
  let tk = opts.token || ''; try { tk = tk || (store && store.getItem(tkKey)) || ''; } catch { /* blocked */ }
  if (typeof tk !== 'string' || tk.length < 8 || tk.length > 40) tk = token();
  try { store && store.setItem(tkKey, tk); } catch { /* blocked */ }
  let entry = cleanEntry(opts.profile ? entryOf(opts.profile) : null);
  let peer = null, conn = null, closed = false, joined = false, game = 0, transport = null, pingTimer = null, pingN = 0, pingAt = 0, tries = 0, retry = null, said = null, giveUp = null, heard = Date.now(), tickAt = Date.now(), quiet = false;

  const room = {
    code, link: linkFor(code, opts.href), isHost: false, me: '', state: null, ping: 0, on: E.on,
    setProfile(p) { entry = cleanEntry(entryOf(p)); send(conn, { k: 'entry', entry }); },
    setSeat(i) { return send(conn, { k: 'seat', s: i }); },
    setReady(r) { send(conn, { k: 'ready', r: !!r }); },
    emote(e) { send(conn, { k: 'emote', e }); },
    rematch() { send(conn, { k: 'again' }); },
    leave() { if (closed) return; send(conn, { k: 'bye' }); forget(); end('left', 'You left the room.'); },
  };
  let connTimer = null;
  function abort(rej, e) {                               // never got in: clean up and say why
    if (closed) return;
    closed = true; clearInterval(pingTimer); clearTimeout(retry); clearTimeout(connTimer); forget();
    try { peer && peer.destroy(); } catch { /* gone */ }
    rej(e);
  }
  function end(c, message) {
    if (closed) return;
    closed = true; clearInterval(pingTimer); clearTimeout(retry); clearTimeout(connTimer);
    const t = transport; transport = null;
    if (t && t.onDrop) t.onDrop('host');
    setTimeout(() => { try { peer && peer.destroy(); } catch { /* gone */ } }, 150);
    E.emit('closed', { code: c, message });
  }

  function onData(m, res) {
    if (closed || !m || typeof m !== 'object' || typeof m.k !== 'string') return;
    heard = Date.now();
    switch (m.k) {
      case 'welcome': {
        const s = cleanState(m.state);
        if (!s || typeof m.you !== 'string') break;
        room.me = m.you.slice(0, 24); room.state = s; tries = 0; quiet = false;
        if (transport && m.g !== game) { const t = transport; transport = null; if (t.onDrop) t.onDrop('host'); }
        if (joined) E.emit('peer', { type: 'reconnected' }); else { joined = true; res(room); }
        E.emit('state', s); break;
      }
      case 'state': { const s = cleanState(m.state); if (s) { room.state = s; E.emit('state', s); } break; }
      case 'start': {
        const info = cleanStart(m);
        if (!info) break;
        game = info.g;
        const g = game;
        // What the host sends before the match has taken hold of the transport is kept for it, not lost.
        let handler = null; const early = [];
        transport = {
          host: false, onDrop: null, onBack: null, early,
          get onMessage() { return handler; },
          set onMessage(f) { handler = f; if (f) for (const d of early.splice(0)) f(d, 'host'); },
          send(msg) { if (g === game) send(conn, { k: 'm', g, d: msg }); },
        };
        E.emit('start', { cfg: info.cfg, local: info.local, bots: info.bots, names: info.names, transport, g }); break;
      }
      case 'm': if (m.g === game && transport) { if (transport.onMessage) transport.onMessage(m.d, 'host'); else if (transport.early.length < 4000) transport.early.push(m.d); } break;
      case 'pong': if (m.n === pingN) { room.ping = Math.max(0, Math.min(9999, Math.round(Date.now() - pingAt))); E.emit('ping', room.ping); } break;
      case 'emote': {
        if (!int(m.e) || m.e < 0 || m.e >= EMOTES || !int(m.seat) || !room.state) break;
        const s = room.state.seats[m.seat]; if (s) E.emit('emote', { seat: m.seat, name: s.name, e: m.e }); break;
      }
      case 'bye': said = BYE[m.why] || BYE.closed; if (m.why !== 'moved') forget(); if (joined) end(said[0], said[1]); break;
    }
  }
  // One connection to the host. If it drops, try again a few times before giving up: phones change networks.
  function connect(res, rej) {
    const c = peer.connect(peerIdOf(code), { reliable: true, serialization: 'json' });
    conn = c;
    const t = connTimer = setTimeout(() => { if (!c.open) { try { c.close(); } catch { /* gone */ } gone(); } }, joined ? Math.min(timeout, 6000) : timeout);
    let dead = false;
    giveUp = gone;
    function gone() {
      if (dead || closed || conn !== c) return;
      dead = true; clearTimeout(t);
      if (said) return joined ? end(said[0], said[1]) : abort(rej, fail(said[0], said[1]));
      if (!joined) return abort(rej, fail('timeout', 'The room did not answer. Check the code, and ask the host to check their connection.'));
      if (++tries > (opts.retries ?? 4)) return end('lost', 'Lost the connection to the host.');
      E.emit('peer', { type: 'reconnecting', tries });
      retry = setTimeout(() => { if (closed) return; if (peer.disconnected && !peer.destroyed) { try { peer.reconnect(); } catch { /* destroyed */ } } connect(res, rej); }, opts.retryMs ?? 1500);
    }
    c.on('open', () => { clearTimeout(t); heard = Date.now(); send(c, { k: 'hello', v: PROTOCOL, token: tk, entry, g: transport ? game : 0 }); });
    const whole = joiner();
    c.on('data', m => { if (conn !== c) return; heard = Date.now(); m = whole(m); if (m) onData(m, res); });
    c.on('close', gone);
    c.on('error', gone);
  }

  return new Promise((res, rej) => {
    let opened = false;
    peer = new Peer(peerOptions(opts));
    const t = setTimeout(() => { if (!opened) abort(rej, fail('timeout', 'The matchmaking server did not answer. Check your connection and try again.')); }, timeout);
    peer.on('open', () => { if (opened) return; opened = true; clearTimeout(t); connect(res, rej); });
    peer.on('error', e => {
      clearTimeout(t);
      const x = explain(e, true);
      if (!joined) return abort(rej, x);
      // The matchmaking server says the room is gone while we retry. If we were retrying because the host went silent,
      // that settles it: give up now instead of making the player wait through every try.
      if (e && e.type === 'peer-unavailable') { if (quiet) tries = opts.retries ?? 4; if (giveUp) giveUp(); return; }
      E.emit('peer', { type: 'error', message: x.message });
    });
    pingTimer = setInterval(() => {
      const now = Date.now(); if (now - tickAt > (opts.pingMs ?? 2000) * 1.6) heard = now; tickAt = now;   // this timer ran late: this page was asleep, the host was not silent
      if (!conn || !conn.open) return;
      // The host answers every ping. Eight seconds of nothing means the line is dead, whatever the browser thinks: try again.
      if (joined && now - heard > (opts.silenceMs ?? 8000) && giveUp) { const c = conn, g = giveUp; quiet = true; g(); try { c.close(); } catch { /* gone */ } return; }
      pingN++; pingAt = now; send(conn, { k: 'ping', n: pingN, p: room.ping });
    }, opts.pingMs ?? 2000);
  });
}
