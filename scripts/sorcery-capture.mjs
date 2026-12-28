// Photographs the Sword & Sorcery character creation screen for the Art page.
// Usage: start the game's dev server (npx vite --port 5192 --strictPort --host 127.0.0.1 in the game checkout), then
//   GAME_DIR=/path/to/game SHOTS_DIR=/path/to/shots node scripts/sorcery-capture.mjs final 1440 900 2
// The page gets a stand-in guest session and a stand-in backend inside the capture browser, so no sign-in
// service is needed and nothing is sent to or created on any account.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(path.join(process.env.GAME_DIR, 'package.json'));
const { chromium } = require('playwright');
const BASE = 'https://127.0.0.1:5192';
const OUT = process.env.SHOTS_DIR;
fs.mkdirSync(OUT, { recursive: true });
const [, , mode = 'probe', width = '1440', height = '900', scale = '2'] = process.argv;

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: '', is_anonymous: true,
  app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, aud: 'authenticated', role: 'authenticated', is_anonymous: true, exp: now + 86400, iat: now })}.c3RhbmRpbg`;
const session = { access_token: token, refresh_token: 'capture', token_type: 'bearer', expires_in: 86400, expires_at: now + 86400, user };

const browser = await chromium.launch({ headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=metal'] });
const ctx = await browser.newContext({ viewport: { width: +width, height: +height }, deviceScaleFactor: +scale, ignoreHTTPSErrors: true, serviceWorkers: 'block' });
await ctx.addInitScript(s => { try { localStorage.setItem('sb-loreforge-auth-token', s); } catch {} }, JSON.stringify(session));
// Stand-in backend: every call to the local API address is answered here, in the browser.
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }, body: JSON.stringify(body) });
const seen = new Set();
await ctx.route(u => /^https?:\/\/(localhost|127\.0\.0\.1):8443\//.test(u.href), route => {
  const req = route.request(), u = new URL(req.url()), key = `${req.method()} ${u.pathname}`;
  if (!seen.has(key)) { seen.add(key); console.log('[api]', key); }
  if (req.method() === 'OPTIONS') return json(route, {});
  if (u.pathname === '/auth/v1/user') return json(route, user);
  if (u.pathname.startsWith('/auth/v1/logout')) return json(route, {});
  if (u.pathname.startsWith('/auth/v1/')) return json(route, session);
  if (u.pathname.startsWith('/rest/v1/profiles')) {
    const profile = { id: user.id, role: 'player', display_name: 'Guest', username: 'guest', is_guest: true, created_at: user.created_at };
    return json(route, (req.headers()['accept'] || '').includes('pgrst.object') ? profile : [profile]);
  }
  if (u.pathname.startsWith('/rest/v1/')) return json(route, (req.headers()['accept'] || '').includes('pgrst.object') ? null : []);
  return json(route, {});
});
const page = await ctx.newPage();
page.on('console', m => { const t = m.text(); if (/auth|session|guest|error/i.test(t)) console.log('[console]', t.slice(0, 220)); });
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 160)));
const settle = async (ms = 1200) => {
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => Promise.all([...document.images].filter(i => !i.complete).map(i => new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 8000); }))));
  await page.waitForTimeout(ms);
};
// The stand-in backend has no race table, so the page shows a fallback notice the real game does not.
const hideNotice = () => page.evaluate(() => { for (const el of document.querySelectorAll('div, p, section')) { if (el.children.length < 2 && /^Race CMS is incomplete/.test((el.textContent || '').trim())) el.style.display = 'none'; } });
const shot = async name => { await hideNotice(); await page.mouse.move(+width / 2, 3); await page.waitForTimeout(400); await page.screenshot({ path: path.join(OUT, `${name}.png`) }); console.log('shot', name); };
const texts = async () => [...new Set(await page.$$eval('button, [role=button], [role=tab], h1, h2, h3', els => els.filter(e => e.offsetParent !== null)
  .map(e => (e.innerText || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40)).filter(Boolean)))];

try {
  await page.goto(`${BASE}/create-character?campaignId=sunken-keep`, { waitUntil: 'domcontentloaded' });
  await settle(3000);
  if (/\/login/.test(page.url())) {
    await page.getByRole('button', { name: /play as guest/i }).click();
    await settle(2500);
    console.log('after guest', page.url());
    if (!/create-character/.test(page.url())) { await page.goto(`${BASE}/create-character?campaignId=sunken-keep`, { waitUntil: 'domcontentloaded' }); await settle(3000); }
  }
  console.log('url', page.url());
  console.log('texts', (await texts()).join(' | ').slice(0, 700));
  await shot(`${mode}-race`);
  if (mode === 'dom') {
    console.log(await page.evaluate(() => {
      const out = [];
      const walk = (el, d) => { if (d > 5) return; const cs = getComputedStyle(el), r = el.getBoundingClientRect();
        out.push('  '.repeat(d) + el.tagName.toLowerCase() + '.' + String(el.className.baseVal ?? el.className).slice(0, 70) + ` [${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}]` +
          (cs.maskImage && cs.maskImage !== 'none' ? ' MASK=' + cs.maskImage.slice(0, 50) : '') + (cs.backgroundImage !== 'none' ? ' BG=' + cs.backgroundImage.slice(-60) + ' ' + cs.backgroundSize + ' ' + cs.backgroundPosition : '') + (cs.opacity !== '1' ? ' op=' + cs.opacity : '') + (cs.mixBlendMode !== 'normal' ? ' blend=' + cs.mixBlendMode : ''));
        for (const c of el.children) walk(c, d + 1); };
      for (const el of document.querySelectorAll('.creation-band, .species-picker')) walk(el, 0);
      return out.join('\n');
    }));
  }
  if (mode === 'final') {
    const clip = (name, c) => page.screenshot({ path: path.join(OUT, `${name}.png`), clip: c }).then(() => console.log('shot', name));
    await hideNotice(); await page.mouse.move(720, 3); await page.waitForTimeout(500);
    // Only the pictures, arranged for the portfolio: the text and buttons are removed and the two portraits are
    // moved to the middle of the city band. The band and its dither are the game's own.
    await page.addStyleTag({ content: 'body *{visibility:hidden!important}.creation-band,.creation-band *,.species-picker__art,.species-picker__art *{visibility:visible!important}.species-picker__details,.species-picker__previous,.species-picker__next{display:none!important}.species-picker__body{display:flex!important;justify-content:center!important}' });
    await page.waitForTimeout(800);
    await clip('final-view', { x: 0, y: 115, width: 1440, height: 630 });
  }
  if (mode !== 'probe' && mode !== 'dom' && mode !== 'final') {
    const next = page.getByRole('button', { name: 'Next option' });
    const body = () => page.evaluate(() => document.body.innerText);
    const flipTo = async re => { for (let i = 0; i < 14 && !re.test(await body()); i++) { await next.click(); await page.waitForTimeout(700); } };
    for (const [name, re] of [['race-human', /\bHUMAN\b/]]) { await flipTo(re); await settle(900); await shot(`${mode}-${name}`); }
    await page.getByRole('button', { name: /♀|female/i }).first().click(); await settle(900); await shot(`${mode}-race-human-picked`);
    console.log('after pick', (await texts()).join(' | ').slice(0, 300));
    await page.locator('button.nav-arrow.right').click({ timeout: 8000 }); await settle(1500);
    console.log('step2', (await texts()).join(' | ').slice(0, 500));
    await shot(`${mode}-class`);
    for (const [name, re] of [['class-sorcerer', /\bSORCERER\b/], ['class-fighter', /\bFIGHTER\b/]]) { await flipTo(re); await settle(900); await shot(`${mode}-${name}`); }
  }
} finally {
  await browser.close();
}
