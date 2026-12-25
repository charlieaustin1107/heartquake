// Heartquake app shell: boots the modules, owns navigation, the frame loop and battles.
// The stage, the match loop, online rooms and sound are separate modules. Each is loaded with import() behind a thin
// adapter here, so the game still runs (with a plain stand-in and one console warning) when one of them is missing.
import { CARDS, GIANTS, GIANT_IDS, ARENA_IDS, WARBANDS, W, H, TICK, ROCK } from './sim/data.js';
import { createSim, step, HEXES, HEX_R } from './sim/sim.js';
import { createAI } from './sim/ai.js';
import * as progress from './progress.js';
import { h, btn, tap, icon, clamp } from './ui/dom.js';
import { createArt } from './ui/cards.js';
import * as screens from './ui/screens.js';
import { createBattleUI } from './ui/hud.js';

const $app = document.getElementById('app'), $shade = document.getElementById('shade'), $layer = document.getElementById('layer');
let canvas = document.getElementById('gl');
const query = new URLSearchParams(location.search);
const devSpeed = clamp(Number(query.get('speed')) || 1, 0.25, 8);   // developer aid for tools/play.cjs: offline battles only

async function optional(path, what) {
  try { return await import(path); } catch (e) { console.warn(`[heartquake] ${what} did not load (${path}); using a stand-in.`, e); return null; }
}

// =====================================================================================================================
// adapters
// =====================================================================================================================
// ---- sound ----
let audioMod = null;
const sound = {
  ui(n) { try { audioMod && audioMod.ui(n); } catch { /* sound is never worth a crash */ } },
  haptic(n) { try { if (app.p.set.haptics && audioMod) audioMod.haptic(n); } catch { /* same */ } },
  music(m) { try { audioMod && audioMod.music(m); } catch { /* same */ } },
  events(ev, S, side) { try { audioMod && audioMod.onEvents(ev, S, side); } catch { /* same */ } },
  unlock() { try { audioMod && audioMod.unlock(); } catch { /* same */ } },
  set(o) { try { audioMod && audioMod.set(o); } catch { /* same */ } },
};

// ---- stage: a flat 2D debug view, used ONLY when the 3D stage cannot start ----
function flatStage() {
  const c = canvas.cloneNode(false); canvas.replaceWith(c); canvas = c;
  const g = c.getContext('2d');
  let view = 0, ghost = null, deploy = false, cw = 1, ch = 1, sc = 1, ox = 0, oy = 0, menuId = null;
  const TEAMC = ['#ff7a2a', '#3fa9ff'];
  function resize() { const r = Math.min(devicePixelRatio || 1, 2); cw = c.clientWidth || 1; ch = c.clientHeight || 1; c.width = cw * r; c.height = ch * r; g.setTransform(r, 0, 0, r, 0, 0); sc = Math.min(cw * 0.95 / W, ch * 0.6 / H); ox = (cw - W * sc) / 2; oy = ch * 0.16; }
  const px = x => ox + (view ? W - x : x) * sc, py = y => oy + (view ? y : H - y) * sc;
  function frame(S) {
    g.fillStyle = '#0d0c0b'; g.fillRect(0, 0, cw, ch);
    if (!S) { if (menuId) { g.fillStyle = GIANTS[menuId].color; g.globalAlpha = 0.25; g.beginPath(); g.arc(cw / 2, ch * 0.36, Math.min(cw, ch) * 0.22, 0, 7); g.fill(); g.globalAlpha = 1; } return; }
    for (let i = 0; i < HEXES.length; i++) { const hx = HEXES[i], o = S.own[i]; g.fillStyle = o === 0 ? '#22201e' : (o - 1 === view) ? (deploy ? '#6b4526' : '#3d2c20') : '#20303d'; g.beginPath(); g.arc(px(hx.x), py(hx.y), HEX_R * sc * 0.82, 0, 7); g.fill(); }
    g.fillStyle = '#555049'; g.beginPath(); g.arc(px(ROCK.x), py(ROCK.y), ROCK.r * sc, 0, 7); g.fill();
    for (const z of S.zones) { g.strokeStyle = '#a3170f'; g.beginPath(); g.arc(px(z.x), py(z.y), (z.rad || 1) * sc, 0, 7); g.stroke(); }
    for (const u of S.units) {
      if (u.gone) continue;
      const X = px(u.x), Y = py(u.y), R = u.r * sc;
      g.fillStyle = TEAMC[u.side === view ? 0 : 1]; g.globalAlpha = u.dep > 0 ? 0.4 : 1; g.beginPath(); g.arc(X, Y, R, 0, 7); g.fill(); g.globalAlpha = 1;
      g.fillStyle = '#000'; g.fillRect(X - R, Y - R - 5, R * 2, 3); g.fillStyle = '#dcd2bd'; g.fillRect(X - R, Y - R - 5, R * 2 * Math.max(0, u.hp / u.max), 3);
    }
    g.fillStyle = '#dcd2bd'; for (const p of S.proj) g.fillRect(px(p.x) - 2, py(p.y) - 2, 4, 4);
    if (ghost) { g.strokeStyle = ghost.ok ? '#dcd2bd' : '#e0685c'; g.lineWidth = 2; g.beginPath(); g.arc(px(ghost.x), py(ghost.y), ((CARDS[ghost.card] || {}).rad || 0.6) * sc, 0, 7); g.stroke(); }
  }
  resize();
  return {
    flat: true, timeScale: 1,
    begin(cfg, pi, S) { view = S.players[pi].side; menuId = null; }, onEvents() {}, frame,
    toField(x, y) { const b = c.getBoundingClientRect(); const fx = (x - b.left - ox) / sc, fy = (y - b.top - oy) / sc; const X = view ? W - fx : fx, Y = view ? fy : H - fy; return X < -1 || X > W + 1 || Y < -1 || Y > H + 1 ? null : { x: clamp(X, 0, W), y: clamp(Y, 0, H) }; },
    setGhost(v) { ghost = v; }, showDeploy(b) { deploy = !!b; }, menu(id) { menuId = id; }, portrait() { return null; }, setOptions() {}, end() { ghost = null; }, resize,
  };
}

