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
  /** 訂貨卡片樣式（網站外觀設定）＋品牌 Logo */
  const cardStyle = () => Object.assign({ head: '#E6F1FB', brand: 'logo', items: 'table', blogo: 44, bpos: 'left', bw: 240, bh: 130, pmside: 'same', hlogo: 24, bt: { Shure: { on: true, dark: '#000000', accent: '#B2FF33', gray: '#F2F2F2', square: true }, ifi: { on: true, dark: '#0F3D4C', nav: '#2F6F83', accent: '#C27A4A', gray: '#EEF1F3', square: false } } }, (X().site() || {}).card || {});
  /** 這個品牌有沒有開「品牌風格」 */
  const btOf = (b) => { const t = (cardStyle().bt || {})[b]; return t && t.on ? t : null; };
  function brandMark(b, big) {
    const el = X().el, src = (I && I.brandLogo || {})[b];
    const cs = cardStyle();
    if (cs.brand === 'logo' && src) { const im = el('img', { class: 'blogo', src: src, alt: b }); im.style.height = (big ? cs.blogo : cs.hlogo) + 'px'; im.style.maxWidth = big ? '100%' : '140px'; return im; }
    return el(big ? 'b' : 'span', { class: big ? '' : 'btext', text: b });
  }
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
    if (I.canModels) { tabs.push(['models', '型號清單', 0]); tabs.push(['eol', '停產清單', 0]); }
    if (I.isAdmin) tabs.push(['notify', '通知設定', 0]);
    tabs.push(['help', '使用說明', 0]);
    box.appendChild(el('div', { class: 'seg sv-tabs', role: 'tablist' }, tabs.map((t) =>
      el('button', { class: tab === t[0] ? 'on' : '', role: 'tab', 'aria-selected': String(tab === t[0]), onclick: () => { if (t[0] !== tab && (tab === 'models' || tab === 'eol') && !leaveLists()) return; tab = t[0]; render(); } },
        [t[1] + (t[2] ? '（' + t[2] + '）' : '')]))));
    // 型號清單有沒存的修改，換分頁前先問
    const body = el('div', { class: 'panel sv-body' });
    box.appendChild(body);
    if (tab === 'new') newTab(body);
    if (tab === 'mine') listOrders(body, mine, 'mine');
    if (tab === 'manage') manageTab(body);
    if ((tab === 'models' || tab === 'eol') && I.canModels) listTab(tab, body);
    if (tab === 'help') helpTab(body);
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
    body.appendChild(helpBox([
      ['每個品牌各自的 PM', '在品牌那列填 PM 的 Google Email。一個品牌可以有多個 PM（用逗號分開），一個人也可以負責多個品牌（每個品牌都填他）。'],
      ['PM 的帳號', '先到「帳號與權限 → 帳號」新增，角色選「PM」。PM 自己也要訂貨的話，「可訂貨品牌」空白＝全部品牌都能訂。'],
      ['PM 能做什麼', '只看得到、只能處理自己品牌的訂貨申請；只收自己品牌的新申請／急件通知；可以管理自己品牌的「型號清單」和「停產清單」（匯入、編輯）。'],
      ['換人', '改這裡的 Email 就好，型號、停產、訂單資料都不會不見。'],
      ['新品牌', '按「＋ 新增品牌」、勾啟用、儲存。之後到「型號清單」「停產清單」選這個品牌匯入，會自動建分頁。']
    ]));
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

    const pmOf = (b) => ((I.brandPm && I.brandPm[b]) || []).map((p) => p.name).join('、');
    const curBt = btOf(draft.brand);
    body.classList.toggle('bt', !!curBt);
    if (curBt) X().applyBt(body, curBt);
    body.appendChild(el('div', { class: 'label', text: '1．選品牌（可以混著訂：切換品牌，已加的型號會保留，送出時自動依品牌分給各自的 PM）' }));
    const cs = cardStyle(), al = { left: 'flex-start', center: 'center', right: 'flex-end' }[cs.bpos];
    const bsel = el('div', { class: 'bsel', role: 'radiogroup', 'aria-label': '品牌' }, I.brands.map((b) => {
      const n = draft.items.filter((x) => x.brand === b).length;
      const btn = el('button', { class: 'bsel-b' + (draft.brand === b ? ' on' : ''), role: 'radio', 'aria-checked': String(draft.brand === b),
        onclick: () => { if (draft.brand === b) return; draft.brand = b; render(); } }, [
        el('span', { class: 'bsel-l' }, [brandMark(b, true)]),
        el('span', { class: 'small', text: '負責 PM：' + (pmOf(b) || '未指定') }),
        el('span', { class: 'small bsel-n', text: n ? '已加 ' + n + ' 項' : '' })]);
      const tb = btOf(b); if (tb) { btn.classList.add('bt-b'); X().applyBt(btn, tb); }
      btn.style.minHeight = cs.bh + 'px'; btn.style.alignItems = cs.pmside === 'same' ? al : 'flex-start';
      btn.querySelector('.bsel-l').style.justifyContent = al;
      if (cs.pmside === 'same') btn.style.textAlign = cs.bpos === 'right' ? 'right' : cs.bpos === 'center' ? 'center' : 'left';
      return btn;
    }));
    bsel.style.gridTemplateColumns = 'repeat(auto-fill,minmax(' + Math.min(cs.bw, 320) + 'px,' + cs.bw + 'px))';
    body.appendChild(bsel);
    body.appendChild(el('div', { class: 'label', text: '2．加入 ' + draft.brand + ' 的型號' }));
    const q = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋 ' + draft.brand + ' 型號或品名', maxlength: '60', 'aria-label': '搜尋型號', autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'search' });
    const res = el('div', { class: 'rows res' });
    body.appendChild(q); body.appendChild(res);
    const cat = I.models.filter((m) => m.brand === draft.brand);
    // 依類別瀏覽：大類（｜前面）做成按鈕，點了列出那類全部型號（依小類分組）
    const top = (c) => String(c || '').split('｜')[0].trim();
    const bc = (I.brandCfg && I.brandCfg[draft.brand]) || {};
    const nm = (m) => (bc.name === false ? '' : m.name);
    const tops = bc.cat === false ? [] : cat.map((m) => top(m.cat)).filter((c, i, a) => c && a.indexOf(c) === i);
    let catSel = '';
    const chipBox = el('div', { class: 'chips catchips' });
    function drawChips() {
      chipBox.textContent = '';
      tops.forEach((c) => chipBox.appendChild(el('button', { class: 'chip' + (catSel === c ? ' on' : ''), text: c + '（' + cat.filter((m) => top(m.cat) === c).length + '）', 'aria-pressed': String(catSel === c),
        onclick: () => { catSel = catSel === c ? '' : c; q.value = ''; drawChips(); drawRes(); } })));
    }
    if (tops.length) { body.insertBefore(el('p', { class: 'muted small', text: '打型號搜尋，或點類別瀏覽：' }), q); body.insertBefore(chipBox, q); drawChips(); }
    const pickBtn = (it) => el('button', { class: 'pick', onclick: () => { addItem(it.model, nm(it), false); X().toast('已加入 ' + it.model); } },
      [el('b', { text: it.model }), el('span', { class: 'muted small', text: nm(it) }), el('span', { class: 'plus', text: '＋' })]);
    function drawRes() {
      res.textContent = '';
      const toks = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (!toks.length) {
        if (!catSel) return;
        const inCat = cat.filter((m) => top(m.cat) === catSel);
        const subs = inCat.map((m) => String(m.cat).split('｜').slice(1).join('｜') || '').filter((c, i, a) => a.indexOf(c) === i);
        subs.forEach((sub) => {
          if (subs.length > 1) res.appendChild(el('div', { class: 'label', text: sub || '其他' }));
          inCat.filter((m) => (String(m.cat).split('｜').slice(1).join('｜') || '') === sub).forEach((m) => res.appendChild(pickBtn(m)));
        });
        return;
      }
      if (catSel) { catSel = ''; drawChips(); }
      X().rank(cat, toks, (m) => [[m.model, 2], [nm(m), 1], [m.cat || '', 0.5]], 8).forEach((r) => res.appendChild(
        el('button', { class: 'pick', onclick: () => { addItem(r.it.model, nm(r.it), false); q.value = ''; drawRes(); } },
          [el('b', { text: r.it.model }), el('span', { class: 'muted small', text: nm(r.it) }), el('span', { class: 'plus', text: '＋' })])));
      const typed = q.value.trim();
      res.appendChild(el('button', { class: 'pick other', onclick: () => { addItem(typed.slice(0, 60), '', true); q.value = ''; drawRes(); } },
        [el('span', { text: '清單裡沒有？直接加入「' + typed + '」' }), el('span', { class: 'plus', text: '＋' })]));
    }
    let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(drawRes, 150); });

    const list = el('div', { class: 'rows' });
    body.appendChild(list);
    const sumTxt = el('span', { class: 'sendbar-t' });
    function drawItems() {
      list.textContent = '';
      sumTxt.textContent = draft.items.length ? '已選 ' + draft.items.length + ' 個型號・共 ' + draft.items.reduce((t, x) => t + (x.qty || 0), 0) + ' 件' : '還沒有加入型號';
      if (!draft.items.length) { list.appendChild(el('p', { class: 'muted small', text: '還沒有加入型號' })); return; }
      const bs = draft.items.map((x) => x.brand).filter((b, i, a) => a.indexOf(b) === i);
      if (bs.length > 1) list.appendChild(el('p', { class: 'small', text: '這次會拆成 ' + bs.length + ' 張單：' + bs.map((b) => b + '（通知 ' + (pmOf(b) || '未指定 PM') + '）').join('、') }));
      let lastB = '';
      draft.items.slice().sort((a, b) => (a.brand === b.brand ? 0 : bs.indexOf(a.brand) - bs.indexOf(b.brand))).forEach((it) => {
        const i = draft.items.indexOf(it);
        if (it.brand !== lastB) { lastB = it.brand; list.appendChild(el('div', { class: 'label', text: it.brand + '　→ ' + (pmOf(it.brand) || '未指定 PM') })); }
        const qty = el('input', { type: 'number', min: '1', max: '9999', inputmode: 'numeric', value: String(it.qty), class: 'qty', 'aria-label': it.model + ' 數量' });
        qty.addEventListener('input', () => { it.qty = Math.max(0, Math.floor(Number(qty.value)) || 0); sumTxt.textContent = '已選 ' + draft.items.length + ' 個型號・共 ' + draft.items.reduce((t, x) => t + (x.qty || 0), 0) + ' 件'; });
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
      const hit = draft.items.find((x) => x.model === model && x.brand === draft.brand);
      if (hit) hit.qty += 1; else draft.items.push({ brand: draft.brand, model: model, name: name, qty: 1, custom: custom });
      drawItems();
      const n = body.querySelector('.bsel-b.on .bsel-n'); if (n) n.textContent = '已加 ' + draft.items.filter((x) => x.brand === draft.brand).length + ' 項';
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
      if (draft.need && draft.need < plus(-1)) { msg.textContent = '需求日 ' + draft.need + ' 已經過了，請確認年份'; return; }
      send.disabled = true; send.textContent = '送出中…';
      try {
        draft.items.forEach((x) => { if (!x.brand) x.brand = draft.brand; });
        const r = await X().api('orders.create', draft);
        X().toast('已送出 ' + r.id + ((r.ids || []).length > 1 ? '（依品牌拆成 ' + r.ids.length + ' 張，各自通知 PM）' : ''));
        draft = { brand: draft.brand, items: [], need: '', urgent: false, cust: '', note: '' };
        tab = 'mine'; load(true);
      } catch (e) { msg.textContent = e.message; send.disabled = false; send.textContent = '送出申請'; }
    });
    body.appendChild(msg);
    // 送出列固定在畫面下方：一直看得到已選幾件，不用捲回去找按鈕
    body.appendChild(el('div', { class: 'sendbar' }, [sumTxt, send]));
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
    let card = null;
    if (cb) { cb.checked = !!picked[o.id]; cb.addEventListener('change', () => { if (cb.checked) picked[o.id] = o.status; else delete picked[o.id]; if (card) card.classList.toggle('picked', cb.checked); bulkBar(); }); }
    const act = [];
    if (mode === 'mine' && o.mine && o.status === '已登記') act.push(el('button', { class: 'copy', text: '取消申請', onclick: () => cancel(o) }));
    if (o.canReply && o.status !== '已取消') act.push(el('button', { class: 'copy', text: '留言', onclick: (e) => { const r = e.target.closest('.ocard').querySelector('.otl-reply'); if (r) { r.hidden = !r.hidden; if (!r.hidden) r.querySelector('input').focus(); } } }));
    if (mode === 'manage' && o.canEdit && o.status !== '已取消') {   // 少用的功能收進「更多」，畫面保持乾淨
      const more = [el('button', { class: 'copy', text: '填下訂數量', onclick: (e) => qtyForm(o, e.target) })];
      const ad = addable(o, mode); if (ad) Array.from(ad.querySelectorAll('button')).forEach((x) => more.push(x));
      if (o.status !== '已到貨') more.push(el('button', { class: 'copy', text: '取消此單', onclick: () => cancel(o) }));
      act.push(el('details', { class: 'omore' }, [el('summary', { class: 'copy', text: '⋯ 更多' }), el('div', { class: 'omore-m' }, more)]));
    }
    const cs = cardStyle();
    const hd = el('div', { class: 'ocard-hd' + (cs.head === 'none' ? ' plain' : '') }, [
      cb ? el('label', { class: 'pickbox', title: '勾選後在下方更新狀態' }, [cb]) : null,
      el('b', { class: 'oid', text: o.id }),
      brandMark(o.brand, false),
      el('span', { class: 'muted', text: '｜' }),
      el('b', { text: o.at }),
      mode === 'manage' ? el('span', { class: 'muted small', text: o.name }) : null,
      el('span', { class: 'stag ' + (o.status === '已取消' ? 'muted' : o.status === '已到貨' ? 'ok' : 'info'), text: o.status }),
      o.urgent ? el('span', { class: 'stag bad', text: '急件' }) : null
    ]);
    const ob = btOf(o.brand);
    if (cs.head !== 'none' && !ob) hd.style.background = cs.head;
    card = el('div', { class: 'ocard' + (ob ? ' bt' : '') + (o.late ? ' late' : '') + (o.urgent && o.status === '已登記' ? ' urg' : '') + (cb && cb.checked ? ' picked' : '') }, [
      hd,
      itemsView(o, cs),
      el('div', { class: 'small' + (o.late ? ' warn' : ' muted'), text: [
        o.need ? '需求日 ' + o.need : '', o.sl ? 'Schedule Line ' + o.sl : '', o.eta ? '預計到台 ' + o.eta : '',
        o.arrived ? '已到貨 ' + o.arrived : '', o.late ? '⚠ 趕不上需求日' : ''].filter(Boolean).join('　') }),
      o.cust || o.note || o.cancel ? el('div', { class: 'muted small', text: [o.cust ? '客戶／專案：' + o.cust : '', o.note ? '備註：' + o.note : '', o.cancel ? '取消原因：' + o.cancel : ''].filter(Boolean).join('　') }) : null,
      el('div', { class: 'muted small', text: '負責 PM：' + (((I.brandPm || {})[o.brand] || []).map((p) => p.name).join('、') || '未指定') }),
      timeline(o),
      act.length ? el('div', { class: 'cust-act' }, act) : null
    ]);
    if (ob) X().applyBt(card, ob);
    return card;
  }

  /** 訂了哪些型號：表格（型號｜品名｜申請｜下訂）或一行；品名欄跟著品牌的欄位設定 */
  function itemsView(o, cs) {
    const el = X().el;
    const dn = (x) => (x.ordered === null || x.ordered === undefined ? '—' : String(x.ordered));
    if (cs.items === 'line') return el('div', { class: 'small', text: o.items.map((x) => x.model + ' × ' + x.qty + (x.ordered !== null && x.ordered !== undefined && x.ordered !== x.qty ? '（實際下訂 ' + x.ordered + '）' : '')).join('、') });
    const showName = !((I.brandCfg || {})[o.brand] && I.brandCfg[o.brand].name === false) && o.items.some((x) => x.name);
    const head = ['型號'].concat(showName ? ['品名'] : []).concat(['申請', '下訂']);
    return el('table', { class: 'oitems' }, [
      el('thead', {}, [el('tr', {}, head.map((h, i) => el('th', { class: i >= head.length - 2 ? 'n' : '', text: h })))]),
      el('tbody', {}, o.items.map((x) => el('tr', { class: x.ordered !== null && x.ordered !== undefined && x.ordered !== x.qty ? 'diff' : '' },
        [el('td', { text: x.model + (x.custom ? '（清單外）' : '') })].concat(showName ? [el('td', { class: 'muted', text: x.name || '' })] : [])
          .concat([el('td', { class: 'n', text: String(x.qty) }), el('td', { class: 'n', text: dn(x) })]))))
    ]);
  }

  /** 進度追蹤（像宅配查件）：最新在最上面、亮色；舊的變灰。最上面一列虛線＝下一步在等誰。申請人和負責 PM 可以留言。 */
  function timeline(o) {
    const el = X().el;
    const tl = (o.tl || []).slice().reverse();   // 新的在上面
    const pmName = ((I.brandPm || {})[o.brand] || []).map((p) => p.name).join('、') || '品牌 PM';
    const LABEL = { '建立': '已登記', '狀態': '', '交期': '交期確認', '下訂': '已下訂數量', '留言': '留言', '取消': '已取消' };
    const next = o.status === '已登記' ? ['等待處理', pmName + ' 確認需求、通知原廠']
      : o.status === '已通知訂貨 PM' ? ['等待下訂', pmName + ' 跟原廠下訂']
      : o.status === '已下訂' ? (o.eta ? ['運送中', '預計 ' + o.eta + ' 到台'] : ['等待交期', '等原廠回 Schedule Line']) : null;
    const box = el('div', { class: 'trk' });
    box.appendChild(el('div', { class: 'trk-h' }, [el('span', { text: '時間' }), el('span', { text: '目前狀態' }), el('span', { text: '負責人' })]));
    const rows = el('div', { class: 'trk-rows' });
    if (next) rows.appendChild(el('div', { class: 'trk-r next' }, [
      el('span', { class: 'trk-t', text: '下一步' }), el('span', { class: 'trk-dot' }),
      el('span', { class: 'trk-s' }, [el('b', { text: next[0] }), el('small', { text: next[1] })]),
      el('span', { class: 'trk-w', text: o.status === '已下訂' && o.eta ? '原廠' : pmName })]));
    const LIMIT = 2;   // 平常只看最新兩筆，其他按「顯示全部」
    tl.forEach((x, i) => {
      const status = x.type === '狀態' ? x.text : LABEL[x.type] || x.type;
      const detail = x.type === '狀態' ? '' : x.type === '建立' ? x.text.replace(/^送出申請(（急件）)?：?/, '') : x.text.replace(/^(跟原廠下訂：|已取消：?)/, '');
      const r = el('div', { class: 'trk-r' + (i === 0 ? ' now' : '') + (x.type === '留言' ? ' msg' : '') + (i >= LIMIT ? ' more' : '') }, [
        el('span', { class: 'trk-t', text: x.at.replace(/^\d{4}-/, '').replace('-', '/') }),
        el('span', { class: 'trk-dot' }),
        el('span', { class: 'trk-s' }, [el('b', { text: status }), detail ? el('small', { text: detail }) : null]),
        el('span', { class: 'trk-w', text: x.name || (x.pm ? pmName : '申請人') })]);
      rows.appendChild(r);
    });
    box.appendChild(rows);
    if (tl.length > LIMIT) {
      const t = el('button', { class: 'trk-more', text: '顯示全部 ' + tl.length + ' 筆' });
      t.addEventListener('click', () => { const on = box.classList.toggle('all'); t.textContent = on ? '收起' : '顯示全部 ' + tl.length + ' 筆'; });
      box.appendChild(t);
    }
    if (o.canReply && o.status !== '已取消') {
      const inp = el('input', { maxlength: '500', placeholder: o.mine ? '問 PM，例如：客戶很急，能先調貨嗎？' : '回覆申請人，例如：已向原廠確認，預計下週出貨', 'aria-label': '留言給' + (o.mine ? '負責 PM' : '申請人') });
      const send = el('button', { class: 'btn btn-outline', text: '留言' });
      const go = async () => {
        const t = inp.value.trim(); if (!t) return;
        send.disabled = true;
        try {
          await X().api('orders.reply', { id: o.id, text: t });
          const me = X().me(), nw = new Date(), p2 = (n) => String(n).padStart(2, '0');
          (o.tl = o.tl || []).push({ at: nw.getFullYear() + '-' + p2(nw.getMonth() + 1) + '-' + p2(nw.getDate()) + ' ' + p2(nw.getHours()) + ':' + p2(nw.getMinutes()),
            type: '留言', text: t, name: me.name || me.email, pm: !o.mine || (I.pmBrands || []).indexOf(o.brand) >= 0 });
          box.replaceWith(timeline(o));
          X().toast('已送出，會通知' + (o.mine ? '負責 PM' : '申請人'));
        } catch (e) { X().toast(e.message); send.disabled = false; }
      };
      send.addEventListener('click', go);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) go(); });
      const rb = el('div', { class: 'otl-reply' }, [inp, send]); rb.hidden = true;
      box.appendChild(rb);
    }
    return box;
  }

  /** PM：跟原廠實際下訂幾台（每個品項；預設＝申請數量） */
  function qtyForm(o, btn) {
    const el = X().el;
    const card = btn.closest('.ocard');
    const old = card.querySelector('.qtyf'); if (old) { old.remove(); return; }
    const ins = o.items.map((x) => { const i = el('input', { type: 'number', min: '0', max: '9999', inputmode: 'numeric', class: 'qty', 'aria-label': x.model + ' 實際下訂數量' }); i.value = String(x.ordered !== null && x.ordered !== undefined ? x.ordered : x.qty); return [x, i]; });
    const save = el('button', { class: 'btn btn-primary', text: '儲存下訂數量' });
    save.addEventListener('click', async () => {
      save.disabled = true;
      try {
        await X().api('orders.qty', { id: o.id, items: ins.map((p) => ({ model: p[0].model, ordered: p[1].value })) });
        X().toast('已記錄；數量跟申請不同會通知申請人'); load(true);
      } catch (e) { X().toast(e.message); save.disabled = false; }
    });
    card.appendChild(el('div', { class: 'qtyf nrule' }, [el('p', { class: 'small muted', text: '填你實際跟原廠下訂的數量（預設＝業務申請的數量）。跟申請不同時會自動通知業務，並記在時間軸。' })]
      .concat(ins.map((p) => el('div', { class: 'item' }, [el('div', { class: 'item-m' }, [el('b', { text: p[0].model }), el('span', { class: 'muted small', text: '申請 ' + p[0].qty })]), p[1]])))
      .concat([el('div', { class: 'admin-act' }, [save])])));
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

  /** 勾選後的更新面板：狀態預設＝下一步；選「已下訂」才出現交期；備註選填（會記在進度、通知業務） */
  function bulkBar() {
    const el = X().el;
    let b = document.getElementById('sv-bar'); if (b) b.remove();
    const ids = Object.keys(picked);
    if (!ids.length || tab !== 'manage') return;
    const cur = ids.map((id) => STEP.indexOf(picked[id]));
    const nextI = Math.min(3, Math.max(1, Math.min.apply(null, cur) + 1));
    let st = STEP[nextI];
    const LBL = { '已通知訂貨 PM': '已通知原廠', '已下訂': '已下訂', '已到貨': '已到貨' };
    const seg = el('div', { class: 'bb-seg', role: 'radiogroup', 'aria-label': '改成哪個狀態' });
    const sl = el('input', { type: 'date', 'aria-label': 'Schedule Line（原廠出貨日，選填）' });
    const slBox = el('label', { class: 'bb-sl' }, ['交期 Schedule Line（選填）', sl]);
    const note = el('input', { maxlength: '300', placeholder: '備註（選填）例如：原廠缺貨，改 1/20 出', 'aria-label': '備註，會通知業務' });
    const go = el('button', { class: 'btn btn-primary bb-go' });
    function drawSeg() {
      seg.textContent = '';
      STEP.slice(1).forEach((x) => seg.appendChild(el('button', { type: 'button', class: st === x ? 'on' : '', role: 'radio', 'aria-checked': String(st === x), text: LBL[x],
        onclick: () => { st = x; drawSeg(); } })));
      slBox.hidden = st !== '已下訂';
      go.textContent = '更新 ' + ids.length + ' 張為「' + LBL[st] + '」';
    }
    go.addEventListener('click', async () => {
      go.disabled = true;
      try {
        const r = await X().api('orders.update', { ids: ids, status: st, sl: st === '已下訂' ? sl.value : '', note: note.value.trim() });
        picked = {}; X().toast('已更新 ' + r.updated + ' 張，已通知業務'); load(true);
      } catch (e) { X().toast(e.message); go.disabled = false; }
    });
    drawSeg();
    b = el('div', { id: 'sv-bar', class: 'sv-bar bb' }, [
      el('div', { class: 'bb-top' }, [el('b', { text: '已選 ' + ids.length + ' 張' }), el('button', { class: 'btn btn-ghost', text: '取消勾選', onclick: () => { picked = {}; render(); } })]),
      seg, slBox, note, go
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



  /* ---------- 使用說明（依角色：業務、訂貨 PM、管理者、通知） ---------- */
  function helpTab(body) {
    const el = X().el;
    const isPm = (I.pmBrands || []).length > 0 && !I.isViewer;
    const sec = (title, open, kids) => { const d = el('details', { class: 'guide' }, [el('summary', { text: title })].concat(kids)); if (open) d.open = true; return d; };
    const steps = (arr) => el('ol', { class: 'guide-steps' }, arr.map((x) => el('li', {}, [el('b', { text: x[0] }), el('span', { text: x[1] })])));
    const p = (t) => el('p', { class: 'small', text: t });
    body.appendChild(el('p', { class: 'muted small', text: '業務訂貨是「業務提出需求 → 品牌 PM 跟原廠下訂 → 填交期 → 到貨」的流程。下面依你的角色看就好，點標題展開。' }));

    // 流程圖（文字版）
    body.appendChild(el('div', { class: 'gflow' }, [
      ['業務', '送出申請'], ['系統', '通知該品牌 PM'], ['PM', '跟原廠下訂、填數量'], ['PM', '填 Schedule Line → 算出預計到台'], ['PM', '到貨後改「已到貨」'], ['業務', '每一步都收到通知']
    ].map((x, i) => el('div', { class: 'gflow-s' }, [el('span', { class: 'gflow-n', text: String(i + 1) }), el('small', { text: x[0] }), el('b', { text: x[1] })]))));

    body.appendChild(sec('一般業務：怎麼申請、怎麼追進度', !isPm, [
      steps([
        ['選品牌', '「新增申請」最上面點品牌大區塊（每塊寫負責 PM）。可以混著訂：Shure 加完再點 ifi 加，前面的不會清掉。'],
        ['加型號', '打型號搜尋，或點類別按鈕瀏覽，點一下加入；清單裡沒有的型號，點「直接加入」也可以（會標「清單外」）。用 − ＋ 調數量。'],
        ['填需求資訊', '需求日＝客戶要的日期（選填，PM 會看這個排優先）；客戶或專案、備註選填。真的很急再勾「急件」，會立刻寄 Email 給 PM。'],
        ['送出', '混了不同品牌會自動拆成幾張單，各自通知該品牌 PM。單號會顯示在畫面上。'],
        ['追進度', '「我的申請」每張單有進度追蹤表（像宅配查件）：最上面是「下一步」在等誰，下面是每一步的時間、狀態、負責人，最新的是綠色。'],
        ['問 PM', '在進度表底下打字按「留言」，PM 會收到通知；PM 回覆你也會收到。'],
        ['趕不上需求日', '預計到台晚於需求日，卡片會變紅並標「⚠ 趕不上需求日」，可以在進度底下留言問 PM。'],
        ['取消', 'PM 還沒處理（已登記）前可以自己按「取消申請」；之後要取消請在留言跟 PM 說。']
      ])
    ]));

    body.appendChild(sec('訂貨 PM：收到通知後怎麼處理', isPm, [
      steps([
        ['收到通知', '業務送單後，你會在總入口右上角 🔔 看到紅色數字（App 通知）；急件同時會寄 Email。點通知就會跳到「管理」。'],
        ['看待處理', '「管理」分頁上方點「待處理」，只會看到你負責品牌的單；急件有紅色標籤。'],
        ['通知原廠／下訂', '勾選要處理的單（可以一次勾多張），下方出現操作列：狀態選「已通知訂貨 PM」或「已下訂」，按「套用」。系統自動記下時間並通知業務。'],
        ['填實際下訂數量', '原廠只給部分、或你調整了數量：在那張單按「填下訂數量」，輸入實際跟原廠訂的台數，按「儲存下訂數量」。跟申請不同會自動通知業務，卡片顯示「實際下訂 2」。'],
        ['填交期（到貨時間）', '原廠回 Schedule Line 後：勾選單 → 狀態選「已下訂」→ 操作列的 Schedule Line 填日期 → 套用。系統自動加「到台天數」（系統設定，預設 14 天）算出「預計到台日」，業務馬上看得到；晚於需求日會標紅提醒。交期改了就再填一次。'],
        ['回覆業務', '在單上進度表底下打字按「留言」（例如原廠缺貨、改替代型號），業務會收到通知。'],
        ['到貨', '貨到台灣後勾選單 → 狀態選「已到貨」→ 套用，業務會收到通知，單子就結案。'],
        ['取消', '原廠停產或業務不要了：按「取消此單」並寫原因，業務會收到通知。'],
        ['型號與停產', '「型號清單」管理業務能選哪些型號（可以匯入 CSV）；「停產清單」裡停產日期已過的型號，業務選型號時會自動隱藏（即將停產、售完即停的照樣可以訂）。'],
        ['匯出與週報', '「管理」可以匯出 CSV；每週五系統會自動寄週報 Excel（設定在「帳號與權限 → 通知與排程」）。']
      ])
    ]));

    body.appendChild(sec('通知會出現在哪裡？', false, [
      el('table', { class: 'gtable' }, [el('thead', {}, [el('tr', {}, ['事件', '誰收到', '總入口 🔔', 'Email'].map((h) => el('th', { text: h })))]),
        el('tbody', {}, [
          ['業務送出一般申請', '該品牌 PM', '✓', '預設不寄（可打開）'],
          ['業務送出急件', '該品牌 PM', '✓', '✓'],
          ['PM 改狀態、填交期、取消', '申請的業務', '✓', '預設不寄（可打開）'],
          ['下訂數量跟申請不同', '申請的業務', '✓', '依「狀態更新」設定'],
          ['業務留言', '該品牌 PM', '✓', '依「新申請」設定'],
          ['PM 回覆', '申請的業務', '✓', '依「狀態更新」設定'],
          ['每週週報', 'PM、相關業務、週報收件人', '', '✓（附 Excel）']
        ].map((r) => el('tr', {}, r.map((c) => el('td', { text: c })))))]),
      p('🔔 在每一頁的右上角，有新通知會出現紅色數字（網頁開著時每 3 分鐘自動檢查一次）；點開可以看全部、全部標已讀，點一則會跳到對應頁面（PM 到「管理」、業務到「我的申請」）。'),
      p('想在手機上即時收到：請管理者到「帳號與權限 → 通知與排程」，把「新申請」（給 PM）或「狀態更新」（給業務）的 Email 打開，信會寄到登入用的 Google 信箱。手機瀏覽器開總入口後「加入主畫面」，之後從主畫面一鍵就能打開。'),
      p('誰是 PM：管理者在「帳號與權限 → 帳號」編輯該同事，角色選 PM 並勾「負責訂貨的品牌」；或在「通知設定 → 品牌與訂貨 PM」填 Email。兩邊是同一份資料。')
    ]));

    if (I.isAdmin) body.appendChild(sec('管理者：第一次設定', false, [
      steps([
        ['品牌與 PM', '「通知設定 → 品牌與訂貨 PM」新增品牌、填 PM 的 Google Email、勾啟用。'],
        ['型號', '「型號清單」先選品牌，再匯入 CSV（例如 訂貨型號-Shure.csv）。'],
        ['到台天數', '系統設定「到台天數」＝Schedule Line 之後幾天到台灣（預設 14）。'],
        ['通知方式', '「帳號與權限 → 通知與排程」決定每種事件要不要 App 通知、要不要寄信、週報幾點寄。'],
        ['同事帳號', '新同事登入後可以自己送「加入申請」，你在「帳號與權限 → 加入申請」核准。']
      ])
    ]));
  }

  /* ---------- 型號清單、停產清單（訂貨 PM 管自己的品牌；管理者全部） ----------
   * 兩種清單共用同一套：表格編輯、匯入 CSV／Excel（對欄位＋預覽）、匯出、儲存。
   */

  const KINDS = {
    models: {
      title: '型號清單', list: 'orders.models', save: 'orders.modelsave', file: '訂貨型號', unit: '個型號',
      intro: '這裡就是業務訂貨時可以選的型號。改完按「儲存」才會生效；停產清單裡停產日期已過的型號，訂貨頁會自動隱藏。',
      cols: [{ k: 'model', h: '型號', max: 60, req: true }, { k: 'name', h: '品名', max: 120 }, { k: 'cat', h: '類別', max: 40, ph: '大類｜小類' }, { k: 'on', h: '啟用', check: true }, { k: 'note', h: '備註', max: 200 }],
      imp: [['model', '型號（必填）'], ['name', '品名'], ['desc', '品名空白或跟型號一樣時，改用'], ['cat', '類別'], ['on', '啟用'], ['note', '備註'], ['brand', '品牌（只匯入這個品牌的列）']],
      blank: () => ({ model: '', name: '', cat: '', on: true, note: '' }),
      guess(h, find) {
        const m = {};
        const sku = find(/^(sku|料號|partno|partnumber|part#|itemno|品號)/);
        if (sku >= 0) { m.model = sku; m.name = find(/型號|品名|名稱|name|說明|description|desc/, [sku]); m.desc = find(/說明|description|desc/, [sku, m.name]); }
        else { m.model = find(/型號|model/); m.name = find(/品名|名稱|name|說明|description|desc/, [m.model]); }
        m.cat = find(/類別|分類|category|系列|產品線|series/); m.on = find(/啟用|enable|active|上架/); m.note = find(/備註|note|remark/); m.brand = find(/^(品牌|brand)$/);
        return m;
      },
      noHead: (w) => (w >= 6 ? { model: 0, cat: 3, note: 1, on: 4, brand: 5 } : { model: 0, name: 1, on: 2, note: 3, cat: 4 }),
      help: [
        ['誰看得到這頁', '管理者看全部品牌；訂貨 PM 只看得到自己負責的品牌；業務和檢視者看不到。'],
        ['怎麼指定品牌 PM', '管理者到「通知設定 → 品牌與訂貨 PM」，在品牌那列填 PM 的 Google Email（多個用逗號）。PM 的帳號也要先加在「帳號與權限」。'],
        ['新品牌', '先在「品牌與訂貨 PM」新增品牌並啟用，這裡就會出現；第一次儲存會自動建「訂貨型號-品牌」分頁。'],
        ['匯入', '支援 CSV 和 .xlsx。先對欄位、看預覽，選「合併」或「取代」，按「套用到表格」，最後按「儲存」。檔案有「品牌」欄時只匯入目前品牌。'],
        ['類別', '用「大類｜小類」兩層，例如「耳機｜入耳式」「無線｜BLX」「有線麥克風」。業務在「新增申請」可以先點大類再選型號，不用記型號。大類建議 5～10 個就好，名稱要一致（同一類不要有兩種寫法）。'],
        ['兩人同時改', '後存的人會被擋下，請重新整理再改，不會互相蓋掉。']
      ]
    },
    eol: {
      title: '停產清單', list: 'orders.eol', save: 'orders.eolsave', file: '停產', unit: '筆',
      intro: '首頁的停產資訊、搜尋、庫存水位、訂貨頁隱藏停產型號，都讀這份清單。改完按「儲存」，大約 1 分鐘內各處生效。',
      cols: [{ k: 'line', h: '產品線', max: 40 }, { k: 'model', h: '型號', max: 60, req: true }, { k: 'desc', h: '說明', max: 120 },
        { k: 'date', h: '停產日期', max: 20, ph: 'YYYY-MM-DD' }, { k: 'status', h: '狀態', max: 20, ph: '售完即停…' }, { k: 'replace', h: '取代型號', max: 80 }, { k: 'note', h: '備註', max: 160 }],
      imp: [['model', '型號（必填）'], ['line', '產品線'], ['desc', '說明'], ['date', '停產日期'], ['status', '狀態'], ['replace', '取代型號'], ['note', '備註'], ['brand', '品牌（只匯入這個品牌的列）']],
      blank: () => ({ line: '', model: '', desc: '', date: '', status: '', replace: '', note: '' }),
      guess(h, find) {   // 跟後端 Eol.gs 的認法一樣：先認取代，型號才不會被搶走
        const m = {}, used = [];
        const take = (k, re) => { const j = find(re, used); if (j >= 0) { m[k] = j; used.push(j); } };
        take('replace', /取代|替代|replace|successor|alternative/);
        take('date', /停產日|停產日期|公告日|discontinu.*date|eoldate|^date$|日期/);
        take('brand', /^(品牌|brand)$/);
        take('line', /產品線|productline|系列|series|category|分類/);
        take('status', /^(狀態|status)$/);
        take('model', /型號|discontinue[d]?sku|^sku|sku$|model|料號|partno|partnumber/);
        take('desc', /說明|description|品名|名稱|^name$/);
        take('note', /備註|note|remark|comment/);
        return m;
      },
      noHead: (w) => (w >= 7 ? { brand: 0, line: 1, model: 2, desc: 3, date: 4, replace: 5, note: 6 } : { line: 0, model: 1, desc: 2, date: 3, replace: 4, note: 5 }),
      help: [
        ['誰看得到這頁', '跟型號清單一樣：管理者看全部品牌，訂貨 PM 只看自己負責的品牌。'],
        ['資料放哪', '存在 GDPortal 試算表的「停產-品牌」分頁。放在別的檔案（指令碼屬性 EOL_FILE_IDS）的停產資料一樣會讀，但不能在這裡改。'],
        ['匯入', '原廠給的停產 Excel 改到首頁「停產資訊 → 完整清單」的停產清單頁匯入（只有管理員）：好幾個工作表、合併儲存格、英文日期都會自動整理，更新前會先比對。這裡只能手動改單筆。'],
        ['日期', '寫成 2026-12-31。Excel 的日期格式、英文日期（December 31, 2025）匯入時會自動轉；「賣完就停產」這類文字會變成狀態「售完即停」。'],
        ['原廠 Excel', '有好幾個工作表會全部一起讀；合併儲存格（產品線、停產日期只寫在第一列）會自動往下沿用。'],
        ['原廠清單移除的型號', '用「合併」匯入時，可以勾「這次檔案沒有的型號標『原廠清單已移除』」：不會刪掉，只改狀態，歷史資料留著。']
      ]
    }
  };
  const ST = {};   // 每種清單一份：{ brand, brands, rows, ver, dirty, q, legacy, other, imp, src }
  window.addEventListener('beforeunload', (e) => { if (anyDirty()) { e.preventDefault(); e.returnValue = ''; } });
  function anyDirty() { return Object.keys(ST).some((k) => ST[k] && ST[k].dirty); }

  function leaveLists() {
    if (!anyDirty()) return true;
    if (!window.confirm('清單有修改還沒儲存，確定要離開？（修改會不見）')) return false;
    Object.keys(ST).forEach((k) => { if (ST[k]) ST[k].dirty = false; });
    return true;
  }

  const mkey = (s) => String(s || '').replace(/\s+/g, '').toUpperCase();
  /** 品牌 Logo：選品牌區塊、訂貨卡片標題列都用這張（管理者、該品牌 PM 可換） */
  function logoBox(kind, body) {
    const el = X().el, S = ST[kind];
    const cur = (I.brandLogo || {})[S.brand] || S.logo || '';
    const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', hidden: true, 'aria-label': '選擇 ' + S.brand + ' Logo' });
    const save = async (logo) => {
      try {
        await X().api('orders.brandlogo', { brand: S.brand, logo: logo });
        I.brandLogo = I.brandLogo || {}; if (logo) I.brandLogo[S.brand] = logo; else delete I.brandLogo[S.brand];
        S.logo = logo; X().toast(logo ? S.brand + ' Logo 已更新' : '已改回文字'); drawList(kind, body);
      } catch (e) { X().toast(e.message); }
    };
    file.addEventListener('change', async () => {
      const f = file.files[0]; file.value = ''; if (!f) return;
      if (f.size > 5 * 1024 * 1024) { X().toast('圖片超過 5MB'); return; }
      try { save(await shrinkLogo(f)); } catch (e) { X().toast('讀不了這張圖：' + e.message); }
    });
    return el('details', { class: 'help' }, [el('summary', { text: S.brand + ' Logo：' + (cur ? '已上傳' : '還沒上傳（目前顯示文字）') }),
      el('div', { class: 'nrow' }, [cur ? el('img', { class: 'blogo big', src: cur, alt: S.brand + ' Logo' }) : el('b', { text: S.brand }),
        el('button', { class: 'btn btn-outline', text: cur ? '更換 Logo' : '上傳 Logo', onclick: () => file.click() }),
        cur ? el('button', { class: 'btn btn-ghost', text: '移除（改回文字）', onclick: () => save('') }) : null, file]),
      el('p', { class: 'muted small', text: '建議用橫式、背景透明的 PNG。會自動縮小，顯示在「新增申請」的品牌區塊和每張訂貨卡片上。' })]);
  }

  /** Logo 縮成最大 240×80（等比例、透明背景） */
  function shrinkLogo(f) {
    return new Promise((ok, bad) => {
      const img = new Image(), rd = new FileReader();
      img.onload = () => {
        const W = 240, H = 80, w0 = img.naturalWidth || W, h0 = img.naturalHeight || H, k = Math.min(1, W / w0, H / h0);
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k));
        const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
        let out = c.toDataURL('image/png');
        if (out.length > 40000) out = c.toDataURL('image/webp', 0.9);
        if (out.length > 45000) { bad(new Error('壓縮後還是太大')); return; }
        ok(out);
      };
      img.onerror = () => bad(new Error('不是可以開的圖片'));
      rd.onload = () => { img.src = rd.result; };
      rd.onerror = () => bad(new Error('讀檔失敗'));
      rd.readAsDataURL(f);
    });
  }

  /** 這個品牌要顯示的欄位（型號、啟用一定顯示；品名／類別／備註依品牌設定） */
  const shown = (kind, S, k) => kind !== 'models' || !S.cfg || k === 'model' || k === 'on' || S.cfg[k] !== false;
  const visCols = (kind, S) => KINDS[kind].cols.filter((c) => shown(kind, S, c.k));

  function helpBox(items, open) {
    const el = X().el;
    const d = el('details', { class: 'help' }, [el('summary', { text: '使用說明與設定方式' })].concat(items.map((x) =>
      el('p', { class: 'small' }, [el('b', { text: x[0] + '：' }), x[1]]))));
    if (open) d.open = true;
    return d;
  }

  async function listTab(kind, body, brand) {
    const el = X().el, K = KINDS[kind];
    let S = ST[kind];
    if (!S || brand || S.reload) {
      body.textContent = '';
      body.appendChild(el('p', { class: 'muted small', text: '載入' + K.title + '…' }));
      try {
        const picked = !!brand || !!(S && S.picked);
        const r = await X().api(K.list, { brand: brand || (S && S.brand) || '' });
        ST[kind] = S = { brand: r.brand, brands: r.brands, rows: r.rows, ver: r.ver, legacy: r.legacy, other: r.other || 0, cfg: r.cfg || null, dirty: false, q: '', imp: null, picked: picked || r.brands.length <= 1 };
      } catch (e) { body.textContent = ''; body.appendChild(el('p', { class: 'warn', text: '讀取失敗：' + e.message })); return; }
    }
    if (tab !== kind) return;
    drawList(kind, body);
  }

  function drawList(kind, body) {
    const el = X().el, K = KINDS[kind], S = ST[kind];
    body.textContent = '';
    // 第一步：先選品牌（只有一個品牌就直接進去）
    if (!S.picked) {
      body.appendChild(el('p', { text: '要管理哪個品牌的' + K.title + '？' }));
      const n = (b) => (kind === 'models' ? I.models.filter((m) => m.brand === b).length : 0);
      body.appendChild(el('div', { class: 'bpick' }, S.brands.map((b) => el('button', { onclick: () => listTab(kind, body, b) }, [
        el('b', { text: b }), el('span', { class: 'muted small', text: kind === 'models' ? '訂貨頁目前有 ' + n(b) + ' 個型號' : '停產-' + b }),
        el('span', { class: 'small', text: '進入 ' + b + ' ' + K.title + ' →' })]))));
      body.appendChild(helpBox(K.help, false));
      return;
    }
    // 第二步：這個品牌的清單
    body.appendChild(el('div', { class: 'lhead' }, [
      S.brands.length > 1 ? el('button', { class: 'btn btn-outline', text: '← 換品牌', onclick: () => { if (!leaveLists()) return; S.picked = false; S.imp = null; drawList(kind, body); } }) : null,
      el('h2', { text: S.brand + ' ' + K.title })]));
    body.appendChild(el('p', { class: 'muted small', text: K.intro }));
    body.appendChild(helpBox(K.help, !S.rows.length));
    if (kind === 'models' && S.cfg) {
      const cks = [['name', '品名'], ['cat', '類別'], ['note', '備註']].map((f) => {
        const c = el('input', { type: 'checkbox', 'aria-label': S.brand + ' 顯示' + f[1] }); c.checked = S.cfg[f[0]] !== false;
        return [f[0], c, el('label', { class: 'ck' }, [c, f[1]])];
      });
      const sv = el('button', { class: 'btn btn-outline', text: '儲存欄位設定', onclick: async () => {
        sv.disabled = true;
        try {
          const f = {}; cks.forEach((x) => { f[x[0]] = x[1].checked; });
          S.cfg = await X().api('orders.modelcfg', { brand: S.brand, fields: f });
          if (I.brandCfg) I.brandCfg[S.brand] = S.cfg;
          X().toast(S.brand + ' 的欄位設定已存到後端（訂貨品牌 E 欄）');
          drawList(kind, body);
        } catch (e) { X().toast(e.message); sv.disabled = false; }
      } });
      const box = el('details', { class: 'help' }, [el('summary', { text: S.brand + ' 要顯示的欄位：型號、啟用' + cks.filter((x) => x[1].checked).map((x) => '、' + x[2].textContent).join('') }),
        el('p', { class: 'muted small', text: '每個品牌可以不一樣，例如 ifi 不用品名、Shure 要品名。取消勾選的欄位：表格、匯入、業務選型號時都不顯示（試算表裡原本的資料會保留）。' }),
        el('div', { class: 'nrow' }, cks.map((x) => x[2]).concat([sv]))]);
      body.appendChild(box);
      body.appendChild(logoBox(kind, body));
    }
    if (S.legacy) body.appendChild(el('p', { class: 'small warn', text: '這個品牌的型號目前在舊的「訂貨型號」分頁。按一次「儲存」就會搬到「訂貨型號-' + S.brand + '」。' }));
    if (kind === 'eol') body.appendChild(el('p', { class: 'small eol-movehint' }, ['匯入原廠停產 Excel、刪除整份清單，改到 ', el('a', { href: '#eol', text: '停產清單頁' }), '（只有管理員）。這裡可以手動改單筆，例如補替代型號、改狀態。']));
    if (S.other) body.appendChild(el('p', { class: 'small muted', text: '另外有 ' + S.other + ' 筆 ' + S.brand + ' 停產資料放在其他分頁或檔案，一樣有效，但不能在這裡改。' }));

    const file = el('input', { type: 'file', accept: '.csv,.xlsx', hidden: true, 'aria-label': '選擇要匯入的檔案' });
    file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; if (f) importFile(kind, body, f); });
    const save = el('button', { class: 'btn btn-primary', text: S.dirty ? '儲存' : '已儲存', onclick: () => saveList(kind, body) });
    save.disabled = !S.dirty && !S.legacy;
    body.appendChild(el('div', { class: 'admin-act wrap' }, [
      el('button', { class: 'btn btn-outline', text: '＋ 新增一列', onclick: () => { S.rows.unshift(Object.assign(K.blank(), { fresh: true })); S.q = ''; S.dirty = true; drawList(kind, body); } }),
      kind === 'eol' ? null : el('button', { class: 'btn btn-outline', text: '匯入到 ' + S.brand, onclick: () => file.click() }),   // 停產清單改到首頁停產頁匯入（管理員）
      el('button', { class: 'btn btn-ghost', text: '匯出 CSV', onclick: () => exportList(kind) }),
      el('button', { class: 'btn btn-ghost', text: '重新整理', onclick: () => { if (!leaveLists()) return; S.reload = true; listTab(kind, body); } }),
      file, save
    ]));

    if (S.imp) importPanel(kind, body);

    const cnt = {}; S.rows.forEach((r) => { const k = mkey(r.model); if (k) cnt[k] = (cnt[k] || 0) + 1; });
    const dups = Object.keys(cnt).filter((k) => cnt[k] > 1).length;
    const stat = kind === 'models'
      ? '啟用 ' + S.rows.filter((r) => r.on && r.model).length + '，停產自動隱藏 ' + S.rows.filter((r) => r.eol).length
      : '有取代型號 ' + S.rows.filter((r) => r.replace).length;
    body.appendChild(el('p', { class: 'small' + (dups ? ' warn' : ' muted'), role: 'status', text:
      S.brand + '：共 ' + S.rows.length + ' ' + K.unit + '，' + stat + (dups ? '｜⚠ 有 ' + dups + ' 個型號重複，請刪掉多的那列才能儲存' : '') + (S.dirty ? '｜有修改還沒儲存' : '') }));
    const q = el('input', { type: 'search', class: 'sv-q', value: S.q, placeholder: '搜尋' + visCols(kind, S).filter((c) => !c.check).map((c) => c.h).join('、'), maxlength: '60', 'aria-label': '搜尋' + K.title, autocomplete: 'off' });
    body.appendChild(q);
    const holder = el('div', { class: 'mtable-wrap' });
    body.appendChild(holder);
    let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { S.q = q.value; drawTable(kind, body, holder, cnt, save); }, 150); });
    drawTable(kind, body, holder, cnt, save);
  }

  function drawTable(kind, body, holder, cnt, save) {
    const el = X().el, K = KINDS[kind], S = ST[kind];
    holder.textContent = '';
    const toks = S.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const COLS = visCols(kind, S);
    const text = (r) => COLS.filter((c) => !c.check).map((c) => r[c.k] || '').join(' ').toLowerCase();
    const list = S.rows.filter((r) => r.fresh || !toks.length || toks.every((k) => text(r).indexOf(k) >= 0));
    const LIMIT = 300;
    const mark = () => { if (!S.dirty) { S.dirty = true; save.disabled = false; save.textContent = '儲存'; } };
    const rows = list.slice(0, LIMIT).map((r) => {
      const label = r.model || '新的一列';
      const cells = COLS.map((c) => {
        if (c.check) {
          const o = el('input', { type: 'checkbox', 'aria-label': label + ' ' + c.h }); o.checked = !!r[c.k];
          o.addEventListener('change', () => { r[c.k] = o.checked; mark(); });
          return el('td', { class: 'c' }, [o]);
        }
        const i = el('input', { value: r[c.k] || '', maxlength: String(c.max), class: c.k === 'model' ? 'mt-model' : '', 'aria-label': (c.k === 'model' ? '' : label + ' ') + c.h, placeholder: c.ph || c.h + (c.req ? '（必填）' : '') });
        i.addEventListener('input', () => { r[c.k] = i.value; mark(); });
        if (c.k !== 'model') return el('td', {}, [i]);
        const dup = r.model && cnt[mkey(r.model)] > 1;
        return el('td', {}, [el('div', { class: 'mt-cell' }, [i,
          r.eol ? el('span', { class: 'stag muted', text: '停產', title: '停產日期已過，訂貨頁不顯示' }) : null,
          dup ? el('span', { class: 'stag bad', text: '重複' }) : null])]);
      });
      const del = el('button', { class: 'mini', text: '✕', 'aria-label': '刪除 ' + label, onclick: () => { S.rows.splice(S.rows.indexOf(r), 1); mark(); drawList(kind, body); } });
      const dup = r.model && cnt[mkey(r.model)] > 1;
      return el('tr', { class: (r.on === false ? 'off' : '') + (dup ? ' dup' : '') }, cells.concat([el('td', { class: 'c' }, [del])]));
    });
    holder.appendChild(el('table', { class: 'mtable' + (kind === 'eol' ? ' wide' : '') }, [
      el('thead', {}, [el('tr', {}, COLS.map((c) => el('th', { text: c.h })).concat([el('th', { text: '' })]))]),
      el('tbody', {}, rows)
    ]));
    if (list.length > LIMIT) holder.appendChild(el('p', { class: 'muted small', text: '還有 ' + (list.length - LIMIT) + ' 列沒顯示，請用搜尋縮小範圍。' }));
    if (!list.length) holder.appendChild(el('p', { class: 'muted small', text: S.rows.length ? '沒有符合的資料' : '還沒有資料，按「匯入到 ' + S.brand + '」或「＋ 新增一列」開始。' }));
    const first = holder.querySelector('tr .mt-model');
    if (S.rows[0] && S.rows[0].fresh && !S.rows[0].model && first) first.focus();
  }

  async function saveList(kind, body) {
    const K = KINDS[kind], S = ST[kind];
    const rows = S.rows.filter((r) => K.cols.some((c) => !c.check && String(r[c.k] || '').trim()));
    const blank = rows.filter((r) => !String(r.model).trim()).length;
    if (blank) { X().toast('有 ' + blank + ' 列沒填型號，請填好或刪掉'); return; }
    if (kind === 'eol') {
      const bad = rows.filter((r) => r.date && !/^\d{4}-\d{2}-\d{2}$/.test(normDate(r.date)));
      if (bad.length) { X().toast('停產日期請寫成 2026-12-31：' + bad.slice(0, 3).map((r) => r.model).join('、')); return; }
      rows.forEach((r) => { if (r.date) r.date = normDate(r.date); });
    }
    try {
      const r = await X().api(K.save, { brand: S.brand, ver: S.ver, src: S.src || '', rows: rows.map((x) => { const o = {}; K.cols.forEach((c) => { o[c.k] = c.check ? !!x[c.k] : String(x[c.k] || ''); }); return o; }) });
      ST[kind] = { brand: r.brand, brands: r.brands, rows: r.rows, ver: r.ver, legacy: r.legacy, other: r.other || 0, cfg: r.cfg || S.cfg, dirty: false, q: S.q, imp: null, picked: true };
      if (kind === 'models') I.models = I.models.filter((m) => m.brand !== r.brand).concat(r.rows.filter((x) => x.on && !x.eol).map((x) => ({ brand: r.brand, model: x.model, name: x.name, cat: x.cat || '' })));
      if (kind === 'eol') {   // 停產的型號，新增申請頁馬上不顯示；型號清單下次打開重新讀（停產標記才會對）
        // 跟後端同一套：停產日期已過、或沒日期也沒狀態的才藏；即將停產、售完即停、原廠清單已移除照樣可以訂
        const td = new Date(), today = td.getFullYear() + '-' + String(td.getMonth() + 1).padStart(2, '0') + '-' + String(td.getDate()).padStart(2, '0');
        const gone = {}; r.rows.forEach((x) => { const st = String(x.status || ''), d = String(x.date || ''); if (/原廠清單已移除|售完|賣完/.test(st) || (/^\d{4}-\d{2}-\d{2}$/.test(d) && d > today)) return; gone[mkey(x.model)] = true; });
        I.models = I.models.filter((m) => m.brand !== r.brand || !gone[mkey(m.model)]);
        ST.models = null;
      }
      X().toast('已儲存 ' + r.rows.length + ' ' + K.unit);
      drawList(kind, body);
    } catch (e) { X().toast(e.message); }
  }

  function exportList(kind) {
    const K = KINDS[kind], S = ST[kind];
    const esc = (v) => { let s = String(v == null ? '' : v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const lines = [K.cols.map((c) => c.h)].concat(S.rows.map((r) => K.cols.map((c) => (c.check ? (r[c.k] ? 'TRUE' : 'FALSE') : r[c.k]))));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = K.file + '-' + S.brand + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /** 2026/1/5、2026.01.05、Excel 日期序號 45678 → 2026-01-05 */
  function normDate(v) {
    const s = String(v || '').trim();
    if (/^\d{5}(\.\d+)?$/.test(s)) { const d = new Date(Math.round((Number(s) - 25569) * 864e5)); return d.toISOString().slice(0, 10); }
    const m = s.match(/^(\d{4})[\/.\-年](\d{1,2})[\/.\-月](\d{1,2})/);
    if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    let e = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/);   // December 31, 2025
    if (e && MON[e[1].slice(0, 3).toLowerCase()]) return e[3] + '-' + String(MON[e[1].slice(0, 3).toLowerCase()]).padStart(2, '0') + '-' + e[2].padStart(2, '0');
    e = s.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/);       // 31 December 2025
    if (e && MON[e[2].slice(0, 3).toLowerCase()]) return e[3] + '-' + String(MON[e[2].slice(0, 3).toLowerCase()]).padStart(2, '0') + '-' + e[1].padStart(2, '0');
    return s;
  }
  /** 停產表：每個工作表各自找表頭、合併儲存格往下沿用，整理成同一種欄位（原廠 Excel 常常好幾張表、欄位不一樣） */
  async function eolSheets(f) {
    await window.GDScan.loadScript('lib/xlsx.full.min.js');
    const wb = window.XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: 'array', cellDates: true });
    const H = ['產品線', '型號', '說明', '停產日期', '狀態', '取代型號', '備註', '品牌', '工作表'];
    const out = [];
    wb.SheetNames.forEach((name) => {
      if (/範本|說明|readme/i.test(name)) return;
      const raw = window.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' })
        .map((r) => r.map((v) => (v instanceof Date ? new Date(v.getTime() - v.getTimezoneOffset() * 6e4).toISOString().slice(0, 10) : String(v == null ? '' : v).replace(/\s+/g, ' ').trim())));
      let hr = -1, m = null;
      for (let i = 0; i < Math.min(15, raw.length) && hr < 0; i++) {
        const h = raw[i].map((v) => String(v || '').replace(/[\s\u3000]+/g, '').toLowerCase());
        const g = KINDS.eol.guess(h, (re, not) => h.findIndex((x, j) => x && re.test(x) && (not || []).indexOf(j) < 0));
        if (g.model >= 0 && Object.keys(g).filter((k) => g[k] >= 0).length >= 2) { hr = i; m = g; }
      }
      if (hr < 0) return;
      const keep = { line: '', date: '', brand: '' };
      raw.slice(hr + 1).forEach((r) => {
        const g = (k) => (m[k] >= 0 ? String(r[m[k]] || '') : '');
        ['line', 'date', 'brand'].forEach((k) => { if (g(k)) keep[k] = g(k); });   // 合併儲存格：空白＝沿用上一列
        const model = g('model');
        if (!model) return;
        let date = normDate(keep.date), status = g('status'), note = g('note');
        if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {   // 不是日期的文字
          if (/deplet|stock|售完|賣完|庫存/i.test(date)) status = status || '售完即停';
          note = note || date; date = '';
        }
        out.push([keep.line, model, g('desc'), date, status, g('replace'), note, keep.brand, name.trim()]);
      });
    });
    if (!out.length) throw new Error('每個工作表都找不到「型號／SKU」欄');
    // 原廠清單偶爾同一個型號列兩次：留第一筆，空的欄位用後面那筆補
    const seen = {}, uniq = [];
    out.forEach((r) => { const k = mkey(r[1]); if (seen[k]) { r.forEach((v, i) => { if (!seen[k][i] && v) seen[k][i] = v; }); return; } seen[k] = r; uniq.push(r); });
    out.length = 0; uniq.forEach((r) => out.push(r));
    return { head: H, data: out, map: { line: 0, model: 1, desc: 2, date: 3, status: 4, replace: 5, note: 6, brand: 7 }, sheets: wb.SheetNames.length };
  }

  /* 匯入：瀏覽器讀檔 → 對欄位 → 合併或取代到表格 → 使用者看過再按儲存 */

  async function importFile(kind, body, f) {
    // 防呆：檔名看起來是別的品牌，先問要不要切過去，避免 ifi 的清單匯進 Shure
    const fn = f.name.toLowerCase();
    const other = ST[kind].brands.find((b) => b !== ST[kind].brand && fn.indexOf(b.toLowerCase()) >= 0) ;
    if (other && fn.indexOf(ST[kind].brand.toLowerCase()) < 0) {
      if (window.confirm('檔名「' + f.name + '」看起來是 ' + other + ' 的清單，你現在在 ' + ST[kind].brand + '。\n\n按「確定」＝切到 ' + other + ' 再匯入\n按「取消」＝照樣匯入到 ' + ST[kind].brand)) {
        if (!leaveLists()) return;
        await listTab(kind, body, other);   // 會進到那個品牌的清單
      }
    }
    const K = KINDS[kind], S = ST[kind];
    if (kind === 'eol' && /\.xlsx$/i.test(f.name)) {
      try {
        const e = await eolSheets(f);
        S.imp = { file: f.name, head: e.head, data: e.data, map: e.map, mode: 'merge', markGone: true, sheets: e.sheets };
        drawList(kind, body); return;
      } catch (e) { if (!/密碼|password|encrypt/i.test(e.message)) { X().toast('讀不了：' + e.message); return; } }   // 有密碼的走原本的方式
    }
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
    let map;
    if (hr >= 0) {
      const h = head.map((v) => String(v || '').replace(/[\s\u3000]+/g, '').toLowerCase());
      map = K.guess(h, (re, not) => h.findIndex((x, i) => x && re.test(x) && (not || []).indexOf(i) < 0));
    } else map = K.noHead(width);   // 沒有標題列：猜常見格式，使用者可以自己改
    S.imp = { file: f.name, head: head, data: raw.slice(hr + 1).filter((r) => r.some((v) => v !== '')), map: map, mode: 'merge' };
    drawList(kind, body);
  }

  const onVal = (v) => { const s = String(v).trim().toUpperCase(); return !(s === 'FALSE' || s === '否' || s === 'N' || s === 'NO' || s === '0' || s === '停用' || s === 'X'); };

  function importRows(kind) {
    const K = KINDS[kind], S = ST[kind], p = S.imp, m = p.map;
    const g = (r, k) => (m[k] >= 0 ? String(r[m[k]] || '').trim() : '');
    let skipBrand = 0, noModel = 0;
    const out = [];
    p.data.forEach((r) => {
      const b = g(r, 'brand');
      if (b && b.toLowerCase() !== S.brand.toLowerCase()) { skipBrand++; return; }
      const model = g(r, 'model').replace(/^'/, '').replace(/\s+/g, ' ').slice(0, 60);
      if (!model || /^(合計|總計|小計)$/.test(model)) { noModel++; return; }
      const o = { model: model };
      if (kind === 'models') {
        let name = g(r, 'name').replace(/\s*\((NEW|newish)\)/gi, '').trim();
        if (!name || mkey(name) === mkey(model)) name = g(r, 'desc') || name;
        o.name = name.slice(0, 120); o.on = m.on >= 0 ? onVal(g(r, 'on')) : null; o.note = m.note >= 0 ? g(r, 'note').slice(0, 200) : null;
        o.cat = m.cat >= 0 ? g(r, 'cat').replace(/\s*[|｜]\s*/g, '｜').slice(0, 40) : null;
        ['name', 'cat', 'note'].forEach((k) => { if (!shown(kind, S, k)) o[k] = null; });   // 這個品牌不用的欄位，匯入時不動
      } else {
        K.cols.forEach((c) => { if (c.k !== 'model') o[c.k] = m[c.k] >= 0 ? g(r, c.k).slice(0, c.max) : null; });
        if (o.date) o.date = normDate(o.date);
      }
      out.push(o);
    });
    return { rows: out, skipBrand: skipBrand, noModel: noModel };
  }

  /** 停產匯入前比對：新增、有改（哪些欄位）、這次檔案沒有的 */
  function eolDiff(S, rows, p) {
    const el = X().el;
    const cur = {}; S.rows.forEach((x) => { cur[mkey(x.model)] = x; });
    const F = [['line', '產品線'], ['desc', '說明'], ['date', '停產日期'], ['status', '狀態'], ['replace', '取代型號'], ['note', '備註']];
    const add = [], chg = [], seen = {};
    rows.forEach((x) => {
      const k = mkey(x.model); seen[k] = 1;
      const o = cur[k];
      if (!o) { add.push(x); return; }
      const d = F.filter(([f]) => x[f] !== null && x[f] !== undefined && x[f] !== '' && String(x[f]) !== String(o[f] || ''));
      if (d.length) chg.push({ x: x, o: o, d: d });
    });
    const gone = S.rows.filter((x) => !seen[mkey(x.model)] && x.status !== '原廠清單已移除');
    const box = el('div', { class: 'eol-diff' }, [
      el('div', { class: 'eol-diff-n' }, [
        el('span', { class: 'ok', text: '新增 ' + add.length }),
        el('span', { class: 'warn', text: '有改 ' + chg.length }),
        el('span', { class: 'muted', text: '這次檔案沒有 ' + gone.length + (p.mode === 'replace' ? '（取代會刪掉）' : p.markGone !== false ? '（標「原廠清單已移除」）' : '（保留不動）') })])]);
    const ex = [];
    chg.slice(0, 4).forEach((c) => ex.push(c.x.model + '：' + c.d.map(([f, h]) => h + ' ' + (c.o[f] || '（空）') + ' → ' + c.x[f]).join('；')));
    add.slice(0, 3).forEach((x) => ex.push('新增 ' + x.model + (x.date ? '（' + x.date + ' 停產）' : '')));
    gone.slice(0, 3).forEach((x) => ex.push('這次沒有 ' + x.model));
    if (ex.length) box.appendChild(el('ul', { class: 'small eol-diff-ex' }, ex.map((t) => el('li', { text: t }))));
    return box;
  }

  function importPanel(kind, body) {
    const el = X().el, K = KINDS[kind], S = ST[kind], p = S.imp;
    const box2 = el('div', { class: 'nrule imp' });
    box2.appendChild(el('div', { class: 'nrule-top' }, [el('b', { text: '匯入「' + p.file + '」到 ' + S.brand + ' ' + K.title }), el('span', { class: 'muted small', text: '先對好欄位，看預覽沒問題再按「套用到表格」，最後按「儲存」。' })]));
    const opts = [el('option', { value: '-1', text: '（沒有）' })].concat(p.head.map((h, i) => el('option', { value: String(i), text: (h || '第 ' + (i + 1) + ' 欄').slice(0, 30) })));
    const hideImp = (k) => kind === 'models' && !shown(kind, S, k === 'desc' ? 'name' : k);
    const sels = K.imp.filter((c) => !hideImp(c[0])).map((c) => {
      const s = el('select', { 'aria-label': c[1] + ' 對應哪一欄' }, opts.map((o) => o.cloneNode(true)));
      s.value = String(p.map[c[0]] >= 0 ? p.map[c[0]] : -1);
      s.addEventListener('change', () => { p.map[c[0]] = Number(s.value); preview(); });
      return el('label', { class: 'small fieldi' }, [c[1], s]);
    });
    box2.appendChild(el('div', { class: 'grid2' }, sels));
    const modes = [['merge', '合併：同型號更新，新的加在最後，表格裡其他資料保留'], ['replace', '取代：整份換成檔案內容（檔案裡沒有的會刪掉）']].map((x) => {
      const r = el('input', { type: 'radio', name: 'imp-mode', value: x[0] }); r.checked = p.mode === x[0];
      r.addEventListener('change', () => { p.mode = x[0]; preview(); });
      return el('label', { class: 'ck small' }, [r, x[1]]);
    });
    box2.appendChild(el('div', { class: 'nrow col' }, modes));
    if (kind === 'eol') {
      const ck = el('input', { type: 'checkbox' }); ck.checked = p.markGone !== false;
      ck.addEventListener('change', () => { p.markGone = ck.checked; preview(); });
      box2.appendChild(el('label', { class: 'ck small' }, [ck, '合併時，這次檔案沒有的型號標「原廠清單已移除」（不刪除）']));
    }
    const pv = el('div', { class: 'small' }); box2.appendChild(pv);
    const go = el('button', { class: 'btn btn-primary', text: '套用到表格' });
    box2.appendChild(el('div', { class: 'admin-act' }, [go, el('button', { class: 'btn btn-ghost', text: '取消匯入', onclick: () => { S.imp = null; drawList(kind, body); } })]));
    body.appendChild(box2);
    const show = (v, c) => (c.check ? (v === null ? '（不變）' : v ? '✓' : '—') : v === null || v === undefined ? '' : v);

    function preview() {
      pv.textContent = '';
      if (!(p.map.model >= 0)) { pv.appendChild(el('p', { class: 'warn', text: '請選「型號」是哪一欄' })); go.disabled = true; return; }
      const r = importRows(kind); go.disabled = !r.rows.length;
      const have = {}; S.rows.forEach((x) => { have[mkey(x.model)] = true; });
      const fresh = r.rows.filter((x) => !have[mkey(x.model)]).length;
      if (kind === 'models' && r.rows.length >= 5) {   // 型號大多是別的品牌的：提醒可能匯錯地方
        const by = {}; I.models.forEach((m) => { (by[m.brand] = by[m.brand] || {})[mkey(m.model)] = 1; });
        const hit = (b) => r.rows.filter((x) => by[b] && by[b][mkey(x.model)]).length;
        const mine = hit(S.brand), best = Object.keys(by).filter((b) => b !== S.brand).map((b) => [b, hit(b)]).sort((a, b) => b[1] - a[1])[0];
        if (best && best[1] > r.rows.length * 0.3 && best[1] > mine) pv.appendChild(el('p', { class: 'warn', text: '⚠ 這個檔案有 ' + best[1] + ' 個型號已經在 ' + best[0] + ' 的清單裡，你現在要匯入的是 ' + S.brand + '。確定沒選錯品牌嗎？' }));
      }
      if (kind === 'eol') pv.appendChild(eolDiff(S, r.rows, p));
      pv.appendChild(el('p', { text: (p.sheets > 1 ? '讀了 ' + p.sheets + ' 個工作表，' : '') + '檔案可匯入 ' + r.rows.length + ' ' + K.unit + (p.mode === 'merge' ? '（新增 ' + fresh + '、更新 ' + (r.rows.length - fresh) + '）' : '（表格會換成這 ' + r.rows.length + ' ' + K.unit + '）') +
        (r.skipBrand ? '｜品牌不是 ' + S.brand + ' 的 ' + r.skipBrand + ' 列略過' : '') + (r.noModel ? '｜沒有型號的 ' + r.noModel + ' 列略過' : '') }));
      pv.appendChild(el('div', { class: 'mtable-wrap' }, [el('table', { class: 'mtable mini' }, [
        el('thead', {}, [el('tr', {}, visCols(kind, S).map((c) => el('th', { text: c.h })))]),
        el('tbody', {}, r.rows.slice(0, 5).map((x) => el('tr', {}, visCols(kind, S).map((c) => el('td', { text: String(show(x[c.k], c)) })))))
      ])]));
    }
    go.addEventListener('click', () => {
      const r = importRows(kind);
      const fill = (x) => { const o = K.blank(); Object.keys(o).forEach((k) => { if (x[k] !== null && x[k] !== undefined) o[k] = x[k]; }); return o; };
      if (p.mode === 'replace') {
        const seen = {};
        S.rows = r.rows.filter((x) => { const k = mkey(x.model); if (seen[k]) return false; seen[k] = true; return true; }).map(fill);
      } else {
        const idx = {}; S.rows.forEach((x) => { idx[mkey(x.model)] = x; });
        r.rows.forEach((x) => {
          const k = mkey(x.model), cur = idx[k];
          if (cur) {
            if (kind === 'eol' && cur.status === '原廠清單已移除') cur.status = '';   // 又出現在原廠清單：拿掉「已移除」
            Object.keys(x).forEach((f) => { if (f !== 'model' && x[f] !== null && x[f] !== '' && x[f] !== undefined) cur[f] = x[f]; });
          } else { const n = fill(x); S.rows.push(n); idx[k] = n; }
        });
        if (kind === 'eol' && p.markGone !== false) {
          const inFile = {}; r.rows.forEach((x) => { inFile[mkey(x.model)] = 1; });
          S.rows.forEach((x) => { if (!inFile[mkey(x.model)] && x.status !== '原廠清單已移除') x.status = '原廠清單已移除'; });
        }
      }
      S.src = '匯入 ' + p.file;
      S.imp = null; S.dirty = true; S.q = '';
      X().toast('已套用到表格，檢查沒問題後按「儲存」');
      drawList(kind, body);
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
          I.models.push({ brand: o.brand, model: x.model, name: '' }); ST.models = null; ev.target.remove();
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
    open(container, sub) { box = container; if (['new', 'mine', 'manage', 'models', 'eol', 'help'].indexOf(sub) >= 0) tab = sub; load(!!sub); },
    close() { const b = document.getElementById('sv-bar'); if (b) b.remove(); picked = {}; Object.keys(ST).forEach((k) => { if (ST[k] && ST[k].dirty) ST[k] = null; }); },
    dirty() { return anyDirty(); }
  };
})();
