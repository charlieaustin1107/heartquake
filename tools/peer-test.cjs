#!/usr/bin/env node
// Online play, end to end: a local PeerJS matchmaking server, two headless browser pages, a room joined by its
// code, the lobby, a countdown and one whole battle over a real WebRTC data channel. Nothing leaves this machine.
//   node tools/peer-test.cjs            (--speed 8: battle clock runs 8 times faster so the test is short; --speed 1 = real time)
//   node tools/peer-test.cjs --mode coop --seconds 120     (--seconds: how long to wait for the battle to end)
// The 'peer' package is a test tool only (not part of the game). It is looked up in PEER_MODULES, then the usual places.
const http = require('http'), fs = require('fs'), path = require('path'), net = require('net');
const { chromium } = require('playwright');

const args = {}; const av = process.argv.slice(2);
for (let i = 0; i < av.length; i++) if (av[i].startsWith('--')) { const k = av[i].slice(2); args[k] = av[i + 1] && !av[i + 1].startsWith('--') ? av[++i] : '1'; }
const speed = +(args.speed || 8), mode = args.mode || '1v1', limit = +(args.seconds || Math.ceil(420 / speed) + 60) * 1000;   // a battle lasts 5.5 minutes at most
const root = path.resolve(__dirname, '..');
function loadPeerServer() {
  const places = [process.env.PEER_MODULES, '/tmp/claude-0/s/590354331278/scratchpad/npm/node_modules', path.join(root, 'node_modules')].filter(Boolean);
  for (const p of places) { try { return require(path.join(p, 'peer')).PeerServer; } catch { /* try the next place */ } }
  try { return require('peer').PeerServer; } catch { throw new Error('The "peer" package was not found. Install it somewhere (npm i peer) and set PEER_MODULES to that node_modules folder.'); }
}
const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });

const PAGE = `<!doctype html><meta charset="utf-8"><title>Heartquake peer test</title><body>peer test<script type="module">
import * as netjs from '/src/net/net.js';
import * as matchjs from '/src/game/match.js';
import { hashSim, canDeploy } from '/src/sim/sim.js';
import { CARDS, WARBANDS, W, H } from '/src/sim/data.js';
const q = new URLSearchParams(location.search), speed = +q.get('speed') || 1;
const opts = { broker: { host: '127.0.0.1', port: +q.get('port'), path: '/hq', secure: false }, iceServers: [], timeout: 8000, countMs: 300 };
const profile = (name, giant) => ({ name, giant, deck: WARBANDS[giant].cards.slice(), lv: Object.fromEntries(WARBANDS[giant].cards.map(c => [c, 3])), glv: { [giant]: 2 }, mods: {} });
let seed = +q.get('seed') || 1; const rand = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
const T = window.T = { log: [], room: null, match: null, emotes: [], states: 0, healed: 0, peer: [], done: null, netjs, opts };
function wire(room) {
  T.room = room;
  room.on('state', () => { T.states++; });
  room.on('emote', e => T.emotes.push(e));
  room.on('peer', e => T.peer.push(e.type));
  room.on('closed', e => { T.closed = e; });
  room.on('start', info => {
    const m = T.match = matchjs.createMatch({ cfg: info.cfg, local: info.local, bots: info.bots, transport: info.transport });
    T.info = { local: info.local, names: info.names, bots: info.bots, arena: info.cfg.arena, seed: info.cfg.seed };
    m.onDesync = e => { T.healed++; };
    m.onPeer = e => T.peer.push('match:' + e.type);
    let next = 0, events = 0, frames = 0, maxSteps = 0, waits = 0;
    const me = info.local[0], t0 = performance.now();
    const timer = setInterval(() => {
      const now = (performance.now() - t0) * speed, out = m.update(now);
      frames++; events += out.events.length; maxSteps = Math.max(maxSteps, out.steps); if (out.waiting) waits++;
      if (T.tamper && m.S.t > T.tamper) { T.tamper = 0; m.S.players[0].blood = 0; m.S.rng ^= 12345; }     // force a divergence once
      if (!m.result && now > next) {
        next = now + 500 + rand() * 1200;
        const S = m.S, P = S.players[me], x = rand() * W, y = rand() * H, c = P.hand[Math.floor(rand() * 4)];
        if (P.wrath >= 100) m.play({ c: 'wrath', x, y });
        else if (P.blood >= CARDS[c].cost) {
          if (CARDS[c].type === 'spell') { const f = S.units.filter(u => !u.struct); const t = f[Math.floor(rand() * f.length)]; if (t) m.play({ c, x: t.x, y: t.y, u: t.side === P.side ? t.id : 0 }); }
          else for (let i = 0; i < 8; i++) { const px = rand() * W, py = rand() * H; if (canDeploy(S, P.side, px, py, 0.7)) { m.play({ c, x: px, y: py }); break; } }
        }
      }
      if (m.result && !T.done) {
        if (T.settle === undefined) T.settle = frames + 60;                                                  // let the last messages land
        else if (frames > T.settle) { clearInterval(timer); T.done = { result: m.result, hash: hashSim(m.S), t: m.S.t, events, frames, maxSteps, waits, healed: T.healed, ping: room.ping, turn: m.turn, units: m.S.units.length }; }
      }
    }, 8);
  });
  return room;
}
T.host = async (mode, fair) => { const r = wire(await netjs.createRoom({ ...opts, profile: profile('Host <b>Olaf</b>', 'vulkar'), mode })); r.setFair(fair); return { code: r.code, link: r.link }; };
T.join = async code => { const r = wire(await netjs.joinRoom(code, { ...opts, profile: profile('Guest Skarn', 'skarn') })); return { me: r.me }; };
T.fail = async (what, port) => { try { const o = { ...opts, broker: { ...opts.broker, port: port || opts.broker.port }, timeout: 9000 }; await (what === 'join' ? netjs.joinRoom('ZZZZZ', o) : netjs.createRoom(o)); return 'no error'; } catch (e) { return e.code + ': ' + e.message; } };
T.ready = true;
</script>`;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/peer-test') { res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }); return res.end(PAGE); }
  const file = path.normalize(path.join(root, url));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(data);
  });
});

