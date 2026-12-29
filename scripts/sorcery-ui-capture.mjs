// Photographs three Sword & Sorcery interface pieces for the Art page: the Roderic hero card, the scene title
// plate and the Decline / Accept buttons. They are the game's own components on its local dev server.
// Usage: start the game's dev server (npx vite --port 5192 --strictPort --host 127.0.0.1 in the game checkout), then
//   GAME_DIR=/path/to/game SHOTS_DIR=/path/to/shots PLATE_IMAGE=/path/to/cover.webp node scripts/sorcery-ui-capture.mjs [card|title|buttons]
// PLATE_IMAGE is the campaign cover painting shown behind the title plate.
// The page gets a stand-in session and a stand-in backend inside the capture browser, so no sign-in service is
// needed and nothing is sent to or created on any account. The PNGs are taken at three device pixels per CSS
// pixel; scale them to the widths the page uses (720, 900 and 900) and save them as
// assets/sword-sorcery/ui-card.webp, ui-title.webp and ui-buttons.webp.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(path.join(process.env.GAME_DIR, 'package.json'));
const { chromium } = require('playwright');
const BASE = 'https://127.0.0.1:5192';
const API = 'http://localhost:8443';
const OUT = process.env.SHOTS_DIR;
fs.mkdirSync(OUT, { recursive: true });
const want = process.argv[2] || 'all';

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: '',
  app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, aud: 'authenticated', role: 'authenticated', exp: now + 86400, iat: now })}.c3RhbmRpbg`;
const auth = { access_token: token, refresh_token: 'capture', token_type: 'bearer', expires_in: 86400, expires_at: now + 86400, user };

// The saved adventure the title plate sits in: one line of narration and the campaign's opening plate.
const PLATE_URL = `${API}/storage/v1/object/public/intro-covers/campaign-assets/sunken-keep/background.webp`;
const adventure = {
  schemaVersion: 37, id: 'capture-plate', genreId: 'fantasy', lastPlayed: Date.now(), characterProfileId: 'capture-profile',
  scenarioIdentity: { id: 'capture-scenario', title: 'The Sunken Keep', genreId: 'fantasy', revision: 1 },
  character: { name: 'Roderic', gender: 'male', race: 'human', charClass: 'fighter', stats: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
    level: 1, hp: 12, maxHp: 12, statusEffects: [], usedAbilities: [], skills: ['Athletics'], toolProficiencies: [],
    inventory: [{ id: 'w-longsword', name: 'Longsword', type: 'weapon', equipped: true, slot: 'Main Hand', quantity: 1 }] },
  messages: [
    { role: 'system', content: null, milestoneEvent: { eventId: 'campaign_start:capture', kind: 'campaign_start', title: 'The Sunken Keep',
      subtitle: 'Brindlemark council porch, evening', createdAt: new Date().toISOString(), imageUrl: PLATE_URL } },
    { role: 'gm', content: 'Lamps are being lit along the porch as the council files out.' },
  ],
};

const browser = await chromium.launch({ headless: true });
const open = async ({ width, height, role = 'player', seed = null }) => {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 3, ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  await ctx.addInitScript(({ auth, seed }) => {
    localStorage.setItem('sb-loreforge-auth-token', JSON.stringify(auth));
    if (seed) {
      localStorage.setItem('lf_session_index', JSON.stringify([{ id: seed.id }]));
      localStorage.setItem(`lf_s_${seed.id}`, JSON.stringify(seed));
      sessionStorage.setItem('lf_active_session_id', seed.id);
    }
  }, { auth, seed });
  const sessions = new Map(seed ? [[seed.id, seed]] : []);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
  const rows = (route, list) => json(route, (route.request().headers()['accept'] || '').includes('pgrst.object') ? (list[0] ?? null) : list);
  const sent = req => { try { const b = req.postDataJSON(); return Array.isArray(b) ? b : b ? [b] : []; } catch { return []; } };
  // Stand-in backend: every call to the local data address is answered here, in the browser.
  await ctx.route(u => u.origin === API || u.origin === 'http://127.0.0.1:8443', route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, get = req.method() === 'GET';
    if (req.method() === 'OPTIONS') return json(route, {});
    if (p.startsWith('/storage/v1/object/public/')) return route.fulfill({ status: 200, contentType: 'image/webp', headers: cors, body: fs.readFileSync(process.env.PLATE_IMAGE) });
    if (p === '/auth/v1/user') return json(route, user);
    if (p.startsWith('/auth/v1/logout')) return json(route, {});
    if (p.startsWith('/auth/v1/')) return json(route, auth);
    if (p.startsWith('/rest/v1/profiles')) return rows(route, [{ id: user.id, role, subscription_tier: 'free', display_name: 'Guest', username: 'guest', created_at: user.created_at }]);
    if (p.startsWith('/rest/v1/game_sessions')) {
      if (!get) { const list = sent(req); for (const r of list) if (r.payload?.id) sessions.set(String(r.payload.id), r.payload); return rows(route, list); }
      const id = (u.searchParams.get('id') || '').replace(/^eq\./, ''), saved = sessions.get(id);
      const whole = saved && (u.search.includes('payload') || u.searchParams.get('select') === '*');
      return rows(route, whole ? [{ id, payload: saved, session_revision: saved.sessionRevision ?? 0 }] : []);
    }
    if (p.startsWith('/rest/v1/character_profile_revisions')) {
      return u.search.includes('history_order') ? json(route, { code: '42703', message: 'column character_profile_revisions.history_order does not exist' }, 400) : rows(route, []);
    }
    if (p.startsWith('/rest/v1/game_session_revisions') || p.startsWith('/rest/v1/character_profiles')) return rows(route, get ? [] : sent(req));
    if (p.startsWith('/rest/v1/rpc/check_saved_adventure_admission')) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: 'null' });
    if (p.startsWith('/rest/v1/rpc/admit_character_adventure')) {
      const body = sent(req)[0] ?? {}, id = String(body.target_session_id), stored = body.new_session ?? sessions.get(id);
      if (!stored) return json(route, { code: 'P0002', message: `No saved adventure ${id}` }, 400);
      const admission = { epoch: Number(body.expected_epoch ?? 0) + 1, requestId: body.request_id, sessionId: id };
      const profile = { id: body.profile_id, character: stored.character, status: 'living', createdFrom: 'premade', completedCampaignIds: [], deathSessionId: null, deletedAt: null,
        updatedAt: Date.now(), scenarioParticipation: stored.scenarioIdentity ? { [stored.scenarioIdentity.id]: id } : {}, adventureAdmission: admission };
      const session = { ...stored, characterProfileId: body.profile_id, adventureAdmission: admission,
        adventureRewindBoundary: stored.adventureRewindBoundary ?? { messageCount: stored.messages?.length ?? 0, sessionRevision: Number(stored.sessionRevision ?? 0), character: stored.character } };
      sessions.set(id, session);
      return json(route, { profile, session });
    }
    if (p.startsWith('/rest/v1/')) return rows(route, []);
    return json(route, {});
  });
  // The game's own API on the dev server's address. The premade list answers "unavailable", so the game
  // falls back to the heroes it ships with.
  await ctx.route(u => u.origin === BASE && u.pathname.startsWith('/api/'), route => {
    if (!['fetch', 'xhr'].includes(route.request().resourceType())) return route.continue();
    return /premade-characters/.test(route.request().url()) ? json(route, { error: 'unavailable' }, 503) : json(route, /campaign-artifacts/.test(route.request().url()) ? [] : {});
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 200)));
  return { ctx, page };
};
const settle = async (page, ms = 1200) => {
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => Promise.all([...document.images].filter(i => !i.complete).map(i => new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 8000); }))));
  await page.waitForTimeout(ms);
};
const report = async (page, name, selector, fontOf) => {
  const info = await page.evaluate(({ selector, fontOf }) => {
    const el = document.querySelector(selector), r = el.getBoundingClientRect(), t = fontOf && document.querySelector(fontOf);
    return { box: [Math.round(r.width), Math.round(r.height)], heading: t ? getComputedStyle(t).fontFamily.split(',')[0] : null, digitany: document.fonts.check('24px Digitany') };
  }, { selector, fontOf });
  console.log(name, JSON.stringify(info));
};

try {
  if (want === 'all' || want === 'card') {
    const { ctx, page } = await open({ width: 1440, height: 1000 });
    await page.goto(`${BASE}/new-game`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.ca-card[data-role="center"]', { timeout: 120000 });
    await settle(page);
    await page.getByRole('button', { name: 'Jump to Roderic' }).click();
    await settle(page, 2500);
    await page.mouse.move(5, 5);
    await report(page, 'card', '.ca-card[data-role="center"]', '.ca-card[data-role="center"] .ca-card-name');
    await page.locator('.ca-card[data-role="center"]').screenshot({ path: path.join(OUT, 'ui-card.png') });
    await ctx.close();
  }
  if (want === 'all' || want === 'title') {
    const { ctx, page } = await open({ width: 1440, height: 900, seed: adventure });
    await page.goto(`${BASE}/play/${adventure.id}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.milestone-banner', { timeout: 180000 });
    await page.locator('.milestone-banner').scrollIntoViewIfNeeded();
    await settle(page, 2000);
    await page.mouse.move(5, 5);
    await report(page, 'title', '.milestone-banner', '.milestone-banner__title');
    await page.locator('.milestone-banner').screenshot({ path: path.join(OUT, 'ui-title.png') });
    await ctx.close();
  }
  if (want === 'all' || want === 'buttons') {
    const { ctx, page } = await open({ width: 1280, height: 900, role: 'admin' });
    await page.goto(`${BASE}/cms/modal-review`, { waitUntil: 'domcontentloaded' });
    await page.locator('.cms-modal-review-card', { hasText: 'Quest Offer Modal' }).first().click({ timeout: 120000 });
    await page.waitForSelector('[role="dialog"] .ie-modal-footer', { timeout: 30000 });
    await settle(page, 1500);
    await page.mouse.move(5, 5);
    await report(page, 'buttons', '[role="dialog"] .ie-modal-footer', '[role="dialog"] .ie-modal-title');
    // The two buttons only, without the footer's rule and padding.
    const clip = await page.evaluate(() => {
      const r = [...document.querySelectorAll('[role="dialog"] .ie-modal-footer .ie-btn')].map(b => b.getBoundingClientRect());
      const x = Math.min(...r.map(b => b.left)), y = Math.min(...r.map(b => b.top));
      return { x, y, width: Math.max(...r.map(b => b.right)) - x, height: Math.max(...r.map(b => b.bottom)) - y };
    });
    await page.screenshot({ path: path.join(OUT, 'ui-buttons.png'), clip });
    await ctx.close();
  }
} finally {
  await browser.close();
}
