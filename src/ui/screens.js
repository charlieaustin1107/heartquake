// Every menu screen. Each is a function (app, params) -> element. Navigation, saving and battles live in main.js.
import { CARDS, CARD_IDS, GIANTS, GIANT_IDS, WARBANDS, ARENAS, DECK_SIZE } from '../sim/data.js';
import { LEVELS } from '../sim/ai.js';
import { MAX_LEVEL, upgradeCost, canUpgrade, upgrade, giantCost, upgradeGiant, COFFINS, COFFIN_IDS, openCoffin, MODS, cheat, freshProfile } from '../progress.js';
import { h, icon, btn, tap, clear, fill, fmt, coffinSvg, svg } from './dom.js';
import { cardEl, statsOf, avgCost } from './cards.js';

// ---------- shared bits ----------
export function purse(app) {
  const p = app.p;
  return h('div.purse',
    h('div.chip.trophy', { title: 'Trophies' }, icon('trophy'), fmt(p.trophies)),
    h('div.chip.hearts', { title: 'Torn-out hearts' }, icon('heart'), fmt(p.hearts)),
    h('div.chip.gold', { title: 'Gold' }, icon('coin'), fmt(p.gold)));
}
function tabs(app, on) {
  const p = app.p, coffins = COFFIN_IDS.reduce((a, c) => a + p.coffins[c], 0);
  const T = [['warband', 'Warband', 'blades'], ['giants', 'Giants', 'giant'], ['home', 'Home', 'home'], ['coffins', 'Coffins', 'coffin'], ['settings', 'More', 'gear']];
  return h('nav.tabs', T.map(([id, name, ic]) => tap(h('button.tab' + (id === on ? '.on' : ''), { type: 'button', 'data-go': id }, icon(ic), name, id === 'coffins' && coffins ? h('i.dot', String(Math.min(99, coffins))) : null), () => { if (id !== on) { app.sound('click'); app.go(id); } })));
}
const bar = (app, title, back, bare) => h('header.bar', back ? tap(h('button.btn.iconbtn', { type: 'button', 'aria-label': 'Back' }, icon('back')), () => { app.sound('back'); back(); }) : null, h('h1', title), bare ? null : purse(app));
const costEl = (ic, have, need) => h('span.cost' + (have < need ? '.no' : ''), icon(ic), fmt(need));
function toggle(label, text, on, fn) {
  const el = h('button.toggle' + (on ? '.on' : ''), { type: 'button', role: 'switch', 'aria-checked': String(!!on) }, h('i.sw'), h('div.grow', h('b', label), text ? h('span', text) : null));
  return tap(el, () => { on = !on; el.classList.toggle('on', on); el.setAttribute('aria-checked', String(on)); fn(on); });
}
const upgradable = p => CARD_IDS.filter(c => canUpgrade(p, c)).length;

