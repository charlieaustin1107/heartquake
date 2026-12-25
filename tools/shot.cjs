#!/usr/bin/env node
// Contact sheets of any fighter in any animation state, through tools/model-viewer.html.
//   node tools/shot.cjs --unit brute --anim walk --n 8 --out /tmp/brute-walk.png
//   node tools/shot.cjs --unit scabs --anim idle,walk,attack,death --n 6 --team foe --yaw 35
//   node tools/shot.cjs --unit runt --anim death:decap,death:split,death:burst,attack:slash     (a row can name its death or attack)
// Options: --unit id (a UNITS card id or a demo: brute, knifeman, runt, hound, crow)   --anim a,b,c (one row each; see the
//   viewer's list: idle walk run attack attackwalk hurt stun frozen rage burn spawn death fly huge)   --n phases per row (8)
//   --t0 --t1 seconds (default: one whole cycle or the whole move)   --team me|foe|ally   --gore 0|1   --death kind   --attack name (force one of the kit's ATTACKS on a kit humanoid)
//   --yaw --pitch degrees   --zoom x   --focus 0..1 (height the camera looks at)   --game 1 (the steep in-game camera)   --speed paces/s   --w --h tile size (260x340)
//   --out file.png (default ./shot-<unit>.png)   --list (print unit ids and exit)
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const args = {}; const av = process.argv.slice(2);
for (let i = 0; i < av.length; i++) if (av[i].startsWith('--')) { const k = av[i].slice(2); args[k] = av[i + 1] && !av[i + 1].startsWith('--') ? av[++i] : '1'; }
const root = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const file = path.normalize(path.join(root, decodeURIComponent(req.url.split('?')[0])));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(data);
  });
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port, num = k => (args[k] != null ? +args[k] : undefined);
  const browser = await chromium.launch();
  let code = 0;
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('console', m => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errors.push(m.text()); });
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`http://127.0.0.1:${port}/tools/model-viewer.html?unit=${encodeURIComponent(args.unit || 'brute')}&t=0`);
    await page.waitForFunction('window.viewer && window.viewer.ready', null, { timeout: 30000 }).catch(() => {});
    if (errors.length) throw new Error('viewer failed to start:\n' + errors.join('\n'));
    if (args.list) console.log((await page.evaluate('window.viewer.units')).join('\n'));
    else {
    const anims = (args.anim || 'idle,walk,attack,death').split(',');
    const cfg = { unit: args.unit || 'brute', team: args.team || 'me', gore: args.gore !== '0', death: args.death || '', attack: args.attack || '', yaw: num('yaw'), pitch: num('pitch'), zoom: num('zoom'), focus: num('focus'), game: args.game === '1', speed: num('speed'), w: num('w'), h: num('h'),
      rows: anims.map(a => { const [anim, opt] = a.split(':'); return { anim, death: anim === 'death' ? opt : undefined, attack: anim.startsWith('attack') ? opt : undefined, n: num('n') || 8, t0: num('t0'), t1: num('t1') }; }) };
    const info = await page.evaluate(c => window.viewer.sheet(c), cfg);
    if (errors.length) throw new Error(errors.join('\n'));
    const out = path.resolve(args.out || `shot-${cfg.unit}.png`);
    await page.locator('#sheet').screenshot({ path: out });
    console.log(`${out}  ${info.w}x${info.h}  last frame: ${info.calls} draw calls, ${info.tris} triangles`);
    }
  } catch (e) { console.error(String(e.message || e)); code = 1; }
  await browser.close(); server.close(); process.exit(code);
})();
