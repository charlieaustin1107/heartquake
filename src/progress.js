// Your profile: gold, card levels, loot coffins, trophies, and the mod menu. Saved on this phone only.
import { CARD_IDS, GIANT_IDS, WARBANDS, DECK_SIZE } from './sim/data.js';

export const MAX_LEVEL = 15;
// Copies and gold needed to go from level n to n + 1.
export const upgradeCost = lv => lv >= MAX_LEVEL ? null : { copies: Math.round(2 * 1.45 ** (lv - 1)), gold: Math.round(50 * 1.5 ** (lv - 1) / 10) * 10 };
export const COFFINS = {
  pine: { name: 'Pine Box', gold: [60, 110], rolls: 2, copies: [2, 5] },
  iron: { name: 'Iron Casket', gold: [160, 280], rolls: 3, copies: [5, 10] },
  plague: { name: 'Plague Coffin', gold: [380, 620], rolls: 4, copies: [10, 20] },
  black: { name: 'Black Sarcophagus', gold: [1000, 1600], rolls: 6, copies: [22, 40] },
};
export const COFFIN_IDS = Object.keys(COFFINS);

const KEY = 'heartquake.v1';
const zero = ids => Object.fromEntries(ids.map(i => [i, 0])), one = ids => Object.fromEntries(ids.map(i => [i, 1]));
export const freshProfile = () => ({
  name: '', gold: 200, trophies: 0, wins: 0, games: 0, streak: 0, giant: 'vulkar', deck: WARBANDS.vulkar.cards.slice(),
  lv: one(CARD_IDS), copies: zero(CARD_IDS), glv: one(GIANT_IDS), hearts: 0, coffins: { pine: 1, iron: 0, plague: 0, black: 0 },
  mods: { blood: false, free: false, wrath: false, god: false }, set: { sound: true, music: true, gore: true, haptics: true },
});
const n = (v, d, max = 1e9) => Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : d;
export function cleanProfile(raw) { // tolerate old, partial or damaged saves
  const f = freshProfile(), p = raw && typeof raw === 'object' ? raw : {}, o = { ...f };
  if (typeof p.name === 'string') o.name = p.name.slice(0, 16);
  for (const k of ['gold', 'trophies', 'wins', 'games', 'streak', 'hearts']) o[k] = n(p[k], f[k]);
  if (GIANT_IDS.includes(p.giant)) o.giant = p.giant;
  if (validDeck(p.deck)) o.deck = p.deck.slice();
  for (const [k, max, min] of [['lv', MAX_LEVEL, 1], ['glv', MAX_LEVEL, 1], ['copies', 1e6, 0], ['coffins', 9999, 0]]) for (const i in f[k]) o[k][i] = Math.max(min, n(p[k]?.[i], f[k][i], max));
  for (const k of ['mods', 'set']) for (const i in f[k]) if (typeof p[k]?.[i] === 'boolean') o[k][i] = p[k][i];
  return o;
}
export const validDeck = d => Array.isArray(d) && d.length === DECK_SIZE && new Set(d).size === DECK_SIZE && d.every(c => CARD_IDS.includes(c));
export function load() { try { return cleanProfile(JSON.parse(localStorage.getItem(KEY))); } catch { return freshProfile(); } }
export function save(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private browsing: play on without saving */ } }

// result: 'win' | 'loss' | 'draw'. Losing still pays, so a bad night still moves you forward.
export function reward(p, result, rand = Math.random) {
  const win = result === 'win'; p.games++;
  if (win) { p.wins++; p.streak++; } else p.streak = 0;
  const gold = win ? 90 + Math.min(p.streak, 10) * 12 : result === 'draw' ? 60 : 35;
  const r = rand(), lucky = Math.min(0.12, 0.01 * p.streak);
  const coffin = !win ? 'pine' : r < 0.03 + lucky / 3 ? 'black' : r < 0.17 + lucky ? 'plague' : 'iron';
  const trophies = win ? 30 : result === 'draw' ? 0 : -Math.min(20, p.trophies), hearts = win ? 1 : 0;
  p.gold += gold; p.coffins[coffin]++; p.trophies += trophies; p.hearts += hearts;
  return { gold, coffin, trophies, hearts };
}
const between = ([a, b], rand) => a + Math.floor(rand() * (b - a + 1));
export function openCoffin(p, id, rand = Math.random) {
  if (!(p.coffins[id] > 0)) return null;
  const C = COFFINS[id], gold = between(C.gold, rand), pool = CARD_IDS.slice(), cards = [];
  for (let i = 0; i < C.rolls; i++) { const [card] = pool.splice(Math.floor(rand() * pool.length), 1); const count = between(C.copies, rand); p.copies[card] += count; cards.push({ card, count }); }
  p.coffins[id]--; p.gold += gold;
  return { gold, cards };
}
export function canUpgrade(p, card) { const c = upgradeCost(p.lv[card]); return !!c && p.copies[card] >= c.copies && p.gold >= c.gold; }
export function upgrade(p, card) { if (!canUpgrade(p, card)) return false; const c = upgradeCost(p.lv[card]); p.copies[card] -= c.copies; p.gold -= c.gold; p.lv[card]++; return true; }
// Giants level up with torn-out hearts (one per win) and gold.
export const giantCost = lv => lv >= MAX_LEVEL ? null : { hearts: lv, gold: 150 * lv };
export function upgradeGiant(p, g) { const c = giantCost(p.glv[g]); if (!c || p.hearts < c.hearts || p.gold < c.gold) return false; p.hearts -= c.hearts; p.gold -= c.gold; p.glv[g]++; return true; }

// ---------- mod menu ----------
export const MODS = {
  blood: { name: 'Bloodbath', text: 'Blood fills 4 times faster.' }, free: { name: 'Everything free', text: 'Every card costs nothing.' },
  wrath: { name: 'Endless wrath', text: 'Your giant\'s special attack is always ready.' }, god: { name: 'Unkillable', text: 'Your hands and heart take no damage.' },
};
export const cheat = {
  gold: (p, v = 100000) => { p.gold += v; }, hearts: (p, v = 100) => { p.hearts += v; }, coffins: (p, id, v = 10) => { p.coffins[id] += v; },
  copies: p => { for (const c of CARD_IDS) p.copies[c] += 500; }, max: (p, card) => { p.lv[card] = MAX_LEVEL; },
  maxAll: p => { for (const c of CARD_IDS) p.lv[c] = MAX_LEVEL; for (const g of GIANT_IDS) p.glv[g] = MAX_LEVEL; },
  setLevel: (p, card, lv) => { p.lv[card] = Math.max(1, Math.min(MAX_LEVEL, lv | 0)); },
  resetLevels: p => { for (const c of CARD_IDS) p.lv[c] = 1; for (const g of GIANT_IDS) p.glv[g] = 1; },
};
// Battle entry for one player. `even`: friend battles can put everyone on the same level with mods off.
export const loadout = (p, side, even) => ({ side, giant: p.giant, deck: p.deck.slice(), lv: even ? Object.fromEntries(p.deck.map(c => [c, 9])) : Object.fromEntries(p.deck.map(c => [c, p.lv[c]])), glv: even ? 9 : p.glv[p.giant], mods: even ? {} : { ...p.mods } });