// ---- match: a local-only stand-in with the same contract (offline battles and computer players) ----
function localMatch(o) {
  const S = createSim(o.cfg), ais = [], ev = [], out = { events: ev, alpha: 0 }, pending = [];
  for (const k in o.bots || {}) ais.push(createAI(Number(k), o.bots[k], (o.cfg.seed | 0) + Number(k)));
  let acc = 0, last = -1, paused = false;
  const m = {
    S, online: false, result: null, local: o.local,
    update(now) {
      ev.length = 0; if (last < 0) last = now; const dt = now - last; last = now;
      if (paused || m.result) { out.alpha = 1; return out; }
      acc += Math.min(Math.max(dt, 0), 250);
      for (let n = 0; acc >= 50 && n < 5 && !m.result; n++) {
        acc -= 50;
        for (const ai of ais) { const c = ai(S); if (c) pending.push(c); }
        step(S, pending.length ? pending : null); pending.length = 0;
        for (const e of S.events) ev.push(e);
        if (S.over) finish(S.winner, 'heart', '');
      }
      out.alpha = Math.min(1, acc / 50); return out;
    },
    play(c) { if (m.result || !o.local.includes(c.p)) return false; pending.push({ p: c.p, c: c.c, x: c.x, y: c.y, u: c.u || 0 }); return true; },
    pause(b) { paused = !!b; last = -1; return true; },
    surrender(p = o.local[0]) { finish(1 - S.players[p].side, 'surrender', 'You gave up.'); },
    close() {},
  };
  function finish(winner, reason, message) {
    if (m.result) return;
    const outcomes = S.players.map(p => (winner === 2 ? 'draw' : p.side === winner ? 'win' : 'loss'));
    m.result = { winner, reason, message, outcome: outcomes[o.local[0]], outcomes, stats: S.players.map(p => ({ p: p.i, side: p.side, dealt: Math.round(p.dealt), kills: p.kills, played: p.played })) };
  }
  return m;
}

