import { createRequire } from 'node:module'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { execSync } from 'node:child_process';
const LIVE = process.env.LIVE;
const { chromium } = createRequire(process.env.E2E ?? '/home/claude/qb/tests/e2e/')('@playwright/test');
const dist = '/home/claude/qb/web/dist';
const rec = LIVE ? [] : JSON.parse(fs.readFileSync(process.argv[2] ?? 'rec.json'));
const upto = process.argv[3] ?? 'all';
fs.rmSync('f', { recursive: true, force: true }); fs.mkdirSync('f');
// ---- answers exactly as the application gave them
const q = {}; for (const r of rec) (q[r.u.endsWith('/ask') ? 'ask ' + JSON.parse(r.q).question : `${r.m} ${r.u}`] ??= []).push(r);
const srv = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const u = req.url.split('?')[0];
  if (/^\/(api|auth|assistant)\//.test(u)) {
    const key = u.endsWith('/ask') ? 'ask ' + JSON.parse(body).question : `${req.method} ${u}`;
    const list = q[key]; if (!list) { console.log('NOT RECORDED', key); res.writeHead(500); return res.end(); }
    const r = list.length > 1 ? list.shift() : list[0];
    await new Promise((z) => setTimeout(z, r.ms));
    res.writeHead(r.s, r.ct ? { 'content-type': r.ct } : {}); return res.end(r.s === 204 ? undefined : r.b);
  }
  const f = path.join(dist, u);
  if (u !== '/' && fs.existsSync(f)) { res.writeHead(200, { 'content-type': u.endsWith('.css') ? 'text/css' : u.endsWith('.js') ? 'text/javascript' : 'font/woff2' }); return res.end(fs.readFileSync(f)); }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end(fs.readFileSync(dist + '/index.html'));
}).listen(5998);
// ---- camera
const T = []; let n = 0, last;
const W = 1440, H = 720;
const b = await chromium.launch({ executablePath: process.env.CH });
const page = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: LIVE ? 1 : 2 });
const url = LIVE ?? 'http://localhost:5998';
if (LIVE) page.on('response', async (r) => { const p = new URL(r.url()).pathname; if (!/^\/(api|auth|assistant)\//.test(p)) return; const x = { at: Date.now(), m: r.request().method(), u: p, q: r.request().postData(), s: r.status(), ct: r.headers()['content-type'] }; rec.push(x); await r.finished(); x.ms = Date.now() - x.at; x.at0 = r.request().timing().startTime; x.b = r.status() === 204 ? '' : await r.text(); x.ms = Math.round(Date.now() - x.at0); });
page.on('pageerror', (e) => console.log('ERR', e.message));
const snap = async () => { if (LIVE) { await page.waitForTimeout(40); return n++; } const d = await page.screenshot({ type: 'jpeg', quality: 93, caret: 'initial' }); if (last && d.equals(last)) return n - 1; last = d; fs.writeFileSync(`f/${n}.jpg`, d); return n++; };
const say = (text) => T.push({ t: 'say', text });
const chapter = (text) => T.push({ t: 'chap', text });
const route = (...names) => T.push({ t: 'route', names });
const part = (n, title, sub) => { console.log('PART', n, title, Math.round(process.uptime())); T.push({ t: 'part', n, title, sub }); };
// Things that happen around the application: only in the live run, never when the film is drawn.
const live = async (f) => { if (LIVE) await f(); };
const sap = (data) => live(async () => { const r = await fetch('http://localhost:4014/control', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }); if (!r.ok) throw new Error('control ' + r.status); });
const sh = (c) => execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: '/bin/bash' });
const sql = (q) => sh(`cd .. && docker compose exec -T sql /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -I -b -h -1 -W -d billing -Q "SET NOCOUNT ON; ${q}" </dev/null`).trim();
const wait = async (f, ms = 180000) => { const e = Date.now() + ms; while (Date.now() < e) { if (await f()) return; await new Promise((r) => setTimeout(r, 1000)); } throw new Error('waited too long ' + f); };
const hold = (ms) => T.push({ t: 'hold', ms });
const cam = (x, y, s) => T.push({ t: 'cam', x, y, s });
const wide = () => cam(W / 2, H / 2, 1);
const img = async () => T.push({ t: 'img', f: await snap() });
const loc = (l) => (typeof l === 'string' ? page.locator(l) : l);
const box = async (l) => { const r = await loc(l).boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, l: r.x, t: r.y }; };
const focus = async (l, s = 1.4) => { const r = await box(l); cam(r.x, r.y, s); };
const settle = async (until, quiet = 350, max = LIVE ? 280000 : 90000) => { // films what happens until it is finished
  const frames = []; const t0 = Date.now(); let prev = t0, same = 0, f0;
  while (Date.now() - t0 < max) {
    const f = await snap(); const now = Date.now(); frames.push({ f, ms: now - prev }); prev = now;
    const ok = !until || (await until().catch(() => false));
    same = ok && (LIVE || f === f0) ? same + 1 : 0; f0 = f;
    if (ok && same >= 2 && now - t0 > quiet) break;
  }
  if (Date.now() - t0 >= max) { await page.screenshot({ path: 'timeout.png' }); throw new Error('nothing happened after a click: ' + until); }
  T.push({ t: 'seq', frames });
};
const scrollTo = async (l, at = 0.35) => { // smooth, like a hand on the wheel
  const r = await box(l); const from = await page.evaluate(() => scrollY); const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const to = Math.max(0, Math.min(max, from + r.y - H * at)); if (Math.abs(to - from) < 30) return;
  const steps = Math.round(Math.min(34, 14 + Math.abs(to - from) / 30)); const frames = [];
  for (let i = 1; i <= steps; i++) { const k = i / steps; const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), from + (to - from) * e); frames.push({ f: await snap(), ms: 33.4 }); }
  T.push({ t: 'seq', frames });
};
const move = async (l, dx = 0) => { const r = await box(l); T.push({ t: 'move', x: r.x + dx, y: r.y }); await page.mouse.move(r.x + dx, r.y); T.push({ t: 'img', f: await snap() }); };
const click = async (l, until, dx = 0) => { await move(l, dx); hold(180); T.push({ t: 'click' }); const r = await box(l); await page.mouse.click(r.x + dx, r.y); await settle(until); };
const type = async (l, text, each = 55) => { await click(l); if (await loc(l).inputValue()) { await page.keyboard.press('ControlOrMeta+a'); await img(); hold(200); } for (const ch of text) { await page.keyboard.type(ch); T.push({ t: 'img', f: await snap() }); hold(each); } };
const seen = (l) => () => loc(l).isVisible();
const by = (role, name, exact = false) => page.getByRole(role, { name, exact });
const save = async () => { if (LIVE) { await page.waitForTimeout(1500); fs.writeFileSync('rec.json', JSON.stringify(rec)); await page.screenshot({ path: 'end.png' }); } fs.writeFileSync('t.json', JSON.stringify({ W, H, T })); await b.close(); srv.close(); };
export { LIVE, route, part, live, sap, sql, sh, wait, url, page, say, chapter, hold, cam, wide, img, focus, settle, scrollTo, move, click, type, seen, by, box, save, upto };
