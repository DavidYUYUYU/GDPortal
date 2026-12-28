/* GD 業務總入口 — 到貨入庫 v1.10.0
 * 到貨單清單 → 建到貨單（從訂貨單／匯入 Excel／手動）→ 點型號連續掃序號 → 完成入庫；可以匯出 Excel、寄信、查序號。
 * 掃序號不擋畫面：掃到就先顯示（灰色），背景一批一批送到後端，確認後變黑色；重複的變紅色。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  const S = () => window.GDScan;
  let box = null, L = null, B = null, cur = '', q = '';
  const queue = [];       // 還沒送出的序號 { serial, model }
  let flushT = 0, sending = false;
  const pend = {};        // serial key → 'wait' | 'dup:原因'

  const DEF = { on: true, dark: '#000000', nav: '#000000', accent: '#B2FF33', gray: '#F2F2F2', square: true };
  function btFor(brand) {
    const bt = ((X().site() || {}).card || {}).bt || {};
    const t = bt[brand] && bt[brand].on ? bt[brand] : (bt.Shure || {});
    return Object.assign({}, DEF, t);
  }
  const key = (s) => String(s || '').trim().toUpperCase().replace(/\s+/g, '');
  const STAG = { '進行中': 'info', '部分入庫': 'warn', '已完成': 'ok', '作廢': 'muted' };

  /* ---------- 清單 ---------- */

  async function openList() {
    B = null; cur = '';
    try { L = await X().api('recv.list'); } catch (e) { paint([header(), X().el('p', { class: 'warn', text: '載入失敗：' + e.message })]); return; }
    renderList();
  }
  function paint(kids) {
    box.textContent = '';
    box.classList.add('bt', 'sv-bt', 'rv');
    X().applyBt(box, btFor(B ? B.brand : 'Shure'));
    kids.forEach((k) => { if (k) box.appendChild(k); });
  }
  function header(back) {
    const el = X().el;
    return el('div', { class: 'sv-head' }, [
      el('button', { class: 'btn btn-outline', text: back ? '← 到貨單' : '← 首頁', onclick: () => { location.hash = back ? '#receiving' : ''; } }),
      el('h1', { text: back ? '到貨單 ' + back : '到貨入庫' }),
      el('button', { class: 'btn btn-ghost', text: '重新整理', onclick: () => (back ? openBatch(back) : openList()) })
    ]);
  }

  function renderList() {
    const el = X().el;
    const open = L.batches.filter((b) => b.status === '進行中' || b.status === '部分入庫');
    const find = el('input', { type: 'search', class: 'sv-q', placeholder: '查序號：哪天、哪張到貨單入庫的', 'aria-label': '查序號', enterkeyhint: 'search' });
    const findOut = el('div', { 'aria-live': 'polite' });
    const doFind = async () => {
      const v = S().cleanCode(find.value); if (!v) return;
      findOut.textContent = '';
      try {
        const r = await X().api('recv.find', { serial: v });
        if (!r.length) findOut.appendChild(el('p', { class: 'sv-hit miss', text: '找不到序號 ' + v + '（沒有在到貨入庫掃過）' }));
        r.forEach((x) => findOut.appendChild(el('div', { class: 'sv-hit ok' }, [el('b', { text: x.serial + '・' + x.model }),
          el('span', { class: 'small', text: x.at + ' 由 ' + x.by + ' 入庫｜' + x.brand + '｜' + (x.orders ? '訂貨單 ' + x.orders : '') }),
          el('a', { class: 'copy', href: '#receiving/' + x.id, text: '到貨單 ' + x.id })])));
      } catch (e) { findOut.appendChild(el('p', { class: 'warn small', text: e.message })); }
    };
    find.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doFind(); } });
    const listBox = el('div', { class: 'rv-list' });
    const draw = () => {
      listBox.textContent = '';
      const k = key(q);
      const rows = L.batches.filter((b) => !k || key([b.id, b.brand, b.name, b.note, b.orders.join(' ')].join(' ')).indexOf(k) >= 0);
      if (!rows.length) listBox.appendChild(el('p', { class: 'muted small', text: L.batches.length ? '找不到符合的到貨單' : '還沒有到貨單，按「＋ 新到貨單」開始。' }));
      rows.forEach((b) => {
        const pct = b.qty ? Math.min(100, Math.round(b.got / b.qty * 100)) : 0;
        const bar = el('span', { class: 'sl-bar-in ' + (b.got >= b.qty && b.qty ? 'ok' : '') }); bar.style.width = pct + '%';
        const c = el('a', { class: 'rv-card', href: '#receiving/' + b.id }, [
          el('div', { class: 'rv-card-hd' }, [el('b', { text: b.id }), el('span', { class: 'btext', text: b.brand || '—' }), el('span', { class: 'stag ' + (STAG[b.status] || ''), text: b.status })]),
          el('div', { class: 'rv-card-bd' }, [
            el('div', { class: 'rv-prog' }, [el('b', { text: b.got + ' / ' + b.qty }), el('span', { class: 'muted small', text: '台・' + b.lines + ' 個型號' + (b.cartons ? '・' + b.cartonsGot + ' / ' + b.cartons + ' 箱' : '') })]),
            el('div', { class: 'sl-bar' }, [bar]),
            el('div', { class: 'muted small', text: [b.at + ' ' + b.name, b.src, b.orders.length ? '訂貨單 ' + b.orders.join('、') : '', b.note].filter(Boolean).join('｜') })
          ])
        ]);
        X().applyBt(c, btFor(b.brand));
        listBox.appendChild(c);
      });
    };
    const qi = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋到貨單號、品牌、訂貨單號', value: q, 'aria-label': '搜尋到貨單' });
    let t; qi.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { q = qi.value; draw(); }, 150); });
    paint([header(),
      el('div', { class: 'sv-stats' }, [stat(open.length, '進行中'), stat(L.orders.filter((o) => !o.recv).length, '已下訂待到貨'), stat(L.batches.filter((b) => b.status === '已完成').length, '已完成')]),
      el('div', { class: 'panel sv-body' }, [
        L.canEdit ? el('button', { class: 'btn btn-primary rv-box', text: '＋ 新到貨單（出貨明細／訂貨單／Excel／手動）', onclick: newForm }) : null,
        L.canEdit ? el('div', { class: 'admin-act' }, [el('button', { class: 'copy', text: '📦 拍外箱標籤讀整張序號（照片，備用）', onclick: () => listBox_() })]) : null,
        el('div', { class: 'sv-qrow' }, [find, el('button', { class: 'btn btn-outline', text: '查', onclick: doFind })]), findOut,
        el('div', { class: 'label', text: '到貨單' }), qi, listBox
      ])]);
    draw();
  }
  /** 清單頁拍外箱：認出型號 → 加到進行中、有這個型號的到貨單；沒有就建一張新的 → 再確認序號 */
  async function listBox_() {
    const el = X().el;
    let im;
    try { im = await S().pickPhoto(); } catch (e) { X().toast('讀不了照片：' + e.message); return; }
    if (!im) return;
    const pm = el('p', { class: 'small', 'aria-live': 'polite', text: '讀取照片中…（會換幾個角度多讀幾次，大約 5～12 秒）' });
    modal('外箱標籤', [pm]);
    let list;
    try { list = await S().decodePhoto(im, (n, i, all) => { pm.textContent = '讀取照片中… 已讀到 ' + n + ' 個條碼（第 ' + i + '／' + all + ' 次）'; }); } catch (e) { closeModal(); X().toast('讀不了照片：' + e.message); return; }
    const c = S().classify(list, []);
    const model = c.models[0] || '';
    if (!c.serials.length) {
      modal('外箱標籤', [el('p', { class: 'warn small', text: '照片裡沒有讀到序號條碼。靠近一點、讓整張貼紙在畫面裡、對焦清楚再拍一次。' }),
        c.other.length ? el('p', { class: 'muted small', text: '讀到的其他條碼：' + c.other.join('、') }) : null,
        el('div', { class: 'mact' }, [el('button', { class: 'btn btn-outline', text: '關閉', onclick: closeModal }), el('button', { class: 'btn btn-primary', text: '重拍', onclick: () => { closeModal(); listBox_(); } })])]);
      return;
    }
    const mIn = el('input', { maxlength: '60', value: model, placeholder: '型號（照片沒讀到型號條碼時請填）' });
    const open = L.batches.filter((b) => b.status === '進行中' || b.status === '部分入庫');
    const sel = el('select', { 'aria-label': '加到哪張到貨單' }, [el('option', { value: '', text: '建一張新的到貨單' })].concat(open.map((b) => el('option', { value: b.id, text: b.id + '（' + (b.brand || '') + '・' + b.got + '/' + b.qty + '）' }))));
    const msg = el('p', { class: 'warn small', role: 'alert' });
    const go = el('button', { class: 'btn btn-primary big', text: '下一步：確認序號' });
    // 進行中的到貨單裡有這個型號：預設選它
    (async () => { for (const b of open) { try { const g = await X().api('recv.get', { id: b.id }, { silent: true }); if (g.lines.some((l) => key(l.model) === key(mIn.value))) { sel.value = b.id; break; } } catch (e) { /* 略過 */ } } })();
    go.addEventListener('click', async () => {
      const m = mIn.value.trim(); if (!m) { msg.textContent = '請填型號'; return; }
      go.disabled = true;
      try {
        let id = sel.value;
        if (!id) id = (await X().api('recv.create', { brand: 'Shure', src: '手動', note: '拍外箱建立', lines: [{ model: m, qty: c.serials.length }] })).id;
        else {
          const g = await X().api('recv.get', { id: id }, { silent: true });
          if (!g.lines.some((l) => key(l.model) === key(m))) await X().api('recv.line', { id: id, model: m, qty: c.serials.length });
        }
        closeModal(); cur = m;
        history.replaceState(null, '', '#receiving/' + id);
        await openBatch(id);
        boxPhoto(list);
      } catch (e) { msg.textContent = e.message; go.disabled = false; }
    });
    modal('外箱標籤', [
      el('div', { class: 'sv-hit ok' }, [el('b', { text: (model ? '型號 ' + model + '・' : '') + '讀到 ' + c.serials.length + ' 個序號' })]),
      field('型號', mIn), field('加到', sel), msg,
      el('div', { class: 'mact' }, [el('button', { class: 'btn btn-outline', text: '取消', onclick: closeModal }), go])
    ]);
  }

  function stat(n, label) { return X().el('div', { class: 'sv-stat' }, [X().el('b', { text: String(n) }), X().el('span', { text: label })]); }

  /* ---------- 新到貨單：從訂貨單／匯入 Excel／手動 ---------- */

  function newForm() {
    const el = X().el;
    let mode = 'ship';
    const brand = el('input', { maxlength: '30', value: 'Shure', list: 'rv-brands', 'aria-label': '品牌' });
    const brands = el('datalist', { id: 'rv-brands' }, [...new Set(['Shure'].concat(L.orders.map((o) => o.brand)))].map((b) => el('option', { value: b })));
    const note = el('input', { maxlength: '300', placeholder: '例如：第 2 批、海運、櫃號…' });
    const area = el('div');
    const msg = el('p', { class: 'warn small', role: 'alert' });
    const go = el('button', { class: 'btn btn-primary', text: '建立到貨單' });
    let lines = [], orders = [], src = '手動';
    const seg = el('div', { class: 'seg' });
    const tabs = [['ship', '出貨明細（箱號）'], ['order', '從訂貨單'], ['excel', '匯入 Excel'], ['manual', '手動']];
    let cartons = [];
    function drawSeg() {
      seg.textContent = '';
      tabs.forEach((t) => seg.appendChild(el('button', { type: 'button', class: mode === t[0] ? 'on' : '', 'aria-pressed': String(mode === t[0]), text: t[1], onclick: () => { mode = t[0]; lines = []; orders = []; drawSeg(); drawArea(); } })));
    }
    function drawArea() {
      area.textContent = ''; msg.textContent = '';
      cartons = [];
      if (mode === 'ship') shipPick(); else if (mode === 'order') orderPick(); else if (mode === 'excel') excelPick(); else manualPick();
    }
    // 從訂貨單：勾已下訂的訂貨單（可以多張合成一張到貨單；同型號會合併）
    function orderPick() {
      src = '訂貨單';
      if (!L.orders.length) { area.appendChild(el('p', { class: 'muted small', text: '目前沒有「已下訂」的訂貨單（或你不是那個品牌的 PM）。' })); return; }
      area.appendChild(el('p', { class: 'muted small', text: '勾這次到貨的訂貨單，數量用 PM 填的「下訂數量」（沒填就用申請數量），建好後還可以改。' }));
      const sel = {};
      L.orders.forEach((o) => {
        const cb = el('input', { type: 'checkbox', 'aria-label': '選 ' + o.id });
        cb.addEventListener('change', () => { sel[o.id] = cb.checked; sum(); if (cb.checked && o.brand) brand.value = o.brand; });
        area.appendChild(el('label', { class: 'rv-ord' + (o.recv ? ' used' : '') }, [cb, el('div', {}, [
          el('b', { text: o.id + '　' + o.brand }), el('span', { class: 'small', text: '　' + o.name + (o.cust ? '｜' + o.cust : '') + (o.eta ? '｜預計到台 ' + o.eta : '') }),
          o.recv ? el('span', { class: 'stag warn', text: '已在到貨單 ' + o.recv }) : null,
          el('div', { class: 'muted small', text: o.items.map((i) => i.model + ' ×' + i.qty).join('、') })])]));
      });
      const s = el('p', { class: 'small' }); area.appendChild(s);
      function sum() {
        orders = L.orders.filter((o) => sel[o.id]);
        const m = {};
        orders.forEach((o) => o.items.forEach((i) => { const k = key(i.model); m[k] = m[k] || { model: i.model, name: i.name, qty: 0 }; m[k].qty += i.qty; }));
        lines = Object.keys(m).map((k) => m[k]);
        s.textContent = orders.length ? '共 ' + orders.length + ' 張訂貨單、' + lines.length + ' 個型號、' + lines.reduce((t, x) => t + x.qty, 0) + ' 台' : '';
      }
    }
    // 原廠出貨明細（Packing List）：每一箱有 Carton ID（外箱 (00) 條碼）；到貨時掃箱號一次確認整箱
    function shipPick() {
      src = '出貨明細';
      const file = el('input', { type: 'file', accept: '.xlsx,.xls,.csv', 'aria-label': '選出貨明細 Excel' });
      const pv = el('div', { class: 'rv-shippv' });
      area.appendChild(el('p', { class: 'muted small', text: '要有「Carton ID」「Material」「Qty」三欄（Pallet ID、Sales Order、Customer Reference、Material Description 有的話也會讀）。同一箱只寫在第一列、下面空白的，會自動當成同一箱。' }));
      area.appendChild(file); area.appendChild(pv);
      file.addEventListener('change', async () => {
        pv.textContent = ''; lines = []; cartons = [];
        const f = file.files[0]; if (!f) return;
        try {
          await S().loadScript('lib/xlsx.full.min.js');
          const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array' });
          const r = parsePacking(wb);
          if (r.err) { pv.appendChild(el('p', { class: 'warn small', text: r.err })); return; }
          cartons = r.rows;
          const agg = {}, order = [];
          r.rows.forEach((x) => { const k = key(x.model); if (!agg[k]) { agg[k] = { model: x.model, name: x.name, qty: 0, boxes: {} }; order.push(k); } agg[k].qty += x.qty; agg[k].boxes[x.carton] = 1; });
          lines = order.map((k) => ({ model: agg[k].model, name: agg[k].name, qty: agg[k].qty }));
          const boxes = {}; r.rows.forEach((x) => { (boxes[x.carton] = boxes[x.carton] || []).push(x); });
          const ids = Object.keys(boxes), pallets = [...new Set(r.rows.map((x) => x.pallet).filter(Boolean))];
          const pcs = r.rows.reduce((t, x) => t + x.qty, 0);
          const mixed = ids.filter((c) => boxes[c].length > 1);
          if (r.note && !note.value) note.value = r.note;
          pv.appendChild(el('div', { class: 'rv-ship-stats' }, [stat(pallets.length, '棧板'), stat(ids.length, '箱'), stat(lines.length, '型號'), stat(pcs, '支')]));
          // 跟明細下方的 Total Carton 對一下（有的話）
          if (Object.keys(r.totals).length) {
            const bad = Object.keys(r.totals).filter((p) => ids.filter((c) => boxes[c][0].pallet === p).length !== r.totals[p]);
            pv.appendChild(el('p', { class: 'small ' + (bad.length ? 'warn' : 'rv-okline'), text: bad.length ? '⚠ 棧板 ' + bad.join('、') + ' 的箱數跟明細下方的 Total Carton 對不起來，請檢查檔案' : '✓ 每個棧板的箱數都跟明細下方的 Total Carton 一樣（' + Object.keys(r.totals).map((p) => '…' + p.slice(-5) + '：' + r.totals[p] + ' 箱').join('、') + '）' }));
          }
          if (mixed.length) pv.appendChild(el('p', { class: 'small rv-mixed', text: '混裝 ' + mixed.length + ' 箱：' + mixed.slice(0, 4).map((c) => '…' + c.slice(-6) + '（' + boxes[c].map((x) => x.model + ' ' + x.qty).join('、') + '）').join('；') + (mixed.length > 4 ? '…' : '') }));
          const refs = [...new Set(r.rows.map((x) => x.ref).filter(Boolean))];
          if (refs.length) pv.appendChild(el('p', { class: 'muted small', text: '採購單號（Customer Reference）：' + refs.join('、') }));
          pv.appendChild(el('div', { class: 'rv-ship-tbl' }, [el('table', { class: 'oitems' }, [el('thead', {}, [el('tr', {}, ['型號', '品名', '箱數', '數量'].map((h) => el('th', { text: h })))]),
            el('tbody', {}, order.map((k) => el('tr', {}, [agg[k].model, agg[k].name, String(Object.keys(agg[k].boxes).length), String(agg[k].qty)].map((v) => el('td', { text: v })))))])]));
        } catch (e) { pv.appendChild(el('p', { class: 'warn small', text: '讀不了這個檔案：' + e.message })); }
      });
    }
    // 匯入 Excel：型號、品名、數量（廠商出貨明細、你的訂貨單都可以）
    function excelPick() {
      src = '匯入';
      const file = el('input', { type: 'file', accept: '.xlsx,.xls,.csv', 'aria-label': '選 Excel' });
      const pv = el('div');
      area.appendChild(el('p', { class: 'muted small', text: '要有「型號」和「數量」兩欄（品名選填）；表頭不在第一列也找得到。不用序號的（線材、配件）可以有一欄「不用序號」填 Y。' }));
      area.appendChild(file); area.appendChild(pv);
      file.addEventListener('change', async () => {
        pv.textContent = ''; const f = file.files[0]; if (!f) return;
        try {
          await S().loadScript('lib/xlsx.full.min.js');
          const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array' });
          const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
          const F = { model: /型號|model|品號|料號|part/i, name: /品名|名稱|說明|description/i, qty: /數量|qty|quantity|到貨|出貨/i, noSn: /不用序號|無序號|no.?s\/?n/i };
          let hr = -1;
          for (let i = 0; i < Math.min(10, rows.length) && hr < 0; i++) if (rows[i].some((c) => F.model.test(String(c))) && rows[i].some((c) => F.qty.test(String(c)) && !F.noSn.test(String(c)))) hr = i;
          if (hr < 0) { pv.appendChild(el('p', { class: 'warn small', text: '找不到「型號」和「數量」的表頭，請確認 Excel 第一個工作表。' })); return; }
          const head = rows[hr].map((c) => String(c).trim());
          const col = (re, not) => head.findIndex((h, i) => re.test(h) && i !== not);
          // 型號優先找「型號／Model」，找不到才用品號、料號
          let cm = head.findIndex((h) => /型號|model/i.test(h)); if (cm < 0) cm = col(F.model);
          const cn = col(F.name, cm), cs = col(F.noSn), cq = head.findIndex((h, i) => F.qty.test(h) && i !== cs);
          lines = rows.slice(hr + 1).map((r) => ({ model: String(r[cm] || '').trim(), name: cn >= 0 ? String(r[cn] || '').trim() : '',
            qty: Math.round(Number(String(r[cq] || '').replace(/,/g, '')) || 0), noSn: cs >= 0 && /^(y|yes|是|v|1|✓)$/i.test(String(r[cs]).trim()) })).filter((x) => x.model && x.qty > 0);
          pv.appendChild(el('p', { class: 'small', text: '讀到 ' + lines.length + ' 個型號、' + lines.reduce((t, x) => t + x.qty, 0) + ' 台（欄位：' + [head[cm], cn >= 0 ? head[cn] : '', head[cq]].filter(Boolean).join('、') + '）' }));
          pv.appendChild(el('table', { class: 'oitems' }, [el('thead', {}, [el('tr', {}, ['型號', '品名', '數量', '序號'].map((h) => el('th', { text: h })))]),
            el('tbody', {}, lines.slice(0, 10).map((x) => el('tr', {}, [x.model, x.name, String(x.qty), x.noSn ? '不用' : '要掃'].map((v) => el('td', { text: v })))))]));
          if (lines.length > 10) pv.appendChild(el('p', { class: 'muted small', text: '…只顯示前 10 個' }));
        } catch (e) { pv.appendChild(el('p', { class: 'warn small', text: '讀不了這個檔案：' + e.message })); }
      });
    }
    // 手動：一行一個型號
    function manualPick() {
      src = '手動';
      const tb = el('div', { class: 'rv-man' });
      area.appendChild(tb);
      const add = () => {
        const r = { model: el('input', { placeholder: '型號', maxlength: '60', 'aria-label': '型號' }), name: el('input', { placeholder: '品名（選填）', maxlength: '120', 'aria-label': '品名' }),
          qty: el('input', { type: 'number', min: '1', value: '1', 'aria-label': '數量' }), noSn: el('input', { type: 'checkbox', 'aria-label': '不用序號' }) };
        tb.appendChild(el('div', { class: 'rv-man-row' }, [r.model, r.name, r.qty, el('label', { class: 'ck small' }, [r.noSn, '不用序號'])]));
        rowsM.push(r);
        r.model.focus();
      };
      const rowsM = [];
      area.appendChild(el('button', { type: 'button', class: 'btn btn-outline', text: '＋ 再加一個型號', onclick: add }));
      add();
      lines = null;
      go.onclickPrep = () => { lines = rowsM.map((r) => ({ model: r.model.value.trim(), name: r.name.value.trim(), qty: Math.round(Number(r.qty.value) || 0), noSn: r.noSn.checked })).filter((x) => x.model); };
    }
    go.addEventListener('click', async () => {
      msg.textContent = '';
      if (mode === 'manual' && go.onclickPrep) go.onclickPrep();
      if (!lines || !lines.length) { msg.textContent = mode === 'order' ? '請勾至少一張訂貨單' : mode === 'ship' ? '請先選出貨明細 Excel' : '還沒有型號'; return; }
      go.disabled = true;
      try {
        const r = await X().api('recv.create', mode === 'ship'
          ? { brand: brand.value.trim(), note: note.value, cartons: cartons, src: src }
          : { brand: brand.value.trim(), note: note.value, lines: lines, orders: orders.map((o) => o.id), src: src });
        closeModal(); X().toast('已建立 ' + r.id); location.hash = '#receiving/' + r.id;
      } catch (e) { msg.textContent = e.message; go.disabled = false; }
    });
    modal('新到貨單', [seg, area, field('品牌', brand), brands, field('備註', note), msg,
      el('div', { class: 'mact' }, [el('button', { class: 'btn btn-outline', text: '取消', onclick: closeModal }), go])]);
    drawSeg(); drawArea();
  }

  /* ---------- 出貨明細（Packing List）解析 ---------- */

  /** 箱號／棧板號只留數字；GS1「(00)＋18 碼」拿掉前面的 00；Excel 存成數字掉了前面的 0 就補回 18 碼（跟後端 rCode_ 一樣） */
  function cCode(v) {
    let t = String(v === null || v === undefined ? '' : v).replace(/\D/g, '');
    if (t.length === 20 && t.indexOf('00') === 0) t = t.slice(2);
    if (t.length > 0 && t.length < 18) t = t.padStart(18, '0');
    return t.slice(0, 24);
  }

  /** 找有 Carton ID＋Material＋Qty 的表頭；中間重複的表頭（換頁）跳過；遇到 GW／Total Carton 那段就改讀每個棧板的箱數 */
  function parsePacking(wb) {
    const XL = window.XLSX;
    const F = { pallet: /^pallet\s*(id|no\.?)?$/i, carton: /^carton\s*(id|no\.?)?$|^sscc$/i, so: /^sales\s*order/i, ref: /^customer\s*ref/i,
      model: /^(material|part\s*(no|number)?|model|item)$/i, name: /description/i, qty: /^(qty|quantity|pcs)$/i, total: /^total\s*carton/i };
    for (const sn of wb.SheetNames) {
      const rows = XL.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: false, defval: '' });
      const isHead = (r) => r.some((c) => F.carton.test(String(c).trim())) && r.some((c) => F.model.test(String(c).trim())) && r.some((c) => F.qty.test(String(c).trim()));
      const h0 = rows.findIndex(isHead);
      if (h0 < 0) continue;
      const col = (r, re) => r.findIndex((c) => re.test(String(c).trim()));
      let C = null;
      const setHead = (r) => { C = { pallet: col(r, F.pallet), carton: col(r, F.carton), so: col(r, F.so), ref: col(r, F.ref), model: col(r, F.model), name: col(r, F.name), qty: col(r, F.qty) }; };
      setHead(rows[h0]);
      // 表頭上面的說明（Carrier、Shipment number）當備註
      const top = rows.slice(0, h0).map((r) => r.filter(Boolean).join(' ')).join(' ');
      const shp = (top.match(/shipment\s*number\s*[:：]?\s*(\d{5,})/i) || [])[1], car = (top.match(/carrier\s*[:：]\s*([^\n]+?)(?=\s*shure|\s*$)/i) || [])[1];
      const out = [], totals = {};
      let pal = '', box = '', so = '', ref = '', tot = null;
      for (let i = h0 + 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r.some((c) => String(c).trim())) continue;
        if (isHead(r)) { setHead(r); tot = null; continue; }
        // 另一段表頭（重量材積：Pallet ID、GW、Total Carton…）
        if (col(r, F.pallet) >= 0 && col(r, F.model) < 0) { tot = col(r, F.total); continue; }
        if (tot !== null) { const pid = cCode(r[0]); if (pid && tot >= 0 && Number(r[tot])) totals[pid] = Number(r[tot]); continue; }
        if (/^summary/i.test(String(r[0]).trim())) break;
        const g = (k) => (C[k] >= 0 ? String(r[C[k]] || '').trim() : '');
        if (g('pallet')) pal = cCode(g('pallet'));
        if (g('carton')) box = cCode(g('carton'));
        if (g('so')) so = g('so');
        if (g('ref')) ref = g('ref');
        const model = g('model'), qty = Math.round(Number(g('qty').replace(/,/g, '')) || 0);
        if (!model || !qty || !box) continue;
        out.push({ pallet: pal, carton: box, so: so, ref: ref, model: model, name: g('name'), qty: qty });
      }
      if (!out.length) return { err: '「' + sn + '」找到表頭，但下面沒有讀到任何一箱' };
      return { rows: out, totals: totals, note: [shp ? 'Shipment ' + shp : '', car ? car.trim() : ''].filter(Boolean).join('｜') };
    }
    return { err: '找不到「Carton ID」「Material」「Qty」這三欄的表頭。請確認是原廠的出貨明細（Packing List）' };
  }

  /* ---------- 到貨單：點型號 → 連續掃序號 ---------- */

  async function openBatch(id) {
    try { B = await X().api('recv.get', { id: id }); } catch (e) { paint([header(id), X().el('p', { class: 'warn', text: '載入失敗：' + e.message })]); return; }
    if (!cur || !B.lines.some((l) => l.model === cur)) { const n = B.lines.find((l) => !l.noSn && l.got < l.qty) || B.lines[0]; cur = n ? n.model : ''; }
    renderBatch();
  }
  const editable = () => B && (B.status === '進行中' || B.status === '部分入庫') && (!L || L.canEdit !== false);

  function renderBatch() {
    const el = X().el;
    const ed = editable();
    const head = el('div', { class: 'ocard bt rv-head' }, [
      el('div', { class: 'ocard-hd' }, [el('b', { text: B.id }), el('span', { class: 'btext', text: B.brand || '' }), el('span', { class: 'stag ' + (STAG[B.status] || ''), text: B.status })]),
      el('div', { class: 'rv-head-bd' }, [
        el('div', { class: 'rv-prog big' }, [el('b', { id: 'rv-tot', text: B.got + ' / ' + B.qty }), el('span', { class: 'muted small', text: '台已入庫' })]),
        el('div', { class: 'muted small', text: [B.at + ' ' + B.name + ' 建立', B.src, B.orders.length ? '訂貨單 ' + B.orders.join('、') : '', B.done ? B.done + ' ' + B.doneBy + ' 完成' : '', B.note].filter(Boolean).join('｜') })
      ])
    ]);
    X().applyBt(head, btFor(B.brand));
    const linesBox = el('div', { class: 'rv-lines' });
    B.lines.forEach((l) => {
      const pct = l.qty ? Math.min(100, Math.round(l.got / l.qty * 100)) : (l.got ? 100 : 0);
      const bar = el('span', { class: 'sl-bar-in ' + (l.got >= l.qty && l.qty ? 'ok' : '') }); bar.style.width = pct + '%';
      linesBox.appendChild(el('button', { type: 'button', class: 'rv-line' + (l.model === cur ? ' on' : '') + (l.got >= l.qty && l.qty ? ' full' : ''), 'aria-pressed': String(l.model === cur),
        onclick: () => { cur = l.model; renderBatch(); } }, [
        el('span', { class: 'rv-line-m' }, [el('b', { text: l.model }), el('span', { class: 'muted small', text: (l.name || '') + (l.noSn ? '　（不用序號）' : '') })]),
        el('span', { class: 'sl-bar rv-line-bar' }, [bar]),
        el('span', { class: 'rv-line-n' + (l.got > l.qty ? ' over' : ''), text: l.got + ' / ' + l.qty + (B.cartons && B.cartons.length && l.sn ? '（序號 ' + l.sn + '）' : '') })
      ]));
    });
    // 主要用即時掃條碼（掃描槍或鏡頭）；拍外箱標籤讀整張序號放到下面當備用；不能掃時寫原因
    const boxBtn = ed ? null
      : el('p', { class: 'sv-hit', text: B.status === '作廢' ? '這張到貨單已作廢，不能再掃。' : B.status === '已完成' ? '這張到貨單已完成，不能再掃。要補掃請建新的到貨單。' : '你的帳號只能看，不能掃。' });
    const hasC = B.cartons && B.cartons.length;
    const kids = [header(B.id), head, el('div', { class: 'panel sv-body' }, [
      hasC ? cartonPanel() : boxBtn,
      el('div', { class: 'label', text: hasC ? '型號（實到＝掃到的箱子；要補掃序號再點型號）' : '型號（點一個，用掃描槍或鏡頭一台一台掃）' }), linesBox,
      ed ? el('div', { class: 'admin-act' }, [el('button', { class: 'btn btn-outline btn-sm', text: '＋ 加型號', onclick: () => lineForm(null) })]) : null,
      scanPanel(),
      ed ? el('div', { class: 'admin-act' }, [el('button', { class: 'copy', text: '📦 拍外箱標籤讀整張序號（照片，備用）', onclick: () => boxPhoto() })]) : null
    ])];
    kids.push(el('div', { class: 'sendbar rv-bar' }, [
      el('span', { class: 'sendbar-t', text: '已入庫 ' + B.got + ' / ' + B.qty + ' 台' }),
      el('button', { class: 'btn btn-ghost', text: '匯出 Excel', onclick: () => exportXlsx(false) }),
      el('button', { class: 'btn btn-ghost', text: '寄信', onclick: mailForm }),
      ed ? el('button', { class: 'btn btn-primary big', text: '完成入庫', onclick: finishForm }) : null
    ]));
    if (ed) kids.push(el('div', { class: 'rv-more' }, [el('button', { class: 'copy', text: '作廢這張到貨單', onclick: voidForm })]));
    paint(kids);
    const inp = box.querySelector('.rv-scan'); if (inp) inp.focus();
  }

  /* ---------- 掃箱號（出貨明細建的到貨單） ---------- */

  const cq = [];          // 待送出的掃描（照順序一筆一筆送）
  let cBusy = false, cLast = [], cPanel = null;
  function cStats() {
    const got = B.cartons.filter((c) => c.st).length;
    const pcs = B.cartons.reduce((t, c) => t + c.items.reduce((a, x) => a + x.qty, 0), 0);
    const gp = B.cartons.reduce((t, c) => t + (c.st ? c.items.reduce((a, x) => a + (x.got || 0), 0) : 0), 0);
    return { got: got, all: B.cartons.length, pcs: pcs, gp: gp };
  }
  function cartonPanel() {
    const el = X().el, ed = editable();
    const wrap = el('div', { class: 'rv-cbox' });
    cPanel = wrap;
    const st = cStats();
    const pct = st.all ? Math.round(st.got / st.all * 100) : 0;
    const bar = el('span', { class: 'sl-bar-in ' + (st.got >= st.all ? 'ok' : '') }); bar.style.width = pct + '%';
    wrap.appendChild(el('div', { class: 'rv-c-hd' }, [el('b', { class: 'rv-c-n', text: st.got + ' / ' + st.all + ' 箱' }), el('span', { class: 'small', text: st.gp + ' / ' + st.pcs + ' 支' })]));
    wrap.appendChild(el('div', { class: 'sl-bar rv-c-bar' }, [bar]));
    const msg = el('div', { class: 'rv-msg', 'aria-live': 'polite', 'aria-atomic': 'true' });
    if (ed) {
      wrap.appendChild(el('button', { class: 'btn btn-primary rv-box', text: '📷 用鏡頭掃箱號（對準就自動讀）', onclick: () => S().openCamera(onCarton, true, { noPhoto: true, title: '掃箱號' }) }));
      const inp = el('input', { type: 'search', class: 'sv-q sv-scan rv-scan rv-cscan', placeholder: '掃描槍掃箱號或棧板號，或輸入後按 Enter', 'aria-label': '掃箱號', autocomplete: 'off', inputmode: 'numeric', enterkeyhint: 'go' });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const v = inp.value; inp.value = ''; const r = onCarton(v); showMsg(cPanel && cPanel._msg ? cPanel._msg : msg, r); } });
      wrap.appendChild(inp);
    }
    wrap.appendChild(msg);
    wrap._msg = msg;
    if (cLast.length) wrap.appendChild(el('div', { class: 'rv-c-last' }, cLast.slice(0, 5).map((x) => el('div', { class: 'rv-c-li ' + (x.ok ? 'ok' : 'bad'), text: x.text }))));
    if (ed) {
      const lastOk = cLast.find((x) => x.ok && x.carton);
      wrap.appendChild(el('div', { class: 'rv-c-act' }, [
        lastOk ? el('button', { class: 'copy', text: '↩ 復原上一箱（…' + lastOk.carton.slice(-6) + '）', onclick: () => uncarton(lastOk.carton) }) : null]));
    }
    wrap.appendChild(el('details', { class: 'help' }, [el('summary', { text: '使用說明：掃箱號入庫' })].concat([
      '1. 對準外箱上「(00)」開頭的大條碼（箱號），嗶一聲就是那一箱到了；混裝箱會一次算進所有型號。',
      '2. 手機按「📷 用鏡頭掃箱號」：對準就自動讀，不用按拍照，一箱接一箱掃，不用關鏡頭；有掃描槍就直接掃進輸入框。鏡頭一直停在同一箱不會重複算。',
      '3. 掃到明細裡沒有的箱子會「嗶嗶」警告；同一箱掃第二次不會重複算。掃錯按「↩ 復原上一箱」。',
      '4. 掃到棧板號（1004… 開頭）會問要不要整板確認：整板沒拆、確定都在才按。',
      '5. 有破損或短少：展開棧板、點那一箱，選「破損」或「短少」並填實到數量。',
      '6. 掃完按「匯出 Excel」：到貨摘要、箱號明細、未到箱號三張表；「完成入庫」時沒掃到的箱子會列在短少裡。'
    ].map((t) => el('p', { class: 'small', text: t })))));
    // 依棧板列出每一箱（點一箱可以標破損／短少）
    const byP = {};
    B.cartons.forEach((c) => { (byP[c.pallet || '（沒有棧板號）'] = byP[c.pallet || '（沒有棧板號）'] || []).push(c); });
    Object.keys(byP).forEach((p) => {
      const list = byP[p], g = list.filter((c) => c.st).length;
      const d = el('details', { class: 'rv-pal' }, [el('summary', {}, [el('b', { text: '棧板 …' + p.slice(-6) }), el('span', { class: 'small ' + (g >= list.length ? 'rv-okline' : 'muted'), text: '　' + g + ' / ' + list.length + ' 箱' })])]);
      list.forEach((c) => {
        const cls = c.st === '已到' ? 'ok' : c.st ? 'bad' : '';
        d.appendChild(el('button', { type: 'button', class: 'rv-crow ' + cls, onclick: () => cartonForm(c) }, [
          el('span', { class: 'rv-crow-id', text: '…' + c.carton.slice(-6) }),
          el('span', { class: 'rv-crow-it', text: c.items.map((x) => x.model + ' ×' + x.qty).join('、') }),
          el('span', { class: 'rv-crow-st', text: c.st ? c.st + (c.st !== '已到' ? '（' + c.items.map((x) => x.got).join('/') + '）' : '') : '未到' })]));
      });
      wrap.appendChild(d);
    });
    return wrap;
  }
  function showMsg(msg, r) {
    if (!msg || !r) return;
    msg.className = 'rv-msg ' + (r.ok ? 'ok' : 'bad'); msg.textContent = r.text || '';
    // 掃描槍掃到棧板號：一樣給「整板確認」按鈕（要按才算）
    if (r.add) msg.appendChild(X().el('div', { class: 'rv-c-act' }, [X().el('button', { class: 'btn btn-primary', text: r.add.label, onclick: () => r.add.fn() })]));
  }
  function redrawCartons() {
    const old = cPanel;
    if (!old || !old.parentNode) return;
    const m = old._msg ? { t: old._msg.textContent, c: old._msg.className } : null;
    const openP = [...old.querySelectorAll('details.rv-pal')].map((d) => d.open);
    const n = cartonPanel();          // 會把 cPanel 換成新的
    old.parentNode.replaceChild(n, old);
    [...n.querySelectorAll('details.rv-pal')].forEach((d, i) => { if (openP[i]) d.open = true; });
    // 型號列表的數字也跟著更新
    document.querySelectorAll('.rv-line').forEach((btn) => {
      const mEl = btn.querySelector('.rv-line-m b'), nEl = btn.querySelector('.rv-line-n'); if (!mEl || !nEl) return;
      const l = B.lines.find((x) => x.model === mEl.textContent); if (!l) return;
      nEl.textContent = l.got + ' / ' + l.qty + (l.sn ? '（序號 ' + l.sn + '）' : '');
      const bar = btn.querySelector('.sl-bar-in'); if (bar) { bar.style.width = (l.qty ? Math.min(100, Math.round(l.got / l.qty * 100)) : 0) + '%'; bar.classList.toggle('ok', l.got >= l.qty && l.qty > 0); }
    });
    if (m) { n._msg.textContent = m.t; n._msg.className = m.c; }
    const tot = document.getElementById('rv-tot'); if (tot) { B.got = B.lines.reduce((t, l) => t + l.got, 0); tot.textContent = B.got + ' / ' + B.qty; }
    const ci = n.querySelector('.rv-cscan'); if (ci && !document.getElementById('rv-modal')) ci.focus();
  }
  /** 掃到一個碼：先用手上的明細判斷（馬上有反應），再排隊送到後端 */
  function onCarton(raw) {
    const code = cCode(raw);
    if (!code) return { ok: false, text: '' };
    if (!editable()) return { ok: false, text: '這張到貨單已經「' + B.status + '」，不能再掃' };
    const c = B.cartons.find((x) => x.carton === code);
    if (c) {
      if (c.st) { S().beep(false); return logC(false, '已經掃過：…' + code.slice(-6) + '（' + (c.at === '剛剛' || !c.at ? '剛剛掃的' : c.at + ' ' + (c.by || '')) + '）'); }
      c.st = '已到'; c.at = '剛剛'; c.items.forEach((x) => { x.got = x.qty; });
      B.lines.forEach((l) => { c.items.forEach((x) => { if (key(x.model) === key(l.model)) l.got += x.qty; }); });
      cq.push({ code: code }); cSend();
      S().beep(true);
      const st = cStats();
      const r = logC(true, '✓ 第 ' + st.got + ' / ' + st.all + ' 箱　…' + code.slice(-6) + '：' + c.items.map((x) => x.model + ' ×' + x.qty).join('、') + (st.got === st.all ? '　全部到齊！' : ''), code);
      redrawCartons();
      return r;
    }
    const pal = B.cartons.filter((x) => x.pallet === code);
    if (pal.length) {
      const pend = pal.filter((x) => !x.st);
      S().beep(!!pend.length);
      if (!pend.length) return logC(false, '這是棧板號 …' + code.slice(-6) + '，' + pal.length + ' 箱都已經到了');
      return { ok: false, text: '這是棧板號 …' + code.slice(-6) + '：共 ' + pal.length + ' 箱，還沒到 ' + pend.length + ' 箱（' + pend.reduce((t, x) => t + x.items.reduce((a, y) => a + y.qty, 0), 0) + ' 支）。整板沒拆、確定都在的話才按確認',
        add: { label: '整板 ' + pend.length + ' 箱全部確認到貨', fn: () => palletConfirm(code) } };
    }
    S().beep(false);
    return logC(false, '✗ 這箱不在這批明細裡：' + code + '（可能是別批的貨，先放旁邊）');
  }
  function logC(ok, text, carton) { const r = { ok: ok, text: text, carton: carton || '' }; cLast.unshift(r); cLast = cLast.slice(0, 20); if (!ok) redrawCartons(); return r; }
  async function cSend() {
    if (cBusy) return;
    cBusy = true;
    try {
      while (cq.length) {
        const j = cq[0];
        try {
          const r = await X().api('recv.carton', { id: B.id, code: j.code }, { silent: true });
          if (r.type === 'none') X().toast('後端找不到箱號 ' + j.code + '，請重新整理');
        } catch (e) {
          X().toast('箱號 …' + j.code.slice(-6) + ' 沒有存到：' + e.message);
          const c = B.cartons.find((x) => x.carton === j.code); if (c) { c.st = ''; c.items.forEach((x) => { x.got = 0; }); }
          await reloadB();
        }
        cq.shift();
      }
    } finally { cBusy = false; }
  }
  async function reloadB() { try { B = await X().api('recv.get', { id: B.id }, { silent: true }); redrawCartons(); } catch (e) { /* 下次再試 */ } }
  async function palletConfirm(code) {
    try {
      while (cBusy || cq.length) await new Promise((r) => setTimeout(r, 200));
      const r = await X().api('recv.carton', { id: B.id, code: code, confirm: true });
      logC(true, '✓ 棧板 …' + code.slice(-6) + ' 整板確認 ' + r.confirmed + ' 箱');
      S().beep(true);
      await reloadB();
    } catch (e) { X().toast(e.message); }
  }
  async function uncarton(code) {
    try {
      while (cBusy || cq.length) await new Promise((r) => setTimeout(r, 200));
      await X().api('recv.uncarton', { id: B.id, carton: code });
      cLast = cLast.filter((x) => x.carton !== code);
      X().toast('已把 …' + code.slice(-6) + ' 改回未到');
      await openBatch(B.id);
    } catch (e) { X().toast(e.message); }
  }
  /** 點一箱：看內容、標破損／短少（填實到數量）、改回未到 */
  function cartonForm(c) {
    const el = X().el, ed = editable();
    let st = c.st && c.st !== '已到' ? c.st : '已到';
    const btns = ['已到', '破損', '短少'].map((t) => {
      const b = el('button', { type: 'button', class: 'chip' + (st === t ? ' on' : ''), text: t, 'aria-pressed': String(st === t), disabled: !ed });
      b.addEventListener('click', () => { st = t; btns.forEach((x) => { const on = x.textContent === t; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); }); });
      return b;
    });
    const ins = c.items.map((x) => el('input', { type: 'number', min: '0', value: String(c.st ? x.got : x.qty), 'aria-label': x.model + ' 實到', disabled: !ed }));
    const note = el('input', { maxlength: '200', value: c.note || '', placeholder: '例：外箱壓破、少 2 支', disabled: !ed });
    const msg = el('p', { class: 'warn small', role: 'alert' });
    const go = el('button', { class: 'btn btn-primary', text: '儲存', disabled: !ed });
    go.addEventListener('click', async () => {
      try {
        await X().api('recv.cartonMark', { id: B.id, carton: c.carton, st: st, note: note.value, items: c.items.map((x, i) => ({ model: x.model, got: ins[i].value })) });
        closeModal(); await openBatch(B.id);
      } catch (e) { msg.textContent = e.message; }
    });
    modal('箱號 ' + c.carton, [
      el('p', { class: 'muted small', text: '棧板 ' + (c.pallet || '—') + (c.st ? '｜' + c.st + ' ' + (c.at || '') + ' ' + (c.by || '') : '｜還沒到') }),
      el('table', { class: 'oitems' }, [el('thead', {}, [el('tr', {}, ['型號', '應到', '實到', '採購單號'].map((h) => el('th', { text: h })))]),
        el('tbody', {}, c.items.map((x, i) => el('tr', {}, [el('td', { text: x.model }), el('td', { text: String(x.qty) }), el('td', {}, [ins[i]]), el('td', { text: x.ref || '' })])))]),
      field('狀態', el('div', { class: 'chips' }, btns)), field('備註', note), msg,
      el('div', { class: 'mact' }, [
        ed && c.st ? el('button', { class: 'btn btn-ghost', text: '改回未到', onclick: () => { closeModal(); uncarton(c.carton); } }) : null,
        el('button', { class: 'btn btn-outline', text: '取消', onclick: closeModal }), go])]);
  }

  function scanPanel() {
    const el = X().el;
    const l = B.lines.find((x) => x.model === cur);
    if (!l) return el('p', { class: 'muted small', text: '這張到貨單還沒有型號。' });
    const ed = editable();
    const wrap = el('div', { class: 'rv-scanbox' });
    wrap.appendChild(el('div', { class: 'rv-scan-hd' }, [el('b', { text: l.model }), el('span', { class: 'small', text: '　應到 ' + l.qty + '　已到 ' + l.got }),
      ed ? el('button', { class: 'copy', text: '改數量／品名', onclick: () => lineForm(l) }) : null]));
    if (l.noSn) {
      // 不用序號：直接填實到數量
      const n = el('input', { type: 'number', min: '0', value: String(l.got), 'aria-label': '實到數量', disabled: !ed });
      const save = el('button', { class: 'btn btn-primary', text: '儲存數量', disabled: !ed });
      save.addEventListener('click', async () => { try { await X().api('recv.line', { id: B.id, model: l.model, got: n.value }); X().toast('已儲存'); openBatch(B.id); } catch (e) { X().toast(e.message); } });
      wrap.appendChild(el('div', { class: 'sv-qrow' }, [n, el('button', { class: 'btn btn-outline', text: '＝ 應到 ' + l.qty, onclick: () => { n.value = String(l.qty); } }), save]));
      return wrap;
    }
    const msg = el('div', { class: 'rv-msg', 'aria-live': 'polite', 'aria-atomic': 'true' });
    const chips = el('div', { class: 'rv-chips' });
    const drawChips = () => {
      chips.textContent = '';
      const mine = queue.filter((x) => x.model === l.model).map((x) => x.serial);
      l.serials.concat(mine.filter((s) => l.serials.indexOf(s) < 0)).slice().reverse().forEach((sn) => {
        const p = pend[key(sn)];
        chips.appendChild(el('span', { class: 'rv-chip' + (p === 'wait' ? ' wait' : '') }, [sn,
          ed && p !== 'wait' ? el('button', { type: 'button', text: '✕', 'aria-label': '刪除 ' + sn, onclick: () => unscan(sn) }) : null]));
      });
      Object.keys(pend).filter((k) => /^dup:/.test(pend[k]) && pend[k].indexOf('|' + l.model + '|') >= 0).forEach((k) =>
        chips.appendChild(el('span', { class: 'rv-chip dup', text: pend[k].split('|')[2] + '：' + pend[k].split('|')[3] })));
    };
    const report = (ok, text) => { msg.className = 'rv-msg ' + (ok ? 'ok' : 'bad'); msg.textContent = text; };
    const onCode = (raw) => {
      const sn = S().cleanCode(raw);
      if (!sn) return { ok: false, text: '' };
      if (!ed) return { ok: false, text: '這張到貨單已經「' + B.status + '」，不能再掃' };
      const k = key(sn);
      const inB = B.lines.find((x) => x.serials.some((s) => key(s) === k)) || (queue.some((x) => key(x.serial) === k) ? l : null);
      if (inB) { S().beep(false); const t = '序號 ' + sn + ' 已經掃過了（' + inB.model + '）'; report(false, t); return { ok: false, text: t }; }
      queue.push({ serial: sn, model: l.model }); pend[k] = 'wait';
      const n = l.serials.length + queue.filter((x) => x.model === l.model).length;
      S().beep(true);
      const t = '＋ ' + l.model + '：' + sn + '（' + n + ' / ' + l.qty + '）' + (n === l.qty ? '　這個型號到齊了' : n > l.qty ? '　超過應到數量' : '');
      report(n <= l.qty, t);
      drawChips(); flushSoon();
      return { ok: true, text: t };
    };
    if (ed) {
      const inp = el('input', { type: 'search', class: 'sv-q sv-scan rv-scan', placeholder: '掃描槍掃序號（掃完自動下一台），或輸入後按 Enter', 'aria-label': '掃序號 ' + l.model, autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'go' });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); onCode(inp.value); inp.value = ''; } });
      const paste = el('button', { class: 'btn btn-outline', text: '貼上多筆', onclick: () => pasteForm(l, onCode) });
      wrap.appendChild(el('div', { class: 'sv-qrow' }, [inp, el('button', { class: 'btn btn-outline sv-cam', text: '📷', 'aria-label': '用鏡頭掃', onclick: () => S().openCamera(onCode, true, { noPhoto: true, title: '掃序號：' + l.model }) }), paste]));
    }
    wrap.appendChild(msg);
    wrap.appendChild(chips);
    drawChips();
    wrap._draw = drawChips;
    return wrap;
  }

  /** 加序號到某個型號的排隊（重複的略過）；回傳加了幾個 */
  function enqueue(model, list) {
    const all = {};
    B.lines.forEach((x) => x.serials.forEach((sn) => { all[key(sn)] = x.model; }));
    queue.forEach((x) => { all[key(x.serial)] = x.model; });
    let n = 0;
    list.forEach((sn) => { const k = key(sn); if (!k || all[k]) return; all[k] = model; queue.push({ serial: sn, model: model }); pend[k] = 'wait'; n++; });
    if (n) flushSoon();
    return n;
  }

  /** 拍外箱標籤：一張照片讀出型號條碼和所有序號條碼，確認後一次加入 */
  async function boxPhoto(given) {
    const el = X().el;
    let list = given;
    if (!list) {
      let im;
      try { im = await S().pickPhoto(); } catch (e) { X().toast('讀不了照片：' + e.message); return; }
      if (!im) return;
      const pm = el('p', { class: 'small', 'aria-live': 'polite', text: '讀取照片中…（會換幾個角度多讀幾次，大約 5～12 秒）' });
      modal('外箱標籤', [pm]);
      try { list = await S().decodePhoto(im, (n, i, all) => { pm.textContent = '讀取照片中… 已讀到 ' + n + ' 個條碼（第 ' + i + '／' + all + ' 次）'; }); } catch (e) { closeModal(); X().toast('讀不了照片：' + e.message); return; }
    }
    const models = B.lines.map((l) => l.model);
    const c = S().classify(list, models);
    const inB = c.models.filter((m) => models.indexOf(m) >= 0);
    const notIn = c.models.filter((m) => models.indexOf(m) < 0);
    let target = inB[0] || cur;
    const done = {};
    B.lines.forEach((x) => x.serials.forEach((sn) => { done[key(sn)] = x.model; }));
    queue.forEach((x) => { done[key(x.serial)] = x.model; });
    const checks = c.serials.map((sn) => { const cb = el('input', { type: 'checkbox', 'aria-label': '加入 ' + sn }); cb.checked = !done[key(sn)]; cb.disabled = !!done[key(sn)]; return [sn, cb]; });
    const sel = el('select', { 'aria-label': '加到哪個型號' }, models.map((m) => el('option', { value: m, text: m })));
    sel.value = target;
    const warn = [];
    if (!c.serials.length) warn.push('照片裡沒有讀到序號條碼。靠近一點、讓整張貼紙在畫面裡、對焦清楚再拍一次。');
    if (!inB.length && !notIn.length && c.serials.length) warn.push('沒讀到型號條碼，請確認要加到哪個型號。');
    if (inB.length > 1) warn.push('照片裡有好幾個型號（' + inB.join('、') + '），請一次拍一箱。');
    const go = el('button', { class: 'btn btn-primary big', text: '加入' });
    const upd = () => { const n = checks.filter((x) => x[1].checked && !x[1].disabled).length; go.textContent = '加入 ' + n + ' 個序號到 ' + sel.value; go.disabled = !n; };
    checks.forEach((x) => x[1].addEventListener('change', upd)); sel.addEventListener('change', upd);
    go.addEventListener('click', () => {
      const pick = checks.filter((x) => x[1].checked && !x[1].disabled).map((x) => x[0]);
      const n = enqueue(sel.value, pick);
      closeModal(); cur = sel.value; S().beep(true);
      X().toast('已加入 ' + n + ' 個序號到 ' + sel.value + '，背景送出中');
      renderBatch();
    });
    const addLine = notIn.length ? el('button', { class: 'copy primary', text: '＋ 把 ' + notIn[0] + ' 加到到貨單', onclick: async () => {
      try { await X().api('recv.line', { id: B.id, model: notIn[0], qty: c.serials.length }); closeModal(); cur = notIn[0]; await openBatch(B.id); boxPhoto(list); } catch (e) { X().toast(e.message); }
    } }) : null;
    modal('外箱標籤', [
      inB.length ? el('div', { class: 'sv-hit ok' }, [el('b', { text: '型號 ' + inB.join('、') }), el('span', { class: 'small', text: '讀到 ' + c.serials.length + ' 個序號' }),
        (() => { const l = B.lines.find((x) => x.model === inB[0]); return l ? el('span', { class: 'small', text: '｜這個型號應到 ' + l.qty + '、已到 ' + (l.serials.length + queue.filter((q2) => q2.model === l.model).length) }) : null; })()]) : null,
      c.serials.length ? el('p', { class: 'muted small', text: '跟貼紙上的數量（QTY）對一下；少讀到的可以再拍一張（讀過的會自動略過），或用掃描槍補掃。' }) : null,
      notIn.length ? el('div', { class: 'sv-hit miss' }, [el('b', { text: '這箱是 ' + notIn.join('、') + '，到貨單裡沒有這個型號' }), addLine]) : null,
      warn.length ? el('p', { class: 'warn small', text: warn.join(' ') }) : null,
      c.serials.length ? field('加到型號', sel) : null,
      el('div', { class: 'rv-boxlist' }, checks.map((x) => el('label', { class: 'ck' + (x[1].disabled ? ' muted' : '') }, [x[1], el('span', { class: 'rv-sn', text: x[0] }),
        x[1].disabled ? el('span', { class: 'small', text: '　已掃過（' + done[key(x[0])] + '）' }) : null]))),
      c.other.length ? el('p', { class: 'muted small', text: '其他條碼（不是序號，不會加入）：' + c.other.join('、') }) : null,
      el('div', { class: 'mact' }, [el('button', { class: 'btn btn-outline', text: '重拍', onclick: () => { closeModal(); boxPhoto(); } }), c.serials.length ? go : el('button', { class: 'btn btn-primary', text: '關閉', onclick: closeModal })])
    ]);
    if (c.serials.length) upd();
  }
  /** 送出排隊中的序號（0.6 秒內掃到的一起送；送的時候不擋畫面） */
  function flushSoon() { clearTimeout(flushT); flushT = setTimeout(flush, 600); }
  async function flush() {
    if (sending || !queue.length || !B) return;
    sending = true;
    const model = queue[0].model;
    const batch = queue.filter((x) => x.model === model).slice(0, 100);
    try {
      const r = await X().api('recv.scan', { id: B.id, model: model, serials: batch.map((x) => x.serial) }, { silent: true });
      const l = B.lines.find((x) => x.model === model);
      batch.forEach((x) => { const i = queue.indexOf(x); if (i >= 0) queue.splice(i, 1); delete pend[key(x.serial)]; });
      r.added.forEach((s) => { if (l && l.serials.indexOf(s) < 0) l.serials.push(s); });
      (r.dup || []).forEach((d) => { pend['dup' + key(d.serial)] = 'dup:|' + model + '|' + d.serial + '|已在 ' + d.id + '（' + d.model + '）'; });
      if (l) l.got = r.got;
      B.got = B.lines.reduce((t, x) => t + x.got, 0);
      if (r.dup && r.dup.length) { S().beep(false); X().toast(r.dup.length + ' 個序號已經入庫過，沒有加入'); }
    } catch (e) {
      X().toast('序號沒有送出：' + e.message + '（會再試一次）');
      sending = false; setTimeout(flush, 3000); return;
    }
    sending = false;
    refreshProgress();
    if (queue.length) flush();
  }
  function refreshProgress() {
    if (!B || !box) return;
    const t = box.querySelector('#rv-tot'); if (t) t.textContent = B.got + ' / ' + B.qty;
    const st = box.querySelector('.rv-bar .sendbar-t'); if (st) st.textContent = '已入庫 ' + B.got + ' / ' + B.qty + ' 台';
    box.querySelectorAll('.rv-line').forEach((b, i) => {
      const l = B.lines[i]; if (!l) return;
      const n = b.querySelector('.rv-line-n'); if (n) { n.textContent = l.got + ' / ' + l.qty; n.classList.toggle('over', l.got > l.qty); }
      const bar = b.querySelector('.sl-bar-in'); if (bar) { bar.style.width = (l.qty ? Math.min(100, Math.round(l.got / l.qty * 100)) : 0) + '%'; bar.classList.toggle('ok', l.got >= l.qty && l.qty > 0); }
      b.classList.toggle('full', l.got >= l.qty && l.qty > 0);
    });
    const sp = box.querySelector('.rv-scanbox'); if (sp && sp._draw) sp._draw();
    const hd = box.querySelector('.rv-scan-hd .small'); const l = B.lines.find((x) => x.model === cur);
    if (hd && l) hd.textContent = '　應到 ' + l.qty + '　已到 ' + l.got;
  }
  async function unscan(sn) {
    if (!confirm('刪除序號 ' + sn + '？')) return;
    try {
      await X().api('recv.unscan', { id: B.id, serial: sn }, { silent: true });
      B.lines.forEach((l) => { const i = l.serials.indexOf(sn); if (i >= 0) { l.serials.splice(i, 1); l.got = l.serials.length; } });
      B.got = B.lines.reduce((t, x) => t + x.got, 0); refreshProgress(); X().toast('已刪除 ' + sn);
    } catch (e) { X().toast(e.message); }
  }

  function pasteForm(l, onCode) {
    const el = X().el;
    const ta = el('textarea', { rows: '8', placeholder: '一行一個序號（可以從 Excel 整欄複製貼上）', 'aria-label': '序號' });
    const go = el('button', { class: 'btn btn-primary', text: '加入' });
    go.addEventListener('click', () => {
      const list = ta.value.split(/[\r\n,，;；\t]+/).map((x) => x.trim()).filter(Boolean);
      let ok = 0; list.forEach((x) => { const r = onCode(x); if (r && r.ok) ok++; });
      closeModal(); X().toast('加入 ' + ok + ' 個' + (list.length - ok ? '，' + (list.length - ok) + ' 個重複略過' : ''));
    });
    modal('貼上多筆序號：' + l.model, [field('序號', ta), el('div', { class: 'mact' }, [el('button', { class: 'btn btn-outline', text: '取消', onclick: closeModal }), go])]);
  }

  function lineForm(l) {
    const el = X().el;
    const f = { model: el('input', { maxlength: '60', value: l ? l.model : '', disabled: !!l }), name: el('input', { maxlength: '120', value: l ? l.name : '' }),
      qty: el('input', { type: 'number', min: '0', value: String(l ? l.qty : 1) }), noSn: el('input', { type: 'checkbox' }) };
    f.noSn.checked = !!(l && l.noSn);
    if (l && l.serials.length) f.noSn.disabled = true;
    const msg = el('p', { class: 'warn small', role: 'alert' });
    const go = el('button', { class: 'btn btn-primary', text: '儲存' });
    go.addEventListener('click', async () => {
      if (!f.model.value.trim()) { msg.textContent = '請填型號'; return; }
      try { await X().api('recv.line', { id: B.id, model: f.model.value.trim(), name: f.name.value, qty: f.qty.value, noSn: f.noSn.checked }); closeModal(); cur = f.model.value.trim(); openBatch(B.id); }
      catch (e) { msg.textContent = e.message; }
    });
    const del = l ? el('button', { class: 'btn btn-ghost', text: '刪除這個型號', onclick: async () => {
      if (!confirm('刪除 ' + l.model + '？')) return;
      try { await X().api('recv.line', { id: B.id, model: l.model, del: true }); closeModal(); cur = ''; openBatch(B.id); } catch (e) { msg.textContent = e.message; }
    } }) : null;
    modal(l ? '修改 ' + l.model : '加型號', [field('型號', f.model), field('品名', f.name), field('應到數量', f.qty), el('label', { class: 'ck' }, [f.noSn, '不用序號（線材、配件，只記數量）']), msg,
      el('div', { class: 'mact' }, [del, el('button', { class: 'btn btn-outline', text: '取消', onclick: closeModal }), go])]);
  }

  /* ---------- 完成入庫／作廢 ---------- */

  async function finishForm() {
    const el = X().el;
    if (queue.length) { X().toast('還有 ' + queue.length + ' 個序號在送出，等一下再按'); flush(); return; }
    const short = B.lines.filter((l) => l.got < l.qty), over = B.lines.filter((l) => l.got > l.qty);
    const upd = el('input', { type: 'checkbox' }); upd.checked = !short.length;
    const go = el('button', { class: 'btn btn-primary', text: short.length ? '先入庫已到的' : '完成入庫' });
    go.addEventListener('click', async () => {
      go.disabled = true;
      try {
        const r = await X().api('recv.finish', { id: B.id, updateOrders: B.orders.length ? upd.checked : false });
        closeModal();
        X().toast(r.status + (r.orderMsg ? '；' + r.orderMsg : ''));
        openBatch(B.id);
      } catch (e) { X().toast(e.message); go.disabled = false; }
    });
    modal('完成入庫 ' + B.id, [
      el('p', { class: 'small', text: '實到 ' + B.got + ' / 應到 ' + B.qty + ' 台' }),
      short.length ? el('div', { class: 'sv-hit miss' }, [el('b', { text: '短少' }), el('span', { class: 'small', text: short.map((l) => l.model + ' 少 ' + (l.qty - l.got)).join('、') })]) : el('div', { class: 'sv-hit ok' }, [el('b', { text: '全部到齊' })]),
      over.length ? el('div', { class: 'sv-hit' }, [el('b', { text: '多到' }), el('span', { class: 'small', text: over.map((l) => l.model + ' 多 ' + (l.got - l.qty)).join('、') })]) : null,
      short.length ? el('p', { class: 'muted small', text: '有短少會記成「部分入庫」，補到貨時打開這張單繼續掃，再按一次完成。' }) : null,
      B.orders.length ? el('label', { class: 'ck' }, [upd, '把訂貨單 ' + B.orders.join('、') + ' 改成「已到貨」並通知申請人' + (short.length ? '（有短少，建議補齊再改）' : '')]) : null,
      el('div', { class: 'mact' }, [el('button', { class: 'btn btn-outline', text: '取消', onclick: closeModal }), go])
    ]);
  }
  function voidForm() {
    const el = X().el;
    const why = el('input', { maxlength: '100', placeholder: '例如：建錯、重複' });
    const go = el('button', { class: 'btn btn-primary', text: '作廢' });
    go.addEventListener('click', async () => {
      try { await X().api('recv.void', { id: B.id, reason: why.value }); closeModal(); X().toast('已作廢，掃過的序號可以重新掃到別張'); openBatch(B.id); } catch (e) { X().toast(e.message); }
    });
    modal('作廢 ' + B.id, [el('p', { class: 'small', text: '已掃的 ' + B.got + ' 個序號會一起刪掉。' }), field('原因', why),
      el('div', { class: 'mact' }, [el('button', { class: 'btn btn-outline', text: '取消', onclick: closeModal }), go])]);
  }

  /* ---------- 匯出 Excel／寄信 ---------- */

  async function buildXlsx() {
    await S().loadScript('lib/xlsx.full.min.js');
    const XL = window.XLSX, wb = XL.utils.book_new();
    const add = (name, aoa, widths) => { const ws = XL.utils.aoa_to_sheet(aoa); ws['!cols'] = widths.map((w) => ({ wch: w })); XL.utils.book_append_sheet(wb, ws, name); };
    add('摘要', [['到貨單號', B.id], ['品牌', B.brand], ['狀態', B.status], ['建立', B.at + ' ' + B.name], ['來源', B.src], ['訂貨單', B.orders.join('、')],
      ['完成', B.done ? B.done + ' ' + B.doneBy : ''], ['實到／應到', B.got + ' / ' + B.qty], ['備註', B.note]], [12, 40]);
    if (!(B.cartons && B.cartons.length)) add('到貨明細', [['型號', '品名', '應到', '實到', '差異', '序號']].concat(B.lines.map((l) => [l.model, l.name, l.qty, l.got, l.got - l.qty || '', l.noSn ? '不用序號' : l.serials.length])), [18, 26, 8, 8, 8, 10]);
    if (B.cartons && B.cartons.length) {
      add('到貨摘要', [['型號', '品名', '應到', '實到', '差異', '箱數', '已到箱數']].concat(B.lines.map((l) => {
        const bx = B.cartons.filter((c) => c.items.some((x) => key(x.model) === key(l.model)));
        return [l.model, l.name, l.qty, l.got, l.got - l.qty || '', bx.length, bx.filter((c) => c.st).length];
      })), [20, 34, 8, 8, 8, 8, 10]);
      const crow = [];
      B.cartons.forEach((c) => c.items.forEach((x) => crow.push([c.pallet, c.carton, x.so, x.ref, x.model, x.name, x.qty, c.st ? x.got : '', c.st || '未到', c.at, c.by, c.note])));
      add('箱號明細', [['棧板號', '箱號', '銷售單號', '採購單號', '型號', '品名', '應到', '實到', '狀態', '掃描時間', '掃描人', '備註']].concat(crow), [20, 20, 12, 12, 18, 30, 6, 6, 8, 16, 10, 24]);
      const miss = []; B.cartons.filter((c) => !c.st).forEach((c) => c.items.forEach((x) => miss.push([c.pallet, c.carton, x.model, x.qty, x.ref])));
      add('未到箱號', [['棧板號', '箱號', '型號', '數量', '採購單號']].concat(miss.length ? miss : [['', '全部到齊', '', '', '']]), [20, 20, 18, 8, 12]);
    }
    if (B.serials.length || !(B.cartons && B.cartons.length)) add('序號清單', [['型號', '序號', '掃入時間', '掃入人']].concat(B.serials.length ? B.serials.map((s) => [s.model, s.serial, s.at, s.by]) :
      B.lines.reduce((a, l) => a.concat(l.serials.map((s) => [l.model, s, '', ''])), [])), [18, 22, 18, 10]);
    return { wb: wb, name: '到貨入庫_' + B.id + (B.brand ? '_' + B.brand.replace(/[^\w一-龥-]/g, '') : '') + '.xlsx' };
  }
  async function exportXlsx() {
    try { await refreshSerials(); const r = await buildXlsx(); window.XLSX.writeFile(r.wb, r.name); }
    catch (e) { X().toast('匯出失敗：' + e.message); }
  }
  async function refreshSerials() { if (queue.length) await flush(); const id = B.id; B = await X().api('recv.get', { id: id }, { silent: true }); }

  function mailForm() {
    const el = X().el;
    let recent = [];
    try { recent = JSON.parse(localStorage.getItem('gd_recv_mail') || '[]'); } catch (e) { recent = []; }
    const to = el('input', { type: 'email', multiple: true, maxlength: '600', placeholder: '多個用逗號分開，例如 boss@greendich.com, wh@greendich.com', value: recent.slice(0, 3).join(', ') });
    const chips = el('div', { class: 'chips' }, recent.map((m) => el('button', { type: 'button', class: 'chip', text: m, onclick: () => {
      const list = to.value.split(/[,，;；\s]+/).filter(Boolean); if (list.indexOf(m) < 0) list.push(m); to.value = list.join(', '); } })));
    const note = el('textarea', { rows: '3', maxlength: '500', placeholder: '想加的話（選填）' });
    const msg = el('p', { class: 'warn small', role: 'alert' });
    const go = el('button', { class: 'btn btn-primary', text: '寄出' });
    go.addEventListener('click', async () => {
      msg.textContent = '';
      const list = to.value.split(/[,，;；\s]+/).map((x) => x.trim()).filter(Boolean);
      if (!list.length) { msg.textContent = '請填收件人'; return; }
      go.disabled = true; go.textContent = '寄送中…';
      try {
        await refreshSerials();
        const r = await buildXlsx();
        const b64 = window.XLSX.write(r.wb, { bookType: 'xlsx', type: 'base64' });
        await X().api('recv.mail', { id: B.id, to: list, note: note.value, file: { name: r.name, b64: b64 } });
        try { localStorage.setItem('gd_recv_mail', JSON.stringify(list.concat(recent.filter((m) => list.indexOf(m) < 0)).slice(0, 8))); } catch (e) { /* 存不了就算了 */ }
        closeModal(); X().toast('已寄給 ' + list.join('、'));
      } catch (e) { msg.textContent = e.message; go.disabled = false; go.textContent = '寄出'; }
    });
    modal('寄到貨單 ' + B.id, [field('收件人', to), recent.length ? el('div', {}, [el('span', { class: 'muted small', text: '最近寄過：' }), chips]) : null, field('內容', note),
      el('p', { class: 'muted small', text: '附件是這張到貨單的 Excel（摘要、到貨明細、序號清單）。' }), msg,
      el('div', { class: 'mact' }, [el('button', { class: 'btn btn-outline', text: '取消', onclick: closeModal }), go])]);
  }

  /* ---------- 小工具 ---------- */

  let fid = 0;
  function field(label, input) {
    const el = X().el;
    input.id = input.id || 'rf-' + (++fid);
    return el('div', { class: 'field' }, [el('label', { for: input.id, text: label }), input]);
  }
  function modal(title, kids) {
    const el = X().el;
    closeModal();
    const m = el('div', { id: 'rv-modal', class: 'drawer-bg', onclick: (e) => { if (e.target.id === 'rv-modal') closeModal(); } }, [
      el('div', { class: 'modal sv-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [el('h2', { text: title })].concat(kids))
    ]);
    X().applyBt(m, btFor(B ? B.brand : 'Shure')); m.classList.add('bt');
    document.body.appendChild(m);
    const first = m.querySelector('input:not([disabled]),select,textarea'); if (first) first.focus();
  }
  function closeModal() { const m = document.getElementById('rv-modal'); if (m) m.remove(); }

  window.addEventListener('beforeunload', (e) => { if (queue.length) { e.preventDefault(); e.returnValue = ''; } });

  window.GDRecv = {
    open(container, id) { box = container; if (id) openBatch(decodeURIComponent(id)); else { if (!L) openList(); else openList(); } },
    close() { closeModal(); if (window.GDScan) window.GDScan.stop(); if (queue.length) flush(); }
  };
})();
