/* GD 業務總入口 — 業務訂貨頁面 v1.3.0（加「型號清單」：分品牌、表格編輯、匯入匯出）
 * 用 app.js 的 window.GDX。所有文字用 textContent。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  let box = null, I = null, L = null, tab = 'new';
  let draft = { brand: '', items: [], need: '', urgent: false, cust: '', note: '' };
  let filter = 'open', brandF = '全部', picked = {};

  const STEP = ['已登記', '已通知訂貨 PM', '已下訂', '已到貨'];
  const plus = (n) => { const d = new Date(Date.now() + n * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  async function load(keepTab) {
    const el = X().el;
    box.textContent = '';
    box.appendChild(el('p', { class: 'muted', text: '載入中…' }));
    try {
      const r = await Promise.all([I ? Promise.resolve(I) : X().api('orders.init'), X().api('orders.list')]);
      I = r[0]; L = r[1];
    } catch (e) {
      box.textContent = '';
      box.appendChild(header());
      box.appendChild(el('p', { class: 'warn', text: '載入失敗：' + e.message }));
      return;
    }
    if (!keepTab && I.isViewer && tab === 'new') tab = 'manage';
    if (!draft.brand && I.brands.length) draft.brand = I.brands[0];
    render();
  }

  function header() {
    const el = X().el;
    return el('div', { class: 'sv-head' }, [
      el('button', { class: 'btn btn-outline', text: '← 首頁', onclick: () => { location.hash = ''; } }),
      el('h1', { text: '業務訂貨' }),
      el('button', { class: 'btn btn-ghost', text: '重新整理', onclick: () => load(true) })
    ]);
  }

  function render() {
    const el = X().el;
    const bar = document.getElementById('sv-bar'); if (bar) bar.remove();
    box.textContent = '';
    box.appendChild(header());
    const mine = L.orders.filter((o) => o.mine);
    const openMine = mine.filter((o) => o.status !== '已到貨' && o.status !== '已取消').length;
    const toHandle = L.orders.filter((o) => o.canEdit && o.status === '已登記').length;
    const tabs = [];
    if (!I.isViewer && I.brands.length) tabs.push(['new', '新增申請', 0]);
    tabs.push(['mine', '我的申請', openMine]);
    if (I.canManage || I.isViewer) tabs.push(['manage', I.isViewer ? '全部申請' : '管理', toHandle]);
    if (I.canModels) tabs.push(['models', '型號清單', 0]);
    if (I.isAdmin) tabs.push(['notify', '通知設定', 0]);
    box.appendChild(el('div', { class: 'seg sv-tabs', role: 'tablist' }, tabs.map((t) =>
      el('button', { class: tab === t[0] ? 'on' : '', role: 'tab', 'aria-selected': String(tab === t[0]), onclick: () => { if (tab === 'models' && t[0] !== 'models' && !leaveModels()) return; tab = t[0]; render(); } },
        [t[1] + (t[2] ? '（' + t[2] + '）' : '')]))));
    // 型號清單有沒存的修改，換分頁前先問
    const body = el('div', { class: 'panel sv-body' });
    box.appendChild(body);
    if (tab === 'new') newTab(body);
    if (tab === 'mine') listOrders(body, mine, 'mine');
    if (tab === 'manage') manageTab(body);
    if (tab === 'models' && I.canModels) modelsTab(body);
    if (tab === 'notify' && I.isAdmin) notifyTab(body);
  }

  /* ---------- 通知設定（只有管理者；後端也會檢查） ---------- */

  async function notifyTab(body) {
    const el = X().el;
    body.appendChild(el('p', { class: 'muted small', text: '載入中…' }));
    let R;
    try { R = await X().api('notify.rules'); } catch (e) { body.textContent = '讀取失敗：' + e.message; return; }
    body.textContent = '';
    body.appendChild(el('p', { class: 'muted small', text: '各種通知要不要寄 Email、通知誰、幾點檢查，統一在「帳號與權限 → 通知與排程」設定。' }));
    body.appendChild(el('a', { class: 'btn btn-outline', href: '#admin/notify', text: '前往通知與排程' }));
    const evs = [];
    if (false) R.events.map((e) => {
      const app = el('input', { type: 'checkbox', 'aria-label': e.event + ' App 通知' }); app.checked = e.app;
      const mail = el('input', { type: 'checkbox', 'aria-label': e.event + ' Email' }); mail.checked = e.email;
      const tg = R.targets.map((t) => { const c = el('input', { type: 'checkbox', 'aria-label': e.event + ' 通知' + t }); c.checked = e.targets.indexOf(t) >= 0; return [t, c]; });
      const extra = el('input', { value: e.extra, maxlength: '600', placeholder: '額外收件人 Email，逗號分隔', 'aria-label': e.event + ' 額外收件人' });
      body.appendChild(el('div', { class: 'nrule' }, [
        el('div', { class: 'nrule-top' }, [el('b', { text: e.event }), el('span', { class: 'muted small', text: e.desc })]),
        el('div', { class: 'nrow' }, [el('label', { class: 'ck' }, [app, 'App 通知']), el('label', { class: 'ck' }, [mail, 'Email'])]),
        el('div', { class: 'nrow' }, [el('span', { class: 'small muted', text: '通知誰：' })].concat(tg.map((x) => el('label', { class: 'ck' }, [x[1], x[0]])))),
        extra
      ]));
      return { event: e.event, app: app, mail: mail, tg: tg, extra: extra };
    });

    body.appendChild(el('div', { class: 'label', text: '品牌與訂貨 PM（「品牌PM」指的就是這裡的人）' }));
    const brands = R.brands.map((b) => brandRow(b));
    const holder = el('div', {}, brands.map((b) => b.node));
    body.appendChild(holder);
    body.appendChild(el('button', { class: 'btn btn-outline', text: '＋ 新增品牌', onclick: () => { const b = brandRow({ brand: '', pm: '', on: true }); brands.push(b); holder.appendChild(b.node); } }));

    function brandRow(b) {
      const name = el('input', { value: b.brand, maxlength: '30', placeholder: '品牌', 'aria-label': '品牌名稱' });
      if (b.brand) name.readOnly = true;
      const pm = el('input', { value: b.pm, maxlength: '300', placeholder: '訂貨 PM Email，逗號分隔', 'aria-label': (b.brand || '新品牌') + ' 訂貨 PM' });
      const on = el('input', { type: 'checkbox', 'aria-label': (b.brand || '新品牌') + ' 啟用' }); on.checked = b.on;
      return { node: el('div', { class: 'brow' }, [name, pm, el('label', { class: 'ck' }, [on, '啟用'])]), name: name, pm: pm, on: on };
    }

    const msg = el('p', { class: 'small', role: 'status' });
    const save = el('button', { class: 'btn btn-primary big', text: '儲存' });
    save.addEventListener('click', async () => {
      save.disabled = true; msg.textContent = '';
      try {
        await X().api('notify.saveRules', {
          brands: brands.map((b) => ({ brand: b.name.value.trim(), pm: b.pm.value, on: b.on.checked })).filter((b) => b.brand)
        });
        X().toast('通知設定已儲存'); I = null; load(true);
      } catch (e) { msg.textContent = e.message; save.disabled = false; }
    });
    body.appendChild(msg);
    body.appendChild(save);
  }

  /* ---------- 新增申請 ---------- */

  function newTab(body) {
    const el = X().el;
    if (!I.brands.length) { body.appendChild(el('p', { class: 'muted', text: '你目前沒有可訂貨的品牌，請洽系統管理員。' })); return; }

    body.appendChild(el('div', { class: 'label', text: '1．品牌' }));
    body.appendChild(el('div', { class: 'chips' }, I.brands.map((b) => el('button', {
      class: 'chip' + (draft.brand === b ? ' on' : ''), text: b,
      onclick: () => { if (draft.brand !== b && draft.items.length && !confirmSwitch()) return; draft.brand = b; draft.items = []; render(); }
    }))));

    body.appendChild(el('div', { class: 'label', text: '2．加入型號' }));
    const q = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋 ' + draft.brand + ' 型號或品名', maxlength: '60', 'aria-label': '搜尋型號', autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'search' });
    const res = el('div', { class: 'rows' });
    body.appendChild(q); body.appendChild(res);
    const cat = I.models.filter((m) => m.brand === draft.brand);
    function drawRes() {
      res.textContent = '';
      const toks = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (!toks.length) return;
      X().rank(cat, toks, (m) => [[m.model, 2], [m.name, 1]], 8).forEach((r) => res.appendChild(
        el('button', { class: 'pick', onclick: () => { addItem(r.it.model, r.it.name, false); q.value = ''; drawRes(); } },
          [el('b', { text: r.it.model }), el('span', { class: 'muted small', text: r.it.name }), el('span', { class: 'plus', text: '＋' })])));
      const typed = q.value.trim();
      res.appendChild(el('button', { class: 'pick other', onclick: () => { addItem(typed.slice(0, 60), '', true); q.value = ''; drawRes(); } },
        [el('span', { text: '清單裡沒有？直接加入「' + typed + '」' }), el('span', { class: 'plus', text: '＋' })]));
    }
    let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(drawRes, 150); });

    const list = el('div', { class: 'rows' });
    body.appendChild(list);
    function drawItems() {
      list.textContent = '';
      if (!draft.items.length) { list.appendChild(el('p', { class: 'muted small', text: '還沒有加入型號' })); return; }
      draft.items.forEach((it, i) => {
        const qty = el('input', { type: 'number', min: '1', max: '9999', inputmode: 'numeric', value: String(it.qty), class: 'qty', 'aria-label': it.model + ' 數量' });
        qty.addEventListener('input', () => { it.qty = Math.max(0, Math.floor(Number(qty.value)) || 0); });
        list.appendChild(el('div', { class: 'item' }, [
          el('div', { class: 'item-m' }, [el('b', { text: it.model }), el('span', { class: 'muted small', text: it.custom ? '清單外型號' : it.name })]),
          el('button', { class: 'mini', 'aria-label': '減少', text: '−', onclick: () => { it.qty = Math.max(1, it.qty - 1); drawItems(); } }),
          qty,
          el('button', { class: 'mini', 'aria-label': '增加', text: '＋', onclick: () => { it.qty = Math.min(9999, it.qty + 1); drawItems(); } }),
          el('button', { class: 'mini', 'aria-label': '移除 ' + it.model, text: '✕', onclick: () => { draft.items.splice(i, 1); drawItems(); } })
        ]));
      });
    }
    function addItem(model, name, custom) {
      if (!model) return;
      const hit = draft.items.find((x) => x.model === model);
      if (hit) hit.qty += 1; else draft.items.push({ model: model, name: name, qty: 1, custom: custom });
      drawItems();
    }
    drawItems();

    body.appendChild(el('div', { class: 'label', text: '3．需求資訊' }));
    const need = el('input', { type: 'date', min: plus(0), value: draft.need });
    need.addEventListener('change', () => { draft.need = need.value; });
    const cust = el('input', { maxlength: '100', value: draft.cust, placeholder: '選填' });
    cust.addEventListener('input', () => { draft.cust = cust.value; });
    const note = el('textarea', { maxlength: '300', rows: '2', placeholder: '選填' });
    note.value = draft.note; note.addEventListener('input', () => { draft.note = note.value; });
    const urgent = el('input', { type: 'checkbox', id: 'o-urgent' });
    urgent.checked = draft.urgent; urgent.addEventListener('change', () => { draft.urgent = urgent.checked; });
    body.appendChild(el('div', { class: 'grid2' }, [field('需求日（客戶要的日期，選填）', need), field('客戶或專案', cust)]));
    body.appendChild(field('備註', note));
    body.appendChild(el('label', { class: 'urgent', for: 'o-urgent' }, [urgent, el('span', { text: '急件（送出後立刻 Email 通知訂貨 PM）' })]));

    const msg = el('p', { class: 'warn small', role: 'alert' });
    const send = el('button', { class: 'btn btn-primary big', text: '送出申請' });
    send.addEventListener('click', async () => {
      msg.textContent = '';
      if (!draft.items.length) { msg.textContent = '請至少加一個型號'; return; }
      if (draft.items.some((x) => !(x.qty > 0))) { msg.textContent = '數量要大於 0'; return; }
      send.disabled = true; send.textContent = '送出中…';
      try {
        const r = await X().api('orders.create', draft);
        X().toast('已送出 ' + r.id);
        draft = { brand: draft.brand, items: [], need: '', urgent: false, cust: '', note: '' };
        tab = 'mine'; load(true);
      } catch (e) { msg.textContent = e.message; send.disabled = false; send.textContent = '送出申請'; }
    });
    body.appendChild(msg);
    body.appendChild(send);
  }

  function confirmSwitch() {
    X().toast('換品牌會清空已加入的型號，再按一次確認');
    if (confirmSwitch.t && Date.now() - confirmSwitch.t < 3000) { confirmSwitch.t = 0; return true; }
    confirmSwitch.t = Date.now();
    return false;
  }

  /* ---------- 申請清單（我的申請／管理共用） ---------- */

  function progress(o) {
    const el = X().el;
    const at = STEP.indexOf(o.status);
    return el('div', { class: 'steps', 'aria-label': '進度：' + o.status },
      STEP.map((s, i) => el('div', { class: 'step' + (o.status === '已取消' ? ' x' : i <= at ? ' done' : '') }, [el('span', { text: s.replace('已通知訂貨 PM', '通知PM') })])));
  }

  function lineLink(o) {
    const text = '您好，想追蹤訂貨申請 ' + o.id + '（' + o.items.map((x) => x.model + '×' + x.qty).join('、') + '）。' +
      (o.need ? '客戶需求日 ' + o.need + '，' : '') + (o.eta ? '目前預計到台 ' + o.eta + '，' : '') + '請問有機會提早嗎？謝謝！';
    return 'https://line.me/R/share?text=' + encodeURIComponent(text);
  }

  function orderCard(o, mode) {
    const el = X().el;
    const cb = mode === 'manage' && o.canEdit && o.status !== '已取消' && o.status !== '已到貨'
      ? el('input', { type: 'checkbox', 'aria-label': '選擇 ' + o.id }) : null;
    if (cb) { cb.checked = !!picked[o.id]; cb.addEventListener('change', () => { if (cb.checked) picked[o.id] = true; else delete picked[o.id]; bulkBar(); }); }
    const act = [];
    if (o.late && mode === 'mine') act.push(el('a', { class: 'copy line', href: lineLink(o), target: '_blank', rel: 'noopener noreferrer', text: 'LINE 追蹤' }));
    if (mode === 'mine' && o.mine && o.status === '已登記') act.push(el('button', { class: 'copy', text: '取消申請', onclick: () => cancel(o) }));
    if (mode === 'manage' && o.canEdit && o.status !== '已取消' && o.status !== '已到貨') act.push(el('button', { class: 'copy', text: '取消此單', onclick: () => cancel(o) }));
    return el('div', { class: 'ocard' + (o.late ? ' late' : '') + (o.urgent && o.status === '已登記' ? ' urg' : '') }, [
      el('div', { class: 'ocard-top' }, [
        cb,
        el('b', { text: o.id }),
        el('span', { class: 'muted small', text: o.brand + '｜' + o.at + (mode === 'manage' ? '｜' + o.name : '') }),
        o.urgent ? el('span', { class: 'stag bad', text: '急件' }) : null,
        o.status === '已取消' ? el('span', { class: 'stag muted', text: '已取消' }) : null
      ]),
      el('div', { class: 'small', text: o.items.map((x) => x.model + ' × ' + x.qty).join('、') }),
      o.status !== '已取消' ? progress(o) : null,
      el('div', { class: 'small' + (o.late ? ' warn' : ' muted'), text: [
        o.need ? '需求日 ' + o.need : '', o.sl ? 'Schedule Line ' + o.sl : '', o.eta ? '預計到台 ' + o.eta : '',
        o.arrived ? '已到貨 ' + o.arrived : '', o.late ? '⚠ 趕不上需求日' : ''].filter(Boolean).join('　') }),
      o.cust || o.note || o.cancel ? el('div', { class: 'muted small', text: [o.cust ? '客戶／專案：' + o.cust : '', o.note ? '備註：' + o.note : '', o.cancel ? '取消原因：' + o.cancel : ''].filter(Boolean).join('　') }) : null,
      addable(o, mode),
      act.length ? el('div', { class: 'cust-act' }, act) : null
    ]);
  }

  function listOrders(body, list, mode) {
    const el = X().el;
    if (!list.length) { body.appendChild(el('p', { class: 'muted small', text: mode === 'mine' ? '還沒有訂貨申請' : '沒有符合的申請' })); return; }
    list.forEach((o) => body.appendChild(orderCard(o, mode)));
  }

  async function cancel(o) {
    const reason = o.mine ? '' : (window.prompt('取消原因（會通知申請人）', '') || '');
    try { await X().api('orders.cancel', { id: o.id, reason: reason }); X().toast('已取消 ' + o.id); load(true); }
    catch (e) { X().toast(e.message); }
  }

  /* ---------- 管理（PM／管理者；檢視者唯讀） ---------- */

  function manageTab(body) {
    const el = X().el;
    const FILTERS = [['open', '未完成'], ['已登記', '待處理'], ['已通知訂貨 PM', '已通知'], ['已下訂', '已下訂'], ['已到貨', '已到貨'], ['late', '趕不上'], ['all', '全部']];
    body.appendChild(el('div', { class: 'chips' }, FILTERS.map((f) =>
      el('button', { class: 'chip' + (filter === f[0] ? ' on' : ''), text: f[1], onclick: () => { filter = f[0]; picked = {}; render(); } }))));
    const brands = ['全部'].concat(Array.from(new Set(L.orders.map((o) => o.brand))));
    if (brands.length > 2) body.appendChild(el('div', { class: 'chips' }, brands.map((b) =>
      el('button', { class: 'chip small' + (brandF === b ? ' on' : ''), text: b, onclick: () => { brandF = b; render(); } }))));
    body.appendChild(el('div', { class: 'admin-act' }, [
      el('button', { class: 'btn btn-outline', text: '匯出 CSV', onclick: exportCsv })
    ]));
    const list = L.orders.filter((o) => (brandF === '全部' || o.brand === brandF) && (
      filter === 'all' ? true : filter === 'open' ? o.status !== '已到貨' && o.status !== '已取消' :
      filter === 'late' ? o.late : o.status === filter));
    list.sort((a, b) => (b.urgent - a.urgent) || (a.need || '9').localeCompare(b.need || '9'));
    listOrders(body, list, 'manage');
    bulkBar();
  }

  function bulkBar() {
    const el = X().el;
    let b = document.getElementById('sv-bar'); if (b) b.remove();
    const ids = Object.keys(picked);
    if (!ids.length || tab !== 'manage') return;
    const st = el('select', { 'aria-label': '改成哪個狀態' }, STEP.slice(1).map((s) => el('option', { value: s, text: s })));
    const sl = el('input', { type: 'date', 'aria-label': 'Schedule Line', title: 'Schedule Line（選填）' });
    const go = el('button', { class: 'btn btn-primary', text: '套用' });
    go.addEventListener('click', async () => {
      go.disabled = true;
      try {
        const r = await X().api('orders.update', { ids: ids, status: st.value, sl: sl.value });
        picked = {}; X().toast('已更新 ' + r.updated + ' 張，已通知申請人'); load(true);
      } catch (e) { X().toast(e.message); go.disabled = false; }
    });
    b = el('div', { id: 'sv-bar', class: 'sv-bar wrap' }, [
      el('span', { text: '已選 ' + ids.length + ' 張' }), st,
      el('label', { class: 'small sl' }, ['Schedule Line', sl]), go,
      el('button', { class: 'btn btn-ghost', text: '清除', onclick: () => { picked = {}; render(); } })
    ]);
    document.body.appendChild(b);
  }

  async function exportCsv() {
    try {
      const d = await X().api('orders.export', {});
      const esc = (v) => { let s = String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
      const csv = '\ufeff' + [d.head].concat(d.rows).map((r) => r.map(esc).join(',')).join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = '訂貨申請_' + L.today + '.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { X().toast('匯出失敗：' + e.message); }
  }


  /* ---------- 型號清單（訂貨 PM 管自己的品牌；管理者全部） ---------- */

  let MS = null;   // { brand, brands, rows:[{model,name,on,note,eol}], ver, dirty, q, legacy, imp }
  window.addEventListener('beforeunload', (e) => { if (MS && MS.dirty) { e.preventDefault(); e.returnValue = ''; } });

  function leaveModels() {
    if (!MS || !MS.dirty) return true;
    if (!window.confirm('型號清單有修改還沒儲存，確定要離開？（修改會不見）')) return false;
    MS.dirty = false; return true;
  }

  const mkey = (s) => String(s || '').replace(/\s+/g, '').toUpperCase();

  async function modelsTab(body, brand) {
    const el = X().el;
    if (!MS || brand || MS.reload) {
      body.appendChild(el('p', { class: 'muted small', text: '載入型號清單…' }));
      try {
        const r = await X().api('orders.models', { brand: brand || (MS && MS.brand) || '' });
        MS = { brand: r.brand, brands: r.brands, rows: r.rows, ver: r.ver, legacy: r.legacy, dirty: false, q: '', imp: null };
      } catch (e) { body.textContent = ''; body.appendChild(el('p', { class: 'warn', text: '讀取失敗：' + e.message })); return; }
    }
    if (tab !== 'models') return;
    drawModels(body);
  }

  function drawModels(body) {
    const el = X().el;
    body.textContent = '';
    body.appendChild(el('p', { class: 'muted small', text: '這裡就是業務訂貨時可以選的型號。改完按「儲存」才會生效；停產清單裡有的型號，訂貨頁會自動隱藏。' }));

    if (MS.brands.length > 1) body.appendChild(el('div', { class: 'chips' }, MS.brands.map((b) => el('button', {
      class: 'chip' + (MS.brand === b ? ' on' : ''), text: b,
      onclick: () => { if (b === MS.brand || !leaveModels()) return; body.textContent = ''; modelsTab(body, b); }
    }))));
    if (MS.legacy) body.appendChild(el('p', { class: 'small warn', text: '這個品牌的型號目前在舊的「訂貨型號」分頁。按一次「儲存」就會搬到「訂貨型號-' + MS.brand + '」。' }));

    // 工具列
    const file = el('input', { type: 'file', accept: '.csv,.xlsx', hidden: true, 'aria-label': '選擇要匯入的檔案' });
    file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; if (f) importFile(body, f); });
    const save = el('button', { class: 'btn btn-primary', text: MS.dirty ? '儲存' : '已儲存', onclick: () => saveModels(body) });
    save.disabled = !MS.dirty && !MS.legacy;
    body.appendChild(el('div', { class: 'admin-act wrap' }, [
      el('button', { class: 'btn btn-outline', text: '＋ 新增型號', onclick: () => { MS.rows.unshift({ model: '', name: '', on: true, note: '', fresh: true }); MS.q = ''; MS.dirty = true; drawModels(body); } }),
      el('button', { class: 'btn btn-outline', text: '匯入 CSV／Excel', onclick: () => file.click() }),
      el('button', { class: 'btn btn-ghost', text: '匯出 CSV', onclick: exportModels }),
      el('button', { class: 'btn btn-ghost', text: '重新整理', onclick: () => { if (!leaveModels()) return; MS.reload = true; body.textContent = ''; modelsTab(body); } }),
      file, save
    ]));

    if (MS.imp) importPanel(body);

    // 統計＋搜尋
    const cnt = {}; MS.rows.forEach((r) => { const k = mkey(r.model); if (k) cnt[k] = (cnt[k] || 0) + 1; });
    const dups = Object.keys(cnt).filter((k) => cnt[k] > 1).length;
    const on = MS.rows.filter((r) => r.on && r.model).length, eol = MS.rows.filter((r) => r.eol).length;
    body.appendChild(el('p', { class: 'small' + (dups ? ' warn' : ' muted'), role: 'status', text:
      MS.brand + '：共 ' + MS.rows.length + ' 個，啟用 ' + on + '，停產自動隱藏 ' + eol + (dups ? '｜⚠ 有 ' + dups + ' 個型號重複，請刪掉多的那列才能儲存' : '') + (MS.dirty ? '｜有修改還沒儲存' : '') }));
    const q = el('input', { type: 'search', class: 'sv-q', value: MS.q, placeholder: '搜尋型號、品名、備註', maxlength: '60', 'aria-label': '搜尋型號清單', autocomplete: 'off' });
    body.appendChild(q);
    const holder = el('div', { class: 'mtable-wrap' });
    body.appendChild(holder);
    let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { MS.q = q.value; drawTable(holder, cnt, save); }, 150); });
    drawTable(holder, cnt, save);
  }

  function drawTable(holder, cnt, save) {
    const el = X().el;
    holder.textContent = '';
    const toks = MS.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = MS.rows.filter((r) => r.fresh || !toks.length || toks.every((k) => (r.model + ' ' + r.name + ' ' + r.note).toLowerCase().indexOf(k) >= 0));
    const LIMIT = 300;
    const mark = () => { if (!MS.dirty) { MS.dirty = true; save.disabled = false; save.textContent = '儲存'; } };
    const rows = list.slice(0, LIMIT).map((r) => {
      const m = el('input', { value: r.model, maxlength: '60', class: 'mt-model', 'aria-label': '型號', placeholder: '型號（必填）' });
      m.addEventListener('input', () => { r.model = m.value; mark(); });
      const n = el('input', { value: r.name, maxlength: '120', 'aria-label': (r.model || '新型號') + ' 品名', placeholder: '品名' });
      n.addEventListener('input', () => { r.name = n.value; mark(); });
      const o = el('input', { type: 'checkbox', 'aria-label': (r.model || '新型號') + ' 啟用' }); o.checked = !!r.on;
      o.addEventListener('change', () => { r.on = o.checked; mark(); });
      const note = el('input', { value: r.note, maxlength: '200', 'aria-label': (r.model || '新型號') + ' 備註', placeholder: '備註' });
      note.addEventListener('input', () => { r.note = note.value; mark(); });
      const del = el('button', { class: 'mini', text: '✕', 'aria-label': '刪除 ' + (r.model || '這列'), onclick: () => { MS.rows.splice(MS.rows.indexOf(r), 1); mark(); drawModels(holder.parentNode); } });
      const dup = r.model && cnt[mkey(r.model)] > 1;
      return el('tr', { class: (r.on ? '' : 'off') + (dup ? ' dup' : '') }, [
        el('td', {}, [el('div', { class: 'mt-cell' }, [m, r.eol ? el('span', { class: 'stag muted', text: '停產', title: '停產清單裡有，訂貨頁不顯示' }) : null, dup ? el('span', { class: 'stag bad', text: '重複' }) : null])]),
        el('td', {}, [n]), el('td', { class: 'c' }, [o]), el('td', {}, [note]), el('td', { class: 'c' }, [del])
      ]);
    });
    holder.appendChild(el('table', { class: 'mtable' }, [
      el('thead', {}, [el('tr', {}, ['型號', '品名', '啟用', '備註', ''].map((h) => el('th', { text: h })))]),
      el('tbody', {}, rows)
    ]));
    if (list.length > LIMIT) holder.appendChild(el('p', { class: 'muted small', text: '還有 ' + (list.length - LIMIT) + ' 個沒顯示，請用搜尋縮小範圍。' }));
    if (!list.length) holder.appendChild(el('p', { class: 'muted small', text: MS.rows.length ? '沒有符合的型號' : '還沒有型號，按「匯入 CSV／Excel」或「＋ 新增型號」開始。' }));
    const first = holder.querySelector('tr .mt-model');
    if (MS.rows[0] && MS.rows[0].fresh && !MS.rows[0].model && first) first.focus();
  }

  async function saveModels(body) {
    const rows = MS.rows.filter((r) => String(r.model).trim() || String(r.name).trim());
    const blank = rows.filter((r) => !String(r.model).trim()).length;
    if (blank) { X().toast('有 ' + blank + ' 列沒填型號，請填好或刪掉'); return; }
    try {
      const r = await X().api('orders.modelsave', { brand: MS.brand, ver: MS.ver, src: MS.src || '', rows: rows.map((x) => ({ model: x.model, name: x.name, on: !!x.on, note: x.note })) });
      MS = { brand: r.brand, brands: r.brands, rows: r.rows, ver: r.ver, legacy: r.legacy, dirty: false, q: MS.q, imp: null };
      // 新增申請頁的型號跟著更新（不用重新讀）
      I.models = I.models.filter((m) => m.brand !== r.brand).concat(r.rows.filter((x) => x.on && !x.eol).map((x) => ({ brand: r.brand, model: x.model, name: x.name })));
      X().toast('已儲存 ' + r.rows.length + ' 個型號');
      drawModels(body);
    } catch (e) { X().toast(e.message); }
  }

  function exportModels() {
    const esc = (v) => { let s = String(v == null ? '' : v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const lines = [['型號', '品名', '啟用', '備註']].concat(MS.rows.map((r) => [r.model, r.name, r.on ? 'TRUE' : 'FALSE', r.note]));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = '訂貨型號-' + MS.brand + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /* 匯入：瀏覽器讀檔 → 對欄位 → 合併或取代到表格 → 使用者看過再按儲存 */

  const COLS = [['model', '型號（必填）'], ['name', '品名'], ['desc', '品名空白或跟型號一樣時，改用'], ['on', '啟用'], ['note', '備註'], ['brand', '品牌（只匯入這個品牌的列）']];

  function guessCols(head) {
    const h = head.map((v) => String(v || '').replace(/\s+/g, '').toLowerCase());
    const find = (re, not) => h.findIndex((x, i) => re.test(x) && (not || []).indexOf(i) < 0);
    const m = {};
    const sku = find(/^(sku|料號|partno|partnumber|part#|itemno|品號)/);
    if (sku >= 0) { m.model = sku; m.name = find(/型號|品名|名稱|name|說明|description|desc/, [sku]); m.desc = find(/說明|description|desc/, [sku, m.name]); }
    else { m.model = find(/型號|model/); m.name = find(/品名|名稱|name|說明|description|desc/, [m.model]); }
    // 舊訂貨平台的「品名說明」欄：型號欄是中文名、品名說明多半空白，以名稱優先
    m.on = find(/啟用|enable|active|上架/);
    m.note = find(/備註|note|remark/);
    m.brand = find(/^(品牌|brand)$/);
    return m;
  }

  async function importFile(body, f) {
    let raw;
    try { raw = await window.GDSalesFile.rows(f); }
    catch (e) {
      if (e.needPw) { const pw = window.prompt('這個檔案有密碼，請輸入（只在你的瀏覽器解開，不會上傳）'); if (!pw) return; try { raw = await window.GDSalesFile.rows(f, pw); } catch (e2) { X().toast(e2.message); return; } }
      else { X().toast('讀不了：' + e.message); return; }
    }
    raw = (raw || []).map((r) => (r || []).map((v) => (v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim())));
    let hr = -1;
    for (let i = 0; i < Math.min(15, raw.length) && hr < 0; i++) if (raw[i].some((v) => /型號|料號|sku|model|品名/i.test(v))) hr = i;
    const width = Math.max.apply(null, raw.slice(0, 50).map((r) => r.length).concat([1]));
    const head = hr >= 0 ? raw[hr] : Array.from({ length: width }, (_, i) => '第 ' + (i + 1) + ' 欄');
    let map = hr >= 0 ? guessCols(head) : {};
    if (hr < 0) {   // 沒有標題列：猜舊平台格式（型號,SKU,說明,類別,啟用,品牌）或新格式（型號,品名,啟用,備註）
      map = width >= 6 ? { model: 0, name: 3, note: 1, on: 4, brand: 5 } : { model: 0, name: 1, on: 2, note: 3 };
    }
    MS.imp = { file: f.name, head: head, data: raw.slice(hr + 1).filter((r) => r.some((v) => v !== '')), map: map, mode: 'merge' };
    drawModels(body);
  }

  const onVal = (v) => { const s = String(v).trim().toUpperCase(); return !(s === 'FALSE' || s === '否' || s === 'N' || s === 'NO' || s === '0' || s === '停用' || s === 'X'); };

  function importRows() {
    const p = MS.imp, m = p.map, g = (r, k) => (m[k] >= 0 && m[k] !== undefined ? String(r[m[k]] || '').trim() : '');
    let skipBrand = 0, noModel = 0;
    const out = [];
    p.data.forEach((r) => {
      const b = g(r, 'brand');
      if (b && b.toLowerCase() !== MS.brand.toLowerCase()) { skipBrand++; return; }
      const model = g(r, 'model').replace(/^'/, '').replace(/\s+/g, ' ').slice(0, 60);
      if (!model) { noModel++; return; }
      let name = g(r, 'name').replace(/\s*\((NEW|newish)\)/gi, '').trim();
      if (!name || mkey(name) === mkey(model)) name = g(r, 'desc') || name;
      out.push({ model: model, name: name.slice(0, 120), on: m.on >= 0 ? onVal(g(r, 'on')) : null, note: m.note >= 0 ? g(r, 'note').slice(0, 200) : null });
    });
    return { rows: out, skipBrand: skipBrand, noModel: noModel };
  }

  function importPanel(body) {
    const el = X().el, p = MS.imp;
    const box2 = el('div', { class: 'nrule imp' });
    box2.appendChild(el('div', { class: 'nrule-top' }, [el('b', { text: '匯入「' + p.file + '」到 ' + MS.brand }), el('span', { class: 'muted small', text: '先對好欄位，看預覽沒問題再按「套用到表格」，最後按「儲存」。' })]));
    const opts = [el('option', { value: '-1', text: '（沒有）' })].concat(p.head.map((h, i) => el('option', { value: String(i), text: (h || '第 ' + (i + 1) + ' 欄').slice(0, 30) })));
    const sels = COLS.map((c) => {
      const s = el('select', { 'aria-label': c[1] + ' 對應哪一欄' }, opts.map((o) => o.cloneNode(true)));
      s.value = String(p.map[c[0]] >= 0 ? p.map[c[0]] : -1);
      s.addEventListener('change', () => { p.map[c[0]] = Number(s.value); preview(); });
      return el('label', { class: 'small fieldi' }, [c[1], s]);
    });
    box2.appendChild(el('div', { class: 'grid2' }, sels));
    const modes = [['merge', '合併：同型號更新，新的加在最後，表格裡其他型號保留'], ['replace', '取代：整份換成檔案內容（檔案裡沒有的型號會刪掉）']].map((x) => {
      const r = el('input', { type: 'radio', name: 'imp-mode', value: x[0] }); r.checked = p.mode === x[0];
      r.addEventListener('change', () => { p.mode = x[0]; preview(); });
      return el('label', { class: 'ck small' }, [r, x[1]]);
    });
    box2.appendChild(el('div', { class: 'nrow col' }, modes));
    const pv = el('div', { class: 'small' }); box2.appendChild(pv);
    const go = el('button', { class: 'btn btn-primary', text: '套用到表格' });
    box2.appendChild(el('div', { class: 'admin-act' }, [go, el('button', { class: 'btn btn-ghost', text: '取消匯入', onclick: () => { MS.imp = null; drawModels(body); } })]));
    body.appendChild(box2);

    function preview() {
      pv.textContent = '';
      if (!(p.map.model >= 0)) { pv.appendChild(el('p', { class: 'warn', text: '請選「型號」是哪一欄' })); go.disabled = true; return; }
      const r = importRows(); go.disabled = !r.rows.length;
      const have = {}; MS.rows.forEach((x) => { have[mkey(x.model)] = true; });
      const fresh = r.rows.filter((x) => !have[mkey(x.model)]).length;
      pv.appendChild(el('p', { text: '檔案可匯入 ' + r.rows.length + ' 個型號' + (p.mode === 'merge' ? '（新增 ' + fresh + '、更新 ' + (r.rows.length - fresh) + '）' : '（表格會換成這 ' + r.rows.length + ' 個）') +
        (r.skipBrand ? '｜品牌不是 ' + MS.brand + ' 的 ' + r.skipBrand + ' 列略過' : '') + (r.noModel ? '｜沒有型號的 ' + r.noModel + ' 列略過' : '') }));
      pv.appendChild(el('div', { class: 'mtable-wrap' }, [el('table', { class: 'mtable mini' }, [
        el('thead', {}, [el('tr', {}, ['型號', '品名', '啟用', '備註'].map((h) => el('th', { text: h })))]),
        el('tbody', {}, r.rows.slice(0, 5).map((x) => el('tr', {}, [x.model, x.name, x.on === null ? '（不變）' : x.on ? '✓' : '—', x.note === null ? '' : x.note].map((v) => el('td', { text: v })))))
      ])]));
    }
    go.addEventListener('click', () => {
      const r = importRows();
      if (p.mode === 'replace') {
        const seen = {};
        MS.rows = r.rows.filter((x) => { const k = mkey(x.model); if (seen[k]) return false; seen[k] = true; return true; })
          .map((x) => ({ model: x.model, name: x.name, on: x.on === null ? true : x.on, note: x.note || '' }));
      } else {
        const idx = {}; MS.rows.forEach((x) => { idx[mkey(x.model)] = x; });
        r.rows.forEach((x) => {
          const k = mkey(x.model), cur = idx[k];
          if (cur) { if (x.name) cur.name = x.name; if (x.on !== null) cur.on = x.on; if (x.note) cur.note = x.note; }
          else { const n = { model: x.model, name: x.name, on: x.on === null ? true : x.on, note: x.note || '' }; MS.rows.push(n); idx[k] = n; }
        });
      }
      MS.src = '匯入 ' + p.file;
      MS.imp = null; MS.dirty = true; MS.q = '';
      X().toast('已套用到表格，檢查沒問題後按「儲存」');
      drawModels(body);
    });
    preview();
  }

  /* 管理訂單：清單外型號一鍵加入型號清單 */
  function addable(o, mode) {
    const el = X().el;
    if (mode !== 'manage' || !I.canModels || !o.canEdit || I.pmBrands.indexOf(o.brand) < 0) return null;
    const cus = o.items.filter((x) => x.custom && !I.models.some((m) => m.brand === o.brand && mkey(m.model) === mkey(x.model)));
    if (!cus.length) return null;
    return el('div', { class: 'cust-act' }, [el('span', { class: 'muted small', text: '清單外：' })].concat(cus.map((x) => el('button', {
      class: 'copy', text: '把 ' + x.model + ' 加入型號清單',
      onclick: async (ev) => {
        ev.target.disabled = true;
        try {
          const r = await X().api('orders.modeladd', { brand: o.brand, model: x.model, name: '', from: o.id });
          X().toast(r.added ? '已加入 ' + o.brand + ' 型號清單，可到「型號清單」補品名' : '清單裡已經有 ' + x.model);
          I.models.push({ brand: o.brand, model: x.model, name: '' }); MS = null; ev.target.remove();
        } catch (e) { X().toast(e.message); ev.target.disabled = false; }
      }
    }))));
  }

  let fid = 0;
  function field(label, input) {
    const el = X().el;
    input.id = input.id || 'of-' + (++fid);
    return el('div', { class: 'field' }, [el('label', { for: input.id, text: label }), input]);
  }

  window.GDOrders = {
    open(container, sub) { box = container; if (sub === 'new' || sub === 'mine' || sub === 'manage' || sub === 'models') tab = sub; load(!!sub); },
    close() { const b = document.getElementById('sv-bar'); if (b) b.remove(); picked = {}; if (MS && MS.dirty) MS = null; },
    dirty() { return !!(MS && MS.dirty); }
  };
})();
