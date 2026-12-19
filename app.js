// 콩이's — 둘이 같이 보는 체중·주사·식단 앱
// Firebase(가계부와 같은 프로젝트) 이메일 로그인 + Firestore 실시간 공유
// config.js가 없으면 이 기기에만 저장되는 "데모 모드"로 동작

import { FOODS } from './foods.js';

/* ---------- 도우미 ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const parse = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const diffDays = (a, b) => Math.round((parse(a) - parse(b)) / 86400000);
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const fmtDate = s => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})`; };
const f1 = n => (Math.round(n * 10) / 10).toFixed(1);
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '±') + f1(Math.abs(n));

const DOSES = [2.5, 5, 7.5, 10, 12.5, 15];
const SITES = ['배 왼쪽', '배 오른쪽', '허벅지 왼쪽', '허벅지 오른쪽', '팔 왼쪽', '팔 오른쪽'];
const MEALS = ['아침', '점심', '저녁', '간식', '음료'];
const FEELS = ['컨디션 좋음', '입맛 없음', '메스꺼움', '속쓰림', '변비', '설사', '두통', '피곤'];
const SUBS = ['weights', 'shots', 'logs', 'foods', 'water'];
const CUP_ML = 200;
const ACTS = [[1.2, '거의 안 움직임 (사무직, 운동 X)'], [1.375, '가벼운 활동 (운동 주 1~3회)'], [1.55, '보통 활동 (운동 주 3~5회)'], [1.725, '많은 활동 (운동 주 6~7회)']];
const KCAL_PER_KG = 7700; // 체중 1kg ≈ 7,700kcal (흔히 쓰는 근사치)
const comma = n => Math.round(n).toLocaleString('ko-KR');

/* ---------- 데이터 계층 ---------- */
// config.js: 가계부와 같은 파일 (export const firebaseConfig = {...})
let cfg = null, demoWhy = '';
try { const m = await import('./config.js?v=' + Date.now()); cfg = m.firebaseConfig || m.default || null; if (!cfg) demoWhy = 'config.js 안에 firebaseConfig가 없어요'; }
catch (e) { demoWhy = 'config.js를 못 읽었어요: ' + (e?.message || e); }
if (!cfg) cfg = window.FIREBASE_CONFIG || null;

let api;
try { api = cfg && cfg.apiKey ? await firebaseApi(cfg) : demoApi(); }
catch (e) { console.error(e); demoWhy = 'Firebase 연결 실패: ' + (e?.message || e); api = demoApi(); }
const APP_VER = 'v5';

async function firebaseApi(cfg) {
  const B = 'https://www.gstatic.com/firebasejs/10.12.2/';
  const [{ initializeApp }, A, F] = await Promise.all([
    import(B + 'firebase-app.js'), import(B + 'firebase-auth.js'), import(B + 'firebase-firestore.js'),
  ]);
  const app = initializeApp(cfg);
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);
  const fail = e => toast(errMsg(e));
  return {
    demo: false,
    onAuth: cb => A.onAuthStateChanged(auth, u => cb(u ? { uid: u.uid, email: u.email } : null)),
    login: (e, p) => A.signInWithEmailAndPassword(auth, e, p),
    logout: () => A.signOut(auth),
    listenUsers: cb => F.onSnapshot(F.collection(db, 'diet_users'),
      s => cb(s.docs.map(d => ({ uid: d.id, ...d.data() }))), fail),
    saveProfile: (uid, data) => F.setDoc(F.doc(db, 'diet_users', uid), data, { merge: true }),
    listen: (uid, sub, cb) => F.onSnapshot(F.collection(db, 'diet_users', uid, sub),
      s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), fail),
    add: (uid, sub, data) => F.addDoc(F.collection(db, 'diet_users', uid, sub), { ...data, createdAt: Date.now() }),
    update: (uid, sub, id, data) => F.updateDoc(F.doc(db, 'diet_users', uid, sub, id), data),
    set: (uid, sub, id, data) => F.setDoc(F.doc(db, 'diet_users', uid, sub, id), data, { merge: true }),
    remove: (uid, sub, id) => F.deleteDoc(F.doc(db, 'diet_users', uid, sub, id)),
  };
}

function demoApi() {
  const KEY = 'diet-demo-v1';
  let st;
  try { st = JSON.parse(localStorage.getItem(KEY)) || { users: {}, data: {} }; } catch { st = { users: {}, data: {} }; }
  const subs = new Set();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} subs.forEach(f => f()); };
  const watch = f => { subs.add(f); f(); return () => subs.delete(f); };
  const coll = (uid, sub) => ((st.data[uid] ??= {})[sub] ??= {});
  let user = null, authCb = null;
  return {
    demo: true,
    onAuth: cb => { authCb = cb; cb(user); },
    login: async e => { user = { uid: 'demo-me', email: e || 'demo@test' }; authCb?.(user); },
    logout: async () => { user = null; authCb?.(null); },
    listenUsers: cb => watch(() => cb(Object.entries(st.users).map(([uid, v]) => ({ uid, ...v })))),
    saveProfile: async (uid, data) => { st.users[uid] = { ...(st.users[uid] || {}), ...data }; save(); },
    listen: (uid, sub, cb) => watch(() => cb(Object.entries(coll(uid, sub)).map(([id, v]) => ({ id, ...v })))),
    add: async (uid, sub, data) => { coll(uid, sub)[Math.random().toString(36).slice(2)] = { ...data, createdAt: Date.now() }; save(); },
    update: async (uid, sub, id, data) => { Object.assign(coll(uid, sub)[id], data); save(); },
    set: async (uid, sub, id, data) => { coll(uid, sub)[id] = { ...(coll(uid, sub)[id] || {}), ...data }; save(); },
    remove: async (uid, sub, id) => { delete coll(uid, sub)[id]; save(); },
  };
}

/* ---------- 상태 ---------- */
const S = { user: null, users: {}, data: {}, unsubs: [], listened: new Set(), view: null, tab: 'home', ready: false, noKeepUntil: 0, draft: { items: [] } };
const app = $('#app');
const empty = () => ({ weights: [], shots: [], logs: [], foods: [], water: [] });
const dataOf = uid => S.data[uid] || empty();
const myUid = () => S.user.uid;