// =====================================================================================================================
// the app object the screens talk to
// =====================================================================================================================
let cur = null, curName = '', B = null, matchMod = null, netMod = null, pendingRoom = '';
const app = {
  p: progress.load(), root: $app, stage: null, art: null, netOk: false, room: null,
  save() { progress.save(app.p); },
  sound: n => sound.ui(n), haptic: n => sound.haptic(n), unlock: () => sound.unlock(),
  go, toast, sheet, confirm,
  showGiant() { if (!B && app.stage) try { app.stage.menu(app.p.giant); } catch (e) { console.warn(e); } },
  applySettings() {
    const s = app.p.set;
    sound.set({ sound: s.sound, music: s.music, haptics: s.haptics });
    if (app.stage) { try { app.stage.setOptions({ gore: s.gore }); } catch (e) { console.warn(e); } }
    if (app._gore !== s.gore) { app._gore = s.gore; if (app.art) app.art.forget(); }
  },
  firstBattle, startSolo, startTeam, startSame, hostRoom, joinRoom, leaveRoom, leaveBattle,
};

const SCREENS = { name: screens.nameScreen, home: screens.homeScreen, warband: screens.warbandScreen, giants: screens.giantsScreen, coffins: screens.coffinsScreen, setup: screens.setupScreen, lobby: screens.lobbyScreen, result: screens.resultScreen, settings: screens.settingsScreen, mods: screens.modsScreen, how: screens.howScreen, versus: screens.versusScreen };
const SHADE = { home: 'half', result: 'half', name: 'on', versus: 'on' };
function go(name, params) {
  for (const v of $app.querySelectorAll('.veil, .reveal')) v.remove();
  if (cur) { if (cur._leave) cur._leave(); cur.remove(); cur = null; }
  curName = name;
  if (!name) { $shade.className = ''; return; }
  cur = SCREENS[name](app, params); $app.append(cur);
  $shade.className = SHADE[name] || 'on';
  if (!B && name !== 'versus') { app.showGiant(); sound.music('menu'); }
}
function toast(text) {
  for (const t of $layer.querySelectorAll('.toast:not(.hold)')) t.remove();
  const t = h('div.toast', { role: 'status' }, text); $layer.append(t); setTimeout(() => t.remove(), 2900);
}
// A bottom sheet (or a centred box with { mid: true }). Returns a function that closes it.
function sheet(content, opts = {}) {
  const box = h('div.plate.sheet', content), veil = h('div.veil' + (opts.mid ? '.mid' : ''), box);
  let closed = false;
  const close = () => { if (closed) return; closed = true; veil.classList.add('out'); setTimeout(() => veil.remove(), 130); if (opts.onClose) opts.onClose(); };
  veil.addEventListener('click', e => { if (e.target === veil && !opts.modal) { sound.ui('back'); close(); } });
  (opts.host || $app).append(veil);
  return close;
}
 // A note that stays for as long as a friend battle stands still waiting for the host's next turn.
let holdEl = null;
function holdNote(on) {
  if (holdEl) { holdEl.remove(); holdEl = null; }
  if (!on) return;
  for (const t of $layer.querySelectorAll('.toast')) t.remove();
  holdEl = h('div.toast.hold', { role: 'status' }, 'Waiting for the host');
  $layer.append(holdEl);
}
let dropConfirm = null;                              // an open yes/no box; a battle that ends under it takes it away
function confirm(title, text, yes = 'Yes', no = 'No') {
  if (dropConfirm) dropConfirm();
  return new Promise(res => {
    dropConfirm = () => { dropConfirm = null; close(); res(false); };
    const close = sheet(h('div.pausebox', h('h2', title), h('p', text), h('div.row', { style: { marginTop: '12px' } }, btn(no, () => { dropConfirm = null; close(); res(false); }, 'grow'), btn(yes, () => { dropConfirm = null; close(); res(true); }, 'red grow'))), { mid: true, modal: true, host: $layer });
  });
}

// =====================================================================================================================
// battles
// =====================================================================================================================
const avgLevel = p => Math.round(p.deck.reduce((a, c) => a + p.lv[c], 0) / p.deck.length);
function botEntry(side, level, taken, rand = Math.random) {
  const pool = GIANT_IDS.filter(g => !taken.includes(g)), giant = pool[Math.floor(rand() * pool.length)] || 'skarn';
  taken.push(giant);
  const lv = clamp(avgLevel(app.p) + [-1, 0, 0, 1][level], 1, progress.MAX_LEVEL), deck = WARBANDS[giant].cards.slice();
  return { side, giant, deck, lv: Object.fromEntries(deck.map(c => [c, lv])), glv: clamp(app.p.glv[app.p.giant] + [-1, 0, 0, 1][level], 1, progress.MAX_LEVEL), mods: {} };
}
const seed = () => (Math.random() * 0x7fffffff) | 0;
const randomArena = () => ARENA_IDS[Math.floor(Math.random() * ARENA_IDS.length)];
const BOT_NAMES = ['Old Marrow', 'Grudge', 'Wet Tom', 'Skint', 'Uncle Rot', 'Dent'];
const botName = () => BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)];

