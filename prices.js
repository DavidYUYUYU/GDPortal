/* GD 業務總入口 — 查價頁面 v1.4.0（國外落地價換算、國外平台連結、管理者手動新增價格；找不到時可查原因；開著超過 5 分鐘自動重讀）
 * 價格只存在記憶體（不寫進瀏覽器儲存），登出或關閉分頁就消失。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  let box = null, q = '', showAdv = false;

  const money = (n) => (n === null || n === undefined || isNaN(n) ? '—' : 'NT$' + Math.round(n).toLocaleString('en-US'));

  async function open(container) {
    box = container;
    const el = X().el;
    box.textContent = '';
    box.appendChild(header());
    box.appendChild(el('p', { class: 'muted', text: '讀取價格表…' }));
    // 頁面開著超過 5 分鐘，價格表可能改過了：重新讀
    const old = X().prices();
    if (old && Date.now() - (old.loadedAt || 0) > 5 * 60 * 1000) X().dropPrices();
    try { await X().loadPrices(); } catch (e) {
      box.textContent = ''; box.appendChild(header());
      box.appendChild(el('p', { class: 'warn', text: '讀取失敗：' + e.message })); return;
    }
    render();
  }

  function header() {
    const el = X().el;
    return el('div', { class: 'sv-head' }, [
      el('button', { class: 'btn btn-outline', text: '← 首頁', onclick: () => { location.hash = ''; } }),
      el('h1', { text: '查價' }),
      el('button', { class: 'btn btn-ghost', text: '重新讀取', onclick: async () => { X().dropPrices(); open(box); } })
    ]);
  }

  function render() {
    const el = X().el, P = X().prices();
    box.textContent = '';
    box.appendChild(header());
    const body = el('div', { class: 'panel sv-body' });
    box.appendChild(body);
    body.appendChild(el('p', { class: 'muted small', text: P.file + '｜更新 ' + P.updated + '｜' + P.items.length + ' 個型號' + (P.hasStock ? '｜庫存 ' + P.stkStamp : '') }));
    if (P.hasStock && !P.stkToday) body.appendChild(el('p', { class: 'alert-bar', role: 'alert', text: '⚠ 庫存表還停在 ' + P.stkStamp + '，應該要有 ' + P.stkExpected + ' 的，下面的庫存可能不準' }));
    const input = el('input', { type: 'search', class: 'sv-q', placeholder: '打型號或品名，例如 sm58、glxd', maxlength: '60', value: q, 'aria-label': '搜尋型號', autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'search' });
    body.appendChild(input);
    if (P.canSI) {
      const adv = el('input', { type: 'checkbox', id: 'p-adv' }); adv.checked = showAdv;
      adv.addEventListener('change', () => { showAdv = adv.checked; draw(); });
      body.appendChild(el('label', { class: 'ck', for: 'p-adv' }, [adv, '顯示成本與毛利（只有你看得到）']));
      body.appendChild(el('p', { class: 'muted small', text: 'SI 規則：比經銷價至少高 ' + P.si.floor + '%，依序試 ' + P.si.steps.join('、') + '，取到 ' + P.si.unit + ' 元（' + ({ ceil: '無條件進位', round: '四捨五入', floor: '無條件捨去' }[P.si.mode]) + '）' }));
    }
    const form = el('div');
    body.appendChild(form);
    if (P.canEdit) body.appendChild(el('div', { class: 'admin-act' }, [el('button', { class: 'btn btn-outline', text: '＋ 手動新增價格', onclick: () => editForm(form, null, q.trim()) })]));
    const list = el('div', { class: 'rows' });
    body.appendChild(list);

    function draw() {
      list.textContent = '';
      const toks = q.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (!toks.length) { list.appendChild(el('p', { class: 'muted small', text: '輸入型號開始查價' })); return; }
      const hits = X().rank(P.items, toks, (it) => [[it.model, 2], [it.name, 1], [it.cat, 1]], 30);
      if (!hits.length) {
        list.appendChild(el('p', { class: 'muted small', text: '找不到符合的型號。剛改過價格表的話，先按右上角「重新讀取」。' }));
        if (P.canEdit) list.appendChild(el('button', { class: 'btn btn-outline', text: '＋ 手動新增「' + q.trim().slice(0, 30) + '」的價格', onclick: () => editForm(form, null, q.trim()) }));
        if (X().isAdmin()) list.appendChild(whyBox(q.trim()));
        return;
      }
      hits.forEach((h) => list.appendChild(card(h.it, h.m.fuzzy, P.canSI, form)));
    }
    let t;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { q = input.value; draw(); }, 150); });
    draw();
    input.focus();
  }

  /** 管理者：查價格表裡這個字為什麼沒被讀進來 */
  function whyBox(text) {
    const el = X().el;
    const out = el('div', { class: 'why' });
    const btn = el('button', { class: 'btn btn-outline', text: '查原因：價格表裡的「' + text.slice(0, 20) + '」為什麼沒出現', onclick: async () => {
      btn.disabled = true; out.textContent = ''; out.appendChild(el('p', { class: 'muted small', text: '翻價格表中…（約 5～15 秒）' }));
      try {
        const r = await X().api('price.why', { q: text });
        out.textContent = '';
        out.appendChild(el('p', { class: 'small', text: '讀的檔案：' + r.file + '（' + r.mode + '，修改時間 ' + r.updated + '）' }));
        if (r.others.length) out.appendChild(el('p', { class: 'muted small', text: '資料夾裡其他檔案（沒在用）：' + r.others.slice(0, 5).join('、') }));
        if (r.hint) out.appendChild(el('p', { class: 'warn small', text: r.hint }));
        r.hits.forEach((h) => out.appendChild(el('div', { class: 'srow' }, [el('div', {}, [
          el('b', { text: '「' + h.sheet + '」第 ' + h.row + ' 列　' + h.model }),
          el('p', { class: 'small' + (h.why.indexOf('✓') >= 0 ? '' : ' warn'), text: h.why })])])));
        out.appendChild(el('details', { class: 'help' }, [el('summary', { text: '各工作表認到的欄位' })].concat(r.sheets.map((x) => el('p', { class: 'small', text: x })))));
      } catch (e) { out.textContent = ''; out.appendChild(el('p', { class: 'warn small', text: e.message })); }
      btn.disabled = false;
    } });
    return el('div', {}, [btn, out]);
  }

  function stockTag(n) {
    const el = X().el, st = X().prices().stkStamp;
    if (n === null || n === undefined) return el('span', { class: 'stag muted', text: '庫存表找不到｜' + st });
    const old = !X().prices().stkToday;
    return el('span', { class: 'stag ' + (n < 10 || old ? 'bad' : 'ok'), text: '庫存 ' + n + (n < 10 ? '・請與倉管確認' : '') + '｜' + st + (old ? '（舊）' : '') });
  }

  function card(it, fuzzy, canSI, form) {
    const el = X().el;
    const cell = (label, v, cls) => el('div', { class: 'pcell' + (cls ? ' ' + cls : '') }, [el('span', { class: 'muted small', text: label }), el('b', { text: v })]);
    const cells = [cell('建議售價', money(it.msrp)), cell('經銷價', money(it.dealer))];
    if (it.vol !== null) cells.push(cell('量價' + (it.volq ? '（' + it.volq + ' 台以上）' : ''), money(it.vol)));
    if (it.demo !== null && it.demo !== undefined) cells.push(typeof it.demo === 'number' ? cell('展示機', money(it.demo)) : cell('展示機', String(it.demo), 'txt'));
    if (canSI) cells.push(cell('SI 價（' + it.siTier + '）', money(it.si), 'si'));
    if (canSI && showAdv) {
      cells.push(cell('成本', money(it.cost)));
      cells.push(cell('經銷毛利', it.margin === null ? '—' : it.margin + '%'));
    }
    const text = it.model + (it.name ? ' ' + it.name : '') + '\n建議售價 ' + money(it.msrp);
    return el('div', { class: 'pcard' }, [
      el('div', { class: 'pcard-top' }, [
        el('b', { text: it.model }),
        X().prices().hasStock ? stockTag(it.stock) : null,
        fuzzy ? el('span', { class: 'fuzzy', text: '相近' }) : null,
        it.manual ? el('span', { class: 'stag info', text: '手動' + (it.manual.at ? ' ' + it.manual.at : ''), title: it.manual.over ? '價格表也有這個型號，以手動輸入為準' : '價格表沒有，手動新增的' }) : null,
        el('span', { class: 'muted small', text: [it.name, it.cat].filter(Boolean).join('｜') })
      ]),
      el('div', { class: 'pgrid' }, cells),
      canSI ? el('p', { class: 'muted small', text: it.siWhy }) : null,
      it.manual && it.manual.note ? el('p', { class: 'muted small', text: '備註：' + it.manual.note }) : null,
      linkRow(it),
      el('div', { class: 'cust-act' }, [el('button', { class: 'copy', text: '複製型號與建議售價', onclick: () => {
        navigator.clipboard.writeText(text).then(() => X().toast('已複製'), () => X().toast('無法複製'));
      } }), X().prices().canEdit ? el('button', { class: 'copy', text: it.manual ? '修改手動價格' : '手動改價格', onclick: () => editForm(form, it) }) : null])
    ]);
  }

  /* ---------- 國外平台連結：價格表有連結就用；沒有就用範本產生搜尋連結 ---------- */

  /** 去掉台灣版尾碼，國外網站才搜得到：BLX24TW/SM58-H62 → BLX24/SM58、GLXD24+TW/B58-Z3 → GLXD24+/B58 */
  function searchModel(m) {
    return String(m || '').replace(/=/g, '').replace(/TW(?=[\/\-]|$)/g, '').replace(/-(?:[A-Z]{1,2}\d{1,3})$/, '').replace(/-+$/, '').trim();
  }

  function linkRow(it) {
    const el = X().el, P = X().prices();
    let links = (it.links || []).filter((l) => /^https?:\/\//i.test(l.url));
    let gen = false;
    if (!links.length) {
      gen = true;
      links = (P.linkTpl || []).map((t) => ({ label: t.label, url: t.url.replace(/\{型號\}/g, encodeURIComponent(it.model)).replace(/\{搜尋型號\}/g, encodeURIComponent(searchModel(it.model))) }));
    }
    if (!links.length) return null;
    return el('div', {}, [el('div', { class: 'plinks' }, [el('span', { class: 'muted small', text: gen ? '國外搜尋：' : '比價：' })].concat(links.map((l) => el('a', {
      class: 'plink', href: l.url, target: '_blank', rel: 'noopener noreferrer', text: l.label + ' ↗', 'aria-label': '在 ' + l.label + ' 查 ' + it.model + '（另開視窗）'
    })))), fxBox(it, links)]);
  }

  /* ---------- 國外落地價：點連結看國外價格 → 填進來 → 換算台幣（國外價 × 當地稅 × 匯率 × 台灣稅） ---------- */

  const fxCur = (label) => { const s = String(label || '').toLowerCase(); return /thomann|\.de\b|歐洲/.test(s) ? 'EUR' : /b ?& ?h|bhphoto|sweetwater|amazon|美國/.test(s) ? 'USD' : ''; };

  function landed(price, cur) {
    const F = X().prices().fx;
    if (!F || !F.rate || !F.rate[cur] || !(price > 0)) return null;
    return Math.round(price * (cur === 'USD' ? F.usTax : F.euTax) * F.rate[cur] * F.twTax);
  }

  function fxBox(it, links) {
    const el = X().el, P = X().prices(), F = P.fx;
    const sites = links.map((l) => l.label).filter((l, i, a) => fxCur(l) && a.indexOf(l) === i);
    if (!sites.length) return null;
    const refs = it.fx || {};
    const diff = (twd) => (it.msrp ? Math.round((twd - it.msrp) / it.msrp * 100) : null);
    const diffText = (twd) => { const d = diff(twd); return d === null ? '' : d === 0 ? '，跟建議售價差不多' : '，比我們建議售價' + (d > 0 ? '貴 ' + d : '便宜 ' + -d) + '%'; };
    // 有存過的：直接顯示在卡片上
    const saved = sites.filter((s) => refs[s] && refs[s].price).map((s) => {
      const r = refs[s], twd = r.twd || landed(r.price, r.cur);
      return el('span', { class: 'fxsaved' + (diff(twd) < 0 ? ' cheaper' : ''), text: s + ' ' + (r.cur === 'EUR' ? '€' : 'US$') + r.price + ' → NT$' + twd.toLocaleString('en-US') + diffText(twd) + '（' + r.at.slice(5) + '）' });
    });
    const d = el('details', { class: 'fx' }, [el('summary', { text: '國外落地價換算' + (saved.length ? '（已記錄 ' + saved.length + ' 個平台）' : '') })]);
    if (!F || !F.rate || !F.rate.USD) {
      d.appendChild(el('p', { class: 'small warn', text: '目前抓不到匯率，請管理者到「系統設定」填「美金匯率」。' }));
    } else {
      d.appendChild(el('p', { class: 'muted small', text: '公式：美金價 × ' + F.usTax + '（美國稅）× ' + F.rate.USD + '（美金匯率）× ' + F.twTax + '（台灣稅）' +
        (F.rate.EUR ? '；歐元價 × ' + F.euTax + ' × ' + Math.round(F.rate.EUR * 100) / 100 + ' × ' + F.twTax : '') + '｜匯率：' + F.rate.src + (F.rate.at ? ' ' + F.rate.at : '') }));
      sites.forEach((s) => {
        const cur = fxCur(s), r = refs[s] || {};
        const inp = el('input', { inputmode: 'decimal', maxlength: '10', placeholder: cur === 'EUR' ? '歐元價格' : '美金價格', 'aria-label': s + ' ' + (cur === 'EUR' ? '歐元' : '美金') + '價格' });
        inp.value = r.price ? String(r.price) : '';
        const out = el('span', { class: 'small fxout', role: 'status' });
        const calc = () => { const v = parseFloat(inp.value.replace(/[^0-9.]/g, '')); const t = landed(v, cur); out.textContent = t ? '＝ NT$' + t.toLocaleString('en-US') + diffText(t) : ''; };
        inp.addEventListener('input', calc); calc();
        const save = el('button', { class: 'mini', text: '記錄', onclick: async () => {
          save.disabled = true;
          try {
            const v = inp.value.trim();
            const res = await X().api('price.fxSave', { model: it.model, site: s, price: v });
            it.fx = it.fx || {};
            if (v) it.fx[s] = { price: parseFloat(v.replace(/[^0-9.]/g, '')), cur: cur, twd: res.twd, at: new Date().toISOString().slice(0, 10), by: '' };
            else delete it.fx[s];
            X().toast(v ? '已記錄，其他人查價也看得到' : '已清除');
          } catch (e) { X().toast(e.message); }
          save.disabled = false;
        } });
        d.appendChild(el('div', { class: 'fxrow' }, [el('b', { class: 'small', text: s }), el('span', { class: 'muted small', text: cur === 'EUR' ? '€' : 'US$' }), inp, save, out]));
      });
      d.appendChild(el('p', { class: 'muted small', text: '點上面的連結看國外售價，填進來就會換算。按「記錄」會存起來（清空再按＝刪除），大家查價都看得到。' }));
    }
    return el('div', {}, saved.length ? [el('div', { class: 'fxsaved-row' }, saved), d] : [d]);
  }

  /* ---------- 管理者：手動新增／修改價格（存在 GDPortal「手動價格」分頁） ---------- */

  function editForm(form, it, model) {
    const el = X().el, P = X().prices();
    form.textContent = '';
    const m = it && it.manual ? it : null;
    const F = [['model', '型號 *', it ? it.model : (model || ''), 60], ['name', '品名', it ? it.name : '', 120], ['cat', '類別', it ? it.cat : '', 40],
      ['msrp', '建議售價', it ? it.msrp : '', 12], ['dealer', '經銷價', it ? it.dealer : '', 12], ['vol', '量價', it ? it.vol : '', 12], ['volq', '量價數量（幾台以上）', it ? it.volq : '', 6],
      ['demo', '展示機', it ? it.demo : '', 40]].concat(P.canSI ? [['cost', '成本（只有你看得到）', it ? it.cost : '', 12]] : []).concat([['note', '備註', m && it.manual.note ? it.manual.note : '', 200]]);
    const inputs = {};
    const fields = F.map((f) => {
      const i = el('input', { id: 'pm-' + f[0], maxlength: String(f[3]), inputmode: /msrp|dealer|vol|cost/.test(f[0]) ? 'numeric' : null });
      i.value = f[2] === null || f[2] === undefined ? '' : String(f[2]);
      if (f[0] === 'model' && it) i.readOnly = true;
      inputs[f[0]] = i;
      return el('div', { class: 'field' }, [el('label', { for: 'pm-' + f[0], text: f[1] }), i]);
    });
    const save = el('button', { class: 'btn btn-primary', text: '儲存' });
    const box2 = el('div', { class: 'nrule imp' }, [
      el('div', { class: 'nrule-top' }, [el('b', { text: it ? '修改 ' + it.model + ' 的價格' : '手動新增價格' }),
        el('span', { class: 'muted small', text: '存在 GDPortal 試算表的「手動價格」分頁，不會改到原本的價格表。價格表也有同型號時，以這裡有填的欄位為準；空白的欄位沿用價格表。' })]),
      el('div', { class: 'grid2' }, fields),
      el('div', { class: 'admin-act' }, [save,
        m ? el('button', { class: 'btn btn-ghost', text: '刪除手動價格（改回用價格表）', onclick: async (e) => {
          if (!window.confirm('刪除 ' + it.model + ' 的手動價格？' + (it.manual.over ? '會改回價格表的價格。' : '這個型號會從查價消失。'))) return;
          e.target.disabled = true;
          try { await X().api('price.manualDel', { model: it.model }); X().toast('已刪除'); X().dropPrices(); open(box); } catch (err) { X().toast(err.message); e.target.disabled = false; }
        } }) : null,
        el('button', { class: 'btn btn-ghost', text: '取消', onclick: () => { form.textContent = ''; } })])
    ]);
    save.addEventListener('click', async () => {
      const d = {}; Object.keys(inputs).forEach((k) => { d[k] = inputs[k].value.trim(); });
      if (!d.model) { X().toast('請填型號'); return; }
      if (!d.msrp && !d.dealer) { X().toast('建議售價和經銷價至少填一個'); return; }
      save.disabled = true;
      try { await X().api('price.manualSave', d); X().toast('已儲存'); q = d.model; X().dropPrices(); open(box); }
      catch (e) { X().toast(e.message); save.disabled = false; }
    });
    form.appendChild(box2);
    inputs[it ? 'msrp' : 'model'].focus();
    form.scrollIntoView({ block: 'nearest' });
  }

  window.GDPrices = { open: open, close() {} };
})();
