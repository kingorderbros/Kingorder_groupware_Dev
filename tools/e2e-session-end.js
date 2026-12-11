// 사용법: NODE_PATH=<puppeteer-core 가 있는 node_modules> node tools/e2e-session-end.js [캡처 폴더]   (맥 크롬 헤드리스 · npm run check 에는 넣지 않음)
// 로그인 유지 기간 (v1.1.85) — 실제 supabase-js 와 가짜 서버로: 미리 알림 · 끝나면 쓰던 화면에서 다시 로그인 · 못 보낸 저장 이어서 보내기
const http = require('http'), fs = require('fs'), path = require('path'), pp = require('puppeteer-core');
const ROOT = path.join(__dirname, '..'), OUT = process.argv[2], PORT = 8871, SB = `http://localhost:${PORT + 1}/sb`;   // 실제처럼 화면과 다른 주소 (같으면 서비스 워커가 조회를 저장본으로 답함)
const H = 3600, b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
let st;
const reset = () => { st = { n: 0, valid: new Set(), expired: false, log: [], store: {}, works: {} };
  st.store['gwUsers.v1'] = [{ id: 'u1', name: '시험직원', rank: '매니저', dept: 'sales', team: '', email: 'a@k.co', groupId: 'admin' }, { id: 'u2', name: '다른직원', dept: 'sales', email: 'b@k.co', groupId: 'sales' }];
  st.store['gwTest.v1'] = [{ id: 1, t: '처음' }]; st.works = { W1: { id: 'W1', data: { id: 'W1', title: '처음' }, rev: 1 } }; };
const session = (email, agoSec) => { const now = Math.floor(Date.now() / 1000), sub = email === 'b@k.co' ? 'id-b' : 'id-a', n = ++st.n;
  const tok = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub, email, exp: now + H, iat: now, amr: [{ method: 'password', timestamp: now - (agoSec || 0) }], session_id: `00000000-0000-4000-8000-00000000000${n}`, role: 'authenticated' }), 'x' + n].join('.');
  st.valid.add(tok); return { access_token: tok, token_type: 'bearer', expires_in: H, expires_at: now + H, refresh_token: 'r' + n, user: { id: sub, email, aud: 'authenticated', user_metadata: {}, app_metadata: {}, created_at: '2026-01-01T00:00:00Z' } }; };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