function startSolo(level) {
  const me = progress.loadout(app.p, 0, false), foe = botEntry(1, level, [me.giant]);
  startBattle({ cfg: { seed: seed(), arena: randomArena(), players: [me, foe] }, local: [0], bots: { 1: level }, names: [app.p.name, botName()], again: () => startSolo(level) });
}
function startTeam(level) {
  const me = progress.loadout(app.p, 0, false), taken = [me.giant];
  const cfg = { seed: seed(), arena: randomArena(), players: [me, botEntry(0, level, taken), botEntry(1, level, taken), botEntry(1, level, taken)] };
  startBattle({ cfg, local: [0], bots: { 1: level, 2: level, 3: level }, names: [app.p.name, botName(), botName(), botName()], again: () => startTeam(level) });
}
function startSame(farGiant) {
  const me = progress.loadout(app.p, 0, true), deck = WARBANDS[farGiant].cards.slice();
  const far = { side: 1, giant: farGiant, deck, lv: Object.fromEntries(deck.map(c => [c, 9])), glv: 9, mods: {} };
  startBattle({ cfg: { seed: seed(), arena: randomArena(), players: [me, far] }, local: [0, 1], bots: {}, names: [app.p.name, 'Friend'], same: true, again: () => startSame(farGiant) });
}
function firstBattle() {
  const me = progress.loadout(app.p, 0, false), deck = WARBANDS.rotwald.cards.slice();
  const foe = { side: 1, giant: 'rotwald', deck, lv: Object.fromEntries(deck.map(c => [c, 1])), glv: 1, mods: {} };
  startBattle({ cfg: { seed: 11, arena: 'moor', players: [me, foe] }, local: [0], bots: { 1: 0 }, names: [app.p.name, 'Old Marrow'], tutorial: true, again: () => startSolo(0) });
}

async function startBattle(o) {
  if (B) endBattleNow();
  sound.unlock();
  const online = !!o.transport, cfg = o.cfg, view = o.local[0];
  const make = () => (matchMod && matchMod.createMatch ? matchMod.createMatch({ cfg, local: o.local, bots: o.bots, transport: o.transport }) : localMatch(o));
  let match = null;
  if (online) match = make();                         // lockstep is already running: no splash
  else {
    const mine = cfg.players[view], foe = cfg.players.find(p => p.side !== mine.side);
    go('versus', { me: { giant: mine.giant, name: o.names[view] }, foe: { giant: foe.giant, name: o.names[cfg.players.indexOf(foe)] }, arena: cfg.arena, team: cfg.players.length > 2 ? 'Two heads a side. You share a heart with ' + o.names[cfg.players.findIndex((p, i) => p.side === mine.side && i !== view)] + '.' : o.same ? 'One phone. The far end is upside down.' : '' });
    sound.ui('horn');
    await new Promise(r => setTimeout(r, 60));        // let the splash paint before the arena is built
    match = make();
  }
  const t0 = performance.now();
  document.body.classList.add('in-battle');
  setCanvasInset(o.same);
  try { app.stage.setOptions({ topDown: !!o.same, gore: app.p.set.gore }); app.stage.begin(cfg, view, match.S); }
  catch (e) { console.error('[heartquake] the stage failed to start a battle; using the flat view.', e); app.stage = flatStage(); app.stage.begin(cfg, view, match.S); }
  B = { o, match, online, view, viewSide: match.S.players[view].side, clock: 0, ui: null, done: false, shown: false, paused: false, closePause: null, tut: o.tutorial ? { step: 'wait', t: 0, n: 0 } : null };
  match.onDesync = () => toast('Out of step with the host. Fixed.');
  match.onPeer = info => {
    const say = info && (info.message || (info.type === 'left' && info.peer === 'host' ? 'You gave up. A computer fights on in your seat.' : '') || { drop: 'A player dropped. A computer took the seat.', left: 'A player left. A computer took the seat.', back: 'A player is back.' }[info.type]);
    if (say) toast(say);
  };
  if (!online) { await new Promise(r => setTimeout(r, Math.max(0, 1500 / devSpeed - (performance.now() - t0)))); if (!B || B.match !== match) return; }
  go(null);
  const seats = o.same ? [{ pi: 0, flip: false }, { pi: 1, flip: true }] : [{ pi: view, flip: false }];
  B.ui = createBattleUI(app, {
    match, seats, same: !!o.same, names: o.names,
    onPause: () => pauseBattle(), ping: online ? () => (app.room && app.room.ping != null ? Math.round(app.room.ping) : null) : null,
    onEmote: (pi, i) => { if (online && app.room) app.room.emote(i); else { B.ui.emote(pi, i); sound.ui('emote' + i); } },
    onPlay: (pi, id, u) => { if (B && B.tut) B.tut.played = { id, u }; },
    onWrathReady: () => { if (B && B.tut) B.tut.wrath = true; },
  });
  $app.append(B.ui.root);
  sound.music('battle'); sound.ui('go');
  if (B.tut) { match.pause(true); B.ui.coach({ id: 'intro', title: 'Tear out his heart', text: 'Your heart beats at the bottom of the field. His is at the top, behind two hands. Kill his heart before he kills yours.', button: 'Fight', onButton: () => { match.pause(false); B.tut.step = 'card'; B.tut.t = performance.now(); B.ui.coach({ id: 'card', low: true, title: 'Raise a fighter', text: 'Drag a card from your hand onto your own ground.' }); } }); }
  else B.ui.banner(o.same ? 'Fight' : 'Tear out his heart', GIANTS[cfg.players.find(p => p.side !== B.viewSide).giant].name + ' is waiting');
}
function setCanvasInset(same) {
  canvas.style.top = same ? '56px' : ''; canvas.style.height = same ? 'calc(100% - 112px)' : '';
  try { app.stage.resize(); } catch { /* not built yet */ }
}

