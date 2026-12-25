// Small DOM helpers and every icon in the game (all drawn here as SVG paths: no icon fonts, no emoji).

// h('div.a.b', { onclick, text, html, style, data-x }, child, [children], 'text')
export function h(spec, attrs, ...kids) {
  const parts = spec.split('.'), el = document.createElement(parts[0] || 'div');
  if (parts.length > 1) el.className = parts.slice(1).join(' ');
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') { if (v) el.className += ' ' + v; }
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
export const fill = (el, ...kids) => { clear(el); add(el, kids); return el; };
export const clear = el => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
export const fmt = n => Math.round(n).toLocaleString('en-GB');
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

const P = {
  // a drop of blood
  drop: 'M12 1.5c3.2 4.6 7 8.300 7 12.6a7 7 0 0 1-14 0c0-4.300 3.800-8 7-12.600z',
  coin: 'M12 2.500a9.500 9.500 0 1 0 0 19 9.500 9.500 0 0 0 0-19zm0 3a6.500 6.500 0 1 1 0 13 6.500 6.500 0 0 1 0-13zm-1 2.500v8h2v-8z',
  // a horned skull cup
  trophy: 'M6 3h12v2h3.500c0 4-1.600 6.400-4.300 7A5.600 5.600 0 0 1 13.200 15v3H16l1 3H7l1-3h2.800v-3A5.600 5.600 0 0 1 6.800 12C4.100 11.400 2.500 9 2.500 5H6zm0 4H4.700c.2 1.400.7 2.400 1.300 3zm12 0v3c.6-.6 1.100-1.600 1.300-3z',
  // an anatomical heart, not a valentine
  heart: 'M9.200 2h2.300v3.200c.7-.5 1.500-.7 2.500-.7V2.600h2.200v2.300c2.600.9 4.300 3.300 4.300 6.300 0 5-4 8.800-8.700 10.800C7 20 3.500 16.200 3.500 11.600c0-3 2-5.500 4.700-6.300L7 3.200 9 2.300zM8.500 9.200c-1.200.6-1.800 1.800-1.800 3.100h2c0-.7.3-1.200.8-1.500z',
  hand: 'M7.500 11V4.700a1.400 1.400 0 0 1 2.800 0V10h.7V2.900a1.400 1.400 0 0 1 2.800 0V10h.7V4a1.400 1.400 0 0 1 2.800 0v8.300l1.500-2.200a1.500 1.500 0 0 1 2.500 1.600l-3.500 7.100A6 6 0 0 1 12.400 22h-.6a6.300 6.300 0 0 1-6.300-6.300v-7a1.400 1.400 0 0 1 2.800 0V11z',
  coffin: 'M8 1.500h8l4.500 6.500L17 22.500H7L3.500 8zm3 5.500v2.500H8.500v2H11V17h2v-5.500h2.500v-2H13V7z',
  gear: 'M10.300 2h3.400l.5 2.600 1.700.7 2.200-1.500 2.400 2.400-1.500 2.200.7 1.700 2.600.5v3.400l-2.600.5-.7 1.700 1.500 2.200-2.400 2.400-2.200-1.500-1.700.7-.5 2.600h-3.400l-.5-2.600-1.700-.7-2.200 1.500-2.400-2.400 1.500-2.200-.7-1.700-2.600-.5v-3.400l2.600-.5.7-1.700-1.500-2.200 2.400-2.400 2.200 1.500 1.700-.7zM12 8.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7z',
  // two cleavers crossed
  blades: 'M4 2.500l8 8 8-8 1.500 1.500-8 8 4.200 4.200 1.600-1.600 1.400 1.400-1.800 1.800 2.100 2.100-1.600 1.600-2.100-2.100-1.800 1.800-1.400-1.400 1.600-1.600L12 14l-4.200 4.200 1.600 1.600L8 21.200l-1.800-1.800-2.100 2.100L2.500 19.900l2.100-2.100L2.800 16l1.400-1.400 1.600 1.600L10 12 2.500 4z',
  // a brow, two eyes and a jaw: a giant's face
  giant: 'M4 3l3 2.500L12 3l5 2.500L20 3l1.500 8-2 5.500-3 1.500-1 3.500h-7l-1-3.500-3-1.500-2-5.500zm3.200 7.200l-.7 1.800 3.500.8.5-1.800zm9.600 0l-3.300.8.5 1.800 3.500-.8zM9 16.500v2h1.200v-1.300h1.200v1.300h1.200v-1.300h1.200v1.300H15v-2z',
  home: 'M12 2.500L22 11h-2.500v10h-5v-6h-5v6h-5V11H2z',
  back: 'M10.500 4l1.600 1.600L7.300 10.400H21v2.300H7.300l4.800 4.800L10.500 19 3 11.500z',
  pause: 'M6 4h4.500v16H6zm7.500 0H18v16h-4.500z',
  copy: 'M8 2h12v15h-3v-2.200h.8V4.200h-7.600V5H8zM4 7h12v15H4zm2.200 2.200v10.600h7.600V9.200z',
  share: 'M17.500 2a3.500 3.500 0 1 1-2.600 5.800L9.400 10.600a3.500 3.500 0 0 1 0 2.800l5.500 2.800a3.500 3.500 0 1 1-1 2l-5.500-2.800a3.500 3.500 0 1 1 0-6.800l5.500-2.800A3.500 3.500 0 0 1 17.500 2z',
  skull: 'M12 2c5 0 8.500 3.400 8.500 7.800 0 2.600-1.200 4.500-2.800 5.700V19h-2v3h-1.800v-3h-1v3h-1.800v-3h-1v3H8.300v-3h-2v-3.500C4.700 14.300 3.500 12.400 3.500 9.800 3.500 5.400 7 2 12 2zM8.500 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM12 13.500l-1.200 2.500h2.400z',
  flag: 'M5 2h2v1.500h12l-2.500 4.500L19 12.500H7V22H5z',
  speech: 'M3 3h18v13h-9l-5.500 5v-5H3z',
  plus: 'M10.500 4h3v6.500H20v3h-6.500V20h-3v-6.500H4v-3h6.500z',
  minus: 'M4 10.500h16v3H4z',
  check: 'M9.200 16.200L4.800 11.800 2.700 13.900l6.500 6.500L21.500 8.100 19.400 6z',
  x: 'M5.600 3.500L12 9.900l6.400-6.400 2.100 2.100L14.100 12l6.400 6.400-2.100 2.100L12 14.100l-6.400 6.400-2.100-2.100L9.900 12 3.500 5.600z',
  sound: 'M3 9h4l5-4.500v15L7 15H3zm12.500-1.500a6 6 0 0 1 0 9l-1.400-1.500a4 4 0 0 0 0-6zm2.800-2.800a10 10 0 0 1 0 14.600l-1.400-1.500a8 8 0 0 0 0-11.600z',
  wrath: 'M13 1.500L5 13h5l-2 9.500L19 10h-5.500z',
  wrench: 'M15.500 2a6 6 0 0 1 2.100.4l-3.300 3.300.7 2.800 2.800.7 3.300-3.300a6 6 0 0 1-7.600 7.700L6 21.100a2.200 2.200 0 0 1-3.100-3.100l7.500-7.500A6 6 0 0 1 15.500 2z',
  book: 'M3 4h7.500c.6 0 1.100.2 1.500.6.400-.4.900-.6 1.500-.6H21v15h-7.500c-.6 0-1.100.3-1.500 1-.4-.7-.9-1-1.500-1H3zm2.200 2.200v10.600h5.700V6.200zm7.900 0v10.600h5.700V6.200z',
  phone: 'M7 1.500h10a1.500 1.500 0 0 1 1.500 1.500v18a1.500 1.500 0 0 1-1.500 1.500H7A1.500 1.500 0 0 1 5.500 21V3A1.500 1.500 0 0 1 7 1.500zm.7 2.500v14h8.600V4zM12 19.300a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  people: 'M8 4a3.200 3.200 0 1 1 0 6.400A3.200 3.200 0 0 1 8 4zm8.500 1a2.700 2.700 0 1 1 0 5.400 2.700 2.700 0 0 1 0-5.400zM8 12c3.300 0 6 2 6 5v3H2v-3c0-3 2.700-5 6-5zm8.500.400c3 0 5.500 1.800 5.500 4.600v3h-6v-3c0-1.700-.6-3.200-1.700-4.300.7-.2 1.400-.3 2.200-.3z',
  lock: 'M12 2a5 5 0 0 1 5 5v3h2v12H5V10h2V7a5 5 0 0 1 5-5zm0 2.200A2.800 2.800 0 0 0 9.200 7v3h5.600V7A2.800 2.800 0 0 0 12 4.200z',
};
const NS = 'http://www.w3.org/2000/svg';
export function icon(name, cls) {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic' + (cls ? ' ' + cls : '')); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', P[name] || P.x); p.setAttribute('fill-rule', 'evenodd'); s.append(p);
  return s;
}
export function svg(markup, cls, viewBox) {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', viewBox || '0 0 100 100'); if (cls) s.setAttribute('class', cls); s.innerHTML = markup; return s;
}
// The blood drop behind a card's cost.
export const dropSvg = () => svg('<path d="M12 .8c3.600 5 8 9 8 13.800a8 8 0 0 1-16 0C4 9.800 8.400 5.800 12 .8z" fill="#a3170f" stroke="#2a0605" stroke-width="1.400"/><path d="M8.200 14.500c0 2.300 1.500 3.900 3.300 4.300" fill="none" stroke="#f08a7c" stroke-width="1.500" stroke-linecap="round" opacity=".75"/>', null, '0 0 24 24');

