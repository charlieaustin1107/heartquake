// The battle HUD and all battle input. One HUD per local player: same-phone battles get two, the far one turned
// upside down. Nothing here allocates per frame; the DOM is only touched when a shown value changes.
import { CARDS, GIANTS, ARENAS, W, H, TICK, T_RUSH, T_QUAKE, MAX_BLOOD } from '../sim/data.js';
import { HEXES, canDeploy, imbueTarget, costOf, specOf } from '../sim/sim.js';
import { h, icon, tap, dropSvg, btn } from './dom.js';
import { cardEl } from './cards.js';

export const TAUNTS = ['Hah! Again!', 'RAAAGH.', 'Na na, na na na.', 'Tastes like your left hand.', 'Oh no. I am dying. Urk.', 'Blood. Blood. Blood.'];
const AIMED_WRATH = { vulkar: 1, rotwald: 1, skarn: 1 };   // the others hit the whole field: no aiming needed
const mmss = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

export function createBattleUI(app, o) {
  const match = o.match, stage = app.stage, same = !!o.same;
  const root = h('div.battle' + (same ? '.same' : ''), { 'data-battle': same ? 'same' : 'one' });
  const catchEl = h('div.catch'); root.append(catchEl);
  const layer = document.getElementById('layer');
  const viewPi = o.seats[0].pi;
  let clockEl = null, clockS = -1, clockPhase = -1, coachEl = null, dead = false;

  // ---- shared clock ----
  function makeClock() { clockEl = h('div.clock', h('b', '0:00'), h('span', 'Blood rush in')); return clockEl; }
  function drawClock(S) {
    const s = Math.floor(S.t / TICK); if (s === clockS) return; clockS = s;
    const ph = s >= T_QUAKE ? 2 : s >= T_RUSH ? 1 : 0;
    clockEl.firstChild.textContent = ph === 0 ? mmss(T_RUSH - s) : ph === 1 ? mmss(T_QUAKE - s) : mmss(s - T_QUAKE);
    if (ph !== clockPhase) { clockPhase = ph; clockEl.lastChild.textContent = ['Blood rush in', 'Heartquake in', 'Heartquake'][ph]; clockEl.classList.toggle('rush', ph === 1); clockEl.classList.toggle('quake', ph === 2); for (const hd of huds) hd.bloodbar.classList.toggle('rush', ph > 0); }
  }
  const huds = o.seats.map(makeHud);
  if (same) root.append(h('div.mid-clock', tap(h('button.btn.iconbtn', { type: 'button', 'aria-label': 'Pause', 'data-act': 'pause' }, icon('pause')), () => o.onPause()), makeClock()));

  // ---- one player's HUD ----
  function makeHud(seat, hi) {
    const pi = seat.pi, flip = !!seat.flip, S0 = match.S, side = S0.players[pi].side, giant = S0.players[pi].giant;
    const el = h('div.hud' + (flip ? '.flip' : ''), { 'data-hud': pi });
    const hd = { pi, side, flip, el, sel: -1, drag: null, fdrag: -1, aim: { x: 0, y: 0, ok: false, u: 0, valid: false }, ptr: { x: 0, y: 0, on: false } };
    // top bar (not in same-phone mode: the shared clock sits mid-field there)
    let pingEl = null;
    if (!same && hi === 0) {
      const foes = S0.players.filter(p => p.side !== side);
      pingEl = h('span', foes.map(p => GIANTS[p.giant].name).join(' and '));
      el.append(h('div.hud-top', tap(h('button.btn.iconbtn', { type: 'button', 'aria-label': 'Pause', 'data-act': 'pause' }, icon('pause')), () => o.onPause()), makeClock(),
        h('div.nameplate', h('b', foes.map(p => o.names[p.i]).join(' and ')), pingEl)));
    }
    // vitals: hand, heart, hand for each side
    const vit = [];
    const mkVitals = (s, cls) => {
      const leftSlot = s === side ? 0 : 1, row = h('div.vitals.' + cls);
      const one = (kind, slot) => { const fill = h('i'), num = kind === 'heart' ? h('span.num', '') : null, e = h('div.vital.' + kind, icon(kind), h('div.hp', fill), num); vit.push({ s, kind, slot, e, fill, num, q: -2, n: -1, hitT: 0 }); return e; };
      row.append(one('hand', leftSlot), one('heart', 0), one('hand', 1 - leftSlot));
      if (S0.team && s === side) { const mine = S0.side[side].indexOf(pi); for (const v of vit) if (v.s === s && v.kind === 'hand' && v.slot !== mine) v.e.classList.add('ally'); }
      return row;
    };
    el.append(mkVitals(1 - side, 'foe')); const myVitals = mkVitals(side, 'me');
    // tray
    const slots = [], shown = [null, null, null, null], poor = [null, null, null, null], needN = [0, 0, 0, 0];
    const nextBox = h('div.next', h('div'), 'Next'); let nextShown = null;
    for (let i = 0; i < 4; i++) { const need = h('div.need', ''); const s = h('div.slot', { 'data-slot': i }, need); s._need = need; slots.push(s); bindSlot(s, i); }
    const cells = [], cellV = new Float32Array(MAX_BLOOD).fill(-1);
    const cellsEl = h('div.cells'); for (let i = 0; i < MAX_BLOOD; i++) { const b = h('b'), c = h('i', b); cells.push(b); cellsEl.append(c); }
    const bloodNum = h('div.bloodnum', '0'); let bloodInt = -1, bloodQ = -1;
    const bloodbar = h('div.bloodbar', h('div.drop', dropSvg()), bloodNum, cellsEl);
    hd.bloodbar = bloodbar;
    el.append(h('div.tray', myVitals, h('div.tray-in', nextBox, slots), bloodbar));
    // wrath
    const wFill = h('div.fill'), wText = h('span', '0%');
    const wrathBtn = h('button.wrath', { type: 'button', 'aria-label': GIANTS[giant].wrath, 'data-act': 'wrath' }, h('div.w-in', wFill, icon('wrath'), wText));
    let wrathQ = -1, wrathReady = false;
    el.append(wrathBtn); bindWrath();
    // emotes
    let emoList = null, emoAt = 0;
    if (!same) el.append(tap(h('button.btn.iconbtn.emo', { type: 'button', 'aria-label': 'Taunt', 'data-act': 'taunt' }, icon('speech')), () => {
      if (emoList) { emoList.remove(); emoList = null; return; }
      emoList = h('div.emo-list', TAUNTS.map((t, i) => tap(h('button', { type: 'button' }, t), () => { emoList.remove(); emoList = null; if (performance.now() - emoAt < 3500) { app.sound('deny'); return; } emoAt = performance.now(); o.onEmote(pi, i); })));
      el.append(emoList);
    }));
    const hint = h('div.hint'), banner = h('div.banner', h('b'), h('span'));
    el.append(hint, banner);
    let hintKey = '', hintUntil = 0;
    function setHint(key, cls, title, text) {
      if (key === hintKey) return; hintKey = key;
      if (!key) { hint.className = 'hint'; return; }
      hint.className = 'hint on' + (cls ? ' ' + cls : ''); hint.textContent = ''; if (title) hint.append(h('b', title)); if (text) hint.append(text);
    }
    hd.banner = (title, sub, red) => { banner.firstChild.textContent = title; banner.lastChild.textContent = sub || ''; banner.lastChild.style.display = sub ? '' : 'none'; banner.className = 'banner'; void banner.offsetWidth; banner.className = 'banner on' + (red ? ' red' : ''); };
    hd.bubble = (text, mine) => { const b = h('div.bubble.' + (mine ? 'mine' : 'theirs'), text); el.append(b); setTimeout(() => b.remove(), 2700); };

    // ---- selection, aiming, playing ----
    let dragEl = null;
    const cardOf = () => (hd.sel === 'wrath' ? 'wrath' : hd.sel >= 0 ? match.S.players[pi].hand[hd.sel] : null);
    function select(v) {
      if (hd.sel === v) return;
      if (typeof hd.sel === 'number' && hd.sel >= 0) slots[hd.sel].classList.remove('sel');
      wrathBtn.classList.remove('aim');
      hd.sel = v; hd.aim.valid = false; hd.ptr.on = false;
      stage.setGhost(null);
      if (v === 'wrath') { wrathBtn.classList.add('aim'); setHint('w', '', GIANTS[giant].wrath, 'Tap the spot. ' + GIANTS[giant].wrathText); showZone(false); }
      else if (v >= 0) {
        slots[v].classList.add('sel');
        const C = CARDS[shown[v]];
        if (C.type === 'spell') { setHint('s' + v, '', C.name, 'Tap the enemy, or tap your own fighter to power him up.'); showZone(false); }
        else { setHint('t' + v, '', null, 'Tap your own ground to raise ' + C.name + '.'); showZone(true); }
      } else { setHint('', ''); showZone(false); }
    }
    function showZone(on) { if (pi === viewPi) stage.showDeploy(on); }
    const snap = { x: 0, y: 0, ok: false };
    function legal(S, x, y, r) {
      if (canDeploy(S, side, x, y, r)) { snap.x = x; snap.y = y; snap.ok = true; return; }
      let best = null, bd = 49;
      for (let i = 0; i < HEXES.length; i++) { const hx = HEXES[i]; if (S.own[i] !== side + 1) continue; const d = (hx.x - x) * (hx.x - x) + (hx.y - y) * (hx.y - y); if (d < bd && canDeploy(S, side, hx.x, hx.y, r)) { bd = d; best = hx; } }
      if (!best) { snap.x = x; snap.y = y; snap.ok = false; return; }
      let a = 0, b = 1;                                  // slide from the legal hex centre back toward the finger as far as is legal
      for (let k = 0; k < 5; k++) { const t = (a + b) / 2; if (canDeploy(S, side, best.x + (x - best.x) * t, best.y + (y - best.y) * t, r)) a = t; else b = t; }
      snap.x = best.x + (x - best.x) * a; snap.y = best.y + (y - best.y) * a; snap.ok = true;
    }
    function updateAim(cx, cy) {
      const S = match.S, P = S.players[pi], id = cardOf(), aim = hd.aim;
      hd.ptr.x = cx; hd.ptr.y = cy; hd.ptr.on = true;
      const f = id ? stage.toField(cx, cy) : null;
      if (!f) { aim.valid = false; stage.setGhost(null); return; }
      if (id === 'wrath') { aim.x = f.x; aim.y = f.y; aim.u = 0; aim.ok = aim.valid = true; stage.setGhost({ card: 'fist', x: f.x, y: f.y, ok: true, unit: 0, wrath: giant }); return; }
      const C = CARDS[id], short = costOf(S, pi, id) - P.blood;
      if (C.type === 'spell') {
        const own = imbueTarget(S, side, f.x, f.y);
        aim.x = own ? own.x : f.x; aim.y = own ? own.y : f.y; aim.u = own ? own.id : 0; aim.ok = true;
        if (short > 0) setHint('b' + Math.ceil(short), 'bad', null, `Needs ${Math.ceil(short)} more blood`);
        else if (own) setHint('p' + id + own.card, 'power', 'Power up ' + (specOf(own.card) || {}).name, C.self.replace(/^On your own fighter: (.)/, (m, c) => c.toUpperCase()));
        else setHint('a' + id, '', C.name, C.text);
      } else {
        legal(S, f.x, f.y, C.type === 'building' ? C.r : 0.3);
        aim.x = snap.x; aim.y = snap.y; aim.u = 0; aim.ok = snap.ok;
        if (short > 0) setHint('b' + Math.ceil(short), 'bad', null, `Needs ${Math.ceil(short)} more blood`);
        else if (!snap.ok) setHint('x', 'bad', null, 'Not your ground');
        else setHint('g' + id, '', null, C.name);
      }
      aim.valid = true;
      stage.setGhost({ card: id, x: aim.x, y: aim.y, ok: aim.ok, unit: aim.u });
    }
    function deny(slot, why) {
      app.sound('noblood'); app.haptic('deny');
      if (slot >= 0) { const s = slots[slot]; s.classList.remove('deny'); void s.offsetWidth; s.classList.add('deny'); }
      if (why === 'blood') { bloodbar.classList.remove('deny'); void bloodbar.offsetWidth; bloodbar.classList.add('deny'); setHint('deny' + performance.now(), 'bad', null, 'Not enough blood'); }
      else setHint('deny' + performance.now(), 'bad', null, why);
      hintUntil = performance.now() + 900;
    }
    function tryPlay() {
      const S = match.S, P = S.players[pi], id = cardOf(), aim = hd.aim, slot = hd.sel;
      if (!id || !aim.valid) return false;
      if (id === 'wrath') { if (P.wrath < 100) return false; match.play({ p: pi, c: 'wrath', x: aim.x, y: aim.y }); app.haptic('wrath'); select(-1); return true; }
      if (P.blood < costOf(S, pi, id)) { deny(slot, 'blood'); stage.setGhost(null); return false; }
      if (!aim.ok) { deny(slot, 'Not your ground'); stage.setGhost(null); return false; }
      match.play({ p: pi, c: id, x: aim.x, y: aim.y, u: aim.u });
      app.haptic('tap');
      const s = slots[slot]; s.classList.add('away'); setTimeout(() => s.classList.remove('away'), 500);
      select(-1);
      if (o.onPlay) o.onPlay(pi, id, aim.u);
      return true;
    }
    const overTray = (cx, cy) => { const t = el._trayH || 150; return flip ? cy < t : cy > innerHeight - t; };
    function startDragEl(id) {
      dragEl = h('div.dragcard' + (flip ? '.flip' : ''), id === 'wrath' ? h('div') : cardEl(app, id, { cost: costOf(match.S, pi, id) }));
      layer.append(dragEl);
    }
    function moveDrag(cx, cy, d) {
      if (dragEl) dragEl.style.transform = `translate3d(${cx}px,${cy}px,0)`;
      const field = !overTray(cx, cy);
      if (dragEl) dragEl.classList.toggle('field', field);
      if (field) updateAim(cx, cy + (flip ? d.off : -d.off));
      else { hd.aim.valid = false; hd.ptr.on = false; stage.setGhost(null); }
    }
    function endDrag() { if (dragEl) { dragEl.remove(); dragEl = null; } if (hd.drag && hd.drag.slot >= 0) slots[hd.drag.slot].classList.remove('away'); hd.drag = null; }
    function bindSlot(s, i) {
      s.addEventListener('pointerdown', e => {
        if (hd.drag || !shown[i] || match.S.over) return;
        e.preventDefault(); app.unlock();
        try { s.setPointerCapture(e.pointerId); } catch { /* old browsers */ }
        hd.drag = { pid: e.pointerId, slot: i, sx: e.clientX, sy: e.clientY, moved: false, was: hd.sel === i, off: e.pointerType === 'mouse' ? 0 : 54 };
        el._trayH = el.querySelector('.tray').getBoundingClientRect().height;
        select(i); app.sound('click'); app.haptic('tap');
      });
      s.addEventListener('pointermove', e => {
        const d = hd.drag; if (!d || d.pid !== e.pointerId || d.slot !== i) return;
        if (!d.moved) { const dx = e.clientX - d.sx, dy = e.clientY - d.sy; if (dx * dx + dy * dy < 100) return; d.moved = true; startDragEl(shown[i]); s.classList.add('away'); }
        moveDrag(e.clientX, e.clientY, d);
      });
      const up = e => {
        const d = hd.drag; if (!d || d.pid !== e.pointerId || d.slot !== i) return;
        if (e.type === 'pointercancel') { endDrag(); select(-1); return; }
        if (!d.moved) { endDrag(); if (d.was) select(-1); return; }
        const played = hd.aim.valid && tryPlay();
        endDrag(); if (!played) select(-1);
      };
      s.addEventListener('pointerup', up); s.addEventListener('pointercancel', up);
    }
    function bindWrath() {
      wrathBtn.addEventListener('pointerdown', e => {
        if (hd.drag || match.S.over) return;
        e.preventDefault(); app.unlock();
        const P = match.S.players[pi];
        if (P.wrath < 100) { app.sound('deny'); app.haptic('deny'); setHint('deny' + performance.now(), '', GIANTS[giant].wrath, `${Math.floor(P.wrath)}% full. It fills faster when your hands and heart are hit.`); hintUntil = performance.now() + 1600; return; }
        if (!AIMED_WRATH[giant]) { match.play({ p: pi, c: 'wrath', x: W / 2, y: H / 2 }); app.haptic('wrath'); select(-1); return; }
        try { wrathBtn.setPointerCapture(e.pointerId); } catch { /* old browsers */ }
        hd.drag = { pid: e.pointerId, slot: -1, sx: e.clientX, sy: e.clientY, moved: false, was: hd.sel === 'wrath', off: e.pointerType === 'mouse' ? 0 : 54 };
        el._trayH = el.querySelector('.tray').getBoundingClientRect().height;
        select('wrath'); app.sound('click');
      });
      wrathBtn.addEventListener('pointermove', e => { const d = hd.drag; if (!d || d.pid !== e.pointerId || d.slot !== -1) return; if (!d.moved) { const dx = e.clientX - d.sx, dy = e.clientY - d.sy; if (dx * dx + dy * dy < 100) return; d.moved = true; } updateAim(e.clientX, e.clientY + (flip ? d.off : -d.off)); });
      const up = e => { const d = hd.drag; if (!d || d.pid !== e.pointerId || d.slot !== -1) return; hd.drag = null; if (e.type === 'pointercancel') { select(-1); return; } if (!d.moved) { if (d.was) select(-1); return; } if (!(hd.aim.valid && tryPlay())) select(-1); };
      wrathBtn.addEventListener('pointerup', up); wrathBtn.addEventListener('pointercancel', up);
    }
    // taps on the field (tap-tap play): routed here by the shared catch layer
    hd.fieldDown = e => { hd.fdrag = e.pointerId; if (emoList) { emoList.remove(); emoList = null; } updateAim(e.clientX, e.clientY); };
    hd.fieldMove = e => { if (hd.fdrag === e.pointerId) updateAim(e.clientX, e.clientY); };
    hd.fieldUp = e => { if (hd.fdrag !== e.pointerId) return; hd.fdrag = -1; if (e.type === 'pointercancel') { stage.setGhost(null); return; } updateAim(e.clientX, e.clientY); if (hd.aim.valid) tryPlay(); hd.ptr.on = false; };
    hd.cancel = () => { endDrag(); select(-1); };

    // ---- every frame ----
    let readyAt = 0;
    const hpv = new Float32Array(6), hpn = new Float32Array(2);
    hd.frame = (S, now) => {
      const P = S.players[pi];
      for (let i = 0; i < 4; i++) {
        const id = P.hand[i];
        if (id !== shown[i]) {
          if (hd.sel === i) { if (hd.drag && hd.drag.slot === i) endDrag(); select(-1); }
          const s = slots[i]; if (s.firstChild !== s._need) s.firstChild.remove();
          shown[i] = id; poor[i] = null;
          if (id) { s.prepend(cardEl(app, id, { lv: P.lv[id] || 1, cost: costOf(S, pi, id) })); s.classList.remove('deal', 'away'); void s.offsetWidth; s.classList.add('deal'); }
        }
        if (id) {
          const cost = costOf(S, pi, id), isPoor = P.blood < cost;
          if (isPoor !== poor[i]) { const was = poor[i]; poor[i] = isPoor; slots[i].classList.toggle('poor', isPoor); if (was === true && !isPoor && !same && now - readyAt > 900) { readyAt = now; app.sound('ready'); } }
          if (isPoor) { const n = Math.ceil(cost - P.blood); if (n !== needN[i]) { needN[i] = n; slots[i]._need.textContent = 'Needs ' + n; } } else needN[i] = 0;
        }
      }
      const nx = P.queue[0];
      if (nx !== nextShown) { nextShown = nx; nextBox.firstChild.replaceWith(nx ? cardEl(app, nx, { lv: P.lv[nx] || 1, plain: true }) : h('div')); }
      const bq = Math.floor(P.blood * 25);
      if (bq !== bloodQ) {
        bloodQ = bq;
        for (let i = 0; i < MAX_BLOOD; i++) { let v = P.blood - i; v = v < 0 ? 0 : v > 1 ? 1 : Math.round(v * 25) / 25; if (v !== cellV[i]) { cellV[i] = v; cells[i].style.transform = 'scaleX(' + v + ')'; cells[i].parentNode.className = v === 1 ? 'full' : ''; } }
        const bi = Math.floor(P.blood + 1e-6); if (bi !== bloodInt) { bloodInt = bi; bloodNum.textContent = String(bi); }
      }
      const wq = Math.floor(P.wrath);
      if (wq !== wrathQ) {
        wrathQ = wq; wFill.style.transform = 'scaleY(' + wq / 100 + ')'; wText.textContent = wq >= 100 ? 'Wrath' : wq + '%';
        const rdy = wq >= 100;
        if (rdy !== wrathReady) { wrathReady = rdy; wrathBtn.classList.toggle('ready', rdy); if (rdy) { app.sound('wrathready'); if (o.onWrathReady) o.onWrathReady(pi); } else if (hd.sel === 'wrath') select(-1); }
      }
      // hands and hearts
      for (let i = 0; i < 6; i++) hpv[i] = -1;
      const us = S.units;
      for (let i = 0; i < us.length; i++) { const u = us[i]; if (u.card === 'heart') { hpv[u.side * 3 + 2] = u.hp / u.max; hpn[u.side] = u.hp; } else if (u.card === 'hand') hpv[u.side * 3 + u.slot] = u.hp / u.max; }
      for (let i = 0; i < vit.length; i++) {
        const v = vit[i], r = hpv[v.s * 3 + (v.kind === 'heart' ? 2 : v.slot)], q = r < 0 ? -1 : Math.ceil(r * 50);
        if (q !== v.q) {
          if (q < v.q && v.q >= 0 && now - v.hitT > 350) { v.hitT = now; v.e.classList.remove('hit'); void v.e.offsetWidth; v.e.classList.add('hit'); }
          v.q = q; v.fill.style.transform = 'scaleX(' + (q < 0 ? 0 : q / 50) + ')'; v.e.classList.toggle('dead', q <= 0);
        }
        if (v.num) { const n = r < 0 ? 0 : Math.ceil(hpn[v.s] / 10) * 10; if (n !== v.n) { v.n = n; v.num.textContent = String(n); } }
      }
      if (hintUntil && now > hintUntil) { hintUntil = 0; hintKey = '?'; select(hd.sel === -1 ? -2 : hd.sel); if (hd.sel === -2) { hd.sel = -1; setHint('', ''); } }
      if (hd.ptr.on && hd.sel !== -1 && (hd.drag || hd.fdrag !== -1)) updateAim(hd.ptr.x, hd.ptr.y);   // fighters move under a held spell
      if (pingEl && o.ping) { const pg = o.ping(); if (pg != null && pg !== hd.pg) { hd.pg = pg; pingEl.textContent = pg + ' ms'; } }
    };
    hd.destroy = () => { endDrag(); };
    root.append(el);
    return hd;
  }

  // ---- the field catch layer: routes a tap to the HUD that has something selected ----
  const owner = new Map();
  catchEl.addEventListener('pointerdown', e => {
    app.unlock();
    let hd = null;
    for (const x of huds) if (x.sel !== -1 && !x.drag) { if (!hd) hd = x; else if (x.flip === (e.clientY < innerHeight / 2)) hd = x; }
    if (!hd) return;
    e.preventDefault(); try { catchEl.setPointerCapture(e.pointerId); } catch { /* old browsers */ }
    owner.set(e.pointerId, hd); hd.fieldDown(e);
  });
  catchEl.addEventListener('pointermove', e => { const hd = owner.get(e.pointerId); if (hd) hd.fieldMove(e); });
  const fup = e => { const hd = owner.get(e.pointerId); if (hd) { owner.delete(e.pointerId); hd.fieldUp(e); } };
  catchEl.addEventListener('pointerup', fup); catchEl.addEventListener('pointercancel', fup);
  root.addEventListener('contextmenu', e => e.preventDefault());

  const sideOf = pi => match.S.players[pi].side;
  return {
    root, huds,
    frame(S, now) { if (dead) return; drawClock(S); for (let i = 0; i < huds.length; i++) huds[i].frame(S, now); },
    events(events, S) {
      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        if (e.k === 'phase') for (const hd of huds) hd.banner(e.n === 1 ? 'Blood rush' : 'Heartquake', e.n === 1 ? 'Blood comes twice as fast' : 'Both hearts are bleeding out', e.n === 2);
        else if (e.k === 'arena') { const A = ARENAS[S.arena]; if (A) for (const hd of huds) hd.banner(A.event, A.eventText); }
        else if (e.k === 'die' && e.card === 'hand') for (const hd of huds) hd.banner(e.side === hd.side ? 'Hand lost' : 'Hand severed', e.side === hd.side ? 'Your ribs are cracking open' : 'His ribs are cracking open', e.side === hd.side);
      }
    },
    banner(title, sub, red) { for (const hd of huds) hd.banner(title, sub, red); },
    emote(pi, i) { for (const hd of huds) { const mine = hd.pi === pi; if (mine || huds.length === 1) hd.bubble(TAUNTS[i] || '...', mine || sideOf(pi) === hd.side); } },
    cancel() { for (const hd of huds) hd.cancel(); },
    // The guided first battle talks through this. c: { title, text, low, button, onButton } or null.
    coach(c) {
      if (coachEl) { coachEl.remove(); coachEl = null; }
      if (!c) return;
      coachEl = h('div.plate.coach' + (c.low ? '.low' : '') + (c.button ? '.ask' : ''), { 'data-coach': c.id || '' }, h('b', c.title), h('p', c.text), c.button ? btn(c.button, c.onButton, 'red') : null);
      root.append(coachEl);
    },
    destroy() { dead = true; for (const hd of huds) hd.destroy(); stage.setGhost(null); stage.showDeploy(false); root.remove(); for (const d of layer.querySelectorAll('.dragcard')) d.remove(); },
  };
}
