/**
 * 로그인 유지 기간 (2026-12-11, v1.1.85) — 최대 7일 · 3일 동안 쓰지 않으면 다시 로그인합니다.
 *
 * 끊는 것은 Supabase Auth 설정이 하고, 이 파일은 화면 쪽만 맡습니다.
 *   · 끝나기 1시간 전 : 아래쪽에 미리 알리고, 쓰던 화면 그대로 다시 로그인할 수 있게 합니다
 *   · 끝났을 때       : 화면을 가리고 비밀번호만 다시 받습니다. 새로 불러오지 않으므로 쓰던 내용이 남고,
 *                       그사이 보내지 못한 저장(kob-store · kob-db)은 다시 로그인하면 이어서 보냅니다
 * 그룹웨어 · 킹오더일정(?mode=calendar) · 운행일지(?mode=mobile)가 같이 씁니다. 파트너센터는 로그인 방식이 달라 해당 없습니다.
 */
(function () {
    'use strict';
    const cfg = window.KOB_CONFIG || {};
    const MAX_MS = (Number(cfg.sessionMaxHours) || 168) * 3600000;
    const WARN_MS = 60 * 60000, LAST_MS = 10 * 60000;
    const client = () => window.kobSupabase || null;
    let email = '', loginAt = 0, ended = false, early = false, hideUntil = 0, box = null, bar = null;

    // 로그인한 시각 — 토큰의 amr(로그인 방법 · 시각). 토큰이 갱신돼도 바뀌지 않습니다.
    function claimsOf(token) {
        try {
            const b = String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
            return JSON.parse(atob(b + '==='.slice((b.length + 3) % 4)));
        } catch (e) { return {}; }
    }
    function loginAtOf(token) {
        const t = (claimsOf(token).amr || []).map(a => Number(a && a.timestamp) || 0).filter(Boolean);
        return t.length ? Math.min(...t) * 1000 : 0;
    }
    // 지금 로그인 — kob-store.js 가 로그인 상태가 바뀔 때마다 알려 줍니다
    function note(session) {
        if (!session || !session.access_token) return;
        email = (session.user && session.user.email) || email;
        const at = loginAtOf(session.access_token);
        if (at !== loginAt) { loginAt = at; hideUntil = 0; }
        check();
    }
    function check(now) {
        const t = now || Date.now();
        const left = loginAt ? loginAt + MAX_MS - t : 0;
        // 기간이 이미 지났는데 로그인이 살아 있으면(설정을 켜기 전) 알리지 않습니다
        if (ended || box || !loginAt || left <= 0 || left > WARN_MS || (t < hideUntil && left > LAST_MS)) { hideBar(); return; }
        showBar();
    }

    const CSS = `
#kob-session-bar{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:2147483000;width:min(560px,calc(100vw - 24px));box-sizing:border-box;background:#fff7ed;color:#7c2d12;border:1px solid #fdba74;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.18);padding:12px 14px;font:14px/1.5 system-ui,-apple-system,sans-serif;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center}
#kob-session-bar span{flex:1 1 240px}
#kob-session-box{position:fixed;inset:0;z-index:2147483001;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;overflow:auto;background:rgba(15,23,42,.55);font:14px/1.6 system-ui,-apple-system,sans-serif;color:#1f2937}
#kob-session-box.ended{background:#f1f5f9}
#kob-session-box form{background:#fff;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.25);padding:24px;width:min(380px,100%);box-sizing:border-box;margin:auto}
#kob-session-box h2{font-size:18px;font-weight:700;margin:0 0 8px}
#kob-session-box p{margin:0 0 14px}
#kob-session-box label{display:block;font-size:13px;color:#4b5563;margin-bottom:10px}
#kob-session-box input{display:block;width:100%;box-sizing:border-box;margin-top:4px;padding:10px 12px;font-size:16px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#111827}
#kob-session-box input[readonly]{background:#f3f4f6;color:#4b5563}
#kob-session-box .m{min-height:20px;color:#b91c1c;margin:0 0 8px}
.kob-s-btn{min-height:40px;padding:8px 14px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;color:#374151;font:600 14px/1.2 system-ui,-apple-system,sans-serif;cursor:pointer}
.kob-s-btn.p{background:#1e293b;border-color:#1e293b;color:#fff}
.kob-s-btn:disabled{opacity:.6}
#kob-session-box .b{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}`;
    function style() {
        if (document.getElementById('kob-session-css')) return;
        const s = document.createElement('style'); s.id = 'kob-session-css'; s.textContent = CSS; document.head.appendChild(s);
    }
    function hideBar() { if (bar) { bar.remove(); bar = null; } }
    function showBar() {
        if (bar || !document.body) return;
        style();
        const d = new Date(loginAt + MAX_MS);
        bar = document.createElement('div');
        bar.id = 'kob-session-bar'; bar.setAttribute('role', 'status');
        bar.innerHTML = '<span></span><button type="button" class="kob-s-btn p">지금 다시 로그인</button><button type="button" class="kob-s-btn">닫기</button>';
        bar.firstChild.textContent = `로그인 유지 기간이 ${d.getHours()}시 ${String(d.getMinutes()).padStart(2, '0')}분에 끝납니다. 작성 중인 내용을 저장해 주세요.`;
        const [again, close] = bar.querySelectorAll('button');
        again.onclick = () => { hideBar(); open(true); };
        close.onclick = () => { hideUntil = loginAt + MAX_MS - LAST_MS; hideBar(); };
        document.body.appendChild(bar);
    }

    // 다시 로그인하는 동안 뒤 화면을 만질 수 없게 (Esc 로 뒤의 창이 닫혀 쓰던 내용이 사라지는 것도 막음)
    function lock(on) {
        Array.from(document.body.children).forEach(el => {
            if (el === box || /^(SCRIPT|STYLE)$/.test(el.tagName)) return;
            if (on) { if (!el.inert) { el.inert = true; el.setAttribute('data-kob-locked', ''); } }
            else if (el.hasAttribute('data-kob-locked')) { el.inert = false; el.removeAttribute('data-kob-locked'); }
        });
    }
    window.addEventListener('keydown', (e) => {
        if (!box || e.key !== 'Escape') return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (early) close();
    }, true);
    function close() { if (!box) return; lock(false); box.remove(); box = null; early = false; }

    function open(isEarly) {
        if (box && !(early && !isEarly)) return;
        close(); hideBar(); style();
        early = !!isEarly;
        box = document.createElement('div');
        box.id = 'kob-session-box'; box.className = early ? '' : 'ended';
        box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'kob-session-t');
        box.innerHTML = `<form autocomplete="on"><h2 id="kob-session-t"></h2><p></p>
<label>아이디(이메일)<input name="username" autocomplete="username" readonly></label>
<label>비밀번호<input name="password" type="password" autocomplete="current-password" required></label>
<div class="m" role="alert"></div><div class="b"><button type="button" class="kob-s-btn" data-no></button><button type="submit" class="kob-s-btn p">로그인</button></div></form>`;
        const q = (s) => box.querySelector(s);
        q('h2').textContent = early ? '다시 로그인' : '로그인이 끝났습니다';
        q('p').textContent = early ? '지금 로그인하면 쓰던 화면 그대로 계속 사용할 수 있습니다.' : '작성하던 내용은 그대로 남아 있습니다. 비밀번호를 입력하면 이어서 사용할 수 있습니다.';
        q('[name=username]').value = email;
        const pw = q('[name=password]'), msg = q('.m'), go = q('[type=submit]'), no = q('[data-no]');
        no.textContent = early ? '취소' : '다른 계정으로 로그인';
        let sure = false;
        no.onclick = () => {
            if (early) { close(); return; }
            if (!sure) { sure = true; msg.textContent = '작성하던 내용은 사라집니다. 계속하려면 한 번 더 눌러 주세요.'; return; }
            leave();
        };
        q('form').onsubmit = async (e) => {
            e.preventDefault();
            if (!pw.value) return;
            go.disabled = no.disabled = true; msg.textContent = '';
            const wasEarly = early, old = wasEarly ? await tokenNow() : '';
            try {
                const r = await window.kobAuth.signIn(email, pw.value);
                pw.value = '';
                if (old) dropSession(old);
                if (r && r.mustChange) { leave(); return; }         // 임시 비밀번호 — 새 비밀번호를 정하는 처음 화면으로
                close();                                              // 끝났던 경우의 이어 쓰기는 kob-store.js 가 로그인 신호를 받아 합니다
                if (window.kobPush && window.kobPush.onLogin) window.kobPush.onLogin(email).catch(() => {});
            } catch (err) {
                const m = String((err && err.message) || err);
                msg.textContent = m === 'BAD_PASSWORD' ? '비밀번호가 일치하지 않습니다.' : /fetch|network/i.test(m) ? '서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.' : m;
                go.disabled = no.disabled = false; pw.select();
            }
        };
        document.body.appendChild(box);
        lock(true);
        setTimeout(() => { if (box) pw.focus(); }, 50);
    }
    async function tokenNow() { try { const { data } = await client().auth.getSession(); return (data && data.session && data.session.access_token) || ''; } catch (e) { return ''; } }
    // 미리 다시 로그인했으면 앞의 로그인은 서버에서 끝냅니다 (쓰지 않는 로그인이 남지 않게)
    function dropSession(token) {
        const c = client(); if (!c || !cfg.supabaseUrl) return;
        fetch(cfg.supabaseUrl.replace(/\/+$/, '') + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + token } }).catch(() => {});
    }
    function leave() { window.__kobLeaving = true; window.location.reload(); }

    window.kobSession = {
        note, check, open, loginAtOf, claimsOf,
        // 로그인이 끝남 (kob-store.js 가 부름)
        ended() {
            ended = true; hideBar(); open(false);
            if (window.kobPresence && kobPresence.pause) kobPresence.pause();             // 다른 직원에게 접속 중으로 보이지 않게
            if (window.kobPush && kobPush.forget) kobPush.forget().catch(() => {});       // 이 기기로 알림이 가지 않게
        },
        // 같은 사람이 다시 로그인함 (이 창 또는 다른 탭에서)
        back() {
            ended = false; close();
            if (window.kobPresence && kobPresence.resume) kobPresence.resume();
            if (window.kobPush && kobPush.onLogin) kobPush.onLogin(email).catch(() => {});
        },
        get isEnded() { return ended; }
    };
    setInterval(() => check(), 60000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
})();
