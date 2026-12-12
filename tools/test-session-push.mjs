// 사용법: PGLITE=<pglite 폴더>/dist/index.js node tools/test-session-push.mjs   (npm run check 에는 넣지 않음 — pglite 는 킹오더챗 개발환경에 있음)
// 로그인이 끝난 기기의 알림 등록 정리 SQL (2026-12-11) — 실제 PostgreSQL(PGlite)로
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
const { PGlite } = await import(pathToFileURL(process.env.PGLITE || path.resolve('../킹오더챗/개발환경/node_modules/@electric-sql/pglite/dist/index.js')).href);
const SQL = fs.readFileSync('supabase/20261211_jh_session_push.sql', 'utf8');
const db = new PGlite();
let pass = 0, fail = 0;
const ok = (c, m, x) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m, JSON.stringify(x)); } };
const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create schema chat; grant usage on schema chat to authenticated;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create table auth.sessions (id uuid primary key, created_at timestamptz, refreshed_at timestamp);
  create table public.app_store (key text primary key, value jsonb, updated_at timestamptz default now());
  create table chat.push_devices (id serial primary key, user_id text, token text unique, viewing_at timestamptz, last_seen_at timestamptz default now());
  insert into auth.sessions values
    ('${id(1)}', now() - interval '6 days', (now() - interval '1 hour') at time zone 'utc'),     -- 쓰는 중
    ('${id(2)}', now() - interval '7 days 2 hours', (now() - interval '1 hour') at time zone 'utc'), -- 7일 지남
    ('${id(3)}', now() - interval '4 days', (now() - interval '74 hours') at time zone 'utc'),    -- 3일 미사용
    ('${id(4)}', now() - interval '2 days', null),                                                  -- 이틀 전 로그인 뒤 갱신 없음
    ('${id(5)}', now() - interval '74 hours', null);                                                -- 3일 전 로그인 뒤 미사용
`);
await db.exec(SQL); await db.exec(SQL); ok(true, '두 번 실행해도 됨');
for (const n of [0, 1, 2, 3, 4, 5, 9]) {
  await db.query("select set_config('request.jwt.claims', $1, false)", [n ? JSON.stringify({ session_id: id(n) }) : '{}']);
  await db.query('insert into chat.push_devices (user_id, token) values ($1, $2)', ['u' + n, 't' + n]);
}
await db.query("select set_config('request.jwt.claims', '{\"session_id\":\"이상한 값\"}', false)"); await db.query("insert into chat.push_devices (user_id, token) values ('u8', 't8')");
let r = (await db.query('select token, session_id from chat.push_devices order by token')).rows;
ok(r.find((x) => x.token === 't1').session_id === id(1) && r.find((x) => x.token === 't0').session_id === null && r.find((x) => x.token === 't8').session_id === null, '등록할 때 로그인 번호가 남음', r);
await db.query("select set_config('request.jwt.claims', '{}', false)"); await db.query("update chat.push_devices set viewing_at = now() where token = 't1'");
ok((await db.query("select session_id from chat.push_devices where token = 't1'")).rows[0].session_id === id(1), '다른 칸을 고쳐도 로그인 번호 유지');
// 같은 사람이 다시 로그인(새 로그인 번호)해 앱을 열면 — 챗의 실제 등록 방식(chat-schema-v33 push_register 의 on conflict ... set user_id = excluded.user_id)
await db.exec(`create function chat.reg(p_user text, p_token text) returns void language sql as $$
  insert into chat.push_devices (user_id, token) values (p_user, p_token)
  on conflict (token) do update set user_id = excluded.user_id, last_seen_at = now() $$`);
await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ session_id: id(3) })]); await db.query("select chat.reg('u7', 't7')");
await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ session_id: id(1) })]); await db.query("select chat.reg('u7', 't7')");
ok((await db.query("select session_id from chat.push_devices where token = 't7'")).rows[0].session_id === id(1), '같은 사람이 다시 로그인해 열면 새 로그인 번호로 바뀜 (사람이 같아도)');
await db.query("select set_config('request.jwt.claims', '{}', false)");
const sub = (n, x) => ({ endpoint: 'e' + n, ...(x || { sid: id(n) }) });
await db.query("insert into public.app_store values ('gwPushSubs.v1/u1', $1), ('gwPushSubs.v1/u2', $2), ('gwPushSubs.v1', $3), ('gwUsers.v1', '[{\"id\":\"u1\",\"subs\":[]}]'), ('gwPushSubs.v1/u3', '{\"prefs\":{}}')",
  [JSON.stringify({ subs: [sub(1), sub(2), sub(0, {}), sub(8, { sid: '이상한 값' })], prefs: { work: false } }), JSON.stringify({ subs: [sub(1)], prefs: {} }), JSON.stringify([{ id: 'u9', subs: [sub(2)] }])]);
const at = async (k) => (await db.query('select value, updated_at from public.app_store where key = $1', [k])).rows[0];
const before = await at('gwPushSubs.v1/u2');
await db.exec('set role service_role'); r = (await db.query('select public.kob_push_prune() r')).rows[0].r; await db.exec('reset role');
ok(r.chat === 4 && r.groupware === 1, '정리한 수', r);   // t7 은 새 로그인(1)이라 남음
r = (await db.query('select token from chat.push_devices order by token')).rows.map((x) => x.token).join(); ok(r === 't0,t1,t4,t7,t8', '챗: 쓰는 중 · 번호 없음만 남음 (7일 지남 · 3일 미사용 · 끊은 로그인은 빠짐)', r);
let v = (await at('gwPushSubs.v1/u1')).value; ok(v.subs.map((x) => x.endpoint).join() === 'e1,e0,e8' && v.prefs.work === false, '그룹웨어: 끝난 것만 빠지고 나머지 설정은 그대로', v);
ok(JSON.stringify(await at('gwPushSubs.v1/u2')) === JSON.stringify(before), '바뀔 것이 없는 사람은 건드리지 않음');
r = (await db.query('select public.kob_push_prune() r')).rows[0].r; ok(r.chat === 0 && r.groupware === 0, '다시 실행하면 0', r);
await db.query("delete from chat.push_devices where token = 't1'"); await db.query('delete from auth.sessions'); r = (await db.query('select public.kob_push_prune() r')).rows[0].r; ok(r.chat === 2 && r.groupware === 2, '로그인을 끊으면(관리자 · 비밀번호 변경) 빠짐', r);
for (const role of ['anon', 'authenticated']) for (const q of ['select public.kob_push_prune()', `select public.kob_session_alive('${id(1)}')`]) { await db.exec('set role ' + role); let no = false; try { await db.query(q); } catch (e) { no = /permission denied/.test(e.message); } await db.exec('reset role'); ok(no, `${role} 는 부를 수 없음`); }
console.log(`통과 ${pass} · 실패 ${fail}`); process.exit(fail ? 1 : 0);