// The guided first battle: short prompts that wait for the player to do the thing.
function tutorial(now) {
  const T = B.tut, S = B.match.S, P = S.players[0], ui = B.ui;
  if (!ui || B.paused || ++T.n % 8) return;
  const age = now - T.t, next = (step, coach) => { T.step = step; T.t = now; T.played = null; ui.coach(coach); };
  if (T.step === 'card' && T.played) next('blood', { id: 'blood', low: true, title: 'Blood buys everything', text: 'The red bar is your blood. It fills by itself. Bigger fighters cost more.' });
  else if (T.step === 'blood' && age > 6500) next('spellwait', null);
  else if (T.step === 'spellwait') {
    let spell = false, pal = false;
    for (let i = 0; i < 4; i++) { const C = CARDS[P.hand[i]]; if (C && C.type === 'spell' && C.cost <= P.blood) spell = true; }
    for (let i = 0; i < S.units.length; i++) { const u = S.units[i]; if (u.side === 0 && !u.struct && !u.dep) pal = true; }
    if (spell && pal) next('spell', { id: 'spell', low: true, title: 'Spells work two ways', text: 'Drop one on the enemy to hurt him. Or drop it on your own fighter to power him up.' });
    else if (age > 30000) next('wrathwait', null);
  } else if (T.step === 'spell' && ((T.played && CARDS[T.played.id].type === 'spell') || age > 16000)) next('wrathwait', null);
  else if (T.step === 'wrathwait' && T.wrath) next('wrath', { id: 'wrath', low: true, title: 'Wrath is ready', text: 'Tap the bolt on the right, then tap where your giant should strike.' });
  else if (T.step === 'wrath' && (P.wrath < 100 || age > 15000)) next('end', { id: 'end', low: true, title: 'That is all of it', text: 'Sever his hands, then burst his heart.' });
  else if (T.step === 'end' && age > 4500) next('done', null);
}

