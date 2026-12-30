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
    loadFails();
    restoreQ();
    if (!cur || !B.lines.some((l) => l.model === cur)) { const n = B.lines.find((l) => !l.noSn && l.got < l.qty) || B.lines[0]; cur = n ? n.model : ''; }
    renderBatch();
  }
  const editable = () => B && (B.status === '進行中' || B.status === '部分入庫') && (!L || L.canEdit !== false);

  /** 用箱號的到貨單：一台一台掃序號的區塊收起來（一般不用）；有掃過序號、或上次打開過，就維持打開 */
  function snPart(hasC, kids) {
    if (!hasC) return kids;
    const el = X().el;
    let open = B.lines.some((l) => l.sn);
    try { if (localStorage.getItem('gd_recv_snopen') === '1') open = true; } catch (e) { /* 預設收起 */ }
    const d = el('details', { class: 'rv-snfold' }, [el('summary', { text: '要記序號？一台一台掃序號（一般不用，掃箱號就好）' })].concat(kids.filter(Boolean)));
    d.open = open;
    d.addEventListener('toggle', () => { try { localStorage.setItem('gd_recv_snopen', d.open ? '1' : '0'); } catch (e) { /* 記不了沒關係 */ } });
    return [d];
  }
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
      hasC ? modelSummary() : null
    ].concat(snPart(hasC, [
      el('div', { class: 'label', text: hasC ? '型號（點一個型號，一台一台掃序號）' : '型號（點一個，用掃描槍或鏡頭一台一台掃）' }), linesBox,
      ed ? el('div', { class: 'admin-act' }, [el('button', { class: 'btn btn-outline btn-sm', text: '＋ 加型號', onclick: () => lineForm(null) })]) : null,
      scanPanel(),
      ed ? el('div', { class: 'admin-act' }, [el('button', { class: 'copy', text: '📦 拍外箱標籤讀整張序號（照片，備用）', onclick: () => boxPhoto() })]) : null
    ])))];
    kids.push(el('div', { class: 'sendbar rv-bar' }, [
      el('span', { class: 'sendbar-t', text: '已入庫 ' + B.got + ' / ' + B.qty + ' 台' }),
      el('button', { class: 'btn btn-ghost', text: '匯出 Excel', onclick: () => exportXlsx(false) }),
      el('button', { class: 'btn btn-ghost', text: '寄信', onclick: mailForm }),
      ed ? el('button', { class: 'btn btn-primary big', text: '完成入庫', onclick: finishForm }) : null
    ]));
    if (ed || B.canDelete) kids.push(el('div', { class: 'rv-more' }, [ed ? el('button', { class: 'copy', text: '作廢這張到貨單', onclick: voidForm }) : null,
      B.canDelete ? el('button', { class: 'copy rv-del', text: '🗑 刪除這張到貨單', onclick: deleteForm }) : null]));
    paint(kids);
    const inp = box.querySelector('.rv-scan'); if (inp) inp.focus();
  }

  /* ---------- 掃箱號（出貨明細建的到貨單） ---------- */

  const cq = [];          // 待送出的掃描（照順序一筆一筆送）
  // 還沒上傳的箱子也存在這台裝置：被登出、關掉網頁、手機重開都不會掉，下次打開這張到貨單自動補傳
  const qKey = (id) => 'gd_recv_q_' + id;
  let cqId = '';
  function saveQ() {
    if (!cqId) return;
    try { if (cq.length) localStorage.setItem(qKey(cqId), JSON.stringify(cq.map((j) => j.code))); else localStorage.removeItem(qKey(cqId)); } catch (e) { /* 存不了就只在記憶體 */ }
    // 等重新登入時，數字跟著更新
    const bar = document.getElementById('relogin-bar'), sub = document.getElementById('relogin-sub');
    if (bar && !bar.hidden && sub && cq.length) sub.textContent = cq.length + ' 箱先存在這台裝置，重新登入後會自動補傳，不會掉';
    if (renewWait && cq.length) updPend('⚠ 登入過期：' + cq.length + ' 箱先存在這台裝置，按上方的 Google 按鈕重新登入後自動補傳');
  }
  function restoreQ() {
    if (!B) return;
    if (cqId && cqId !== B.id && cq.length) return;   // 別張單還在送，先不換
    cqId = B.id;
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(qKey(B.id)) || '[]') || []; } catch (e) { saved = []; }
    let n = 0;
    saved.forEach((code) => {
      if (cq.some((j) => j.code === code)) return;
      const c = B.cartons && B.cartons.find((x) => x.carton === code);
      if (!c || c.st) return;   // 雲端已經有了（之前其實送成功）就不用補
      c.st = '已到'; c.at = '剛剛';
      B.lines.forEach((l) => c.items.forEach((x) => { if (key(x.model) === key(l.model)) l.got += x.qty; }));
      cq.push({ code: code }); n++;
    });
    if (n) { X().toast('上次還有 ' + n + ' 箱沒上傳，現在自動補傳'); setTimeout(cSend, 300); }
    saveQ();
  }
  X().holdLogout(Object.assign(() => cq.length > 0 || !!document.querySelector('.rv-cscan'), { count: () => cq.length }));
  let renewWait = null;
  X().onRenew(() => { if (renewWait) { const r = renewWait; renewWait = null; r(); } if (cq.length) cSend(); });
  let cBusy = false, cLast = [], cPanel = null, selMode = false, cPause = false;
  const sel = new Set();   // 選取模式勾的箱號
  function cStats() {
    const got = B.cartons.filter((c) => c.st).length;
    const pcs = B.cartons.reduce((t, c) => t + c.items.reduce((a, x) => a + x.qty, 0), 0);
    const gp = B.cartons.reduce((t, c) => t + (c.st ? c.items.reduce((a, x) => a + (x.got || 0), 0) : 0), 0);
    return { got: got, all: B.cartons.length, pcs: pcs, gp: gp };
  }
  function cartonPanel() {
    const el = X().el, ed = editable();
    const wrap = el('div', { class: 'rv-cbox' + (selMode ? ' selmode' : '') });
    cPanel = wrap;
    const st = cStats();
    const pct = st.all ? Math.round(st.got / st.all * 100) : 0;
    const bar = el('span', { class: 'sl-bar-in ' + (st.got >= st.all ? 'ok' : '') }); bar.style.width = pct + '%';
    wrap.appendChild(el('div', { class: 'rv-c-hd' }, [el('b', { class: 'rv-c-n', text: st.got + ' / ' + st.all + ' 箱' }), el('span', { class: 'small rv-c-pcs', text: st.gp + ' / ' + st.pcs + ' 支' })]));
    wrap.appendChild(el('div', { class: 'sl-bar rv-c-bar' }, [bar]));
    const msg = el('div', { class: 'rv-msg', 'aria-live': 'polite', 'aria-atomic': 'true' });
    if (ed) {
      // 查箱模式：掃了只顯示箱子裡有什麼，不會算到貨（拆箱、找貨用）
      const camBtn = el('button', { class: 'btn btn-primary rv-box', text: lookMode ? '📷 用鏡頭查箱' : '📷 用鏡頭掃箱號',
        onclick: () => { X().ensureFresh(15 * 60e3); S().openCamera(lookMode ? onLook : onCarton, true, { noPhoto: true, title: lookMode ? '查箱（只查，不入庫）' : '掃箱號', formats: ['CODE_128'] }); } });
      const lookBtn = el('button', { type: 'button', class: 'btn ' + (lookMode ? 'btn-primary rv-lookon' : 'btn-outline') + ' rv-lookbtn', 'aria-pressed': String(lookMode),
        text: lookMode ? '✕ 結束查箱' : '🔍 查箱（不入庫）', onclick: () => { lookMode = !lookMode; lookLast = null; redrawCartons(true); const ci = document.querySelector('.rv-cscan'); if (ci) ci.focus({ preventScroll: true }); } });
      wrap.appendChild(el('div', { class: 'rv-camrow' }, [camBtn, lookBtn]));
      if (!lookMode) {
        const b1 = el('button', { type: 'button', class: 'rv-seg-b' + (cfmMode ? '' : ' on'), 'aria-pressed': String(!cfmMode), text: '連續掃', onclick: () => { if (cfmMode) setCfm(false); } });
        const b2 = el('button', { type: 'button', class: 'rv-seg-b' + (cfmMode ? ' on' : ''), 'aria-pressed': String(cfmMode), text: '逐箱確認', onclick: () => { if (!cfmMode) setCfm(true); } });
        wrap.appendChild(el('div', { class: 'rv-segrow' }, [el('div', { class: 'rv-seg', role: 'group', 'aria-label': '掃描方式' }, [b1, b2]),
          el('span', { class: 'small muted', text: cfmMode ? '掃了先看型號×數量，按確認才算到貨' : '掃到就算到貨，最快' })]));
      }
      const inp = el('input', { type: 'search', class: 'sv-q sv-scan rv-scan rv-cscan' + (lookMode ? ' rv-lookin' : ''), placeholder: lookMode ? '查箱：掃箱號或棧板號，只顯示內容，不會入庫' : '掃描槍掃箱號或棧板號，或輸入後按 Enter', 'aria-label': '掃箱號', autocomplete: 'off', inputmode: 'numeric', enterkeyhint: 'go' });
      // 掃描槍：有送 Enter 或 Tab 就收；沒設定結尾鍵的槍，用「打字速度」判斷（槍一秒打幾十個字，人打不出來），停下 0.09 秒就自動收
      let t0 = 0, tl = 0, gt = 0;
      const take = () => { clearTimeout(gt); const v = inp.value; inp.value = ''; t0 = 0; gunIn(v); };
      inp.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== 'Tab') return;
        if (e.key === 'Tab' && !inp.value.trim()) return;   // 空的按 Tab＝正常跳到下一格
        e.preventDefault(); take();
      });
      inp.addEventListener('input', () => {
        const now = Date.now(), n = inp.value.length;
        if (n <= 1 || !t0) t0 = now;
        tl = now; clearTimeout(gt);
        if (n >= 10 && (tl - t0) / (n - 1) < 35) gt = setTimeout(take, 90);
      });
      wrap.appendChild(inp);
    }
    if (lookMode) { const lk = el('div', { class: 'rv-look', 'aria-live': 'polite', 'aria-atomic': 'true' }); wrap.appendChild(lk); wrap._look = lk; drawLook(); }
    wrap.appendChild(msg);
    wrap._msg = msg;
    const pend = el('div', { class: 'rv-pend', 'aria-live': 'polite' }); wrap.appendChild(pend); wrap._pend = pend;
    const fl = el('div', { class: 'rv-fail', 'aria-live': 'polite' }); wrap.appendChild(fl); wrap._fail = fl; setTimeout(updFail, 0);
    // 最近的結果：固定高度（最近 3 筆），掃描時不會把下面的版面推來推去
    const log = el('div', { class: 'rv-c-last', 'aria-label': '最近掃描結果' });
    wrap.appendChild(log); wrap._log = log;
    const undo = el('div', { class: 'rv-c-act' });
    if (ed) { wrap.appendChild(undo); wrap._undo = undo; }
    drawLog(wrap);
    wrap.appendChild(el('details', { class: 'help' }, [el('summary', { text: '使用說明：掃箱號入庫' })].concat([
      '1. 對準外箱上「(00)」開頭的大條碼（箱號），嗶一聲就是那一箱到了；混裝箱會一次算進所有型號。',
      '2. 手機按「📷 用鏡頭掃箱號」，把條碼放進框裡，按下面大大的「掃描」：按一下讀一箱、按住不放就連續讀，放開就停。只讀框裡的條碼，棧板上旁邊的箱子入鏡也不會讀錯。想要對準就自動讀，可以切到上面的「自動連續」（會記住）。一箱接一箱掃，不用關鏡頭；有掃描槍就直接掃（槍有沒有設定掃完送 Enter 都可以，也不用先點輸入框）。同一箱一直對著不會重複算。掃錯（已經掃過、或不在這批明細）不會停下來：失敗聲＋紅字、這次不算，記在「掃入失敗」；按「完成入庫」時會列出來，真的要算的再補登記，不小心掃錯的直接完成就好。',
      '想每箱看過再算：切到「逐箱確認」（會記在這台手機或電腦）。掃了會跳視窗列出型號×數量，按「✓ 確認到貨」才算；用掃描槍可以按 Enter 或同一箱再掃一次確認。有問題按「⚠ 有破損／短少」改實到；不要算就按「這箱不算」。視窗開著時掃到別箱不會算，會提醒先確認。',
      '3. 掃錯（同一箱掃第二次、或不在這批明細）：「嘟—」一聲、紅字，這次不算，直接掃下一箱就好（不會停下來）。這些會記在紅色的「掃入失敗」，按「完成入庫」時會列出來：真的要算的再補登記，不小心掃錯的不用管。',
      '4. 掃到棧板號（1004… 開頭）會問要不要整板確認：整板沒拆、確定都在才按。',
      '5. 只想知道某一箱裝什麼（拆箱、找貨）：按「🔍 查箱（不入庫）」再掃，只顯示內容，不會算到貨；查完按「✕ 結束查箱」。下面的「型號彙總」點一個型號，可以看它在哪幾箱、哪幾箱到了。',
      '6. 有破損或短少：展開棧板、點那一箱，選「破損」或「短少」並填實到數量。',
      '7. 要一次改很多箱：按「☐ 選取」，勾箱子（或「全選這板」），下面選「改回未到／標記到貨／破損／短少」；整板確認可以用「↩ 復原上一個動作」一次退回。只是測試要重來的話，直接作廢這張到貨單、重新匯入最快。',
      '8. 掃完按「匯出 Excel」：可以勾要哪幾張表、每張表要哪些欄位（會記住，寄信也用同一份）；「完成入庫」時沒掃到的箱子會列在短少裡。'
    ].map((t) => el('p', { class: 'small', text: t })))));
    // 依棧板列出每一箱：平常點一箱可以標破損／短少；按「選取」可以勾好幾箱一次改
    wrap.appendChild(el('div', { class: 'rv-c-lh' }, [el('b', { text: '箱子清單' }),
      ed ? el('button', { type: 'button', class: selMode ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm', text: selMode ? '完成選取' : '☐ 選取', 'aria-pressed': String(selMode),
        onclick: () => { selMode = !selMode; sel.clear(); redrawCartons(); } }) : null]));
    const byP = {};
    B.cartons.forEach((c) => { (byP[c.pallet || '（沒有棧板號）'] = byP[c.pallet || '（沒有棧板號）'] || []).push(c); });
    Object.keys(byP).forEach((p) => {
      const list = byP[p], g = list.filter((c) => c.st).length;
      const allSel = list.every((c) => sel.has(c.carton));
      const d = el('details', { class: 'rv-pal', 'data-p': p }, [el('summary', {}, [el('b', { text: p.indexOf('（') === 0 ? p : '棧板 …' + p.slice(-6) }), el('span', { class: 'small rv-pal-n ' + (g >= list.length ? 'rv-okline' : 'muted'), text: '　' + g + ' / ' + list.length + ' 箱' }),
        selMode ? el('button', { type: 'button', class: 'copy rv-selall', text: (allSel ? '☑' : '☐') + ' 全選這板', 'aria-pressed': String(allSel),
          onclick: (e) => { e.preventDefault(); list.forEach((c) => { if (allSel) sel.delete(c.carton); else sel.add(c.carton); }); redrawCartons(true); } }) : null])]);
      list.forEach((c) => {
        const cls = c.st === '已到' ? 'ok' : c.st ? 'bad' : '';
        const on = sel.has(c.carton);
        d.appendChild(el('button', { type: 'button', 'data-c': c.carton, class: 'rv-crow ' + cls + (selMode ? ' sel' : '') + (on ? ' on' : ''), 'aria-pressed': selMode ? String(on) : null,
          onclick: () => { if (selMode) { if (on) sel.delete(c.carton); else sel.add(c.carton); redrawCartons(true); } else cartonForm(c); } }, [
          selMode ? el('span', { class: 'rv-crow-ck', text: on ? '☑' : '☐', 'aria-hidden': 'true' }) : null,
          el('span', { class: 'rv-crow-id', text: '…' + c.carton.slice(-6) }),
          el('span', { class: 'rv-crow-it', text: c.items.map((x) => x.model + ' ×' + x.qty).join('、') }),
          el('span', { class: 'rv-crow-st', text: crowSt(c) })]));
      });
      if (ed && !selMode && g) d.appendChild(el('div', { class: 'rv-pal-act' }, [el('button', { type: 'button', class: 'copy danger', text: '整板改回未到（' + g + ' 箱）',
        onclick: () => uncartons(list.filter((c) => c.st).map((c) => c.carton), { label: '棧板 …' + p.slice(-6) + ' 的 ' + g + ' 箱' }) })]));
      wrap.appendChild(d);
    });
    // 選取模式：下面的操作列
    if (selMode) {
      const ids = [...sel];
      wrap.appendChild(el('div', { class: 'rv-selbar' }, [
        el('span', {}, ['已選 ', el('b', { text: String(ids.length) }), ' 箱']),
        el('span', { class: 'rv-selbar-b' }, [
          el('button', { type: 'button', class: 'btn btn-outline btn-sm', text: '標記到貨', onclick: () => bulkMark(ids, '已到') }),
          el('button', { type: 'button', class: 'btn btn-outline btn-sm', text: '標記破損', onclick: () => bulkMark(ids, '破損') }),
          el('button', { type: 'button', class: 'btn btn-outline btn-sm', text: '標記短少', onclick: () => bulkMark(ids, '短少') }),
          el('button', { type: 'button', class: 'btn btn-sm rv-selbar-x', text: '改回未到', onclick: () => uncartons(ids, {}) })])]));
    }
    return wrap;
  }
  async function bulkMark(ids, st) {
    if (!ids.length) { X().toast('先勾箱子'); return; }
    try {
      while (cBusy || cq.length) await new Promise((r) => setTimeout(r, 200));
      const r = await X().api('recv.cartonMark', { id: B.id, cartons: ids, st: st });
      X().toast(r.n + ' 箱標記成「' + st + '」' + (st !== '已到' ? '，實到數量先照應到，要改請點那一箱' : ''));
      sel.clear(); await reloadB();
    } catch (e) { X().toast(e.message); }
  }
  function crowSt(c) {
    if (!c.st) return '未到';
    const dup = /重複登記 ×(\d+)/.exec(c.note || '');
    return c.st + (c.st !== '已到' || dup ? '（' + c.items.map((x) => x.got).join('/') + '）' : '') + (dup ? '・重複 ×' + dup[1] : '') + (/明細外/.test(c.note || '') ? '・明細外' : '');
  }
  function drawLog(wrap) {
    const el = X().el, log = wrap._log, undo = wrap._undo;
    if (log) {
      log.textContent = '';
      if (!cLast.length) log.appendChild(el('div', { class: 'rv-c-li muted', text: '掃到的結果會出現在這裡' }));
      cLast.slice(0, 3).forEach((x) => log.appendChild(el('div', { class: 'rv-c-li ' + (x.ok ? 'ok' : 'bad'), text: x.text, title: x.text })));
    }
    if (undo) {
      // 復原上一個動作：單箱、或整板確認（一次退回那幾箱）
      undo.textContent = '';
      const lastOk = cLast.find((x) => x.ok && (x.carton || (x.cartons && x.cartons.length)));
      if (lastOk) undo.appendChild(el('button', { class: 'copy', text: lastOk.cartons ? '↩ 復原上一個動作（整板 …' + lastOk.pallet.slice(-6) + '，' + lastOk.cartons.length + ' 箱）' : '↩ 復原上一箱（…' + lastOk.carton.slice(-6) + '）',
        onclick: () => uncartons(lastOk.cartons || [lastOk.carton], { undo: lastOk }) }));
    }
  }
  /** 掃描後原地更新數字（不重畫清單，畫面不會跳） */
  function updInPlace() {
    const w = cPanel; if (!w || !w.parentNode) return;
    const st = cStats();
    const n = w.querySelector('.rv-c-n'); if (n) n.textContent = st.got + ' / ' + st.all + ' 箱';
    const pc = w.querySelector('.rv-c-pcs'); if (pc) pc.textContent = st.gp + ' / ' + st.pcs + ' 支';
    const bar = w.querySelector('.rv-c-bar .sl-bar-in'); if (bar) { bar.style.width = (st.all ? Math.round(st.got / st.all * 100) : 0) + '%'; bar.classList.toggle('ok', st.got >= st.all); }
    drawLog(w);
    B.cartons.forEach((c) => {
      const row = w.querySelector('.rv-crow[data-c="' + c.carton + '"]'); if (!row) return;
      row.classList.toggle('ok', c.st === '已到'); row.classList.toggle('bad', !!c.st && c.st !== '已到');
      const s2 = row.querySelector('.rv-crow-st'); if (s2) s2.textContent = crowSt(c);
    });
    w.querySelectorAll('details.rv-pal').forEach((d) => {
      const p = d.getAttribute('data-p'), list = B.cartons.filter((c) => (c.pallet || '（沒有棧板號）') === p), g = list.filter((c) => c.st).length;
      const s3 = d.querySelector('.rv-pal-n'); if (s3) { s3.textContent = '　' + g + ' / ' + list.length + ' 箱'; s3.className = 'small rv-pal-n ' + (g >= list.length ? 'rv-okline' : 'muted'); }
    });
    document.querySelectorAll('.rv-line').forEach((btn) => {
      const mEl = btn.querySelector('.rv-line-m b'), nEl = btn.querySelector('.rv-line-n'); if (!mEl || !nEl) return;
      const l = B.lines.find((x) => x.model === mEl.textContent); if (!l) return;
      nEl.textContent = l.got + ' / ' + l.qty + (l.sn ? '（序號 ' + l.sn + '）' : '');
      const b2 = btn.querySelector('.sl-bar-in'); if (b2) { b2.style.width = (l.qty ? Math.min(100, Math.round(l.got / l.qty * 100)) : 0) + '%'; b2.classList.toggle('ok', l.got >= l.qty && l.qty > 0); }
    });
    const ms = document.querySelector('.rv-ms-list'); if (ms) fillSummary(ms);
    const tot = document.getElementById('rv-tot'); if (tot) { B.got = B.lines.reduce((t, l) => t + l.got, 0); tot.textContent = B.got + ' / ' + B.qty; }
  }
  function showMsg(msg, r) {
    if (!r) return;
    if (r.cfm) { cfmDialog(r); return; }
    if (!msg) return;
    const el = X().el;
    // 一般結果只寫在下面固定高度的「最近結果」，這裡不顯示（不然字數不同、行數變來變去，畫面會跳）
    if (!r.add && !(r.pause && r.confirm)) { msg.className = 'rv-msg'; msg.textContent = ''; return; }
    msg.className = 'rv-msg ' + (r.ok ? 'ok' : 'bad'); msg.textContent = r.text || '';
    // 掃描槍掃到棧板號：一樣給「整板確認」按鈕（要按才算）
    if (r.add) msg.appendChild(el('div', { class: 'rv-c-act' }, [el('button', { class: 'btn btn-primary', text: r.add.label, onclick: () => r.add.fn() })]));
    // 重複／明細外：掃描槍也停下來，按「不要」或「確定」才繼續
    if (r.pause && r.confirm) {
      cPause = true;
      msg.classList.add('rv-warn');
      const done = (t) => { cPause = false; msg.className = 'rv-msg'; msg.textContent = ''; const ci = document.querySelector('.rv-cscan'); if (ci) ci.focus({ preventScroll: true }); };
      const yes = el('button', { class: 'btn btn-primary rv-yes', text: r.confirm.label });
      yes.addEventListener('click', async () => { yes.disabled = true; try { done(await r.confirm.fn()); } catch (e) { yes.disabled = false; X().toast(e.message); } });
      if (r.formEl) msg.appendChild(r.formEl);
      msg.appendChild(el('div', { class: 'rv-choice' }, [el('button', { class: 'btn btn-outline', text: '不要，繼續掃', onclick: () => done() }), yes]));
      yes.focus({ preventScroll: true });
    }
  }
  function redrawCartons(keepScroll) {
    const hadFocus = !!(document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('rv-cscan'));
    const sy = window.scrollY;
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
    const ci = n.querySelector('.rv-cscan'); if (ci && !document.getElementById('rv-modal') && (!keepScroll || hadFocus) && !selMode) ci.focus({ preventScroll: true });
    if (keepScroll) window.scrollTo(0, sy);
  }
  /** 掃到一個碼：先用手上的明細判斷（馬上有反應），再排隊送到後端 */
  let lookMode = false, lookLast = null;
  /** 查箱：只看，不改任何東西 */
  function onLook(raw) {
    const code = cCode(raw);
    if (!code) return { ok: false, text: '' };
    const c = B.cartons.find((x) => x.carton === code);
    let r;
    if (c) {
      const st = c.st ? c.st + (c.at && c.at !== '剛剛' ? '（' + c.at + (c.by ? ' ' + c.by : '') + '）' : '') : '未到';
      r = { ok: true, title: '箱號 …' + code.slice(-6), sub: (c.pallet ? '棧板 …' + c.pallet.slice(-6) + '・' : '') + st, items: c.items.map((x) => x.model + ' ×' + x.qty), text: '…' + code.slice(-6) + '：' + c.items.map((x) => x.model + ' ×' + x.qty).join('、') + '（' + st + '）' };
    } else {
      const pal = B.cartons.filter((x) => x.pallet === code);
      if (pal.length) {
        const sum = {};
        pal.forEach((x) => x.items.forEach((y) => { sum[y.model] = (sum[y.model] || 0) + y.qty; }));
        const g = pal.filter((x) => x.st).length;
        r = { ok: true, title: '棧板 …' + code.slice(-6), sub: pal.length + ' 箱・已到 ' + g + ' 箱', items: Object.keys(sum).map((m) => m + ' ×' + sum[m]), text: '棧板 …' + code.slice(-6) + '：' + pal.length + ' 箱，已到 ' + g + ' 箱' };
      } else r = { ok: false, title: code, sub: '不在這批明細裡', items: [], text: '✗ ' + code + ' 不在這批明細裡' };
    }
    S().beep(r.ok, { text: r.ok ? '🔍 查箱（沒有入庫）' : '✗ 不在這批明細', cls: 'look' });
    lookLast = r; drawLook();
    return r;
  }
  function drawLook() {
    const box = cPanel && cPanel._look; if (!box) return;
    const el = X().el; box.textContent = '';
    if (!lookLast) { box.appendChild(el('p', { class: 'small', text: '查箱模式：掃箱號或棧板號，這裡會顯示裡面有什麼。只查，不會算到貨。' })); return; }
    box.className = 'rv-look' + (lookLast.ok ? '' : ' bad');
    box.appendChild(el('div', {}, [el('b', { text: lookLast.title + '（只查，沒有入庫）' })]));
    box.appendChild(el('div', { class: 'small', text: lookLast.sub }));
    if (lookLast.items.length) box.appendChild(el('div', { class: 'rv-look-it', text: lookLast.items.join('、') }));
  }
  /* ---------- 型號彙總（用箱號的到貨單）：照掃到的箱子算；點型號看在哪幾箱 ---------- */
  const msOpen = new Set();
  function modelSummary() {
    const el = X().el, box = el('div', { class: 'rv-msum' });
    box.appendChild(el('div', { class: 'label', text: '型號彙總（照掃到的箱子算；點型號看在哪幾箱，漏掃的箱子點一下就能標記到貨）' }));
    const list = el('div', { class: 'rv-ms-list' }); box.appendChild(list);
    box._list = list; fillSummary(list);
    return box;
  }
  function fillSummary(list) {
    const el = X().el; list.textContent = '';
    B.lines.forEach((l) => {
      const k = key(l.model), boxes = B.cartons.filter((c) => c.items.some((x) => key(x.model) === k));
      const g = boxes.filter((c) => c.st).length, full = l.qty && l.got >= l.qty;
      const d = el('details', { class: 'rv-ms' + (full ? ' full' : ''), 'data-m': l.model }, [
        el('summary', {}, [
          el('span', { class: 'rv-ms-m' }, [el('b', { text: l.model }), l.name ? el('span', { class: 'muted small', text: l.name }) : null]),
          el('span', { class: 'small muted rv-ms-b', text: boxes.length ? g + ' / ' + boxes.length + ' 箱' : '' }),
          el('span', { class: 'rv-ms-n' + (l.got > l.qty ? ' over' : ''), text: l.got + ' / ' + l.qty })])]);
      if (msOpen.has(l.model)) d.open = true;
      d.addEventListener('toggle', () => { if (d.open) msOpen.add(l.model); else msOpen.delete(l.model); });
      const chips = el('div', { class: 'rv-ms-c' });
      if (!boxes.length) chips.appendChild(el('span', { class: 'small muted', text: '這個型號不在任何箱子裡（手動加的）' }));
      boxes.forEach((c) => {
        const q = c.items.filter((x) => key(x.model) === k).reduce((t, x) => t + x.qty, 0);
        // 點箱號＝打開那一箱（漏掃的直接在這裡標「已到」，不用去棧板裡找）
        chips.appendChild(el('button', { type: 'button', class: 'rv-ms-chip ' + (c.st === '已到' ? 'ok' : c.st ? 'bad' : ''), 'aria-label': '箱號 ' + c.carton + '，' + (c.st || '未到') + '，點一下修改',
          onclick: () => cartonForm(c), disabled: !editable() && !c.st }, ['…' + c.carton.slice(-6) + ' ×' + q + '　' + (c.st || '未到'), editable() && !c.st ? el('b', { class: 'rv-ms-go', text: '標記到貨 ›' }) : null]));
      });
      d.appendChild(chips);
      list.appendChild(d);
    });
  }
  /** 掃描槍收到一個條碼：依序處理（核對中收到的下一個先排隊，不會掉） */
  const gq = [];
  let gBusy = false;
  function gunIn(v) {
    if (!String(v || '').trim()) return;
    if (lookMode) { onLook(v); return; }
    // 有提醒還沒處理：掃描槍也停下來，不收下一個
    if (cPause && cfmCur && !document.getElementById('rv-modal')) { cPause = false; cfmCur = null; }
    if (cPause) { S().beep(false); X().toast('請先處理上面的提醒（按「不要，繼續掃」或「確定」）'); return; }
    gq.push(v); gunRun();
  }
  async function gunRun() {
    if (gBusy) return;
    gBusy = true;
    try {
      while (gq.length && !cPause) {
        let r = onCarton(gq.shift());
        if (r && typeof r.then === 'function') r = await r;
        showMsg(cPanel && cPanel._msg ? cPanel._msg : null, r);
      }
      if (cPause && gq.length) { X().toast('有提醒要先處理，後面掃的 ' + gq.length + ' 個先不算，處理完請重掃'); gq.length = 0; }
    } finally { gBusy = false; }
  }
  // 焦點不在輸入框（例如剛按過別的按鈕）時，掃描槍打進來的字也接得到
  let kb = '', k0 = 0, kt = 0;
  document.addEventListener('keydown', (e) => {
    const box = document.querySelector('.rv-cscan');
    if (!box || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target || {}, tag = (t.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable) return;
    if (document.getElementById('rv-modal') || document.getElementById('scan-modal')) return;
    const now = Date.now();
    if ((e.key === 'Enter' || e.key === 'Tab') && kb.length >= 10) { e.preventDefault(); clearTimeout(kt); const v = kb; kb = ''; box.focus({ preventScroll: true }); gunIn(v); return; }
    if (e.key.length !== 1) return;
    if (!kb || now - k0 > 60 * Math.max(1, kb.length)) { kb = ''; k0 = now; }
    kb += e.key; clearTimeout(kt);
    if (kb.length >= 10 && (now - k0) / (kb.length - 1) < 35) { e.preventDefault(); kt = setTimeout(() => { const v = kb; kb = ''; box.focus({ preventScroll: true }); gunIn(v); }, 90); }
  });
  // 別台手機或電腦改過狀態：回到這個畫面、或每 30 秒（沒在處理事情時）重新讀一次，兩邊才會一致
  function syncB() {
    if (!B || !document.querySelector('.rv-cscan') || document.hidden || cBusy || cq.length || cPause || gBusy) return;
    if (Date.now() - cLastSend < 60000) return;
    if (X().tokenLeft && X().tokenLeft() < 60000) return;   // 登入快過期：不要自動同步（會跳重新登入）   // 剛剛還在掃：不打擾，也省請求次數
    if (document.getElementById('rv-modal') || document.getElementById('scan-modal')) return;
    reloadB();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncB(); });
  setInterval(syncB, 30000);
  function dupPrompt(code, c) {
    S().beep(false);
    const r = logC(false, '⚠ 這箱已經掃過了：…' + code.slice(-6) + '（' + c.items.map((x) => x.model + ' ×' + x.qty).join('、') + '）' + (c.at === '剛剛' || !c.at ? '剛剛掃的' : c.at + ' ' + (c.by || '') + ' 掃的') + '。要再登記一次（數量多算一次）嗎？');
    r.pause = true;
    r.confirm = { label: '確定再登記一次', fn: () => forceDup(code) };
    return r;
  }
  /** 重複：提醒馬上跳（不等雲端）；同時在背景問雲端，別台已經改回未到的話，提醒自動收掉、直接算到貨 */
  function dupNow(code, c) {
    S().beep(false);
    const r = logC(false, '✗ 已經掃過，這次沒算：…' + code.slice(-6) + '（' + c.items.map((x) => x.model + ' ×' + x.qty).join('、') + '）');
    addFail(code, 'dup', c.items.map((x) => x.model + ' ×' + x.qty).join('、'));
    r.later = dupLater(code, c, r);
    return r;
  }
  /* ---------- 掃入失敗清單：掃錯不停下來，記在這裡，按「完成」時再列出來確認 ---------- */
  let fails = [];
  const failKey = () => 'gd_recv_fail_' + (B ? B.id : '');
  function loadFails() { try { fails = JSON.parse(localStorage.getItem(failKey()) || '[]') || []; } catch (e) { fails = []; } }
  function saveFails() { try { if (fails.length) localStorage.setItem(failKey(), JSON.stringify(fails.slice(0, 200))); else localStorage.removeItem(failKey()); } catch (e) { /* 存不了就只留在這次 */ } updFail(); }
  function addFail(code, kind, what) {
    const now = new Date(), t = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    const old = fails.find((f) => f.code === code && f.kind === kind);
    if (old) { old.n = (old.n || 1) + 1; old.at = t; } else fails.unshift({ code: code, kind: kind, what: what || '', at: t, n: 1 });
    saveFails();
  }
  function dropFail(code) { fails = fails.filter((f) => f.code !== code); saveFails(); }
  function updFail() {
    const p = cPanel && cPanel._fail; if (!p) return;
    p.textContent = '';
    if (!fails.length) { p.className = 'rv-fail'; return; }
    p.className = 'rv-fail on';
    p.appendChild(X().el('span', { text: '✗ 掃入失敗 ' + fails.length + ' 筆（沒算進數量；按「完成」時會再列出來）' }));
    p.appendChild(X().el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: '查看', onclick: () => failDialog() }));
  }
  /** 失敗清單（可單獨看，也嵌在「完成入庫」裡） */
  function failBox(onChange) {
    const el = X().el, box = el('div', { class: 'rv-failbox' });
    const draw = () => {
      box.textContent = '';
      if (!fails.length) { box.appendChild(el('p', { class: 'small ok', text: '沒有掃入失敗的箱子' })); return; }
      box.appendChild(el('p', { class: 'small', text: '下面這些剛剛掃了但沒算進數量。不小心掃錯的不用管；真的要算的，按「再登記一次」或「登記成明細外」補登記。' }));
      fails.forEach((f) => {
        const msg = el('span', { class: 'small warn' });
        const why = f.kind === 'dup' ? '已經掃過' + (f.what ? '（' + f.what + '）' : '') : '不在這批明細';
        let form = null, btn;
        if (f.kind === 'dup') btn = el('button', { type: 'button', class: 'btn btn-outline btn-sm', text: '再登記一次（多算）' });
        else { form = extraForm(f.code); btn = el('button', { type: 'button', class: 'btn btn-outline btn-sm', text: '登記成明細外' }); }
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try { if (f.kind === 'dup') await forceDup(f.code); else await forceExtra(f.code, form); dropFail(f.code); draw(); if (onChange) onChange(); }
          catch (e) { btn.disabled = false; msg.textContent = e.message; }
        });
        const x = el('button', { type: 'button', class: 'btn btn-outline btn-sm rv-failx', text: '🗑 掃錯，刪掉', onclick: () => { dropFail(f.code); draw(); if (onChange) onChange(); } });
        box.appendChild(el('div', { class: 'rv-failrow' }, [
          el('div', {}, [el('b', { text: (f.kind === 'dup' ? '…' + f.code.slice(-6) : f.code) }), el('span', { class: 'small', text: '　' + why + '・' + f.at + (f.n > 1 ? '・掃了 ' + f.n + ' 次' : '') })]),
          form, el('div', { class: 'rv-failact' }, [btn, x]), msg]));
      });
    };
    draw(); box._draw = draw;
    return box;
  }
  function failDialog() {
    const el = X().el;
    modal('掃入失敗 ' + fails.length + ' 筆', [failBox(), el('div', { class: 'mact' }, [el('button', { class: 'btn btn-primary', text: '關閉', onclick: () => { closeModal(); redrawCartons(true); } })])]);
  }
  async function dupLater(code, c, warn) {
    if (cq.some((j) => j.code === code)) return null;   // 這台剛掃、還在排隊上傳：一定是重複，不用問
    let r;
    try { r = await X().api('recv.carton', { id: B.id, code: code }, { silent: true }); } catch (e) { return null; }
    if (r.dup || r.type !== 'carton') { if (r.at) { c.at = r.at; c.by = r.by || c.by; } return null; }
    // 雲端是「未到」（別台改回未到了）→ 剛剛那一下已經在雲端算到貨
    try { B = await X().api('recv.get', { id: B.id }, { silent: true }); } catch (e) { /* 下次再讀 */ }
    cLast = cLast.filter((x) => x !== warn);
    dropFail(code);
    S().beep(true);
    const st = cStats(), c2 = B.cartons.find((x) => x.carton === code) || c;
    const out = logC(true, '✓ 第 ' + st.got + ' / ' + st.all + ' 箱　…' + code.slice(-6) + '：' + c2.items.map((x) => x.model + ' ×' + x.qty).join('、') + '（這箱之前被改回未到，已同步）', code);
    cPause = false;        // 掃描槍的提醒也收掉
    const pm = cPanel && cPanel._msg; if (pm) { pm.className = 'rv-msg'; pm.textContent = ''; }
    redrawCartons(true);
    return out;
  }
  function onCarton(raw) {
    const code = cCode(raw);
    if (!code) return { ok: false, text: '' };
    if (!editable()) return { ok: false, text: '這張到貨單已經「' + B.status + '」，不能再掃' };
    const c = B.cartons.find((x) => x.carton === code);
    if (c) {
      if (c.st) return dupNow(code, c);
      if (cfmMode) return cfmAsk(code, c);
      return acceptCarton(code, c);
    }
    return notCarton(code);
  }
  /** 算這箱到貨：先記在這台、排隊上傳 */
  function acceptCarton(code, c) {
    {
      c.st = '已到'; c.at = '剛剛'; c.items.forEach((x) => { x.got = x.qty; });
      B.lines.forEach((l) => { c.items.forEach((x) => { if (key(x.model) === key(l.model)) l.got += x.qty; }); });
      cqId = B.id; cq.push({ code: code }); saveQ(); cSend();
      S().beep(true);
      const st = cStats();
      const r = logC(true, '✓ 第 ' + st.got + ' / ' + st.all + ' 箱　…' + code.slice(-6) + '：' + c.items.map((x) => x.model + ' ×' + x.qty).join('、') + (st.got === st.all ? '　全部到齊！' : ''), code);
      updInPlace();
      return r;
    }
  }
  function notCarton(code) {
    const pal = B.cartons.filter((x) => x.pallet === code);
    if (pal.length) {
      const pend = pal.filter((x) => !x.st);
      S().beep(!!pend.length);
      if (!pend.length) return logC(false, '這是棧板號 …' + code.slice(-6) + '，' + pal.length + ' 箱都已經到了');
      return { ok: false, text: '這是棧板號 …' + code.slice(-6) + '：共 ' + pal.length + ' 箱，還沒到 ' + pend.length + ' 箱（' + pend.reduce((t, x) => t + x.items.reduce((a, y) => a + y.qty, 0), 0) + ' 支）。整板沒拆、確定都在的話才按確認',
        add: { label: '整板 ' + pend.length + ' 箱全部確認到貨', fn: () => palletConfirm(code) } };
    }
    S().beep(false);
    const r = logC(false, '✗ 不在這批明細，沒算：' + code + '（可能是別批的貨，先放旁邊）');
    addFail(code, 'extra');
    return r;
  }
  /* ---------- 逐箱確認：掃了先跳視窗看型號×數量，按「確認到貨」才算（模式記在這台裝置） ---------- */
  let cfmMode = false, cfmCur = null;
  try { cfmMode = localStorage.getItem('gd_recv_cfm') === '1'; } catch (e) { /* 預設連續掃 */ }
  function setCfm(on) { cfmMode = on; try { localStorage.setItem('gd_recv_cfm', on ? '1' : '0'); } catch (e) { /* 記不了就只這次 */ } redrawCartons(true); const ci = document.querySelector('.rv-cscan'); if (ci) ci.focus({ preventScroll: true }); }
  /** 視窗內容：型號×數量（大字）＋「破損／短少」（點了才展開，可改實到） */
  function cfmBody(code, c) {
    const el = X().el, st0 = cStats();
    const tot = c.items.reduce((t, x) => t + x.qty, 0);
    const grid = el('div', { class: 'rv-cfm-it' });
    const ins = c.items.map((x) => {
      const q = el('input', { type: 'number', min: '0', step: '1', value: String(x.qty), class: 'rv-cfm-q', 'aria-label': x.model + ' 實到數量', hidden: true });
      grid.appendChild(el('span', { class: 'rv-cfm-m', text: x.model }));
      grid.appendChild(el('span', { class: 'rv-cfm-n' }, [el('b', { text: '× ' + x.qty }), q]));
      return q;
    });
    let bad = '';
    const segs = ['破損', '短少'].map((t) => el('button', { type: 'button', class: 'btn btn-outline btn-sm', text: t, 'aria-pressed': 'false' }));
    const badBox = el('div', { class: 'rv-cfm-bad', hidden: true }, [el('span', { class: 'small', text: '這箱有問題：' })].concat(segs).concat([el('span', { class: 'small muted', text: '可以改上面的實到數量' })]));
    segs.forEach((b, i) => b.addEventListener('click', () => { bad = bad === b.textContent ? '' : b.textContent; segs.forEach((x) => { x.setAttribute('aria-pressed', String(x.textContent === bad)); x.classList.toggle('btn-primary', x.textContent === bad); x.classList.toggle('btn-outline', x.textContent !== bad); }); }));
    const badBtn = el('button', { type: 'button', class: 'btn btn-ghost btn-sm rv-cfm-badbtn', text: '⚠ 有破損／短少' });
    badBtn.addEventListener('click', () => { badBox.hidden = false; badBtn.hidden = true; ins.forEach((q) => { q.hidden = false; }); grid.classList.add('edit'); });
    const box = el('div', { class: 'rv-cfm' }, [
      el('div', { class: 'small muted', text: (c.pallet ? '棧板 …' + c.pallet.slice(-6) + '・' : '') + '確認後是第 ' + (st0.got + 1) + ' / ' + st0.all + ' 箱' }),
      el('div', { class: 'rv-cfm-h', text: '箱號 …' + code.slice(-6) }),
      grid,
      el('div', { class: 'small muted', text: '共 ' + tot + ' 支・看完按「確認到貨」才算' }),
      badBtn, badBox]);
    box._get = () => {
      const ch = ins.some((q, i) => String(Math.max(0, Math.round(Number(q.value) || 0))) !== String(c.items[i].qty));
      if (!bad && !ch) return null;
      return { st: bad || '短少', items: c.items.map((x, i) => ({ model: x.model, got: Math.max(0, Math.round(Number(ins[i].value) || 0)) })) };
    };
    return box;
  }
  function cfmAsk(code, c) {
    S().beep(true, { text: '請確認這箱', cls: 'look' });
    const body = cfmBody(code, c);
    return { ok: true, ask: true, pause: true, text: '箱號 …' + code.slice(-6) + '：看完內容按「確認到貨」', formEl: body, cancelLabel: '這箱不算',
      confirm: { label: '✓ 確認到貨', fn: () => cfmAccept(code, c, body) }, cfm: { code: code, c: c, body: body } };
  }
  /** 按了確認：沒問題→跟連續掃一樣算到貨；有破損／短少→直接寫雲端 */
  async function cfmAccept(code, c, body) {
    if (c.st) return { ok: false, text: '這箱剛剛已經算過了' };
    const m = body && body._get();
    if (!m) return acceptCarton(code, c);
    await X().api('recv.cartonMark', { id: B.id, carton: code, st: m.st, note: '', items: m.items }, { silent: true });
    try { B = await X().api('recv.get', { id: B.id }, { silent: true }); } catch (e) { /* 下次再讀 */ }
    S().beep(true);
    const r = logC(true, '✓ …' + code.slice(-6) + ' 標記「' + m.st + '」：' + m.items.map((x) => x.model + ' 實到 ' + x.got).join('、'), code);
    redrawCartons(true);
    return r;
  }
  /** 掃描槍／電腦：確認視窗（點背景不會關，一定要選一個） */
  function cfmDialog(r) {
    const el = X().el;
    closeModal();
    cPause = true; cfmCur = r;
    const warn = el('p', { class: 'warn small', role: 'alert' });
    const yes = el('button', { class: 'btn btn-primary big rv-cfm-yes', text: '✓ 確認到貨（Enter）' });
    const no = el('button', { class: 'btn btn-outline', text: '這箱不算' });
    let buf = '', t0 = 0, tl = 0, kt = 0, busy = false;
    const finish = () => {
      document.removeEventListener('keydown', onKey, true); clearTimeout(kt);
      cPause = false; cfmCur = null; closeModal();
      const ci = document.querySelector('.rv-cscan'); if (ci) ci.focus({ preventScroll: true });
    };
    const ok = async () => {
      if (busy) return; busy = true; yes.disabled = true;
      try { const x = await r.confirm.fn(); finish(); if (x && x.ok === false) X().toast(x.text); }
      catch (e) { busy = false; yes.disabled = false; warn.textContent = e.message; }
    };
    const gotCode = (v) => {
      const code = cCode(v);
      if (code && code === r.cfm.code) { ok(); return; }   // 同一箱再掃一次＝確認
      S().beep(false);
      warn.textContent = '上一箱還沒確認：請先按「確認到貨」或「這箱不算」，再掃下一箱（剛剛掃的 …' + String(code || v).slice(-6) + ' 沒算）';
    };
    // 分辨「掃描槍打進來的」和「人按的 Enter」：槍一個字不到 35 毫秒
    const onKey = (e) => {
      if (!document.getElementById('rv-modal')) { finish(); return; }
      const now = Date.now();
      if (e.key === 'Enter' || e.key === 'Tab') {
        const scanned = buf.length >= 8 && now - tl < 120 && (tl - t0) / Math.max(1, buf.length - 1) < 35;
        if (e.key === 'Tab' && !scanned) return;
        e.preventDefault(); e.stopPropagation(); clearTimeout(kt);
        const v = buf; buf = '';
        if (scanned) gotCode(v); else if (e.key === 'Enter' && document.activeElement !== no) ok();
        return;
      }
      if (e.key.length !== 1) return;
      if (!buf || now - tl > 60) { buf = ''; t0 = now; }
      buf += e.key; tl = now;
      if (buf.length >= 2 && (now - t0) / (buf.length - 1) < 35) {
        e.preventDefault();   // 槍打的字不要打進數量格
        clearTimeout(kt); kt = setTimeout(() => { if (buf.length >= 8) { const v = buf; buf = ''; gotCode(v); } }, 90);
      }
    };
    yes.addEventListener('click', ok);
    no.addEventListener('click', () => { logC(false, '…' + r.cfm.code.slice(-6) + ' 沒確認，這箱維持未到'); finish(); updInPlace(); });
    const m = el('div', { id: 'rv-modal', class: 'drawer-bg' }, [
      el('div', { class: 'modal sv-modal rv-cfm-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '確認到貨' }, [r.formEl, warn, yes, el('div', { class: 'mact' }, [no])])]);
    X().applyBt(m, btFor(B ? B.brand : 'Shure')); m.classList.add('bt');
    document.body.appendChild(m);
    document.addEventListener('keydown', onKey, true);
    yes.focus({ preventScroll: true });
  }
  function logC(ok, text, carton) { const r = { ok: ok, text: text, carton: carton || '' }; cLast.unshift(r); cLast = cLast.slice(0, 20); if (!ok) updInPlace(); return r; }
  /** 明細外箱子：型號（可以從這張到貨單的型號挑，也可以自己打）＋數量；都可以留空 */
  function extraForm(code) {
    const el = X().el;
    const dl = 'rv-ex-models';
    const m = el('input', { type: 'text', maxlength: '60', list: dl, placeholder: '型號（不知道可以留空）', 'aria-label': '明細外箱子的型號', class: 'rv-ex-m' });
    const q = el('input', { type: 'number', min: '0', step: '1', placeholder: '數量', 'aria-label': '明細外箱子的數量', class: 'rv-ex-q' });
    const list = el('datalist', { id: dl }, B.lines.map((l) => el('option', { value: l.model })));
    const f = el('div', { class: 'rv-exform' }, [m, q, list]);
    f._get = () => ({ model: m.value.trim(), qty: q.value });
    return f;
  }
  async function waitQ() { while (cBusy || cq.length) await new Promise((r) => setTimeout(r, 150)); }
  async function forceDup(code) {
    if (cq.some((j) => j.code === code)) await waitQ();   // 只有這箱還在排隊時才要等
    const r = await X().api('recv.carton', { id: B.id, code: code, force: true }, { silent: true });
    const c = B.cartons.find((x) => x.carton === code);
    if (c) {
      c.items.forEach((x) => { x.got = (x.got || 0) + x.qty; });
      B.lines.forEach((l) => c.items.forEach((x) => { if (key(x.model) === key(l.model)) l.got += x.qty; }));
      c.note = (c.note || '').replace(/[｜]?重複登記 ×\d+（[^）]*）/, '') + (c.note ? '｜' : '') + '重複登記 ×' + r.times + '（剛剛）';
    }
    S().beep(true);
    const t = '✓ 已重複登記 …' + code.slice(-6) + '（第 ' + r.times + ' 次，數量多算一次）';
    logC(true, t, code);
    updInPlace();
    return { ok: true, text: t };
  }
  async function forceExtra(code, f) {
    const v = f._get();
    await waitQ();
    const r = await X().api('recv.carton', { id: B.id, code: code, force: true, model: v.model, qty: v.qty }, { silent: true });
    S().beep(true);
    const t = '✓ 已登記明細外的箱子 …' + code.slice(-6) + (r.model ? '：' + r.model + ' ×' + r.pcs : '（沒填型號）');
    cLast.unshift({ ok: true, text: t }); cLast = cLast.slice(0, 20);
    // 多了一箱（結構變了）→ 重新讀一次，但保留捲動位置和展開的棧板
    try { B = await X().api('recv.get', { id: B.id }, { silent: true }); } catch (e) { /* 下次再讀 */ }
    redrawCartons(true);
    return { ok: true, text: t };
  }
  // 掃描結果先記在這台，每 2.5 秒把累積的箱號「一次」送上雲端（一箱一次的話，掃得快會超過每分鐘請求上限被暫停）
  let cLastSend = 0, cWait = 0, cFail = 0;
  const retryable = (m) => /太頻繁|fetch|network|網路|逾時|timeout|lock|連線|failed|503|502|500|429/i.test(m || '');
  function updPend(t) {
    const p = cPanel && cPanel._pend; if (!p) return;
    const n = cq.length;
    p.textContent = t || (n ? '⏳ ' + n + ' 箱等待上傳到雲端…' : '');
    p.className = 'rv-pend' + (n ? ' on' : '') + (t ? ' bad' : '');
  }
  async function cSend() {
    if (cBusy) return;
    cBusy = true;
    try {
      while (cq.length) {
        updPend();
        const gap = 2500 - (Date.now() - cLastSend);
        if (gap > 0) await new Promise((r) => setTimeout(r, gap));
        const batch = cq.slice(0, 100), codes = batch.map((j) => j.code);
        cLastSend = Date.now();
        let res;
        try { res = await X().api('recv.cartons', { id: B.id, codes: codes }, { silent: true }); }
        catch (e) {
          if (e.relogin) {
            // 登入過期：箱子留著（也存在這台裝置），等重新登入完再送
            updPend('⚠ 登入過期：' + cq.length + ' 箱先存在這台裝置，按上方的 Google 按鈕重新登入後自動補傳');
            await new Promise((r) => { renewWait = r; });
            continue;
          }
          if (retryable(e.message)) {
            // 暫時上不去（網路、或雲端暫停）：箱子留在這台排隊，過一下自動重送，不會掉
            cFail++;
            const wait = /太頻繁/.test(e.message) ? 60000 : Math.min(30000, 3000 * cFail);
            updPend('⚠ ' + cq.length + ' 箱還沒上傳（' + (/太頻繁/.test(e.message) ? '雲端暫時擋下，稍後自動重送' : '網路不穩，' + Math.round(wait / 1000) + ' 秒後自動重送') + '）。先不要關這個畫面');
            await new Promise((r) => setTimeout(r, wait));
            continue;
          }
          X().toast(codes.length + ' 箱沒有存到：' + e.message);
          cq.splice(0, batch.length); saveQ(); await reloadB(); continue;
        }
        cFail = 0;
        cq.splice(0, batch.length); saveQ();
        let need = false;
        (res.results || []).forEach((r) => {
          if (r.err) { X().toast('箱號 …' + r.code.slice(-6) + ' 沒有存到：' + r.err); need = true; return; }
          if (r.type === 'none') { X().toast('後端找不到箱號 ' + r.code + '，請重新整理'); need = true; }
          if (r.dup) {
            const e = cLast.find((x) => x.carton === r.code && x.ok);
            if (e) { e.ok = false; e.text = '⚠ …' + r.code.slice(-6) + ' 別台已經掃過（' + (r.by || '') + (r.at ? ' ' + r.at : '') + '），這次不重複算'; }
            { const cc = B.cartons.find((x) => x.carton === r.code); addFail(r.code, 'dup', cc ? cc.items.map((x) => x.model + ' ×' + x.qty).join('、') : ''); }
            S().beep(false); X().toast('…' + r.code.slice(-6) + ' 已經被 ' + (r.by || '別人') + (r.at ? '（' + r.at + '）' : '') + ' 掃過了，這次不重複算'); need = true;
          }
        });
        if (need) await reloadB();
      }
    } finally { cBusy = false; updPend(); }
  }
  async function reloadB() { try { B = await X().api('recv.get', { id: B.id }, { silent: true }); redrawCartons(true); } catch (e) { /* 下次再試 */ } }
  async function palletConfirm(code) {
    try {
      while (cBusy || cq.length) await new Promise((r) => setTimeout(r, 200));
      const pend = B.cartons.filter((x) => x.pallet === code && !x.st).map((x) => x.carton);
      const r = await X().api('recv.carton', { id: B.id, code: code, confirm: true });
      const e = { ok: true, text: '✓ 棧板 …' + code.slice(-6) + ' 整板確認 ' + r.confirmed + ' 箱', pallet: code, cartons: pend };
      cLast.unshift(e); cLast = cLast.slice(0, 20);
      S().beep(true);
      await reloadB();
    } catch (e) { X().toast(e.message); }
  }
  async function uncarton(code) { return uncartons([code], {}); }
  /** 改回未到：一箱、好幾箱（勾選）、整板、或復原整板確認；超過 1 箱先確認 */
  async function uncartons(list, o) {
    list = (list || []).filter(Boolean);
    if (!list.length) { X().toast('先勾箱子'); return; }
    if (list.length > 1 && !window.confirm((o.undo ? '復原整板確認：' : '') + '把' + (o.label || ' ' + list.length + ' 箱') + '改回「未到」？')) return;
    try {
      while (cBusy || cq.length) await new Promise((r) => setTimeout(r, 200));
      const r = await X().api('recv.uncarton', { id: B.id, cartons: list });
      const set = new Set(list);
      cLast = o.undo ? cLast.filter((x) => x !== o.undo) : cLast.filter((x) => !(x.carton && set.has(x.carton)));
      list.forEach((c) => sel.delete(c));
      X().toast(r.n === 1 ? '已把 …' + list[0].slice(-6) + ' 改回未到' : '已把 ' + r.n + ' 箱改回未到');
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
        const y = window.scrollY; closeModal(); await openBatch(B.id); window.scrollTo(0, y);   // 留在原來的位置（例如型號彙總）
      } catch (e) { msg.textContent = e.message; }
    });
    modal('箱號 ' + c.carton, [
      el('p', { class: 'muted small', text: '棧板 ' + (c.pallet || '—') + (c.st ? '｜' + c.st + ' ' + (c.at || '') + ' ' + (c.by || '') : '｜還沒到') }),
      el('table', { class: 'oitems' }, [el('thead', {}, [el('tr', {}, ['型號', '應到', '實到', '採購單號'].map((h) => el('th', { text: h })))]),
        el('tbody', {}, c.items.map((x, i) => el('tr', {}, [el('td', { text: x.model }), el('td', { text: String(x.qty) }), el('td', {}, [ins[i]]), el('td', { text: x.ref || '' })])))]),
      field('狀態', el('div', { class: 'chips' }, btns)), field('備註', note), msg,
      el('div', { class: 'mact' }, [
        ed && c.st ? el('button', { class: 'btn btn-outline rv-failx', text: '↩ 改回未到', onclick: () => { closeModal(); uncarton(c.carton); } }) : null,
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
      wrap.appendChild(el('div', { class: 'sv-qrow' }, [inp, el('button', { class: 'btn btn-outline sv-cam', text: '📷', 'aria-label': '用鏡頭掃', onclick: () => S().openCamera(onCode, true, { noPhoto: true, title: '掃序號：' + l.model, formats: ['CODE_128', 'CODE_39', 'QR_CODE', 'DATA_MATRIX', 'EAN_13', 'UPC_A'] }) }), paste]));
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
    if (cq.length || cBusy) { X().toast('還有 ' + cq.length + ' 箱在上傳，傳完會自動打開'); await waitQ(); }
    if (B.cartons && B.cartons.length) loadFails();
    const short = B.lines.filter((l) => l.got < l.qty), over = B.lines.filter((l) => l.got > l.qty);
    const upd = el('input', { type: 'checkbox' }); upd.checked = !short.length;
    const go = el('button', { class: 'btn btn-primary', text: short.length ? '先入庫已到的' : '完成入庫' });
    go.addEventListener('click', async () => {
      go.disabled = true;
      try {
        const r = await X().api('recv.finish', { id: B.id, updateOrders: B.orders.length ? upd.checked : false });
        closeModal();
        fails = []; saveFails();
        X().toast(r.status + (r.orderMsg ? '；' + r.orderMsg : ''));
        openBatch(B.id);
      } catch (e) { X().toast(e.message); go.disabled = false; }
    });
    // 剛剛掃入失敗的：先列出來；補登記後數量會變，重新打開這個視窗
    const fb = fails.length ? failBox(async () => { try { B = await X().api('recv.get', { id: B.id }, { silent: true }); } catch (e) { /* 照舊 */ } closeModal(); finishForm(); }) : null;
    modal('完成入庫 ' + B.id, [
      fb ? el('div', { class: 'sv-hit miss' }, [el('b', { text: '剛剛掃入失敗 ' + fails.length + ' 筆' }), fb]) : null,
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

  /** 刪除：要輸入 delete 才能按（不能復原；作廢會留紀錄，刪除是整張不見） */
  function deleteForm() {
    const el = X().el;
    const nC = (B.cartons || []).length, nS = (B.serials || []).length;
    const inp = el('input', { maxlength: '20', placeholder: '輸入 delete', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': '輸入 delete 確認刪除' });
    const msg = el('p', { class: 'warn small', role: 'alert' });
    const go = el('button', { class: 'btn btn-danger', text: '永久刪除', disabled: true });
    inp.addEventListener('input', () => { go.disabled = inp.value.trim().toLowerCase() !== 'delete'; });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !go.disabled) go.click(); });
    go.addEventListener('click', async () => {
      go.disabled = true; msg.textContent = '刪除中…';
      try {
        await waitQ();
        const r = await X().api('recv.delete', { id: B.id, confirm: inp.value.trim() });
        try { localStorage.removeItem('gd_recv_fail_' + B.id); localStorage.removeItem('gd_recv_q_' + B.id); } catch (e) { /* 沒存過 */ }
        closeModal(); X().toast('已刪除 ' + r.id); B = null; openList();
      } catch (e) { msg.textContent = e.message; go.disabled = false; }
    });
    modal('刪除到貨單 ' + B.id, [
      el('div', { class: 'sv-hit miss' }, [el('b', { text: '刪除後不能復原' }),
        el('span', { class: 'small', text: '這張到貨單的明細' + (nC ? '、' + nC + ' 箱箱號和掃描紀錄' : '') + (nS ? '、' + nS + ' 個序號' : '') + '會全部刪掉。（只是不要這張、想留紀錄的話，用「作廢」）' })]),
      (B.status === '已完成' || B.status === '部分入庫') && (B.orders || []).length ? el('p', { class: 'warn small', text: '這張已經「' + B.status + '」：刪除不會改回訂貨單 ' + B.orders.join('、') + ' 的到貨狀態，請自己確認。' }) : null,
      field('確認刪除，請輸入 delete', inp), msg,
      el('div', { class: 'mact' }, [el('button', { class: 'btn btn-outline', text: '取消', onclick: closeModal }), go])]);
    setTimeout(() => inp.focus(), 50);
  }

  /* ---------- 匯出 Excel／寄信 ---------- */

  /* ---------- 匯出 Excel：可以勾要哪幾張表、每張表要哪些欄位（設定記在這台電腦） ---------- */

  /** 每張表的欄位定義：k＝代號、t＝欄名、w＝欄寬、v＝取值 */
  function sheetDefs() {
    const hasC = B.cartons && B.cartons.length;
    const dupOf = (c) => { const m = /重複登記 ×(\d+)/.exec(c.note || ''); return m ? Number(m[1]) : 0; };
    const stOf = (c) => (c.st || '未到') + (dupOf(c) ? '（重複登記 ×' + dupOf(c) + '）' : '') + (/明細外/.test(c.note || '') ? '（明細外）' : '');
    const defs = [{ k: 'info', t: '基本資料', kv: true, rows: () => [['到貨單號', B.id], ['品牌', B.brand], ['狀態', B.status], ['建立', B.at + ' ' + B.name], ['來源', B.src], ['訂貨單', B.orders.join('、')],
      ['完成', B.done ? B.done + ' ' + B.doneBy : ''], ['實到／應到', B.got + ' / ' + B.qty]].concat(hasC ? [['箱數', B.cartons.filter((c) => c.st).length + ' / ' + B.cartons.length]] : []).concat([['備註', B.note]]) }];
    if (hasC) {
      const boxesOf = (l) => B.cartons.filter((c) => c.items.some((x) => key(x.model) === key(l.model)));
      defs.push({ k: 'sum', t: '到貨摘要', list: () => B.lines, cols: [
        { k: 'model', t: '型號', w: 20, v: (l) => l.model }, { k: 'name', t: '品名', w: 34, v: (l) => l.name }, { k: 'qty', t: '應到', w: 8, v: (l) => l.qty },
        { k: 'got', t: '實到', w: 8, v: (l) => l.got }, { k: 'diff', t: '差異', w: 8, v: (l) => l.got - l.qty || '' },
        { k: 'boxes', t: '箱數', w: 8, v: (l) => boxesOf(l).length }, { k: 'boxGot', t: '已到箱數', w: 10, v: (l) => boxesOf(l).filter((c) => c.st).length },
        { k: 'sn', t: '序號數', w: 8, v: (l) => l.sn || '' }] });
      const rowsC = () => { const o = []; B.cartons.forEach((c) => c.items.forEach((x) => o.push({ c: c, x: x }))); return o; };
      defs.push({ k: 'box', t: '箱號明細', list: rowsC, cols: [
        { k: 'pallet', t: '棧板號', w: 20, v: (r) => r.c.pallet }, { k: 'carton', t: '箱號', w: 20, v: (r) => r.c.carton }, { k: 'so', t: '銷售單號', w: 12, v: (r) => r.x.so },
        { k: 'ref', t: '採購單號', w: 12, v: (r) => r.x.ref }, { k: 'model', t: '型號', w: 18, v: (r) => r.x.model }, { k: 'name', t: '品名', w: 30, v: (r) => r.x.name },
        { k: 'qty', t: '應到', w: 6, v: (r) => r.x.qty }, { k: 'got', t: '實到', w: 6, v: (r) => (r.c.st ? r.x.got : '') }, { k: 'st', t: '狀態', w: 16, v: (r) => stOf(r.c) },
        { k: 'at', t: '掃描時間', w: 16, v: (r) => r.c.at }, { k: 'by', t: '掃描人', w: 10, v: (r) => r.c.by }, { k: 'note', t: '備註', w: 30, v: (r) => r.c.note }] });
      const rowsM = () => { const o = []; B.cartons.filter((c) => !c.st).forEach((c) => c.items.forEach((x) => o.push({ c: c, x: x }))); return o; };
      defs.push({ k: 'miss', t: '未到箱號', list: rowsM, empty: '全部到齊', cols: [
        { k: 'pallet', t: '棧板號', w: 20, v: (r) => r.c.pallet }, { k: 'carton', t: '箱號', w: 20, v: (r) => r.c.carton }, { k: 'model', t: '型號', w: 18, v: (r) => r.x.model },
        { k: 'name', t: '品名', w: 30, v: (r) => r.x.name }, { k: 'qty', t: '數量', w: 8, v: (r) => r.x.qty }, { k: 'so', t: '銷售單號', w: 12, v: (r) => r.x.so }, { k: 'ref', t: '採購單號', w: 12, v: (r) => r.x.ref }] });
    } else {
      defs.push({ k: 'lines', t: '到貨明細', list: () => B.lines, cols: [
        { k: 'model', t: '型號', w: 18, v: (l) => l.model }, { k: 'name', t: '品名', w: 26, v: (l) => l.name }, { k: 'qty', t: '應到', w: 8, v: (l) => l.qty },
        { k: 'got', t: '實到', w: 8, v: (l) => l.got }, { k: 'diff', t: '差異', w: 8, v: (l) => l.got - l.qty || '' }, { k: 'sn', t: '序號', w: 10, v: (l) => (l.noSn ? '不用序號' : l.serials.length) }] });
    }
    const sns = () => (B.serials.length ? B.serials : B.lines.reduce((a, l) => a.concat(l.serials.map((x) => ({ model: l.model, serial: x, at: '', by: '' }))), []));
    defs.push({ k: 'sn', t: '序號清單', list: sns, empty: '（沒有掃序號）', cols: [
      { k: 'model', t: '型號', w: 18, v: (x) => x.model }, { k: 'serial', t: '序號', w: 22, v: (x) => x.serial }, { k: 'at', t: '掃入時間', w: 18, v: (x) => x.at }, { k: 'by', t: '掃入人', w: 10, v: (x) => x.by }] });
    return defs;
  }
  const XCFG = 'gd_recv_export';
  function xcfgLoad() {
    let c = {}; try { c = JSON.parse(localStorage.getItem(XCFG) || '{}') || {}; } catch (e) { c = {}; }
    const kind = B.cartons && B.cartons.length ? 'c' : 'n';
    return c[kind] || null;
  }
  function xcfgSave(v) {
    let c = {}; try { c = JSON.parse(localStorage.getItem(XCFG) || '{}') || {}; } catch (e) { c = {}; }
    c[B.cartons && B.cartons.length ? 'c' : 'n'] = v;
    try { localStorage.setItem(XCFG, JSON.stringify(c)); } catch (e) { /* 存不了就算了 */ }
  }
  /** 預設：全部的表、全部的欄位；序號清單只有掃過序號才勾 */
  function xcfgDefault() {
    const o = { sheets: {}, cols: {} };
    sheetDefs().forEach((d) => { o.sheets[d.k] = d.k === 'sn' ? !!B.serials.length || !(B.cartons && B.cartons.length) : true; if (d.cols) o.cols[d.k] = d.cols.map((x) => x.k); });
    return o;
  }
  async function buildXlsx(cfg) {
    cfg = cfg || xcfgLoad() || xcfgDefault();
    await S().loadScript('lib/xlsx.full.min.js');
    const XL = window.XLSX, wb = XL.utils.book_new();
    let n = 0;
    sheetDefs().forEach((d) => {
      if (!cfg.sheets[d.k]) return;
      let aoa, widths;
      if (d.kv) { aoa = d.rows(); widths = [12, 40]; }
      else {
        const pick = cfg.cols[d.k] && cfg.cols[d.k].length ? d.cols.filter((x) => cfg.cols[d.k].indexOf(x.k) >= 0) : d.cols;
        const list = d.list();
        aoa = [pick.map((x) => x.t)].concat(list.length ? list.map((r) => pick.map((x) => { const v = x.v(r); return v === undefined || v === null ? '' : v; })) : [[d.empty || '']]);
        widths = pick.map((x) => x.w);
      }
      const ws = XL.utils.aoa_to_sheet(aoa); ws['!cols'] = widths.map((w) => ({ wch: w }));
      XL.utils.book_append_sheet(wb, ws, d.t); n++;
    });
    if (!n) throw new Error('至少要勾一張表');
    return { wb: wb, name: '到貨入庫_' + B.id + (B.brand ? '_' + B.brand.replace(/[^\w一-龥-]/g, '') : '') + '.xlsx' };
  }
  /** 匯出視窗：勾表、勾欄位 → 下載（寄信也用同一份設定） */
  function exportXlsx() {
    const el = X().el;
    const cfg = xcfgLoad() || xcfgDefault(), defs = sheetDefs();
    defs.forEach((d) => { if (cfg.sheets[d.k] === undefined) cfg.sheets[d.k] = true; if (d.cols && !cfg.cols[d.k]) cfg.cols[d.k] = d.cols.map((x) => x.k); });
    const chip = (on, text, fn) => { const b = el('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), text: (on ? '✓ ' : '') + text, 'aria-pressed': String(on) });
      b.addEventListener('click', () => { const v = fn(); b.classList.toggle('on', v); b.textContent = (v ? '✓ ' : '') + text; b.setAttribute('aria-pressed', String(v)); }); return b; };
    const body = el('div', { class: 'rv-xp' });
    const colBoxes = {};
    body.appendChild(el('div', { class: 'label', text: '要哪幾張表' }));
    body.appendChild(el('div', { class: 'chips' }, defs.map((d) => chip(cfg.sheets[d.k], d.t, () => { cfg.sheets[d.k] = !cfg.sheets[d.k]; if (colBoxes[d.k]) colBoxes[d.k].hidden = !cfg.sheets[d.k]; return cfg.sheets[d.k]; }))));
    defs.filter((d) => d.cols).forEach((d) => {
      const box = el('div', { class: 'rv-xp-sh' }, [el('div', { class: 'label', text: d.t + '要哪些欄位' }),
        el('div', { class: 'chips' }, d.cols.map((c) => chip(cfg.cols[d.k].indexOf(c.k) >= 0, c.t, () => {
          const a = cfg.cols[d.k], i = a.indexOf(c.k); if (i >= 0) a.splice(i, 1); else a.push(c.k); return a.indexOf(c.k) >= 0; })))]);
      box.hidden = !cfg.sheets[d.k];
      colBoxes[d.k] = box; body.appendChild(box);
    });
    const msg = el('p', { class: 'warn small', role: 'alert' });
    const go = el('button', { class: 'btn btn-primary', text: '下載 Excel' });
    go.addEventListener('click', async () => {
      msg.textContent = '';
      if (!defs.some((d) => cfg.sheets[d.k])) { msg.textContent = '至少要勾一張表'; return; }
      const emptyT = defs.filter((d) => d.cols && cfg.sheets[d.k] && !cfg.cols[d.k].length).map((d) => d.t);
      if (emptyT.length) { msg.textContent = emptyT.join('、') + '至少要勾一個欄位'; return; }
      xcfgSave(cfg);
      go.disabled = true; go.textContent = '產生中…';
      try { await refreshSerials(); const r = await buildXlsx(cfg); window.XLSX.writeFile(r.wb, r.name); closeModal(); }
      catch (e) { msg.textContent = '匯出失敗：' + e.message; go.disabled = false; go.textContent = '下載 Excel'; }
    });
    modal('匯出 Excel', [body, el('p', { class: 'muted small', text: '勾的設定會記在這台電腦，「寄信」附的 Excel 也用同一份設定。' }), msg,
      el('div', { class: 'mact' }, [el('button', { class: 'btn btn-ghost', text: '恢復預設（全部）', onclick: () => { xcfgSave(xcfgDefault()); closeModal(); exportXlsx(); } }),
        el('button', { class: 'btn btn-outline', text: '取消', onclick: closeModal }), go])]);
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
      el('p', { class: 'muted small', text: '附件是這張到貨單的 Excel，內容照「匯出 Excel」裡勾的表和欄位。' }), msg,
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

  window.addEventListener('beforeunload', (e) => { if (queue.length || cq.length) { e.preventDefault(); e.returnValue = ''; } });

  window.GDRecv = {
    open(container, id) { box = container; if (id) openBatch(decodeURIComponent(id)); else { if (!L) openList(); else openList(); } },
    close() { closeModal(); if (window.GDScan) window.GDScan.stop(); if (queue.length) flush(); }
  };
})();
