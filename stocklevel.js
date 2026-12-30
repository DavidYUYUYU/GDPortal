/* GD 業務總入口 — 庫存水位頁面 v1.7.2（只算可賣的倉）
 * 資料只放記憶體，不寫進瀏覽器儲存。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  let box = null, R = null, filter = '需要注意', q = '', sortBy = 'gap';
  const openCfg = {};   // 哪些型號的設定區是打開的
  const ST = { 低於水位: 'bad', 接近水位: 'busy', 正常: 'ok', 今年無銷售: 'muted' };

  async function open(container) {
    box = container;
    const el = X().el;
    box.textContent = '';
    box.appendChild(header());
    box.appendChild(el('p', { class: 'muted', text: '計算中（讀業績表與庫存表，第一次約 5～10 秒）…' }));
    try { R = await X().api('stock.level'); } catch (e) {
      box.textContent = ''; box.appendChild(header());
      box.appendChild(el('p', { class: 'warn', text: '讀取失敗：' + e.message })); return;
    }
    if (R.error) {
      box.textContent = ''; box.appendChild(header());
      box.appendChild(el('div', { class: 'panel sv-body' }, [
        el('p', { class: 'warn', text: R.error }),
        R.canUpload ? el('button', { class: 'btn btn-primary', text: '上傳業績表', onclick: uploadForm }) : null
      ]));
      return;
    }
    render();
  }

  function header() {
    const el = X().el;
    return el('div', { class: 'sv-head' }, [
      el('button', { class: 'btn btn-outline', text: '← 首頁', onclick: () => { location.hash = ''; } }),
      el('h1', { text: '庫存水位' }),
      el('button', { class: 'btn btn-ghost', text: '重新計算', onclick: () => open(box) })
    ]);
  }

  function render() {
    const el = X().el;
    box.textContent = '';
    box.appendChild(header());
    const body = el('div', { class: 'panel sv-body sl-page' });
    applyStyle(body, (X().site() || {}).card || {});
    box.appendChild(body);
    const cnt = {}; R.rows.forEach((r) => { cnt[r.status] = (cnt[r.status] || 0) + 1; });

    if (R.canUpload) body.appendChild(el('div', { class: 'admin-act' }, [el('button', { class: 'btn btn-outline', text: '⬆ 上傳業績表', onclick: uploadForm })]));
    body.appendChild(el('p', { class: 'muted small', text: '業績表：' + R.salesFile + '｜庫存表 ' + (R.stkStamp || R.stkDate) + '｜' + R.year + ' 年已過 ' + R.months + ' 個月｜預設交期 ' + R.defMonths + ' 個月' + (R.buffer ? '＋緩衝 ' + R.buffer : '') }));
    if (R.salesWarn) body.appendChild(el('p', { class: 'alert-bar', role: 'alert', text: '⚠ ' + R.salesWarn }));
    if (!R.stkToday) body.appendChild(el('p', { class: 'alert-bar', role: 'alert', text: '⚠ 庫存表還停在 ' + (R.stkStamp || R.stkDate) + '，應該要有 ' + R.stkExpected + ' 的，水位計算可能不準' }));
    body.appendChild(el('div', { class: 'stats' }, [
      stat(cnt['低於水位'], '低於水位', 'bad'), stat(cnt['接近水位'], '接近水位', 'hi'),
      stat(cnt['正常'], '正常'), stat(cnt['今年無銷售'], '今年無銷售')
    ]));
    body.appendChild(whPanel());
    body.appendChild(rulePanel());
    if (R.notFound) body.appendChild(el('p', { class: 'muted small', text: '有 ' + R.notFound + ' 個今年有賣的型號在庫存表找不到（庫存當 0 計算），可能是寫法不同。' }));

    const FILTERS = ['需要注意', '低於水位', '接近水位', '正常', '今年無銷售', '全部'];
    body.appendChild(el('div', { class: 'chips' }, FILTERS.map((f) =>
      el('button', { class: 'chip' + (filter === f ? ' on' : ''), text: f, onclick: () => { filter = f; render(); } }))));
    const input = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋型號', value: q, maxlength: '60', 'aria-label': '搜尋型號', autocomplete: 'off', autocapitalize: 'off' });
    body.appendChild(input);
    const SORTS = [['gap', '缺最多'], ['cover', '可撐最短'], ['yq', '今年賣最多'], ['model', '型號']];
    const sortBox = el('div', { class: 'sl-sort', role: 'group', 'aria-label': '排序' }, [el('span', { class: 'small muted', text: '排序：' })].concat(SORTS.map((o) =>
      el('button', { class: 'chip' + (sortBy === o[0] ? ' on' : ''), 'aria-pressed': String(sortBy === o[0]), text: o[1], onclick: () => { sortBy = o[0]; render(); } }))));
    body.appendChild(el('div', { class: 'sl-tools' }, [sortBox, el('button', { class: 'btn btn-outline btn-sm', text: '匯出待補貨清單（CSV）', onclick: exportCsv })]));
    const list = el('div', { class: 'rows' });
    body.appendChild(list);

    function draw() {
      list.textContent = '';
      let rows = R.rows.filter((r) => filter === '全部' ? true : filter === '需要注意' ? (r.status === '低於水位' || r.status === '接近水位') : r.status === filter);
      const toks = q.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (toks.length) rows = X().rank(rows, toks, (r) => [[r.model, 2]], 300).map((h) => h.it);
      else rows = rows.slice().sort(SORTER[sortBy]);
      if (!rows.length) { list.appendChild(el('p', { class: 'muted small', text: '沒有符合的型號' })); return; }
      rows.slice(0, 300).forEach((r) => list.appendChild(card(r)));
    }
    let t; input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { q = input.value; draw(); }, 150); });
    draw();

    if (R.disc.length) {
      body.appendChild(el('div', { class: 'label', text: '停產但還有庫存（' + R.disc.length + '）' }));
      body.appendChild(el('p', { class: 'muted small', text: '全部停產型號都比對（不只今年有賣的），跟停產清單頁同一套；黃色＝台灣版對應，請確認。' }));
      body.appendChild(el('div', { class: 'rows' }, R.disc.map((d) => el('div', { class: 'row' }, [
        el('span', {}, [d.model, d.tw ? el('span', { class: 'eol-tw', text: '台灣版對應' }) : null,
          d.match && d.match.length && (d.tw || d.match[0].replace(/[\s\-_]/g, '').toUpperCase() !== d.model.replace(/[\s\-_]/g, '').toUpperCase()) ? el('span', { class: 'muted small', text: '　對到 ' + d.match.join('、') }) : null]),
        el('span', { class: 'row-r', text: '庫存 ' + d.stock })]))));
    }
  }

  /** 哪些倉的庫存算進水位：只計可賣的倉，借出、維修、樣品等不算 */
  function whPanel() {
    const el = X().el, W = R.warehouses || [];
    if (!W.length) return el('p', { class: 'muted small', text: '庫存表沒有倉庫欄，全部數量都算進水位。' });
    const on = W.filter((w) => w.on), off = W.filter((w) => !w.on);
    const d = el('details', { class: 'help' }, [el('summary', { text: '計入水位的倉庫：' + (on.map((w) => w.name).join('、') || '（沒有）') + (off.length ? '　｜不計入：' + off.map((w) => w.name).join('、') : '') })]);
    d.appendChild(el('p', { class: 'muted small', text: (R.whCustom ? '目前是自訂的倉庫清單。' : '目前是預設：名稱有「借、維修、不良、報廢、樣品、展示、寄賣、待驗、退貨」的倉不算，其他都算。') + '數量是這份庫存表各倉的總數。查價頁的庫存也照這個算。' }));
    const cks = W.map((w) => { const c = el('input', { type: 'checkbox', 'aria-label': '計入 ' + w.name }); c.checked = w.on; c.disabled = !R.canWh; return [w, c]; });
    d.appendChild(el('div', { class: 'whgrid' }, cks.map((x) => el('label', { class: 'ck' }, [x[1], x[0].name + '（' + x[0].qty + '）']))));
    if (R.canWh) {
      const save = async (reset) => {
        try {
          await X().api('stock.whSave', { list: cks.filter((x) => x[1].checked).map((x) => x[0].name), reset: !!reset });
          X().toast('已儲存，重新計算中…'); open(box);
        } catch (e) { X().toast(e.message); }
      };
      d.appendChild(el('div', { class: 'admin-act' }, [el('button', { class: 'btn btn-primary', text: '儲存並重新計算', onclick: () => save(false) }),
        R.whCustom ? el('button', { class: 'btn btn-ghost', text: '改回預設', onclick: () => save(true) }) : null]));
    } else d.appendChild(el('p', { class: 'muted small', text: '要改請找管理者。' }));
    if (off.length && !R.whCustom) d.open = false;
    return d;
  }

  const cv = (r) => (r.cover === null ? 1e9 : r.cover);
  const SORTER = {
    gap: (a, b) => b.gap - a.gap || cv(a) - cv(b),
    cover: (a, b) => cv(a) - cv(b) || b.gap - a.gap,
    yq: (a, b) => b.yq - a.yq,
    model: (a, b) => a.model.localeCompare(b.model)
  };

  /** 「網站外觀」設定的庫存水位顏色 → CSS 變數（用 element.style，網頁安全設定不允許 style 屬性） */
  function applyStyle(node, c) {
    const V = { slHead: '--sl-head', slHeadInk: '--sl-head-ink', slNum: '--sl-num', slBad: '--sl-bad', slNear: '--sl-near', slOk: '--sl-ok', slCfgBg: '--sl-cfg-bg', slCfgInk: '--sl-cfg-ink', slName: '--sl-name' };
    Object.keys(V).forEach((k) => { if (/^#[0-9a-fA-F]{6}$/.test(c[k] || '')) node.style.setProperty(V[k], c[k]); else node.style.removeProperty(V[k]); });
    if (c.slNumSize) node.style.setProperty('--sl-num-size', c.slNumSize + 'px');
    if (c.slNameSize) node.style.setProperty('--sl-name-size', c.slNameSize + 'px');
  }

  function stat(n, label, cls) {
    const el = X().el;
    return el('div', { class: 'stat' + (cls && n ? ' ' + cls : '') }, [el('b', { text: String(n || 0) }), el('span', { class: 'muted small', text: label })]);
  }

  function card(r) {
    const el = X().el;
    const pct = r.safety > 0 ? Math.min(100, Math.round(r.stock / r.safety * 100)) : 100;
    const lvl = r.status === '低於水位' ? 'bad' : r.status === '接近水位' ? 'near' : r.status === '正常' ? 'ok' : 'muted';
    const bar = el('span', { class: 'sl-bar-in ' + lvl }); bar.style.width = pct + '%';
    const cell = (label, val, unit, cls) => el('div', { class: 'sl-c' }, [
      el('div', { class: 'sl-h', text: label }),
      el('div', { class: 'sl-v' + (cls ? ' ' + cls : '') }, [String(val), unit ? el('small', { text: unit }) : null])
    ]);
    const c = el('div', { class: 'sl-card ' + lvl }, [
      el('div', { class: 'sl-top' }, [el('b', { class: 'sl-name', text: r.model }), el('span', { class: 'sl-tag ' + lvl, text: r.status }),
        r.manual ? el('span', { class: 'sl-tag', text: '手動水位' }) : null]),
      el('div', { class: 'sl-bar', role: 'img', 'aria-label': '庫存 ' + r.stock + '，水位 ' + r.safety }, [bar]),
      el('div', { class: 'sl-grid' }, [
        cell('庫存', r.stock, '', r.stock < r.safety ? 'bad' : ''),
        cell('水位', r.safety, r.manual ? '手動' : ''),
        cell('缺', r.gap || '—', '', r.gap ? 'bad' : ''),
        cell('可撐', r.cover === null ? '—' : r.cover, r.cover === null ? '' : '個月', r.cover !== null && r.cover < r.lead ? 'bad' : ''),
        cell('今年', r.yq, '台'),
        cell('去年', r.last, '台'),
        cell('月均', r.avg, '台'),
        cell('交期', r.lead, '個月・' + (r.leadFrom || '預設'))
      ]),
      r.found ? null : el('p', { class: 'small warn sl-nf', text: '庫存表找不到這個型號，庫存當 0 計算' })
    ]);
    if (R.canCfg) {
      const open = !!openCfg[r.model];
      const band = el('div', { class: 'sl-cfg' + (open ? ' open' : '') });
      const btn = el('button', { type: 'button', class: 'sl-cfg-btn', 'aria-expanded': String(open), text: open ? '▲ 收起設定' : '⚙ 設定交期／水位' });
      btn.addEventListener('click', () => { openCfg[r.model] = !openCfg[r.model]; c.replaceWith(card(r)); });
      band.appendChild(btn);
      if (open) band.appendChild(cfgForm(r, () => { openCfg[r.model] = false; c.replaceWith(card(r)); }));
      c.appendChild(band);
    }
    return c;
  }

  /** 卡片下方展開的設定表單：只改這個型號，或改成「系列*」套用整個系列 */
  function cfgForm(r, onClose) {
    const el = X().el;
    const rule = (R.rules || []).find((x) => x.name === (r.leadFrom || r.model)) || (R.rules || []).find((x) => x.name === r.model) || {};
    const name = el('input', { type: 'text', value: rule.name || r.model, maxlength: '60', 'aria-label': '套用到' });
    const lead = el('input', { type: 'number', min: '0', max: '24', step: '0.5', value: rule.lead === null || rule.lead === undefined ? '' : rule.lead, placeholder: '預設 ' + R.defMonths, 'aria-label': '交期月數' });
    const man = el('input', { type: 'number', min: '0', step: '1', value: rule.manual === null || rule.manual === undefined ? '' : rule.manual, placeholder: '自動算', 'aria-label': '手動安全水位' });
    const note = el('input', { type: 'text', value: rule.note || '', maxlength: '80', placeholder: '例如：原廠缺貨、年底檔期', 'aria-label': '備註' });
    const sync = () => { const series = /\*$/.test(name.value.trim()); man.disabled = series; if (series) man.value = ''; };
    name.addEventListener('input', sync); sync();
    const save = async (del) => {
      try {
        await X().api('stock.cfgSave', { name: name.value, lead: lead.value, manual: man.value, note: note.value, del: !!del });
        openCfg[r.model] = false;
        X().toast(del ? '已清除，重新計算中…' : '已儲存，重新計算中…'); open(box);
      } catch (e) { X().toast(e.message); }
    };
    const f = el('div', { class: 'slcfg' }, [
      el('label', { class: 'small' }, ['套用到（結尾加 * ＝整個系列，例如 SE215*）', name]),
      el('div', { class: 'chips' }, [
        el('button', { class: 'chip', text: '只改 ' + r.model, onclick: () => { name.value = r.model; sync(); } }),
        r.leadFrom && r.leadFrom !== r.model ? el('button', { class: 'chip', text: '改整個 ' + r.leadFrom, onclick: () => { name.value = r.leadFrom; sync(); } }) : null
      ]),
      el('div', { class: 'slcfg-2' }, [
        el('label', { class: 'small' }, ['交期（月）', lead]),
        el('label', { class: 'small' }, ['手動安全水位（填了就不套公式）', man])
      ]),
      el('label', { class: 'small' }, ['備註', note]),
      el('div', { class: 'admin-act' }, [
        el('button', { class: 'btn btn-primary btn-sm', text: '儲存', onclick: () => save(false) }),
        rule.name ? el('button', { class: 'btn btn-ghost btn-sm', text: '清除這條設定', onclick: () => save(true) }) : null,
        el('button', { class: 'btn btn-ghost btn-sm', text: '取消', onclick: onClose })
      ])
    ]);
    setTimeout(() => lead.focus(), 0);
    return f;
  }

  /** 全部手動設定一覽 */
  function rulePanel() {
    const el = X().el, L = R.rules || [];
    const d = el('details', { class: 'help' }, [el('summary', { text: '手動設定的型號（' + L.length + '）｜沒設的用預設交期 ' + R.defMonths + ' 個月' })]);
    if (!L.length) { d.appendChild(el('p', { class: 'muted small', text: '還沒有。在下面任一型號按「⚙ 設定交期／水位」就能設定。' })); return d; }
    d.appendChild(el('table', { class: 'itbl' }, [
      el('thead', {}, [el('tr', {}, ['型號／系列', '交期', '手動水位', '備註', ''].map((t) => el('th', { text: t })))]),
      el('tbody', {}, L.map((x) => el('tr', {}, [
        el('td', { text: x.name }), el('td', { text: x.lead === null ? '預設' : x.lead + ' 個月' }),
        el('td', { text: x.manual === null ? '自動' : String(x.manual) }), el('td', { class: 'muted small', text: x.note || '' }),
        el('td', {}, [R.canCfg ? el('button', { class: 'btn btn-ghost btn-sm', text: '刪除', onclick: async () => {
          if (!confirm('刪除「' + x.name + '」的設定？')) return;
          try { await X().api('stock.cfgSave', { name: x.name, del: true }); X().toast('已刪除，重新計算中…'); open(box); } catch (e) { X().toast(e.message); }
        } }) : null])
      ])))
    ]));
    return d;
  }

  function exportCsv() {
    const rows = R.rows.filter((r) => r.status === '低於水位' || r.status === '接近水位');
    const head = ['狀態', '型號', '目前庫存', '安全水位', '缺口', '月均', '可撐月數', '交期月數', '今年銷量', '去年銷量'];
    const esc = (v) => { let s = String(v === null ? '' : v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const csv = '\ufeff' + [head].concat(rows.map((r) => [r.status, r.model, r.stock, r.safety, r.gap, r.avg, r.cover, r.lead, r.yq, r.last]))
      .map((r) => r.map(esc).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = '待補貨清單_' + (R.stkStamp || R.stkDate) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /* ---------- 上傳業績表：在這台電腦解密、彙總，只送型號×年×類別×數量 ---------- */

  function uploadForm() {
    const el = X().el;
    const fileIn = el('input', { type: 'file', id: 'su-file', accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const pw = el('input', { type: 'password', id: 'su-pw', autocomplete: 'off', maxlength: '100', placeholder: '沒有密碼就空白' });
    const status = el('p', { class: 'muted small', role: 'status', text: '' });
    const preview = el('div', {});
    const go = el('button', { class: 'btn btn-primary', text: '讀取' });
    let got = null, fname = '';
    go.addEventListener('click', async () => {
      const f = fileIn.files && fileIn.files[0];
      if (!f) { X().toast('請先選檔案'); return; }
      go.disabled = true; preview.textContent = ''; got = null;
      status.className = 'muted small'; status.textContent = '讀取中…';
      try {
        got = await window.GDSalesFile.read(f, pw.value, (t) => { status.textContent = t; });
        fname = f.name;
        pw.value = '';   // 用完就清掉，不留在畫面上
        status.textContent = '讀取完成，請確認下面的欄位對不對，再按「確認上傳」。';
        const yrs = Object.keys(got.years).sort().reverse().slice(0, 3);
        preview.appendChild(el('div', { class: 'label', text: '抓到的欄位' }));
        preview.appendChild(el('p', { class: 'small', text: Object.keys(got.map).filter((k) => got.map[k]).map((k) => k + ' ← ' + got.map[k]).join('｜') }));
        preview.appendChild(el('p', { class: 'small', text: '明細 ' + got.lines.toLocaleString() + ' 行 → 彙總成 ' + got.rows.length.toLocaleString() + ' 筆（型號×年×類別）' }));
        preview.appendChild(el('p', { class: 'small', text: yrs.map((y) => y + ' 年共 ' + Math.round(got.years[y]).toLocaleString() + ' 台').join('｜') }));
        preview.appendChild(el('p', { class: 'muted small', text: '只會上傳型號、年份、類別、數量；客戶、業務、金額都不會離開這台電腦。' }));
        const up = el('button', { class: 'btn btn-primary', text: '確認上傳', onclick: async () => {
          up.disabled = true; status.textContent = '上傳中…';
          try {
            await X().api('stock.salesUpload', { file: fname, map: got.map, rows: got.rows });
            closeModal(); X().toast('已更新業績資料，重新計算水位'); open(box);
          } catch (e) { status.className = 'warn small'; status.textContent = '上傳失敗：' + e.message; up.disabled = false; }
        } });
        preview.appendChild(el('div', { class: 'mact' }, [up]));
      } catch (e) {
        status.className = 'warn small'; status.textContent = e.message;
        if (e.needPw) pw.focus();
      }
      go.disabled = false;
    });
    modal('上傳業績表', [
      el('p', { class: 'muted small', text: '選每週的業績表（.xlsx）。有密碼就輸入密碼：解密在你的瀏覽器裡做，密碼不會傳出去、也不會被記住。' }),
      el('div', { class: 'field' }, [el('label', { for: 'su-file', text: '業績表檔案' }), fileIn]),
      el('div', { class: 'field' }, [el('label', { for: 'su-pw', text: '檔案密碼' }), pw]),
      el('div', { class: 'mact' }, [el('button', { class: 'btn btn-ghost', text: '取消', onclick: closeModal }), go]),
      status, preview
    ]);
    pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') go.click(); });
  }

  function modal(title, kids) {
    const el = X().el;
    closeModal();
    const m = el('div', { id: 'sl-modal', class: 'drawer-bg', onclick: (e) => { if (e.target.id === 'sl-modal') closeModal(); } }, [
      el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [
        el('div', { class: 'drawer-head' }, [el('h2', { text: title }), el('button', { class: 'icon-btn', 'aria-label': '關閉', text: '✕', onclick: closeModal })])
      ].concat(kids))
    ]);
    document.body.appendChild(m);
  }
  function closeModal() { const m = document.getElementById('sl-modal'); if (m) m.remove(); }

  window.GDStockLevel = { open: open, close() { closeModal(); }, applyStyle: applyStyle, card: (r) => { const keep = R; R = R || { canCfg: false }; const c = card(r); R = keep; return c; } };
})();
