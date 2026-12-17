/* GD 業務總入口 — 客戶應收與催款 v1.0.0（由離線版 v1.0.0 搬進來）
 * 預設只開放給管理者（區塊權限可以指定帳號）。資料是你自己的，計算都在瀏覽器做。
 * 所有文字用 textContent。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  const TERMS = [['m30', '月結 30 天'], ['m45', '月結 45 天'], ['m60', '月結 60 天'], ['m90', '月結 90 天'], ['m0', '當月結（月底）'], ['d7', '出貨後 7 天'], ['d30', '出貨後 30 天'], ['cod', '貨到付款'], ['custom', '自訂到期日']];
  const PAY = { wire: '匯款', check: '支票', cash: '現金', offset: '折讓／沖帳' };
  const CH = { line: 'LINE', phone: '電話', email: 'Email', visit: '拜訪' };
  const BUCKETS = [['未到期', -1e9, 0, '#1baf7a'], ['逾期 1–30 天', 1, 30, '#eda100'], ['31–60 天', 31, 60, '#eb6834'], ['61–90 天', 61, 90, '#e34948'], ['90 天以上', 91, 1e9, '#8b1a1a']];
  const FIND = { cust: /客戶|客户|公司|買受人|customer/i, date: /出貨日|發票日|單據日|日期|date/i, no: /單號|出貨單|訂單號|銷貨單|order|no\.?$/i, inv: /發票號/i,
    amt: /^(金額|應收|含稅|總計|合計|amount|total)|應收金額|發票金額|含稅金額/i, paid: /已收|已付|收款金額|paid/i, due: /到期|應收日|due/i };

  let box = null, S = null, D = null, tab = 'home', statusEl = null;
  let cq = '', cOnly = true, aq = '', aSt = 'open';

  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => ymd(new Date());
  const pd = (s) => { const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  const days = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
  const addD = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ymd(d); };
  const md = (s) => (s ? s.slice(5).replace('-', '/') : '');
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const nt = (n) => 'NT$ ' + Math.round(n || 0).toLocaleString('en-US');
  const n0 = (n) => Math.round(n || 0).toLocaleString('en-US');
  const termL = (k) => (TERMS.find((t) => t[0] === k) || [k, k])[1];
  const num = (v) => { if (v == null || v === '') return null; if (typeof v === 'number') return v; const n = parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : null; };
  function dueOf(date, terms) {
    if (!date) return '';
    const d = pd(date);
    let m = /^m(\d+)$/.exec(terms); if (m) { const end = new Date(d.getFullYear(), d.getMonth() + 1, 0); end.setDate(end.getDate() + Number(m[1])); return ymd(end); }
    m = /^d(\d+)$/.exec(terms); if (m) return addD(date, Number(m[1]));
    return terms === 'cod' ? date : '';
  }
  const paidOf = (b) => (b.pays || []).reduce((s, p) => s + (+p.amt || 0), 0);
  const balOf = (b) => Math.max(0, Math.round((+b.amt || 0) - paidOf(b)));
  const lateOf = (b) => (b.due ? days(b.due, today()) : 0);
  const isOpen = (b) => balOf(b) > 0;
  function stOf(b) {
    if (!isOpen(b)) return ['已收清', 'ok'];
    const l = lateOf(b);
    if (l > 0) return ['逾期 ' + l + ' 天', 'bad'];
    if (l === 0 && b.due) return ['今天到期', 'warn'];
    if (b.due && -l <= (+D.set.soon || 7)) return [(-l) + ' 天後到期', 'warn'];
    return [paidOf(b) > 0 ? '部分收款' : '未到期', 'info'];
  }
  const lastRemind = (b) => (b.reminds || []).slice().sort((x, y) => y.date.localeCompare(x.date))[0];
  const promiseOf = (b) => { const r = lastRemind(b); return r && r.promise ? r.promise : ''; };
  const tag = (t, cls) => X().el('span', { class: 'stag ' + (cls || ''), text: t });
  const bill = (id) => D.bills.find((b) => b.id === id);
  async function copy(t) { try { await navigator.clipboard.writeText(t); return true; } catch (e) { return false; } }

  /* ---------- 載入與儲存 ---------- */
  function fix(d) {
    d = Object.assign({ bills: [], custs: {}, set: {} }, d || {});
    if (!Array.isArray(d.bills)) d.bills = [];
    if (!d.custs || typeof d.custs !== 'object') d.custs = {};
    d.set = Object.assign({ me: (X().me().name || 'DY'), terms: 'm30', soon: 7, sign: 'GD Audio 鍵寧', bank: '' }, d.set || {});
    return d;
  }
  function summary() {
    return { open: D.bills.filter(isOpen).map((b) => [b.due || '', balOf(b)]).slice(0, 400), soonTo: addD(today(), +D.set.soon || 7) };
  }
  function save() { S.save(D, summary()); }

  async function open(container, force) {
    if (!force && box === container && D && box.childNodes.length) return;
    box = container;
    const el = X().el;
    box.textContent = '';
    box.appendChild(header());
    box.appendChild(el('p', { class: 'muted', text: '載入中…' }));
    S = X().store('receivables');
    S.status((t) => { if (statusEl) statusEl.textContent = t; });
    S.conflict(() => { if (window.confirm('另一台裝置剛改過應收資料。要重新載入最新的嗎？（這邊剛剛的修改會不見）')) open(box, true); });
    try { D = fix(await S.load()); } catch (e) {
      box.textContent = ''; box.appendChild(header());
      box.appendChild(el('p', { class: 'warn', text: '載入失敗：' + e.message })); return;
    }
    render();
  }

  function header() {
    const el = X().el;
    statusEl = el('span', { class: 'muted small', text: '' });
    return el('div', { class: 'sv-head' }, [
      el('button', { class: 'btn btn-outline', text: '← 首頁', onclick: () => { location.hash = ''; } }),
      el('h1', { text: '客戶應收與催款' }), statusEl
    ]);
  }

  function render() {
    const el = X().el;
    closeModal();
    box.textContent = '';
    box.appendChild(header());
    const late = D.bills.filter((b) => isOpen(b) && lateOf(b) > 0).length;
    const tabs = [['home', '總覽', late], ['cust', '客戶', 0], ['all', '全部帳款', 0], ['io', '匯入／設定', 0]];
    box.appendChild(el('div', { class: 'seg sv-tabs', role: 'tablist' }, tabs.map((x) =>
      el('button', { class: tab === x[0] ? 'on' : '', role: 'tab', 'aria-selected': String(tab === x[0]), onclick: () => { tab = x[0]; render(); } }, [x[1] + (x[2] ? '（' + x[2] + '）' : '')]))));
    const body = el('div', { class: 'panel sv-body' });
    box.appendChild(body);
    ({ home: homeTab, cust: custTab, all: allTab, io: ioTab })[tab](body);
  }

  /* ---------- 總覽 ---------- */
  function homeTab(body) {
    const el = X().el;
    const open = D.bills.filter(isOpen), tot = open.reduce((s, b) => s + balOf(b), 0);
    const late = open.filter((b) => lateOf(b) > 0), lateAmt = late.reduce((s, b) => s + balOf(b), 0);
    const m = today().slice(0, 7), dueM = open.filter((b) => b.due && b.due.slice(0, 7) === m);
    const paidM = D.bills.reduce((a, b) => a.concat(b.pays || []), []).filter((p) => !p.imp && p.date.slice(0, 7) === m).reduce((s, p) => s + (+p.amt || 0), 0);
    const k = (v, l, cls) => el('div', { class: 'stat' + (cls ? ' ' + cls : '') }, [el('b', { text: v }), el('span', { class: 'muted small', text: l })]);
    body.appendChild(el('div', { class: 'stats' }, [k(nt(tot), '未收 ' + open.length + ' 筆'), k(nt(lateAmt), '逾期 ' + late.length + ' 筆', lateAmt ? 'bad' : ''),
      k(nt(dueM.reduce((s, b) => s + balOf(b), 0)), '本月到期 ' + dueM.length + ' 筆'), k(nt(paidM), '本月已收')]));
    // 帳齡
    body.appendChild(el('div', { class: 'label', text: '帳齡（未收金額依逾期天數）' }));
    const bar = el('div', { class: 'catbar' });
    const bk = BUCKETS.map((x) => ({ l: x[0], c: x[3], v: open.filter((b) => { const d = lateOf(b); return d >= x[1] && d <= x[2]; }).reduce((s, b) => s + balOf(b), 0) }));
    bk.filter((x) => x.v).forEach((x) => { const s = el('span', { title: x.l + ' ' + nt(x.v) }); s.style.width = (x.v / (tot || 1) * 100) + '%'; s.style.background = x.c; bar.appendChild(s); });
    body.appendChild(bar);
    body.appendChild(el('div', { class: 'chips' }, bk.map((x) => { const d = el('span', { class: 'cdot' }); d.style.background = x.c; return el('span', { class: 'small' }, [d, x.l + ' ' + nt(x.v)]); })));
    body.appendChild(el('div', { class: 'admin-act' }, [el('b', { text: '要處理的帳款' }), el('button', { class: 'btn btn-primary', text: '＋ 新增帳款', onclick: () => billForm(null) })]));
    body.appendChild(el('p', { class: 'muted small', text: '逾期的在最上面，接著是 ' + (+D.set.soon || 7) + ' 天內到期的（可以先發對帳提醒）。' }));
    const soon = +D.set.soon || 7;
    const L = open.filter((b) => lateOf(b) > 0 || (b.due && -lateOf(b) <= soon)).sort((a, b) => lateOf(b) - lateOf(a));
    billList(body, L, '目前沒有逾期或快到期的帳款 👍');
  }

  function billList(body, L, empty) {
    const el = X().el;
    if (!L.length) { body.appendChild(el('p', { class: 'muted small', text: empty })); return; }
    L.slice(0, 300).forEach((b) => {
      const s = stOf(b), r = lastRemind(b), pr = promiseOf(b);
      body.appendChild(el('div', { class: 'ocard' + (s[1] === 'bad' ? ' late' : '') }, [
        el('div', { class: 'ocard-top' }, [el('b', { text: b.cust }), tag(s[0], s[1]), el('span', { class: 'muted small', text: (b.no || '') + (b.inv ? '　發票 ' + b.inv : '') })]),
        el('div', { class: 'small' }, [el('span', { class: 'muted', text: md(b.date) + ' 出貨｜' + termL(b.terms) + '｜' + (b.due ? md(b.due) + ' 到期' : '沒有到期日') + '｜金額 ' + n0(b.amt) + '　未收 ' }), el('b', { text: n0(balOf(b)) })]),
        r ? el('div', { class: 'small' + (pr && pr < today() && isOpen(b) ? ' warn' : ' muted'), text: '最近聯絡 ' + md(r.date) + ' ' + (CH[r.ch] || '') + (pr ? '　答應 ' + md(pr) + ' 付' : '') + (r.note ? '：' + r.note : '') }) : null,
        el('div', { class: 'cust-act' }, [
          isOpen(b) ? el('button', { class: 'copy primary', text: '收款', onclick: () => payForm([b.id]) }) : null,
          isOpen(b) ? el('button', { class: 'copy', text: '對帳／催款', onclick: () => custForm(b.cust) }) : null,
          el('button', { class: 'copy', text: '詳細', onclick: () => billForm(b.id) })
        ])
      ]));
    });
    if (L.length > 300) body.appendChild(el('p', { class: 'muted small', text: '只顯示前 300 筆，請用搜尋縮小範圍' }));
  }

  /* ---------- 客戶 ---------- */
  function custTab(body) {
    const el = X().el;
    const q = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋客戶', 'aria-label': '搜尋客戶', maxlength: '60', autocomplete: 'off' }); q.value = cq;
    const cb = el('input', { type: 'checkbox', id: 'ar-only' }); cb.checked = cOnly;
    body.appendChild(q);
    body.appendChild(el('label', { class: 'ck', for: 'ar-only' }, [cb, '只看有未收的']));
    const list = el('div', { class: 'rows' });
    body.appendChild(list);
    const draw = () => {
      list.textContent = '';
      const m = {};
      D.bills.forEach((b) => { (m[b.cust] = m[b.cust] || []).push(b); });
      let L = Object.keys(m).map((name) => {
        const open = m[name].filter(isOpen);
        const reminds = m[name].reduce((a, b) => a.concat(b.reminds || []), []).sort((a, b) => b.date.localeCompare(a.date));
        return { name: name, open: open, bal: open.reduce((s, b) => s + balOf(b), 0), maxLate: Math.max(0, ...open.map(lateOf)), last: reminds[0] };
      });
      if (cOnly) L = L.filter((c) => c.bal > 0);
      const toks = cq.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (toks.length) L = X().rank(L, toks, (c) => [[c.name, 2]], 500).map((x) => x.it);
      else L.sort((a, b) => b.maxLate - a.maxLate || b.bal - a.bal);
      if (!L.length) list.appendChild(el('p', { class: 'muted small', text: '沒有資料' }));
      L.forEach((c) => {
        const info = D.custs[c.name] || {};
        list.appendChild(el('div', { class: 'srow' }, [
          el('button', { class: 'srow-main', onclick: () => custForm(c.name) }, [
            el('b', { text: c.name }),
            el('span', { class: 'muted small', text: (info.contact ? info.contact + '｜' : '') + termL(info.terms || D.set.terms) + '｜未收 ' + c.open.length + ' 筆 ' + nt(c.bal) + (c.last ? '｜最近聯絡 ' + md(c.last.date) : '') })
          ]),
          c.maxLate > 0 ? tag('最久逾期 ' + c.maxLate + ' 天', 'bad') : null
        ]));
      });
    };
    let tm;
    q.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { cq = q.value; draw(); }, 150); });
    cb.addEventListener('change', () => { cOnly = cb.checked; draw(); });
    draw();
  }

  /* ---------- 全部帳款 ---------- */
  function allTab(body) {
    const el = X().el;
    const q = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋客戶、單號、發票、備註', 'aria-label': '搜尋帳款', maxlength: '60', autocomplete: 'off' }); q.value = aq;
    const FL = [['open', '未收清'], ['late', '逾期'], ['soon', '近期到期'], ['paid', '已收清'], ['all', '全部']];
    body.appendChild(el('div', { class: 'admin-act' }, [el('button', { class: 'btn btn-primary', text: '＋ 新增帳款', onclick: () => billForm(null) })]));
    body.appendChild(el('div', { class: 'chips' }, FL.map((f) => el('button', { class: 'chip' + (aSt === f[0] ? ' on' : ''), text: f[1], onclick: () => { aSt = f[0]; render(); } }))));
    body.appendChild(q);
    const info = el('p', { class: 'muted small' });
    body.appendChild(info);
    const list = el('div', { class: 'rows' });
    body.appendChild(list);
    const draw = () => {
      list.textContent = '';
      const soon = +D.set.soon || 7;
      let L = D.bills.slice();
      if (aSt === 'open') L = L.filter(isOpen);
      else if (aSt === 'late') L = L.filter((b) => isOpen(b) && lateOf(b) > 0);
      else if (aSt === 'soon') L = L.filter((b) => isOpen(b) && b.due && lateOf(b) <= 0 && -lateOf(b) <= soon);
      else if (aSt === 'paid') L = L.filter((b) => !isOpen(b));
      const toks = aq.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (toks.length) L = X().rank(L, toks, (b) => [[b.cust, 2], [b.no, 2], [b.inv, 2], [b.note, 1]], 2000).map((x) => x.it);
      else L.sort((x, y) => y.date.localeCompare(x.date));
      info.textContent = L.length + ' 筆　金額 ' + nt(L.reduce((s, b) => s + (+b.amt || 0), 0)) + '　未收 ' + nt(L.reduce((s, b) => s + balOf(b), 0));
      billList(list, L, '沒有符合的帳款');
    };
    let tm;
    q.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { aq = q.value; draw(); }, 150); });
    draw();
  }

  /* ---------- 帳款：新增／修改 ---------- */
  function sel(id, arr, v) { const n = X().el('select', { id: id }, arr.map((x) => X().el('option', { value: x[0], text: x[1] }))); n.value = v; return n; }
  function inp(id, v, attrs) { const n = X().el('input', Object.assign({ id: id, maxlength: '120' }, attrs || {})); n.value = v == null ? '' : v; return n; }
  function field(label, input) { return X().el('div', { class: 'field' }, [X().el('label', { for: input.id || null, text: label }), input]); }

  function billForm(id) {
    const el = X().el;
    const b = id ? bill(id) : { cust: '', date: today(), terms: D.set.terms, amt: '', no: '', inv: '', note: '' };
    const cust = inp('ab-cust', b.cust, { list: 'ab-custs', autocomplete: 'off' });
    const dl = el('datalist', { id: 'ab-custs' }, [...new Set(D.bills.map((x) => x.cust))].map((c) => el('option', { value: c })));
    const date = inp('ab-date', b.date, { type: 'date' });
    const terms = sel('ab-terms', TERMS, b.terms || D.set.terms);
    const due = inp('ab-due', b.due || dueOf(b.date, b.terms), { type: 'date' });
    const amt = inp('ab-amt', b.amt, { type: 'number', min: '0', inputmode: 'numeric' });
    const no = inp('ab-no', b.no), inv = inp('ab-inv', b.inv), note = inp('ab-note', b.note, { maxlength: '200' });
    const re = () => { if (terms.value !== 'custom') due.value = dueOf(date.value, terms.value); };
    date.addEventListener('change', re); terms.addEventListener('change', re);
    due.addEventListener('change', () => { if (due.value !== dueOf(date.value, terms.value)) terms.value = 'custom'; });
    cust.addEventListener('change', () => { const c = D.custs[cust.value.trim()]; if (c && c.terms && !id) { terms.value = c.terms; re(); } });
    const kids = [dl, el('div', { class: 'grid2' }, [field('客戶 *', cust), field('出貨／發票日 *', date), field('付款條件', terms), field('到期日', due),
      field('金額（含稅）*', amt), field('出貨單號', no), field('發票號碼', inv)]), field('備註（品項、專案名稱…）', note)];
    if (id) {
      kids.push(el('div', { class: 'label', text: '收款' }));
      if (!(b.pays || []).length) kids.push(el('p', { class: 'muted small', text: '還沒有收款' }));
      (b.pays || []).forEach((p, i) => kids.push(el('div', { class: 'row' }, [
        el('span', { text: md(p.date) + '　' + (PAY[p.way] || '') + '　' + nt(p.amt) + (p.check ? '　票期 ' + md(p.check) : '') + (p.note ? '　' + p.note : '') }),
        el('button', { class: 'copy', text: '刪', 'aria-label': '刪除這筆收款', onclick: () => { if (!window.confirm('刪除這筆收款？')) return; b.pays.splice(i, 1); save(); billForm(id); } })])));
      kids.push(el('div', { class: 'label', text: '催款紀錄' }));
      if (!(b.reminds || []).length) kids.push(el('p', { class: 'muted small', text: '還沒有催款' }));
      (b.reminds || []).slice().reverse().forEach((r) => kids.push(el('p', { class: 'small', text: md(r.date) + '　' + (CH[r.ch] || '') + (r.promise ? '　答應 ' + md(r.promise) + ' 付' : '') + (r.note ? '：' + r.note : '') })));
    }
    kids.push(el('div', { class: 'mact' }, [
      id ? el('button', { class: 'btn btn-ghost', text: '刪除帳款', onclick: () => { if (!window.confirm('刪除這筆帳款（含收款和催款紀錄）？')) return; D.bills.splice(D.bills.indexOf(b), 1); save(); render(); } }) : null,
      el('button', { class: 'btn btn-ghost', text: '取消', onclick: closeModal }),
      el('button', { class: 'btn btn-primary', text: id ? '儲存' : '建立', onclick: () => {
        const c = cust.value.trim(), a = Math.round(+amt.value || 0);
        if (!c || !date.value || !a) { X().toast('客戶、日期、金額要填'); return; }
        const rec = { cust: c.slice(0, 60), date: date.value, terms: terms.value, due: due.value, amt: a, no: no.value.trim(), inv: inv.value.trim().toUpperCase(), note: note.value.trim() };
        if (id) Object.assign(b, rec); else D.bills.push(Object.assign({ id: uid(), pays: [], reminds: [], ts: Date.now() }, rec));
        save(); render(); X().toast(id ? '已儲存' : '已建立');
      } })
    ]));
    modal(id ? '帳款 ' + (b.no || b.cust) : '新增帳款', kids, !!id);
  }

  /* ---------- 收款 ---------- */
  function payForm(ids) {
    const el = X().el;
    const L = ids.map(bill).filter(Boolean), tot = L.reduce((s, b) => s + balOf(b), 0);
    const date = inp('ap-date', today(), { type: 'date' });
    const way = sel('ap-way', Object.keys(PAY).map((k) => [k, PAY[k]]), 'wire');
    const amt = inp('ap-amt', tot, { type: 'number', min: '0' });
    const chk = inp('ap-chk', '', { type: 'date' });
    const chkF = field('支票票期（到期日）', chk); chkF.hidden = true;
    way.addEventListener('change', () => { chkF.hidden = way.value !== 'check'; });
    const note = inp('ap-note', '', { placeholder: '匯款後五碼、支票號碼…' });
    modal('收款：' + L[0].cust, [
      el('p', { class: 'muted small', text: L.length > 1 ? '一次收 ' + L.length + ' 筆，金額會從最舊的帳款開始沖' : (L[0].no || '') + '　未收 ' + nt(tot) }),
      el('div', { class: 'grid2' }, [field('收款日', date), field('方式', way), field('金額', amt), chkF]), field('備註', note),
      el('div', { class: 'mact' }, [el('button', { class: 'btn btn-ghost', text: '取消', onclick: closeModal }), el('button', { class: 'btn btn-primary', text: '確認收款', onclick: () => {
        let a = Math.round(+amt.value || 0);
        if (!a) { X().toast('請填金額'); return; }
        const base = { date: date.value || today(), way: way.value, check: way.value === 'check' ? chk.value : '', note: note.value.trim(), by: D.set.me };
        L.slice().sort((x, y) => x.date.localeCompare(y.date)).forEach((b) => { if (a <= 0) return; const v = Math.min(a, balOf(b)); if (v <= 0) return; (b.pays = b.pays || []).push(Object.assign({ amt: v }, base)); a -= v; });
        if (a > 0) { const b = L[L.length - 1]; (b.pays = b.pays || []).push(Object.assign({ amt: a }, base, { note: (base.note + ' 多收').trim() })); }
        save(); render(); X().toast('已記錄收款');
      } })])
    ]);
  }

  /* ---------- 對帳／催款 ---------- */
  function msgText(cust, L, kind) {
    const c = D.custs[cust] || {}, who = c.contact || cust, tot = L.reduce((s, b) => s + balOf(b), 0);
    const lines = L.slice().sort((a, b) => a.date.localeCompare(b.date)).map((b, i) => (i + 1) + '. ' + md(b.date) + ' 出貨' + (b.no ? '（單號 ' + b.no + '）' : '') + (b.inv ? ' 發票 ' + b.inv : '') + '　' + nt(balOf(b)) + '　' + (lateOf(b) > 0 ? '已逾期 ' + lateOf(b) + ' 天' : md(b.due) + ' 到期'));
    const head = kind === 'remind' ? who + ' 您好，不好意思打擾了，這邊是 ' + (D.set.sign || 'GD Audio') + '。\n想跟您確認以下帳款目前的付款進度：' : who + ' 您好，這邊是 ' + (D.set.sign || 'GD Audio') + '。\n跟您對一下目前的帳款：';
    const tail = kind === 'remind' ? '合計 ' + nt(tot) + '。\n如果已經安排付款，麻煩告訴我預計哪一天，我這邊好跟公司回報；若帳款有任何問題也請跟我說，謝謝！' : '合計 ' + nt(tot) + '。\n再麻煩您安排，有任何問題都可以跟我說，謝謝！';
    return [head, ''].concat(lines).concat(['', tail, D.set.bank ? '\n' + D.set.bank : '']).join('\n').trim();
  }

  function custForm(name) {
    const el = X().el;
    const c = D.custs[name] || (D.custs[name] = {});
    const open = D.bills.filter((b) => b.cust === name && isOpen(b)).sort((a, b) => a.date.localeCompare(b.date));
    let kind = open.some((b) => lateOf(b) > 0) ? 'remind' : 'statement';
    const contact = inp('ac-contact', c.contact), phone = inp('ac-phone', c.phone);
    const terms = sel('ac-terms', TERMS.filter((t) => t[0] !== 'custom'), c.terms || D.set.terms);
    const msg = el('textarea', { rows: '9', class: 'wl-ta', 'aria-label': '訊息內容' });
    const boxes = open.map((b) => { const x = el('input', { type: 'checkbox', 'aria-label': (b.no || md(b.date)) + ' 放進訊息' }); x.checked = true; x.dataset.id = b.id; return x; });
    const ids = () => boxes.filter((x) => x.checked).map((x) => x.dataset.id);
    const gen = () => { msg.value = ids().length ? msgText(name, ids().map(bill), kind) : ''; };
    const saveC = () => { c.contact = contact.value.trim(); c.phone = phone.value.trim(); c.terms = terms.value; save(); gen(); };
    [contact, phone, terms].forEach((x) => x.addEventListener('change', saveC));
    boxes.forEach((x) => x.addEventListener('change', gen));
    const seg = el('div', { class: 'seg' }, [['statement', '對帳提醒'], ['remind', '催款']].map((k) => el('button', { class: kind === k[0] ? 'on' : '', text: k[1], onclick: (e) => { kind = k[0]; seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.target)); gen(); } })));
    const ch = sel('ar-ch', Object.keys(CH).map((k) => [k, CH[k]]), 'line');
    const rDate = inp('ar-date', today(), { type: 'date' }), promise = inp('ar-promise', '', { type: 'date' }), rNote = inp('ar-note', '', { placeholder: '例如：會計月底統一付、要先補發票' });
    modal(name, [
      el('p', { class: 'muted small', text: '未收 ' + open.length + ' 筆　' + nt(open.reduce((s, b) => s + balOf(b), 0)) }),
      el('div', { class: 'grid2' }, [field('聯絡人', contact), field('電話／LINE', phone), field('付款條件', terms)]),
      el('div', { class: 'label', text: '未收帳款（勾選要放進訊息的）' }),
      open.length ? el('div', {}, open.map((b, i) => { const s = stOf(b); return el('label', { class: 'ck' }, [boxes[i], md(b.date) + '　' + (b.no || '') + '　' + md(b.due) + ' 到期　' + nt(balOf(b)) + '　', tag(s[0], s[1])]); })) : el('p', { class: 'muted small', text: '沒有未收的帳款' }),
      el('div', { class: 'admin-act' }, [seg, open.length ? el('button', { class: 'btn btn-outline', text: '收款（勾選的）', onclick: () => { if (!ids().length) return X().toast('請勾選帳款'); payForm(ids()); } }) : null]),
      msg,
      el('div', { class: 'label', text: '記錄這次聯絡' }),
      el('div', { class: 'grid2' }, [field('方式', ch), field('日期', rDate), field('客戶答應付款日', promise), field('客戶怎麼說', rNote)]),
      el('div', { class: 'mact' }, [
        el('button', { class: 'btn btn-ghost', text: '關閉', onclick: closeModal }),
        el('a', { class: 'btn btn-outline', href: '#', text: 'LINE 傳送', onclick: (e) => { e.preventDefault(); if (!msg.value) return; window.open('https://line.me/R/share?text=' + encodeURIComponent(msg.value), '_blank', 'noopener'); } }),
        el('button', { class: 'btn btn-outline', text: '複製訊息', onclick: async () => { X().toast((await copy(msg.value)) ? '已複製' : '複製失敗'); } }),
        el('button', { class: 'btn btn-primary', text: '複製並記錄這次聯絡', onclick: async () => {
          const L = ids(); if (!L.length) return X().toast('請勾選帳款');
          await copy(msg.value);
          const r = { date: rDate.value || today(), ch: ch.value, promise: promise.value, note: rNote.value.trim() || (kind === 'remind' ? '催款' : '對帳提醒'), by: D.set.me };
          L.forEach((id) => { const b = bill(id); (b.reminds = b.reminds || []).push(Object.assign({}, r)); });
          save(); render(); X().toast('已複製訊息，記錄到 ' + L.length + ' 筆帳款');
        } })
      ])
    ], true);
    gen();
  }

  /* ---------- 匯入／匯出／設定 ---------- */
  function toDate(v) {
    if (v === '' || v == null) return '';
    if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 864e5)); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
    const m = /(\d{2,4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/.exec(String(v).trim());
    if (!m) return '';
    let y = Number(m[1]); if (y < 1000) y += 1911;
    return y + '-' + pad(+m[2]) + '-' + pad(+m[3]);
  }
  function importRows(R) {
    let h = -1, col = {};
    for (let i = 0; i < Math.min(R.length, 20); i++) {
      const H = (R[i] || []).map((x) => String(x).trim()), c = {};
      Object.keys(FIND).forEach((k) => { const j = H.findIndex((x, jj) => x && FIND[k].test(x) && Object.keys(c).map((z) => c[z]).indexOf(jj) < 0); if (j >= 0) c[k] = j; });
      if (c.cust != null && c.amt != null && c.date != null) { h = i; col = c; break; }
    }
    if (h < 0) return '找不到「客戶、日期、金額」三個欄位，請確認表頭';
    let add = 0, upd = 0, skip = 0;
    R.slice(h + 1).forEach((r) => {
      const g = (k) => (col[k] != null ? r[col[k]] : '');
      const cust = String(g('cust')).trim(), amt = num(g('amt')), date = toDate(g('date'));
      if (!cust || !amt || !date || /合計|總計|小計/.test(cust)) { skip++; return; }
      const no = String(g('no') == null ? '' : g('no')).trim(), inv = String(g('inv') == null ? '' : g('inv')).trim().toUpperCase(), paid = num(g('paid')) || 0;
      const terms = (D.custs[cust] || {}).terms || D.set.terms, due = toDate(g('due')) || dueOf(date, terms);
      let b = D.bills.find((x) => x.cust === cust && ((no && x.no === no) || (inv && x.inv === inv)));
      if (b) {
        b.amt = Math.round(amt);
        if (paid > paidOf(b)) (b.pays = b.pays || []).push({ date: today(), amt: Math.round(paid - paidOf(b)), way: 'wire', note: '匯入時已收', by: D.set.me, imp: true });
        upd++;
      } else {
        D.bills.push({ id: uid(), cust: cust.slice(0, 60), date: date, terms: toDate(g('due')) ? 'custom' : terms, due: due, amt: Math.round(amt), no: no, inv: inv, note: '',
          pays: paid ? [{ date: today(), amt: Math.round(paid), way: 'wire', note: '匯入時已收', by: D.set.me, imp: true }] : [], reminds: [], ts: Date.now() });
        add++;
      }
    });
    save();
    return '匯入完成：新增 ' + add + ' 筆、更新 ' + upd + ' 筆' + (skip ? '、略過 ' + skip + ' 列（空白或合計列）' : '') + '。';
  }

  function ioTab(body) {
    const el = X().el;
    body.appendChild(el('div', { class: 'label', text: '從 Excel 匯入帳款' }));
    body.appendChild(el('p', { class: 'muted small', text: '公司系統匯出的應收明細（.xlsx 或 .csv）。會自動找「客戶、日期、單號／發票號碼、金額、已收金額、到期日」欄；同一個客戶＋單號已經有了就更新金額，不會重複。檔案在你的瀏覽器裡讀，只存整理後的帳款。' }));
    const fin = el('input', { type: 'file', id: 'ai-file', accept: '.xlsx,.csv' });
    const pw = el('input', { type: 'password', id: 'ai-pw', autocomplete: 'off', placeholder: '檔案有密碼才填' });
    const msg = el('p', { class: 'small', role: 'status' });
    body.appendChild(el('div', { class: 'grid2' }, [field('檔案', fin), field('檔案密碼', pw)]));
    body.appendChild(el('div', { class: 'mact' }, [el('button', { class: 'btn btn-primary', text: '匯入', onclick: async (e) => {
      const f = fin.files && fin.files[0]; if (!f) return X().toast('請先選檔案');
      e.target.disabled = true; msg.textContent = '讀取中…';
      try { const R = await window.GDSalesFile.rows(f, pw.value); pw.value = ''; msg.textContent = importRows(R); }
      catch (err) { msg.textContent = err.message; }
      e.target.disabled = false;
    } })]));
    body.appendChild(msg);

    body.appendChild(el('div', { class: 'label', text: '匯出與備份' }));
    body.appendChild(el('div', { class: 'admin-act' }, [
      el('button', { class: 'btn btn-outline', text: '匯出帳款 CSV', onclick: exportCsv }),
      el('button', { class: 'btn btn-outline', text: '匯出備份（JSON）', onclick: () => dl(new Blob([JSON.stringify(D, null, 1)], { type: 'application/json' }), '應收催款備份_' + today() + '.json') }),
      el('button', { class: 'btn btn-outline', text: '匯入離線版備份', onclick: () => jin.click() })
    ]));
    const jin = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
    jin.addEventListener('change', async () => {
      const f = jin.files && jin.files[0]; jin.value = ''; if (!f) return;
      try {
        const d = JSON.parse(await f.text()); if (!Array.isArray(d.bills)) throw new Error('x');
        if (!window.confirm('匯入 ' + d.bills.length + ' 筆帳款，會取代目前的資料。確定？')) return;
        D = fix(d); save(); render(); X().toast('已匯入');
      } catch (e) { X().toast('檔案格式不對'); }
    });
    body.appendChild(jin);

    body.appendChild(el('div', { class: 'label', text: '設定' }));
    const me = inp('as-me', D.set.me, { maxlength: '20' });
    const terms = sel('as-terms', TERMS.filter((t) => t[0] !== 'custom'), D.set.terms);
    const soon = inp('as-soon', D.set.soon, { type: 'number', min: '1', max: '60' });
    const sign = inp('as-sign', D.set.sign, { maxlength: '80' });
    const bank = el('textarea', { id: 'as-bank', rows: '3', class: 'wl-ta', maxlength: '300', placeholder: '例如：匯款帳號 ○○銀行 ○○分行 戶名 鍵寧企業股份有限公司' }); bank.value = D.set.bank || '';
    const upd = () => { D.set.me = me.value.trim() || 'DY'; D.set.terms = terms.value; D.set.soon = Math.max(1, Math.min(60, +soon.value || 7)); D.set.sign = sign.value.trim(); D.set.bank = bank.value.trim(); save(); };
    [me, terms, soon, sign, bank].forEach((x) => x.addEventListener('change', upd));
    body.appendChild(el('div', { class: 'grid2' }, [field('我的名字', me), field('預設付款條件', terms), field('到期前幾天提醒', soon), field('LINE 訊息的署名（公司、名字、電話）', sign)]));
    body.appendChild(field('匯款資訊（會放進對帳／催款訊息）', bank));
    body.appendChild(el('p', { class: 'muted small', text: '月結天數的算法：出貨（或發票）月份的最後一天 ＋ N 天。例如 10/15 出貨、月結 30 天 → 10/31 ＋ 30 天 ＝ 11/30 到期。客戶的實際規定不一樣時，每筆帳款都可以直接改到期日。' }));
    body.appendChild(el('p', { class: 'muted small', text: '這些資料只有你自己看得到，而且這個區塊預設只開給管理者（可在「帳號與權限 → 區塊權限」指定帳號）。' }));
  }

  function dl(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function exportCsv() {
    const esc = (s) => { s = String(s == null ? '' : s); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const head = ['客戶', '出貨／發票日', '付款條件', '到期日', '出貨單號', '發票號碼', '金額', '已收', '未收', '狀態', '逾期天數', '最近催款', '客戶答應付款日', '備註'];
    const B = D.bills.slice().sort((a, b) => a.cust.localeCompare(b.cust) || a.date.localeCompare(b.date));
    const rows = B.map((b) => [b.cust, b.date, termL(b.terms), b.due, b.no, b.inv, +b.amt || 0, paidOf(b), balOf(b), stOf(b)[0], isOpen(b) && lateOf(b) > 0 ? lateOf(b) : '', (lastRemind(b) || {}).date || '', promiseOf(b), b.note]);
    dl(new Blob(['\ufeff' + [head].concat(rows).map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), '客戶應收_' + today() + '.csv');
  }

  /* ---------- 對話框 ---------- */
  function modal(title, kids, wide) {
    const el = X().el;
    closeModal();
    const m = el('div', { id: 'ar-modal', class: 'drawer-bg', onclick: (e) => { if (e.target.id === 'ar-modal') closeModal(); } }, [
      el('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [
        el('div', { class: 'drawer-head' }, [el('h2', { text: title }), el('button', { class: 'icon-btn', 'aria-label': '關閉', text: '✕', onclick: closeModal })])
      ].concat(kids))
    ]);
    document.body.appendChild(m);
  }
  function closeModal() { const m = document.getElementById('ar-modal'); if (m) m.remove(); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  window.GDAR = { open: open, close() { closeModal(); if (S) S.flush(); } };
})();