const handler = (q, r) => {
  Object.entries(CORS).forEach(([k, v]) => r.setHeader(k, v)); if (q.method === 'OPTIONS') { r.writeHead(204); return r.end(); }
  const u = new URL(q.url, 'http://x'); let p = decodeURIComponent(u.pathname); if (p === '/') p = '/index.html';
  const J = (c, o) => { r.writeHead(c, { 'content-type': 'application/json', 'cache-control': 'no-store' }); r.end(o === undefined ? '' : JSON.stringify(o)); };
  if (p === '/config/app-config.js') { r.writeHead(200, { 'content-type': 'text/javascript' }); return r.end(`window.KOB_CONFIG={env:'dev',supabaseUrl:'${SB}',supabaseAnonKey:'anon',apiBase:''};`); }
  let body = ''; q.on('data', (d) => { body += d; }); q.on('end', () => {
    let b = {}; try { b = JSON.parse(body); } catch (e) { /* 없음 */ }
    const tok = String(q.headers.authorization || '').replace('Bearer ', ''), inn = st.valid.has(tok), one = /vnd\.pgrst\.object/.test(q.headers.accept || '');
    if (p.startsWith('/sb/') || p.startsWith('/api/')) st.log.push({ m: q.method, p, inn, b });
    if (p === '/sb/auth/v1/token') {
      if (u.searchParams.get('grant_type') === 'password') return b.password === 'right1234' ? J(200, (st.expired = false, session(b.email))) : J(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      if (st.expired) return J(400, { code: 400, error_code: 'session_expired', msg: 'Invalid Refresh Token: Session Expired' });
      return J(200, session('a@k.co'));
    }
    if (p === '/sb/auth/v1/logout') { r.writeHead(204); return r.end(); }
    if (p === '/sb/auth/v1/user') return inn ? J(200, { id: 'id-a', email: 'a@k.co' }) : J(401, {});
    if (p === '/sb/rest/v1/app_store') {
      if (q.method === 'GET') { const k = (u.searchParams.get('key') || '').replace(/^eq\./, ''); const rows = inn ? Object.keys(st.store).filter((x) => !k || x === k).map((key) => ({ key, value: st.store[key] })) : []; return one ? (rows[0] ? J(200, rows[0]) : J(406, { code: 'PGRST116', details: 'The result contains 0 rows', message: '0 rows' })) : J(200, rows); }
      if (!inn) return J(401, { code: '42501', message: 'new row violates row-level security policy' });
      (Array.isArray(b) ? b : [b]).forEach((x) => { st.store[x.key] = x.value; }); return J(201);
    }
    if (p === '/sb/rest/v1/works') {
      const id = (u.searchParams.get('id') || '').replace(/^eq\./, '');
      if (q.method === 'GET') { const rows = inn ? Object.values(st.works).filter((x) => !id || x.id === id) : []; return one ? (rows[0] ? J(200, rows[0]) : J(406, { code: 'PGRST116', details: '0 rows', message: '0 rows' })) : J(200, rows); }
      if (q.method === 'PATCH') { const w = st.works[id]; if (!inn || !w) return J(200, []); w.data = b.data; w.rev++; return J(200, [{ rev: w.rev }]); }
      if (q.method === 'DELETE') { if (inn) delete st.works[id]; r.writeHead(204); return r.end(); }
      if (!inn) return J(401, { code: '42501', message: 'rls' }); st.works[b.id] = { id: b.id, data: b.data, rev: 1 }; return J(201, { rev: 1 });
    }
    if (p === '/api/push/key') return J(200, { ok: true, ready: true, publicKey: 'BAAA' });
    if (p === '/api/push/status') return J(200, { ok: true, thisDevice: st.mine !== false, thisApps: ['groupware', 'calendar'] });
    if (p.startsWith('/api/push/')) return J(200, { ok: true });
    if (p.startsWith('/sb/')) return J(200, one ? {} : []);
    if (p.startsWith('/api/')) return J(200, { ok: true });
    fs.readFile(path.join(ROOT, p), (e, f) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': p.endsWith('.css') ? 'text/css' : p.endsWith('.html') ? 'text/html; charset=utf-8' : p.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }); r.end(f); });
  });
};
const srv = http.createServer(handler), sb = http.createServer(handler).listen(PORT + 1);
let pass = 0, fail = 0; const ok = (c, n, x) => { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, x === undefined ? '' : JSON.stringify(x).slice(0, 600)); } };
const sleep = (ms) => new Promise((s) => setTimeout(s, ms));
const FAKE_PUSH = () => {       // 알림을 켜 둔 기기 흉내
  window.__push = { sub: true, un: 0, on: 0 };
  const mk = () => ({ endpoint: 'https://fcm.googleapis.com/x', toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/x', keys: {} }), unsubscribe: () => { window.__push.sub = false; window.__push.un++; return Promise.resolve(true); } });
  Object.defineProperty(Notification, 'permission', { get: () => 'granted' }); Notification.requestPermission = () => Promise.resolve('granted');
  Object.defineProperty(navigator.serviceWorker, 'ready', { get: () => Promise.resolve({ pushManager: { getSubscription: () => Promise.resolve(window.__push.sub ? mk() : null), subscribe: () => { window.__push.sub = true; window.__push.on++; return Promise.resolve(mk()); } }, getNotifications: () => Promise.resolve([]) }) });
};
srv.listen(PORT, async () => {
  const br = await pp.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new' });
  const errs = [], dialogs = [];
  const tab = async (ctx, vp, q) => { const pg = await ctx.newPage(); await pg.setViewport(vp); pg.on('pageerror', (e) => errs.push(String(e).slice(0, 200))); pg.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
    await pg.evaluateOnNewDocument(FAKE_PUSH); await pg.goto(`http://localhost:${PORT}/${q || ''}`, { waitUntil: 'domcontentloaded' }); await pg.waitForFunction(() => document.documentElement.getAttribute('data-kob-ready') === '1', { timeout: 30000 }); await sleep(3500); return pg; };
  const open = async (agoSec, vp, q, login = true) => { reset(); const ctx = await br.createBrowserContext(); const pg0 = await ctx.newPage(); await pg0.goto(`http://localhost:${PORT}/privacy.html`);
    await pg0.evaluate((s) => { if (s) localStorage.setItem('sb-localhost-auth-token', s); localStorage.setItem('gwPushWanted.v1', 'a@k.co'); }, login ? JSON.stringify(session('a@k.co', agoSec)) : ''); await pg0.close(); return tab(ctx, vp || { width: 1440, height: 900 }, q); };
  const see = (pg) => pg.evaluate(() => { const v = (id) => { const e = document.getElementById(id); return !!e && e.getClientRects().length > 0; }; const b = document.getElementById('kob-session-box');
    return { box: !!b, ended: !!b && b.classList.contains('ended'), bar: (document.getElementById('kob-session-bar') || {}).innerText || '', msg: b ? b.querySelector('.m').textContent : '', email: b ? b.querySelector('[name=username]').value : '', app: v('app-view'), login: v('login-view'), mark: window.__mark || 0,
      probe: (document.getElementById('probe') || {}).value, lockd: document.getElementById('app-view').inert, works: kobDb.rows('works'), test: kobStorage.getItem('gwTest.v1'), push: window.__push, sEnded: kobStorage.sessionEnded, wide: document.documentElement.scrollWidth <= innerWidth, bg: b ? getComputedStyle(b).backgroundColor : '', pend: kobDb.pending }; });
  const expire = (pg) => pg.evaluate(() => { const k = 'sb-localhost-auth-token', v = JSON.parse(localStorage.getItem(k)); v.expires_at = 1; localStorage.setItem(k, JSON.stringify(v));   /* 접속 권한(1시간)까지 끝남 — supabase-js 는 그 전에는 로그인을 남겨 둡니다 */ return kobSupabase.auth.refreshSession().then(() => 0, () => 0); }).then(() => sleep(700));
  const login = async (pg, pw) => { await pg.evaluate(() => { document.querySelector('#kob-session-box [name=password]').value = ''; }); await pg.type('#kob-session-box [name=password]', pw); await pg.click('#kob-session-box [type=submit]'); await sleep(1500); };
  const shot = (pg, n) => OUT && pg.screenshot({ path: `${OUT}/${n}.png` });
  const saves = () => st.log.filter((x) => /app_store|works/.test(x.p) && x.m !== 'GET');

  console.log('미리 알림');
  let pg = await open(6 * 86400); let s = await see(pg); ok(s.app && !s.bar && !s.box, '하루 남았으면 알리지 않음', s); await pg.browserContext().close();
  pg = await open(8 * 86400); s = await see(pg); ok(s.app && !s.bar && !s.box, '기간이 지났는데 로그인이 살아 있으면(설정 전) 알리지 않음', s.bar); await pg.browserContext().close();
  pg = await open(7 * 86400 - 1800); s = await see(pg); ok(s.app && /\d+시 \d+분에 끝납니다/.test(s.bar), '30분 남으면 알림', s.bar); await shot(pg, '그룹웨어_미리알림_1440');
  await pg.evaluate(() => { window.__mark = 1; document.querySelectorAll('#kob-session-bar button')[1].click(); kobSession.check(); }); s = await see(pg); ok(!s.bar, '닫으면 사라짐', s.bar);
  await pg.evaluate(() => kobSession.check(Date.now() + 22 * 60000)); s = await see(pg); ok(/끝납니다/.test(s.bar), '10분 남으면 다시 알림', s.bar);
  await pg.evaluate(() => document.querySelectorAll('#kob-session-bar button')[0].click()); s = await see(pg); ok(s.box && !s.ended && s.email === 'a@k.co', '미리 다시 로그인 창', s); await shot(pg, '그룹웨어_미리다시로그인_1440');
  await pg.keyboard.press('Escape'); s = await see(pg); ok(!s.box && !s.lockd, '미리 다시 로그인 창은 Esc 로 취소', s);
  await pg.evaluate(() => kobSession.open(true)); st.log = []; await login(pg, 'right1234'); s = await see(pg); ok(!s.box && !s.bar && s.mark === 1, '다시 로그인하면 쓰던 화면 그대로', s);
  ok(st.log.some((x) => x.p === '/sb/auth/v1/logout' && x.inn), '앞의 로그인은 서버에서 끝냄'); await pg.browserContext().close();

  console.log('쓰던 중에 끝남');
  pg = await open(0); await pg.evaluate(() => { window.__mark = 1; const i = document.createElement('input'); i.id = 'probe'; i.value = '쓰던 내용'; document.getElementById('app-view').appendChild(i);
    window.__esc = 0; document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.__esc++; }); });
  s = await see(pg); ok(s.works.length === 1 && s.push.sub, '시작', s); const other = await tab(pg.browserContext(), { width: 1440, height: 900 }); await pg.bringToFront();
  st.expired = true; st.valid.clear(); await expire(pg); s = await see(pg); st.log = [];
  ok(s.box && s.ended && s.email === 'a@k.co' && s.sEnded, '다시 로그인 창', s); ok(s.works.length === 1 && s.probe === '쓰던 내용' && s.mark === 1, '쓰던 내용 · 화면 자료가 그대로', s); ok(s.lockd && s.bg === 'rgb(241, 245, 249)', '뒤 화면을 가리고 막음', s); ok(s.push.un === 1, '이 기기 알림 해제', s.push); ok(!dialogs.length, '알림 창 없음', dialogs); await shot(pg, '그룹웨어_로그인끝남_1440');
  await pg.keyboard.press('Escape'); s = await see(pg); ok(s.box && await pg.evaluate(() => window.__esc === 0), 'Esc 로 닫히지 않고 뒤 화면에 가지 않음');
  await pg.evaluate(() => { kobStorage.setItem('gwTest.v1', JSON.stringify([{ id: 1, t: '끝난 뒤 고침' }])); const w = kobDb.get('works', 'W1'); w.title = '끝난 뒤 고침'; kobDb.save('works', w); }); await sleep(1500);
  s = await see(pg); ok(!saves().length, '끝난 동안은 보내지 않음', saves()); ok(s.works.length === 1 && s.works[0].title === '끝난 뒤 고침' && /끝난 뒤 고침/.test(s.test), '화면 값은 유지', s);
  await pg.evaluate(() => kobDb.load('works', true).catch(() => 0)); s = await see(pg); ok(s.works.length === 1, '다시 받기가 돌아도 자료가 비지 않음', s.works);
  let o = await see(other); ok(o.ended, '다른 탭도 같은 창', o);
  await login(pg, 'wrong'); s = await see(pg); ok(s.box && /비밀번호가 일치하지 않습니다/.test(s.msg), '틀린 비밀번호', s.msg);
  await login(pg, 'right1234'); await sleep(2500); s = await see(pg);
  ok(!s.box && !s.lockd && s.mark === 1 && s.probe === '쓰던 내용' && !s.sEnded, '다시 로그인하면 쓰던 화면 그대로', s);
  ok(st.store['gwTest.v1'][0].t === '끝난 뒤 고침' && st.works.W1.data.title === '끝난 뒤 고침', '못 보낸 저장이 서버에 들어감', [st.store['gwTest.v1'], st.works]); ok(s.works.length === 1 && s.works[0].title === '끝난 뒤 고침' && !s.pend, '화면 값도 그대로', s);
  ok(s.push.on === 1 && st.log.some((x) => x.p === '/api/push/subscribe'), '알림 다시 켜짐', s.push); o = await see(other); ok(!o.box, '다른 탭의 창도 닫힘', o); await pg.browserContext().close();

  console.log('다른 계정 · 로그아웃');
  pg = await open(0); await pg.evaluate(() => { window.__mark = 1; }); st.expired = true; st.valid.clear(); await expire(pg);
  await pg.click('#kob-session-box [data-no]'); s = await see(pg); ok(s.mark === 1 && /한 번 더/.test(s.msg), '다른 계정 — 한 번 더 물음', s.msg); await pg.click('#kob-session-box [data-no]'); await sleep(5000); s = await see(pg); ok(!s.mark && s.login && !s.box, '로그인 화면으로', s); await pg.browserContext().close();
  pg = await open(0); await pg.evaluate(() => { window.__mark = 1; localStorage.setItem('kob.logoutAt', String(Date.now())); }); st.expired = true; st.valid.clear(); dialogs.length = 0; await expire(pg); await sleep(4000); s = await see(pg).catch(() => ({})); ok(!s.mark && s.login && dialogs.length === 1, '다른 탭에서 직접 로그아웃하면 로그인 화면으로', [s.mark, s.login, dialogs]); await pg.browserContext().close();

  console.log('이 기기 알림');
  pg = await open(0, null, '', false); s = await see(pg); ok(s.login && s.push.un === 1, '로그인이 끝난 채로 열면 알림 해제', s); await pg.browserContext().close();
  pg = await open(0); ok(st.log.some((x) => x.p === '/api/push/subscribe'), '열 때 이번 로그인을 서버에 알림'); st.log = []; await pg.evaluate(() => kobPush.onLogin()); ok(!st.log.some((x) => x.p === '/api/push/subscribe'), '같은 로그인은 한 번만');
  await pg.evaluate(async () => { await kobPush.forget(); localStorage.setItem('gwPushWanted.v1', 'b@k.co'); await kobPush.onLogin(); }); s = await see(pg); ok(!s.push.sub, '다른 사람이 켜 둔 기기는 다시 켜지 않음', s.push);
  await pg.evaluate(async () => { await kobPush.enable(); await kobPush.disable(true); await kobPush.onLogin(); }); s = await see(pg); ok(!s.push.sub, '본인이 끈 기기는 다시 켜지 않음', s.push); await pg.browserContext().close();

  console.log('휴대폰 · 일정 · 운행일지');
  for (const [w, h] of [[390, 844], [360, 640]]) for (const [q, n] of [['', '그룹웨어'], ['?mode=calendar', '일정'], ['?mode=mobile', '운행일지']]) {
    pg = await open(7 * 86400 - 1800, { width: w, height: h, isMobile: true, hasTouch: true }, q); s = await see(pg); ok(/끝납니다/.test(s.bar) && s.wide, `${n} ${w} 미리 알림`, s); await shot(pg, `${n}_미리알림_${w}`);
    st.expired = true; st.valid.clear(); await expire(pg); s = await see(pg); ok(s.ended && s.wide, `${n} ${w} 다시 로그인 창`, s); await shot(pg, `${n}_로그인끝남_${w}`); await login(pg, 'right1234'); s = await see(pg); ok(!s.box, `${n} ${w} 이어서 사용`, s); await pg.browserContext().close();
  }
  ok(!errs.length, '화면 오류 없음', errs);
  console.log(`통과 ${pass} · 실패 ${fail}`); await br.close(); srv.close(); sb.close(); process.exit(fail ? 1 : 0);
});
