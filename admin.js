/* GD 業務總入口 — 帳號與權限（管理者）v0.8.1
 * 新增／修改／停用帳號，設定每個區塊誰能用。所有文字用 textContent。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  let box = null, A = null, tab = 'users', q = '';
  const ROLE_CLS = { 管理者: 'info', PM: 'busy', 業務: 'ok', 檢視者: 'muted' };
  const ROLE_DESC = { 業務: '一般業務：訂貨申請、查價、樣品、維修', PM: '可以處理訂貨申請（改狀態）', 管理者: '全部權限，含帳號與權限管理', 檢視者: '只能看，不能送單或修改' };

  async function load() {
    const el = X().el;
    box.textContent = '';
    box.appendChild(header());
    box.appendChild(el('p', { class: 'muted', text: '載入中…' }));
    try { A = await X().api('admin.list'); } catch (e) {
      box.textContent = ''; box.appendChild(header());
      box.appendChild(el('p', { class: 'warn', text: '載入失敗：' + e.message })); return;
    }
    render();
  }

  function header() {
    const el = X().el;
    return el('div', { class: 'sv-head' }, [
      el('button', { class: 'btn btn-outline', text: '← 首頁', onclick: () => { location.hash = ''; } }),
      el('h1', { text: '帳號與權限' }),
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
    const tabs = [['users', '帳號', A.users.filter((u) => u.on).length], ['perms', '區塊權限', 0]];
    box.appendChild(el('div', { class: 'seg sv-tabs', role: 'tablist' }, tabs.map((t) =>
      el('button', { class: tab === t[0] ? 'on' : '', role: 'tab', 'aria-selected': String(tab === t[0]), onclick: () => { tab = t[0]; render(); } },
        [t[1] + (t[2] ? '（' + t[2] + '）' : '')]))));
    const body = el('div', { class: 'panel sv-body' });
    box.appendChild(body);
    if (tab === 'users') usersTab(body); else permsTab(body);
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
          el('span', { class: 'muted small', text: u.email + (u.brands ? '｜可訂貨：' + u.brands : '') + '｜可用 ' + u.sections.length + ' 個區塊' })
        ]),
        tag(u.role || '未設定', ROLE_CLS[u.role]),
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
    const kids = [
      field('Google 帳號 Email *', inp('au-email', u ? u.email : '', { type: 'email', autocomplete: 'off', autocapitalize: 'off', readonly: u ? true : null, placeholder: 'name@gmail.com' }),
        isNew ? '要跟他登入用的 Google 帳號一模一樣' : 'Email 不能改；換帳號請新增一筆，舊的停用'),
      field('姓名', inp('au-name', u ? u.name : '', { maxlength: '40', placeholder: '首頁會顯示「午安，姓名」' })),
      field('角色', role),
      field('可訂貨品牌', inp('au-brands', u ? u.brands : '', { maxlength: '200', placeholder: '空白＝全部，例如 Shure,ifi' })),
      field('備註', inp('au-note', u ? u.note : '', { maxlength: '200' })),
      el('label', { class: 'ck', for: 'au-on' }, [on, '啟用（取消勾選＝停用，馬上不能登入）'])
    ];
    if (u) {
      kids.push(el('div', { class: 'label', text: '目前可以用的區塊' }));
      kids.push(el('p', { class: 'small', text: u.sections.length ? u.sections.map(titleOf).join('、') : '（沒有）' }));
      kids.push(el('p', { class: 'muted small', text: '要開放或關閉某個區塊，到「區塊權限」分頁設定。' }));
    }
    kids.push(el('div', { class: 'mact' }, [
      el('button', { class: 'btn btn-ghost', text: '取消', onclick: closeModal }),
      el('button', { class: 'btn btn-primary', text: isNew ? '新增' : '儲存', onclick: async (e) => {
        const d = { isNew: isNew, email: v('au-email'), name: v('au-name'), role: role.value, brands: v('au-brands'), note: v('au-note'), on: on.checked };
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) { X().toast('Email 格式不對'); return; }
        if (u && u.on && !d.on && !window.confirm('停用 ' + (u.name || u.email) + '？停用後馬上不能登入。')) return;
        e.target.disabled = true;
        try { A = await X().api('admin.saveUser', d); X().toast(isNew ? '已新增，對方用這個 Google 帳號登入就可以了' : '已儲存'); render(); }
        catch (err) { X().toast(err.message); e.target.disabled = false; }
      } })
    ]));
    modal(isNew ? '新增帳號' : (u.name || u.email), kids);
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
    const sensitive = ['inventory', 'customer', 'si', 'stocklevel'].indexOf(p.id) >= 0;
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
    open(container) { box = container; load(); },
    close() { closeModal(); }
  };
})();