// ---------- name entry ----------
export function nameScreen(app) {
  const input = h('input.input', { type: 'text', maxlength: '16', placeholder: 'Your name', autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false', enterkeyhint: 'go', 'aria-label': 'Your name' });
  input.value = app.p.name || '';
  const go = () => { const v = input.value.trim().slice(0, 16); if (!v) { input.focus(); app.sound('deny'); return; } app.p.name = v; app.save(); app.sound('select'); app.firstBattle(); };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  return h('section.screen.name-screen', { 'data-screen': 'name' },
    h('div.mark', 'Heartquake'),
    h('div.plate.pad.stack',
      h('p.lead', 'You are a giant. So is he. Raise fighters with blood, sever his hands and tear out his heart.'),
      h('p', 'What do they call you?'),
      input,
      btn('Into the first battle', go, 'red wide')),
    h('p.age', 'For adults. Heavy cartoon gore, which you can switch off under More.'));
}

// ---------- home ----------
export function homeScreen(app) {
  const p = app.p, G = GIANTS[p.giant], n = COFFIN_IDS.reduce((a, c) => a + p.coffins[c], 0), ups = upgradable(p);
  return h('section.screen.home', { 'data-screen': 'home' },
    h('div.home-head', h('div.home-who', h('b', p.name || 'Nameless'), p.games ? `  ${p.wins} won of ${p.games}` : ''), purse(app)),
    h('div.mark', 'Heartquake'),
    h('div.home-mid'),
    tap(h('button.home-giant', { type: 'button', 'aria-label': 'Change giant' }, h('div.gname', G.name), h('div.gtitle', `${G.title}, level ${p.glv[p.giant]}`), h('div.gline', G.line)), () => app.go('giants')),
    h('div.home-cta',
      n ? tap(h('button.nudge', { type: 'button' }, icon('coffin'), h('span', h('b', n === 1 ? '1 coffin' : n + ' coffins'), ' waiting to be opened')), () => app.go('coffins')) : null,
      ups ? tap(h('button.nudge', { type: 'button' }, icon('blades'), h('span', h('b', ups === 1 ? '1 fighter' : ups + ' fighters'), ' can level up')), () => app.go('warband')) : null,
      tap(h('button.btn.red.big.wide', { type: 'button', 'data-act': 'battle' }, 'Battle'), () => { app.sound('select'); app.go('setup'); })),
    tabs(app, 'home'));
}

// ---------- warband ----------
export function warbandScreen(app) {
  const p = app.p, root = h('section.screen', { 'data-screen': 'warband' });
  let swap = null; // card waiting for a slot
  function render() {
    clear(root);
    const deck = h('div.deck', p.deck.map((id, i) => tap(cardEl(app, id, { tag: 'button' }), () => {
      if (swap) { p.deck[i] = swap; swap = null; app.save(); app.sound('select'); app.haptic('deploy'); render(); } else detail(id);
    })));
    if (swap) for (const c of deck.children) c.classList.add('target');
    const grid = h('div.card-grid', CARD_IDS.slice().sort((a, b) => CARDS[a].cost - CARDS[b].cost || CARDS[a].name.localeCompare(CARDS[b].name)).map(id => {
      const el = tap(cardEl(app, id, { tag: 'button' }), () => { if (swap) { swap = null; render(); } else detail(id); });
      if (p.deck.includes(id)) el.classList.add('indeck');
      if (canUpgrade(p, id)) el.append(h('i.up', { title: 'Can level up' }));
      return el;
    }));
    root.append(bar(app, 'Warband'),
      h('div.plate', deck, h('div.deck-meta', swap ? h('span', h('b', 'Tap the fighter ' + CARDS[swap].name + ' replaces')) : h('span', 'Your nine. Average cost ', h('b', avgCost(p.deck))), swap ? btn('Cancel', () => { swap = null; render(); }, 'small') : null)),
      h('div.scroll', grid),
      tabs(app, 'warband'));
  }
  function detail(id) {
    const C = CARDS[id];
    const body = h('div');
    const close = app.sheet(body);
    const draw = () => {
      const lv = p.lv[id], cost = upgradeCost(lv), inDeck = p.deck.includes(id);
      fill(body,
        h('div.detail-top', cardEl(app, id),
          h('div.grow', h('h2', C.name), h('div.tagline', `${C.role}, ${C.type === 'troop' ? 'fighter' : C.type}. Level ${lv}`), h('p', { style: { marginTop: '8px', color: 'var(--bone)' } }, C.text), h('p.quote', C.line))),
        C.self ? h('div.selfbox', C.self) : null,
        h('div.stats', statsOf(id, lv).map(([k, v, g]) => h('div.stat', h('span', k), h('b', v, g ? h('small', g) : null)))),
        cost ? h('div.meter', h('i' + (p.copies[id] < cost.copies ? '.short' : ''), { style: { width: Math.min(100, p.copies[id] / cost.copies * 100) + '%' } }), h('span', `${p.copies[id]} of ${cost.copies} copies`)) : h('div.meter', h('i', { style: { width: '100%' } }), h('span', 'Highest level')),
        h('div.row', { style: { marginTop: '10px' } },
          cost ? tap(h('button.btn.grow' + (canUpgrade(p, id) ? '.red' : ''), { type: 'button', 'data-act': 'upgrade' }, 'Level up ', costEl('coin', p.gold, cost.gold)), () => {
            if (upgrade(p, id)) { app.save(); app.sound('levelup'); app.haptic('win'); draw(); render(); }
            else { app.sound('deny'); app.toast(p.copies[id] < cost.copies ? `Needs ${cost.copies - p.copies[id]} more copies. Coffins hold them.` : `Needs ${fmt(cost.gold - p.gold)} more gold.`); }
          }) : null,
          inDeck ? h('div.btn.ghost.grow', { style: { pointerEvents: 'none' } }, icon('check'), 'In your warband') : btn('Put in warband', () => { swap = id; close(); app.sound('click'); render(); }, 'grow')));
    };
    draw();
  }
  render();
  return root;
}

// ---------- giants ----------
export function giantsScreen(app) {
  const p = app.p, root = h('section.screen', { 'data-screen': 'giants' });
  function render() {
    clear(root).append(bar(app, 'Giants'),
      h('div.scroll', GIANT_IDS.map(id => {
        const G = GIANTS[id];
        return tap(h('button.plate.giant-row' + (id === p.giant ? '.on' : ''), { type: 'button', 'data-giant': id }, app.art.img('giant', id, 'gpic'),
          h('div.gbody', h('div.gname', G.name), h('div.gsub', G.title), h('div.gtag', id === p.giant ? 'You are him' : G.wrath + ': ' + G.ground.toLowerCase())),
          h('div.glv', 'Lv ' + p.glv[id])), () => detail(id));
      })),
      tabs(app, 'giants'));
  }
  function detail(id) {
    const G = GIANTS[id], body = h('div'), close = app.sheet(body);
    const draw = () => {
      const lv = p.glv[id], c = giantCost(lv), ok = c && p.hearts >= c.hearts && p.gold >= c.gold;
      clear(body).append(app.art.img('giant', id, 'gbig'), h('h2', { style: { fontSize: '34px' } }, G.name + ' ', h('span.muted', { style: { font: '600 18px var(--sans)' } }, G.title + ', level ' + lv)), h('p.quote', { style: { margin: '0 0 10px' } }, G.line),
        h('dl.fact', h('dt', 'Ground'), h('dd', h('b', G.ground), G.groundText), h('dt', 'Hands'), h('dd', G.handText), h('dt', 'Wrath'), h('dd', h('b', G.wrath), G.wrathText)),
        h('p.muted', 'Each level gives his hands and heart 7% more health and damage.'),
        h('div.row.wrap', { style: { marginTop: '10px' } },
          c ? tap(h('button.btn.grow' + (ok ? '.red' : ''), { type: 'button' }, 'Level up ', costEl('heart', p.hearts, c.hearts), costEl('coin', p.gold, c.gold)), () => {
            if (upgradeGiant(p, id)) { app.save(); app.sound('levelup'); app.haptic('win'); draw(); render(); } else { app.sound('deny'); app.toast(p.hearts < c.hearts ? 'Needs more hearts. Every win tears one out.' : 'Needs more gold.'); }
          }) : h('div.btn.ghost.grow', 'Highest level'),
          id === p.giant ? null : btn('Fight as ' + G.name, () => { p.giant = id; app.save(); app.sound('select'); app.haptic('deploy'); app.showGiant(); close(); render(); }, 'red grow')),
        btn(`Take his warband, "${WARBANDS[id].name}"`, () => { p.deck = WARBANDS[id].cards.slice(); app.save(); app.sound('select'); app.toast('Warband replaced.'); }, 'wide small ghost'));
      body.lastChild.style.marginTop = '8px';
    };
    draw();
  }
  render();
  return root;
}

// ---------- coffins ----------
export function coffinsScreen(app) {
  const p = app.p, root = h('section.screen', { 'data-screen': 'coffins' });
  function render() {
    clear(root).append(bar(app, 'Coffins'),
      h('div.scroll', h('div.coffin-grid', COFFIN_IDS.map(id => {
        const C = COFFINS[id], n = p.coffins[id];
        return tap(h('button.plate.coffin-cell' + (n ? '' : '.none'), { type: 'button', 'data-coffin': id }, coffinSvg(id), h('b', C.name), h('span', `${C.rolls} fighters, ${C.gold[0]} to ${C.gold[1]} gold`), h('div.n', '\u00d7' + n)),
          () => { if (n) reveal(app, id, render); else { app.sound('deny'); app.toast('None of those. Win battles to earn coffins.'); } });
      })), h('p', { style: { marginTop: '12px', textAlign: 'center' } }, 'Every battle pays a coffin. Wins pay better ones.')),
      tabs(app, 'coffins'));
  }
  render();
  return root;
}
// The opening: rattle, the lid creaks open, gold, then the fighters one tap at a time.
export function reveal(app, id, done) {
  const p = app.p, before = { ...p.lv }, loot = openCoffin(p, id);
  if (!loot) return;
  app.save();
  let stage = 0, i = -1, busy = false, hero = null;
  const boxWrap = h('div.stagebox', coffinSvg(id, true)), tip = h('div.tap', 'Tap to open'), fan = h('div.fan'), foot = h('div.foot');
  const root = h('div.reveal', { 'data-reveal': id }, h('h2', COFFINS[id].name), boxWrap, tip, fan, foot);
  const n = loot.cards.length;
  function fanOut(k) {
    const { card, count } = loot.cards[k], el = cardEl(app, card, { count });
    const o = k - (n - 1) / 2, gap = Math.min(60, (Math.min(innerWidth, 540) / 1.12 - 100) / Math.max(1, n - 1));   // the finished fan is shown 1.12 times larger: keep it on the screen
    el.style.transform = `translateX(${o * gap}px) rotate(${o * 5}deg)`; fan.append(el);
  }
  function step() {
    if (busy) return;
    if (stage === 0) {
      busy = true; stage = 1; app.sound('creak'); app.haptic('hit'); root.classList.add('rattle'); tip.textContent = '';
      setTimeout(() => { root.classList.add('open'); app.sound('open'); }, 480);
      setTimeout(() => { boxWrap.append(h('div.loot-gold', icon('coin'), '+' + fmt(loot.gold))); app.sound('coins'); app.haptic('coin'); tip.textContent = 'Tap'; busy = false; }, 1250);
      return;
    }
    if (hero) { hero.remove(); hero = null; fanOut(i); }
    if (stage === 1) { boxWrap.style.transition = 'opacity .25s, transform .25s'; boxWrap.style.opacity = '.0'; boxWrap.style.transform = 'scale(.8)'; root.querySelector('h2').textContent = ''; stage = 2; }
    i++;
    if (i < n) {
      const { card, count } = loot.cards[i], lv = p.lv[card], c = upgradeCost(lv);
      hero = h('div.hero', cardEl(app, card), h('div.x', `${CARDS[card].name} \u00d7${count}`),
        c ? h('div.meter', h('i' + (p.copies[card] < c.copies ? '.short' : ''), { style: { width: Math.min(100, p.copies[card] / c.copies * 100) + '%' } }), h('span', p.copies[card] >= c.copies ? 'Ready to level up' : `${p.copies[card]} of ${c.copies}`)) : null);
      root.append(hero); app.sound('reveal'); app.haptic('deploy');
      tip.textContent = i < n - 1 ? `Tap for the next (${n - 1 - i} left)` : 'Tap';
      return;
    }
    if (stage === 2) {
      stage = 3; tip.textContent = ''; root.removeEventListener('click', step);
      root.querySelector('h2').textContent = 'All yours'; root.classList.add('done');
      const more = COFFIN_IDS.find(c => p.coffins[c] > 0);
      foot.append(h('div.row', more ? btn('Open another', () => { root.remove(); reveal(app, more, done); }, 'red') : null, btn('Done', () => { root.remove(); if (done) done(); }, more ? '' : 'red')));
    }
  }
  void before;
  root.addEventListener('click', step);
  app.root.append(root);
}

// ---------- battle setup ----------
const SKULL_TEXT = ['Plays slowly and badly. Start here.', 'Knows what the cards do.', 'Thinks before it plays. Punishes mistakes.', 'Reads the battle several plays ahead.'];
let lastTab = 'solo', lastLevel = 1, lastTeam = '2v2', farGiant = 'skarn';
export function setupScreen(app, params) {
  const root = h('section.screen', { 'data-screen': 'setup' });
  if (params && params.tab) lastTab = params.tab;
  lastLevel = Math.min(lastLevel, 3);
  const levels = () => h('div', LEVELS.map((L, i) => tap(h('button.level' + (i === lastLevel ? '.on' : ''), { type: 'button', 'data-level': i },
    h('div.skulls', [0, 1, 2, 3].map(k => icon('skull', k <= i ? 'lit' : ''))), h('div.grow', h('b', L.name), h('span', SKULL_TEXT[i]))), () => { lastLevel = i; app.sound('click'); render(); })));
  const joinBox = () => {
    const input = h('input.input.code', { type: 'text', maxlength: '5', placeholder: 'Room code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Room code' });
    const go = () => { const v = input.value.trim().toUpperCase(); if (v.length !== 5) { app.sound('deny'); app.toast('Room codes are 5 letters.'); return; } app.joinRoom(v); };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    return h('div.field', input, btn('Join', go));
  };
  const offline = () => (app.netOk ? null : h('p', { style: { color: '#e0685c' } }, 'Playing over the internet did not load here. Solo and same phone still work.'));
  function render() {
    const T = [['solo', 'Solo'], ['friend', 'Friend'], ['team', 'Team'], ['same', 'Same phone']];
    let body;
    if (lastTab === 'solo') body = [h('div.plate.panel', h('h2', 'Against the computer'), levels()), btn('Fight', () => app.startSolo(lastLevel), 'red big wide')];
    else if (lastTab === 'friend') body = [
      h('div.plate.panel', h('h2', 'One against one'), h('p', 'Make a room, send your friend the link. Works across the room or across the world.'), offline(), h('div', { style: { height: '10px' } }), btn('Make a room', () => app.hostRoom('duel'), 'red wide'), h('div.sep'), h('p', { style: { marginBottom: '6px' } }, 'Got a code from a friend?'), joinBox())];
    else if (lastTab === 'team') body = [
      h('div.plate.panel', h('h2', 'Two heads, one body'),
        h('div.seg', [['2v2', 'Two against two'], ['coop', 'Co-op against computers']].map(([id, n]) => tap(h('button' + (lastTeam === id ? '.on' : ''), { type: 'button' }, n), () => { lastTeam = id; render(); }))),
        h('p', lastTeam === '2v2' ? 'Four giants. You and a friend share one heart and guard a hand each. Empty seats get a computer.' : 'You and a friend share a heart against two computers.'), offline(), h('div', { style: { height: '10px' } }),
        btn('Make a room', () => app.hostRoom(lastTeam), 'red wide'), h('div', { style: { height: '8px' } }), joinBox(), h('div.sep'),
        btn('Play now with computers', () => app.startTeam(lastLevel), 'wide'), h('p.muted', { style: { marginTop: '6px' } }, `Computers play at "${LEVELS[lastLevel].name}", the level picked under Solo.`))];
    else body = [
      h('div.plate.panel', h('h2', 'One phone, two giants'), h('p', 'Lay the phone flat between you. You take this end, your friend takes the far end, upside down. Both sides fight at level 9.'),
        h('h3', 'Your friend fights as'),
        h('div.seg', GIANT_IDS.map(g => tap(h('button' + (farGiant === g ? '.on' : ''), { type: 'button' }, GIANTS[g].name), () => { farGiant = g; render(); })))),
      btn('Fight', () => app.startSame(farGiant), 'red big wide')];
    clear(root).append(bar(app, 'Battle', () => app.go('home')),
      h('div.seg', T.map(([id, n]) => tap(h('button' + (lastTab === id ? '.on' : ''), { type: 'button', 'data-tab': id }, n), () => { lastTab = id; app.sound('click'); render(); }))),
      h('div.scroll', body));
  }
  render();
  return root;
}

// ---------- lobby ----------
export function lobbyScreen(app) {
  const root = h('section.screen', { 'data-screen': 'lobby' }), room = app.room;
  const MODE = { duel: 'One against one', '2v2': 'Two against two', coop: 'Co-op against computers' };
  function seat(s, i, side) {
    const open = !s;
    const el = h((open ? 'button' : 'div') + '.seat.s' + side + (s && s.you ? '.you' : ''), open ? { type: 'button' } : null,
      s && GIANTS[s.giant] ? app.art.img('giant', s.giant) : h('div.hole', icon(s && s.bot ? 'skull' : 'plus')),
      h('div.grow', h('b', s ? s.name || (s.bot ? 'Computer' : 'Giant') : 'Open seat'), h('span', s ? (s.bot ? 'Computer' : GIANTS[s.giant] ? GIANTS[s.giant].name : '') + (s.host ? ', host' : '') : 'Tap to sit here, or a computer takes it')),
      s && s.ready && !s.bot ? h('div.rdy', icon('check')) : null);
    if (open) tap(el, () => { app.sound('click'); room.sit(i); });
    return el;
  }
  function render() {
    const st = room.state || {}, seats = st.seats || [], team = st.mode !== 'duel';
    const me = seats.find(s => s && s.you) || {};
    const link = room.link || (location.origin + location.pathname + '?room=' + room.code);
    const sideSeats = side => seats.map((s, i) => [s, i]).filter(([, i]) => (room.sides[i] || 0) === side).map(([s, i]) => seat(s, i, side));
    clear(root).append(bar(app, 'Room', () => app.leaveRoom()),
      h('div.scroll',
        h('div.plate.roomcode', h('p', room.host ? 'Send this to your friend' : 'You are in room'), h('div.code', { 'data-code': room.code || '' }, room.code || '.....'), h('div.link', link),
          h('div.row', { style: { justifyContent: 'center' } },
            btn('Copy link', async () => { try { await navigator.clipboard.writeText(link); app.toast('Link copied.'); } catch { app.toast('Copy the link above by hand.'); } app.sound('click'); }, 'small', 'copy'),
            navigator.share ? btn('Share', () => { navigator.share({ title: 'Heartquake', text: 'Fight me in Heartquake.', url: link }).catch(() => {}); }, 'small', 'share') : null)),
        room.host ? h('div.plate.panel',
          h('div.seg', Object.keys(MODE).map(m => tap(h('button' + (st.mode === m ? '.on' : ''), { type: 'button' }, m === 'duel' ? 'Duel' : m === '2v2' ? '2v2' : 'Co-op'), () => { app.sound('click'); room.setMode(m); }))),
          toggle('Fair fight', 'Everyone at level 9, mods off.', !!st.fair, v => room.setFair(v)))
          : h('div.plate.panel', h('b', MODE[st.mode] || 'Waiting for the host'), h('p', st.fair ? 'Fair fight: everyone at level 9, mods off.' : 'Your own levels count.')),
        team ? [h('div.sidehead', h('i', { style: { background: 'var(--ember)' } }), 'First body'), h('div.seats', sideSeats(0)), h('div.sidehead', h('i', { style: { background: 'var(--cold)' } }), st.mode === 'coop' ? 'Second body: computers' : 'Second body'), h('div.seats', sideSeats(1))]
          : h('div.seats.duel', seats.slice(0, 2).map((s, i) => seat(s, i, room.sides[i] || 0))),
        h('p.muted', { style: { marginTop: '10px', textAlign: 'center' } }, room.status || (room.ping != null ? `Ping ${Math.round(room.ping)} ms` : ''))),
      room.host ? btn(seats.filter(s => s && !s.bot).length < 2 && st.mode === 'duel' ? 'Waiting for your friend' : 'Start the battle', () => room.start(), 'red big wide' + (st.mode === 'duel' && seats.filter(s => s && !s.bot).length < 2 ? ' wait' : ''))
        : btn(me.ready ? 'Ready. Waiting for the host' : 'Ready', () => { app.sound('select'); room.ready(!me.ready); }, (me.ready ? '' : 'red ') + 'big wide'));
    const w = root.querySelector('.btn.wait'); if (w) w.setAttribute('disabled', '');
  }
  room.onChange = render;
  root._leave = () => { if (room.onChange === render) room.onChange = null; };
  render();
  return root;
}

// ---------- results ----------
const VERDICT = {
  win: ['Heart torn out', ['He will not be needing it.', 'Still warm. Still twitching.', 'You put it with the others.']],
  loss: ['Your heart burst', ['It made a sound like a dropped melon.', 'On the bright side, less to carry.', 'He is wearing it as a hat.']],
  draw: ['Both hearts burst', ['Nobody won. Everybody lost. Lovely evening.']],
};
export function resultScreen(app, r) {
  const [title, lines] = VERDICT[r.result], rw = r.reward, me = r.stats || {};
  const spoil = (cls, pic, n, label, d) => { const el = h('div.spoil' + (cls ? '.' + cls : ''), pic, h('b', n), h('span', label)); el.style.animationDelay = d + 's'; return el; };
  const spoils = rw ? h('div.spoils',
    spoil('', icon('coin'), '+' + rw.gold, 'Gold', 0.5),
    spoil(rw.trophies < 0 ? 'neg' : '', icon('trophy'), (rw.trophies >= 0 ? '+' : '') + rw.trophies, 'Trophies', 0.65),
    spoil('', icon('heart'), '+' + rw.hearts, rw.hearts === 1 ? 'Heart' : 'Hearts', 0.8),
    spoil('', coffinSvg(rw.coffin), '', COFFINS[rw.coffin].name, 0.95)) : null;
  if (rw) setTimeout(() => app.sound(r.result === 'win' ? 'trophy' : 'coin'), 600);
  return h('section.screen.result.' + r.result, { 'data-screen': 'result', 'data-result': r.result },
    h('div.verdict', h('h1', r.title || title), h('p', r.reason || lines[Math.floor(Math.random() * lines.length)])),
    h('div.plate.pad',
      h('div.tally', h('div.stat', h('span', 'Damage dealt'), h('b', fmt(me.dealt || 0))), h('div.stat', h('span', 'Kills'), h('b', fmt(me.kills || 0))), h('div.stat', h('span', 'Cards played'), h('b', fmt(me.played || 0)))),
      spoils,
      rw && app.p.streak > 1 ? h('p', { style: { marginTop: '8px', textAlign: 'center' } }, `${app.p.streak} wins in a row. Each one adds gold and better coffins.`) : null,
      h('div.row', { style: { marginTop: '10px' } },
        rw ? btn('Open the coffin', () => reveal(app, rw.coffin, () => {}), 'grow', 'coffin') : null,
        r.rematch ? btn(r.rematchLabel || 'Again', () => { app.sound('select'); r.rematch(); }, 'red grow') : null),
      btn('Home', () => { app.sound('back'); app.leaveBattle(); }, 'wide ghost small')));
}

// ---------- settings ----------
export function settingsScreen(app) {
  const p = app.p;
  const name = h('input.input', { type: 'text', maxlength: '16', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Your name' }); name.value = p.name;
  name.addEventListener('change', () => { const v = name.value.trim().slice(0, 16); if (v) { p.name = v; app.save(); app.toast('Name changed.'); } else name.value = p.name; });
  const set = k => v => { p.set[k] = v; app.save(); app.applySettings(); app.sound('toggle'); };
  return h('section.screen', { 'data-screen': 'settings' }, bar(app, 'More'),
    h('div.scroll',
      h('div.plate.panel', h('h3', { style: { marginTop: 0 } }, 'Your name'), name),
      h('div.plate.panel',
        toggle('Sound', null, p.set.sound, set('sound')), toggle('Music', null, p.set.music, set('music')),
        toggle('Gore', 'Off: ash and sparks instead of blood, and bodies stay in one piece.', p.set.gore, set('gore')),
        toggle('Vibration', 'On phones that can.', p.set.haptics, set('haptics'))),
      h('div.stack', { style: { marginBottom: '10px' } },
        btn('How to play', () => app.go('how'), 'wide', 'book'),
        btn('Play the first battle again', () => app.firstBattle(), 'wide', 'blades'),
        btn('Mod menu', () => app.go('mods'), 'wide', 'wrench')),
      h('div.plate.panel', h('h3', { style: { marginTop: 0 } }, 'About'),
        h('p', 'Heartquake is an original game. Every giant, fighter, name and sound in it was made for it. Sounds are synthesised on your phone; nothing is downloaded but the game itself.'),
        h('p', { style: { marginTop: '6px' } }, 'To keep it on your home screen: open the browser menu and choose "Add to Home Screen".'),
        h('p', { style: { marginTop: '6px' } }, 'For adults (18+): heavy cartoon gore and bad jokes.'),
        h('p.muted', { style: { marginTop: '6px' } }, 'Built with three.js (MIT) and PeerJS (MIT). Your progress is saved on this phone only.'))),
    tabs(app, 'settings'));
}

// ---------- mod menu ----------
export function modsScreen(app) {
  const p = app.p, root = h('section.screen', { 'data-screen': 'mods' });
  const did = (msg, snd = 'coin') => { app.save(); app.sound(snd); app.toast(msg); render(); };
  function render() {
    const top = root.querySelector('.scroll') ? root.querySelector('.scroll').scrollTop : 0;
    clear(root).append(bar(app, 'Mod menu', () => app.go('settings')),
      h('div.scroll',
        h('div.hazard', h('b', 'Cheats'), 'This screen breaks the game on purpose. Mods are ignored in fair fight friend battles.'),
        h('div.plate.panel', Object.keys(MODS).map(k => { const t = toggle(MODS[k].name, MODS[k].text, p.mods[k], v => { p.mods[k] = v; app.save(); app.sound('toggle'); }); t.dataset.mod = k; return t; })),
        h('div.plate.panel', h('h3', { style: { marginTop: 0 } }, 'Hand-outs'),
          h('div.grid2',
            btn('+100,000 gold', () => { cheat.gold(p); did('100,000 gold added.', 'coins'); }, 'small', 'coin'),
            btn('+100 hearts', () => { cheat.hearts(p); did('100 hearts added.'); }, 'small', 'heart'),
            COFFIN_IDS.map(c => btn('+10 ' + COFFINS[c].name, () => { cheat.coffins(p, c); did('10 added.'); }, 'small')),
            btn('+500 copies of every card', () => { cheat.copies(p); did('500 copies of everything.'); }, 'small'),
            btn('Max everything', () => { cheat.maxAll(p); did('Every card and giant at level ' + MAX_LEVEL + '.', 'levelup'); }, 'small red'))),
        h('div.plate.panel', h('h3', { style: { marginTop: 0 } }, 'Set any card\u2019s level'),
          CARD_IDS.map(c => h('div.lvrow', { 'data-lv': c }, h('div.nm', CARDS[c].name),
            tap(h('button.btn.small', { type: 'button', 'aria-label': 'Lower' }, icon('minus')), () => { cheat.setLevel(p, c, p.lv[c] - 1); app.save(); app.sound('click'); render(); }),
            h('div.v', String(p.lv[c])),
            tap(h('button.btn.small', { type: 'button', 'aria-label': 'Raise' }, icon('plus')), () => { cheat.setLevel(p, c, p.lv[c] + 1); app.save(); app.sound('click'); render(); }),
            btn('Max', () => { cheat.max(p, c); app.save(); app.sound('click'); render(); }, 'small')))),
        h('div.plate.panel', h('h3', { style: { marginTop: 0 } }, 'Undo'),
          h('div.stack',
            btn('Reset every level to 1', () => { cheat.resetLevels(p); did('Every level back to 1.', 'back'); }, 'wide small'),
            btn('Wipe my whole save', async () => { if (await app.confirm('Wipe everything?', 'Gold, levels, coffins and trophies all go. Your name stays.', 'Wipe it')) { const name = p.name; Object.assign(p, freshProfile(), { name }); did('Save wiped.', 'back'); } }, 'wide small')))));
    root.querySelector('.scroll').scrollTop = top;
  }
  render();
  return root;
}

// ---------- how to play ----------
const PIC = {
  goal: '<rect x="22" y="4" width="56" height="92" fill="#1b1917" stroke="#544c45" stroke-width="2"/><path d="M22 50h56" stroke="#544c45" stroke-dasharray="4 4"/><circle cx="50" cy="14" r="7" fill="#3fa9ff"/><rect x="28" y="24" width="10" height="8" fill="#3fa9ff"/><rect x="62" y="24" width="10" height="8" fill="#3fa9ff"/><circle cx="50" cy="86" r="7" fill="#ff7a2a"/><rect x="28" y="68" width="10" height="8" fill="#ff7a2a"/><rect x="62" y="68" width="10" height="8" fill="#ff7a2a"/><path d="M50 74V28m0 0l-7 9m7-9l7 9" stroke="#dcd2bd" stroke-width="3.500" fill="none"/>',
  blood: '<path d="M50 8c11 15 24 27 24 42a24 24 0 0 1-48 0c0-15 13-27 24-42z" fill="#a3170f" stroke="#2a0605" stroke-width="3"/><text x="50" y="62" text-anchor="middle" font-size="30" font-family="Georgia,serif" fill="#fff3e4">4</text><g fill="#a3170f"><rect x="8" y="84" width="12" height="9"/><rect x="22" y="84" width="12" height="9"/><rect x="36" y="84" width="12" height="9"/><rect x="50" y="84" width="12" height="9"/></g><g fill="#2a1512"><rect x="64" y="84" width="12" height="9"/><rect x="78" y="84" width="12" height="9"/></g>',
  ground: '<g stroke="#0d0c0b" stroke-width="2"><path d="M20 12l14-8 14 8v16l-14 8-14-8z" fill="#2b4a63"/><path d="M52 12l14-8 14 8v16l-14 8-14-8z" fill="#2b4a63"/><path d="M36 38l14-8 14 8v16l-14 8-14-8z" fill="#3a3531"/><path d="M4 38l14-8 14 8v16l-14 8-14-8z" fill="#7a4420"/><path d="M68 38l14-8 14 8v16l-14 8-14-8z" fill="#2b4a63"/><path d="M20 64l14-8 14 8v16l-14 8-14-8z" fill="#7a4420"/><path d="M52 64l14-8 14 8v16l-14 8-14-8z" fill="#7a4420"/></g><circle cx="34" cy="72" r="6" fill="#ff7a2a"/><circle cx="18" cy="46" r="5" fill="#ff7a2a"/>',
  spell: '<circle cx="50" cy="60" r="26" fill="none" stroke="#ffc24a" stroke-width="3" stroke-dasharray="7 5"/><circle cx="50" cy="52" r="9" fill="#dcd2bd"/><path d="M36 84c0-12 6-20 14-20s14 8 14 20z" fill="#dcd2bd"/><path d="M50 4l6 14h-4v14h-4V18h-4z" fill="#b81f17" transform="rotate(180 50 18)"/>',
  wrath: '<path d="M50 6l30 17v54L50 94 20 77V23z" fill="#4a0d0a" stroke="#dcd2bd" stroke-width="3"/><path d="M54 22L34 54h13l-5 26 26-34H54z" fill="#dcd2bd"/>',
  phases: '<rect x="6" y="40" width="88" height="14" fill="#1b1917" stroke="#544c45" stroke-width="2"/><rect x="7" y="41" width="58" height="12" fill="#3a3531"/><rect x="65" y="41" width="14" height="12" fill="#8f1b14"/><rect x="79" y="41" width="14" height="12" fill="#d8362a"/><g font-size="13" font-family="Arial Narrow,Arial,sans-serif" font-weight="700" fill="#dcd2bd" text-anchor="middle"><text x="65" y="34">2:00</text><text x="80" y="70">3:00</text></g><path d="M65 36v6M80 56v6" stroke="#dcd2bd" stroke-width="2"/>',
};
export function howScreen(app) {
  const row = (pic, title, text) => h('div.plate.how', svg(PIC[pic], 'pic'), h('div', h('b', title), h('p', text)));
  return h('section.screen', { 'data-screen': 'how' }, bar(app, 'How to play', () => app.go('settings'), true),
    h('div.scroll',
      row('goal', 'Tear out his heart', 'Your heart is at your end, his is at the far end. Two giant hands guard each. Sever a hand and the ribs around that heart crack open.'),
      row('blood', 'Blood raises fighters', 'Blood fills by itself. Every card costs some. Drag a card onto the field, or tap the card and then the ground.'),
      row('ground', 'Fight on your ground', 'You can only raise fighters on ground you own. Your fighters take ground as they push forward, and your giant\u2019s ground helps them.'),
      row('spell', 'Spells work two ways', 'Drop a spell on the enemy to hurt him. Drop it on one of your own fighters to power him up instead.'),
      row('wrath', 'Wrath', 'Your giant\u2019s own attack fills slowly, and faster when your hands and heart are hit. When it is full, tap it and pick a spot.'),
      row('phases', 'It always ends', 'At 2:00 blood comes twice as fast. At 3:00 the heartquake starts: both hearts bleed until one bursts.'),
      h('div.plate.panel', h('h2', 'With a friend'), h('p', 'Battle, then Friend, then Make a room. Send the link. When your friend opens it you are both in the room. Team battles and one-phone battles are on the same screen.')),
      btn('Got it', () => app.go('home'), 'red wide')));
}

// ---------- versus splash (shown while the arena is built) ----------
export function versusScreen(app, v) {
  const who = (pl, cls) => h('div.who' + cls, app.art.img('giant', pl.giant), h('b', GIANTS[pl.giant].name), h('span', pl.name));
  const A = ARENAS[v.arena] || {};
  return h('section.screen.versus', { 'data-screen': 'versus' },
    h('div.vs-row', who(v.me, ''), h('div.v', 'v'), who(v.foe, '.foe')),
    v.team ? h('p', v.team) : null,
    h('div.where', h('b', A.name || ''), h('p', A.event ? `${A.event}. ${A.eventText}` : '')));
}
export { DECK_SIZE };
