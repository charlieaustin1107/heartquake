#!/usr/bin/env node
// Plays Heartquake in a real browser, the way a person on a phone would, and reports what broke.
//
//   node tools/play.cjs [screenshot-dir] [--speed 4] [--level 0] [--url http://host/path/] [--width 390 --height 844]
//
// It serves this repo on a free local port (unless --url is given), opens the game at 390x844, types a name, goes
// through the guided first battle's opening, then fights a whole solo battle against the computer by playing cards
// with taps and drags until a heart bursts. After that it visits every menu screen, opens a coffin, flips a mod,
// and starts a same-phone battle. Screenshots land in the directory given (default: ./play-shots, created if
// missing). Console errors and page errors are collected; the exit code is 1 if there were any or the battle did
// not finish.
//
// Needs Playwright with Chromium (`npm i -D playwright` anywhere on the module path). `--speed` runs offline
// battles faster than real time (the game's own `?speed=` developer switch); use 1 to watch at true speed.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const args = process.argv.slice(2), flag = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const outDir = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : 'play-shots');
const speed = Number(flag('speed', 4)), level = Number(flag('level', 0)), W = Number(flag('width', 390)), H = Number(flag('height', 844));
const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

function serve() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
      const file = path.join(ROOT, p);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` }));
  });
}

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const local = flag('url') ? null : await serve();
  const base = flag('url') || local.url;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: true });
  const errors = [], log = (...a) => console.log('[play]', ...a);
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 400)); });
  page.on('pageerror', e => errors.push('page: ' + e.message + '\n' + String(e.stack || '').split('\n').slice(0, 4).join('\n')));
  let n = 0;
  const shot = async name => { const f = path.join(outDir, String(++n).padStart(2, '0') + '-' + name + '.png'); await page.screenshot({ path: f }); return f; };
  const wait = ms => page.waitForTimeout(ms);
  const state = () => page.evaluate(() => {
    const b = window.heartquake && window.heartquake.battle; if (!b) return null;
    const S = b.match.S, P = S.players[b.view];
    return { t: S.t / 20, over: !!b.match.result, hand: P.hand, blood: P.blood, wrath: P.wrath, free: !!P.mods.free, giant: P.giant, paused: b.paused,
      mine: S.units.filter(u => u.side === P.side && !u.struct && !u.dep).length, foes: S.units.filter(u => u.side !== P.side && !u.struct).length,
      cost: Object.fromEntries(P.hand.map(c => [c, window.heartquake.cards[c].cost])), type: Object.fromEntries(P.hand.map(c => [c, window.heartquake.cards[c].type])) };
  });
  const center = async sel => { const r = await page.locator(sel).first().boundingBox(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };

  // ---- first visit: name, then the guided battle ----
  await page.goto(base + '?speed=' + speed);
  await page.waitForSelector('[data-screen="name"]', { timeout: 90000 });
  await wait(600); await shot('name');
  await page.fill('[data-screen="name"] input', 'Playtester');
  await page.click('text=Into the first battle');
  await wait(500); await shot('versus');
  await page.waitForSelector('[data-coach="intro"]', { timeout: 90000 });
  await wait(600); await shot('first-battle-intro');
  await page.click('[data-coach] .btn');
  await page.waitForSelector('[data-coach="card"]');
  // do what the coach says: drag a card onto our own ground
  {
    const st = await state(), i = Math.max(0, st.hand.findIndex(c => st.type[c] !== 'spell' && st.cost[c] <= st.blood));
    const a = await center(`[data-slot="${i}"]`);
    await page.mouse.move(a.x, a.y); await page.mouse.down();
    await page.mouse.move(a.x, a.y - 80, { steps: 5 }); await wait(150); await shot('drag-lifted');
    await page.mouse.move(W * 0.4, H * 0.6, { steps: 8 }); await wait(250); await shot('drag-ghost');
    await page.mouse.up();
  }
  await page.waitForSelector('[data-coach="blood"]', { timeout: 15000 });
  await wait(1200); await shot('first-battle-playing');
  await page.click('[data-act="pause"]'); await wait(300); await shot('pause');
  await page.click('text=Skip the first battle');
  await page.waitForSelector('[data-screen="result"]', { timeout: 30000 });
  await wait(1500); await shot('first-result');
  await page.click('text=Home');
  await page.waitForSelector('[data-screen="home"]'); await wait(2000); await shot('home');

  // ---- a whole solo battle ----
  await page.click('[data-act="battle"]'); await page.waitForSelector('[data-screen="setup"]'); await wait(300); await shot('setup-solo');
  await page.click(`[data-level="${level}"]`);
  await page.click('[data-screen="setup"] .btn.big');
  await page.waitForSelector('[data-battle]', { timeout: 90000 });
  log('battle started');
  const started = Date.now(); let plays = 0, lastShot = -99, ended = false, drag = false;
  while (Date.now() - started < 12 * 60 * 1000) {
    const st = await state();
    if (!st || st.over) { ended = !!st; break; }
    if (st.t - lastShot > 25) { lastShot = st.t; await shot('battle-' + String(Math.round(st.t)).padStart(3, '0') + 's'); }
    if (st.wrath >= 100) {
      const w = await center('[data-act="wrath"]'); if (!w) continue;
      await page.mouse.click(w.x, w.y); await wait(120);   // it pulses: click by position
      if (['vulkar', 'rotwald', 'skarn'].includes(st.giant)) await page.mouse.click(W * 0.5, H * 0.36);
    }
    const can = st.hand.map((c, i) => ({ c, i })).filter(o => st.free || st.cost[o.c] <= st.blood);
    // hold a little blood back, the way a person does, unless the hand is cheap or the bar is nearly full
    if (can.length && (st.blood >= 6 || st.foes > 0 || plays < 2)) {
      const pick = can[Math.floor(Math.random() * can.length)], spell = st.type[pick.c] === 'spell';
      const a = await center(`[data-slot="${pick.i}"]`);
      if (!a) continue;                                  // the battle ended while we were choosing
      // spells: on the enemy when there is one, else onto our own fighters; troops: our half, left or right lane
      const tx = W * (0.25 + Math.random() * 0.5), ty = spell ? H * (st.foes ? 0.4 : 0.58) : H * (0.52 + Math.random() * 0.12);
      drag = !drag;
      if (drag) { await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x, a.y - 60, { steps: 3 }); await page.mouse.move(tx, ty, { steps: 6 }); await wait(60); await page.mouse.up(); }
      else { await page.mouse.click(a.x, a.y); await wait(80); await page.mouse.click(tx, ty); }
      plays++;
    }
    await wait(350);
  }
  await page.waitForSelector('[data-screen="result"]', { timeout: 60000 }).catch(() => {});
  const result = await page.getAttribute('[data-screen="result"]', 'data-result').catch(() => null);
  log(`battle ${ended && result ? 'ended: ' + result : 'DID NOT END'} after ${plays} plays, ${Math.round((Date.now() - started) / 1000)}s on the clock`);
  await wait(1800); await shot('result');

  // ---- the coffin we just won ----
  await page.click('text=Open the coffin'); await wait(500); await shot('coffin-closed');
  await page.mouse.click(W / 2, H / 2); await wait(1900); await shot('coffin-open');
  for (let i = 0; i < 8 && !(await page.$('.reveal.done')); i++) { await page.mouse.click(W / 2, H / 2); await wait(650); if (i === 0) await shot('coffin-card'); }
  await shot('coffin-all'); await page.click('.reveal >> text=Done'); await wait(300);
  await page.click('text=Home'); await page.waitForSelector('[data-screen="home"]'); await wait(1500);

  // ---- every menu screen ----
  await page.click('[data-go="warband"]'); await wait(2500); await shot('warband');
  await page.click('.card-grid .card >> nth=11'); await wait(500); await shot('card-detail');
  if (await page.$('.sheet >> text=Put in warband')) { await page.click('.sheet >> text=Put in warband'); await wait(300); await shot('warband-swap'); await page.click('.deck .card >> nth=8'); await wait(300); }
  else await page.mouse.click(W / 2, 12);
  await page.click('[data-go="giants"]'); await wait(1500); await shot('giants');
  await page.click('[data-giant="thalgrim"]'); await wait(500); await shot('giant-detail');
  await page.click('.sheet >> text=Fight as Thalgrim'); await wait(400);
  await page.click('[data-go="coffins"]'); await wait(500); await shot('coffins');
  await page.click('[data-go="settings"]'); await wait(400); await shot('settings');
  await page.click('text=How to play'); await wait(400); await shot('how-to-play');
  await page.click('.bar .iconbtn'); await page.click('text=Mod menu'); await wait(400); await shot('mod-menu');
  await page.click('[data-mod="blood"]'); await page.click('text=+100,000 gold'); await page.click('text=Max everything'); await wait(300);
  await page.click('[data-lv="scabs"] [aria-label="Lower"]'); await wait(200); await shot('mod-menu-used');
  await page.click('[data-mod="blood"]');
  await page.click('.bar .iconbtn'); await page.click('[data-go="home"]'); await wait(1500); await shot('home-thalgrim');
  await page.click('[data-act="battle"]');
  for (const tab of ['friend', 'team', 'same']) { await page.click(`[data-tab="${tab}"]`); await wait(250); await shot('setup-' + tab); }

  // ---- same phone ----
  await page.click('[data-screen="setup"] .btn.big');
  await page.waitForSelector('[data-battle="same"]', { timeout: 90000 }); await wait(1500);
  {
    const far = await page.locator('[data-hud="1"] [data-slot="1"]').boundingBox(), near = await page.locator('[data-hud="0"] [data-slot="1"]').boundingBox();
    await page.mouse.click(near.x + near.width / 2, near.y + near.height / 2); await wait(80); await page.mouse.click(W * 0.4, H * 0.62);
    await page.mouse.click(far.x + far.width / 2, far.y + far.height / 2); await wait(80); await page.mouse.click(W * 0.6, H * 0.36);
    await wait(2500); await shot('same-phone');
  }
  await page.click('[data-act="pause"]'); await wait(250); await page.click('text=End the battle');
  await page.waitForSelector('[data-screen="home"]'); await wait(800); await shot('home-again');

  await browser.close(); if (local) local.server.close();
  log(`${n} screenshots in ${outDir}`);
  if (errors.length) { log(errors.length + ' error(s):'); for (const e of [...new Set(errors)]) console.log('  ' + e); }
  else log('no console errors');
  process.exit(errors.length || !ended || !result ? 1 : 0);
})().catch(e => { console.error('[play] failed:', e); process.exit(1); });
