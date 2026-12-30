/* GD 業務總入口 前端 v1.11.3
 * 安全重點：
 * - 登入憑證只存在 sessionStorage（關掉分頁就消失），不存任何業務資料到瀏覽器。
 * - 所有畫面文字用 textContent 放入，不用 innerHTML，避免被插入惡意程式。
 * - 連結只接受 https。
 */
(function () {
  const FRONT_VER = 'v1.18.1';   // 前端版本：跟後端不一樣就提醒
  'use strict';

  const CFG = window.GD_CONFIG || {};
  const TOK_KEY = 'gd_portal_tok';
  const $ = (id) => document.getElementById(id);

  let token = null;
  let D = null;            // bootstrap 回來的資料
  let prefs = { hidden: {}, collapsed: { mywork: true }, order: [], openMode: 'remember', names: {} };
  const titleOf = (s) => (prefs.names && prefs.names[s.id]) || s.title;
  let lastActive = Date.now();
  let saveTimer = null;

  /* ---------- 小工具 ---------- */

  function el(tag, attrs, kids) {
    const n = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach((k) => {
        const v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = v;
        else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
        else n.setAttribute(k, v === true ? '' : String(v));
      });
    }
    (kids || []).forEach((c) => { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  const safeUrl = (u) => (/^https:\/\//i.test(u || '') ? u : '');
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3000);
  }
  function linkOrSpan(url, cls, kids) {
    const u = safeUrl(url);
    return u ? el('a', { class: cls, href: u, target: '_blank', rel: 'noopener noreferrer' }, kids)
             : el('div', { class: cls + ' disabled', 'aria-disabled': 'true' }, kids);
  }

  /* ---------- 登入 ---------- */

  function tokenExp(t) {
    try {
      const p = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return (p.exp || 0) * 1000;
    } catch (e) { return 0; }
  }

  function showLogin(msg) {
    $('app').hidden = true; $('drawer').hidden = true; $('login').hidden = false;
    loadPublicSite();
    $('login-msg').textContent = msg || '';
    if (window.google && google.accounts) {
      google.accounts.id.renderButton($('gsi-btn'), { theme: 'outline', size: 'large', text: 'signin_with', locale: 'zh-TW' });
      google.accounts.id.prompt();
    }
  }

  /* ---------- 還沒加入的帳號：送加入申請、看審核狀態 ---------- */
  function showJoin(j, err) {
    $('app').hidden = true; $('drawer').hidden = true; $('login').hidden = false;
    $('login-msg').textContent = '';
    let box = $('join-box');
    if (!box) { box = el('div', { id: 'join-box', class: 'join-box' }); $('login-msg').after(box); }
    box.textContent = '';
    $('gsi-btn').hidden = true;
    const other = el('button', { class: 'btn btn-ghost', text: '換一個 Google 帳號登入', onclick: () => { box.textContent = ''; $('gsi-btn').hidden = false; logout(''); } });
    if (j.status === 'pending') {
      box.appendChild(el('p', { class: 'ok-msg', text: '已送出加入申請（' + j.at + '）' }));
      box.appendChild(el('p', { class: 'muted small', text: j.email + ' 正在等管理員審核。核准後會寄 Email 通知你，到時回到這頁按「重新檢查」就能使用。' }));
      box.appendChild(el('div', { class: 'join-act' }, [el('button', { class: 'btn btn-primary', text: '重新檢查', onclick: () => { box.textContent = ''; $('gsi-btn').hidden = false; load(); } }), other]));
      return;
    }
    box.appendChild(el('p', { text: j.email + ' 還沒加入總入口。' }));
    if (j.status === 'rejected') box.appendChild(el('p', { class: 'warn small', text: '上次的申請沒有通過' + (j.reason ? '：' + j.reason : '') + '。需要的話可以再送一次。' }));
    box.appendChild(el('p', { class: 'muted small', text: '填好下面資料送出申請，管理員核准後就能使用。' }));
    const name = el('input', { id: 'jn-name', maxlength: '40', autocomplete: 'name', placeholder: '例如 王小明' });
    name.value = j.name || '';
    const note = el('input', { id: 'jn-note', maxlength: '200', placeholder: '例如 業務部，負責北區經銷' });
    const send = el('button', { class: 'btn btn-primary big', text: '送出加入申請' });
    send.addEventListener('click', async () => {
      if (!name.value.trim()) { toast('請填姓名'); name.focus(); return; }
      send.disabled = true;
      try { const r = await api('join.request', { name: name.value.trim(), note: note.value.trim() }); showJoin(r); }
      catch (e) { if (e.message !== 'join') toast(e.message); send.disabled = false; }
    });
    box.appendChild(el('div', { class: 'field' }, [el('label', { for: 'jn-name', text: '姓名 *' }), name]));
    box.appendChild(el('div', { class: 'field' }, [el('label', { for: 'jn-note', text: '部門／職稱／誰請你申請的' }), note]));
    box.appendChild(send);
    box.appendChild(other);
    if (err && !/還沒加入/.test(err)) box.appendChild(el('p', { class: 'warn small', role: 'alert', text: err }));
  }

  function onCredential(resp) {
    token = resp.credential;
    sessionStorage.setItem(TOK_KEY, token);
    if (!D) load();               // 已經在畫面中時只換新憑證，不重新載入
    else { hideRelogin(); renewCbs.slice().forEach((f) => { try { f(); } catch (e) { /* 一個失敗不影響其他 */ } }); }
  }

  /* ---------- 登入過期但畫面上有不能丟的工作（例如到貨掃描）：不跳回登入頁，在原畫面重新登入 ---------- */
  const holders = [], renewCbs = [];
  const holding = () => holders.some((f) => { try { return !!f(); } catch (e) { return false; } });
  function needRelogin() {
    let bar = $('relogin-bar');
    if (!bar) {
      const gb = el('div', { class: 'relogin-gsi' });
      bar = el('div', { id: 'relogin-bar', class: 'relogin-bar', role: 'alert' }, [
        el('div', { class: 'relogin-t' }, [el('b', { text: '登入過期了' }), el('span', { class: 'small', id: 'relogin-sub', text: '剛剛做的先存在這台裝置，重新登入後會自動補傳，不會掉' })]),
        gb]);
      document.body.appendChild(bar);
      bar._gb = gb;
    }
    bar.hidden = false;
    const sub = $('relogin-sub'); const n = holders.map((f) => f.count ? f.count() : 0).reduce((a, b) => a + b, 0);
    if (sub && n) sub.textContent = n + ' 筆先存在這台裝置，重新登入後會自動補傳，不會掉';
    if (window.google && google.accounts) {
      bar._gb.textContent = '';
      google.accounts.id.renderButton(bar._gb, { theme: 'filled_black', size: 'medium', text: 'signin', locale: 'zh-TW' });
      google.accounts.id.prompt();
    }
  }
  function hideRelogin() { const b = $('relogin-bar'); if (b) b.hidden = true; }
  /** 剩不到 ms 毫秒就先請 Google 換新憑證（不擋畫面） */
  function ensureFresh(ms) { if (token && tokenExp(token) - Date.now() < ms && window.google && google.accounts) google.accounts.id.prompt(); }
  const tokenLeft = () => (token ? tokenExp(token) - Date.now() : 0);

  function initGsi() {
    if (!window.google || !google.accounts) { setTimeout(initGsi, 200); return; }
    google.accounts.id.initialize({ client_id: CFG.CLIENT_ID, callback: onCredential, auto_select: true, cancel_on_tap_outside: false });
    const saved = sessionStorage.getItem(TOK_KEY);
    if (saved && tokenExp(saved) > Date.now() + 60000) { token = saved; load(); }
    else showLogin();
  }

  function logout(msg) {
    const jb = $('join-box'); if (jb) jb.textContent = ''; $('gsi-btn').hidden = false;
    token = null; D = null; stockLoading = null; P = null;
    sessionStorage.removeItem(TOK_KEY);
    try { localStorage.removeItem(SNAP_KEY); } catch (e) {}
    $('sections').textContent = ''; $('search-results').textContent = '';
    if (window.google && google.accounts) google.accounts.id.disableAutoSelect();
    showLogin(msg);
  }

  /* ---------- API ---------- */

  /* ---------- 讀取中：畫面中央的圓形進度條（顏色跟網站主色） ----------
   * 後端是一次回傳，沒辦法回報真正的百分比：先慢慢往上估（越接近 90% 越慢），資料回來才跳到 100%。
   * 0.3 秒內就完成的不顯示，免得一直閃；背景自動更新的（通知、偏好、打字搜尋）不顯示。 */
  const LOAD_SILENT = /^(notify\.list|notify\.read|store\.get|store\.set|savePrefs|customerSearch)$/;
  const LOAD_TITLE = {
    bootstrap: '載入首頁', 'stock.get': '讀取庫存表', 'stock.level': '讀取庫存水位', 'price.list': '讀取價格表', 'eol.list': '讀取停產清單',
    'orders.init': '讀取訂貨資料', 'orders.list': '讀取訂貨申請', 'orders.create': '送出訂貨申請', 'orders.update': '更新訂貨狀態',
    'orders.export': '匯出 Excel', 'samples.list': '讀取樣品', 'recv.list': '讀取到貨單', 'docs.list': '讀取文件', 'docs.get': '讀取文件', 'docs.file': '下載文件', 'docs.upload': '上傳檔案', 'docs.save': '儲存文件', 'recv.get': '讀取到貨單', 'recv.create': '建立到貨單', 'recv.finish': '完成入庫', 'recv.mail': '寄信中', 'recv.find': '查序號', 'samples.lend': '登記借出', 'samples.returnSid': '登記歸還', 'samples.import': '匯入樣品清單', 'samples.export': '匯出 Excel', 'samples.apply': '送出借用申請', 'admin.list': '讀取帳號與權限', 'admin.site': '讀取網站外觀', 'admin.siteSave': '儲存網站外觀',
    'stock.cfgSave': '儲存水位設定', 'stock.whSave': '儲存倉庫設定', 'stock.salesUpload': '上傳業績表'
  };
  const LOAD_STEPS = {
    'stock.level': [[0, '連線中…'], [15, '讀取業績表'], [45, '讀取庫存表'], [75, '計算水位']],
    bootstrap: [[0, '連線中…'], [20, '確認帳號權限'], [45, '讀取首頁資料'], [80, '整理畫面']],
    'stock.get': [[0, '連線中…'], [25, '讀取今天的庫存表'], [80, '整理畫面']]
  };
  const LOAD_TAU = { 'stock.level': 4500, bootstrap: 3000, 'stock.get': 3000, 'price.list': 2500, 'orders.export': 3000, 'stock.salesUpload': 5000 };
  const LD = { jobs: [], el: null, timer: 0, tick: 0, hideT: 0 };
  function loadEl() {
    if (LD.el) return LD.el;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 104 104'); svg.setAttribute('width', '104'); svg.setAttribute('height', '104'); svg.setAttribute('aria-hidden', 'true');
    const c1 = document.createElementNS(NS, 'circle'), c2 = document.createElementNS(NS, 'circle');
    [c1, c2].forEach((c) => { c.setAttribute('cx', '52'); c.setAttribute('cy', '52'); c.setAttribute('r', '44'); c.setAttribute('fill', 'none'); c.setAttribute('stroke-width', '9'); });
    c1.setAttribute('class', 'ld-track'); c2.setAttribute('class', 'ld-arc'); c2.setAttribute('stroke-linecap', 'round');
    c2.setAttribute('stroke-dasharray', '276.5'); c2.setAttribute('stroke-dashoffset', '276.5');
    svg.appendChild(c1); svg.appendChild(c2);
    const pct = el('div', { class: 'ld-pct', text: '0%' }), t1 = el('div', { class: 'ld-t1' }), t2 = el('div', { class: 'ld-t2' });
    const box = el('div', { class: 'ld-box', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, [el('div', { class: 'ld-ring' }, [svg, pct]), t1, t2]);
    const ov = el('div', { class: 'ld-ov', hidden: true }, [box]);
    document.body.appendChild(ov);
    LD.el = { ov: ov, box: box, arc: c2, pct: pct, t1: t1, t2: t2 };
    return LD.el;
  }
  function loadPaint(p, job) {
    const E = loadEl();
    E.arc.style.strokeDashoffset = String(276.5 * (1 - p / 100));
    E.pct.textContent = Math.round(p) + '%';
    E.box.setAttribute('aria-valuenow', String(Math.round(p)));
    const title = LOAD_TITLE[job.action] || (/save|Save|create|update|cancel|del|Del|approve|reject|upload|reply|qty|add/.test(job.action) ? '儲存中' : '讀取中');
    E.t1.textContent = title; E.box.setAttribute('aria-label', title);
    const steps = LOAD_STEPS[job.action] || (title === '儲存中' || /^(送出|更新|儲存|上傳)/.test(title) ? [[0, '處理中…'], [70, '快好了']] : [[0, '連線中…'], [20, '讀取資料'], [80, '整理畫面']]);
    let sub = steps[0][1]; steps.forEach((x) => { if (p >= x[0]) sub = x[1]; });
    E.t2.textContent = p >= 100 ? '完成' : sub;
  }
  function loadLoop() {
    if (!LD.jobs.length) return;
    const job = LD.jobs[LD.jobs.length - 1];
    const tau = LOAD_TAU[job.action] || 1500;
    const p = Math.max(job.p || 0, 92 * (1 - Math.exp(-(Date.now() - job.t0) / tau)));
    job.p = p; loadPaint(p, job);
  }
  function loadStart(action) {
    const job = { action: action, t0: Date.now(), p: 0 };
    LD.jobs.push(job);
    clearTimeout(LD.hideT);
    if (!LD.timer && (!LD.el || LD.el.ov.hidden)) {
      LD.timer = setTimeout(() => {
        LD.timer = 0;
        if (!LD.jobs.length) return;
        const E = loadEl(); E.ov.hidden = false; E.ov.classList.remove('out');
        loadLoop(); clearInterval(LD.tick); LD.tick = setInterval(loadLoop, 100);
      }, 300);
    }
    return job;
  }
  function loadEnd(job, ok) {
    const last = LD.jobs[LD.jobs.length - 1] === job;
    LD.jobs = LD.jobs.filter((j) => j !== job);
    if (LD.jobs.length) return;
    clearTimeout(LD.timer); LD.timer = 0; clearInterval(LD.tick); LD.tick = 0;
    if (!LD.el || LD.el.ov.hidden) return;
    if (ok && last) loadPaint(100, job);
    LD.hideT = setTimeout(() => { LD.el.ov.classList.add('out'); LD.hideT = setTimeout(() => { LD.el.ov.hidden = true; LD.el.ov.classList.remove('out'); }, 300); }, ok ? 350 : 0);
  }

  /** 背景已經在讀（例如打字搜尋時先讀了），之後使用者真的在等它：補顯示進度條 */
  function follow(pr, action, silent) {
    if (silent || !pr) return pr;
    const j = loadStart(action);
    pr.then(() => loadEnd(j, true), () => loadEnd(j, false));
    return pr;
  }

  /* ---------- 用別人的身分預覽（管理員；唯讀，30 分鐘）---------- */
  const VA_KEY = 'gd_viewas';
  const VIEW_AS_OK = /^(bootstrap|customerSearch|docs\.(list|get|file)|eol\.(list|stock)|join\.list|notify\.list|orders\.(init|list|models|eol)|price\.(list|why)|recv\.(list|get|find)|samples\.(list|history)|stock\.(get|level))$/;   // 跟後端一樣
  const VA_QUIET = /^(savePrefs|store\.(get|set)|notify\.read|docs\.progress)$/;   // 背景自動做的：預覽時直接略過，不跳錯誤
  function viewAs() {
    try { const v = JSON.parse(sessionStorage.getItem(VA_KEY) || 'null'); if (v && v.email && v.until > Date.now()) return v; if (v) sessionStorage.removeItem(VA_KEY); } catch (e) { /* 沒有 */ }
    return null;
  }
  function startViewAs(u) {
    sessionStorage.setItem(VA_KEY, JSON.stringify({ email: u.email, name: u.name || u.email, role: u.role || '', until: Date.now() + 30 * 60e3 }));
    try { localStorage.removeItem(SNAP_KEY); } catch (e) { /* 沒有 */ }
    location.hash = ''; location.reload();
  }
  function endViewAs() {
    sessionStorage.removeItem(VA_KEY);
    try { localStorage.removeItem(SNAP_KEY); } catch (e) { /* 沒有 */ }
    location.hash = '#admin'; location.reload();
  }
  function viewAsBar() {
    const v = viewAs();
    let bar = $('va-bar');
    if (!v) { if (bar) bar.remove(); document.body.classList.remove('va-on'); return; }
    if (!bar) {
      bar = el('div', { id: 'va-bar', class: 'va-bar', role: 'status' }, [el('span', { class: 'va-t' }), el('button', { class: 'va-end', text: '結束預覽', onclick: endViewAs })]);
      document.body.prepend(bar); document.body.classList.add('va-on');
    }
    const left = Math.max(0, Math.ceil((v.until - Date.now()) / 60e3));
    bar.firstChild.textContent = '👁 預覽中：' + v.name + (v.role ? '（' + v.role + '）' : '') + '・唯讀・剩 ' + left + ' 分鐘';
  }
  setInterval(() => { if (sessionStorage.getItem(VA_KEY) && !viewAs()) { toast('預覽時間到了'); endViewAs(); } else viewAsBar(); }, 30e3);

  async function api(action, data, opts) {
    const va = viewAs();
    if (va && !VIEW_AS_OK.test(action)) {
      if (VA_QUIET.test(action)) return null;
      throw new Error('預覽模式是唯讀，不能做這個動作（按上方「結束預覽」回到自己的帳號）');
    }
    if (!token || tokenExp(token) < Date.now() + 30000) {
      if (token && holding()) { needRelogin(); const er = new Error('登入過期，請按上方的 Google 按鈕重新登入'); er.relogin = true; throw er; }
      logout('登入已過期，請重新登入'); throw new Error('expired');
    }
    const job = (opts && opts.silent) || LOAD_SILENT.test(action) ? null : loadStart(action);
    let ok = false;
    try {
      const r = await apiCall(action, data);
      ok = true;
      return r;
    } finally { if (job) loadEnd(job, ok); }
  }
  async function apiCall(action, data) {
    const res = await fetch(CFG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ token: token, action: action, data: data || null }, viewAs() ? { viewAs: viewAs().email } : {})),
      credentials: 'omit',
      referrerPolicy: 'no-referrer'
    });
    const json = await res.json();
    if (!json.ok) {
      if (json.viewAsEnd) { toast(json.error); endViewAs(); throw new Error(json.error); }
      if (json.join) { showJoin(json.join, json.error); throw new Error('join'); }
      if (json.relogin) {
        if (token && holding() && tokenExp(token) < Date.now() + 120000) { needRelogin(); const er = new Error('登入過期，請按上方的 Google 按鈕重新登入'); er.relogin = true; throw er; }
        logout('這個帳號沒有使用權限，或登入已過期');
      }
      throw new Error(json.error || '錯誤');
    }
    return json.data;
  }

  /* 首頁快照：上次的首頁先顯示，背景再換成最新資料。
   * 只存不敏感的內容（區塊、工具、文件名稱、數字），不存庫存／客戶／價格；登出就刪除。 */
  const SNAP_KEY = 'gd_portal_snap';
  function tokenEmail(t) {
    try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || ''; } catch (e) { return ''; }
  }
  function saveSnap(d) {
    if (viewAs()) return;   // 預覽別人時不存快照（不然結束後會先看到別人的首頁）
    try {
      const copy = Object.assign({}, d, { stock: d.stock ? { lazy: true } : null, timing: null, roundTrip: null, canCustomer: false });
      localStorage.setItem(SNAP_KEY, JSON.stringify({ email: tokenEmail(token), at: Date.now(), d: copy }));
    } catch (e) { /* 存不了就算了 */ }
  }
  function readSnap() {
    try {
      const x = JSON.parse(localStorage.getItem(SNAP_KEY) || 'null');
      if (!x || !x.email || x.email !== tokenEmail(token) || Date.now() - x.at > 7 * 864e5) return null;
      return x.d;
    } catch (e) { return null; }
  }
  /** 左上角名稱、副標、Logo（管理者在「帳號與權限 → 網站外觀」改）。登入前用上次存的，登入後用最新的。 */
  const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
  /** 整個網頁的配色：沒設定的顏色用 style.css 的預設 */
  const THEME_VARS = { primary: '--primary', onPrimary: '--on-primary', ink: '--ink', muted: '--muted', bg: '--bg', card: '--card', link: '--blue', line: '--line' };
  function applyTheme(t) {
    const ok = {};
    Object.keys(THEME_VARS).forEach((k) => {
      const v = t && /^#[0-9a-fA-F]{6}$/.test(t[k] || '') ? t[k] : '';
      if (v) { document.documentElement.style.setProperty(THEME_VARS[k], v); ok[k] = v; }
      else document.documentElement.style.removeProperty(THEME_VARS[k]);
    });
    return ok;
  }
  function applySite(s) {
    s = s || {};
    const name = String(s.name || 'GD audio').slice(0, 30), sub = String(s.sub || '業務總入口').slice(0, 40);
    const logo = LOGO_RE.test(s.logo || '') ? s.logo : '';
    document.querySelectorAll('.logo').forEach((l) => {
      const mark = l.querySelector('.logo-mark'), b = l.querySelector('.logo-text b'), sm = l.querySelector('.logo-text small');
      if (mark) {
        mark.textContent = '';
        mark.classList.toggle('img', !!logo);
        if (logo) mark.appendChild(el('img', { src: logo, alt: '' }));
        else mark.textContent = (name.match(/[A-Za-z0-9]+|[^\sA-Za-z0-9]/g) || ['GD'])[0].slice(0, 2).toUpperCase();
      }
      if (b) b.textContent = name;
      if (sm) sm.textContent = sub;
    });
    document.title = name + ' ' + sub;
    const theme = applyTheme(s.theme);
    // 登入畫面：首頁資料不帶大圖（省流量），沒帶到就沿用上次的
    let prev = {}; try { prev = JSON.parse(localStorage.getItem('gd_site') || '{}') || {}; } catch (e) { prev = {}; }
    const has = (k) => Object.prototype.hasOwnProperty.call(s, k);
    const limg = has('loginImg') ? (LOGIN_IMG_RE.test(s.loginImg || '') ? s.loginImg : '') : (LOGIN_IMG_RE.test(prev.loginImg || '') ? prev.loginImg : '');
    const ltext = String((has('loginText') ? s.loginText : prev.loginText) || '').slice(0, 60);
    const lbg = /^#[0-9a-fA-F]{6}$/.test((has('loginBg') ? s.loginBg : prev.loginBg) || '') ? (has('loginBg') ? s.loginBg : prev.loginBg) : '';
    applyLogin(limg, ltext, lbg);
    const ls = applyLogoStyle(has('logoStyle') ? s.logoStyle : prev.logoStyle);
    try { localStorage.setItem('gd_site', JSON.stringify({ name: name, sub: sub, logo: logo, theme: theme, loginImg: limg, loginText: ltext, loginBg: lbg, logoStyle: ls })); } catch (e) { /* 存不了就算了 */ }
  }
  /** Logo 高度（頂端列、登入畫面）、Logo 已含品牌字就藏文字 */
  function applyLogoStyle(c, node) {
    c = c || {};
    const n = (v, lo, hi, d) => { v = Math.round(Number(v)); return isFinite(v) && v >= lo && v <= hi ? v : d; };
    const st = { h: n(c.h, 28, 64, 40), lh: n(c.lh, 40, 140, 72), hideText: c.hideText === true };
    const t = node || document.documentElement;
    t.style.setProperty('--logo-h', st.h + 'px');
    t.style.setProperty('--login-logo-h', st.lh + 'px');
    t.classList.toggle('logo-only', st.hideText);
    return st;
  }
  /** 品牌風格的顏色 → CSS 變數；重點色上的字自動選黑或白（看得清楚） */
  function applyBt(node, t) {
    if (!node || !t) return;
    const lum = (h) => { const n = parseInt(h.slice(1), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    node.style.setProperty('--bt-dark', t.dark); node.style.setProperty('--bt-accent', t.accent); node.style.setProperty('--bt-gray', t.gray);
    node.style.setProperty('--bt-on-accent', lum(t.accent) > 0.4 ? '#000000' : '#FFFFFF');
    node.style.setProperty('--bt-on-dark', lum(t.dark) > 0.4 ? '#000000' : '#FFFFFF');
    const nav = /^#[0-9a-fA-F]{6}$/.test(t.nav || '') ? t.nav : t.dark;   // 類別列可以比標題列淺
    node.style.setProperty('--bt-nav', nav);
    node.style.setProperty('--bt-on-nav', lum(nav) > 0.4 ? '#000000' : '#FFFFFF');
    node.style.setProperty('--bt-r', t.square === false ? '10px' : '0px');
  }
  /** 比版本號：v1.11.2 vs v1.11.1 → 1；一樣 0；比較舊 -1 */
  function verCmp(a, b) {
    const x = String(a || '').replace(/^v/, '').split('.').map(Number), y = String(b || '').replace(/^v/, '').split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
    return 0;
  }
  const LOGIN_IMG_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/;
  function applyLogin(img, text, bg) {
    const h = $('login-hero');
    if (h) { if (img) { h.src = img; h.hidden = false; } else { h.removeAttribute('src'); h.hidden = true; } }
    const t = $('login-text'); if (t) t.textContent = text || '請用公司授權的 Google 帳號登入';
    const L = $('login'); if (L) { if (bg) L.style.background = bg; else L.style.removeProperty('background'); }
  }
  /** 登入前先拿網站外觀（名稱、Logo、登入大圖），新裝置第一次打開也看得到 */
  let pubLoaded = false;
  async function loadPublicSite() {
    if (pubLoaded || !CFG || !CFG.API_URL) return;
    pubLoaded = true;
    try {
      const res = await fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'site.public' }), credentials: 'omit', referrerPolicy: 'no-referrer' });
      const j = await res.json();
      if (j && j.ok && j.data && !$('login').hidden) applySite(j.data);
    } catch (e) { pubLoaded = false; /* 讀不到就用上次的或預設 */ }
  }
  function applyD(d, doRoute) {
    D = d;
    if (D.site) applySite(D.site);
    if (D.prefs) prefs = Object.assign(prefs, D.prefs);
    if (prefs.openMode === 'expand') prefs.collapsed = {};
    if (prefs.openMode === 'collapse') { prefs.collapsed = {}; D.sections.forEach((s) => { prefs.collapsed[s.id] = true; }); }
    $('app').hidden = false;
    renderHeader();
    renderSections();
    if (doRoute !== false) route();
    setBell(D.unread || 0);
    stkAlert();
  }

  // 庫存表日期跟今天對不上：首頁頂端跳紅色提醒
  function stkStale() { return !!(D && D.stkCheck && D.stkCheck.stale); }
  // 有加入申請待審核：首頁頂端提醒（只給管理者和指定審核人）
  function joinAlert() {
    let b = $('join-alert');
    if (!b) { b = el('a', { id: 'join-alert', class: 'alert-bar info', href: '#admin/join' }); $('stk-alert').after(b); }
    const n = D && D.me && D.me.canApprove ? D.joinPending || 0 : 0;
    b.hidden = !n;
    b.textContent = n ? '👤 有 ' + n + ' 個加入申請等你審核　→ 前往審核' : '';
  }
  function stkAlert() {
    joinAlert();
    const b = $('stk-alert');
    if (!stkStale()) { b.hidden = true; return; }
    const c = D.stkCheck;
    b.textContent = '';
    b.appendChild(el('b', { text: '⚠ 庫存表還停在 ' + (c.stamp || '（沒有檔案）') }));
    b.appendChild(el('span', { text: '　請放入 ' + c.expected + ' 的庫存表，查價和庫存水位才會是最新的。' }));
    b.hidden = false;
  }

  async function load() {
    $('login').hidden = true;
    const snap = readSnap();
    if (snap) {
      applyD(snap);
      $('hello-sub').textContent += '　·　更新中…';
    } else {
      // 沒有快照：先把畫面框架顯示出來，不要對著空白畫面等
      $('app').hidden = false;
      $('hello-title').textContent = '載入中…';
      $('hello-sub').textContent = '正在準備你的首頁';
      if (!$('sections').childElementCount) $('sections').appendChild(el('div', { class: 'panel skeleton' }, [el('p', { class: 'muted', text: '讀取資料中，第一次登入會比較久…' })]));
    }
    let fresh;
    try {
      const t0 = performance.now();
      fresh = await api('bootstrap', null, { silent: !!snap });   // 已經先顯示上次的首頁：背景更新就不擋畫面
      if (fresh && fresh.timing) fresh.roundTrip = Math.round(performance.now() - t0);
    } catch (e) {
      if (e.message === 'join') return;   // 還沒加入：已經顯示加入申請畫面
      if (!snap) $('sections').textContent = '';
      if ($('login').hidden && !snap) showLogin(e.message === 'expired' ? '' : '無法載入：' + e.message);
      else if (snap) toast('暫時連不上，顯示的是上次的資料');
      return;
    }
    // 庫存如果已經讀過就保留，不用重讀
    if (D && D.stock && !D.stock.lazy && fresh.stock && fresh.stock.lazy) fresh.stock = D.stock;
    // 已經在訂貨或樣品頁就不要重新載入那一頁
    applyD(fresh, !snap || !location.hash.replace('#', ''));
    // 先用快照畫的停產頁：角色變了（例如管理員改成 PM）要重畫，上傳／刪除按鈕才對
    if (snap && /^#eol/.test(location.hash) && ((snap.me || {}).role !== (fresh.me || {}).role)) eolPage($('view-eol'));
    saveSnap(fresh);
  }

  function savePrefs() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      api('savePrefs', prefs).catch(() => toast('設定沒有存成功，稍後再試'));
    }, 800);
  }

  /* ---------- 畫面 ---------- */

  function renderHeader() {
    const h = new Date().getHours();
    const hi = h < 11 ? '早安' : h < 18 ? '午安' : '晚安';
    $('hello-title').textContent = hi + '，' + D.me.name;
    const now = new Date();
    const month = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    const newEol = D.eol.filter((x) => (x.date || '').slice(0, 7) === month).length;
    const today = new Date();
    $('hello-sub').textContent = (today.getMonth() + 1) + ' 月 ' + today.getDate() + ' 日' +
      (newEol ? ' · 本月新增 ' + newEol + ' 項停產' : '');
    $('me-name').textContent = D.me.name;
    $('me-role').textContent = D.me.role;
    $('me-avatar').textContent = (D.me.name || '?').slice(0, 2).toUpperCase();
    const bo = $('btn-order'); if (bo) bo.remove();   // 首頁不放新增訂貨按鈕（從訂貨區塊進去）
    const tk = D.timing ? Object.keys(D.timing) : [];
    // 伺服器的計時是累計的：最後一個數字＝伺服器總共花的時間；總等待＝從送出到收到（含網路和 Apps Script 啟動）
    const srv = tk.length ? D.timing[tk[tk.length - 1]] : 0;
    $('ver').textContent = D.version ? '版本 後端 ' + D.version + '／前端 ' + FRONT_VER + (FRONT_VER !== D.version ? (verCmp(FRONT_VER, D.version) < 0 ? '（不一致：網頁還沒更新，請按 Cmd＋Shift＋R 重新整理）' : '（不一致：後端還沒更新，請重跑一鍵更新，等 1～2 分鐘再重新整理）') : '') + (D.roundTrip ? '｜總等待 ' + (D.roundTrip / 1000).toFixed(1) + ' 秒（讀資料 ' + (srv / 1000).toFixed(1) + ' 秒、網路與 Apps Script ' + (Math.max(0, D.roundTrip - srv) / 1000).toFixed(1) + ' 秒）' : '') +
      (tk.length ? '｜明細（累計）' + tk.map((k) => k + ' ' + D.timing[k] + 'ms').join('、') : '') : '';
    $('foot').textContent = '隱藏的區塊可以在右上角「版面設定」打開';
  }

  function orderedSections() {
    const ids = D.sections.map((s) => s.id);
    const ord = (prefs.order || []).filter((x) => ids.indexOf(x) >= 0);
    ids.forEach((x) => { if (ord.indexOf(x) < 0) ord.push(x); });
    return ord.map((id) => D.sections.find((s) => s.id === id));
  }

  function renderSections() {
    const box = $('sections');
    box.textContent = '';
    orderedSections().forEach((s) => {
      if (prefs.hidden[s.id]) return;
      let body;
      if (s.id === 'core') body = coreBody();
      else if (s.id === 'eol') {
        if (hasSec('core')) return;   // 有核心功能：停產卡片已經在核心功能裡
        body = el('div', { class: 'core-grid' }, [eolCard()]);
      }
      else if (s.id === 'recent') body = recentBody();
      else if (s.id === 'inventory') body = inventoryBody();
      else if (s.id === 'customer') body = customerBody();
      else if (s.id === 'samples') body = samplesBody();
      else if (s.id === 'repair') body = repairBody();
      else if (s.id === 'worklog') body = worklogBody();
      else if (s.id === 'receivables') body = arBody();
      else if (s.id === 'receiving') body = el('div', {}, [
        el('p', { class: 'muted small', text: '公司進貨到了：從訂貨單或 Excel 建到貨單，點型號連續掃序號入庫；完成後訂貨單自動改成已到貨。可以匯出 Excel、寄信，也能查某個序號哪天入庫。' }),
        el('a', { class: 'btn btn-primary', href: '#receiving', text: '開啟到貨入庫' })
      ]);
      else if (s.id === 'stocklevel') body = el('div', {}, [
        el('p', { class: 'muted small', text: '用業績表的月均銷量 × 交期算安全水位，跟今天的庫存表比對，列出低於水位、接近水位的型號。平日傍晚會自動通知。' }),
        el('a', { class: 'btn btn-primary', href: '#stocklevel', text: '開啟庫存水位' })
      ]);
      else if (s.id === 'prices') body = el('div', {}, [
        el('p', { class: 'muted small', text: '打型號就看到建議售價、經銷價、量價' + (D.canSI ? '，以及你的 SI 分層價' : '') + '。上方搜尋框也會一起顯示價格。' }),
        el('a', { class: 'btn btn-primary', href: '#prices', text: '開啟查價' })
      ]);
      else {
        const tools = D.tools.filter((t) => t.section === s.id);
        if (!tools.length) return;            // 這個角色看不到任何工具，整個區塊不顯示
        body = toolsBody(tools);
      }
      box.appendChild(sectionCard(s, body));
    });
  }

  function sectionCard(s, body) {
    const open = !prefs.collapsed[s.id];
    const head = el('button', { class: 'sec-head', 'aria-expanded': String(open), onclick: () => {
      prefs.collapsed[s.id] = !prefs.collapsed[s.id];
      renderSections();
      if (prefs.openMode === 'remember') savePrefs();
    } }, [
      el('span', { class: 'sec-title', text: titleOf(s) }),
      el('span', { class: 'sec-toggle', text: open ? '收合 ▴' : '展開 ▾' })
    ]);
    const card = el('section', { class: 'panel' + ((s.id === 'inventory' || s.id === 'stocklevel') && stkStale() ? ' alert' : '') }, [head]);
    if (open) card.appendChild(el('div', { class: 'sec-body' }, [body]));
    return card;
  }

  function row(left, right, rightCls, url) {
    const kids = [el('span', { text: left }), el('span', { class: 'row-r ' + (rightCls || ''), text: right || '' })];
    if (url && url[0] === '#') return el('a', { class: 'row', href: url, onclick: () => { const b = $('search-results'); if (b) b.hidden = true; } }, kids);   // 總入口裡的頁面：同一個分頁打開
    return url ? el('a', { class: 'row', href: url, target: '_blank', rel: 'noopener noreferrer' }, kids) : el('div', { class: 'row' }, kids);
  }

  const hasSec = (id) => !!(D && D.sections.some((x) => x.id === id));
  /** 首頁的停產資訊卡片 */
  function eolCard() {
    let eolAll = false;
    const eolList = el('div', { class: 'rows' });
    const eolMore = el('button', { class: 'card-link as-btn' });
    function drawEol() {
      eolList.textContent = '';
      D.eol.slice(0, 5).forEach((x) => eolList.appendChild(
        row(x.model + ' → ' + (x.replace || '無直接替代'), eolSub(x), x.lastOrder ? 'warn' : '')));
      const n = D.eolCount || D.eol.length;
      if (!n) eolList.appendChild(el('p', { class: 'muted small', text: '目前沒有停產資料' }));
      eolMore.hidden = !n;
      eolMore.textContent = '完整清單（' + n + '）';
    }
    eolMore.addEventListener('click', () => { location.hash = '#eol'; });
    drawEol();
    return el('article', { class: 'card' }, [
      el('h2', { text: '停產資訊' }),
      el('p', { class: 'muted small', text: '依品牌整理 · 取代型號 · 停產日期' }),
      eolList, eolMore
    ]);
  }

  function coreBody() {
    const grid = el('div', { class: 'core-grid' });

    // 業務訂貨
    const os = D.orders || {};
    const ostat = (n, label, cls) => el('div', { class: 'stat' + (cls && n ? ' ' + cls : '') }, [el('b', { text: String(n || 0) }), el('span', { class: 'muted small', text: label })]);
    grid.appendChild(el('article', { class: 'card' }, [
      el('h2', { text: '業務訂貨' }),
      el('p', { class: 'muted small', text: '向原廠補貨申請 · 追蹤到貨' }),
      os.error ? el('p', { class: 'warn small', text: os.error }) : el('div', { class: 'stats' }, [
        ostat(os.registered, '處理中'), ostat(os.ordered, '已下訂'), ostat(os.soon, '7 天內到台', 'hi'), ostat(os.late, '趕不上需求日', 'bad')
      ].concat(os.canManage ? [ostat(os.toHandle, '待我處理', 'hi'), ostat(os.urgent, '急件', 'bad')] : [])),
      el('div', { class: 'cust-act' }, [
        el('a', { class: 'btn btn-primary', href: '#orders/new', text: '＋ 新增申請' }),
        el('a', { class: 'btn btn-outline', href: os.canManage ? '#orders/manage' : '#orders/mine', text: os.canManage ? '管理' : '我的申請' })
      ])
    ]));

    // 技術文件（含教育訓練）：分類＋品牌篩選；上傳的檔案、文章在網頁裡看（docs.js），外部連結開新分頁
    const brands = Array.from(new Set(D.docs.map((d) => d.brand).filter(Boolean)));
    const DCATS = ['規格書', '說明書', '標案規格', '認證', '教育訓練'];
    const cats = DCATS.concat(Array.from(new Set(D.docs.map((d) => d.cat).filter((c) => c && DCATS.indexOf(c) < 0))));
    let pick = '全部', pickCat = '全部';
    const list = el('div', { class: 'rows' });
    const chips = el('div', { class: 'chips' }), catChips = el('div', { class: 'chips' });
    const canDoc = D.me.role === '管理者' || D.me.role === 'PM';
    const ICON = { article: '文章', file: 'PDF', link: '連結' };
    function drawDocs() {
      chips.textContent = ''; catChips.textContent = '';
      ['全部'].concat(cats).forEach((c) => catChips.appendChild(el('button', { class: 'chip' + (c === pickCat ? ' on' : ''), text: c, onclick: () => { pickCat = c; drawDocs(); } })));
      if (brands.length > 1) ['全部'].concat(brands).forEach((b) => chips.appendChild(el('button', {
        class: 'chip' + (b === pick ? ' on' : ''), text: b === '全部' ? '全部品牌' : b, onclick: () => { pick = b; drawDocs(); } })));
      const docs = D.docs.filter((d) => (pick === '全部' || d.brand === pick) && (pickCat === '全部' || d.cat === pickCat));
      list.textContent = '';
      docs.slice(0, 6).forEach((d) => {
        const href = d.kind === 'link' ? safeUrl(d.url) : '#docs/' + encodeURIComponent(d.id);
        const a = el('a', { class: 'row doc-row', href: href || '#docs' }, [
          el('span', { class: 'doc-ic', text: d.kind === 'file' ? (d.type === '圖片' ? '圖片' : d.pages ? '簡報' : 'PDF') : ICON[d.kind] || '連結' }),
          el('span', { class: 'doc-m' }, [el('span', { text: d.name }), el('small', { class: 'muted', text: [d.cat, d.brand, d.date].filter(Boolean).join('・') })]),
          d.req ? el('span', { class: 'doc-req', text: '必修' }) : null
        ]);
        if (d.kind === 'link') { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
        list.appendChild(a);
      });
      if (!docs.length) list.appendChild(el('p', { class: 'muted small', text: D.docs.length ? '這個分類還沒有文件' : '目前沒有文件' + (canDoc ? '，按「＋ 上傳」新增' : '') }));
    }
    drawDocs();
    grid.appendChild(el('article', { class: 'card' }, [
      el('h2', { text: '技術文件' }),
      el('p', { class: 'muted small', text: '規格書 · 說明書 · 標案規格 · 認證 · 教育訓練' }),
      catChips, chips, list,
      el('div', { class: 'doc-act' }, [
        el('a', { class: 'btn btn-outline', href: '#docs', text: '全部文件（' + D.docs.length + '）' }),
        canDoc ? el('a', { class: 'btn btn-primary', href: '#docs/new', text: '＋ 上傳' }) : null
      ])
    ]));

    // 停產資訊（v1.18.1 起是獨立的「停產清單」權限；有核心功能時放在這裡）
    if (hasSec('eol')) grid.appendChild(eolCard());
    return grid;
  }

  /* ---------- 停產清單（完整）：統計、品牌／產品線／狀態篩選、搜尋、匯出；有庫存權限的人多看到庫存 ---------- */
  const today_ = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  /** 狀態：已停產（日期已過）、即將停產（日期還沒到）、售完即停、原廠清單已移除 */
  function eolState(x) {
    if (/原廠清單已移除/.test(x.status || '')) return { k: 'gone', t: '原廠清單已移除' };
    if (/^\d{4}-\d{2}-\d{2}$/.test(x.date || '')) { const f = x.date.replace(/-0?/g, '/'); return x.date <= today_() ? { k: 'done', t: '已停產 ' + f } : { k: 'soon', t: '即將停產 ' + f }; }
    if (/售完|賣完/.test(x.status || '')) return { k: 'stock', t: '售完即停' };
    return { k: 'other', t: x.status || '停產' };
  }
  const EOL_ST = [['', '全部狀態'], ['done', '已停產'], ['soon', '即將停產'], ['stock', '售完即停'], ['gone', '原廠清單已移除']];
  const mk_ = (v) => String(v || '').replace(/\s+/g, '').toUpperCase();
  /** 取代型號那一格可能是一句話（MX415LPDF/C or /S plus preamp MX400SMP）：挑出像型號的字，點了直接查 */
  /** 原廠寫「(none - …)」「N/A」＝沒有替代 */
  const noRepl = (t) => /^\(?\s*(none|n\/?a|no\s+replacement|無)/i.test(String(t || '').trim());
  function replParts(t) {
    const out = [], re = /[A-Z0-9][A-Z0-9+\-\/=.]*\d[A-Z0-9+\-\/=.]*/gi;
    let last = 0, m;
    const str = String(t || '');
    while ((m = re.exec(str))) {
      if (m.index > last) out.push(str.slice(last, m.index));
      out.push({ model: m[0].replace(/[.,]+$/, '') });
      last = m.index + m[0].length;
    }
    if (last < str.length) out.push(str.slice(last));
    return out;
  }
  /** 停產清單頁（#eol）：儀表板＋清單；管理員可以上傳原廠 Excel、刪除整份 */
  async function eolPage(box) {
    box.textContent = '';
    const isAdm = !!(D && D.me.role === '管理者');
    const head = el('div', { class: 'sv-head' }, [
      el('button', { class: 'btn btn-outline', text: '← 首頁', onclick: () => { location.hash = ''; } }),
      el('h1', { text: '停產清單' })]);
    box.appendChild(head);
    const body = el('div', { class: 'eol-page' }, [el('p', { class: 'muted', text: '讀取停產清單…' })]);
    box.appendChild(body);
    let E;
    try { E = await loadEol(); } catch (e) { body.textContent = ''; body.appendChild(el('p', { class: 'warn', text: '讀取失敗：' + e.message })); return; }
    body.textContent = '';
    const bs = Object.keys(E.brands).sort();
    let brand = bs.indexOf(eolPage.brand) >= 0 ? eolPage.brand : bs.indexOf('Shure') >= 0 ? 'Shure' : bs[0] || 'Shure';
    const selB = el('select', { class: 'eol-brand', 'aria-label': '品牌' }, (bs.length ? bs : [brand]).map((b) => el('option', { value: b, text: b + '（' + (E.brands[b] || 0) + '）' })));
    selB.value = brand;
    selB.addEventListener('change', () => { eolPage.brand = selB.value; eolPage(box); });
    const btnUp = isAdm ? el('button', { class: 'btn eol-b-up', text: '⬆ 上傳原廠 Excel' }) : null;
    const btnEx = el('button', { class: 'btn eol-b-ex', text: '⬇ 匯出 Excel' });
    const btnDel = isAdm && E.brands[brand] ? el('button', { class: 'btn eol-b-del', text: '🗑 刪除整份' }) : null;
    head.appendChild(selB);
    head.appendChild(el('div', { class: 'eol-acts' }, [btnUp, btnEx, btnDel]));
    const srcs = {}; E.rows.filter((x) => x.brand === brand).forEach((x) => { if (x.src) srcs[x.src.trim()] = 1; });
    body.appendChild(el('p', { class: 'muted small eol-src', text: (Object.keys(srcs).length ? '資料來源：' + Object.keys(srcs).slice(0, 4).join('、') + '・' : '') + (isAdm ? '上傳、刪除只有管理員看得到' : '要更新清單請找管理員') }));
    const imp = el('div', { class: 'eol-imp', hidden: true }); body.appendChild(imp);
    const R = E.rows.filter((x) => x.brand === brand);
    if (!R.length) {
      body.appendChild(el('div', { class: 'eol-empty' }, [el('b', { text: brand + ' 目前沒有停產資料' }), el('p', { class: 'muted small', text: isAdm ? '按上面藍色的「上傳原廠 Excel」匯入原廠給的停產清單。' : '請管理員上傳原廠的停產清單。' })]));
    }
    // 庫存（有庫存查詢權限才有）：後端用跟庫存水位一樣的規則算（只算計入的倉、型號寫法寬鬆比對、台灣版對應）
    let stk = null, stkInfo = null;
    const canStock = !!D.stock;
    const skey = (v) => String(v || '').replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/\u3000/g, ' ').trim().toUpperCase().replace(/[\s\-_]+/g, '');
    const loadStk = () => api('eol.stock', null, { silent: true }).then((r) => {
      stk = {}; stkInfo = r;
      (r.rows || []).forEach((x) => { stk[skey(x.model)] = x; });
    });
    const hit = (x) => (stk ? stk[skey(x.model)] || null : null);
    const qtyOf = (x) => (stk ? (hit(x) ? hit(x).qty : 0) : null);
    const F = { st: '', line: '', inv: false };
    const tiles = el('div', { class: 'eol-kpis' });
    const bars = el('div', { class: 'eol-bars' });
    const q = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋型號或說明，例如 MX415、ULX-D', 'aria-label': '搜尋停產型號', maxlength: '60', autocomplete: 'off' });
    const selL = el('select', { 'aria-label': '產品線' }), selS = el('select', { 'aria-label': '狀態' }, EOL_ST.map(([k, t]) => el('option', { value: k, text: t })));
    const listBox = el('div', { class: 'eol-list' });
    if (R.length) {
      body.appendChild(tiles); body.appendChild(bars);
      body.appendChild(el('div', { class: 'eol-filters' }, [q, selL, selS]));
      body.appendChild(listBox);
    }
    const lc = {}; R.forEach((x) => { if (x.line) lc[x.line] = (lc[x.line] || 0) + 1; });
    [['', '全部產品線']].concat(Object.keys(lc).sort().map((l) => [l, l + '（' + lc[l] + '）'])).forEach(([v, t]) => selL.appendChild(el('option', { value: v, text: t })));
    const KP = [['done', '已停產', '日期已過，訂貨頁不顯示'], ['soon', '即將停產', '還能訂，注意日期'], ['stock', '售完即停', '原廠賣完就沒有'], ['inv', '停產但有庫存', '可以安排出清']];
    let allBars = false;
    const filtered = (skipLine) => {
      let L = R;
      if (!skipLine && F.line) L = L.filter((x) => x.line === F.line);
      if (F.st) L = L.filter((x) => eolState(x).k === F.st);
      if (F.inv) L = stk ? L.filter((x) => qtyOf(x) > 0) : [];
      const toks = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean).map(norm).filter(Boolean);
      if (toks.length) L = rank(L, toks, (x) => [[x.model, 2], [x.replace, 2], [x.line, 1], [x.desc, 1], [x.note, 1]], 3000).map((r) => r.it);
      return L;
    };
    const draw = () => {
      // 統計卡：照目前產品線
      const base = F.line ? R.filter((x) => x.line === F.line) : R, n = { done: 0, soon: 0, stock: 0, inv: 0 };
      base.forEach((x) => { const k = eolState(x).k; if (n[k] !== undefined) n[k]++; if (stk && qtyOf(x) > 0) n.inv++; });
      tiles.textContent = '';
      KP.forEach(([k, t, sub]) => {
        if (k === 'inv' && !canStock) return;
        const on = k === 'inv' ? F.inv : F.st === k;
        tiles.appendChild(el('button', { type: 'button', class: 'eol-kpi ' + k + (on ? ' on' : ''), 'aria-pressed': String(on),
          onclick: () => { if (k === 'inv') F.inv = !F.inv; else { F.st = F.st === k ? '' : k; selS.value = F.st; } draw(); } },
          [el('span', { class: 'eol-kpi-t', text: t }), el('span', { class: 'eol-kpi-n' }, [el('b', { text: k === 'inv' && !stk ? '…' : String(n[k]) }), el('small', { text: '品項' })]), el('span', { class: 'eol-kpi-s', text: sub })]));
      });
      // 各產品線長條（依狀態分色）
      bars.textContent = '';
      const by = {}; R.forEach((x) => { const l = x.line || '（沒寫產品線）'; const k = eolState(x).k; (by[l] = by[l] || { n: 0, done: 0, soon: 0, stock: 0, other: 0 }); by[l].n++; by[l][k === 'gone' ? 'other' : k]++; });
      const lines = Object.keys(by).sort((a, b) => by[b].n - by[a].n), max = Math.max(1, ...lines.map((l) => by[l].n));
      bars.appendChild(el('div', { class: 'eol-bars-h' }, [el('span', { class: 'small muted', text: '各產品線（點一下只看那條，再點一次取消）' }),
        el('span', { class: 'eol-legend small' }, [['done', '已停產'], ['soon', '即將停產'], ['stock', '售完即停'], ['other', '其他']].map(([k, t]) => el('span', {}, [el('i', { class: 'eol-dot ' + k }), t])))]));
      (allBars ? lines : lines.slice(0, 6)).forEach((l) => {
        const b = by[l], seg = (k) => (b[k] ? el('i', { class: 'eol-seg ' + k, style: 'width:' + (b[k] / max * 100).toFixed(1) + '%' }) : null);
        bars.appendChild(el('button', { type: 'button', class: 'eol-bar' + (F.line === l ? ' on' : ''), 'aria-pressed': String(F.line === l), 'aria-label': l + ' ' + b.n + ' 個',
          onclick: () => { F.line = F.line === l ? '' : l; selL.value = F.line; draw(); } },
          [el('span', { class: 'eol-bar-l', text: l }), el('span', { class: 'eol-bar-t' }, [seg('done'), seg('soon'), seg('stock'), seg('other')]), el('b', { text: String(b.n) })]));
      });
      if (lines.length > 6) bars.appendChild(el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: allBars ? '收起' : '…還有 ' + (lines.length - 6) + ' 條，全部顯示', onclick: () => { allBars = !allBars; draw(); } }));
      // 清單
      listBox.textContent = '';
      const L = filtered();
      listBox.appendChild(el('p', { class: 'small muted', text: '符合 ' + L.length + ' 個' + (F.line || F.st || F.inv || q.value.trim() ? '（已篩選）' : '') }));
      L.slice(0, 300).forEach((x) => {
        const s0 = eolState(x), qn = qtyOf(x), h = qn > 0 ? hit(x) : null;
        const rep = x.replace && !noRepl(x.replace) ? el('span', {}, ['替代：'].concat(replParts(x.replace).map((p) => (typeof p === 'string' ? p : el('button', { type: 'button', class: 'eol-rep', text: p.model, title: '查 ' + p.model,
          onclick: () => { location.hash = ''; setTimeout(() => { $('q').value = p.model; search(p.model); window.scrollTo(0, 0); }, 50); } }))))) : el('span', { class: 'muted', text: '無直接替代' + (x.replace ? '（原廠註：' + x.replace.replace(/^\(|\)$/g, '') + '）' : '') });
        listBox.appendChild(el('div', { class: 'eol-row' }, [
          el('div', { class: 'eol-r1' }, [el('b', { text: x.model }), el('span', { class: 'eol-st ' + s0.k, text: s0.t }), qn > 0 ? el('span', { class: 'eol-inv', text: '庫存 ' + qn }) : null,
            el('span', { class: 'muted small eol-line', text: x.line })]),
          el('div', { class: 'small eol-r2' }, [rep, x.desc ? el('span', { class: 'muted', text: '・' + x.desc }) : null]),
          x.note ? el('div', { class: 'small muted', text: x.note }) : null,
          h ? el('div', { class: 'small eol-match' }, [h.tw ? el('span', { class: 'eol-tw', text: '台灣版對應，請確認' }) : null,
            '對到庫存表：' + h.match.filter((m) => m.qty > 0).map((m) => (m.spec || m.code) + ' ×' + m.qty).join('、') +
            (Object.keys(h.whs).length ? '（' + Object.keys(h.whs).map((w) => w + ' ' + h.whs[w]).join('、') + '）' : '')]) : null]));
      });
      if (L.length > 300) listBox.appendChild(el('p', { class: 'muted small', text: '只顯示前 300 個，請用搜尋或篩選縮小範圍；匯出 Excel 會包含全部符合的' }));
    };
    selL.addEventListener('change', () => { F.line = selL.value; draw(); });
    selS.addEventListener('change', () => { F.st = selS.value; draw(); });
    let tm; q.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(draw, 150); });
    btnEx.addEventListener('click', async () => {
      try {
        await window.GDScan.loadScript('lib/xlsx.full.min.js');
        const L = R.length ? filtered() : [];
        const head2 = ['品牌', '產品線', '型號', '說明', '停產日期', '狀態', '取代型號', '備註'].concat(stk ? ['庫存', '對到庫存表', '台灣版對應'] : []);
        const rows = L.map((x) => { const h = qtyOf(x) > 0 ? hit(x) : null; return [x.brand, x.line, x.model, x.desc, x.date, eolState(x).t.replace(/ .*$/, ''), x.replace, x.note]
          .concat(stk ? [qtyOf(x), h ? h.match.filter((m) => m.qty > 0).map((m) => (m.spec || m.code) + '×' + m.qty).join('、') : '', h && h.tw ? '是（請確認）' : ''] : []); });
        const ws = window.XLSX.utils.aoa_to_sheet([head2].concat(rows));
        ws['!cols'] = [10, 26, 18, 36, 12, 12, 30, 40, 8, 30, 12].slice(0, head2.length).map((w) => ({ wch: w }));
        const wb = window.XLSX.utils.book_new(); window.XLSX.utils.book_append_sheet(wb, ws, '停產清單');
        window.XLSX.writeFile(wb, brand + ' 停產清單 ' + today_() + '.xlsx');
      } catch (e) { toast('匯出失敗：' + e.message); }
    });
    if (btnUp) {
      const file = el('input', { type: 'file', accept: '.xlsx', hidden: true, 'aria-label': '選擇原廠停產 Excel' });
      file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; if (f) eolUpload(f, brand, imp, () => { EOL = null; eolPage(box); }); });
      btnUp.addEventListener('click', () => file.click());
      head.appendChild(file);
    }
    if (btnDel) btnDel.addEventListener('click', () => eolClearDlg(brand, R.length, () => { EOL = null; eolPage(box); }));
    const stkNote = el('p', { class: 'small muted eol-stknote' });
    const whWrap = el('div', { class: 'eol-wh' });
    if (R.length && canStock) { tiles.after(stkNote); stkNote.after(whWrap); }
    if (R.length) draw();
    const showStk = () => {
      stkNote.textContent = stkInfo.error ? '庫存：' + stkInfo.error : '庫存表 ' + (stkInfo.stamp || '') + '・只算計入的倉' + (stkInfo.excluded && stkInfo.excluded.length ? '（' + stkInfo.excluded.join('、') + ' 不算）' : '') + (stkInfo.whCustom ? '，停產頁自己選的倉' : '，跟庫存水位一樣');
      whWrap.textContent = '';
      if (!stkInfo.error) whWrap.appendChild(eolWhPanel(stkInfo, async (list, reset) => {
        await api('eol.whSave', { list: list, reset: reset });
        toast('已儲存，重新計算中…');
        await loadStk(); showStk(); if (!$('view-eol').hidden) draw();
      }));
    };
    if (canStock && R.length) loadStk().then(() => {
      showStk();
      if (!$('view-eol').hidden) draw();
    }).catch((e) => { stkNote.textContent = '庫存讀取失敗：' + e.message; });
  }

  /** 停產頁計入的倉庫：可以跟庫存水位一樣，或自己選（只影響停產頁） */
  function eolWhPanel(info, save) {
    const W = info.warehouses || [];
    if (!W.length) return el('p', { class: 'muted small', text: '庫存表沒有倉庫欄，全部數量都算。' });
    const on = W.filter((w) => w.on);
    const d = el('details', { class: 'help eol-whp' }, [el('summary', { text: '停產頁計入的倉庫：' + (info.whCustom ? '自己選' : '跟庫存水位一樣') + '（' + (on.map((w) => w.name).join('、') || '沒有') + '）' })]);
    const name = 'eolwh' + Math.random().toString(36).slice(2, 7);
    const rf = el('input', { type: 'radio', name: name, 'aria-label': '跟庫存水位一樣' }), rc = el('input', { type: 'radio', name: name, 'aria-label': '自己選' });
    rf.checked = !info.whCustom; rc.checked = !!info.whCustom;
    const cks = W.map((w) => { const c = el('input', { type: 'checkbox', 'aria-label': '計入 ' + w.name }); c.checked = w.on; return [w, c]; });
    const sync = () => cks.forEach((x) => { x[1].disabled = !info.canWh || rf.checked; });
    d.appendChild(el('div', { class: 'eol-whm' }, [el('label', { class: 'ck' }, [rf, '跟庫存水位一樣']), el('label', { class: 'ck' }, [rc, '自己選（只影響停產頁）'])]));
    d.appendChild(el('div', { class: 'whgrid' }, cks.map((x) => el('label', { class: 'ck' }, [x[1], x[0].name + '（' + x[0].qty + '）']))));
    if (info.canWh) {
      rf.addEventListener('change', sync); rc.addEventListener('change', sync);
      const msg = el('span', { class: 'small', 'aria-live': 'polite' });
      const btn = el('button', { type: 'button', class: 'btn btn-primary', text: '儲存並重新計算', onclick: async () => {
        const list = cks.filter((x) => x[1].checked).map((x) => x[0].name);
        if (rc.checked && !list.length) { msg.textContent = '至少要勾一個倉庫'; return; }
        btn.disabled = true; msg.textContent = '';
        try { await save(list, rf.checked); } catch (e) { msg.textContent = e.message; btn.disabled = false; }
      } });
      d.appendChild(el('div', { class: 'admin-act' }, [btn, msg]));
      d.appendChild(el('p', { class: 'muted small', text: '庫存水位、查價頁還是照原本的倉庫設定。' }));
    } else {
      rf.disabled = rc.disabled = true;
      d.appendChild(el('p', { class: 'muted small', text: '要改請找管理者。' }));
    }
    sync();
    return d;
  }

  /** 讀原廠停產 Excel：每個工作表各自找表頭、合併儲存格往下沿用、同型號只留一筆（跟後端同一套欄名規則） */
  async function eolReadFile(f) {
    await window.GDScan.loadScript('lib/xlsx.full.min.js');
    const wb = window.XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: 'array', cellDates: true });
    const COLS = [['replace', /取代|替代|replace|successor|alternative/], ['date', /停產日|停產日期|公告日|discontinu.*date|eoldate|^date$|日期/], ['brand', /^(品牌|brand)$/],
      ['line', /產品線|productline|系列|series|category|分類/], ['status', /^(狀態|status)$/], ['model', /型號|discontinue[d]?sku|^sku|sku$|model|料號|partno|partnumber/],
      ['desc', /說明|description|品名|名稱|^name$/], ['note', /備註|note|remark|comment/]];
    const out = [], seen = {};
    let sheets = 0;
    wb.SheetNames.forEach((name) => {
      if (/範本|說明|readme/i.test(name)) return;
      const raw = window.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' })
        .map((r) => r.map((v) => (v instanceof Date ? new Date(v.getTime() - v.getTimezoneOffset() * 6e4).toISOString().slice(0, 10) : String(v == null ? '' : v).replace(/\s+/g, ' ').trim())));
      let hr = -1, m = null;
      for (let i = 0; i < Math.min(15, raw.length) && hr < 0; i++) {
        const h = raw[i].map((v) => String(v || '').replace(/[\s\u3000]+/g, '').toLowerCase()), mm = {}, used = [];
        COLS.forEach(([k, re]) => { const j = h.findIndex((x, jj) => x && re.test(x) && used.indexOf(jj) < 0); if (j >= 0) { mm[k] = j; used.push(j); } });
        if (mm.model !== undefined && Object.keys(mm).length >= 2) { hr = i; m = mm; }
      }
      if (hr < 0) return;
      sheets++;
      const keep = { line: '', date: '', brand: '' };
      raw.slice(hr + 1).forEach((r) => {
        const g = (k) => (m[k] !== undefined ? String(r[m[k]] || '') : '');
        ['line', 'date', 'brand'].forEach((k) => { if (g(k)) keep[k] = g(k); });
        const model = g('model');
        if (!model || /^(合計|總計|小計)$/.test(model)) return;
        const k = mk_(model);
        if (seen[k]) return;
        seen[k] = 1;
        // 不是日期的文字（例如「賣完就停產」）：在這裡先轉成狀態，日期留空
        let date = keep.date, status = g('status'), note = g('note');
        if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date) && !/^[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}$|^\d{1,2}\s+[A-Za-z]{3,9}\.?,?\s+\d{4}$|^\d{4}[\/.\-年]\d{1,2}[\/.\-月]\d{1,2}|^\d{5}(\.\d+)?$/.test(date)) {
          if (/deplet|stock|售完|賣完|庫存/i.test(date)) status = status || '售完即停';
          note = note || date; date = '';
        }
        out.push({ brand: keep.brand, line: keep.line, model: model, desc: g('desc'), date: date, status: status, replace: g('replace'), note: note });
      });
    });
    if (!out.length) throw new Error('每個工作表都找不到「型號／SKU」欄，請確認是原廠的停產清單');
    return { rows: out, sheets: sheets };
  }
  /** 上傳：讀檔 → 後端比對（不會改資料）→ 看過按「確認更新」才存 */
  async function eolUpload(f, brand0, box, done) {
    box.hidden = false; box.textContent = '';
    box.appendChild(el('p', { class: 'muted small', text: '讀取「' + f.name + '」…' }));
    let F;
    try { F = await eolReadFile(f); } catch (e) { box.textContent = ''; box.appendChild(el('p', { class: 'warn', text: '讀不了：' + e.message })); return; }
    const fb = {}; F.rows.forEach((x) => { if (x.brand) fb[x.brand] = 1; });
    const brands = Object.keys(fb);
    let brand = brand0;
    const markGone = el('input', { type: 'checkbox' }); markGone.checked = true;
    const res = el('div');
    const go = el('button', { class: 'btn eol-b-up', text: '確認更新' });
    const cancel = el('button', { class: 'btn btn-outline', text: '取消', onclick: () => { box.hidden = true; box.textContent = ''; } });
    const bIn = el('input', { value: brand, maxlength: '30', 'aria-label': '匯入到哪個品牌', class: 'eol-bin' });
    const rows = () => F.rows.filter((x) => !x.brand || x.brand.toLowerCase() === brand.toLowerCase());
    let busy = false;
    const preview = async () => {
      res.textContent = ''; res.appendChild(el('p', { class: 'muted small', text: '比對中…' })); go.disabled = true;
      try {
        const r = await api('eol.preview', { brand: brand, rows: rows(), markGone: markGone.checked, file: f.name });
        res.textContent = '';
        res.appendChild(el('div', { class: 'eol-diff-n' }, [el('span', { class: 'ok', text: '新增 ' + r.add }), el('span', { class: 'warn', text: '有改 ' + r.chg }),
          el('span', { class: 'muted', text: '這次檔案沒有 ' + r.gone + (r.gone ? (r.markGone ? '（標「原廠清單已移除」，不刪除）' : '（保留不動）') : '') })]));
        const ex = r.chgEx.slice(0, 5).concat(r.addEx.slice(0, 4).map((t) => '新增 ' + t)).concat(r.goneEx.slice(0, 4).map((t) => '這次沒有 ' + t));
        if (ex.length) res.appendChild(el('ul', { class: 'small eol-diff-ex' }, ex.map((t) => el('li', { text: t }))));
        res.appendChild(el('p', { class: 'small muted', text: '更新後 ' + brand + ' 共 ' + r.after + ' 個（目前 ' + r.before + ' 個）' }));
        go.disabled = !(r.add || r.chg || (r.gone && r.markGone));
        if (go.disabled) res.appendChild(el('p', { class: 'small ok', text: '跟目前的清單一樣，不用更新' }));
      } catch (e) { res.textContent = ''; res.appendChild(el('p', { class: 'warn', text: e.message })); }
    };
    markGone.addEventListener('change', preview);
    bIn.addEventListener('change', () => { brand = bIn.value.trim() || brand0; preview(); });
    go.addEventListener('click', async () => {
      if (busy) return; busy = true; go.disabled = true; go.textContent = '更新中…';
      try { const r = await api('eol.import', { brand: brand, rows: rows(), markGone: markGone.checked, file: f.name }); eolPage.brand = brand; toast('已更新 ' + brand + ' 停產清單：新增 ' + r.add + '、有改 ' + r.chg + '，共 ' + r.after + ' 個'); done(); }
      catch (e) { busy = false; go.disabled = false; go.textContent = '確認更新'; toast(e.message); }
    });
    box.textContent = '';
    box.appendChild(el('div', { class: 'eol-imp-h' }, [el('b', { text: '上傳「' + f.name + '」' }), el('span', { class: 'small muted', text: '讀到 ' + F.sheets + ' 個工作表、' + F.rows.length + ' 個型號' + (brands.length ? '（檔案裡的品牌：' + brands.join('、') + '）' : '') })]));
    box.appendChild(el('label', { class: 'small eol-bline' }, ['匯入到品牌 ', bIn]));
    box.appendChild(res);
    box.appendChild(el('label', { class: 'ck small' }, [markGone, '這次檔案沒有的型號標「原廠清單已移除」（不刪除，之後又出現會自動拿掉）']));
    box.appendChild(el('div', { class: 'admin-act' }, [cancel, go]));
    box.scrollIntoView({ block: 'start', behavior: 'smooth' });
    preview();
  }
  /** 刪除整份：要輸入 delete */
  function eolClearDlg(brand, n, done) {
    const old = $('eol-del'); if (old) old.remove();
    const close = () => { const m = $('eol-del'); if (m) m.remove(); };
    const inp = el('input', { maxlength: '20', placeholder: '輸入 delete', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': '輸入 delete 確認刪除' });
    const msg = el('p', { class: 'warn small', role: 'alert' });
    const go = el('button', { class: 'btn eol-b-delgo', text: '永久刪除', disabled: true });
    inp.addEventListener('input', () => { go.disabled = inp.value.trim().toLowerCase() !== 'delete'; });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !go.disabled) go.click(); });
    go.addEventListener('click', async () => {
      go.disabled = true; msg.textContent = '刪除中…';
      try { const r = await api('eol.clear', { brand: brand, confirm: inp.value.trim() }); close(); toast('已刪除 ' + brand + ' 停產清單 ' + r.removed + ' 個'); done(); }
      catch (e) { msg.textContent = e.message; go.disabled = false; }
    });
    const m = el('div', { id: 'eol-del', class: 'drawer-bg', onclick: (e) => { if (e.target.id === 'eol-del') close(); } }, [
      el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '刪除整份停產清單' }, [
        el('h2', { text: '刪除 ' + brand + ' 整份停產清單' }),
        el('div', { class: 'eol-delwarn' }, [el('b', { text: n + ' 個會全部刪掉，不能復原。' }), el('span', { class: 'small', text: '刪除後查價、訂貨、庫存水位都不會再標示停產，直到重新上傳。（放在其他檔案的停產資料不受影響）' })]),
        el('label', { class: 'small muted', text: '確認刪除，請輸入 delete' }), inp, msg,
        el('div', { class: 'admin-act' }, [el('button', { class: 'btn btn-outline', text: '取消', onclick: close }), go])])]);
    document.body.appendChild(m);
    setTimeout(() => inp.focus(), 50);
  }

  function toolsBody(tools) {
    return el('div', { class: 'tool-grid' }, tools.map((t) =>
      linkOrSpan(t.url, 'tool', [
        el('strong', { text: t.name }),
        el('span', { class: 'muted small', text: t.desc }),
        safeUrl(t.url) ? null : el('span', { class: 'tag', text: '尚未上線' })
      ])));
  }

  function recentBody() {
    if (!D.recent.length) return el('p', { class: 'muted small', text: '目前沒有更新' });
    return el('div', { class: 'rows' }, D.recent.map((r) =>
      el('div', { class: 'row recent' }, [el('span', { class: 'muted', text: r.date }), el('b', { text: r.kind }), el('span', { text: r.text })])));
  }

  // 價格表：只放記憶體，不寫進瀏覽器儲存
  // 停產完整清單：第一次搜尋或打開完整清單才載入（首頁只帶最近的，登入比較快）
  let EOL = null, eolLoading = null;
  function loadEol(silent) {
    if (EOL) return Promise.resolve(EOL);
    if (eolLoading) return follow(eolLoading, 'eol.list', silent);
    eolLoading = api('eol.list', null, { silent: !!silent }).then((d) => { EOL = d; return d; }).finally(() => { eolLoading = null; });
    return eolLoading;
  }
  const eolSub = (x) => [x.brand, x.line, x.date ? x.date + ' 停產' : (x.lastOrder ? '最後訂貨 ' + x.lastOrder : x.status)].filter(Boolean).join(' · ');

  let P = null, priceLoading = null;
  function loadPrices(silent) {
    if (P) return Promise.resolve(P);
    if (priceLoading) return follow(priceLoading, 'price.list', silent);
    priceLoading = api('price.list', null, { silent: !!silent }).then((d) => { P = d; P.loadedAt = Date.now(); return d; }).finally(() => { priceLoading = null; });
    return priceLoading;
  }

  let stockLoading = null;
  function ensureStock(silent) {
    if (!D.stock || !D.stock.lazy) return Promise.resolve();
    if (!stockLoading) {
      stockLoading = api('stock.get', null, { silent: !!silent }).then((st) => {
        D.stock = st || { error: '沒有庫存資料' };
        // 庫存查詢讀到的檔案比提醒條新：以實際讀到的為準，提醒條馬上收掉
        if (D.stkCheck && D.stock.stamp && D.stock.stamp >= D.stkCheck.expected) { D.stkCheck.stale = false; D.stkCheck.stamp = D.stock.stamp; stkAlert(); }
      })
        .catch((e) => { D.stock = { error: '庫存檔讀取失敗：' + e.message }; })
        .then(() => { renderSections(); const q = $('q').value; if (q.trim()) search(q); });
    }
    return stockLoading;
  }

  function inventoryBody() {
    const st = D.stock || {};
    if (st.lazy) { ensureStock(); return el('p', { class: 'muted small', text: '讀取今天的庫存表中…' }); }
    if (st.error) return el('p', { class: 'warn small', text: st.error });
    const low = (st.rows || []).filter((r) => r.qty < 10).length;
    return el('div', { class: 'info' }, [
      el('p', {}, [el('b', { text: '庫存表 ' + (st.stamp || st.date || '') }), el('span', { class: 'muted small', text: '　' + (st.rows || []).length + ' 個品項' })]),
      !st.stale ? null : el('p', { class: 'warn small', text: '庫存表還停在 ' + (st.stamp || st.date || '') + '，應該要有 ' + st.expected + ' 的' }),
      el('p', { class: 'muted small', text: '在上方搜尋框打型號、料號或品名就會顯示庫存。低於 10 的有 ' + low + ' 項，報價前請與倉管確認。' })
    ]);
  }

  function samplesBody() {
    const sm = D.samples || {};
    if (sm.error) return el('p', { class: 'warn small', text: sm.error });
    const facts = [
      el('div', { class: 'stat' }, [el('b', { text: String(sm.mine || 0) }), el('span', { class: 'muted small', text: '我借用中／申請中' })])
    ];
    if (sm.myOverdue) facts.push(el('div', { class: 'stat bad' }, [el('b', { text: String(sm.myOverdue) }), el('span', { class: 'small', text: '我逾期未還' })]));
    if (sm.isManager) {
      facts.push(el('div', { class: 'stat' + (sm.pending ? ' hi' : '') }, [el('b', { text: String(sm.pending || 0) }), el('span', { class: 'muted small', text: '待我審核' })]));
      facts.push(el('div', { class: 'stat' + (sm.overdue ? ' bad' : '') }, [el('b', { text: String(sm.overdue || 0) }), el('span', { class: 'muted small', text: '全部逾期' })]));
    }
    return el('div', {}, [
      el('div', { class: 'stats' }, facts),
      el('a', { class: 'btn btn-primary', href: '#samples', text: '開啟樣品借還' })
    ]);
  }

  const ymdNow = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  function worklogBody() {
    const w = D.worklog || {}, t = ymdNow();
    const mins = w.date === t ? (w.mins || 0) : 0, due = (w.follow || []).filter((d) => d <= t).length;
    const facts = [el('div', { class: 'stat' }, [el('b', { text: (Math.round(mins / 6) / 10) + ' / ' + (w.hours || 8) + ' h' }), el('span', { class: 'muted small', text: '今天記了' })])];
    if (due) facts.push(el('div', { class: 'stat bad' }, [el('b', { text: String(due) }), el('span', { class: 'small', text: '今天要跟進／逾期' })]));
    if (w.expTodo) facts.push(el('div', { class: 'stat' }, [el('b', { text: String(w.expTodo) }), el('span', { class: 'muted small', text: '交際費未申請' })]));
    return el('div', {}, [el('div', { class: 'stats' }, facts), el('a', { class: 'btn btn-primary', href: '#worklog', text: '開啟工作紀錄' })]);
  }
  function arBody() {
    const a = D.receivables || {}, t = ymdNow();
    const open = a.open || [];   // [到期日, 未收金額]
    const late = open.filter((x) => x[0] && x[0] < t), soon = open.filter((x) => x[0] && x[0] >= t && x[0] <= (a.soonTo || t));
    const amt = (L) => 'NT$ ' + Math.round(L.reduce((s, x) => s + x[1], 0)).toLocaleString('en-US');
    const facts = [el('div', { class: 'stat' }, [el('b', { text: amt(open) }), el('span', { class: 'muted small', text: '未收 ' + open.length + ' 筆' })])];
    if (late.length) facts.push(el('div', { class: 'stat bad' }, [el('b', { text: amt(late) }), el('span', { class: 'small', text: '逾期 ' + late.length + ' 筆' })]));
    if (soon.length) facts.push(el('div', { class: 'stat hi' }, [el('b', { text: String(soon.length) }), el('span', { class: 'muted small', text: '近期到期' })]));
    return el('div', {}, [el('div', { class: 'stats' }, facts), el('a', { class: 'btn btn-primary', href: '#receivables', text: '開啟應收與催款' })]);
  }

  function repairBody() {
    const rp = D.repair || {};
    if (rp.error) return el('p', { class: 'warn small', text: rp.error });
    const facts = [
      el('div', { class: 'stat' }, [el('b', { text: String(rp.open || 0) }), el('span', { class: 'muted small', text: '我的維修單處理中' })])
    ];
    if (rp.late) facts.push(el('div', { class: 'stat bad' }, [el('b', { text: String(rp.late) }), el('span', { class: 'small', text: '超過 ' + rp.warn + ' 天' })]));
    if (rp.quote) facts.push(el('div', { class: 'stat hi' }, [el('b', { text: String(rp.quote) }), el('span', { class: 'muted small', text: '等客戶回覆報價' })]));
    if (rp.flagged) facts.push(el('div', { class: 'stat bad' }, [el('b', { text: String(rp.flagged) }), el('span', { class: 'small', text: rp.mgr ? '維修部逾時或停滯' : '你的客戶在維修部逾時或停滯' })]));
    return el('div', {}, [
      el('div', { class: 'stats' }, facts),
      el('a', { class: 'btn btn-primary', href: '#repair', text: '開啟維修追蹤' })
    ]);
  }

  function customerBody() {
    return el('p', { class: 'muted small', text: '在上方搜尋框打公司名稱、統編、聯絡人或電話（2 個字以上），會從 Ragic 查出客戶資料。只有被指定的帳號看得到這個區塊。' });
  }

  /* ---------- 搜尋：關鍵字模糊比對（不用 AI，只會找出資料裡真的有的東西） ----------
   * 1. 正規化：全形轉半形、大小寫一致、去掉空白和 - _ / . + 等符號
   *    → 「sm-58」「ＳＭ５８」「SM 58」都等於「sm58」
   * 2. 多個關鍵字用空白分開，每個都要對到（例：「GLXD 規格」）
   * 3. 對不到時容許打錯 1～2 個字（型號 3 碼以上才啟用，避免亂配）
   * 4. 依符合程度排序：開頭符合 > 包含 > 相近
   */

  function norm(s) {
    return String(s || '').normalize('NFKC').toLowerCase().replace(/[\s\-_/.+,，、()（）]/g, '');
  }

  // 編輯距離（含相鄰字母對調算 1 次，例如 GLDX ↔ GLXD）；超過上限就提早停止
  function editDist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const d = [];
    for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (let j = 0; j <= b.length; j++) { d[0][j] = j; }
    for (let i = 1; i <= a.length; i++) {
      let best = Infinity;
      for (let j = 1; j <= b.length; j++) {
        const c = a[i - 1] === b[j - 1] ? 0 : 1;
        let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 1);
        d[i][j] = v;
        if (v < best) best = v;
      }
      if (best > max) return max + 1;
    }
    return d[a.length][b.length];
  }

  // 一個關鍵字對一個欄位的分數：0＝沒對到
  // 相近比對的規則（避免配到別的產品）：
  //  - 關鍵字 4 個字元以上才啟用
  //  - 第一個字元必須相同（型號開頭通常就是系列，BLX 不能配到 GLXD）
  //  - 4～7 字元容許錯 1 個，8 字元以上容許錯 2 個
  function tokenScore(tok, field) {
    const f = norm(field);
    if (!f || !tok) return 0;
    if (f.indexOf(tok) === 0) return 3;
    if (f.indexOf(tok) > 0) return 2;
    if (tok.length < 4) return 0;
    const max = tok.length >= 8 ? 2 : 1;
    for (let len = tok.length - max; len <= tok.length + max; len++) {
      for (let i = 0; i + len <= f.length; i++) {
        if (f[i] !== tok[0]) continue;
        if (editDist(tok, f.substr(i, len), max) <= max) return 1;
      }
    }
    return 0;
  }

  // 每個關鍵字都要在某個欄位對到；回傳 { score, fuzzy }，對不到回傳 null
  function matchItem(tokens, fields) {
    let total = 0, fuzzy = false;
    for (const tok of tokens) {
      let best = 0;
      fields.forEach((f) => { best = Math.max(best, tokenScore(tok, f[0]) * f[1]); });
      if (!best) return null;
      if (best < 2) fuzzy = true;
      total += best;
    }
    return { score: total, fuzzy: fuzzy };
  }

  function rank(list, tokens, fieldsOf, limit) {
    return list.map((it) => ({ it: it, m: matchItem(tokens, fieldsOf(it)) }))
      .filter((x) => x.m)
      .sort((a, b) => b.m.score - a.m.score)
      .slice(0, limit || 10);
  }

  // 把原文中「照字面出現」的關鍵字標亮（用 DOM 節點，不用 innerHTML）
  function hl(text, rawTokens) {
    const span = el('span');
    const s = String(text || '');
    const low = s.toLowerCase();
    let i = 0;
    while (i < s.length) {
      let at = -1, len = 0;
      rawTokens.forEach((t) => {
        const k = low.indexOf(t, i);
        if (k >= 0 && (at < 0 || k < at)) { at = k; len = t.length; }
      });
      if (at < 0) { span.appendChild(document.createTextNode(s.slice(i))); break; }
      if (at > i) span.appendChild(document.createTextNode(s.slice(i, at)));
      span.appendChild(el('mark', { text: s.slice(at, at + len) }));
      i = at + len;
    }
    return span;
  }

  function resRow(mainText, right, rightCls, url, raw, fuzzy) {
    const kids = [
      el('span', {}, [hl(mainText, raw), fuzzy ? el('span', { class: 'fuzzy', text: '相近' }) : null]),
      el('span', { class: 'row-r ' + (rightCls || ''), text: right || '' })
    ];
    return url ? el('a', { class: 'row', href: url, target: '_blank', rel: 'noopener noreferrer' }, kids) : el('div', { class: 'row' }, kids);
  }

  function search(q) {
    const box = $('search-results');
    box.textContent = '';
    const raw = q.trim().slice(0, 60).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5);
    const tokens = raw.map(norm).filter(Boolean);
    if (!tokens.length || !D) { box.hidden = true; return; }

    // [欄位, 權重]：型號、文件名稱比品牌、分類重要
    if (!EOL && (D.eolCount || 0) > 0) loadEol(true).then(() => { if ($('q').value.trim()) search($('q').value); }).catch(() => {});
    const eol = rank(EOL ? EOL.rows : D.eol, tokens, (x) => [[x.model, 2], [x.replace, 2], [x.line, 1], [x.desc, 1], [x.brand, 1], [x.note, 1]]);
    const docs = rank(D.docs, tokens, (d) => [[d.name, 2], [d.kw, 2], [d.brand, 1], [d.cat, 1]]);
    const tools = rank(D.tools, tokens, (t) => [[t.name, 2], [t.desc, 1]]);
    if (D.stock && D.stock.lazy) ensureStock(true);
    const hasPrice = D.sections.some((s) => s.id === 'prices');
    if (hasPrice && !P) loadPrices(true).then(() => { if ($('q').value.trim()) search($('q').value); }).catch(() => {});
    const prices = P ? rank(P.items, tokens, (it) => [[it.model, 2], [it.name, 1]], 6) : [];
    const stock = D.stock && D.stock.rows ? rank(D.stock.rows, tokens, (r) => [[r.spec, 2], [r.code, 2], [r.name, 1]]) : [];

    box.appendChild(el('h2', { class: 'res-title', text: '搜尋「' + q.trim() + '」' }));
    if (prices.length) {
      const m = (n) => (n === null || n === undefined ? '—' : Math.round(n).toLocaleString('en-US'));
      box.appendChild(el('div', { class: 'rows' }, [el('div', { class: 'label', text: '價格' })].concat(
        prices.map((r) => resRow(r.it.model + (r.it.name ? '　' + r.it.name : ''),
          '建議 ' + m(r.it.msrp) + '｜經銷 ' + m(r.it.dealer) + (P.canSI && r.it.si ? '｜SI ' + m(r.it.si) : '') +
          (P.hasStock ? '｜庫存 ' + (r.it.stock === null || r.it.stock === undefined ? '—' : r.it.stock) + '（' + P.stkStamp + '）' : ''),
          P.hasStock && r.it.stock !== null && r.it.stock !== undefined && r.it.stock < 10 ? 'warn' : '', '', raw, r.m.fuzzy)))));
    }
    if (stock.length) box.appendChild(el('div', { class: 'rows' }, [el('div', { class: 'label' + (D.stock.stale ? ' warn' : ''), text: '庫存 ' + (D.stock.stamp || D.stock.date) + (D.stock.stale ? '（不是最新，應為 ' + D.stock.expected + '）' : '') })].concat(
      stock.map((r) => {
        const x = r.it;
        const row = resRow([x.spec, x.name].filter(Boolean).join('　') || x.code, x.qty < 10 ? '剩 ' + x.qty + '・請與倉管確認' : '庫存 ' + x.qty, x.qty < 10 ? 'warn' : '', '', raw, r.m.fuzzy);
        if (x.wh) row.appendChild(el('span', { class: 'sub muted small', text: x.code + (x.wh ? '｜' + x.wh : '') }));
        return row;
      }))));
    if (!docs.length && !eol.length && !tools.length && !stock.length && !prices.length && !D.canCustomer && !(hasPrice && !P)) {
      box.appendChild(el('p', { class: 'muted', text: '找不到符合的項目。可以試試只打型號的一部分，例如「GLXD」。' }));
    }
    if (eol.length) box.appendChild(el('div', { class: 'rows' }, [el('div', { class: 'label', text: '停產資訊' })].concat(
      eol.map((r) => {
        const x = r.it, rw = resRow(x.model + ' → ' + (x.replace || '無直接替代'), eolSub(x), 'warn', '', raw, r.m.fuzzy);
        if (x.desc || x.note) rw.appendChild(el('span', { class: 'sub muted small', text: [x.desc, x.note].filter(Boolean).join('｜') }));
        return rw;
      }))));
    if (docs.length) box.appendChild(el('div', { class: 'rows' }, [el('div', { class: 'label', text: '技術文件' })].concat(
      docs.map((r) => resRow(r.it.name, [r.it.cat, r.it.brand, r.it.type].filter(Boolean).join(' · '), '', r.it.kind === 'link' ? safeUrl(r.it.url) : '#docs/' + encodeURIComponent(r.it.id), raw, r.m.fuzzy)))));
    if (tools.length) box.appendChild(el('div', { class: 'rows' }, [el('div', { class: 'label', text: '工具' })].concat(
      tools.map((r) => resRow(r.it.name, safeUrl(r.it.url) ? '開啟' : '尚未上線', '', safeUrl(r.it.url), raw, r.m.fuzzy)))));
    if (D.canCustomer) {
      const holder = el('div', { class: 'rows' }, [el('div', { class: 'label', text: '客戶（Ragic）' })]);
      box.appendChild(holder);
      customerLookup(q.trim(), holder);
    }
    box.hidden = false;
  }

  // 客戶在伺服器端搜尋，整份名單不會下載到這台裝置
  let custSeq = 0;
  function customerLookup(q, holder) {
    const seq = ++custSeq;
    if (q.replace(/\s/g, '').length < 2) { holder.appendChild(el('p', { class: 'muted small', text: '打 2 個字以上才會查客戶' })); return; }
    const wait = el('p', { class: 'muted small', text: '查詢中…' });
    holder.appendChild(wait);
    api('customerSearch', { q: q }).then((list) => {
      if (seq !== custSeq) return;          // 已經有更新的搜尋，丟掉舊結果
      wait.remove();
      if (!list.length) { holder.appendChild(el('p', { class: 'muted small', text: '查無客戶' })); return; }
      list.forEach((c) => holder.appendChild(customerRow(c)));
    }).catch((e) => { if (seq === custSeq) wait.textContent = '客戶查詢失敗：' + e.message; });
  }

  function copyBtn(label, value) {
    return el('button', { class: 'copy', text: label, 'aria-label': '複製' + label, onclick: () => {
      navigator.clipboard.writeText(value).then(() => toast('已複製' + label), () => toast('無法複製'));
    } });
  }

  function customerRow(c) {
    const tel = (c.mobile || c.phone || '').replace(/[^\d+#]/g, '');
    return el('div', { class: 'cust' }, [
      el('div', { class: 'cust-top' }, [el('b', { text: c.name }), c.code ? el('span', { class: 'muted small', text: c.code }) : null]),
      el('div', { class: 'muted small', text: [c.contact, c.phone, c.mobile, c.tax ? '統編 ' + c.tax : ''].filter(Boolean).join('　') }),
      el('div', { class: 'cust-act' }, [
        copyBtn('公司', c.name),
        c.tax ? copyBtn('統編', c.tax) : null,
        c.contact ? copyBtn('聯絡人', c.contact) : null,
        tel ? el('a', { class: 'copy', href: 'tel:' + tel, text: '撥打' }) : null
      ])
    ]);
  }

  /* ---------- 設定抽屜 ---------- */

  // 區塊改名：只改自己看到的名稱；清空就恢復原本名稱
  function renameRow(li, s) {
    const inp = el('input', { type: 'text', class: 'set-input', maxlength: '20', value: titleOf(s), 'aria-label': s.title + ' 的新名稱', placeholder: s.title });
    const done = (ok) => {
      if (ok) {
        const v = inp.value.trim();
        prefs.names = prefs.names || {};
        if (!v || v === s.title) delete prefs.names[s.id]; else prefs.names[s.id] = v;
        savePrefs(); renderSections();
      }
      renderSettings();
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
    li.textContent = '';
    li.appendChild(inp);
    li.appendChild(el('button', { class: 'mini', 'aria-label': '儲存名稱', text: '✓', onclick: () => done(true) }));
    li.appendChild(el('button', { class: 'mini', 'aria-label': '取消', text: '✕', onclick: () => done(false) }));
    inp.focus(); inp.select();
  }

  function renderSettings() {
    const ul = $('set-list');
    ul.textContent = '';
    const list = orderedSections();
    list.forEach((s, i) => {
      const t = titleOf(s);
      const cb = el('input', { type: 'checkbox', id: 'vis-' + s.id, 'aria-label': '顯示' + t });
      cb.checked = !prefs.hidden[s.id];
      cb.addEventListener('change', () => { prefs.hidden[s.id] = !cb.checked; renderSections(); savePrefs(); });
      const move = (d) => () => {
        const ord = list.map((x) => x.id);
        const j = i + d;
        if (j < 0 || j >= ord.length) return;
        ord.splice(j, 0, ord.splice(i, 1)[0]);
        prefs.order = ord; renderSettings(); renderSections(); savePrefs();
      };
      ul.appendChild(el('li', { class: 'set-row' }, [
        el('label', { for: 'vis-' + s.id, class: 'set-name', text: t }),
        el('button', { class: 'mini', 'aria-label': '改名：' + t, title: '改名', text: '✎', onclick: (e) => renameRow(e.target.closest('li'), s) }),
        el('button', { class: 'mini', 'aria-label': t + ' 上移', text: '↑', disabled: i === 0, onclick: move(-1) }),
        el('button', { class: 'mini', 'aria-label': t + ' 下移', text: '↓', disabled: i === list.length - 1, onclick: move(1) }),
        cb
      ]));
    });
    Array.from($('set-open').children).forEach((b) => b.classList.toggle('on', b.dataset.v === prefs.openMode));
  }

  /* ---------- 事件 ---------- */

  function bind() {
    $('btn-settings').addEventListener('click', () => { renderSettings(); $('btn-admin').hidden = !(D && (D.me.role === '管理者' || D.me.canApprove)); $('drawer').hidden = false; });
    $('btn-admin').addEventListener('click', () => { $('drawer').hidden = true; location.hash = '#admin'; });
    // 左上角 GD：回首頁、清掉搜尋、捲到最上面
    $('logo-home').addEventListener('click', (e) => {
      e.preventDefault();
      $('q').value = ''; search('');
      if (location.hash) location.hash = ''; else route();
      window.scrollTo(0, 0);
    });
    $('btn-bell').addEventListener('click', () => { $('noti').hidden = false; drawNotices(); pollNotices(true); });
    $('noti-close').addEventListener('click', () => { $('noti').hidden = true; });
    $('noti').addEventListener('click', (e) => { if (e.target === $('noti')) $('noti').hidden = true; });
    $('noti-all').addEventListener('click', async () => {
      notices.forEach((x) => { x.read = true; }); setBell(0); drawNotices();
      try { await api('notify.read', { all: true }); } catch (e) { toast('沒有成功，稍後再試'); }
    });
    $('btn-close').addEventListener('click', () => { $('drawer').hidden = true; });
    $('drawer').addEventListener('click', (e) => { if (e.target === $('drawer')) $('drawer').hidden = true; });
    $('btn-logout').addEventListener('click', () => logout('已登出'));
    $('btn-collapse-all').addEventListener('click', () => {
      D.sections.forEach((s) => { prefs.collapsed[s.id] = true; }); renderSections(); if (prefs.openMode === 'remember') savePrefs();
    });
    $('btn-expand-all').addEventListener('click', () => {
      prefs.collapsed = {}; renderSections(); if (prefs.openMode === 'remember') savePrefs();
    });
    Array.from($('set-open').children).forEach((b) => b.addEventListener('click', () => {
      prefs.openMode = b.dataset.v; renderSettings(); savePrefs();
    }));
    let qt;
    $('q').addEventListener('input', (e) => { clearTimeout(qt); qt = setTimeout(() => search(e.target.value), 200); });

    // 閒置自動登出
    ['click', 'keydown', 'touchstart', 'scroll'].forEach((ev) => document.addEventListener(ev, () => { lastActive = Date.now(); }, { passive: true }));
    setInterval(() => {
      if (!token) return;
      if (Date.now() - lastActive > (CFG.IDLE_HOURS || 8) * 3600e3) { logout('閒置太久，已自動登出'); return; }
      // 憑證約 1 小時到期：快到期且使用者還在用時，請 Google 無聲換一張新的
      if (tokenExp(token) - Date.now() < 5 * 60e3 && window.google && google.accounts) google.accounts.id.prompt();
    }, 60e3);
  }

  /* ---------- 通知（鈴鐺）：畫面開著時每 3 分鐘檢查一次 ---------- */

  let notices = [];
  function setBell(n) {
    const b = $('bell-n');
    b.hidden = !n; b.textContent = n > 99 ? '99+' : String(n);
    $('btn-bell').setAttribute('aria-label', n ? '通知，' + n + ' 則未讀' : '通知');
  }
  async function pollNotices(show) {
    if (!token || !D) return;
    try {
      const before = notices.filter((x) => !x.read).length;
      notices = await api('notify.list');
      const n = notices.filter((x) => !x.read).length;
      setBell(n);
      if (!show && n > before && notices[0] && !notices[0].read) toast('🔔 ' + notices[0].title);
      if (show) drawNotices();
    } catch (e) { /* 網路不穩時下次再試 */ }
  }
  function drawNotices() {
    const box = $('noti-list');
    box.textContent = '';
    if (!notices.length) { box.appendChild(el('p', { class: 'muted small', text: '目前沒有通知' })); return; }
    notices.forEach((x) => box.appendChild(el('button', { class: 'nitem' + (x.read ? '' : ' unread'), onclick: async () => {
      if (!x.read) { x.read = true; setBell(notices.filter((y) => !y.read).length); api('notify.read', { ids: [x.id] }).catch(() => {}); }
      $('noti').hidden = true;
      if (x.link) location.hash = '#' + x.link;
    } }, [
      el('span', { class: 'nitem-top' }, [el('b', { text: x.title }), el('span', { class: 'muted small', text: x.at })]),
      el('span', { class: 'muted small', text: x.body })
    ])));
  }
  setInterval(() => { if (document.visibilityState === 'visible') pollNotices(false); }, 180e3);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pollNotices(false); });

  /* ---------- 分頁切換（#samples 開樣品借還；手機返回鍵也能回首頁） ---------- */

  let lastHash = location.hash;
  function route() {
    // 型號清單有沒存的修改：離開訂貨頁前先問，取消就回到原頁
    if (window.GDOrders && window.GDOrders.dirty && window.GDOrders.dirty() && !/^#orders/.test(location.hash) &&
        !window.confirm('清單有修改還沒儲存，確定要離開？（修改會不見）')) { history.replaceState(null, '', lastHash || '#orders/models'); return; }
    lastHash = location.hash;
    const h = location.hash.replace(/^#/, '').split('/');
    const has = (id) => D && D.sections.some((s) => s.id === id);
    const view = h[0] === 'samples' && has('samples') ? 'samples' : h[0] === 'orders' && has('core') ? 'orders' : h[0] === 'prices' && has('prices') ? 'prices' : h[0] === 'stocklevel' && has('stocklevel') ? 'stocklevel' : h[0] === 'repair' && has('repair') ? 'repair' : h[0] === 'admin' && D && (D.me.role === '管理者' || D.me.canApprove) ? 'admin' : h[0] === 'worklog' && has('worklog') ? 'worklog' : h[0] === 'receivables' && has('receivables') ? 'receivables' : h[0] === 'receiving' && has('receiving') ? 'receiving' : h[0] === 'docs' && has('core') ? 'docs' : h[0] === 'eol' && has('eol') ? 'eol' : '';
    $('home').hidden = !!view;
    $('view-samples').hidden = view !== 'samples';
    $('view-orders').hidden = view !== 'orders';
    $('view-prices').hidden = view !== 'prices';
    $('view-stocklevel').hidden = view !== 'stocklevel';
    $('view-repair').hidden = view !== 'repair';
    $('view-admin').hidden = view !== 'admin';
    $('view-worklog').hidden = view !== 'worklog';
    $('view-receivables').hidden = view !== 'receivables';
    $('view-receiving').hidden = view !== 'receiving';
    $('view-docs').hidden = view !== 'docs';
    $('view-eol').hidden = view !== 'eol';
    if (view === 'eol') eolPage($('view-eol'));
    if (view !== 'docs' && window.GDDocs) window.GDDocs.close();
    if (view === 'docs') window.GDDocs.open($('view-docs'), h[1]);
    if (view !== 'receiving' && window.GDRecv) window.GDRecv.close();
    if (view === 'receiving') window.GDRecv.open($('view-receiving'), h[1]);
    if (view !== 'worklog' && window.GDWorklog) window.GDWorklog.close();
    if (view === 'worklog') window.GDWorklog.open($('view-worklog'));
    if (view !== 'receivables' && window.GDAR) window.GDAR.close();
    if (view === 'receivables') window.GDAR.open($('view-receivables'));
    if (view !== 'admin' && window.GDAdmin) window.GDAdmin.close();
    if (view === 'admin') window.GDAdmin.open($('view-admin'));
    if (view !== 'repair' && window.GDRepair) window.GDRepair.close();
    if (view === 'repair') window.GDRepair.open($('view-repair'));
    if (view !== 'stocklevel' && window.GDStockLevel) window.GDStockLevel.close();
    if (view === 'stocklevel') window.GDStockLevel.open($('view-stocklevel'));
    if (view === 'prices') window.GDPrices.open($('view-prices'));
    if (view !== 'samples' && window.GDSamples) window.GDSamples.close();
    if (view !== 'orders' && window.GDOrders) window.GDOrders.close();
    if (view === 'samples') window.GDSamples.open($('view-samples'));
    if (view === 'orders') window.GDOrders.open($('view-orders'), h[1]);
    if (view) window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);

  // 個人資料（工作紀錄、應收）：讀一次，之後改動 0.8 秒後自動存；兩台裝置同時改會提示重新載入
  const stores = {};
  function store(tool) {
    if (stores[tool]) return stores[tool];
    let ver = 0, timer = null, pending = null, busy = false, onStatus = () => {}, onConflict = () => {};
    const s = {
      async load() { const r = await api('store.get', { tool: tool }); ver = r.ver || 0; return r.data ? JSON.parse(r.data) : null; },
      save(data, summary) { pending = { data: JSON.stringify(data), summary: summary || {} }; clearTimeout(timer); onStatus('儲存中…'); timer = setTimeout(s.flush, 800); },
      async flush() {
        if (!pending || busy) return;
        busy = true; const p = pending; pending = null;
        try {
          const r = await api('store.set', { tool: tool, data: p.data, summary: p.summary, ver: ver });
          if (r.conflict) { onStatus('另一台裝置改過了'); onConflict(); }
          else { ver = r.ver; onStatus('已儲存 ' + new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })); }
        } catch (e) { pending = pending || p; onStatus('儲存失敗：' + e.message + '（稍後自動重試）'); clearTimeout(timer); timer = setTimeout(s.flush, 15000); }
        busy = false;
        if (pending) s.flush();
      },
      dirty() { return !!pending || busy; },
      status(fn) { onStatus = fn; }, conflict(fn) { onConflict = fn; }
    };
    stores[tool] = s;
    return s;
  }
  window.addEventListener('beforeunload', (e) => { if (Object.keys(stores).some((k) => stores[k].dirty())) { Object.keys(stores).forEach((k) => stores[k].flush()); e.preventDefault(); e.returnValue = ''; } });

  window.GDX = { applyBt: applyBt, applySite: applySite, applyLogoStyle: applyLogoStyle, applyTheme: applyTheme, site: () => (D && D.site) || {}, api: api, el: el, toast: toast, norm: norm, rank: rank, store: store, me: () => (D && D.me) || {},
    loadPrices: loadPrices, prices: () => P, dropPrices: () => { P = null; }, isAdmin: () => !!(D && D.me.role === '管理者'),
    // 登入過期時不要整頁登出：holdLogout(fn) fn() 回傳 true＝現在有不能丟的工作；onRenew(cb) 換到新憑證時呼叫
    hasSec: (id) => hasSec(id), noRepl: noRepl, loadEol: loadEol, eolOf: (model) => { if (!EOL) return null; const k = mk_(model); return EOL.rows.find((x) => mk_(x.model) === k) || null; }, eolState: eolState,
    startViewAs: startViewAs, viewingAs: () => viewAs(),
    holdLogout: (fn) => holders.push(fn), onRenew: (cb) => renewCbs.push(cb), ensureFresh: ensureFresh, tokenLeft: tokenLeft, needRelogin: needRelogin };
  // 從別的 App 切回來：憑證快到期就先換
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ensureFresh(10 * 60e3); });

  // 手機版不放大縮小：iPhone 會忽略 viewport 的 user-scalable，另外擋兩指縮放手勢；點兩下放大用 CSS touch-action 關掉
  ['gesturestart', 'gesturechange'].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', (e) => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
  document.addEventListener('DOMContentLoaded', () => { viewAsBar(); });
  document.addEventListener('DOMContentLoaded', () => { try { const s = JSON.parse(localStorage.getItem('gd_site') || 'null'); if (s) applySite(s); } catch (e) { /* 沒存過 */ } bind(); initGsi(); });
})();
