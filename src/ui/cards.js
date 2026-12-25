// Card frames and portrait images. Portraits come from the stage (stage.portrait); while one is still being drawn the
// image is refreshed until it settles.
import { CARDS, GIANTS, CARD_IDS, GIANT_IDS } from '../sim/data.js';
import { levelMul } from '../sim/sim.js';
import { h, dropSvg, fmt } from './dom.js';

const CARD_PX = 192, GIANT_PX = 384;

export function createArt(getStage) {
  const done = new Map(), live = new Set();
  let timer = 0, pending = null;   // how many portraits the stage is still drawing (0 once the module is known to be idle or absent)
  import('../render/portraits.js').then(m => { pending = typeof m.portraitsPending === 'function' ? m.portraitsPending : () => 0; }).catch(() => { pending = () => 0; });
  function ask(kind, id) {
    const st = getStage();
    if (!st || !st.portrait) return standIn(kind, id);
    try { return st.portrait(kind, id, kind === 'giant' ? GIANT_PX : CARD_PX) || standIn(kind, id); } catch { return standIn(kind, id); }
  }
  function tick() {
    for (const im of live) {
      im._n++;
      if (!im.isConnected && im._n > 4) { live.delete(im); continue; }
      const url = ask(im._kind, im._id);
      if (url !== im._u) { im._u = url; im.src = url; }
      if (im._n > 30 || (im._n > 2 && pending && pending() === 0)) { done.set(im._kind + im._id, url); live.delete(im); }
    }
    if (!live.size) { clearInterval(timer); timer = 0; }
  }
  function img(kind, id, cls) {
    const im = h('img' + (cls ? '.' + cls : ''), { alt: '', draggable: 'false', decoding: 'async' });
    const key = kind + id, hit = done.get(key);
    if (hit) { im.src = hit; return im; }
    im._kind = kind; im._id = id; im._n = 0; im._u = ask(kind, id); im.src = im._u;
    live.add(im); if (!timer) timer = setInterval(tick, 350);
    return im;
  }
  // Draw every portrait ahead of need, one at a time, so opening the warband does not stall.
  function warm() {
    const list = [...GIANT_IDS.map(id => ['giant', id]), ...CARD_IDS.map(id => ['card', id])];
    let i = 0;
    const next = () => { if (i >= list.length) return; const [k, id] = list[i++]; if (!pending) { i--; setTimeout(next, 300); return; } if (!done.has(k + id)) { const u = ask(k, id); if (pending() === 0) done.set(k + id, u); } setTimeout(next, 90); };
    setTimeout(next, 600);
  }
  function forget() { done.clear(); }
  return { img, warm, forget };
}

const standCache = new Map();
function standIn(kind, id) {
  const key = kind + id; if (standCache.has(key)) return standCache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 50, 6, 64, 64, 96); gr.addColorStop(0, '#2b2724'); gr.addColorStop(1, '#0b0a0a'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  g.fillStyle = kind === 'giant' ? GIANTS[id].color : '#6b6257'; g.globalAlpha = 0.5; g.beginPath(); g.arc(64, 50, 22, 0, 7); g.fill(); g.fillRect(34, 78, 60, 50);
  const url = c.toDataURL(); standCache.set(key, url); return url;
}

// A card frame. opts: { lv, count, tag: 'button' | 'div', cost (override), plain }
export function cardEl(app, id, opts = {}) {
  const C = CARDS[id], lv = opts.lv == null ? app.p.lv[id] : opts.lv;
  const el = h((opts.tag || 'div') + '.card.' + C.type, opts.tag === 'button' ? { type: 'button', 'aria-label': C.name } : null,
    h('div.card-in', app.art.img('card', id, 'card-art'), h('div.card-name', C.name), h('div.card-role', C.role)),
    h('div.card-cost', dropSvg(), h('b', String(opts.cost == null ? C.cost : opts.cost))),
    opts.plain ? null : pips(lv),
    opts.count ? h('div.count', '\u00d7' + opts.count) : null);
  el.dataset.card = id;
  return el;
}
// Five pips, three tiers: bone for levels 1-5, brass for 6-10, blood for 11-15.
export function pips(lv) {
  const tier = Math.floor((lv - 1) / 5), n = (lv - 1) % 5 + 1, el = h('div.pips.t' + tier);
  for (let i = 0; i < 5; i++) el.append(h('i' + (i < n ? '.on' : '')));
  el.title = 'Level ' + lv;
  return el;
}

// What a card does at a level, in plain numbers. Returns [[label, value, gain at the next level or '']].
export function statsOf(id, lv) {
  const C = CARDS[id], m = levelMul(lv), up = levelMul(lv + 1) - m, out = [];
  const g = v => (lv < 15 && v ? '+' + fmt(Math.max(1, v * up)) : '');
  if (C.hp) out.push(['Health', fmt(C.hp * m), g(C.hp)]);
  if (C.dmg) out.push([C.type === 'spell' ? 'Damage' : 'Hit', fmt(C.dmg * m), g(C.dmg)]);
  if (C.dmg && C.int) out.push(['Hits every', C.int + 's', '']);
  if (C.range) out.push(['Reach', C.range > 2 ? C.range + ' paces' : 'Melee', '']);
  if (C.spd) out.push(['Speed', C.spd >= 1.9 ? 'Fast' : C.spd >= 1.15 ? 'Brisk' : C.spd >= 0.9 ? 'Steady' : 'Slow', '']);
  if (C.n) out.push(['Count', '\u00d7' + C.n, '']);
  if (C.rad) out.push(['Area', C.rad + ' paces', '']);
  if (C.dur) out.push(['Lasts', C.dur + 's', '']);
  if (C.life) out.push(['Stands for', C.life + 's', '']);
  out.push(['Hits', C.type === 'spell' ? 'An area' : C.tg === 'struct' ? 'Hands, heart' : C.air ? 'Ground, air' : C.dmg ? 'Ground' : 'Nothing', '']);
  return out;
}
export const avgCost = deck => (deck.reduce((a, c) => a + CARDS[c].cost, 0) / Math.max(1, deck.length)).toFixed(1);