// Loot coffins. One silhouette (ours: a tall six-sided box with a split lid), four materials.
const COFFIN_ART = {
  pine: { a: '#8a6a45', b: '#5d452c', c: '#3a2a1b', trim: '#2a211a', mark: '#2a1d12' },
  iron: { a: '#7d7f82', b: '#4c4f53', c: '#2a2c2f', trim: '#1a1b1d', mark: '#c9cbce' },
  plague: { a: '#7e8a4a', b: '#4b5630', c: '#28301a', trim: '#1a1f12', mark: '#d6d98c' },
  black: { a: '#3a3338', b: '#1f1b1f', c: '#0e0c0e', trim: '#c79a4a', mark: '#c79a4a' },
};
export function coffinSvg(id, open) {
  const c = COFFIN_ART[id] || COFFIN_ART.pine, g = 'cg' + id + (open ? 'o' : '');
  const shape = 'M28 4h44l22 42-18 100H24L6 46z';
  const planks = id === 'pine' ? '<path d="M39 5l-9 140M61 5l9 140" stroke="' + c.c + '" stroke-width="1.500" opacity=".7"/><path d="M45 30q4 8 0 18M66 84q-3 9 1 20" stroke="' + c.c + '" stroke-width="1.200" fill="none" opacity=".6"/>' : '';
  const bands = id === 'iron' || id === 'black' ? '<path d="M10 52h80M18 110h64" stroke="' + c.trim + '" stroke-width="7"/><g fill="' + c.mark + '"><circle cx="18" cy="52" r="2"/><circle cx="82" cy="52" r="2"/><circle cx="50" cy="52" r="2"/><circle cx="25" cy="110" r="2"/><circle cx="75" cy="110" r="2"/><circle cx="50" cy="110" r="2"/></g>' : '';
  const nails = id === 'pine' ? '<g fill="#1d1712"><circle cx="30" cy="12" r="1.800"/><circle cx="70" cy="12" r="1.800"/><circle cx="14" cy="47" r="1.800"/><circle cx="86" cy="47" r="1.800"/><circle cx="28" cy="138" r="1.800"/><circle cx="72" cy="138" r="1.800"/></g>' : '';
  const drips = id === 'plague' ? '<path d="M24 18q3 10 0 16t2 9M76 60q-3 9 0 15M40 120q2 8 0 14" stroke="#c9d06a" stroke-width="2.500" fill="none" stroke-linecap="round" opacity=".75"/><circle cx="50" cy="82" r="13" fill="none" stroke="' + c.mark + '" stroke-width="3"/><path d="M50 69v26M39 76l22 12M61 76L39 88" stroke="' + c.mark + '" stroke-width="2.500"/>' : '';
  const mark = id === 'black' ? '<path d="M50 62l14 20-14 34-14-34z" fill="none" stroke="' + c.mark + '" stroke-width="2.500"/><circle cx="50" cy="84" r="4" fill="' + c.mark + '"/>' : id === 'iron' ? '<path d="M50 66v32M38 78h24" stroke="' + c.mark + '" stroke-width="5" opacity=".8"/>' : id === 'pine' ? '<path d="M50 58v40M38 72h24" stroke="' + c.mark + '" stroke-width="4.500" opacity=".8"/>' : '';
  const body = `<defs><linearGradient id="${g}" x1="0" x2="1"><stop offset="0" stop-color="${c.a}"/><stop offset=".55" stop-color="${c.b}"/><stop offset="1" stop-color="${c.c}"/></linearGradient></defs>`;
  const inside = `<g class="inside"><path d="${shape}" fill="#070606"/><path d="M30 10h40l19 37-15 92H26L11 47z" fill="#1a0706"/><ellipse cx="50" cy="118" rx="22" ry="8" fill="#c79a4a" opacity=".9"/><ellipse cx="50" cy="114" rx="15" ry="5" fill="#e6c377"/></g>`;
  const lid = `<g class="lid"><path d="${shape}" fill="url(#${g})" stroke="${c.trim}" stroke-width="3" stroke-linejoin="round"/>${planks}${bands}${nails}${drips}${mark}<path d="M29 6h42l20 40" fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="2"/></g>`;
  return svg(body + (open ? inside : '') + lid, 'coffin', '0 0 100 150');
}

// Hold-free tap: fires on click, with a pressed look on touch down. Returns the element.
export function tap(el, fn) { el.addEventListener('click', e => { e.stopPropagation(); fn(e); }); return el; }
export function btn(label, fn, cls, ic) { return tap(h('button.btn' + (cls ? '.' + cls.split(' ').join('.') : ''), { type: 'button' }, ic ? icon(ic) : null, label), fn); }