api.onAuth(u => {
  S.unsubs.forEach(f => typeof f === 'function' && f());
  Object.assign(S, { unsubs: [], users: {}, data: {}, listened: new Set(), ready: false, user: u, view: u?.uid || null, tab: 'home' });
  if (!u) return render();
  S.unsubs.push(api.listenUsers(list => {
    S.users = Object.fromEntries(list.map(p => [p.uid, p]));
    list.forEach(p => attach(p.uid));
    S.ready = true;
    render();
  }));
  render();
});

function attach(uid) {
  if (S.listened.has(uid)) return;
  S.listened.add(uid);
  S.data[uid] = empty();
  SUBS.forEach(sub => S.unsubs.push(api.listen(uid, sub, rows => {
    rows.sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.createdAt || 0) - (a.createdAt || 0));
    S.data[uid][sub] = rows;
    render();
  })));
}

/* ---------- 렌더링 (입력 중이던 값은 유지) ---------- */
const fresh = (ms = 1500) => { S.noKeepUntil = Date.now() + ms; };
function render() {
  const keep = {};
  const active = document.activeElement?.dataset?.k;
  if (Date.now() > S.noKeepUntil) app.querySelectorAll('[data-k]').forEach(el => {
    keep[el.dataset.k] = el.tagName === 'DETAILS' ? el.open : (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.value;
  });
  app.innerHTML = view();
  for (const [k, v] of Object.entries(keep)) {
    const el = app.querySelector(`[data-k="${CSS.escape(k)}"]`);
    if (!el) continue;
    if (el.tagName === 'DETAILS') el.open = v;
    else if (el.type === 'checkbox' || el.type === 'radio') el.checked = v; else el.value = v;
  }
  if (active) app.querySelector(`[data-k="${CSS.escape(active)}"]`)?.focus({ preventScroll: true });
  app.querySelectorAll('[name=missed]').forEach(updateMissed);
}

function view() {
  if (!S.user) return loginView();
  if (!S.ready) return '<div class="loading">불러오는 중…</div>';
  const me = S.users[myUid()];
  if (!me || !me.startWeight) return setupView();
  const uid = S.users[S.view] ? S.view : myUid();
  const mine = uid === myUid();
  const tab = S.tab;
  let body = '';
  if (tab === 'home') body = homeView(uid, mine);
  else if (tab === 'weight') body = weightView(uid, mine);
  else if (tab === 'shot') body = shotView(uid, mine);
  else if (tab === 'log') body = logView(uid, mine);
  else body = settingsView();
  const notice = !mine && tab !== 'settings' ? `<div class="notice">${esc(S.users[uid].name)}님 기록 보는 중 · 보기 전용</div>` : '';
  return header(tab === 'settings') + notice + body + nav();
}

function header(hideSeg) {
  const ids = Object.keys(S.users).filter(id => S.users[id].startWeight)
    .sort((a, b) => (a === myUid() ? -1 : b === myUid() ? 1 : 0));
  const seg = hideSeg ? '<h2 style="flex:1;font-size:22px">설정</h2>' :
    `<div class="seg">${ids.map(id => `<button data-act="view:${id}" class="${id === S.view ? 'on' : ''}">${esc(S.users[id].name || '이름 없음')}${id === myUid() ? ' (나)' : ''}</button>`).join('')}</div>`;
  return `<header class="top">${seg}${api.demo ? '<span class="badge">데모</span>' : ''}</header>`;
}

function nav() {
  const t = [['home', '🏠', '홈'], ['weight', '⚖️', '체중'], ['shot', '💉', '주사'], ['log', '🍽️', '일지'], ['settings', '⚙️', '설정']];
  return `<nav class="tabs"><div class="in">${t.map(([k, i, l]) => `<button data-act="tab:${k}" class="${S.tab === k ? 'on' : ''}"><i>${i}</i>${l}</button>`).join('')}</div></nav>`;
}

/* ---------- 로그인 / 처음 설정 ---------- */
function loginView() {
  return `<div class="login">
    <div class="logo">💚</div><h1>콩이's</h1>
    <p class="sub">${api.demo ? '데모 모드' : '가계부랑 같은 계정으로 로그인'}</p>
    <form data-form="login">
      <input data-k="le" name="email" type="email" placeholder="이메일" autocomplete="username" ${api.demo ? '' : 'required'}>
      <input data-k="lp" name="pw" type="password" placeholder="비밀번호" autocomplete="current-password" ${api.demo ? '' : 'required'}>
      <button class="btn primary">로그인</button>
    </form>
    ${api.demo ? `<p class="demo">데모 모드 (기록이 이 기기에만 저장돼요)<br><b>원인:</b> ${esc(demoWhy || '알 수 없음')}</p>` : ''}
    <p class="muted" style="text-align:center;margin-top:14px">${APP_VER}</p>
  </div>`;
}

function profileFields(p = {}) {
  const v = (x, d = '') => esc(x ?? d);
  return `
    <label class="f">이름(별명)</label><input data-k="pn" name="name" value="${v(p.name)}" placeholder="예: 정민" required>
    <div class="row">
      <div><label class="f">시작 체중(kg)</label><input data-k="ps" name="startWeight" type="number" step="0.1" inputmode="decimal" value="${v(p.startWeight, 73)}" required></div>
      <div><label class="f">목표 체중(kg)</label><input data-k="pg" name="goalWeight" type="number" step="0.1" inputmode="decimal" value="${v(p.goalWeight, 65)}" required></div>
    </div>
    <div class="row">
      <div><label class="f">키(cm, 선택)</label><input data-k="ph" name="height" type="number" step="0.1" inputmode="decimal" value="${v(p.height)}" placeholder="BMI 계산용"></div>
      <div><label class="f">시작일</label><input data-k="pd" name="startDate" type="date" value="${v(p.startDate, today())}" required></div>
    </div>
    <label class="f">지금 맞는 용량(마운자로)</label>
    <select data-k="pdose" name="dose">
      <option value="0" ${+p.dose === 0 ? 'selected' : ''}>주사 안 맞음</option>
      ${DOSES.map(d => `<option value="${d}" ${(p.dose ?? 5) == d ? 'selected' : ''}>${f1(d)} mg</option>`).join('')}
    </select>
    <label class="f">기초대사량(kcal, 인바디 등 — 예측 계산용)</label>
    <input data-k="pb" name="bmr" type="number" inputmode="numeric" value="${v(p.bmr)}" placeholder="예: 1450">
    <label class="f">활동량</label>
    <select data-k="pa" name="activity">${ACTS.map(([f, l]) => `<option value="${f}" ${(+p.activity || 1.2) === f ? 'selected' : ''}>${l} ×${f}</option>`).join('')}</select>`;
}

function setupView() {
  return `<div class="login" style="padding-top:6vh">
    <div class="logo">🎯</div><h1>처음 설정</h1>
    <p class="sub">한 번만 입력하면 돼요. 나중에 설정에서 바꿀 수 있어요.</p>
    <form data-form="setup" class="card">${profileFields({})}<button class="btn primary">시작하기</button></form>
  </div>`;
}

/* ---------- 계산 ---------- */
// 주사 일정: 라벨 기준 — 예정일에서 4일(96시간) 안이면 바로 맞기, 넘으면 건너뛰고 다음 예정일
function shotPlan(due) {
  const t = today(), late = diffDays(t, due);
  if (late <= 0) return { state: 'ok', due, dd: -late };
  if (late <= 4) return { state: 'late', due, deadline: addDays(due, 4), late };
  return { state: 'skip', due, next: addDays(due, 7 * Math.ceil(late / 7)), late };
}
const tdeeOf = p => (+p.bmr ? Math.round(+p.bmr * (+p.activity || 1.2)) : null);
function kcalByDay(uid) {
  const m = {};
  dataOf(uid).logs.forEach(l => { if (l.kcal != null) m[l.date] = (m[l.date] || 0) + +l.kcal; });
  return m;
}
// 최근 28일 체중으로 직선 추세(최소제곱) → 주당 변화
function weightTrend(w) {
  const pts = w.filter(x => diffDays(today(), x.date) <= 28);
  if (pts.length < 3) return { need: `최근 4주 안에 체중을 3번 이상 기록하면 나와요 (지금 ${pts.length}번)` };
  const first = pts.at(-1).date;
  if (diffDays(pts[0].date, first) < 7) return { need: '기록 기간이 1주 이상이면 나와요' };
  const xs = pts.map(p => diffDays(p.date, first)), ys = pts.map(p => +p.kg);
  const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
  let nu = 0, den = 0;
  xs.forEach((x, i) => { nu += (x - mx) * (ys[i] - my); den += (x - mx) ** 2; });
  return { perWeek: (nu / den) * 7, n: pts.length, span: diffDays(pts[0].date, first) };
}
// 최근 7일(오늘 제외) 섭취 기록 vs 유지 칼로리 → 주당 변화
function calorieTrend(uid, p) {
  const T = tdeeOf(p);
  if (!T) return { need: '설정에서 기초대사량을 넣으면 나와요' };
  const m = kcalByDay(uid);
  const days = [1, 2, 3, 4, 5, 6, 7].map(i => addDays(today(), -i)).filter(d => m[d] != null);
  if (days.length < 3) return { T, need: `최근 7일(오늘 제외) 중 3일 이상 칼로리를 기록하면 나와요 (지금 ${days.length}일)` };
  const avg = days.reduce((a, d) => a + m[d], 0) / days.length;
  return { T, avg, n: days.length, deficit: T - avg, perWeek: -((T - avg) * 7) / KCAL_PER_KG };
}
function eta(remain, perWeek) {
  if (remain <= 0) return '이미 목표 달성';
  if (!(perWeek < -0.01)) return '지금 추세로는 예측 불가 (감량 추세가 아님)';
  const days = Math.ceil((remain / -perWeek) * 7);
  return `${addDays(today(), days).replace(/-/g, '.')} 쯤 (약 ${Math.max(1, Math.round(days / 7))}주 뒤)`;
}

function summary(uid) {
  const p = S.users[uid], d = dataOf(uid);
  const w = d.weights;
  const start = +p.startWeight, goal = +p.goalWeight;
  const cur = w.length ? +w[0].kg : start;
  const total = start - goal, lost = start - cur;
  const pct = total > 0 ? Math.max(0, Math.min(100, (lost / total) * 100)) : 0;
  let week = null;
  if (w.length) {
    const ref = w.find(x => diffDays(w[0].date, x.date) >= 7);
    if (ref) week = cur - +ref.kg;
  }
  const days = diffDays(today(), p.startDate) + 1;
  const bmi = +p.height ? cur / ((+p.height / 100) ** 2) : null;
  const last = d.shots[0] || null;
  const plan = last ? shotPlan(addDays(last.date, 7)) : null;
  const next = plan ? (plan.state === 'skip' ? plan.next : plan.due) : null;
  const sugSite = last && SITES.includes(last.site) ? SITES[(SITES.indexOf(last.site) + 1) % SITES.length] : SITES[0];
  return { p, d, start, goal, cur, lost, pct, remain: cur - goal, week, days, bmi, last, plan, next, sugSite };
}

function shotBadge(plan) {
  if (!plan) return { cls: '', txt: '기록<br>없음', line: '<b>첫 주사를 기록해 주세요</b>' };
  if (plan.state === 'ok') return { cls: plan.dd === 0 ? 'today' : '', txt: plan.dd === 0 ? '오늘' : `D-${plan.dd}`, line: `<b>${fmtDate(plan.due)}</b>` };
  if (plan.state === 'late') return { cls: 'late', txt: `${plan.late}일<br>늦음`, line: `<b>지금 바로 맞기</b><br><span class="up">${fmtDate(plan.deadline)}까지 가능 (예정일+4일)</span>` };
  return { cls: 'late', txt: '건너뜀', line: `<b>다음 예정일 ${fmtDate(plan.next)}</b><br><span class="up">${fmtDate(plan.due)} 회차는 4일이 지나 건너뛰기</span>` };
}

/* ---------- 홈 ---------- */
const waterOf = (uid, date) => +(dataOf(uid).water.find(w => w.date === date)?.cups || 0);
function mealNow() { const h = new Date().getHours(); return h < 10 ? '아침' : h < 15 ? '점심' : h < 21 ? '저녁' : '간식'; }

function homeView(uid, mine) {
  const s = summary(uid);
  const reached = s.remain <= 0;
  const T = tdeeOf(s.p), todayK = kcalByDay(uid)[today()] || 0;
  const cups = waterOf(uid, today());
  const todayW = s.d.weights.find(w => w.date === today());
  const wt = weightTrend(s.d.weights), ct = calorieTrend(uid, s.p);
  const cls = n => (n < 0 ? 'down' : n > 0 ? 'up' : '');

  // ① 진행 상황
  const hero = `<div class="card hero">
    <div class="hrow"><div><div class="muted">${esc(s.p.name)} · ${s.days}일째</div>
      <div class="now">${f1(s.cur)}<small>kg</small></div></div>
      <div class="goalbox">${reached ? '<b>🎉 목표 달성</b>' : `목표까지<br><b>${f1(s.remain)}kg</b>`}</div></div>
    <div class="bar"><i style="width:${s.pct.toFixed(1)}%"></i></div>
    <div class="barl"><span>시작 ${f1(s.start)}</span><span>${Math.round(s.pct)}%</span><span>목표 ${f1(s.goal)}</span></div>
    <div class="mini">
      <div><b class="${cls(-s.lost)}">${signed(-s.lost)}</b><span>시작 대비</span></div>
      <div><b class="${s.week == null ? '' : cls(s.week)}">${s.week == null ? '—' : signed(s.week)}</b><span>최근 1주</span></div>
      <div><b>${s.bmi ? f1(s.bmi) : '—'}</b><span>BMI</span></div>
    </div></div>`;

  // ② 오늘 체크
  const kpct = T ? Math.min(100, (todayK / T) * 100) : 0;
  const plan = s.plan, b = shotBadge(plan);
  const today_ = `<div class="card"><h3>오늘 체크</h3>
    <div class="chk"><span class="ci">⚖️</span><span class="cl">체중</span>
      ${mine ? `<form data-form="weight" class="cform"><input type="hidden" name="date" value="${today()}">
        <input data-k="hq" name="kg" type="number" step="0.1" inputmode="decimal" placeholder="${todayW ? f1(+todayW.kg) : f1(s.cur)}">
        <button class="btn primary sm">${todayW ? '수정' : '저장'}</button></form>`
        : `<b>${todayW ? f1(+todayW.kg) + 'kg' : '아직 없음'}</b>`}</div>
    <div class="chk"><span class="ci">💧</span><span class="cl">물</span>
      <b style="flex:1">${cups}잔 <span class="s">(${comma(cups * CUP_ML)}ml)</span></b>
      ${mine ? `<button class="rb" data-act="water:-1">−</button><button class="rb on" data-act="water:1">+</button>` : ''}</div>
    <div class="chk"><span class="ci">🍽️</span><span class="cl">섭취</span>
      <div style="flex:1"><b>${comma(todayK)}</b>${T ? ` <span class="s">/ 유지 ${comma(T)}kcal</span><div class="bar thin"><i style="width:${kpct}%"></i></div>` : ' <span class="s">kcal</span>'}</div>
      ${mine ? '<button class="rb" data-act="tab:log">+</button>' : ''}</div>
    ${(+s.p.dose > 0 || s.last) ? `<div class="chk" ${mine ? 'data-act="tab:shot"' : ''}><span class="ci">💉</span><span class="cl">주사</span>
      <div style="flex:1;font-size:15px">${b.line}</div><span class="dday sm ${b.cls}">${b.txt.replace('<br>', ' ')}</span></div>` : ''}
  </div>`;

  // ③ 예측 — 한 줄 요약 + 펼치면 근거
  const line = (t, pw, need) => need ? `<div class="pl"><span>${t}</span><span class="muted">${need}</span></div>`
    : `<div class="pl"><span>${t}</span><span><b class="${cls(pw)}">주 ${signed(pw)}kg</b> · ${eta(s.remain, pw).replace(/ 쯤 /, ' ')}</span></div>`;
  const lowNote = ct.avg != null && +s.p.bmr && ct.avg < +s.p.bmr ? `<p class="note">최근 평균 섭취(${comma(ct.avg)})가 기초대사량(${comma(+s.p.bmr)})보다 낮아요.</p>` : '';
  const pred = `<div class="card"><h3>목표 도달 예측 <span class="muted" style="font-weight:400">· 추정</span></h3>
    ${line('체중 추세', wt.perWeek, wt.need)}
    ${line('칼로리', ct.perWeek, ct.need)}
    ${lowNote}
    <details data-k="pdet"><summary class="muted">계산 근거 보기</summary><div class="pv" style="margin-top:8px">
      ${wt.need ? '' : `체중 추세: 최근 ${wt.span}일 기록 ${wt.n}개의 직선 추세 → 4주 뒤 ${f1(s.cur + wt.perWeek * 4)}kg<br>`}
      ${ct.need ? '' : `칼로리: 평균 섭취 ${comma(ct.avg)} − 유지 ${comma(ct.T)} = 하루 ${ct.deficit >= 0 ? '−' : '+'}${comma(Math.abs(ct.deficit))}kcal (${ct.n}일) → ×7 ÷ 7,700 → 4주 뒤 ${f1(s.cur + ct.perWeek * 4)}kg<br>`}
      <span class="muted">7,700kcal ≈ 체중 1kg은 근사치예요. 감량이 진행될수록 실제 속도는 보통 느려져요.</span></div></details></div>`;

  const chartCard = `<div class="card"><h3>체중 그래프</h3>${chart(s.d.weights, s.goal)}</div>`;
  const report = `<button class="btn" data-act="report:${uid}">📋 주간 리포트 복사</button>
    <p class="muted" style="text-align:center;margin:6px 0 0">복사해서 Claude한테 붙여 넣으면 주간 피드백을 받을 수 있어요</p>`;
  return hero + today_ + pred + chartCard + report;
}

/* ---------- 주간 리포트 (텍스트) ---------- */
function weeklyReport(uid) {
  const s = summary(uid), d = s.d, end = today(), start = addDays(end, -6);
  const inW = x => x.date >= start && x.date <= end;
  const ws = d.weights.filter(inW), prev = d.weights.find(x => x.date < start);
  const kd = kcalByDay(uid), kdays = Object.keys(kd).filter(k => k >= start && k <= end);
  const avgK = kdays.length ? kdays.reduce((a, k) => a + kd[k], 0) / kdays.length : null;
  const wdays = d.water.filter(inW);
  const feels = {};
  d.logs.filter(inW).forEach(l => (l.feels || []).forEach(f => (feels[f] = (feels[f] || 0) + 1)));
  const wt = weightTrend(d.weights);
  const waist = d.weights.filter(x => x.waist);
  return [
    `[콩이's 주간 리포트] ${s.p.name} · ${start} ~ ${end}`,
    `목표: 시작 ${f1(s.start)}kg → 목표 ${f1(s.goal)}kg (현재 ${f1(s.cur)}kg, 진행 ${Math.round(s.pct)}%)`,
    `체중 기록: ${ws.length ? [...ws].reverse().map(x => `${x.date.slice(5)} ${f1(+x.kg)}`).join(', ') : '없음'}`,
    `주간 변화: ${ws.length && prev ? signed(+ws[0].kg - +prev.kg) + 'kg (지난주 마지막 기록 대비)' : '비교 불가'}`,
    `4주 추세: ${wt.need ? wt.need : `주 ${signed(wt.perWeek)}kg`}`,
    waist.length ? `허리둘레: ${waist[0].date.slice(5)} ${waist[0].waist}cm${waist[1] ? ` (이전 ${waist[1].waist}cm)` : ''}` : null,
    `주사: ${d.shots.filter(inW).map(x => `${x.date.slice(5)} ${f1(+x.dose)}mg ${x.site}`).join(', ') || '이번 주 기록 없음'}`,
    `섭취: ${avgK != null ? `평균 ${comma(avgK)}kcal (${kdays.length}일 기록)` : '기록 없음'}${tdeeOf(s.p) ? ` / 유지 ${comma(tdeeOf(s.p))}kcal` : ''}`,
    `물: ${wdays.length ? `평균 ${f1(wdays.reduce((a, w) => a + +w.cups, 0) / wdays.length)}잔 (${wdays.length}일 기록)` : '기록 없음'}`,
    `컨디션: ${Object.keys(feels).length ? Object.entries(feels).map(([k, v]) => `${k} ${v}회`).join(', ') : '기록 없음'}`,
  ].filter(Boolean).join('\n');
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; }
  catch {
    const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {} ta.remove(); return ok;
  }
}