function pauseBattle() {
  if (!B || B.done || B.paused) return;
  const m = B.match, online = B.online, s = app.p.set;
  B.paused = true; B.ui.cancel();
  if (!online) m.pause(true);
  const resume = () => { if (!B) return; B.paused = false; B.closePause = null; if (!online && !(B.tut && B.tut.step === 'wait')) m.pause(false); close(); };
  const tog = (label, k) => { const b = btn(label + (s[k] ? ': on' : ': off'), () => { s[k] = !s[k]; app.save(); app.applySettings(); b.lastChild.textContent = label + (s[k] ? ': on' : ': off'); }, 'small grow'); return b; };
  const close = sheet(h('div.pausebox', { 'data-pause': '1' }, h('h2', online ? 'Still fighting' : 'Paused'), online ? h('p', 'Friend battles cannot be paused. The fight goes on behind this.') : null,
    btn('Back to the fight', resume, 'red wide'),
    h('div.row', tog('Sound', 'sound'), tog('Music', 'music')),
    B.o.same ? btn('End the battle', () => { close(); leaveBattle(); }, 'wide', 'x')
      : btn(B.tut ? 'Skip the first battle' : 'Surrender', async () => {
        if (B.tut || await confirm('Give up?', 'It counts as a loss.', 'Surrender', 'Keep fighting')) { close(); if (!B) return; B.paused = false; if (!online) m.pause(false); if (m.surrender) m.surrender(B.view); else leaveBattle(); }
      }, 'wide', 'flag')), { mid: true, modal: true, host: $layer });
  B.closePause = close;
}

function finishBattle() {
  const b = B, res = b.match.result;
  b.done = true; holdNote(false); if (b.ui) { b.ui.cancel(); b.ui.coach(null); }
  if (b.closePause) { b.closePause(); b.closePause = null; }
  if (dropConfirm) dropConfirm();
  const heart = res.reason === 'heart' || b.match.S.over;
  setTimeout(() => {
    if (B !== b) return;
    const outcome = res.outcome === 'win' || res.outcome === 'loss' ? res.outcome : 'draw';
    // An online battle pays once: reloading the page on the results cannot collect it again.
    let paidAlready = false;
    if (b.o.paid) { try { paidAlready = sessionStorage.getItem(PAID_KEY) === b.o.paid; sessionStorage.setItem(PAID_KEY, b.o.paid); } catch { /* storage is blocked */ } }
    const reward = paidAlready ? null : progress.reward(app.p, outcome); app.save();
    const st = (res.stats || []).find(s => s.p === b.view) || b.match.S.players[b.view];
    if (b.ui) { b.ui.destroy(); b.ui = null; }
    b.shown = true;
    sound.music(outcome === 'win' ? 'win' : 'loss'); sound.haptic(outcome === 'win' ? 'win' : 'loss');
    const online = b.online && app.room;
    go('result', {
      result: outcome, reward, stats: st,
      title: heart ? '' : res.reason === 'surrender' ? (outcome === 'win' ? 'He gave up' : outcome === 'loss' ? 'You gave up' : '') : outcome === 'draw' ? 'Battle broken off' : '',
      reason: heart ? '' : res.reason === 'surrender' ? (outcome === 'win' ? 'Coward. Sensible coward.' : outcome === 'loss' ? 'Your heart is still in one piece. That is something.' : '') : res.message || '',
      rematchLabel: online ? 'Back to the room' : b.o.tutorial ? 'Fight again' : 'Again',
      rematch: online ? () => { if (app.room) app.room.rematch(); else { toast('The room is closed.'); leaveBattle(); } } : b.o.again ? () => { endBattleNow(); b.o.again(); } : null,
    });
  }, (heart ? 2800 : 500) / devSpeed);
}
function endBattleNow() {
  if (!B) return;
  const b = B; B = null; holdNote(false);
  try { if (b.match.close) b.match.close(); } catch { /* closing twice is fine */ }
  if (b.ui) b.ui.destroy();
  if (b.closePause) b.closePause();
  if (dropConfirm) dropConfirm();
  document.body.classList.remove('in-battle');
  try { app.stage.end(); app.stage.setOptions({ topDown: false }); } catch (e) { console.warn(e); }
  setCanvasInset(false);
}
function leaveBattle() {
  endBattleNow();
  if (app.room) { const r = app.room; app.room = null; remember(''); r.leave(); }
  go('home');
}

