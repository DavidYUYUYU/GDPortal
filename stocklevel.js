/* GD 業務總入口 — 庫存水位頁面 v0.7.0
 * 資料只放記憶體，不寫進瀏覽器儲存。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  let box = null, R = null, filter = '需要注意', q = '';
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
    const body = el('div', { class: 'panel sv-body' });
    box.appendChild(body);
    const cnt = {}; R.rows.forEach((r) => { cnt[r.status] = (cnt[r.status] || 0) + 1; });

    body.appendChild(el('p', { class: 'muted small', text: '業績表：' + R.salesFile + '｜庫存表 ' + (R.stkStamp || R.stkDate) + '｜' + R.year + ' 年已過 ' + R.months + ' 個月｜預設交期 ' + R.defMonths + ' 個月' + (R.buffer ? '＋緩衝 ' + R.buffer : '') }));
    if (!R.stkToday) body.appendChild(el('p', { class: 'alert-bar', role: 'alert', text: '⚠ 庫存表還停在 ' + (R.stkStamp || R.stkDate) + '，應該要有 ' + R.stkExpected + ' 的，水位計算可能不準' }));
    body.appendChild(el('div', { class: 'stats' }, [
      stat(cnt['低於水位'], '低於水位', 'bad'), stat(cnt['接近水位'], '接近水位', 'hi'),
      stat(cnt['正常'], '正常'), stat(cnt['今年無銷售'], '今年無銷售')
    ]));
    if (R.notFound) body.appendChild(el('p', { class: 'muted small', text: '有 ' + R.notFound + ' 個今年有賣的型號在庫存表找不到（庫存當 0 計算），可能是寫法不同。' }));

    const FILTERS = ['需要注意', '低於水位', '接近水位', '正常', '今年無銷售', '全部'];
    body.appendChild(el('div', { class: 'chips' }, FILTERS.map((f) =>
      el('button', { class: 'chip' + (filter === f ? ' on' : ''), text: f, onclick: () => { filter = f; render(); } }))));
    const input = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋型號', value: q, maxlength: '60', 'aria-label': '搜尋型號', autocomplete: 'off', autocapitalize: 'off' });
    body.appendChild(input);
    body.appendChild(el('div', { class: 'admin-act' }, [el('button', { class: 'btn btn-outline', text: '匯出待補貨清單（CSV）', onclick: exportCsv })]));
    const list = el('div', { class: 'rows' });
    body.appendChild(list);

    function draw() {
      list.textContent = '';
      let rows = R.rows.filter((r) => filter === '全部' ? true : filter === '需要注意' ? (r.status === '低於水位' || r.status === '接近水位') : r.status === filter);
      const toks = q.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (toks.length) rows = X().rank(rows, toks, (r) => [[r.model, 2]], 300).map((h) => h.it);
      if (!rows.length) { list.appendChild(el('p', { class: 'muted small', text: '沒有符合的型號' })); return; }
      rows.slice(0, 300).forEach((r) => list.appendChild(card(r)));
    }
    let t; input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { q = input.value; draw(); }, 150); });
    draw();

    if (R.disc.length) {
      body.appendChild(el('div', { class: 'label', text: '停產但還有庫存（' + R.disc.length + '）' }));
      body.appendChild(el('div', { class: 'rows' }, R.disc.map((d) => el('div', { class: 'row' }, [el('span', { text: d.model }), el('span', { class: 'row-r', text: '庫存 ' + d.stock })]))));
    }
  }

  function stat(n, label, cls) {
    const el = X().el;
    return el('div', { class: 'stat' + (cls && n ? ' ' + cls : '') }, [el('b', { text: String(n || 0) }), el('span', { class: 'muted small', text: label })]);
  }

  function card(r) {
    const el = X().el;
    const pct = r.safety > 0 ? Math.min(100, Math.round(r.stock / r.safety * 100)) : 100;
    return el('div', { class: 'lrow' + (r.status === '低於水位' ? ' late' : '') }, [
      el('div', { class: 'lrow-top' }, [el('b', { text: r.model }), el('span', { class: 'stag ' + ST[r.status], text: r.status }),
        r.manual ? el('span', { class: 'stag', text: '手動水位' }) : null]),
      el('div', { class: 'bar', role: 'img', 'aria-label': '庫存 ' + r.stock + '，水位 ' + r.safety },
        [el('span', { class: 'bar-in ' + (ST[r.status] || ''), style: 'width:' + pct + '%' })]),
      el('div', { class: 'small', text: '庫存 ' + r.stock + '／水位 ' + r.safety + (r.gap ? '｜缺 ' + r.gap : '') + '｜可撐 ' + (r.cover === null ? '—' : r.cover + ' 個月') }),
      el('div', { class: 'muted small', text: '今年 ' + r.yq + ' 台（去年 ' + r.last + '）｜月均 ' + r.avg + '｜交期 ' + r.lead + ' 個月' + (r.found ? '' : '｜庫存表找不到') })
    ]);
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

  window.GDStockLevel = { open: open, close() {} };
})();