function chart(weights, goal) {
  const pts = [...weights].reverse().map(w => ({ t: parse(w.date).getTime(), v: +w.kg, date: w.date }));
  if (pts.length < 2) return '<p class="empty">체중을 2번 이상 기록하면 그래프가 나와요</p>';
  const W = 340, H = 190, L = 34, R = 14, T = 14, Bt = 26;
  const t0 = pts[0].t, t1 = pts.at(-1).t;
  const vs = pts.map(p => p.v).concat(goal);
  const lo = Math.floor(Math.min(...vs) - 0.5), hi = Math.ceil(Math.max(...vs) + 0.5);
  const x = t => L + (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0)) * (W - L - R);
  const y = v => T + ((hi - v) / (hi - lo)) * (H - T - Bt);
  const step = Math.max(1, Math.ceil((hi - lo) / 4));
  let grid = '';
  for (let g = lo; g <= hi; g += step) grid += `<line x1="${L}" x2="${W - R}" y1="${y(g)}" y2="${y(g)}" stroke="#edf0ec"/><text x="${L - 6}" y="${y(g) + 4}" font-size="11" fill="#9aa39d" text-anchor="end">${g}</text>`;
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const area = `${line}L${x(t1).toFixed(1)},${H - Bt}L${x(t0).toFixed(1)},${H - Bt}Z`;
  const dots = pts.length <= 40 ? pts.map(p => `<circle cx="${x(p.t)}" cy="${y(p.v)}" r="2.6" fill="#2f8f5b"/>`).join('') : '';
  const lp = pts.at(-1);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">
    <defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f8f5b" stop-opacity=".18"/><stop offset="1" stop-color="#2f8f5b" stop-opacity="0"/></linearGradient></defs>
    ${grid}
    <line x1="${L}" x2="${W - R}" y1="${y(goal)}" y2="${y(goal)}" stroke="#d9822b" stroke-width="1.5" stroke-dasharray="5 4"/>
    <text x="${W - R}" y="${y(goal) - 5}" font-size="11" fill="#d9822b" text-anchor="end" font-weight="700">목표 ${f1(goal)}</text>
    <path d="${area}" fill="url(#ga)"/>
    <path d="${line}" fill="none" stroke="#2f8f5b" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    ${dots}
    <circle cx="${x(lp.t)}" cy="${y(lp.v)}" r="5" fill="#fff" stroke="#2f8f5b" stroke-width="3"/>
    <text x="${L}" y="${H - 8}" font-size="11" fill="#9aa39d">${fmtDate(pts[0].date)}</text>
    <text x="${W - R}" y="${H - 8}" font-size="11" fill="#9aa39d" text-anchor="end">${fmtDate(lp.date)}</text>
  </svg>`;
}

/* ---------- 체중 탭 ---------- */
function weightView(uid, mine) {
  const w = dataOf(uid).weights;
  const form = mine ? `<div class="card"><h3>체중 기록</h3><form data-form="weight">
    <div class="row">
      <input data-k="wd" name="date" type="date" value="${today()}" required>
      <input data-k="wk" name="kg" type="number" step="0.1" inputmode="decimal" placeholder="체중 kg" required>
    </div>
    <input data-k="ww" name="waist" type="number" step="0.5" inputmode="decimal" placeholder="허리둘레 cm (선택 · 주 1회면 충분)" style="margin-top:8px">
    <p class="muted" style="margin:8px 0 0">같은 날짜에 다시 저장하면 그 날 기록이 바뀌어요.</p>
    <button class="btn primary">저장</button></form></div>` : '';
  const list = w.length ? `<ul class="list">${w.map((x, i) => {
    const prev = w[i + 1];
    const dif = prev ? +x.kg - +prev.kg : null;
    return `<li><span class="d">${fmtDate(x.date)}</span>
      <span class="m"><b>${f1(+x.kg)}</b> kg ${dif != null ? `<span class="s ${dif < 0 ? 'down' : dif > 0 ? 'up' : ''}">${signed(dif)}</span>` : ''}${x.waist ? `<br><span class="s">허리 ${x.waist}cm</span>` : ''}</span>
      ${mine ? `<button class="x" data-act="del:weights:${x.id}" aria-label="삭제">×</button>` : ''}</li>`;
  }).join('')}</ul>` : '<p class="empty">아직 기록이 없어요</p>';
  return form + `<div class="card"><h3>기록 ${w.length}개</h3>${list}</div>`;
}

/* ---------- 주사 탭 ---------- */
function shotView(uid, mine) {
  const s = summary(uid);
  const shots = s.d.shots;
  const curDose = +s.p.dose || +s.last?.dose || 5;
  const form = mine ? `<div class="card"><h3>주사 기록</h3><form data-form="shot">
    <div class="row">
      <div><label class="f">날짜</label><input data-k="sd" name="date" type="date" value="${today()}" required></div>
      <div><label class="f">용량</label><select data-k="sdo" name="dose">${DOSES.map(d => `<option value="${d}" ${d == curDose ? 'selected' : ''}>${f1(d)} mg</option>`).join('')}</select></div>
    </div>
    <label class="f">부위</label>
    <div class="chips">${SITES.map(x => `<label class="${x === s.sugSite ? 'sug' : ''}"><input data-k="ss:${x}" type="radio" name="site" value="${x}" ${x === s.sugSite ? 'checked' : ''}><span>${x}</span></label>`).join('')}</div>
    <label class="f">메모(선택)</label><input data-k="sm" name="memo" placeholder="예: 저녁에 맞음, 살짝 메스꺼움">
    <button class="btn primary">저장</button></form></div>` : '';
  const b = shotBadge(s.plan);
  const head = `<div class="card"><h3>다음 주사</h3><div class="shot"><div class="dday ${b.cls}">${b.txt}</div><div class="info">${b.line}</div></div>
    <div class="muted" style="margin-top:8px">마지막 주사일 + 7일로 계산해요</div></div>
  <div class="card"><h3>🕒 깜빡했을 때 계산</h3>
    <label class="f">원래 맞아야 했던 날</label>
    <input data-k="mi" name="missed" type="date" value="${s.plan ? s.plan.due : today()}">
    <div class="missed-out" style="margin-top:10px;font-size:15px;line-height:1.6"></div>
    <p class="muted" style="margin:10px 0 0">라벨 기준: 놓친 날부터 4일(96시간) 안이면 생각난 즉시 맞고, 4일이 지났으면 건너뛰고 원래 요일에 맞기. 그다음부터는 다시 주 1회.</p></div>`;
  const list = shots.length ? `<ul class="list">${shots.map((x, i) => {
    const gap = shots[i + 1] ? diffDays(x.date, shots[i + 1].date) : null;
    return `<li><span class="d">${fmtDate(x.date)}</span>
      <span class="m"><b>${f1(+x.dose)}</b> mg · ${esc(x.site)}${gap != null ? ` <span class="s">(${gap}일 간격)</span>` : ''}${x.memo ? `<br><span class="s">${esc(x.memo)}</span>` : ''}</span>
      ${mine ? `<button class="x" data-act="del:shots:${x.id}" aria-label="삭제">×</button>` : ''}</li>`;
  }).join('')}</ul>` : '<p class="empty">아직 기록이 없어요</p>';
  return head + form + `<div class="card"><h3>주사 기록 ${shots.length}회</h3>${list}</div>`;
}

/* ---------- 일지 탭 (먹은 것 + 칼로리) ---------- */
function allFoods() {
  const custom = [];
  Object.keys(S.users).forEach(uid => dataOf(uid).foods.forEach(f => custom.push({ id: f.id, uid, name: f.name, unit: f.unit || '1회', kcal: +f.kcal, custom: true })));
  const names = new Set(custom.map(f => f.name));
  return custom.concat(FOODS.filter(([n]) => !names.has(n)).map(([name, unit, kcal]) => ({ name, unit, kcal })));
}
function recentFoods() {
  const seen = new Set(), out = [];
  for (const l of dataOf(myUid()).logs) for (const x of (l.items || [])) {
    if (seen.has(x.name)) continue; seen.add(x.name);
    out.push({ name: x.name, per: Math.round(x.kcal / (x.qty || 1)) });
    if (out.length >= 8) return out;
  }
  return out;
}
const findFood = name => allFoods().find(f => f.name === String(name || '').trim());

function logView(uid, mine) {
  const logs = dataOf(uid).logs;
  const items = S.draft.items;
  const sum = items.reduce((a, x) => a + x.kcal, 0);
  const myFoods = dataOf(myUid()).foods;
  const form = mine ? `<div class="card"><h3>오늘 뭐 먹었어?</h3><form data-form="log">
    <div class="row">
      <input data-k="ld" name="date" type="date" value="${today()}" required>
      <select data-k="lm" name="meal">${MEALS.map(m => `<option ${m === mealNow() ? 'selected' : ''}>${m}</option>`).join('')}</select>
    </div>
    ${recentFoods().length ? `<label class="f">최근 먹은 것 (누르면 바로 추가)</label>
      <div class="chips">${recentFoods().map((x, i) => `<button type="button" class="qchip" data-act="quick:${i}">${esc(x.name)} <span>${comma(x.per)}</span></button>`).join('')}</div>` : ''}
    <label class="f">음식 검색 (입력하면 목록이 떠요)</label>
    <input data-k="lfo" name="food" list="foodlist" placeholder="예: 공기밥, 닭가슴살" autocomplete="off">
    <datalist id="foodlist">${allFoods().map(f => `<option value="${esc(f.name)}">${esc(f.unit)} · ${f.kcal}kcal${f.custom ? ' (내 음식)' : ''}</option>`).join('')}</datalist>
    <div class="row" style="margin-top:8px">
      <div><label class="f" style="margin-top:0">양(배수)</label><input data-k="lq" name="fqty" type="number" step="0.5" min="0.5" inputmode="decimal" value="1"></div>
      <div><label class="f" style="margin-top:0">기준량당 kcal</label><input data-k="lk" name="fkcal" type="number" inputmode="numeric" placeholder="자동/직접"></div>
    </div>
    <div class="muted funit" style="margin-top:6px">음식을 고르면 kcal가 자동으로 들어가요</div>
    <button type="button" class="btn" data-act="additem">+ 음식 추가</button>
    ${items.length ? `<ul class="list" style="margin-top:8px">${items.map((x, i) => `<li><span class="m">${esc(x.name)} <span class="s">×${x.qty}</span></span><b>${comma(x.kcal)}</b><span class="s">kcal</span><button type="button" class="x" data-act="delitem:${i}">×</button></li>`).join('')}</ul>
      <div style="text-align:right;font-weight:800;margin-top:4px">합계 ${comma(sum)} kcal</div>` : ''}
    <label class="f">컨디션(여러 개 선택)</label>
    <div class="chips">${FEELS.map(x => `<label><input data-k="lf:${x}" type="checkbox" name="feel" value="${x}"><span>${x}</span></label>`).join('')}</div>
    <label class="f">메모(선택)</label><input data-k="lme" name="memo" placeholder="예: 반만 먹어도 배부름">
    <button class="btn primary">저장</button></form>
    <p class="muted" style="margin:10px 0 0">기본 목록 칼로리는 일반적인 1회 제공량 기준 대략적인 참고값이에요. 정확한 값은 포장지 영양성분표를 "내 음식"으로 등록해서 쓰세요.</p></div>
  <details class="card" data-k="fdet"><summary style="font-weight:700">⭐ 내 음식 등록 (포장지 칼로리)</summary>
    <form data-form="food" style="margin-top:10px">
      <input data-k="fn" name="name" placeholder="음식 이름 (예: 허닭 소스닭가슴살)" required>
      <div class="row" style="margin-top:8px">
        <input data-k="fu" name="unit" placeholder="기준량 (예: 1팩 100g)">
        <input data-k="fk" name="kcal" type="number" inputmode="numeric" placeholder="kcal" required>
      </div>
      <button class="btn primary">등록</button></form>
    ${myFoods.length ? `<ul class="list" style="margin-top:8px">${myFoods.map(f => `<li><span class="m">${esc(f.name)} <span class="s">${esc(f.unit || '')}</span></span><b>${comma(+f.kcal)}</b><span class="s">kcal</span><button class="x" data-act="del:foods:${f.id}">×</button></li>`).join('')}</ul>` : ''}
  </details>` : '';
  const groups = {};
  logs.forEach(l => (groups[l.date] ??= []).push(l));
  const dates = Object.keys(groups).sort().reverse();
  const list = dates.length ? dates.map(dt => {
    const total = groups[dt].reduce((a, l) => a + (+l.kcal || 0), 0);
    return `<div class="dayh">${fmtDate(dt)}${total ? ` <span style="float:right">${comma(total)} kcal</span>` : ''}</div><ul class="list">${groups[dt]
    .sort((a, b) => MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal) || (a.createdAt || 0) - (b.createdAt || 0))
    .map(l => `<li><span class="m"><span class="tag meal">${esc(l.meal)}</span>${l.kcal != null ? ` <b style="font-size:15px">${comma(+l.kcal)}kcal</b>` : ''}
      ${(l.items || []).length ? `<br><span class="s">${l.items.map(x => `${esc(x.name)}${x.qty != 1 ? ' ×' + x.qty : ''} ${comma(x.kcal)}`).join(' · ')}</span>` : ''}
      ${l.text ? `<br>${esc(l.text)}` : ''}
      ${(l.feels || []).length ? `<br>${l.feels.map(f => `<span class="tag">${esc(f)}</span>`).join('')}` : ''}
      ${l.memo ? `<br><span class="s">${esc(l.memo)}</span>` : ''}</span>
      ${mine ? `<button class="x" data-act="del:logs:${l.id}" aria-label="삭제">×</button>` : ''}</li>`).join('')}</ul>`;
  }).join('') : '<p class="empty">아직 기록이 없어요</p>';
  return form + `<div class="card"><h3>일지</h3>${list}</div>`;
}

/* ---------- 설정 탭 ---------- */
function settingsView() {
  const p = S.users[myUid()];
  return `<form data-form="profile" class="card"><h3>내 정보</h3>${profileFields(p)}<button class="btn primary">저장</button></form>
  <div class="card"><h3>계정</h3>
    <div style="font-size:15px">${esc(S.user.email)}</div>
    <div class="muted" style="margin-top:4px">${api.demo ? '데모 모드 — 이 기기에만 저장' : '연결됨 — 둘이 실시간 공유 중'}</div>
    <button class="btn ghost" data-act="logout">로그아웃</button></div>`;
}

/* ---------- 저장 처리 ---------- */
function readProfile(fd) {
  const p = {
    name: String(fd.get('name') || '').trim(),
    startWeight: num(fd.get('startWeight')),
    goalWeight: num(fd.get('goalWeight')),
    height: num(fd.get('height')) || null,
    startDate: fd.get('startDate') || today(),
    dose: num(fd.get('dose')) ?? 0,
    bmr: num(fd.get('bmr')) || null,
    activity: num(fd.get('activity')) || 1.2,
  };
  if (!p.name) return toast('이름을 넣어 주세요'), null;
  if (!okKg(p.startWeight) || !okKg(p.goalWeight)) return toast('체중을 확인해 주세요'), null;
  return p;
}
const okKg = v => v != null && v >= 20 && v <= 300;

const H = {
  async login(fd) { await api.login(String(fd.get('email') || '').trim(), fd.get('pw')); },
  async setup(fd) {
    const p = readProfile(fd); if (!p) return;
    const uid = myUid();
    fresh();
    await api.saveProfile(uid, { ...p, email: S.user.email, createdAt: Date.now() });
    if (!dataOf(uid).weights.length) await api.add(uid, 'weights', { date: p.startDate, kg: p.startWeight });
    toast('시작! 화이팅 💪');
  },
  async profile(fd) {
    const p = readProfile(fd); if (!p) return;
    await api.saveProfile(myUid(), p);
    toast('저장했어요');
  },
  async weight(fd, f) {
    const date = fd.get('date'), kg = num(fd.get('kg')), waist = num(fd.get('waist'));
    if (!date || !okKg(kg)) return toast('체중을 확인해 주세요');
    f.reset(); fresh();
    const data = { kg }; if (waist && waist > 30 && waist < 200) data.waist = waist;
    const ex = dataOf(myUid()).weights.find(w => w.date === date);
    if (ex) await api.update(myUid(), 'weights', ex.id, data);
    else await api.add(myUid(), 'weights', { date, ...data });
    toast(`${fmtDate(date)} ${f1(kg)}kg 저장`);
  },
  async shot(fd, f) {
    const date = fd.get('date'), dose = num(fd.get('dose')), site = fd.get('site') || '', memo = String(fd.get('memo') || '').trim();
    if (!date || !dose) return toast('날짜와 용량을 확인해 주세요');
    f.reset(); fresh();
    await api.add(myUid(), 'shots', { date, dose, site, memo });
    if (+S.users[myUid()].dose !== dose) await api.saveProfile(myUid(), { dose });
    toast(`주사 기록 완료 · 다음은 ${fmtDate(addDays(date, 7))}`);
  },
  async log(fd, f) {
    const date = fd.get('date'), meal = fd.get('meal'),
      feels = fd.getAll('feel'), memo = String(fd.get('memo') || '').trim();
    // 추가 안 누르고 입력만 해 둔 음식도 같이 저장
    const pending = String(fd.get('food') || '').trim();
    if (pending) { if (!addPending(f)) return; }
    const items = S.draft.items.slice();
    if (!items.length && !feels.length && !memo) return toast('음식이나 컨디션을 넣어 주세요');
    const data = { date, meal, items, feels, memo, text: '' };
    if (items.length) data.kcal = items.reduce((a, x) => a + x.kcal, 0);
    S.draft.items = [];
    f.reset(); fresh();
    await api.add(myUid(), 'logs', data);
    toast(items.length ? `저장 · ${comma(data.kcal)}kcal` : '일지 저장');
  },
  async food(fd, f) {
    const name = String(fd.get('name') || '').trim(), unit = String(fd.get('unit') || '').trim(), kcal = num(fd.get('kcal'));
    if (!name || kcal == null || kcal < 0) return toast('이름과 kcal를 확인해 주세요');
    f.reset();
    const ex = dataOf(myUid()).foods.find(x => x.name === name);
    if (ex) await api.update(myUid(), 'foods', ex.id, { unit, kcal });
    else await api.add(myUid(), 'foods', { name, unit, kcal });
    toast(`"${name}" 등록 · 일지 음식 목록에 떠요`);
  },
};

app.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, k = f.dataset.form;
  if (!H[k]) return;
  const btn = f.querySelector('button'); if (btn) btn.disabled = true;
  try { await H[k](new FormData(f), f); }
  catch (er) { console.error(er); toast(errMsg(er)); }
  finally { if (btn && btn.isConnected) btn.disabled = false; }
});

// 음식 입력칸 → 추가 목록으로
function addPending(f) {
  const name = f.food.value.trim(), qty = num(f.fqty.value) || 1, per = num(f.fkcal.value);
  if (!name) { toast('음식 이름을 넣어 주세요'); return false; }
  if (per == null || per < 0) { toast('kcal를 넣어 주세요 (목록에 없는 음식은 직접 입력)'); return false; }
  S.draft.items.push({ name, qty, kcal: Math.round(per * qty) });
  f.food.value = ''; f.fqty.value = '1'; f.fkcal.value = '';
  return true;
}

// 깜빡했을 때 계산 결과
function updateMissed(el) {
  const out = el.parentElement.querySelector('.missed-out');
  if (!out || !el.value) return;
  const pl = shotPlan(el.value);
  out.innerHTML = pl.state === 'ok'
    ? (pl.dd === 0 ? '✅ 오늘이 예정일이에요. <b>오늘 맞으면 돼요.</b>' : `✅ 아직 예정일 전이에요. <b>${fmtDate(pl.due)}</b>에 맞으면 돼요.`)
    : pl.state === 'late'
      ? `⚠️ ${pl.late}일 늦었어요 (4일 이내). <b>지금 바로 맞으면 돼요.</b><br>맞을 수 있는 마지막 날: <b>${fmtDate(pl.deadline)}</b>`
      : `⛔ ${pl.late}일 지나서 4일을 넘었어요. <b>이번 회차는 건너뛰고</b><br>다음 예정일 <b>${fmtDate(pl.next)}</b>에 맞기 (한 번에 두 번 맞지 않기)`;
}

app.addEventListener('input', e => {
  const el = e.target;
  if (el.name === 'missed') updateMissed(el);
  if (el.name === 'food') {
    const f = findFood(el.value), hint = el.form.querySelector('.funit');
    if (f) { el.form.fkcal.value = f.kcal; hint.textContent = `${f.unit} 기준 ${f.kcal}kcal${f.custom ? ' (내 음식)' : ' (참고값)'}`; }
    else hint.textContent = '목록에 없으면 kcal를 직접 넣어 주세요';
  }
});

app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const [act, a1, a2] = b.dataset.act.split(':');
  if (act === 'additem') { if (addPending(b.closest('form'))) { S.noKeepUntil = 0; render(); } return; }
  if (act === 'quick') { const x = recentFoods()[+a1]; if (x) { S.draft.items.push({ name: x.name, qty: 1, kcal: x.per }); S.noKeepUntil = 0; render(); toast(`${x.name} 추가`); } return; }
  if (act === 'water') {
    const n = Math.max(0, waterOf(myUid(), today()) + +a1);
    try { await api.set(myUid(), 'water', today(), { date: today(), cups: n }); } catch (er) { toast(errMsg(er)); }
    return;
  }
  if (act === 'report') { const ok = await copyText(weeklyReport(a1)); toast(ok ? '주간 리포트를 복사했어요' : '복사가 안 됐어요'); return; }
  if (act === 'delitem') { S.draft.items.splice(+a1, 1); S.noKeepUntil = 0; render(); return; }
  if (act === 'tab') { S.tab = a1; fresh(50); render(); scrollTo(0, 0); }
  else if (act === 'view') { S.view = a1; if (S.tab === 'settings') S.tab = 'home'; fresh(50); render(); }
  else if (act === 'del') {
    if (!confirm('이 기록을 지울까요?')) return;
    try { await api.remove(myUid(), a1, a2); toast('지웠어요'); } catch (er) { toast(errMsg(er)); }
  }
  else if (act === 'logout') { if (confirm('로그아웃할까요?')) api.logout(); }
});

/* ---------- 알림 ---------- */
let tt;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2400);
}
function errMsg(e) {
  const c = e?.code || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(c)) return '이메일이나 비밀번호가 맞지 않아요';
  if (/permission-denied/.test(c)) return '권한 없음 — Firestore 규칙에 다이어트 블록을 넣었는지 확인해 주세요';
  if (/too-many-requests/.test(c)) return '시도가 너무 많아요. 잠시 후 다시 해 주세요';
  if (/unavailable|network/.test(c)) return '인터넷 연결을 확인해 주세요';
  return '오류: ' + (e?.message || e);
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