(async () => {
  const PeerServer = loadPeerServer(), peerPort = await freePort(), deadPort = await freePort();
  const broker = await new Promise(res => { const s = PeerServer({ port: peerPort, host: '127.0.0.1', path: '/hq' }, () => res(s)); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/peer-test?port=${peerPort}&speed=${speed}`;
  // Chromium hides local addresses behind mDNS names, which nothing answers inside a container: switch that off for the test.
  const browser = await chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const problems = [], ok = (cond, what) => { console.log((cond ? '  ok   ' : '  FAIL ') + what); if (!cond) problems.push(what); };
  let code = 0;
  try {
    const pages = [];
    for (let i = 0; i < 2; i++) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 }), page = await ctx.newPage();   // two separate phones
      const who = i ? 'guest' : 'host';
      page.on('console', m => { if (m.type() === 'error' && !/favicon|ERR_CONNECTION_REFUSED|WebSocket connection/.test(m.text())) problems.push(who + ' console: ' + m.text()); });
      page.on('pageerror', e => problems.push(who + ' page error: ' + e));
      await page.goto(base + '&seed=' + (i + 5));
      await page.waitForFunction('window.T && window.T.ready', null, { timeout: 20000 });
      pages.push(page);
    }
    const [host, guest] = pages;
    console.log('errors in plain words');
    const e1 = await guest.evaluate(() => T.fail('join')), e2 = await guest.evaluate(p => T.fail('create', p), deadPort), e3 = await guest.evaluate(p => T.fail('join', p), deadPort);
    ok(/^no-room: No room with that code/.test(e1), 'wrong code -> ' + e1);
    ok(/^(broker|timeout): /.test(e2), 'no matchmaking server (create) -> ' + e2);
    ok(/^(broker|timeout): /.test(e3), 'no matchmaking server (join) -> ' + e3);

    console.log('room and lobby');
    const made = await host.evaluate(m => T.host(m, false), mode);
    ok(/^[A-HJ-NP-Z]{5}$/.test(made.code) && made.link.endsWith('?room=' + made.code), `room ${made.code}, link ${made.link}`);
    const joined = await guest.evaluate(c => T.join(c), made.code.toLowerCase());
    ok(joined.me === 'p1', 'guest joined by code over WebRTC as ' + joined.me);
    await host.waitForFunction(() => T.room.state.seats[1], null, { timeout: 8000 });
    const lobby = await guest.evaluate(() => T.room.state);
    ok(lobby.seats[0].name === 'Host bOlafb' && lobby.seats[1].name === 'Guest Skarn' && lobby.seats[1].giant === 'skarn', 'lobby shows both, names cleaned: ' + lobby.seats.map(s => s && s.name).join(' / '));
    await guest.evaluate(() => { T.room.emote(3); }); await host.evaluate(() => { T.room.emote(5); });
    await host.waitForFunction(() => T.emotes.length >= 2, null, { timeout: 5000 }); await guest.waitForFunction(() => T.emotes.length >= 2, null, { timeout: 5000 });
    ok(true, 'emotes crossed both ways');
    await guest.waitForFunction(() => T.room.ping > 0 || T.pinged, null, { timeout: 6000 }).catch(() => {});
    const ping = await guest.evaluate(() => T.room.ping);
    ok(ping >= 0 && ping < 500, 'ping measured: ' + ping + ' ms');
    ok(await host.evaluate(() => /ready/.test(T.room.blocker())), 'host cannot start before the guest is ready');
    await guest.evaluate(() => T.room.setReady(true));
    await host.waitForFunction(() => T.room.blocker() === '', null, { timeout: 5000 });
    await host.evaluate(() => { T.room.start(); });

    console.log(`battle (${mode}, clock x${speed})`);
    const t0 = Date.now();
    await host.waitForFunction(() => T.match, null, { timeout: 8000 }); await guest.waitForFunction(() => T.match, null, { timeout: 8000 });
    const info = await guest.evaluate(() => T.info);
    ok(info.local.length === 1 && info.names.length >= 2, `started: arena ${info.arena}, seed ${info.seed}, guest plays seat ${info.local[0]}, names ${info.names.join(' / ')}`);
    // the guest tampers with its own battle part-way: the host must notice and heal it
    await guest.evaluate(() => { T.tamper = 600; });
    for (const p of pages) await p.waitForFunction(() => T.done, null, { timeout: limit, polling: 250 });
    const a = await host.evaluate(() => T.done), b = await guest.evaluate(() => T.done);
    console.log(`  took ${((Date.now() - t0) / 1000).toFixed(1)} s for ${a.result.time.toFixed(0)} s of battle; ${a.turn} turns; host ${a.events} events, guest ${b.events}`);
    ok(a.result.reason === 'heart' && b.result.reason === 'heart', 'both battles ended with a heart bursting (winner side ' + a.result.winner + ')');
    ok(a.t === b.t && a.hash === b.hash, `same battle on both: step ${a.t}/${b.t}, fingerprint ${a.hash}/${b.hash}`);
    ok(a.result.winner === b.result.winner && a.result.outcome !== b.result.outcome || a.result.winner === 2 || mode !== '1v1', `outcomes: host ${a.result.outcome}, guest ${b.result.outcome}`);
    ok(a.result.stats.every((s, i) => s.played === b.result.stats[i].played && s.dealt === b.result.stats[i].dealt), 'same stats: ' + a.result.stats.map(s => `${s.played} plays ${s.dealt} dmg${s.bot ? ' (bot)' : ''}`).join(' | '));
    ok(a.result.stats.filter(s => !s.bot).every(s => s.played >= 3), 'both people got plays through');
    ok(b.healed >= 1, `the forced divergence on the guest was healed by state transfer (${b.healed}x)`);
    ok(b.maxSteps <= 12 && a.maxSteps <= 30, `no spiral: most steps in one frame host ${a.maxSteps}, guest ${b.maxSteps}; guest frames spent waiting ${b.waits}/${b.frames}`);

    console.log('rematch and leaving');
    await guest.evaluate(() => T.room.rematch()); await host.waitForFunction(() => T.room.state.seats[1].again, null, { timeout: 5000 });
    await host.evaluate(() => T.room.rematch()); await guest.waitForFunction(() => T.room.state.phase === 'lobby' && T.room.state.seats[1].ready, null, { timeout: 5000 });
    ok(true, 'rematch: back in the lobby, guest ready');
    await host.evaluate(() => T.room.leave()); await guest.waitForFunction(() => T.closed, null, { timeout: 8000 });
    const closed = await guest.evaluate(() => T.closed);
    ok(closed.code === 'lost' && /host/i.test(closed.message), 'host left -> guest told: ' + closed.message);
  } catch (e) { problems.push(String(e && e.stack || e)); }
  await browser.close(); server.close();
  try { broker.close && broker.close(); } catch { /* already closed */ }
  if (problems.length) { console.error('\nPEER TEST FAILED\n' + problems.join('\n')); code = 1; } else console.log('\nPEER TEST PASSED: WebRTC data channels work end to end.');
  process.exit(code);
})();
