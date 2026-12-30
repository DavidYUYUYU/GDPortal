/* GD 業務總入口 — 帳號與權限（管理者）v0.8.1
 * 新增／修改／停用帳號，設定每個區塊誰能用。所有文字用 textContent。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  let box = null, A = null, J = null, tab = 'users', q = '';
  const WD = ['', '週一', '週二', '週三', '週四', '週五', '週六', '週日'];
  const ROLE_CLS = { 管理者: 'info', PM: 'busy', 業務: 'ok', 檢視者: 'muted' };
  const ROLE_DESC = { 業務: '一般業務：訂貨申請、查價、樣品、維修', PM: '負責品牌的訂貨、型號清單、停產清單', 管理者: '全部權限，含帳號與權限管理', 檢視者: '只能看，不能送單或修改' };

  async function load() {
    const el = X().el;
    box.textContent = '';
    box.appendChild(header());
    box.appendChild(el('p', { class: 'muted', text: '載入中…' }));
    const isAdmin = X().me().role === '管理者';
    if (!isAdmin) { A = null; tab = 'join'; }   // 指定審核人（非管理者）只看得到加入申請
    try { if (isAdmin) A = await X().api('admin.list'); J = await X().api('join.list'); } catch (e) {
      box.textContent = ''; box.appendChild(header());
      box.appendChild(el('p', { class: 'warn', text: '載入失敗：' + e.message })); return;
    }
    render();
  }

  function header() {
    const el = X().el;
    return el('div', { class: 'sv-head' }, [
      el('button', { class: 'btn btn-outline', text: '← 首頁', onclick: () => { location.hash = ''; } }),
      el('h1', { text: X().me().role === '管理者' ? '帳號與權限' : '加入申請' }),
      el('button', { class: 'btn btn-ghost', text: '重新整理', onclick: load })
    ]);
  }

  const tag = (t, c) => X().el('span', { class: 'stag ' + (c || ''), text: t });
  const nameOf = (e) => { const u = A.users.find((x) => x.email === e); return u ? (u.name || u.email) : e; };
  const titleOf = (id) => { const p = A.perms.find((x) => x.id === id); return p ? p.title : id; };

  function render() {
    const el = X().el;
    closeModal();
    box.textContent = '';
    box.appendChild(header());
    const tabs = A ? [['users', '帳號', A.users.filter((u) => u.on).length], ['join', '加入申請', J ? J.pending.length : 0], ['perms', '區塊權限', 0], ['notify', '通知與排程', 0], ['site', '網站外觀', 0]]
      : [['join', '加入申請', J ? J.pending.length : 0]];
    box.appendChild(el('div', { class: 'seg sv-tabs', role: 'tablist' }, tabs.map((t) =>
      el('button', { class: tab === t[0] ? 'on' : '', role: 'tab', 'aria-selected': String(tab === t[0]), onclick: () => { tab = t[0]; render(); } },
        [t[1] + (t[2] ? '（' + t[2] + '）' : '')]))));
    const body = el('div', { class: 'panel sv-body' });
    box.appendChild(body);
    if (tab === 'join') joinTab(body); else if (tab === 'users') usersTab(body); else if (tab === 'perms') permsTab(body); else if (tab === 'site') siteTab(body); else notifyTab(body);
  }

  /* ---------- 加入申請：核准就自動建帳號 ---------- */

  function joinTab(body) {
    const el = X().el;
    if (!J.open) body.appendChild(el('p', { class: 'warn small', text: '目前「系統設定 → 開放加入申請」是「否」，新的人沒辦法送申請。' }));
    body.appendChild(el('p', { class: 'muted small', text: '不在名單的 Google 帳號登入後可以送出申請。核准＝自動新增帳號並寄 Email 通知他；拒絕也會寄信（可以寫原因）。' + (J.isAdmin ? '' : '你是指定審核人，只能給「業務」或「檢視者」角色。') }));
    if (!J.pending.length) body.appendChild(el('p', { class: 'muted', text: '目前沒有待審核的申請。' }));
    J.pending.forEach((p) => {
      const role = el('select', { 'aria-label': p.name + ' 的角色' }, J.roles.map((r) => el('option', { value: r, text: r + '　— ' + ROLE_DESC[r] })));
      role.value = '業務';
      const name = el('input', { maxlength: '40', 'aria-label': '姓名' }); name.value = p.name;
      const brands = el('input', { maxlength: '200', placeholder: '空白＝全部，例如 Shure,ifi', 'aria-label': '可訂貨品牌' });
      const cks = (J.brands || []).map((b) => { const c = el('input', { type: 'checkbox' }); return [b.brand, c, el('label', { class: 'ck' }, [c, b.brand])]; });
      const pm = el('div', { class: 'field' }, [el('label', { text: '負責訂貨的品牌（訂貨 PM）' }), el('div', { class: 'nrow' }, cks.map((x) => x[2]))]);
      const syncPm = () => { pm.hidden = !(J.isAdmin && cks.length && (role.value === 'PM' || role.value === '管理者')); };
      role.addEventListener('change', syncPm); syncPm();
      // 管理者核准時可以順便設定他看得到哪些區塊（指定審核人沒有這個權限，照角色）
      const jov = {};
      let sb = null;
      if (J.isAdmin && A) {
        sb = secBox(() => ({ email: p.email, role: role.value }), jov);
        role.addEventListener('change', () => sb._redraw());
      }
      const sbWrap = sb ? el('details', { class: 'usec-fold' }, [el('summary', { text: '設定可以看的區塊（不設定＝跟著角色）' }), sb]) : null;
      const ok = el('button', { class: 'btn btn-primary', text: '核准加入' });
      const no = el('button', { class: 'btn btn-ghost', text: '拒絕' });
      ok.addEventListener('click', async () => {
        if (role.value === '管理者' && !window.confirm('要給 ' + p.email + '「管理者」權限？管理者可以改所有帳號和權限。')) return;
        ok.disabled = no.disabled = true;
        try {
          J = await X().api('join.approve', { email: p.email, name: name.value.trim(), role: role.value, brands: brands.value.trim(), pmBrands: pm.hidden ? undefined : cks.filter((x) => x[1].checked).map((x) => x[0]) });
          if (Object.keys(jov).length) await X().api('admin.saveUserSec', { email: p.email.toLowerCase(), ov: jov });
          X().toast('已核准，已寄 Email 通知 ' + (name.value.trim() || p.email));
          if (A) A = await X().api('admin.list');
          render();
        } catch (e) { X().toast(e.message); ok.disabled = no.disabled = false; }
      });
      no.addEventListener('click', async () => {
        const why = window.prompt('拒絕 ' + p.name + '（' + p.email + '）的申請。\n要告訴他原因嗎？（可以空白，會寫在通知信裡）', '');
        if (why === null) return;
        ok.disabled = no.disabled = true;
        try { J = await X().api('join.reject', { email: p.email, reason: why.trim() }); X().toast('已拒絕'); render(); }
        catch (e) { X().toast(e.message); ok.disabled = no.disabled = false; }
      });
      body.appendChild(el('div', { class: 'nrule' }, [
        el('div', { class: 'nrule-top' }, [el('b', { text: p.name + '　' + p.email }), el('span', { class: 'muted small', text: '申請時間 ' + p.at })]),
        p.note ? el('p', { class: 'small', text: '說明：' + p.note }) : null,
        el('div', { class: 'grid2' }, [field('姓名', name), field('角色', role), field('可訂貨品牌', brands)]),
        pm,
        sbWrap,
        el('div', { class: 'admin-act' }, [ok, no])
      ]));
    });
    if (J.done.length) {
      body.appendChild(el('div', { class: 'label', text: '最近處理過的' }));
      body.appendChild(el('div', { class: 'rows' }, J.done.map((d) => el('div', { class: 'srow' }, [
        el('div', { class: 'srow-main' }, [el('b', { text: d.name + '　' + d.email }),
          el('span', { class: 'muted small', text: d.byAt + '｜' + d.by + (d.role ? '｜角色 ' + d.role : '') + (d.reason ? '｜' + d.reason : '') })]),
        tag(d.status, d.status === '已核准' ? 'ok' : 'bad')]))));
    }
  }

  /* ---------- 帳號 ---------- */

  function usersTab(body) {
    const el = X().el;
    body.appendChild(el('p', { class: 'muted small', text: '名單上而且「啟用」的 Google 帳號才登入得了。不再使用的帳號請停用，不要刪除，這樣稽核紀錄還對得起來。' }));
    body.appendChild(el('div', { class: 'admin-act' }, [el('button', { class: 'btn btn-primary', text: '＋ 新增帳號', onclick: () => userForm(null) })]));
    const input = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋姓名、Email、角色', 'aria-label': '搜尋帳號', maxlength: '60', value: q, autocomplete: 'off', autocapitalize: 'off' });
    body.appendChild(input);
    const list = el('div', { class: 'rows' });
    body.appendChild(list);
    function draw() {
      list.textContent = '';
      let L = A.users.slice();
      const toks = q.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (toks.length) L = X().rank(L, toks, (u) => [[u.name, 2], [u.email, 2], [u.role, 1], [u.note, 1]], 500).map((x) => x.it);
      else L.sort((a, b) => (b.on - a.on) || a.role.localeCompare(b.role) || (a.name || a.email).localeCompare(b.name || b.email));
      if (!L.length) list.appendChild(el('p', { class: 'muted small', text: '找不到符合的帳號' }));
      L.forEach((u) => list.appendChild(el('div', { class: 'srow' }, [
        el('button', { class: 'srow-main', onclick: () => userForm(u) }, [
          el('b', { text: u.name || '（未填姓名）' }),
          el('span', { class: 'muted small', text: u.email + (u.pmOf && u.pmOf.length ? '｜訂貨 PM：' + u.pmOf.join('、') : '') + (u.brands ? '｜可訂貨：' + u.brands : '') + '｜可用 ' + u.sections.length + ' 個區塊' })
        ]),
        tag(u.role || '未設定', ROLE_CLS[u.role]),
        u.ov && Object.keys(u.ov).length ? tag('個別設定 ' + Object.keys(u.ov).length + ' 項', 'warn') : null,
        u.on ? null : tag('停用', 'bad')
      ])));
    }
    let tm;
    input.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { q = input.value; draw(); }, 150); });
    draw();
  }

  function field(label, input, hint) {
    const el = X().el;
    return el('div', { class: 'field' }, [el('label', { text: label }), input, hint ? el('span', { class: 'muted small', text: hint }) : null]);
  }
  function inp(id, val, attrs) { const n = X().el('input', Object.assign({ id: id, maxlength: '120' }, attrs || {})); n.value = val || ''; return n; }
  const v = (id) => { const n = document.getElementById(id); return n ? n.value.trim() : ''; };

  function userForm(u) {
    const el = X().el;
    const isNew = !u;
    const role = el('select', { id: 'au-role' }, A.roles.map((r) => el('option', { value: r, text: r + '　— ' + ROLE_DESC[r] })));
    role.value = u ? (A.roles.indexOf(u.role) >= 0 ? u.role : '業務') : '業務';
    const on = el('input', { type: 'checkbox', id: 'au-on' }); on.checked = u ? u.on : true;
    // 負責訂貨品牌：勾了就等於把他的 Email 填進「通知設定 → 品牌與訂貨 PM」
    const mine = u ? (u.pmOf || []) : [];
    const pmCks = (A.orderBrands || []).map((b) => {
      const c = el('input', { type: 'checkbox', 'aria-label': '負責 ' + b.brand }); c.checked = mine.indexOf(b.brand) >= 0;
      return [b.brand, c, el('label', { class: 'ck' }, [c, b.brand + (b.on ? '' : '（停用中）')])];
    });
    const pmBox = el('div', { class: 'field' }, [
      el('div', { class: 'label', text: '負責訂貨的品牌（訂貨 PM）' }),
      pmCks.length ? el('div', { class: 'nrow' }, pmCks.map((x) => x[2])) : el('p', { class: 'muted small', text: '還沒有訂貨品牌，請到「業務訂貨 → 通知設定」新增。' }),
      el('p', { class: 'muted small', text: '勾選＝這個人是該品牌的訂貨 PM：會收到該品牌的新申請／急件通知，可以處理訂單、管理型號清單與停產清單。等同「通知設定 → 品牌與訂貨 PM」填他的 Email，兩邊會同步。' })
    ]);
    const syncPm = () => { pmBox.hidden = !(role.value === 'PM' || role.value === '管理者'); };
    role.addEventListener('change', syncPm); syncPm();
    const kids = [
      field('Google 帳號 Email *', inp('au-email', u ? u.email : '', { type: 'email', autocomplete: 'off', autocapitalize: 'off', readonly: u ? true : null, placeholder: 'name@gmail.com' }),
        isNew ? '要跟他登入用的 Google 帳號一模一樣' : 'Email 不能改；換帳號請新增一筆，舊的停用'),
      field('姓名', inp('au-name', u ? u.name : '', { maxlength: '40', placeholder: '首頁會顯示「午安，姓名」' })),
      field('角色', role),
      field('可訂貨品牌', inp('au-brands', u ? u.brands : '', { maxlength: '200', placeholder: '空白＝全部，例如 Shure,ifi' })),
      pmBox,
      field('備註', inp('au-note', u ? u.note : '', { maxlength: '200' })),
      el('label', { class: 'ck', for: 'au-on' }, [on, '啟用（取消勾選＝停用，馬上不能登入）'])
    ];
    // 可以看的區塊：每個區塊「跟著角色／開給他／不給他」，只影響這個人
    const ov = u ? Object.assign({}, u.ov || {}) : {};
    const ov0 = JSON.stringify(u ? u.ov || {} : {});
    const sb = secBox(() => ({ email: u ? u.email : v('au-email'), role: role.value }), ov);
    // 用他的身分預覽：看他登入後看到的畫面（唯讀、30 分鐘）；自己就不用
    const me = (X().me() || {}).email;
    if (u && u.on && u.email !== me && X().startViewAs) kids.push(el('div', { class: 'field va-start' }, [
      el('button', { type: 'button', class: 'btn eol-b-up', text: '👁 用他的身分預覽', onclick: () => {
        if (window.confirm('用「' + (u.name || u.email) + '」的身分預覽？\n\n・畫面、區塊、資料都照他的權限顯示\n・全程唯讀，送出、修改、刪除都會被擋下\n・30 分鐘自動結束，會記在稽核紀錄\n\n（有改到一半的設定請先儲存）')) X().startViewAs(u);
      } }),
      el('span', { class: 'small muted', text: '照他目前「已儲存」的權限，唯讀、30 分鐘' })]));
    role.addEventListener('change', () => sb._redraw());
    kids.push(sb);
    kids.push(el('div', { class: 'mact' }, [
      el('button', { class: 'btn btn-ghost', text: '取消', onclick: closeModal }),
      el('button', { class: 'btn btn-primary', text: isNew ? '新增' : '儲存', onclick: async (e) => {
        const d = { isNew: isNew, email: v('au-email'), name: v('au-name'), role: role.value, brands: v('au-brands'), note: v('au-note'), on: on.checked , pmBrands: pmBox.hidden ? [] : pmCks.filter((x) => x[1].checked).map((x) => x[0]) };
        if (pmBox.hidden && mine.length && !window.confirm('角色改成「' + role.value + '」會把他從 ' + mine.join('、') + ' 的訂貨 PM 拿掉，確定？')) return;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) { X().toast('Email 格式不對'); return; }
        if (u && u.on && !d.on && !window.confirm('停用 ' + (u.name || u.email) + '？停用後馬上不能登入。')) return;
        e.target.disabled = true;
        try {
          A = await X().api('admin.saveUser', d);
          if (JSON.stringify(ov) !== ov0) A = await X().api('admin.saveUserSec', { email: d.email.toLowerCase(), ov: ov });
          X().toast(isNew ? '已新增，對方用這個 Google 帳號登入就可以了' : '已儲存'); render();
        }
        catch (err) { X().toast(err.message); e.target.disabled = false; }
      } })
    ]));
    modal(isNew ? '新增帳號' : (u.name || u.email), kids);
    // 新帳號：有些區塊是「指定帳號」，打完 Email 才知道看不看得到
    const ei = document.getElementById('au-email'); if (isNew && ei) ei.addEventListener('input', () => sb._redraw());
  }

  /** 帳號表單裡的「可以看的區塊」：ov 是這個人的個別設定（會直接改這個物件，按儲存才送出） */
  const SENS_SEC = ['inventory', 'customer', 'si', 'stocklevel', 'receivables'];
  /** 「跟著角色」時看不看得到：跟後端 allowedSectionsRaw_ 同一套規則（新帳號、或表單裡改了角色時用） */
  function baseFor(email, role) {
    const e = String(email || '').trim().toLowerCase();
    const one = (p) => {
      if (!p.hasRow) return p.id === 'receiving' ? role === '管理者' || role === 'PM' : p.on;
      if (!p.on) return false;
      if (p.emails.length) return p.emails.indexOf(e) >= 0;
      return !p.roles.length || p.roles.indexOf(role) >= 0;
    };
    const ok = A.perms.filter(one).map((p) => p.id);
    // 停產清單：權限表沒設定 → 跟著核心功能（跟後端一樣）
    const pe = A.perms.find((p) => p.id === 'eol');
    if (pe && !pe.hasRow) { const i = ok.indexOf('eol'); if (i >= 0) ok.splice(i, 1); if (ok.indexOf('core') >= 0) ok.push('eol'); }
    return ok;
  }
  /** 「可以看的區塊」：ov 是這個人的個別設定（會直接改這個物件，按儲存／核准才送出）；ctx() 回傳目前表單的 email、角色 */
  function secBox(ctx, ov) {
    const el = X().el;
    const rows = el('div', { class: 'usec' });
    const OPTS = [['', '跟著角色'], ['on', '開給他'], ['off', '不給他']];
    const draw = () => {
      rows.textContent = '';
      const c = ctx(), base = baseFor(c.email, c.role);
      A.perms.forEach((p) => {
        const cur = ov[p.id] || '';
        let can = cur ? cur === 'on' : base.indexOf(p.id) >= 0;
        if (p.id === 'eol' && !cur && !p.hasRow) can = ov.core ? ov.core === 'on' : base.indexOf('core') >= 0;   // 沒設定＝跟著核心功能
        const seg = el('div', { class: 'usec-seg', role: 'group', 'aria-label': p.title }, OPTS.map(([k, t]) => el('button', { type: 'button', class: 'usec-b' + (cur === k ? ' on' : ''), 'aria-pressed': String(cur === k), text: t,
          onclick: () => { if (k) ov[p.id] = k; else delete ov[p.id]; draw(); } })));
        const sens = SENS_SEC.indexOf(p.id) >= 0;
        rows.appendChild(el('div', { class: 'usec-row' + (cur ? ' set' : '') }, [
          el('span', { class: 'usec-t' + (sens ? ' sens' : '') }, [p.title, sens ? el('span', { class: 'usec-tag', text: '敏感' }) : null]),
          seg,
          el('span', { class: 'usec-r ' + (can ? 'ok' : 'no'), text: can ? '看得到' : '看不到' })]));
      });
    };
    draw();
    const reset = el('button', { type: 'button', class: 'btn btn-outline btn-sm', text: '全部恢復跟著角色', onclick: () => { Object.keys(ov).forEach((k) => delete ov[k]); draw(); } });
    const box = el('div', { class: 'field' }, [
      el('div', { class: 'usec-hd' }, [el('div', { class: 'label', text: '可以看的區塊' }), reset]),
      rows,
      el('p', { class: 'muted small', text: '「跟著角色」照「區塊權限」分頁的設定，改上面的角色會跟著變；個別設定只影響這個人。' })]);
    box._redraw = draw;
    return box;
  }

  /* ---------- 網站外觀：左上角名稱、副標、Logo ---------- */

  async function siteTab(body) {
    const el = X().el;
    body.appendChild(el('p', { class: 'muted small', text: '載入中…' }));
    let S;
    try { S = await X().api('admin.site'); } catch (e) { body.textContent = '讀取失敗：' + e.message; return; }
    body.textContent = '';
    body.appendChild(el('p', { class: 'muted small', text: '改左上角的名稱和圖片，所有人重新整理後就會看到（登入畫面也會換）。圖片會自動縮成 128×128，存在試算表，不用另外放雲端。' }));
    let logo = S.logo || '';
    const name = el('input', { value: S.name, maxlength: '30', id: 'st-name' });
    const sub = el('input', { value: S.sub, maxlength: '40', id: 'st-sub' });
    const mark = el('span', { class: 'logo-mark' });
    const pb = el('b'), ps = el('small');
    const prev = el('div', { class: 'site-prev' }, [el('span', { class: 'logo' }, [mark, el('span', { class: 'logo-text' }, [pb, ps])])]);
    function draw() {
      mark.textContent = ''; mark.classList.toggle('img', !!logo);
      if (logo) mark.appendChild(el('img', { src: logo, alt: '' }));
      else mark.textContent = ((name.value || 'GD').match(/[A-Za-z0-9]+|[^\sA-Za-z0-9]/g) || ['GD'])[0].slice(0, 2).toUpperCase();
      pb.textContent = name.value || 'GD audio'; ps.textContent = sub.value;
      try { lDraw(); } catch (e) { /* 登入畫面預覽還沒建好 */ }
    }
    name.addEventListener('input', draw); sub.addEventListener('input', draw);
    const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', hidden: true, 'aria-label': '選擇 Logo 圖片' });
    file.addEventListener('change', async () => {
      const f = file.files[0]; file.value = '';
      if (!f) return;
      if (f.size > 5 * 1024 * 1024) { X().toast('圖片超過 5MB，請換小一點的'); return; }
      try { logo = await shrink(f); draw(); X().toast('已換上預覽，按「儲存」才會生效'); }
      catch (e) { X().toast('讀不了這張圖：' + e.message); }
    });
    body.appendChild(el('div', { class: 'label', text: '預覽' }));
    body.appendChild(prev);
    body.appendChild(el('div', { class: 'admin-act' }, [
      el('button', { class: 'btn btn-outline', text: '上傳 Logo 圖片', onclick: () => file.click() }),
      el('button', { class: 'btn btn-ghost', text: '改回文字 Logo', onclick: () => { logo = ''; draw(); } }), file
    ]));
    body.appendChild(el('p', { class: 'muted small', text: '建議用背景透明的 PNG，橫的、方的都可以（會照原本比例顯示）。沒有圖片時，會用名稱的前兩個字母當 Logo。' }));
    // Logo 大小：頂端列、登入畫面分開調；Logo 已有品牌字可以藏文字
    const lst = Object.assign({ h: 40, lh: 72, hideText: false }, S.logoStyle || {});
    const lsApply = () => { X().applyLogoStyle(lst, prev); try { X().applyLogoStyle(lst, lPrev); } catch (e) { /* 登入預覽還沒建好 */ } };
    const lsRng = (label, key, lo, hi, step) => {
      const v = el('span', { class: 'small', text: lst[key] + 'px' });
      const r = el('input', { type: 'range', min: String(lo), max: String(hi), step: String(step), 'aria-label': label });
      r.value = String(lst[key]);
      r.addEventListener('input', () => { lst[key] = Math.round(Number(r.value)); v.textContent = lst[key] + 'px'; lsApply(); });
      return el('div', { class: 'nrow' }, [el('span', { class: 'small', text: label }), r, v]);
    };
    const hideCk = el('input', { type: 'checkbox', 'aria-label': 'Logo 已含品牌字，隱藏文字名稱' }); hideCk.checked = !!lst.hideText;
    hideCk.addEventListener('change', () => { lst.hideText = hideCk.checked; lsApply(); });
    body.appendChild(lsRng('頂端列 Logo 高度', 'h', 28, 64, 2));
    body.appendChild(el('label', { class: 'ck' }, [hideCk, 'Logo 已含品牌字（不顯示旁邊的名稱和副標）']));
    // 配色：改了馬上套到整個網頁預覽，按「儲存」才會存到後端
    const DEF = { primary: '#14181F', onPrimary: '#FFFFFF', ink: '#14181F', muted: '#5B6472', bg: '#F4F5F7', card: '#FFFFFF', link: '#1D4ED8', line: '#E3E6EB' };
    const LBL = { primary: '主要按鈕、已選取的分頁', onPrimary: '主要按鈕上的文字', ink: '內文文字', muted: '次要文字（說明、小字）', bg: '頁面背景', card: '卡片背景', link: '連結文字', line: '框線' };
    const PRE = [['預設黑', {}], ['Shure 藍', { primary: '#0A3D91', link: '#0A3D91' }], ['深綠', { primary: '#14532D', link: '#15803D' }], ['酒紅', { primary: '#7F1D1D', link: '#B91C1C' }]];
    let theme = Object.assign({}, S.theme || {});
    const cur = (k) => theme[k] || DEF[k];
    const lum = (h) => { const c = [1, 3, 5].map((i) => { const v = parseInt(h.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const warn = el('p', { class: 'small warn', role: 'status' });
    const inputs = {};
    function preview() {
      X().applyTheme(theme);
      const bad = [];
      if (ratio(cur('primary'), cur('onPrimary')) < 4.5) bad.push('主要按鈕的文字跟底色太接近');
      if (ratio(cur('ink'), cur('card')) < 4.5) bad.push('內文文字跟卡片背景太接近');
      if (ratio(cur('muted'), cur('card')) < 3) bad.push('次要文字太淡');
      if (ratio(cur('link'), cur('card')) < 3) bad.push('連結顏色太淡');
      warn.textContent = bad.length ? '⚠ ' + bad.join('、') + '，有些人會看不清楚' : '';
    }
    const grid = el('div', { class: 'theme-grid' }, Object.keys(DEF).map((k) => {
      const i = el('input', { type: 'color', value: cur(k), 'aria-label': LBL[k] });
      i.addEventListener('input', () => { theme[k] = i.value.toUpperCase(); preview(); });
      inputs[k] = i;
      return el('label', {}, [i, LBL[k]]);
    }));
    const setAll = (t) => { theme = Object.assign({}, t); Object.keys(inputs).forEach((k) => { inputs[k].value = cur(k); }); preview(); };
    body.appendChild(el('div', { class: 'label', text: '配色（整個網頁）' }));
    body.appendChild(el('p', { class: 'muted small', text: '改了馬上套用在整個網頁讓你看效果；按下面「儲存」後所有人都會換。顏色太接近會提醒。背景建議用淺色（輸入框、表格是白底，深色背景會不協調）。' }));
    body.appendChild(el('div', { class: 'presets' }, PRE.map((p) => el('button', { type: 'button', onclick: () => setAll(p[1]) },
      [(() => { const d = el('i'); d.style.background = p[1].primary || DEF.primary; return d; })(), p[0]]))));
    body.appendChild(grid);
    body.appendChild(warn);
    body.appendChild(el('div', { class: 'admin-act' }, [el('button', { class: 'btn btn-ghost', text: '恢復預設配色', onclick: () => setAll({}) }),
      el('button', { class: 'btn btn-ghost', text: '還原成已儲存的', onclick: () => setAll(S.theme || {}) })]));
    // 訂貨卡片：標題列底色、品牌用 Logo 或文字、型號用表格或一行
    const card = Object.assign({ head: '#E6F1FB', brand: 'logo', items: 'table', blogo: 44, bpos: 'left', bw: 240, bh: 130, pmside: 'same', hlogo: 24 }, S.card || {});
    const seg = (opts, key) => { const box = el('div', { class: 'presets' }); const draw = () => { box.textContent = ''; opts.forEach((o) => box.appendChild(el('button', { type: 'button', class: card[key] === o[0] ? 'on' : '', 'aria-pressed': String(card[key] === o[0]), onclick: () => { card[key] = o[0]; draw(); syncHead(); } }, [o[1]]))); }; draw(); return box; };
    const headPick = el('input', { type: 'color', value: card.head === 'none' ? '#FFFFFF' : card.head, 'aria-label': '自訂標題列底色' });
    headPick.addEventListener('input', () => { card.head = headPick.value.toUpperCase(); syncHead(); });
    const headSeg = seg([['#E6F1FB', '淡藍'], ['#FAEEDA', '淡黃'], ['#EFEFEF', '淡灰'], ['none', '不要底色']], 'head');
    const demo = el('div', { class: 'ocard-hd' }, [el('b', { text: 'R20261218-001' }), el('span', { text: 'Shure ｜' }), el('b', { text: '2026-12-18' })]);
    function syncHead() { demo.style.background = card.head === 'none' ? 'transparent' : card.head; if (card.head !== 'none') headPick.value = card.head; }
    body.appendChild(el('div', { class: 'label', text: '訂貨卡片' }));
    body.appendChild(el('p', { class: 'muted small', text: '每張訂貨單最上面那條標題列的底色，用來分清楚每一筆；品牌 Logo 在「業務訂貨 → 型號清單」選品牌後上傳。' }));
    body.appendChild(el('div', { class: 'nrow' }, [el('span', { class: 'small', text: '標題列底色' }), headSeg, headPick]));
    body.appendChild(demo); syncHead();
    body.appendChild(el('div', { class: 'nrow' }, [el('span', { class: 'small', text: '品牌顯示' }), seg([['logo', 'Logo（沒上傳的品牌顯示文字）'], ['text', '文字']], 'brand')]));
    body.appendChild(el('div', { class: 'nrow' }, [el('span', { class: 'small', text: '型號顯示' }), seg([['table', '表格'], ['line', '一行']], 'items')]));
    // 品牌區塊（新增申請選品牌那排）＋標題列 Logo 大小
    const rng = (label, key, lo, hi, step) => {
      const v = el('span', { class: 'small', text: card[key] + 'px' });
      const r = el('input', { type: 'range', min: String(lo), max: String(hi), step: String(step), 'aria-label': label });
      r.value = String(card[key]);
      r.addEventListener('input', () => { card[key] = Math.round(Number(r.value)); v.textContent = card[key] + 'px'; });
      return el('div', { class: 'nrow' }, [el('span', { class: 'small', text: label }), r, v]);
    };
    body.appendChild(el('div', { class: 'label', text: '品牌區塊（新增申請選品牌）' }));
    body.appendChild(rng('Logo 大小', 'blogo', 20, 90, 2));
    body.appendChild(el('div', { class: 'nrow' }, [el('span', { class: 'small', text: 'Logo 位置' }), seg([['left', '靠左'], ['center', '置中'], ['right', '靠右']], 'bpos')]));
    body.appendChild(rng('區塊寬度', 'bw', 180, 320, 10));
    body.appendChild(rng('區塊高度', 'bh', 90, 200, 5));
    body.appendChild(el('div', { class: 'nrow' }, [el('span', { class: 'small', text: 'PM 文字' }), seg([['same', '跟 Logo 同側'], ['left', '靠左']], 'pmside')]));
    body.appendChild(rng('標題列 Logo 大小', 'hlogo', 16, 40, 2));

    // 品牌風格：某個品牌的訂貨畫面用自己的顏色（例如 Shure：黑＋螢光綠、直角），一眼就知道在訂哪個牌子
    const BT_DEF = { on: false, dark: '#000000', accent: '#B2FF33', gray: '#F2F2F2', square: true };
    const SHURE_DEF = { on: true, dark: '#000000', nav: '#000000', accent: '#B2FF33', gray: '#F2F2F2', square: true };
    const IFI_DEF = { on: true, dark: '#0F3D4C', nav: '#2F6F83', accent: '#C27A4A', gray: '#EEF1F3', square: false };
    card.bt = Object.assign({}, card.bt || {});
    const btBrands = ((A && A.orderBrands) || []).map((x) => x.brand).filter(Boolean);
    Object.keys(card.bt).forEach((b) => { if (btBrands.indexOf(b) < 0) btBrands.push(b); });
    if (!btBrands.length) btBrands.push('Shure');
    body.appendChild(el('div', { class: 'label', text: '品牌風格（訂貨頁）' }));
    body.appendChild(el('p', { class: 'muted small', text: '開了的品牌，在訂貨頁選到它時，品牌方塊、類別列、型號方塊、送出列和訂貨卡片都換成這組顏色；沒開的品牌維持原本樣子。重點色上的字會自動選黑或白，確保看得清楚。' }));
    const btBox = el('div', { class: 'bt-admin' });
    body.appendChild(btBox);
    function btDemo(b, t) {
      const d = el('div', { class: 'bt bt-demo' }, [
        el('div', { class: 'bsel' }, [el('div', { class: 'bsel-b bt-b on' }, [el('b', { text: b }), el('span', { class: 'small', text: '負責 PM：David Yu' })])]),
        el('div', { class: 'chips catchips' }, ['耳機', '無線', '配件'].map((c, i) => el('span', { class: 'chip' + (i ? '' : ' on'), text: c }))),
        el('div', { class: 'rows res' }, ['SE215SPE-A', 'MV7+'].map((m) => el('div', { class: 'pick' }, [el('b', { text: m }), el('span', { class: 'muted small', text: '品名' }), el('span', { class: 'plus', text: '＋' })]))),
        el('div', { class: 'sendbar' }, [el('span', { class: 'sendbar-t', text: '已選 2 個型號・共 3 件' }), el('span', { class: 'btn btn-primary big', text: '送出申請' })]),
        el('div', { class: 'ocard bt' }, [el('div', { class: 'ocard-hd' }, [el('b', { class: 'oid', text: 'R20261221-001' }), el('span', { class: 'btext', text: b }), el('span', { class: 'stag info', text: '已下訂' })]),
          el('table', { class: 'oitems' }, [el('thead', {}, [el('tr', {}, ['型號', '申請', '下訂'].map((h) => el('th', { text: h })))]), el('tbody', {}, [el('tr', {}, ['SE215SPE-A', '1', '1'].map((v) => el('td', { text: v })))])])])
      ]);
      X().applyBt(d, t); d.querySelectorAll('.ocard.bt,.bsel-b').forEach((n) => X().applyBt(n, t));
      return d;
    }
    function btDraw() {
      btBox.textContent = '';
      btBrands.forEach((b) => {
        const t = Object.assign({}, !card.bt[b] ? (b === 'Shure' ? SHURE_DEF : /^ifi$/i.test(b) ? IFI_DEF : BT_DEF) : BT_DEF, card.bt[b] || {});
        if (!t.nav) t.nav = t.dark;
        card.bt[b] = t;
        const on = el('input', { type: 'checkbox', 'aria-label': b + ' 用品牌風格' }); on.checked = !!t.on;
        const demo = t.on ? btDemo(b, t) : null;
        const redraw = () => { if (!t.on) return; const n = btDemo(b, t); wrap.querySelector('.bt-demo').replaceWith(n); };
        const pick = (k, label) => { const i = el('input', { type: 'color', value: t[k], 'aria-label': b + ' ' + label });
          i.addEventListener('input', () => { t[k] = i.value.toUpperCase(); redraw(); }); return el('label', {}, [i, label]); };
        const sq = el('input', { type: 'checkbox', 'aria-label': b + ' 直角' }); sq.checked = t.square !== false;
        sq.addEventListener('change', () => { t.square = sq.checked; redraw(); });
        on.addEventListener('change', () => { t.on = on.checked; btDraw(); });
        const wrap = el('div', { class: 'bt-row' }, [
          el('label', { class: 'ck' }, [on, el('b', { text: b }), el('span', { class: 'muted small', text: t.on ? '　用品牌風格' : '　維持原本樣子' })]),
          t.on ? el('div', { class: 'theme-grid' }, [pick('dark', '主色（標題列、送出列）'), pick('nav', '類別列底色'), pick('accent', '重點色（選中、狀態、送出）'), pick('gray', '型號區底色')]) : null,
          t.on ? el('div', { class: 'admin-act' }, [el('label', { class: 'ck' }, [sq, '直角（不要圓角）']),
            el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: '套用 Shure 風格（黑＋螢光綠）', onclick: () => { Object.assign(t, SHURE_DEF); btDraw(); } }),
            el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: '套用 ifi 風格（石油藍＋銅色）', onclick: () => { Object.assign(t, IFI_DEF); btDraw(); } })]) : null,
          demo
        ]);
        btBox.appendChild(wrap);
      });
    }
    btDraw();
    // 庫存水位卡片：字體、顏色全部可自訂，旁邊即時預覽
    const SLD = { slName: '#14181F', slNum: '#14181F', slHead: '#EFF1F4', slHeadInk: '#5B6472', slBad: '#B91C1C', slNear: '#B45309', slOk: '#15803D', slCfgBg: '#E6F1FB', slCfgInk: '#0C447C', slNumSize: 15, slNameSize: 17 };
    const SLL = { slName: '型號文字', slNum: '數字文字', slHead: '欄名底色', slHeadInk: '欄名文字、單位', slBad: '低於水位（紅條、缺貨數字）', slNear: '接近水位', slOk: '正常', slCfgBg: '設定區底色', slCfgInk: '設定區文字' };
    Object.keys(SLD).forEach((k) => { if (card[k] === undefined) card[k] = SLD[k]; });
    const slDemo = el('div', { class: 'sl-demo' });
    const SAMPLE = [{ model: 'SE215SPE-A', yq: 210, last: 179, avg: 18, lead: 2, safety: 36, manual: false, stock: 0, found: true, cover: 0, gap: 36, status: '低於水位', leadFrom: '' },
      { model: 'MV7+', yq: 46, last: 12, avg: 3.9, lead: 2, safety: 8, manual: false, stock: 9, found: true, cover: 2.3, gap: 0, status: '接近水位', leadFrom: '' }];
    function slDraw() {
      const SL = window.GDStockLevel; slDemo.textContent = '';
      if (!SL || !SL.card) { slDemo.appendChild(el('p', { class: 'muted small', text: '（預覽載入中）' })); return; }
      SL.applyStyle(slDemo, card);
      SAMPLE.forEach((r) => {
        const c = SL.card(r);
        const band = el('div', { class: 'sl-cfg' }, [el('button', { type: 'button', class: 'sl-cfg-btn', text: '⚙ 設定交期／水位' })]);
        band.firstChild.addEventListener('click', () => { band.classList.toggle('open'); band.firstChild.textContent = band.classList.contains('open') ? '▲ 收起設定' : '⚙ 設定交期／水位'; });
        c.appendChild(band); slDemo.appendChild(c);
      });
    }
    const slInputs = {};
    const slGrid = el('div', { class: 'theme-grid' }, Object.keys(SLL).map((k) => {
      const i = el('input', { type: 'color', value: card[k], 'aria-label': SLL[k] });
      i.addEventListener('input', () => { card[k] = i.value.toUpperCase(); slDraw(); });
      slInputs[k] = i;
      return el('label', {}, [i, SLL[k]]);
    }));
    const slRng = (label, key, lo, hi) => {
      const v = el('span', { class: 'small', text: card[key] + 'px' });
      const r = el('input', { type: 'range', min: String(lo), max: String(hi), step: '1', 'aria-label': label });
      r.value = String(card[key]);
      r.addEventListener('input', () => { card[key] = Math.round(Number(r.value)); v.textContent = card[key] + 'px'; slDraw(); });
      slInputs[key] = r;
      return el('div', { class: 'nrow' }, [el('span', { class: 'small', text: label }), r, v]);
    };
    body.appendChild(el('div', { class: 'label', text: '庫存水位卡片' }));
    body.appendChild(el('p', { class: 'muted small', text: '每個型號卡片的字體大小和顏色；下面的範例會跟著變，可以點「⚙ 設定交期／水位」看展開的樣子。' }));
    body.appendChild(slGrid);
    body.appendChild(slRng('數字大小', 'slNumSize', 12, 24));
    body.appendChild(slRng('型號大小', 'slNameSize', 13, 26));
    body.appendChild(el('div', { class: 'admin-act' }, [el('button', { class: 'btn btn-ghost', text: '庫存水位恢復預設顏色', onclick: () => {
      Object.keys(SLD).forEach((k) => { card[k] = SLD[k]; if (slInputs[k]) { slInputs[k].value = String(SLD[k]); } });
      slInputs.slNumSize.nextSibling.textContent = SLD.slNumSize + 'px'; slInputs.slNameSize.nextSibling.textContent = SLD.slNameSize + 'px';
      slDraw();
    } })]));
    body.appendChild(slDemo);
    slDraw();
    // 登入畫面：大圖、歡迎文字、背景色（登入前就看得到，新裝置也一樣）
    let loginImg = S.loginImg || '', loginBg = S.loginBg || '';
    const ltext = el('input', { value: S.loginText || '', maxlength: '60', id: 'st-ltext', placeholder: '請用公司授權的 Google 帳號登入' });
    const lHero = el('img', { class: 'login-hero', alt: '' });
    const lMark = el('span', { class: 'logo-mark' }), lB = el('b'), lS = el('small'), lT = el('p', { class: 'muted' });
    const lCard = el('div', { class: 'login-card' }, [lHero, el('span', { class: 'logo' }, [lMark, el('span', { class: 'logo-text' }, [lB, lS])]), lT,
      el('span', { class: 'btn btn-outline', text: '使用 Google 帳戶登入' })]);
    const lPrev = el('div', { class: 'login-prev' }, [lCard]);
    const lBgPick = el('input', { type: 'color', value: loginBg || '#F4F5F7', 'aria-label': '自訂登入頁背景色' });
    function lDraw() {
      if (loginImg) { lHero.src = loginImg; lHero.hidden = false; } else { lHero.removeAttribute('src'); lHero.hidden = true; }
      lMark.textContent = ''; lMark.classList.toggle('img', !!logo);
      if (logo) lMark.appendChild(el('img', { src: logo, alt: '' }));
      else lMark.textContent = ((name.value || 'GD').match(/[A-Za-z0-9]+|[^\sA-Za-z0-9]/g) || ['GD'])[0].slice(0, 2).toUpperCase();
      lB.textContent = name.value || 'GD audio'; lS.textContent = sub.value;
      lT.textContent = ltext.value.trim() || '請用公司授權的 Google 帳號登入';
      if (loginBg) lPrev.style.background = loginBg; else lPrev.style.removeProperty('background');
    }
    ltext.addEventListener('input', lDraw); name.addEventListener('input', lDraw); sub.addEventListener('input', lDraw);
    lBgPick.addEventListener('input', () => { loginBg = lBgPick.value.toUpperCase(); lDraw(); });
    const lFile = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, 'aria-label': '選擇登入大圖' });
    lFile.addEventListener('change', async () => {
      const f = lFile.files[0]; lFile.value = '';
      if (!f) return;
      if (f.size > 15 * 1024 * 1024) { X().toast('圖片超過 15MB，請換小一點的'); return; }
      try { loginImg = await shrinkHero(f); lDraw(); X().toast('已換上預覽，按「儲存」才會生效'); }
      catch (e) { X().toast('讀不了這張圖：' + e.message); }
    });
    const LBGS = [['', '跟頁面一樣'], ['#E6F1FB', '淡藍'], ['#FAEEDA', '淡黃'], ['#14181F', '深黑']];
    const lBgSeg = el('div', { class: 'presets' });
    function lBgDraw() {
      lBgSeg.textContent = '';
      LBGS.forEach((o) => lBgSeg.appendChild(el('button', { type: 'button', class: loginBg === o[0] ? 'on' : '', 'aria-pressed': String(loginBg === o[0]), text: o[1],
        onclick: () => { loginBg = o[0]; if (o[0]) lBgPick.value = o[0]; lBgDraw(); lDraw(); } })));
    }
    lBgPick.addEventListener('input', lBgDraw);
    body.appendChild(el('div', { class: 'label', text: '登入畫面' }));
    body.appendChild(el('p', { class: 'muted small', text: '還沒登入的人看到的畫面。登入前就讀得到，新手機、同事第一次打開也一樣；只會給名稱、Logo、這張圖和文字，不會露出任何資料。圖片會自動縮到寬 720 以內並壓縮，建議用橫的照片。' }));
    lPrev.classList.add('sticky-prev');   // 預覽固定在上面，往下拉控制項時圖片一直看得到
    const lCtl = el('div', { class: 'login-ctl' });
    body.appendChild(el('div', { class: 'login-sec' }, [lPrev, lCtl]));
    lCtl.appendChild(el('div', { class: 'admin-act' }, [
      el('button', { class: 'btn btn-outline', text: '上傳登入大圖', onclick: () => lFile.click() }),
      el('button', { class: 'btn btn-ghost', text: '不要大圖', onclick: () => { loginImg = ''; lDraw(); } }), lFile
    ]));
    lCtl.appendChild(lsRng('登入畫面 Logo 高度', 'lh', 40, 140, 4));
    lCtl.appendChild(field('歡迎文字', ltext, '登入按鈕上面那行字，空白就用「請用公司授權的 Google 帳號登入」'));
    lCtl.appendChild(el('div', { class: 'nrow' }, [el('span', { class: 'small', text: '背景色' }), lBgSeg, lBgPick]));
    lBgDraw(); lDraw(); lsApply();
    body.appendChild(field('網站名稱', name, '左上角粗體那行，例如 GD audio'));
    body.appendChild(field('副標', sub, '名稱下面那行小字，例如 業務總入口'));
    const save = el('button', { class: 'btn btn-primary big', text: '儲存' });
    save.addEventListener('click', async () => {
      save.disabled = true;
      try {
        const t = {}; Object.keys(theme).forEach((k) => { if (theme[k] && theme[k] !== DEF[k]) t[k] = theme[k]; });
        const r = await X().api('admin.siteSave', { name: name.value.trim(), sub: sub.value.trim(), logo: logo, theme: t, card: card, loginImg: loginImg, loginText: ltext.value.trim(), loginBg: loginBg, logoStyle: lst });
        const st = X().site(); if (st) st.card = r.card;
        S = r;
        X().applySite(r); X().toast('已儲存，其他人重新整理後就會看到');
      } catch (e) { X().toast(e.message); }
      save.disabled = false;
    });
    body.appendChild(save);
    draw();
  }

  /** 登入大圖：寬最多 720、高最多 360，壓到 46KB 以內（試算表一格放得下） */
  function shrinkHero(f) {
    return new Promise((ok, bad) => {
      const img = new Image(), rd = new FileReader();
      img.onload = () => {
        const W = img.naturalWidth || 720, H = img.naturalHeight || 360;
        let k = Math.min(1, 720 / W, 360 / H);
        for (let t = 0; t < 6; t++) {
          const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
          const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
          for (const q of [0.8, 0.7, 0.6, 0.5]) {
            let out = c.toDataURL('image/webp', q);
            if (!/^data:image\/webp/.test(out)) out = c.toDataURL('image/jpeg', q);
            if (out.length <= 46000) { ok(out); return; }
          }
          k *= 0.8;   // 還是太大就再縮小一點
        }
        bad(new Error('壓縮後還是太大，請換一張比較簡單的圖'));
      };
      img.onerror = () => bad(new Error('不是可以開的圖片'));
      rd.onload = () => { img.src = rd.result; };
      rd.onerror = () => bad(new Error('讀檔失敗'));
      rd.readAsDataURL(f);
    });
  }

  /** Logo 圖片：照原本比例，高最多 160、寬最多 640（橫的 Logo 不會被裁成正方形），壓到 45KB 以內 */
  function shrink(f) {
    return new Promise((ok, bad) => {
      const img = new Image(), rd = new FileReader();   // 用 data URL（網頁的安全設定不允許 blob: 圖片）
      img.onload = () => {
        const W = img.naturalWidth || 160, H = img.naturalHeight || 160;
        let k = Math.min(1, 160 / H, 640 / W);
        for (let t = 0; t < 6; t++) {
          const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
          const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
          let out = c.toDataURL('image/png');                       // PNG 保留透明背景
          if (out.length > 45000) out = c.toDataURL('image/webp', 0.9);
          if (out.length <= 45000 && /^data:image\/(png|webp|jpeg)/.test(out)) { ok(out); return; }
          k *= 0.8;
        }
        bad(new Error('壓縮後還是太大'));
      };
      img.onerror = () => bad(new Error('不是可以開的圖片'));
      rd.onload = () => { img.src = rd.result; };
      rd.onerror = () => bad(new Error('讀檔失敗'));
      rd.readAsDataURL(f);
    });
  }

  /* ---------- 區塊權限 ---------- */

  function summary(p) {
    if (!p.on) return '關閉中，沒有人看得到';
    if (p.emails.length) return '只有：' + p.emails.map(nameOf).join('、');
    if (p.roles.length) return '角色：' + p.roles.join('、');
    return '所有人';
  }

  function permsTab(body) {
    const el = X().el;
    body.appendChild(el('p', { class: 'muted small', text: '每個區塊可以指定「角色」或「帳號」。有指定帳號時，只有那些人看得到（角色就不看了）；都沒指定＝所有啟用的帳號。' }));
    const list = el('div', { class: 'rows' });
    body.appendChild(list);
    A.perms.forEach((p) => {
      const n = A.users.filter((u) => u.on && u.sections.indexOf(p.id) >= 0).length;
      list.appendChild(el('div', { class: 'srow' }, [
        el('button', { class: 'srow-main', onclick: () => permForm(p) }, [
          el('b', { text: p.title }),
          el('span', { class: 'muted small', text: summary(p) + '｜目前 ' + n + ' 人可用' })
        ]),
        p.on ? (p.emails.length ? tag('指定帳號', 'busy') : p.roles.length ? tag('依角色', 'info') : tag('全部', 'ok')) : tag('關閉', 'bad')
      ]));
    });
  }

  function permForm(p) {
    const el = X().el;
    const on = el('input', { type: 'checkbox', id: 'ap-on' }); on.checked = p.on;
    const roleBoxes = A.roles.map((r) => { const c = el('input', { type: 'checkbox', value: r, id: 'ap-r-' + r }); c.checked = p.roles.indexOf(r) >= 0; return c; });
    const users = A.users.filter((u) => u.on || p.emails.indexOf(u.email) >= 0);
    const userBoxes = users.map((u, i) => { const c = el('input', { type: 'checkbox', value: u.email, id: 'ap-u-' + i }); c.checked = p.emails.indexOf(u.email) >= 0; return c; });
    const sensitive = ['inventory', 'customer', 'si', 'stocklevel', 'receivables'].indexOf(p.id) >= 0;
    modal(p.title, [
      sensitive ? el('p', { class: 'alert-bar', text: '這是敏感區塊（庫存、客戶、SI 毛利），建議用「指定帳號」只開給需要的人。' }) : null,
      el('label', { class: 'ck', for: 'ap-on' }, [on, '啟用這個區塊']),
      el('div', { class: 'label', text: '開放給哪些角色（都不勾＝全部角色）' }),
      el('div', { class: 'ck-grid' }, roleBoxes.map((c, i) => el('label', { class: 'ck', for: c.id }, [c, A.roles[i]]))),
      el('div', { class: 'label', text: '指定帳號（有勾就只有這些人，角色設定不看）' }),
      el('div', { class: 'ck-grid' }, userBoxes.map((c, i) => el('label', { class: 'ck', for: c.id }, [c, (users[i].name || users[i].email) + (users[i].on ? '' : '（停用）')]))),
      el('div', { class: 'mact' }, [
        el('button', { class: 'btn btn-ghost', text: '取消', onclick: closeModal }),
        el('button', { class: 'btn btn-primary', text: '儲存', onclick: async (e) => {
          const d = { id: p.id, on: on.checked, roles: roleBoxes.filter((c) => c.checked).map((c) => c.value), emails: userBoxes.filter((c) => c.checked).map((c) => c.value) };
          e.target.disabled = true;
          try { A = await X().api('admin.savePerm', d); X().toast('已儲存，同事重新整理頁面就會生效'); render(); }
          catch (err) { X().toast(err.message); e.target.disabled = false; }
        } })
      ])
    ], true);
  }

  /* ---------- 通知與排程 ---------- */

  function timeSel(j) {
    const el = X().el;
    const h = el('select', { 'aria-label': j.name + ' 幾點' }, Array.from({ length: 24 }, (_, i) => el('option', { value: String(i), text: String(i).padStart(2, '0') })));
    h.value = String(j.h);
    const m = el('select', { 'aria-label': j.name + ' 幾分' }, [0, 15, 30, 45].map((x) => el('option', { value: String(x), text: String(x).padStart(2, '0') })));
    m.value = String(j.m);
    const wd = j.type === 'weekly' ? el('select', { 'aria-label': j.name + ' 星期幾' }, [1, 2, 3, 4, 5, 6, 7].map((x) => el('option', { value: String(x), text: WD[x] }))) : null;
    if (wd) wd.value = String(j.wd || 1);
    const on = el('input', { type: 'checkbox', 'aria-label': j.name + ' 啟用' }); on.checked = j.on;
    const node = el('div', { class: 'nrow sched' }, [
      el('label', { class: 'ck' }, [on, '自動執行']),
      wd ? wd : el('span', { class: 'small muted', text: '每天' }),
      h, el('span', { text: '：' }), m,
      j.on && !j.running ? el('span', { class: 'small warn', text: '（還沒啟動，按儲存就會建立）' }) : null
    ]);
    const sync = () => { [h, m, wd].forEach((x) => { if (x) x.disabled = !on.checked; }); };
    on.addEventListener('change', sync); sync();
    return { node: node, get: () => ({ fn: j.fn, on: on.checked, h: +h.value, m: +m.value, wd: wd ? +wd.value : 0 }) };
  }

  async function notifyTab(body) {
    const el = X().el;
    body.appendChild(el('p', { class: 'muted small', text: '載入中…' }));
    let R;
    try { R = await X().api('notify.rules'); } catch (e) { body.textContent = '讀取失敗：' + e.message; return; }
    body.textContent = '';
    body.appendChild(el('p', { class: 'muted small', text: '每種通知要不要跳 App、要不要寄 Email、通知誰、幾點檢查。取消「自動執行」＝那個時間不再檢查、也不會發。改完按最下面「儲存」。' }));
    body.appendChild(el('p', { class: 'muted small', text: '時間是台灣時間；Google 會在設定時間前後 15 分鐘內執行。' }));
    const jobs = R.jobs || [];
    const sched = [];
    const evs = R.events.map((e) => {
      const app = el('input', { type: 'checkbox', 'aria-label': e.event + ' App 通知' }); app.checked = e.app;
      const mail = el('input', { type: 'checkbox', 'aria-label': e.event + ' Email' }); mail.checked = e.email;
      const tg = R.targets.map((t) => { const c = el('input', { type: 'checkbox', 'aria-label': e.event + ' 通知' + t }); c.checked = e.targets.indexOf(t) >= 0; return [t, c]; });
      const extra = el('input', { maxlength: '600', placeholder: '額外收件人 Email，逗號分隔', 'aria-label': e.event + ' 額外收件人' }); extra.value = e.extra;
      const job = jobs.find((j) => j.event === e.event);
      const ts = job ? timeSel(job) : null;
      if (ts) sched.push(ts);
      body.appendChild(el('div', { class: 'nrule' }, [
        el('div', { class: 'nrule-top' }, [el('b', { text: e.event }), el('span', { class: 'muted small', text: e.desc + (job && job.note ? '（' + job.note + '）' : '') })]),
        ts ? ts.node : el('p', { class: 'muted small', text: '有人操作時馬上通知（不用設定時間）' }),
        el('div', { class: 'nrow' }, [el('label', { class: 'ck' }, [app, 'App 通知']), el('label', { class: 'ck' }, [mail, 'Email'])]),
        el('div', { class: 'nrow' }, [el('span', { class: 'small muted', text: '通知誰：' })].concat(tg.map((x) => el('label', { class: 'ck' }, [x[1], x[0]])))),
        extra
      ]));
      return { event: e.event, app: app, mail: mail, tg: tg, extra: extra };
    });
    const others = jobs.filter((j) => !j.event);
    if (others.length) {
      body.appendChild(el('div', { class: 'label', text: '其他排程' }));
      others.forEach((j) => {
        const ts = timeSel(j); sched.push(ts);
        body.appendChild(el('div', { class: 'nrule' }, [el('div', { class: 'nrule-top' }, [el('b', { text: j.name }), el('span', { class: 'muted small', text: j.note })]), ts.node]));
      });
    }
    const msg = el('p', { class: 'small', role: 'status' });
    const save = el('button', { class: 'btn btn-primary big', text: '儲存' });
    save.addEventListener('click', async () => {
      save.disabled = true; msg.textContent = '';
      try {
        await X().api('notify.saveRules', {
          events: evs.map((x) => ({ event: x.event, app: x.app.checked, email: x.mail.checked, targets: x.tg.filter((t) => t[1].checked).map((t) => t[0]), extra: x.extra.value })),
          jobs: sched.map((s) => s.get())
        });
        X().toast('通知與排程已儲存'); render();
      } catch (e) { msg.textContent = e.message; save.disabled = false; }
    });
    body.appendChild(msg);
    body.appendChild(save);
    body.appendChild(el('p', { class: 'muted small', text: '品牌和訂貨 PM（「品牌PM」指的人）在「業務訂貨 → 通知設定」設定。系統通知信的主旨開頭、結尾在試算表「系統設定」可以改。' }));
    mailSection(body);
    bossSection(body);
  }

  async function mailSection(body) {
    const el = X().el;
    const wrap = el('div', { class: 'nrule boss' }, [el('div', { class: 'label', text: '系統通知信的寄件設定' })]);
    body.appendChild(wrap);
    let M;
    try { M = await X().api('admin.mail'); } catch (e) { wrap.appendChild(el('p', { class: 'warn small', text: '讀取失敗：' + e.message })); return; }
    const n = M.notify;
    const from = inp('ml-from', n.from, { type: 'email', maxlength: '120', placeholder: '空白＝用你的 Google 帳號寄', autocapitalize: 'off' });
    const reply = inp('ml-reply', n.replyTo, { type: 'email', maxlength: '120', placeholder: '空白＝回到寄件地址', autocapitalize: 'off' });
    const name = inp('ml-name', n.name, { maxlength: '40' });
    const msg = el('p', { class: 'small', role: 'status' });
    const val = () => ({ notify: { from: from.value, replyTo: reply.value, name: name.value } });
    const btn = (t, cls, fn) => el('button', { class: 'btn ' + cls, text: t, onclick: async (e) => { e.target.disabled = true; msg.textContent = ''; try { await fn(); } catch (err) { msg.textContent = err.message; } e.target.disabled = false; } });
    [
      el('p', { class: 'muted small', text: '急件、週報、庫存提醒、樣品、維修這些系統通知信用哪個地址寄。老闆週報另外在下面設定。' }),
      el('div', { class: 'grid2' }, [field('寄件地址', from), field('回覆地址', reply), field('寄件人顯示名稱', name)]),
      el('div', { class: 'mact' }, [
        btn('寄測試信給我', 'btn-outline', async () => { await X().api('admin.mailSave', val()); const r = await X().api('admin.mailTest'); X().toast('已寄測試信到 ' + r.to); }),
        btn('儲存', 'btn-primary', async () => { await X().api('admin.mailSave', val()); X().toast('寄件設定已儲存'); })
      ]),
      msg
    ].forEach((x) => wrap.appendChild(x));
  }

  /* ---------- 老闆週報 ---------- */

  async function bossSection(body) {
    const el = X().el;
    const wrap = el('div', { class: 'nrule boss' }, [el('div', { class: 'label', text: '老闆週報（例如寄給 Gary）' }), el('p', { class: 'muted small', text: '載入中…' })]);
    body.appendChild(wrap);
    let B;
    try { B = await X().api('admin.boss'); } catch (e) { wrap.lastChild.textContent = '讀取失敗：' + e.message; return; }
    wrap.removeChild(wrap.lastChild);
    const c = B.cfg;
    const on = el('input', { type: 'checkbox', id: 'bo-on' }); on.checked = c.on;
    const to = inp('bo-to', c.to, { type: 'email', multiple: true, maxlength: '400', placeholder: 'gary@…（多個用逗號）', autocapitalize: 'off' });
    const cc = inp('bo-cc', c.cc, { maxlength: '400', placeholder: '可空白，例如你自己', autocapitalize: 'off' });
    const sender = inp('bo-sender', c.sender, { maxlength: '40' });
    const from = inp('bo-from', c.from, { type: 'email', maxlength: '120', placeholder: '空白＝用你的 Google 帳號寄', autocapitalize: 'off' });
    const reply = inp('bo-reply', c.replyTo, { type: 'email', maxlength: '120', placeholder: '例如公司信箱；空白＝回到寄件地址', autocapitalize: 'off' });
    const lang = el('select', { id: 'bo-lang' }, [el('option', { value: 'en', text: 'English' }), el('option', { value: 'zh', text: '中文' })]); lang.value = c.lang;
    const mode = el('select', { id: 'bo-mode' }, [el('option', { value: 'excel', text: '只附 Excel，不提平台' }), el('option', { value: 'link', text: 'Excel＋總入口連結' })]); mode.value = c.mode;
    const days = el('select', { id: 'bo-days' }, [el('option', { value: '7', text: '最近 7 天' }), el('option', { value: '14', text: '最近 14 天' })]); days.value = String(c.days);
    const pname = inp('bo-pname', c.portalName, { maxlength: '40' });
    const purl = inp('bo-purl', c.portalUrl, { maxlength: '200', type: 'url' });
    const ta = (id, v, rows) => { const n = el('textarea', { id: id, rows: String(rows || 6), maxlength: '3000' }); n.value = v; return n; };
    const subj = { zh: inp('bo-sz', c.subject_zh, { maxlength: '150' }), en: inp('bo-se', c.subject_en, { maxlength: '150' }) };
    const bodyT = { zh: ta('bo-bz', c.body_zh, 8), en: ta('bo-be', c.body_en, 8) };
    const linkT = { zh: ta('bo-lz', c.link_zh, 2), en: ta('bo-le', c.link_en, 2) };
    const zhBox = el('div', {}, [field('主旨（中文）', subj.zh), field('內文（中文）', bodyT.zh), field('連結那一段（中文，只有「Excel＋連結」才會出現）', linkT.zh)]);
    const enBox = el('div', {}, [field('Subject (English)', subj.en), field('Body (English)', bodyT.en), field('Link paragraph (English, only when "Excel + link")', linkT.en)]);
    const linkBox = el('div', { class: 'grid2' }, [field('系統名稱（信裡怎麼稱呼總入口）', pname), field('連結網址', purl)]);
    const sync = () => { zhBox.hidden = lang.value !== 'zh'; enBox.hidden = lang.value !== 'en'; linkBox.hidden = mode.value !== 'link'; };
    lang.addEventListener('change', sync); mode.addEventListener('change', sync); sync();
    const val = () => ({ on: on.checked, to: to.value, cc: cc.value, sender: sender.value, from: from.value, replyTo: reply.value, lang: lang.value, mode: mode.value, days: +days.value,
      portalName: pname.value, portalUrl: purl.value, subject_zh: subj.zh.value, subject_en: subj.en.value,
      body_zh: bodyT.zh.value, body_en: bodyT.en.value, link_zh: linkT.zh.value, link_en: linkT.en.value });
    const pv = el('div', { class: 'boss-pv' });
    const showPv = (p) => {
      pv.textContent = '';
      pv.appendChild(el('div', { class: 'small muted', text: '預覽（用目前資料：' + p.count + ' 張、' + p.qty + ' 台）' }));
      pv.appendChild(el('div', { class: 'small' }, [el('b', { text: '主旨：' }), p.subject]));
      pv.appendChild(el('pre', { class: 'mailpv', text: p.body }));
      pv.appendChild(el('div', { class: 'small muted', text: '附件：' + p.fname + '｜' + p.sheets.join('、') }));
    };
    showPv(B.preview);
    const msg = el('p', { class: 'small', role: 'status' });
    const btn = (t, cls, fn) => el('button', { class: 'btn ' + cls, text: t, onclick: async (e) => { e.target.disabled = true; msg.textContent = ''; try { await fn(); } catch (err) { msg.textContent = err.message; } e.target.disabled = false; } });
    [
      el('p', { class: 'muted small', text: '從你設定的寄件地址寄出，不加系統通知的開頭結尾，看起來就是你寄的信。時間在上面「其他排程 → 老闆週報」設定。可用代碼：{period}/{期間}、{count}/{張數}、{qty}/{數量}、{people}/{業務數}、{link}/{連結段}、{portal}/{系統名稱}、{url}/{連結}。' }),
      el('label', { class: 'ck', for: 'bo-on' }, [on, '啟用老闆週報']),
      el('div', { class: 'grid2' }, [field('收件人', to), field('副本（CC）', cc), field('寄件地址', from), field('回覆地址（對方按回覆寄到哪）', reply),
        field('寄件人顯示名稱', sender), field('語言', lang), field('內容', mode), field('期間', days)]),
      el('p', { class: 'muted small', text: '寄件地址要用公司信箱，要先在你的 Gmail 設定「以這個地址寄送郵件」（見部署說明）；沒設定好的話，Gmail 會改用你的 Google 帳號寄出。按「寄測試信給我」就能確認。' }),
      linkBox, zhBox, enBox,
      el('div', { class: 'mact' }, [
        btn('預覽', 'btn-outline', async () => { showPv(await X().api('admin.bossPreview', val())); }),
        btn('寄測試信給我', 'btn-outline', async () => { await X().api('admin.bossSave', val()); const r = await X().api('admin.bossTest'); X().toast('已寄測試信到 ' + r.to); }),
        btn('儲存', 'btn-primary', async () => { const r = await X().api('admin.bossSave', val()); showPv(r.preview); X().toast('老闆週報設定已儲存'); })
      ]),
      msg, pv
    ].forEach((n) => wrap.appendChild(n));
  }

  /* ---------- 對話框 ---------- */

  function modal(title, kids, wide) {
    const el = X().el;
    closeModal();
    const m = el('div', { id: 'ad-modal', class: 'drawer-bg', onclick: (e) => { if (e.target.id === 'ad-modal') closeModal(); } }, [
      el('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [
        el('div', { class: 'drawer-head' }, [el('h2', { text: title }), el('button', { class: 'icon-btn', 'aria-label': '關閉', text: '✕', onclick: closeModal })])
      ].concat(kids))
    ]);
    document.body.appendChild(m);
    const first = m.querySelector('.modal input:not([readonly]), .modal select');
    if (first) first.focus();
  }
  function closeModal() { const m = document.getElementById('ad-modal'); if (m) m.remove(); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  window.GDAdmin = {
    open(container) { box = container; if (/^#admin\/notify/.test(location.hash)) tab = 'notify'; if (/^#admin\/join/.test(location.hash)) tab = 'join'; load(); },
    close() { closeModal(); }
  };
})();