// =====================================================================================================================
// online rooms
// =====================================================================================================================
// A guest's room code is kept for this tab, so reloading the page mid-battle walks straight back in.
const ROOM_KEY = 'heartquake.room', PAID_KEY = 'heartquake.paid';
function remember(code) { try { if (code) sessionStorage.setItem(ROOM_KEY, code); else sessionStorage.removeItem(ROOM_KEY); } catch { /* storage is blocked */ } }
function remembered() { try { return (sessionStorage.getItem(ROOM_KEY) || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5); } catch { return ''; } }
const MODE_IN = { '1v1': 'duel', '2v2': '2v2', coop: 'coop' }, MODE_OUT = { duel: '1v1', '2v2': '2v2', coop: 'coop' };
function attachRoom(raw) {
  const room = {
    code: raw.code, link: raw.link, host: !!raw.isHost, state: null, status: '', ping: null, onChange: null, sides: [0, 1],
    setMode: m => raw.setMode && raw.setMode(MODE_OUT[m]), setFair: v => raw.setFair && raw.setFair(v), sit: i => raw.setSeat(i), ready: v => raw.setReady(v),
    start: () => { const why = raw.blocker ? raw.blocker() : ''; if (why) { toast(why); sound.ui('deny'); return; } sound.ui('select'); raw.start(); },
    emote: i => raw.emote(i), rematch: () => { raw.rematch(); if (!raw.isHost) toast('Asked for another. Waiting for the host.'); },
    leave: () => { try { raw.leave(); } catch { /* already closed */ } },
  };
  let lastCount = 0;
  const read = s => {
    if (!s) return;
    const M = (netMod.MODES || {})[s.mode] || { sides: [0, 1] };
    room.sides = M.sides;
    room.state = { mode: MODE_IN[s.mode] || 'duel', fair: !!s.fair, phase: s.phase, seats: (s.seats || []).map(x => (x ? { name: x.name, giant: x.giant, ready: x.ready, host: x.host, you: x.id === raw.me, away: x.away } : null)) };
    room.status = s.phase === 'countdown' ? `Starting in ${s.count}` : (s.waiting && s.waiting.length ? `Watching: ${s.waiting.join(', ')}. ` : '') + (!raw.isHost && raw.ping ? `Ping ${Math.round(raw.ping)} ms` : '');
    if (s.phase === 'countdown' && s.count !== lastCount) sound.ui('count');
    lastCount = s.phase === 'countdown' ? s.count : 0;
    if (s.phase === 'lobby' && B && B.online && B.shown) { endBattleNow(); if (raw.setProfile) raw.setProfile(app.p); go('lobby'); }
    if (room.onChange) room.onChange();
  };
  raw.on('state', read);
  raw.on('ping', ms => { room.ping = ms; });
  raw.on('emote', ev => { if (B && B.ui) { B.ui.emote(ev.seat, ev.e); sound.ui('emote' + ev.e); } });
  raw.on('start', info => { if (app.room !== room) return; startBattle({ cfg: info.cfg, local: info.local, bots: info.bots, names: info.names || info.cfg.players.map((p, i) => 'Giant ' + (i + 1)), transport: info.transport, paid: raw.code + ':' + (info.g | 0) + ':' + (info.cfg.seed | 0) }); });
  raw.on('closed', ev => {
    if (app.room !== room) return;
    app.room = null; remember('');
    if (ev && ev.code !== 'left') toast(ev.message || 'The room closed.');
    if (curName === 'lobby') go('setup');
  });
  read(raw.state);
  app.room = room;
  remember(raw.isHost ? '' : raw.code);
  if (!B) go('lobby');
}
async function hostRoom(mode) {
  if (!app.netOk) { toast('Playing over the internet did not load on this device.'); return; }
  sound.ui('select'); toast('Making a room');
  try { attachRoom(await netMod.createRoom({ profile: app.p, mode: MODE_OUT[mode] || '1v1' })); }
  catch (e) { console.warn('[heartquake] room', e); sound.ui('deny'); toast((e && e.message) || 'Could not make a room.'); }
}
async function joinRoom(code, again) {
  if (!app.netOk) { toast('Playing over the internet did not load on this device.'); return; }
  sound.ui('select'); toast(again ? 'Back to room ' + code : 'Looking for room ' + code);
  try { attachRoom(await netMod.joinRoom(code, { profile: app.p })); }
  catch (e) {
    console.warn('[heartquake] join', e); remember('');
    if (again) { toast('The room you were in has closed.'); return; }   // a reload after the room ended: stay on the home screen
    sound.ui('deny'); toast((e && e.message) || 'Could not join that room.'); if (curName !== 'setup') go('setup', { tab: 'friend' });
  }
}
function leaveRoom() { const r = app.room; app.room = null; remember(''); if (r) r.leave(); go('setup'); }

