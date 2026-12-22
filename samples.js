/* GD 業務總入口 — 樣品借還頁面 v1.9.0（Shure 版型）
 * 用 app.js 提供的 window.GDX（api、el、toast、模糊搜尋、品牌風格）。所有文字用 textContent，不用 innerHTML。
 * 分頁：樣品清單／我的借用／借出一覽／掃碼借還（管理人）／管理（管理人）
 * Excel 讀寫（lib/xlsx.full.min.js）和手機鏡頭掃條碼（lib/zxing.min.js）用到才載入，平常不拖慢網頁。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  let S = null;            // samples.list 回來的資料
  let tab = 'list', filter = '全部', query = '', picked = {}, ovQ = '';
  let box = null;
  const basket = { lend: [], back: [] };   // 掃碼借還：這次要借出／歸還的樣品

  const STATUS_CLS = { '在庫': 'ok', '申請中': 'info', '借出中': 'busy', '維修中': 'warn', '停用': 'muted', '已歸還': 'ok', '已拒絕': 'muted', '已取消': 'muted' };
  const tag = (s, extra) => X().el('span', { class: 'stag ' + (STATUS_CLS[s] || '') + (extra ? ' ' + extra : ''), text: s });
  const plusDays = (n) => { const d = new Date(Date.now() + n * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const SHURE = { on: true, dark: '#000000', nav: '#000000', accent: '#B2FF33', gray: '#F2F2F2', square: true };

  /** 樣品頁用 Shure 版型（顏色跟「網站外觀 → 品牌風格 → Shure」一樣） */
  function theme(node) {
    const bt = ((X().site() || {}).card || {}).bt || {};
    const t = Object.assign({}, SHURE, bt.Shure || {});
    node.classList.add('bt', 'sv-bt');
    X().applyBt(node, t);
  }

  async function load() {
    const el = X().el;
    box.textContent = '';
    theme(box);
    box.appendChild(el('p', { class: 'muted', text: '載入中…' }));
    try {
      S = await X().api('samples.list');
    } catch (e) {
      box.textContent = '';
      box.appendChild(header());
      box.appendChild(el('p', { class: 'warn', text: '載入失敗：' + e.message }));
      return;
    }
    // 掃碼籃子裡的樣品狀態可能變了：用最新資料重新對一次
    basket.lend = basket.lend.filter((x) => { const s = byId(x.id); return s && s.status === '在庫'; }).map((x) => byId(x.id));
    basket.back = basket.back.filter((x) => { const s = byId(x.s.id); return s && s.status === '借出中'; });
    render();
  }
  const byId = (id) => S.samples.find((s) => s.id === id);

  function header() {
    const el = X().el;
    return el('div', { class: 'sv-head' }, [
      el('button', { class: 'btn btn-outline', text: '← 首頁', onclick: () => { location.hash = ''; } }),
      el('h1', { text: '樣品借還' }),
      el('button', { class: 'btn btn-ghost', text: '重新整理', onclick: load })
    ]);
  }

  function render() {
    const el = X().el;
    const oldBar = document.getElementById('sv-bar');
    if (oldBar) oldBar.remove();
    box.textContent = '';
    box.appendChild(header());
    const mine = S.loans.filter((l) => l.mine && (l.status === '申請中' || l.status === '借出中'));
    const out = S.loans.filter((l) => l.status === '借出中');
    const todo = S.loans.filter((l) => l.status === '申請中' || (l.status === '借出中' && l.ext));
    const late = out.filter((l) => l.overdue).length;
    const tabs = [['list', '樣品清單', S.samples.length], ['mine', '我的借用', mine.length], ['overview', '借出一覽', out.length]];
    if (S.isManager) { tabs.push(['scan', '掃碼借還', basket.lend.length + basket.back.length]); tabs.push(['admin', '管理', todo.length]); }
    if (!tabs.some((t) => t[0] === tab)) tab = 'list';
    box.appendChild(el('div', { class: 'sv-nav', role: 'tablist' }, tabs.map((t) =>
      el('button', { class: tab === t[0] ? 'on' : '', role: 'tab', 'aria-selected': String(tab === t[0]), onclick: () => { tab = t[0]; render(); } },
        [t[1], t[2] ? el('span', { class: 'sv-n' + (t[0] === 'admin' && t[2] ? ' hot' : ''), text: String(t[2]) }) : null]))));
    // 一眼看到的數字：在庫／借出中／逾期／待處理
    const cnt = (st) => S.samples.filter((s) => s.status === st).length;
    box.appendChild(el('div', { class: 'sv-stats' }, [
      stat(cnt('在庫'), '在庫'), stat(out.length, '借出中'), stat(late, '逾期', late ? 'bad' : ''),
      S.isManager ? stat(todo.length, '待處理', todo.length ? 'hot' : '') : stat(mine.length, '我借用中')
    ]));
    const body = el('div', { class: 'panel sv-body' });
    box.appendChild(body);
    if (tab === 'list') listTab(body);
    if (tab === 'mine') loanList(body, S.loans.filter((l) => l.mine), true, '你還沒有借用紀錄');
    if (tab === 'overview') overviewTab(body);
    if (tab === 'scan' && S.isManager) scanTab(body);
    if (tab === 'admin' && S.isManager) adminTab(body);
  }
  function stat(n, label, cls) {
    return X().el('div', { class: 'sv-stat' + (cls ? ' ' + cls : '') }, [X().el('b', { text: String(n) }), X().el('span', { text: label })]);
  }

  /* ---------- 樣品清單：搜尋、篩選、勾選後申請 ---------- */

  function listTab(body) {
    const el = X().el;
    const input = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋型號、序號、樣品編號（可用掃描槍）', 'aria-label': '搜尋樣品', maxlength: '60', value: query, autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'search' });
    const cam = el('button', { class: 'btn btn-outline sv-cam', type: 'button', text: '📷 掃條碼', 'aria-label': '用手機鏡頭掃條碼' });
    const listBox = el('div', { class: 'sv-grid' });
    const statuses = ['全部', '在庫', '申請中', '借出中', '維修中', '停用'];
    const chips = el('div', { class: 'chips catchips' }, statuses.map((s) =>
      el('button', { class: 'chip' + (filter === s ? ' on' : ''), text: s, onclick: () => { filter = s; render(); } })));
    body.appendChild(chips);
    body.appendChild(el('div', { class: 'sv-qrow' }, [input, cam]));
    body.appendChild(listBox);

    function draw() {
      listBox.textContent = '';
      let items = S.samples.filter((s) => filter === '全部' || s.status === filter);
      const toks = query.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (toks.length) items = X().rank(items, toks, (s) => [[s.model, 2], [s.serial, 2], [s.id, 2], [s.name, 1], [s.loc, 1]], 500).map((r) => r.it);
      if (!items.length) listBox.appendChild(el('p', { class: 'muted small', text: S.samples.length ? '找不到符合的樣品' : '還沒有樣品資料' + (S.isManager ? '，到「管理」新增或匯入' : '') }));
      const who = {};
      S.loans.forEach((l) => { if (l.status === '借出中' && !who[l.sid]) who[l.sid] = l; });
      items.forEach((s) => {
        const can = s.status === '在庫';
        const cb = can ? el('input', { type: 'checkbox', 'aria-label': '選擇 ' + s.model + ' ' + s.serial }) : null;
        if (cb) { cb.checked = !!picked[s.id]; cb.addEventListener('change', () => { if (cb.checked) picked[s.id] = true; else delete picked[s.id]; card.classList.toggle('sel', cb.checked); bar(); }); }
        const l = who[s.id];
        const card = el('div', { class: 'sv-card' + (picked[s.id] ? ' sel' : '') }, [
          el('div', { class: 'sv-card-top' }, [cb || el('span', { class: 'cb-space' }), tag(s.status), l && l.overdue ? tag('逾期', 'bad') : null]),
          el('button', { class: 'sv-card-main', onclick: () => openSample(s) }, [
            el('b', { text: s.model }),
            el('span', { class: 'muted small', text: [s.serial ? '序號 ' + s.serial : '', s.id].filter(Boolean).join('｜') }),
            s.name ? el('span', { class: 'small', text: s.name }) : null,
            l ? el('span', { class: 'small sv-who', text: l.name + '・應還 ' + l.due }) : (s.loc ? el('span', { class: 'muted small', text: s.loc }) : null)
          ])
        ]);
        listBox.appendChild(card);
      });
    }
    let t;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { query = input.value; draw(); }, 150); });
    // 掃描槍掃完會送 Enter：只有一台符合且在庫時自動勾選
    const pickCode = (code, quiet) => {
      const hit = findCode(code);
      let r;
      if (hit && hit.status === '在庫') { picked[hit.id] = true; input.value = ''; query = ''; draw(); bar(); r = { ok: true, text: '✓ 已選 ' + hit.model + '（' + code + '）' }; }
      else if (hit) r = { ok: false, text: hit.model + '（' + code + '）目前是「' + hit.status + '」，不能申請' };
      else r = { ok: false, text: '系統裡還沒有序號 ' + code + (S.isManager ? '' : '，請找樣品管理人登記'), add: S.isManager };
      beep(r.ok);
      if (!quiet) { if (r.add) { sampleForm(null, { serial: code }); } else X().toast(r.text); }
      return r;
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && input.value.trim()) { if (findCode(input.value)) { e.preventDefault(); pickCode(input.value); } } });
    cam.addEventListener('click', () => openCamera((code) => pickCode(code, true)));
    draw();
    bar();
  }

  /** 用序號或樣品編號找樣品（不分大小寫、全半形） */
  function findCode(code) {
    const k = X().norm(String(code || '').trim());
    if (!k) return null;
    return S.samples.find((s) => (s.serial && X().norm(s.serial) === k) || X().norm(s.id) === k) || null;
  }

  function bar() {
    const el = X().el;
    let b = document.getElementById('sv-bar');
    if (b) b.remove();
    const ids = Object.keys(picked);
    if (!ids.length || tab !== 'list') return;
    b = el('div', { id: 'sv-bar', class: 'sv-bar sendbar' }, [
      el('span', { class: 'sendbar-t', text: '已選 ' + ids.length + ' 台' }),
      el('button', { class: 'btn btn-ghost', text: '清除', onclick: () => { picked = {}; render(); } }),
      el('button', { class: 'btn btn-primary big', text: '申請借用', onclick: applyForm })
    ]);
    X().applyBt(b, Object.assign({}, SHURE, (((X().site() || {}).card || {}).bt || {}).Shure || {}));
    b.classList.add('bt');
    document.body.appendChild(b);
  }

  function applyForm() {
    const el = X().el;
    const ids = Object.keys(picked);
    const items = S.samples.filter((s) => picked[s.id]);
    const target = el('input', { id: 'f-target', maxlength: '100', required: true, placeholder: '例如：○○音響、△△活動' });
    const purpose = el('textarea', { id: 'f-purpose', maxlength: '300', rows: '3', placeholder: '展示、測試、活動使用…' });
    const max = S.isManager ? 365 : 90;
    const due = el('input', { id: 'f-due', type: 'date', min: plusDays(0), max: plusDays(max), value: plusDays(7), required: true });
    const msg = el('p', { class: 'warn small', role: 'alert' });
    const send = el('button', { class: 'btn btn-primary', text: '送出申請' });
    send.addEventListener('click', async () => {
      msg.textContent = '';
      if (!target.value.trim()) { msg.textContent = '請填借用對象'; return; }
      send.disabled = true; send.textContent = '送出中…';
      try {
        await X().api('samples.apply', { sids: ids, target: target.value, purpose: purpose.value, due: due.value });
        picked = {}; closeModal(); X().toast('已送出，等管理人核准'); tab = 'mine'; load();
      } catch (e) { msg.textContent = e.message; send.disabled = false; send.textContent = '送出申請'; }
    });
    modal('申請借用 ' + ids.length + ' 台', [
      el('ul', { class: 'mlist' }, items.map((s) => el('li', { text: s.model + (s.serial ? '　序號 ' + s.serial : '') + (s.acc ? '　配件：' + s.acc : '') }))),
      field('借用對象（必填）', target), field('用途', purpose), field('預計歸還日（最長 ' + max + ' 天）', due),
      msg, el('div', { class: 'mact' }, [el('button', { class: 'btn btn-outline', text: '取消', onclick: closeModal }), send])
    ]);
  }

  /* ---------- 我的借用 ---------- */

  function loanList(body, loans, withCancel, empty) {
    const el = X().el;
    if (!loans.length) { body.appendChild(el('p', { class: 'muted small', text: empty })); return; }
    loans.forEach((l) => {
      const act = [];
      if (withCancel && l.status === '申請中') act.push(el('button', { class: 'copy', text: '取消申請', onclick: () => change('samples.cancel', { id: l.id }, '已取消') }));
      if (withCancel && l.status === '借出中') act.push(el('button', { class: 'copy', text: l.ext ? '已申請延期（' + l.ext.split('｜')[0] + '）' : '申請延期', onclick: () => extendForm(l, false) }));
      body.appendChild(el('div', { class: 'lrow' + (l.overdue ? ' late' : '') }, [
        el('div', { class: 'lrow-top' }, [el('b', { text: l.model }), tag(l.status), l.overdue ? tag('逾期', 'bad') : null]),
        el('div', { class: 'muted small', text: [l.serial ? '序號 ' + l.serial : '', l.sid, withCancel ? '' : l.name].filter(Boolean).join('｜') }),
        el('div', { class: 'small', text: [l.target ? '對象 ' + l.target : '', l.status === '借出中' || l.status === '申請中' ? '應還 ' + l.due : '', l.back ? '已還 ' + l.back + (l.cond ? '（' + l.cond + '）' : '') : ''].filter(Boolean).join('　') }),
        act.length ? el('div', { class: 'cust-act' }, act) : null
      ]));
    });
  }

  function extendForm(l, asMgr) {
    const el = X().el;
    const max = asMgr ? 365 : 90;
    const want = l.ext ? l.ext.split('｜')[0] : '';
    const due = el('input', { type: 'date', min: plusDays(0), max: plusDays(max), value: want || l.due || plusDays(7) });
    const note = el('input', { maxlength: '100', placeholder: asMgr ? '' : '例如：客戶還在測試、活動延到月底' });
    const msg = el('p', { class: 'warn small', role: 'alert' });
    const go = el('button', { class: 'btn btn-primary', text: asMgr ? '改成這天' : '送出延期申請' });
    go.addEventListener('click', async () => {
      go.disabled = true;
      try { await X().api('samples.extend', { id: l.id, due: due.value, note: note.value }); closeModal(); X().toast(asMgr ? '已延期' : '已送出，等管理人同意'); load(); }
      catch (e) { msg.textContent = e.message; go.disabled = false; }
    });
    modal((asMgr ? '延期：' : '申請延期：') + l.model, [
      el('p', { class: 'small', text: '目前應還 ' + l.due + (l.ext ? '｜借用人想延到 ' + l.ext : '') }),
      field('新的歸還日', due), asMgr ? null : field('原因（選填）', note), msg,
      el('div', { class: 'mact' }, [el('button', { class: 'btn btn-outline', text: '取消', onclick: closeModal }), go])
    ]);
  }

  async function change(action, data, okText) {
    try { await X().api(action, data); X().toast(okText); closeModal(); load(); }
    catch (e) { X().toast(e.message); }
  }

  /* ---------- 借出一覽：誰借了什麼（依借用人分組，逾期的排前面） ---------- */

  function overviewTab(body) {
    const el = X().el;
    const q = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋借用人、型號、序號、對象', 'aria-label': '搜尋借出一覽', value: ovQ });
    const listBox = el('div');
    body.appendChild(el('div', { class: 'sv-qrow' }, [q, el('button', { class: 'btn btn-outline', text: '匯出 Excel', onclick: exportXlsx })]));
    body.appendChild(listBox);
    function draw() {
      listBox.textContent = '';
      const k = X().norm(ovQ.trim());
      const out = S.loans.filter((l) => l.status === '借出中' && (!k || X().norm([l.name, l.model, l.serial, l.sid, l.target].join(' ')).indexOf(k) >= 0));
      if (!out.length) { listBox.appendChild(el('p', { class: 'muted small', text: k ? '找不到符合的借用' : '目前沒有借出中的樣品' })); return; }
      const g = {};
      out.forEach((l) => { (g[l.name || '（未填）'] = g[l.name || '（未填）'] || []).push(l); });
      Object.keys(g).sort((a, b) => (g[b].some((l) => l.overdue) - g[a].some((l) => l.overdue)) || g[b].length - g[a].length || a.localeCompare(b)).forEach((name) => {
        const ls = g[name].sort((a, b) => (a.due || '').localeCompare(b.due || ''));
        const late = ls.filter((l) => l.overdue).length;
        listBox.appendChild(el('div', { class: 'ocard bt sv-who-card' }, [
          el('div', { class: 'ocard-hd' }, [el('b', { text: name }), el('span', { class: 'btext', text: ls.length + ' 台' }), late ? el('span', { class: 'stag bad', text: '逾期 ' + late }) : null]),
          el('table', { class: 'oitems' }, [
            el('thead', {}, [el('tr', {}, ['型號', '序號', '對象', '應還'].map((h) => el('th', { text: h })))]),
            el('tbody', {}, ls.map((l) => el('tr', { class: l.overdue ? 'late' : '' }, [
              el('td', {}, [el('b', { text: l.model })]), el('td', { text: l.serial || l.sid }), el('td', { text: l.target || '—' }),
              el('td', { text: l.due + (l.overdue ? '（逾期）' : '') })])))
          ])
        ]));
        X().applyBt(listBox.lastChild, Object.assign({}, SHURE, (((X().site() || {}).card || {}).bt || {}).Shure || {}));
      });
    }
    let t;
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { ovQ = q.value; draw(); }, 150); });
    draw();
  }

  /* ---------- 掃碼借還（管理人）：掃到在庫 → 加進「借出」；掃到借出中 → 加進「歸還」 ---------- */

  function scanTab(body) {
    const el = X().el;
    const input = el('input', { type: 'search', class: 'sv-q sv-scan', placeholder: '掃描槍掃序號，或輸入序號後按 Enter', 'aria-label': '掃描序號', autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'go' });
    const cam = el('button', { class: 'btn btn-outline sv-cam', type: 'button', text: '📷 用鏡頭掃' });
    const last = el('div', { class: 'sv-last', 'aria-live': 'polite', 'aria-atomic': 'true' });
    body.appendChild(el('p', { class: 'muted small', text: '一台一台掃：在庫的放進「借出」，借出中的放進「歸還」，申請中的可以直接核准。掃完一次送出。' }));
    body.appendChild(el('div', { class: 'sv-qrow' }, [input, cam]));
    body.appendChild(last);
    const lendBox = el('div'), backBox = el('div');
    body.appendChild(lendBox); body.appendChild(backBox);

    function onCode(code) {
      code = String(code || '').trim();
      if (!code) return;
      const s = findCode(code);
      last.textContent = '';
      if (!s) {
        last.appendChild(el('div', { class: 'sv-hit miss' }, [el('b', { text: '找不到 ' + code }),
          el('button', { class: 'copy primary', text: '＋ 新增這個序號', onclick: () => sampleForm(null, { serial: code }) })]));
        beep(false); return { ok: false, text: '系統裡還沒有序號 ' + code, add: true };
      }
      const info = el('span', { class: 'muted small', text: [s.serial ? '序號 ' + s.serial : '', s.id, s.acc ? '配件：' + s.acc : ''].filter(Boolean).join('｜') });
      if (s.status === '在庫') {
        if (!basket.lend.some((x) => x.id === s.id)) basket.lend.push(s);
        last.appendChild(el('div', { class: 'sv-hit ok' }, [el('b', { text: '＋ 借出：' + s.model }), info]));
      } else if (s.status === '借出中') {
        const l = S.loans.find((x) => x.sid === s.id && x.status === '借出中');
        if (!basket.back.some((x) => x.s.id === s.id)) basket.back.push({ s: s, l: l, cond: '良好', note: '' });
        last.appendChild(el('div', { class: 'sv-hit ok' }, [el('b', { text: '↩ 歸還：' + s.model }), info, l ? el('span', { class: 'small', text: '借用人 ' + l.name + '・應還 ' + l.due }) : null]));
      } else if (s.status === '申請中') {
        const l = S.loans.find((x) => x.sid === s.id && x.status === '申請中');
        last.appendChild(el('div', { class: 'sv-hit' }, [el('b', { text: s.model + '：申請中' }), l ? el('span', { class: 'small', text: l.name + ' 申請，對象 ' + l.target + '・應還 ' + l.due }) : null,
          l ? el('button', { class: 'copy primary', text: '核准借出', onclick: () => change('samples.approve', { id: l.id }, '已核准') }) : null]));
      } else {
        last.appendChild(el('div', { class: 'sv-hit miss' }, [el('b', { text: s.model + ' 目前是「' + s.status + '」' }), info,
          el('button', { class: 'copy', text: '編輯樣品', onclick: () => sampleForm(s) })]));
        beep(false); return { ok: false, text: s.model + ' 目前是「' + s.status + '」' };
      }
      beep(true);
      drawBaskets();
      const tabBtn = box.querySelector('.sv-nav .on .sv-n');
      if (tabBtn) tabBtn.textContent = String(basket.lend.length + basket.back.length);
      return { ok: true, text: (s.status === '在庫' ? '＋ 借出：' : s.status === '借出中' ? '↩ 歸還：' : '') + s.model + '（' + code + '）　共 借出 ' + basket.lend.length + '／歸還 ' + basket.back.length };
    }
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); onCode(cleanCode(input.value)); input.value = ''; } });
    cam.addEventListener('click', () => openCamera(onCode, true));

    function drawBaskets() {
      lendBox.textContent = ''; backBox.textContent = '';
      if (basket.lend.length) {
        lendBox.appendChild(el('div', { class: 'label', text: '借出（' + basket.lend.length + ' 台）' }));
        basket.lend.forEach((s, i) => lendBox.appendChild(el('div', { class: 'srow' }, [
          el('div', { class: 'srow-main' }, [el('b', { text: s.model }), el('span', { class: 'muted small', text: [s.serial ? '序號 ' + s.serial : '', s.id, s.acc ? '配件：' + s.acc : ''].filter(Boolean).join('｜') })]),
          el('button', { class: 'copy', text: '移除', 'aria-label': '移除 ' + s.model, onclick: () => { basket.lend.splice(i, 1); drawBaskets(); } })])));
        lendBox.appendChild(lendForm());
      }
      if (basket.back.length) {
        backBox.appendChild(el('div', { class: 'label', text: '歸還（' + basket.back.length + ' 台）：請核對配件和外觀' }));
        basket.back.forEach((x, i) => {
          const cond = el('select', { 'aria-label': '歸還狀況 ' + x.s.model }, ['良好', '損壞', '缺件'].map((c) => el('option', { value: c, text: c })));
          cond.value = x.cond; cond.addEventListener('change', () => { x.cond = cond.value; });
          const note = el('input', { maxlength: '300', placeholder: '備註（損壞、缺什麼）', value: x.note, 'aria-label': '歸還備註 ' + x.s.model });
          note.addEventListener('input', () => { x.note = note.value; });
          backBox.appendChild(el('div', { class: 'lrow' + (x.l && x.l.overdue ? ' late' : '') }, [
            el('div', { class: 'lrow-top' }, [el('b', { text: x.s.model }), x.l && x.l.overdue ? tag('逾期', 'bad') : null,
              el('button', { class: 'copy', text: '移除', onclick: () => { basket.back.splice(i, 1); drawBaskets(); } })]),
            el('div', { class: 'small', text: [x.s.serial ? '序號 ' + x.s.serial : x.s.id, x.l ? '借用人 ' + x.l.name : '', x.l ? '應還 ' + x.l.due : ''].filter(Boolean).join('｜') }),
            x.s.acc ? el('div', { class: 'small sv-acc', text: '請確認配件：' + x.s.acc }) : null,
            el('div', { class: 'cust-act' }, [cond, note])
          ]));
        });
        const go = el('button', { class: 'btn btn-primary big', text: '登記歸還 ' + basket.back.length + ' 台' });
        go.addEventListener('click', async () => {
          go.disabled = true;
          const fail = [];
          for (const x of basket.back.slice()) {
            try { await X().api('samples.returnSid', { sid: x.s.id, cond: x.cond, note: x.note }); basket.back = basket.back.filter((y) => y !== x); }
            catch (e) { fail.push(x.s.model + '：' + e.message); }
          }
          X().toast(fail.length ? '部分失敗：' + fail.join('；') : '已登記歸還');
          load();
        });
        backBox.appendChild(el('div', { class: 'sendbar' }, [el('span', { class: 'sendbar-t', text: '歸還 ' + basket.back.length + ' 台' }), go]));
      }
      if (!basket.lend.length && !basket.back.length) lendBox.appendChild(el('p', { class: 'muted small', text: '還沒有掃到樣品。' }));
    }

    function lendForm() {
      const users = (S.users || []).slice().sort((a, b) => a.name.localeCompare(b.name));
      const who = el('select', { id: 'sv-who', 'aria-label': '借用人' }, [el('option', { value: '', text: '選同事…' })]
        .concat(users.map((u) => el('option', { value: u.email, text: u.name + '（' + u.email + '）' })))
        .concat([el('option', { value: '__other', text: '其他（經銷商、外部，手動填名字）' })]));
      const other = el('input', { maxlength: '60', placeholder: '借用人名字', hidden: true, 'aria-label': '借用人名字' });
      who.addEventListener('change', () => { other.hidden = who.value !== '__other'; if (!other.hidden) other.focus(); });
      const target = el('input', { maxlength: '100', placeholder: '例如：○○音響、△△活動' });
      const due = el('input', { type: 'date', min: plusDays(0), max: plusDays(365), value: plusDays(7) });
      const quick = el('div', { class: 'chips' }, [[7, '7 天'], [14, '14 天'], [30, '30 天'], [90, '展示 90 天']].map((d) =>
        el('button', { class: 'chip', type: 'button', text: d[1], onclick: () => { due.value = plusDays(d[0]); } })));
      const purpose = el('input', { maxlength: '300', placeholder: '展示、測試、活動…' });
      const msg = el('p', { class: 'warn small', role: 'alert' });
      const go = el('button', { class: 'btn btn-primary big', text: '借出 ' + basket.lend.length + ' 台' });
      go.addEventListener('click', async () => {
        msg.textContent = '';
        const email = who.value && who.value !== '__other' ? who.value : '';
        const u = users.find((x) => x.email === email);
        const name = email ? (u ? u.name : email) : other.value.trim();
        if (!email && !name) { msg.textContent = '請選借用人，或選「其他」填名字'; return; }
        go.disabled = true;
        try {
          const r = await X().api('samples.lend', { sids: basket.lend.map((s) => s.id), email: email, name: name, target: target.value, purpose: purpose.value, due: due.value });
          basket.lend = []; X().toast('已借出 ' + r.count + ' 台給 ' + name); load();
        } catch (e) { msg.textContent = e.message; go.disabled = false; }
      });
      return el('div', { class: 'sv-form' }, [field('借用人', who), other, field('借用對象', target), field('預計歸還日', due), quick, field('用途', purpose), msg,
        el('div', { class: 'sendbar' }, [el('span', { class: 'sendbar-t', text: '借出 ' + basket.lend.length + ' 台' }), go])]);
    }
    drawBaskets();
    setTimeout(() => input.focus(), 0);
  }

  /** 掃到時：成功短嗶、失敗低音，手機會震動（安靜的辦公室也知道有沒有掃到） */
  function beep(ok) {
    try {
      const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      const a = beep.ctx || (beep.ctx = new C()), o = a.createOscillator(), g = a.createGain();
      o.frequency.value = ok ? 1200 : 300; g.gain.value = 0.08; o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + (ok ? 0.08 : 0.25));
    } catch (e) { /* 沒聲音也沒關係 */ }
    if (navigator.vibrate) navigator.vibrate(ok ? 40 : [80, 60, 80]);
  }

  /* ---------- 手機／電腦鏡頭掃條碼 ---------- */

  function loadScript(src) {
    loadScript.p = loadScript.p || {};
    if (!loadScript.p[src]) loadScript.p[src] = new Promise((ok, bad) => {
      const s = document.createElement('script'); s.src = src; s.onload = ok;
      s.onerror = () => { delete loadScript.p[src]; bad(new Error('載入失敗：' + src)); };
      document.head.appendChild(s);
    });
    return loadScript.p[src];
  }

  /** 條碼內容整理：去掉「S/N:」「SN」這類前綴和空白 */
  function cleanCode(t) { return String(t || '').trim().replace(/^(s\/?n|serial(\s*no\.?)?)\s*[:：#]?\s*/i, '').trim(); }

  /** ZXing 解一張畫面：只看中間橫條（綠框那一段），解析度高、比整張快又準 */
  function zxDecoder() {
    const Z = window.ZXing;
    const hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, ['CODE_128', 'CODE_39', 'CODE_93', 'EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'ITF', 'CODABAR', 'QR_CODE', 'DATA_MATRIX']
      .map((f) => Z.BarcodeFormat[f]).filter((f) => f !== undefined));
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    const reader = new Z.MultiFormatReader(); reader.setHints(hints);
    const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
    return (src, w, h) => {
      // 中間 40% 高的橫條、左右各留 5%（條碼通常橫放在綠框裡）
      const sx = Math.round(w * 0.05), sy = Math.round(h * 0.3), sw = Math.round(w * 0.9), sh = Math.round(h * 0.4);
      const k = Math.min(1, 1600 / sw);
      cv.width = Math.round(sw * k); cv.height = Math.round(sh * k);
      g.drawImage(src, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
      try {
        const bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(cv)));
        const r = reader.decode(bmp); reader.reset();
        return r && r.getText ? r.getText() : '';
      } catch (e) { try { reader.reset(); } catch (e2) { /* 沒關係 */ } return ''; }
    };
  }

  /** 照片讀條碼：照片很大，先縮到寬 2000 以內，依序試中間橫條、上半、下半、整張 */
  function photoDecode(img) {
    const W = img.naturalWidth, H = img.naturalHeight, k = Math.min(1, 2000 / Math.max(W, H));
    const c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const zx = zxDecoder();
    const t = zx(c, c.width, c.height);
    if (t) return t;
    const Z = window.ZXing;
    const hints = new Map(); hints.set(Z.DecodeHintType.TRY_HARDER, true);
    const reader = new Z.MultiFormatReader(); reader.setHints(hints);
    const parts = [[0, 0, 1, 0.55], [0, 0.45, 1, 0.55], [0, 0, 1, 1]];
    for (const p of parts) {
      const cc = document.createElement('canvas'); cc.width = Math.round(c.width * p[2]); cc.height = Math.round(c.height * p[3]);
      cc.getContext('2d').drawImage(c, c.width * p[0], c.height * p[1], cc.width, cc.height, 0, 0, cc.width, cc.height);
      try { const r = reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(cc)))); if (r) return r.getText(); } catch (e) { reader.reset(); }
    }
    return '';
  }

  /** onCode(code) 回傳 { ok, text, add }：結果直接寫在鏡頭視窗裡（不會被蓋住）。keep=true：掃到一台繼續開著 */
  async function openCamera(onCode, keep) {
    const el = X().el;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { X().toast('這個瀏覽器不能用鏡頭，請用掃描槍或手動輸入'); return; }
    const video = el('video', { class: 'sv-video', playsinline: true, muted: true, autoplay: true });
    video.muted = true; video.setAttribute('playsinline', ''); video.setAttribute('webkit-playsinline', '');
    const msg = el('p', { class: 'small sv-cammsg', 'aria-live': 'polite', text: '開啟鏡頭中…' });
    const act = el('div', { class: 'sv-camact' });
    const stop = el('button', { class: 'btn btn-primary', text: '關閉鏡頭' });
    // 備用：拍一張照片再讀條碼（iPhone 拍照的解析度比即時畫面高很多，最穩）
    const shot = el('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, 'aria-label': '拍照讀條碼' });
    const shotBtn = el('button', { class: 'btn btn-outline', text: '📸 改用拍照', onclick: () => shot.click() });
    shot.addEventListener('change', async () => {
      const f = shot.files[0]; shot.value = ''; if (!f) return;
      msg.textContent = '讀取照片中…'; msg.className = 'small sv-cammsg';
      try {
        await loadScript('lib/zxing.min.js');
        const img = await new Promise((ok, bad) => { const rd = new FileReader(); rd.onload = () => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => bad(new Error('不是圖片')); im.src = rd.result; }; rd.onerror = () => bad(new Error('讀檔失敗')); rd.readAsDataURL(f); });
        const code = photoDecode(img);
        if (code) { lastCode = ''; got(code); }
        else { msg.textContent = '這張照片讀不到條碼：靠近一點、讓條碼橫放在畫面中間、對焦清楚再拍一次'; msg.className = 'small sv-cammsg bad'; }
      } catch (e) { msg.textContent = '讀不了照片：' + e.message; msg.className = 'small sv-cammsg bad'; }
    });
    let stream = null, timer = 0, closed = false, lastCode = '', lastAt = 0, busy = false;
    const done = () => {
      if (closed) return;
      closed = true; clearInterval(timer); camStop = null;
      if (stream) stream.getTracks().forEach((t) => t.stop());
      closeModal();
    };
    stop.addEventListener('click', done);
    modal('掃條碼', [el('div', { class: 'sv-cambox' }, [video, el('span', { class: 'sv-aim' })]), msg, act, el('div', { class: 'mact' }, [shotBtn, shot, stop])]);
    camStop = done;   // 其他視窗蓋上來（例如掃到沒登記的序號要新增）時，鏡頭也要關掉
    const got = (raw) => {
      const code = cleanCode(raw);
      if (!code) return;
      const now = Date.now();
      if (code === lastCode && now - lastAt < 2500) return;   // 同一個條碼 2.5 秒內不重複
      lastCode = code; lastAt = now;
      const r = onCode(code) || { ok: true, text: '掃到：' + code };
      msg.textContent = r.text || ('掃到：' + code);
      msg.className = 'small sv-cammsg ' + (r.ok ? 'ok' : 'bad');
      act.textContent = '';
      if (r.add) {
        // 沒登記的序號：直接開「新增樣品」，序號已經填好
        act.appendChild(el('button', { class: 'btn btn-primary big', text: '＋ 新增這個序號 ' + code, onclick: () => { done(); sampleForm(null, { serial: code }); } }));
      }
      if (r.ok && !keep) setTimeout(done, 600);
    };
    try {
      // 要高解析度：iPhone 預設 640×480，條碼的線太細會解不出來
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (closed) { stream.getTracks().forEach((t) => t.stop()); return; }
      video.srcObject = stream;
      await video.play();
      try { const tr = stream.getVideoTracks()[0], cap = tr.getCapabilities ? tr.getCapabilities() : {};
        if (cap.focusMode && cap.focusMode.indexOf('continuous') >= 0) await tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (e) { /* 不支援自動對焦設定 */ }
      let decode;
      if ('BarcodeDetector' in window) {
        const det = new window.BarcodeDetector({ formats: ['code_128', 'code_39', 'code_93', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'codabar', 'qr_code', 'data_matrix'] });
        decode = async () => { const r = await det.detect(video); return r && r[0] ? r[0].rawValue : ''; };
      } else {
        msg.textContent = '載入掃描程式…（第一次約 330KB）';
        await loadScript('lib/zxing.min.js');
        if (closed) return;
        const zx = zxDecoder();
        decode = async () => zx(video, video.videoWidth, video.videoHeight);
      }
      msg.textContent = '把條碼放進綠框，離 15～25 公分，對焦清楚就會自動讀到';
      timer = setInterval(async () => {
        if (closed || busy || video.readyState < 2 || !video.videoWidth) return;
        busy = true;
        try { const c = await decode(); if (c) got(c); } catch (e) { /* 這一格沒掃到 */ }
        busy = false;
      }, 180);
    } catch (e) {
      msg.textContent = /Permission|NotAllowed/i.test(String(e && e.name || e)) ? '沒有鏡頭權限：請在瀏覽器允許使用相機（iPhone：設定 → Safari → 相機）' : '開不了鏡頭：' + (e.message || e);
      msg.className = 'small sv-cammsg bad';
    }
  }

  /* ---------- 管理（只有管理人看得到；後端也會再檢查一次） ---------- */

  function adminTab(body) {
    const el = X().el;
    const pending = S.loans.filter((l) => l.status === '申請中');
    const ext = S.loans.filter((l) => l.status === '借出中' && l.ext);
    const out = S.loans.filter((l) => l.status === '借出中').sort((a, b) => (a.due || '').localeCompare(b.due || ''));

    body.appendChild(el('div', { class: 'admin-act' }, [
      el('button', { class: 'btn btn-primary', text: '＋ 新增樣品', onclick: () => sampleForm(null) }),
      el('button', { class: 'btn btn-outline', text: '匯入樣品清單（Excel／CSV）', onclick: importForm }),
      el('button', { class: 'btn btn-outline', text: '匯出 Excel', onclick: exportXlsx })
    ]));

    // 待審核：同一次申請的多台放在一起，可以一次核准
    body.appendChild(el('div', { class: 'label', text: '待審核（' + pending.length + '）' }));
    if (!pending.length) body.appendChild(el('p', { class: 'muted small', text: '沒有待審核的申請' }));
    const groups = {};
    pending.forEach((l) => { (groups[l.group || l.id] = groups[l.group || l.id] || []).push(l); });
    Object.keys(groups).forEach((gk) => {
      const ls = groups[gk], f = ls[0];
      const reason = el('input', { maxlength: '300', placeholder: '拒絕原因（選填）', 'aria-label': '拒絕原因' });
      const all = async (action, data, okText) => {
        for (const l of ls) { try { await X().api(action, Object.assign({ id: l.id }, data)); } catch (e) { X().toast(l.model + '：' + e.message); } }
        X().toast(okText); load();
      };
      body.appendChild(el('div', { class: 'lrow' }, [
        el('div', { class: 'lrow-top' }, [el('b', { text: f.name }), el('span', { class: 'muted small', text: ls.length + ' 台・申請 ' + f.applied })]),
        el('ul', { class: 'mlist' }, ls.map((l) => el('li', { text: l.model + (l.serial ? '　序號 ' + l.serial : '　' + l.sid) }))),
        el('div', { class: 'small', text: '對象 ' + f.target + '｜應還 ' + f.due }),
        f.purpose ? el('div', { class: 'muted small', text: '用途：' + f.purpose }) : null,
        el('div', { class: 'cust-act' }, [
          el('button', { class: 'copy primary', text: ls.length > 1 ? '全部核准（' + ls.length + ' 台）' : '核准借出', onclick: () => all('samples.approve', {}, '已核准') }),
          reason,
          el('button', { class: 'copy', text: '拒絕', onclick: () => all('samples.reject', { note: reason.value }, '已拒絕') })
        ])
      ]));
    });

    if (ext.length) {
      body.appendChild(el('div', { class: 'label', text: '延期申請（' + ext.length + '）' }));
      ext.forEach((l) => {
        const p = l.ext.split('｜');
        body.appendChild(el('div', { class: 'lrow' }, [
          el('div', { class: 'lrow-top' }, [el('b', { text: l.model }), el('span', { class: 'muted small', text: l.name })]),
          el('div', { class: 'small', text: '應還 ' + l.due + ' → 想延到 ' + p[0] + (p[1] ? '｜' + p[1] : '') }),
          el('div', { class: 'cust-act' }, [
            el('button', { class: 'copy primary', text: '同意延期', onclick: () => change('samples.extend', { id: l.id, due: p[0] }, '已延期') }),
            el('button', { class: 'copy', text: '改日期…', onclick: () => extendForm(l, true) }),
            el('button', { class: 'copy', text: '不同意', onclick: () => change('samples.extend', { id: l.id, reject: true }, '已通知借用人') })
          ])
        ]));
      });
    }

    body.appendChild(el('div', { class: 'label', text: '借出中，依應還日排序（' + out.length + '）' }));
    if (!out.length) body.appendChild(el('p', { class: 'muted small', text: '沒有借出中的樣品' }));
    out.forEach((l) => {
      const s = byId(l.sid) || {};
      const cond = el('select', { 'aria-label': '歸還狀況' }, ['良好', '損壞', '缺件'].map((c) => el('option', { value: c, text: c })));
      const note = el('input', { maxlength: '300', placeholder: '備註（選填）', 'aria-label': '歸還備註' });
      body.appendChild(el('div', { class: 'lrow' + (l.overdue ? ' late' : '') }, [
        el('div', { class: 'lrow-top' }, [el('b', { text: l.model }), l.overdue ? tag('逾期', 'bad') : null]),
        el('div', { class: 'small', text: [l.name, l.target ? '對象 ' + l.target : '', '應還 ' + l.due, l.serial ? '序號 ' + l.serial : ''].filter(Boolean).join('｜') }),
        s.acc ? el('div', { class: 'small sv-acc', text: '配件：' + s.acc }) : null,
        el('div', { class: 'cust-act' }, [cond, note,
          el('button', { class: 'copy primary', text: '登記歸還', onclick: () => change('samples.return', { id: l.id, cond: cond.value, note: note.value }, '已登記歸還') }),
          el('button', { class: 'copy', text: '延期…', onclick: () => extendForm(l, true) })])
      ]));
    });
  }

  function sampleForm(s, pre) {
    const el = X().el;
    pre = pre || {};
    const f = {
      brand: el('input', { maxlength: '30', value: s ? s.brand : 'Shure' }),
      model: el('input', { maxlength: '60', value: s ? s.model : '', required: true }),
      serial: el('input', { maxlength: '60', value: s ? s.serial : (pre.serial || ''), placeholder: '可用掃描槍輸入' }),
      name: el('input', { maxlength: '200', value: s ? s.name : '' }),
      acc: el('input', { maxlength: '200', value: s ? s.acc || '' : '', placeholder: '例如：接收器、充電線、收納盒（歸還時會提醒核對）' }),
      loc: el('input', { maxlength: '60', value: s ? s.loc : '', placeholder: '例如：辦公室、測試空間' }),
      note: el('textarea', { maxlength: '300', rows: '2' }),
      status: el('select', {}, ['在庫', '維修中', '停用'].concat(s && (s.status === '申請中' || s.status === '借出中') ? [s.status] : [])
        .map((x) => el('option', { value: x, text: x })))
    };
    if (s) { f.note.value = s.note; f.status.value = s.status; }
    const msg = el('p', { class: 'warn small', role: 'alert' });
    const save = el('button', { class: 'btn btn-primary', text: '儲存' });
    save.addEventListener('click', async () => {
      msg.textContent = '';
      if (!f.model.value.trim()) { msg.textContent = '型號必填'; return; }
      save.disabled = true;
      try {
        const data = {}; Object.keys(f).forEach((k) => { data[k] = f[k].value; });
        if (s) data.id = s.id;
        const r = await X().api('samples.save', data);
        closeModal(); X().toast('已儲存 ' + r.id); load();
      } catch (e) { msg.textContent = e.message; save.disabled = false; }
    });
    modal(s ? '編輯 ' + s.id : '新增樣品', [
      field('品牌', f.brand), field('型號（必填）', f.model), field('序號', f.serial), field('名稱說明', f.name), field('配件', f.acc),
      field('存放位置', f.loc), field('狀態', f.status), field('備註', f.note), msg,
      el('div', { class: 'mact' }, [el('button', { class: 'btn btn-outline', text: '取消', onclick: closeModal }), save])
    ]);
  }

  /* ---------- 匯入樣品清單（Excel／CSV）：自動對欄位 → 預覽 → 匯入 ---------- */

  const IMP_FIELDS = [
    ['model', '型號（必填）', /型號|model|品名|產品/i], ['serial', '序號', /序號|serial|s\/?n\b|條碼|barcode/i], ['brand', '品牌', /品牌|brand/i],
    ['name', '名稱說明', /名稱|說明|描述|description/i], ['acc', '配件', /配件|附件|accessor/i], ['loc', '存放位置', /位置|存放|location|倉/i],
    ['status', '狀態', /狀態|status/i], ['note', '備註', /備註|note|remark/i], ['borrower', '目前借用人', /借用人|借出人|借用者|borrower|借給/i],
    ['target', '借用對象', /對象|客戶|用途對象|customer/i], ['out', '借出日', /借出日|借出時間|借用日|out/i], ['due', '應還日', /應還|預計歸還|歸還日|到期|due/i]
  ];

  async function importForm() {
    const el = X().el;
    const file = el('input', { type: 'file', accept: '.xlsx,.xls,.csv', 'aria-label': '選擇樣品清單檔案' });
    const area = el('div');
    const msg = el('p', { class: 'warn small', role: 'alert' });
    modal('匯入樣品清單', [
      el('p', { class: 'small', text: '選你現在的樣品清單（Excel 或 CSV）。系統會自動對欄位，你確認後再匯入。' }),
      el('p', { class: 'muted small', text: '同一個序號已經在系統裡的會略過（也可以選「更新」）。有「目前借用人」的會直接建成借出中，借用人名字跟帳號名字一樣的會自動對到那位同事。' }),
      file, msg, area,
      el('div', { class: 'mact' }, [el('button', { class: 'btn btn-outline', text: '關閉', onclick: closeModal })])
    ]);
    file.addEventListener('change', async () => {
      msg.textContent = ''; area.textContent = '';
      const f = file.files[0]; if (!f) return;
      if (f.size > 10 * 1024 * 1024) { msg.textContent = '檔案超過 10MB'; return; }
      try {
        await loadScript('lib/xlsx.full.min.js');
        const buf = await f.arrayBuffer();
        const wb = window.XLSX.read(buf, { type: 'array', cellDates: true });
        mapping(wb);
      } catch (e) { msg.textContent = '讀不了這個檔案：' + e.message; }
    });

    function mapping(wb) {
      area.textContent = '';
      const sheetSel = el('select', { 'aria-label': '工作表' }, wb.SheetNames.map((n) => el('option', { value: n, text: n })));
      area.appendChild(field('工作表', sheetSel));
      const inner = el('div'); area.appendChild(inner);
      const draw = () => {
        inner.textContent = '';
        const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[sheetSel.value], { header: 1, raw: false, dateNF: 'yyyy-mm-dd', defval: '' });
        // 表頭不一定在第一列：找前 10 列裡最像表頭的那列
        let hr = 0, best = -1;
        rows.slice(0, 10).forEach((r, i) => { const n = IMP_FIELDS.filter((F) => r.some((c) => F[2].test(String(c)))).length; if (n > best) { best = n; hr = i; } });
        const head = (rows[hr] || []).map((c) => String(c).trim());
        const data = rows.slice(hr + 1).filter((r) => r.some((c) => String(c).trim()));
        if (!head.length || !data.length) { inner.appendChild(el('p', { class: 'warn small', text: '這張工作表沒有資料' })); return; }
        const used = {};
        const sels = {};
        const grid = el('div', { class: 'sv-map' });
        IMP_FIELDS.forEach((F) => {
          let auto = head.findIndex((h, i) => !used[i] && F[2].test(h));
          if (F[0] === 'model') { const m = head.findIndex((h) => /型號|model/i.test(h)); if (m >= 0) auto = m; }
          if (auto >= 0) used[auto] = true;
          const sel = el('select', { 'aria-label': F[1] }, [el('option', { value: '-1', text: '（沒有）' })].concat(head.map((h, i) => el('option', { value: String(i), text: h || '第 ' + (i + 1) + ' 欄' }))));
          sel.value = String(auto);
          sel.addEventListener('change', preview);
          sels[F[0]] = sel;
          grid.appendChild(el('label', { class: 'small' }, [F[1], sel]));
        });
        inner.appendChild(el('div', { class: 'label', text: '欄位對應（自動對好了，不對可以改）' }));
        inner.appendChild(grid);
        const mode = el('select', { 'aria-label': '已存在的序號' }, [el('option', { value: 'skip', text: '略過（不動系統裡的資料）' }), el('option', { value: 'update', text: '用檔案內容更新' })]);
        inner.appendChild(field('序號已經在系統裡', mode));
        const pv = el('div'); inner.appendChild(pv);
        const go = el('button', { class: 'btn btn-primary big', text: '匯入' });
        inner.appendChild(el('div', { class: 'sendbar' }, [el('span', { class: 'sendbar-t', text: '' }), go]));
        let out = [];
        function preview() {
          const pick = (r, k) => { const i = Number(sels[k].value); return i >= 0 ? String(r[i] == null ? '' : r[i]).trim() : ''; };
          out = data.map((r) => { const o = {}; IMP_FIELDS.forEach((F) => { o[F[0]] = pick(r, F[0]); }); return o; }).filter((o) => o.model);
          const have = {}; S.samples.forEach((s) => { if (s.serial) have[s.serial.toUpperCase()] = true; });
          const dup = out.filter((o) => o.serial && have[o.serial.toUpperCase()]).length;
          const lent = out.filter((o) => o.borrower).length;
          pv.textContent = '';
          pv.appendChild(el('p', { class: 'small', text: '共 ' + out.length + ' 台；序號已在系統 ' + dup + ' 台（' + (mode.value === 'update' ? '會更新' : '會略過') + '）；有借用人 ' + lent + ' 台（建成借出中）' }));
          pv.appendChild(el('table', { class: 'oitems sv-pv' }, [
            el('thead', {}, [el('tr', {}, ['型號', '序號', '品牌', '配件', '借用人', '應還'].map((h) => el('th', { text: h })))]),
            el('tbody', {}, out.slice(0, 8).map((o) => el('tr', {}, [o.model, o.serial, o.brand || 'Shure', o.acc, o.borrower, o.due].map((v) => el('td', { text: v || '' })))))
          ]));
          if (out.length > 8) pv.appendChild(el('p', { class: 'muted small', text: '…只顯示前 8 台' }));
          go.textContent = '匯入 ' + out.length + ' 台';
          go.previousSibling.textContent = sheetSel.value + '・' + out.length + ' 台';
        }
        mode.addEventListener('change', preview);
        go.addEventListener('click', async () => {
          if (!out.length) { msg.textContent = '沒有型號欄的資料，請確認「型號」對到哪一欄'; return; }
          go.disabled = true;
          try {
            let tot = { added: 0, updated: 0, skipped: 0, lent: 0 };
            for (let i = 0; i < out.length; i += 500) {   // 一次送 500 台，太大的檔案分批
              const r = await X().api('samples.import', { rows: out.slice(i, i + 500), mode: mode.value });
              Object.keys(tot).forEach((k) => { tot[k] += r[k] || 0; });
            }
            closeModal();
            X().toast('匯入完成：新增 ' + tot.added + '、更新 ' + tot.updated + '、略過 ' + tot.skipped + '、借出中 ' + tot.lent);
            load();
          } catch (e) { msg.textContent = '匯入失敗：' + e.message; go.disabled = false; }
        });
        preview();
      };
      sheetSel.addEventListener('change', draw);
      draw();
    }
  }

  /* ---------- 匯出 Excel：樣品清單／借出中／全部紀錄 三張工作表 ---------- */

  async function exportXlsx() {
    try {
      await loadScript('lib/xlsx.full.min.js');
      const XL = window.XLSX, wb = XL.utils.book_new();
      const add = (name, head, rows, widths) => {
        const ws = XL.utils.aoa_to_sheet([head].concat(rows));
        ws['!cols'] = head.map((h, i) => ({ wch: (widths && widths[i]) || Math.max(8, String(h).length * 2 + 2) }));
        ws['!autofilter'] = { ref: XL.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: head.length - 1 } }) };
        XL.utils.book_append_sheet(wb, ws, name);
      };
      if (S.isManager) {
        const d = await X().api('samples.export');
        add('借出中', d.active.head, d.active.rows, [10, 16, 18, 10, 18, 12, 12, 8, 20]);
        add('樣品清單', d.samples.head, d.samples.rows, [10, 8, 16, 18, 24, 24, 12, 8, 24]);
        add('全部紀錄', d.head, d.rows);
      } else {
        // 一般同事：只匯出自己看得到的借出一覽
        add('借出中', ['借用人', '型號', '序號', '樣品編號', '應還日', '逾期'],
          S.loans.filter((l) => l.status === '借出中').map((l) => [l.name, l.model, l.serial, l.sid, l.due, l.overdue ? '逾期' : '']), [10, 16, 18, 10, 12, 6]);
      }
      XL.writeFile(wb, '樣品借還_' + S.today + '.xlsx');
    } catch (e) { X().toast('匯出失敗：' + e.message); }
  }

  /* ---------- 單台樣品：歷史紀錄 ---------- */

  async function openSample(s) {
    const el = X().el;
    const hist = el('div', { class: 'rows' }, [el('p', { class: 'muted small', text: '載入借用紀錄…' })]);
    modal(s.model + (s.serial ? '　' + s.serial : ''), [
      el('p', { class: 'small' }, [tag(s.status), document.createTextNode('　' + [s.id, s.brand, s.loc].filter(Boolean).join('｜'))]),
      s.name ? el('p', { class: 'small', text: s.name }) : null,
      s.acc ? el('p', { class: 'small', text: '配件：' + s.acc }) : null,
      s.note ? el('p', { class: 'muted small', text: '備註：' + s.note }) : null,
      el('div', { class: 'label', text: '借用紀錄（誰借過、還回來的狀況）' }), hist,
      el('div', { class: 'mact' }, [
        S.isManager ? el('button', { class: 'btn btn-outline', text: '編輯樣品', onclick: () => sampleForm(s) }) : null,
        el('button', { class: 'btn btn-primary', text: '關閉', onclick: closeModal })
      ])
    ]);
    try {
      const list = await X().api('samples.history', { sid: s.id });
      hist.textContent = '';
      if (!list.length) hist.appendChild(el('p', { class: 'muted small', text: '還沒有借用紀錄' }));
      list.forEach((l) => hist.appendChild(el('div', { class: 'row' + (l.cond && l.cond !== '良好' ? ' bad' : '') }, [
        el('span', { text: l.name + (l.target ? '｜' + l.target : '') }),
        el('span', { class: 'row-r', text: [l.status, l.out ? '借 ' + l.out : '', l.back ? '還 ' + l.back : '', l.cond].filter(Boolean).join('・') })
      ])));
    } catch (e) { hist.textContent = '讀取失敗：' + e.message; }
  }

  /* ---------- 小工具：表單欄位、彈出視窗 ---------- */

  let fid = 0;
  function field(label, input) {
    const el = X().el;
    const id = input.id || 'sf-' + (++fid);
    input.id = id;
    return el('div', { class: 'field' }, [el('label', { for: id, text: label }), input]);
  }

  function modal(title, kids) {
    const el = X().el;
    closeModal();
    const m = el('div', { id: 'sv-modal', class: 'drawer-bg', onclick: (e) => { if (e.target.id === 'sv-modal' && !m.querySelector('video')) closeModal(); } }, [
      el('div', { class: 'modal sv-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [el('h2', { text: title })].concat(kids))
    ]);
    X().applyBt(m, Object.assign({}, SHURE, (((X().site() || {}).card || {}).bt || {}).Shure || {}));
    m.classList.add('bt');
    document.body.appendChild(m);
    const first = m.querySelector('input,select,textarea,button');
    if (first) first.focus();
  }
  let camStop = null;
  function closeModal() {
    if (camStop) { const f = camStop; camStop = null; f(); return; }
    const m = document.getElementById('sv-modal'); if (m) m.remove();
  }

  window.GDSamples = {
    open(container) { box = container; tab = tab || 'list'; load(); },
    close() { closeModal(); const b = document.getElementById('sv-bar'); if (b) b.remove(); picked = {}; }
  };
})();
