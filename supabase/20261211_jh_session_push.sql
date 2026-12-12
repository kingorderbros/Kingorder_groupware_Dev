-- ============================================================================
-- 로그인이 끝난 기기의 알림 등록 정리 (2026-12-11 · 그룹웨어 v1.1.85 · 킹오더챗 v1.18.67)
--
-- 로그인 유지 기간: 최대 7일 · 3일(72시간) 동안 쓰지 않으면 끝 (Supabase › Authentication › Sessions 와 같은 값)
--   이미 받은 접속 권한이 1시간 더 유효하므로 여기서는 1시간씩 더 기다립니다.
--
--   · chat.push_devices.session_id : 알림을 등록할 때의 로그인 번호 (다음에 앱을 열 때 저절로 채워짐)
--   · public.kob_push_prune()      : 로그인이 끝난 기기를 알림 대상에서 뺌 (그룹웨어 서버가 10분마다 호출)
--   로그인 번호가 없는 기기(이 SQL 전에 등록한 뒤 아직 열지 않은 기기)는 건드리지 않습니다.
--
-- 실행 시점: Supabase 로그인 유지 설정을 바꾸는 날 함께 (먼저 실행하면 3일 넘게 열지 않은 기기는 설정 전에도 알림이 멈춥니다)
-- 실행: Supabase › SQL Editor › 전체 붙여 넣기 › Run (다시 실행해도 됩니다)
-- 되돌리기: drop trigger push_device_session on chat.push_devices; drop function public.kob_push_prune();
-- ============================================================================

alter table chat.push_devices add column if not exists session_id uuid;

create or replace function chat.push_device_session() returns trigger
language plpgsql security definer set search_path = chat, public as $$
declare sid text := auth.jwt() ->> 'session_id';
begin
    if sid ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then new.session_id := sid::uuid; end if;
    return new;
end $$;
drop trigger if exists push_device_session on chat.push_devices;
-- 'update of user_id' 는 값이 같아도 user_id 를 다시 쓰면 돕니다 — 챗은 앱을 열 때마다 push_register(on conflict ... set user_id = ...)로
-- 다시 쓰므로, 같은 사람이 다시 로그인해 열면 새 로그인 번호로 바뀝니다 (tools/test-session-push.mjs 에서 확인). push_viewing 같은 다른 칸 갱신에는 돌지 않습니다.
create trigger push_device_session before insert or update of user_id on chat.push_devices
    for each row execute function chat.push_device_session();

create or replace function public.kob_session_alive(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
    select exists (select 1 from auth.sessions s
                    where s.id = p_id
                      and s.created_at > now() - interval '7 days 1 hour'
                      and coalesce(s.refreshed_at at time zone 'utc', s.created_at) > now() - interval '73 hours')
$$;

create or replace function public.kob_push_prune() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n_chat int; n_gw int;
begin
    delete from chat.push_devices d where d.session_id is not null and not public.kob_session_alive(d.session_id);
    get diagnostics n_chat = row_count;

    -- 그룹웨어 · 킹오더일정: app_store 'gwPushSubs.v1/<구성원>' 의 subs 에서 로그인 번호(sid)가 끝난 것만 뺌
    with cur as (
        select a.key, a.value,
               (select coalesce(jsonb_agg(x.v order by x.n), '[]'::jsonb)
                  from jsonb_array_elements(a.value -> 'subs') with ordinality x(v, n)
                 where case when x.v ->> 'sid' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                            then public.kob_session_alive((x.v ->> 'sid')::uuid) else true end) as keep
          from public.app_store a
         where a.key like 'gwPushSubs.v1/%' and jsonb_typeof(a.value -> 'subs') = 'array'
    )
    update public.app_store a set value = jsonb_set(a.value, '{subs}', cur.keep), updated_at = now()
      from cur
     where a.key = cur.key and a.value = cur.value
       and jsonb_array_length(cur.keep) < jsonb_array_length(a.value -> 'subs');
    get diagnostics n_gw = row_count;
    return jsonb_build_object('chat', n_chat, 'groupware', n_gw);
end $$;

revoke all on function chat.push_device_session() from public, anon, authenticated;
revoke all on function public.kob_session_alive(uuid) from public, anon, authenticated;
revoke all on function public.kob_push_prune() from public, anon, authenticated;
grant execute on function public.kob_push_prune() to service_role;

notify pgrst, 'reload schema';
-- 확인: 'kob_push_prune' 한 줄이 나오면 완료
select proname from pg_proc where proname = 'kob_push_prune';