// =====================================================================================================================
// the frame loop
// =====================================================================================================================
let lastT = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, Math.max(0, (now - lastT) / 1000)); lastT = now;
  const stage = app.stage;
  if (!B) { try { stage.frame(null, 0, dt); } catch (e) { stageBroke(e); } return; }
  const m = B.match;
  let r;
  if (B.online) r = m.update(now);
  else { B.clock += dt * 1000 * (stage.timeScale || 1) * devSpeed; r = m.update(B.clock); }
  const S = m.S, ev = r.events;
  if (B.online && !!r.waiting !== B.waiting) holdNote(B.waiting = !!r.waiting);
  if (ev.length) {
    try { stage.onEvents(ev, S); } catch (e) { stageBroke(e); }
    sound.events(ev, S, B.viewSide);
    if (B.ui) B.ui.events(ev, S);
  }
  try { stage.frame(S, r.alpha, dt); } catch (e) { stageBroke(e); }
  if (B.ui) B.ui.frame(S, now);
  if (B.tut && !B.done) tutorial(now);
  if (!B.done && m.result) finishBattle();
}
let broke = 0;
function stageBroke(e) { if (broke++ < 3) console.error('[heartquake] stage error', e); }

// A hidden page pauses an offline battle (a friend battle cannot wait: the match module keeps it in step).
document.addEventListener('visibilitychange', () => { if (document.hidden && B && !B.online && !B.done) pauseBattle(); });
addEventListener('resize', () => { try { app.stage && app.stage.resize(); } catch { /* not ready */ } });
addEventListener('orientationchange', () => setTimeout(() => { try { app.stage && app.stage.resize(); } catch { /* not ready */ } }, 250));
// The first touch anywhere unlocks sound (browsers demand it).
addEventListener('pointerdown', () => sound.unlock(), { capture: true, passive: true });
// Keep the page still: no pull-to-refresh, no pinch, no double-tap zoom.
document.addEventListener('touchmove', e => { if (!e.target.closest || !e.target.closest('.scroll, .sheet')) e.preventDefault(); }, { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('keydown', e => { if (e.key === 'Escape' && B && !B.paused) pauseBattle(); });

// =====================================================================================================================
// boot
// =====================================================================================================================
async function boot() {
  const [stageM, audioM, matchM, netM] = await Promise.all([
    optional('./render/stage.js', 'the 3D stage'), optional('./audio/audio.js', 'sound'), optional('./game/match.js', 'the match loop'), optional('./net/net.js', 'online play')]);
  audioMod = audioM && (audioM.audio || audioM.default) || null;
  matchMod = matchM; netMod = netM; app.netOk = !!(netM && netM.createRoom && netM.joinRoom);
  if (stageM && stageM.createStage) {
    try { app.stage = await stageM.createStage(canvas, { gore: app.p.set.gore, quality: 'auto' }); }
    catch (e) { console.warn('[heartquake] the 3D stage could not start (no WebGL?); using the flat view.', e); }
  }
  if (!app.stage) app.stage = flatStage();
  app.art = createArt(() => app.stage);
  app._gore = app.p.set.gore;
  app.applySettings();
  window.heartquake = { app, attachRoom, cards: CARDS, get battle() { return B; }, get screen() { return curName; } };   // for tools/play.cjs and the console
  document.getElementById('boot').remove();
  pendingRoom = netM && netM.roomFromUrl ? netM.roomFromUrl() : (query.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
  requestAnimationFrame(t => { lastT = t; loop(t); });
  if (!app.p.name) {
    if (pendingRoom) { // came in by a friend's link: ask the name, skip the lesson, go straight to the room
      app.firstBattle = () => { app.firstBattle = firstBattle; go('home'); joinRoom(pendingRoom); };
    }
    go('name');
  } else { go('home'); const back = pendingRoom || remembered(); if (back) joinRoom(back, !pendingRoom); }
  if (pendingRoom) history.replaceState(null, '', location.pathname);
  app.art.warm();
}
boot().catch(e => { console.error('[heartquake] boot failed', e); const b = document.getElementById('boot'); if (b) b.querySelector('.boot-text').textContent = 'Could not start: ' + (e && e.message || e); });
void tap; void icon; void TICK;
