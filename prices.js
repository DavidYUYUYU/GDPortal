/* GD 業務總入口 — 查價頁面 v1.14.0（勾選型號一次匯出 Excel 給客人；國外落地價換算、國外平台連結、管理者手動新增價格；找不到時可查原因；開著超過 5 分鐘自動重讀）
 * 價格只存在記憶體（不寫進瀏覽器儲存），登出或關閉分頁就消失。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  let box = null, q = '', showAdv = false;
  // 挑選清單：只記型號（跟價格一樣只在記憶體，關掉分頁就沒了）；匯出時用當下的價格表重新對
  const basket = [];
  let barEl = null;
  const K = (m) => X().norm(m);
  const inBasket = (m) => basket.some((x) => K(x) === K(m));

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
    // 停產清單一起讀（不擋畫面）：卡片上標「已停產／替代型號」
    const eolOk = X().loadEol && (!X().hasSec || X().hasSec('eol'));   // 沒有停產清單權限就不讀
    try { await Promise.all([X().loadPrices(), eolOk ? X().loadEol(true).catch(() => null) : null]); } catch (e) {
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
    // 打字時的建議清單（最多 8 個型號；點一下只看那一張）
    const sug = el('div', { class: 'px-sug', id: 'px-sug', role: 'listbox', 'aria-label': '可能的型號', hidden: true });
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-controls', 'px-sug'); input.setAttribute('aria-expanded', 'false');
    body.appendChild(el('div', { class: 'px-sugwrap' }, [input, sug]));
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
    body.appendChild(el('details', { class: 'help' }, [el('summary', { text: '使用說明：打字找型號' })].concat([
      '打第一個字就會跳出可能的型號（最多 8 個，附品名和庫存）；點一下就只看那一張價格。',
      '只打 1～2 個字時只列「型號開頭」符合的；多打幾個字會連中間有出現的、打錯一兩個字的（標「相近」）也列出來。',
      '電腦上可以用 ↑↓ 選、Enter 確定；不選直接按 Enter 會把符合的全部列出來。'
    ].map((t) => el('p', { class: 'small', text: t })))));
    body.appendChild(el('details', { class: 'help' }, [el('summary', { text: '使用說明：一次匯出多個型號給客人' })].concat([
      '1. 查到型號後按卡片上的「＋ 加入清單」；也可以按下方「＋ 加入多個型號」：打字跳出建議、點一下就加入，可以一直加；客人傳一整串型號時，展開「或一次貼上一整串」直接貼。',
      '2. 下方黑色條會顯示已選幾個；「看清單」可以調順序（↑）或移除。清單只在這個分頁，關掉就清空。',
      '3. 按「匯出 Excel」：填客戶名稱、備註，勾要給客人的欄位。',
      '4. 庫存可以給「實際數字」或「分級顯示」；分級的門檻和文字都能改、能加減（例：≥10 有貨、≥1 少量、0 需調貨）。設定會記在這台電腦。',
      '5. 成本和毛利不會出現在 Excel；SI 價只有管理者能勾。價格表找不到的型號會在表格裡標示。'
    ].map((t) => el('p', { class: 'small', text: t })))));

    function draw() {
      list.textContent = '';
      const toks = q.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (!toks.length) { list.appendChild(el('p', { class: 'muted small', text: '輸入型號開始查價' })); return; }
      // 剛好是某個型號（從建議清單點的）→ 只顯示那一張
      const exact = toks.length === 1 ? P.items.filter((it) => K(it.model) === toks[0]) : [];
      if (exact.length) { exact.forEach((it) => list.appendChild(card(it, false, P.canSI, form))); return; }
      // 只打 1～2 個字：符合的太多，先從上面的建議清單挑
      if (toks.length === 1 && toks[0].length <= 2 && !draw.force) { list.appendChild(el('p', { class: 'muted small', text: '從上面的建議點一個型號，或多打幾個字（按 Enter 可以全部列出來）' })); return; }
      const hits = X().rank(P.items, toks, (it) => [[it.model, 2], [it.name, 1], [it.cat, 1]], 30);
      if (!hits.length) {
        list.appendChild(el('p', { class: 'muted small', text: '找不到符合的型號。剛改過價格表的話，先按右上角「重新讀取」。' }));
        if (P.canEdit) list.appendChild(el('button', { class: 'btn btn-outline', text: '＋ 手動新增「' + q.trim().slice(0, 30) + '」的價格', onclick: () => editForm(form, null, q.trim()) }));
        if (X().isAdmin()) list.appendChild(whyBox(q.trim()));
        return;
      }
      hits.forEach((h) => list.appendChild(card(h.it, h.m.fuzzy, P.canSI, form)));
    }
    attachSuggest(input, sug, (it) => {
      input.value = it.model; q = it.model; draw.force = false; draw();
      list.scrollIntoView({ block: 'nearest' });
    }, () => { q = input.value; draw.force = true; draw(); });

    let t;
    input.addEventListener('input', () => {
      clearTimeout(t); t = setTimeout(() => { q = input.value; draw.force = false; draw(); }, 150);
    });
    draw();
    barEl = el('div', { class: 'px-bar', role: 'region', 'aria-label': '挑選清單' });
    box.appendChild(barEl);
    drawBar();
    render.redraw = draw;
    input.focus();
  }

  /* ---------- 打字跳出可能的型號（查價頁、加入多個型號都用這個） ----------
   * onPick(item)：點了某個型號；onEnter()：沒選就按 Enter */
  let sugSeq = 0;
  function attachSuggest(input, sug, onPick, onEnter) {
    const el = X().el, P = X().prices();
    const pre = 'px-sug' + (++sugSeq) + '-';
    if (!sug.id) sug.id = pre + 'box';
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-controls', sug.id); input.setAttribute('aria-expanded', 'false');
    let items = [], act = -1, ts;
    function mark(text, tok) {
      const i = tok ? text.toLowerCase().indexOf(tok) : -1;
      if (i < 0) return el('b', { text: text });
      return el('b', {}, [text.slice(0, i), el('mark', { text: text.slice(i, i + tok.length) }), text.slice(i + tok.length)]);
    }
    function open() { sug.hidden = false; input.setAttribute('aria-expanded', 'true'); }
    function close() { sug.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); act = -1; }
    function hi() {
      [...sug.querySelectorAll('.px-sug-r')].forEach((r, i) => { r.classList.toggle('on', i === act); r.setAttribute('aria-selected', String(i === act)); });
      if (act >= 0) input.setAttribute('aria-activedescendant', pre + act); else input.removeAttribute('aria-activedescendant');
    }
    function pick(i) { const it = items[i]; if (!it) return; close(); onPick(it); }
    function run() {
      const raw = input.value.trim().toLowerCase();
      const toks = raw.split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      sug.textContent = ''; items = []; act = -1;
      if (!toks.length) { close(); return; }
      let all;
      if (toks.length === 1 && toks[0].length <= 2) {
        // 1～2 個字：只列「型號開頭」符合的，短的排前面
        all = P.items.filter((it) => K(it.model).indexOf(toks[0]) === 0).sort((a, b) => a.model.length - b.model.length || a.model.localeCompare(b.model));
      } else {
        all = X().rank(P.items, toks, (it) => [[it.model, 2], [it.name, 1], [it.cat, 1]], 200).map((h) => Object.assign({ _fz: h.m.fuzzy }, h.it));
      }
      if (!all.length) { sug.appendChild(el('div', { class: 'px-sug-more', text: '沒有符合的型號' })); open(); return; }
      items = all.slice(0, 8);
      items.forEach((it, i) => {
        const stk = P.hasStock ? (it.stock === null || it.stock === undefined ? el('span', { class: 'px-sug-s muted', text: '—' }) : el('span', { class: 'px-sug-s ' + (it.stock < 10 ? 'bad' : 'ok'), text: '庫存 ' + it.stock })) : null;
        const added = inBasket(it.model) ? el('span', { class: 'px-sug-in', text: '✓ 已在清單' }) : null;
        const row = el('div', { class: 'px-sug-r', role: 'option', id: pre + i, 'aria-selected': 'false' }, [
          el('span', { class: 'px-sug-t' }, [mark(it.model, raw.split(/\s+/)[0]), it._fz ? el('span', { class: 'fuzzy', text: '相近' }) : null, el('span', { class: 'muted small', text: it.name || '' })]),
          el('span', { class: 'px-sug-rt' }, [added, stk])]);
        row.addEventListener('mousedown', (e) => { e.preventDefault(); pick(i); });
        sug.appendChild(row);
      });
      if (all.length > 8) sug.appendChild(el('div', { class: 'px-sug-more', text: '還有 ' + (all.length - 8) + ' 個…再多打幾個字　｜　↑↓ 選，Enter 確定' }));
      open();
    }
    input.addEventListener('input', () => { clearTimeout(ts); ts = setTimeout(run, 60); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && !sug.hidden && items.length) { e.preventDefault(); act = (act + 1) % items.length; hi(); }
      else if (e.key === 'ArrowUp' && !sug.hidden && items.length) { e.preventDefault(); act = (act - 1 + items.length) % items.length; hi(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (act >= 0) pick(act); else { close(); if (onEnter) onEnter(items); } }
      else if (e.key === 'Escape' && !sug.hidden) { e.stopPropagation(); close(); }
    });
    input.addEventListener('blur', () => setTimeout(close, 120));
    input.addEventListener('focus', () => { if (input.value.trim()) run(); });
    return { refresh: run, close: close };
  }

  /* ---------- 挑選清單＋匯出 Excel ---------- */

  function drawBar() {
    if (!barEl) return;
    const el = X().el;
    barEl.textContent = '';
    barEl.appendChild(el('span', { class: 'px-bar-n' }, ['已選 ', el('b', { text: String(basket.length) }), ' 個型號']));
    barEl.appendChild(el('button', { class: 'px-bar-l', type: 'button', text: '看清單', onclick: listDlg }));
    barEl.appendChild(el('button', { class: 'px-bar-l', type: 'button', text: '＋ 加入多個型號', onclick: pasteDlg }));
    barEl.appendChild(el('button', { class: 'px-bar-go', type: 'button', text: '匯出 Excel', onclick: () => { if (!basket.length) { X().toast('先在卡片上按「＋ 加入清單」，或按「＋ 加入多個型號」'); return; } exportDlg(); } }));
  }
  function toggle(m, btn) {
    const i = basket.findIndex((x) => K(x) === K(m));
    if (i >= 0) basket.splice(i, 1); else basket.push(m);
    if (btn) setBtn(btn, inBasket(m));
    drawBar();
  }
  function setBtn(btn, on) { btn.textContent = on ? '✓ 已加入清單' : '＋ 加入清單'; btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', String(on)); }
  function findItem(m) { const k = K(m); return X().prices().items.find((it) => K(it.model) === k) || null; }

  function modal(title, kids) {
    const el = X().el;
    const close = () => bg.remove();
    const bg = el('div', { class: 'drawer-bg', onclick: (e) => { if (e.target === bg) close(); } }, [
      el('div', { class: 'modal px-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [
        el('div', { class: 'drawer-head' }, [el('h2', { text: title }), el('button', { class: 'icon-btn', text: '✕', 'aria-label': '關閉', onclick: close })])].concat(kids))]);
    bg.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    document.body.appendChild(bg);
    return close;
  }

  /** 加入多個型號：打字跳出建議、點一下就加入（可以連續加）；也可以一次貼上一整串（客人 LINE 傳來的） */
  function pasteDlg() {
    const el = X().el;
    const inp = el('input', { type: 'search', class: 'sv-q', placeholder: '打型號，點一下就加入（可以一直加）', maxlength: '60', autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'done', 'aria-label': '搜尋型號加入清單' });
    const sug = el('div', { class: 'px-sug', role: 'listbox', 'aria-label': '可能的型號', hidden: true });
    const got = el('div', { class: 'px-got', 'aria-live': 'polite' });
    const added = [];
    function drawGot() {
      got.textContent = '';
      if (!added.length) { got.appendChild(el('p', { class: 'muted small', text: '這次還沒加入。清單目前共 ' + basket.length + ' 個型號。' })); return; }
      got.appendChild(el('p', { class: 'small', text: '這次加入 ' + added.length + ' 個（清單共 ' + basket.length + ' 個）：' }));
      got.appendChild(el('div', { class: 'px-got-chips' }, added.map((m) => el('span', { class: 'px-got-c' }, [m, el('button', { type: 'button', class: 'px-got-x', text: '✕', 'aria-label': '移除 ' + m, onclick: () => {
        const i = basket.findIndex((x) => K(x) === K(m)); if (i >= 0) basket.splice(i, 1);
        added.splice(added.indexOf(m), 1); drawGot(); drawBar(); if (render.redraw) render.redraw();
      } })]))));
    }
    function addOne(it) {
      if (inBasket(it.model)) X().toast(it.model + ' 已經在清單裡了');
      else { basket.push(it.model); added.push(it.model); drawBar(); if (render.redraw) render.redraw(); }
      inp.value = ''; drawGot(); inp.focus();
    }
    attachSuggest(inp, sug, addOne, (items) => {
      // 沒選就按 Enter：剛好是某個型號就加它，不然加第一個建議
      const exact = findItem(inp.value.trim());
      if (exact) addOne(exact); else if (items && items[0]) addOne(items[0]);
    });
    // 一次貼上一整串
    const ta = el('textarea', { rows: '5', class: 'px-ta', placeholder: '一行一個型號，例如：\nSM58S\nSE215SPE-A\nMV7X', 'aria-label': '一次貼上多個型號' });
    const out = el('div', { 'aria-live': 'polite' });
    const goPaste = el('button', { class: 'btn btn-outline', type: 'button', text: '把貼上的全部加入' });
    goPaste.addEventListener('click', () => {
      const toks = ta.value.split(/[\n\r,，、;；\t ]+/).map((x) => x.trim()).filter(Boolean);
      const miss = []; let add = 0;
      toks.forEach((tk) => { const it = findItem(tk); if (!it) { miss.push(tk); return; } if (!inBasket(it.model)) { basket.push(it.model); added.push(it.model); add++; } });
      drawBar(); drawGot(); if (render.redraw) render.redraw();
      out.textContent = '';
      out.appendChild(el('p', { class: 'small', text: '加入 ' + add + ' 個' + (toks.length - add - miss.length ? '（' + (toks.length - add - miss.length) + ' 個本來就在清單）' : '') + (miss.length ? '；找不到 ' + miss.length + ' 個（型號打錯，或價格表沒有）：' : '') }));
      if (miss.length) out.appendChild(el('p', { class: 'warn small', text: miss.join('、') }));
      ta.value = miss.join('\n');
    });
    drawGot();
    let close;
    close = modal('加入多個型號', [
      el('div', { class: 'px-sugwrap' }, [inp, sug]), got,
      el('details', { class: 'px-pastebox' }, [el('summary', { text: '或一次貼上一整串（客人傳來的型號清單）' }), ta, goPaste, out]),
      el('div', { class: 'mact' }, [el('button', { class: 'btn btn-primary', type: 'button', text: '完成', onclick: () => close() })])]);
    inp.focus();
  }

  function listDlg() {
    const el = X().el;
    const ul = el('div', { class: 'px-list' });
    let close;
    function draw() {
      ul.textContent = '';
      if (!basket.length) { ul.appendChild(el('p', { class: 'muted small', text: '清單是空的' })); return; }
      basket.forEach((m, i) => {
        const it = findItem(m);
        ul.appendChild(el('div', { class: 'px-li' }, [
          el('span', { class: 'px-li-n', text: String(i + 1) }),
          el('div', { class: 'px-li-t' }, [el('b', { text: m }), el('span', { class: 'muted small', text: it ? [it.name, money(it.msrp)].filter(Boolean).join('｜') : '價格表找不到了' })]),
          el('button', { class: 'copy', type: 'button', text: '↑', 'aria-label': '往上移 ' + m, disabled: i === 0, onclick: () => { basket.splice(i - 1, 0, basket.splice(i, 1)[0]); draw(); } }),
          el('button', { class: 'copy danger', type: 'button', text: '移除', 'aria-label': '移除 ' + m, onclick: () => { basket.splice(i, 1); draw(); drawBar(); if (render.redraw) render.redraw(); } })]));
      });
    }
    draw();
    close = modal('挑選清單', [ul, el('div', { class: 'mact' }, [
      el('button', { class: 'btn btn-ghost', type: 'button', text: '全部清空', onclick: () => { if (basket.length && window.confirm('清空清單？')) { basket.length = 0; draw(); drawBar(); if (render.redraw) render.redraw(); } } }),
      el('button', { class: 'btn btn-primary', type: 'button', text: '匯出 Excel', onclick: () => { close(); if (basket.length) exportDlg(); } })])]);
  }

  /* 匯出設定（欄位、庫存分級、備註）記在這台電腦；不含任何價格 */
  const CFG_KEY = 'gd_px_export';
  const DEF_TIERS = [{ min: 10, label: '有貨' }, { min: 1, label: '少量' }, { min: 0, label: '需調貨' }];
  function cfgLoad() {
    let c = {};
    try { c = JSON.parse(localStorage.getItem(CFG_KEY) || '{}') || {}; } catch (e) { c = {}; }
    return { cols: Array.isArray(c.cols) ? c.cols : ['model', 'name', 'msrp', 'dealer', 'stock'], stockMode: c.stockMode === 'num' ? 'num' : 'tier',
      tiers: Array.isArray(c.tiers) && c.tiers.length ? c.tiers : DEF_TIERS.slice(), note: typeof c.note === 'string' ? c.note : '' };
  }
  function cfgSave(c) { try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch (e) { /* 存不了就算了 */ } }
  function tierOf(n, tiers) {
    if (n === null || n === undefined || isNaN(n)) return '請洽詢';
    const t = tiers.slice().sort((a, b) => b.min - a.min).find((x) => n >= x.min);
    return t ? t.label : '請洽詢';
  }

  function exportDlg() {
    const el = X().el, P = X().prices();
    const c = cfgLoad();
    const COLS = [
      { k: 'model', t: '型號', must: true }, { k: 'name', t: '品名' }, { k: 'cat', t: '分類' },
      { k: 'msrp', t: '建議售價' }, { k: 'dealer', t: '經銷價' }, { k: 'vol', t: '量價' }, { k: 'demo', t: '展示機' }
    ].concat(P.hasStock ? [{ k: 'stock', t: '庫存' }] : []).concat(P.canSI ? [{ k: 'si', t: 'SI 價（只有你）' }] : []);
    const pick = {};
    COLS.forEach((x) => { pick[x.k] = x.must || c.cols.indexOf(x.k) >= 0; });
    const chips = el('div', { class: 'px-chips' });
    COLS.forEach((x) => {
      const b = el('button', { type: 'button', class: 'px-chip' + (pick[x.k] ? ' on' : ''), text: (pick[x.k] ? '✓ ' : '') + x.t, 'aria-pressed': String(pick[x.k]) });
      b.addEventListener('click', () => { if (x.must) return; pick[x.k] = !pick[x.k]; b.classList.toggle('on', pick[x.k]); b.textContent = (pick[x.k] ? '✓ ' : '') + x.t; b.setAttribute('aria-pressed', String(pick[x.k])); stockBox.hidden = !pick.stock; });
      chips.appendChild(b);
    });
    const today = new Date(), p2 = (n) => String(n).padStart(2, '0');
    const cust = el('input', { type: 'text', maxlength: '60', placeholder: '例：XX 音響', 'aria-label': '客戶名稱' });
    const date = el('input', { type: 'text', maxlength: '20', value: today.getFullYear() + '/' + p2(today.getMonth() + 1) + '/' + p2(today.getDate()), 'aria-label': '日期' });
    const note = el('input', { type: 'text', maxlength: '200', value: c.note, placeholder: '例：價格含稅，有效至 2027/1/31', 'aria-label': '備註' });
    // 庫存：實際數字或分級（分級的門檻和文字都可以改、可以加減）
    let mode = c.stockMode, tiers = c.tiers.map((x) => ({ min: Number(x.min) || 0, label: String(x.label || '') }));
    const modeBtns = [['num', '實際數字'], ['tier', '分級顯示']].map(([k, t]) => {
      const b = el('button', { type: 'button', class: 'px-chip' + (mode === k ? ' on' : ''), text: t, 'aria-pressed': String(mode === k) });
      b.addEventListener('click', () => { mode = k; modeBtns.forEach((x, i) => { const on = ['num', 'tier'][i] === k; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); }); tierBox.hidden = mode !== 'tier'; });
      return b;
    });
    const tierBox = el('div', { class: 'px-tiers' });
    function drawTiers() {
      tierBox.textContent = '';
      tiers.forEach((tr, i) => {
        const mn = el('input', { type: 'number', min: '0', step: '1', value: String(tr.min), 'aria-label': '第 ' + (i + 1) + ' 級最少幾台' });
        const lb = el('input', { type: 'text', maxlength: '20', value: tr.label, 'aria-label': '第 ' + (i + 1) + ' 級顯示文字' });
        mn.addEventListener('input', () => { tr.min = Math.max(0, Math.round(Number(mn.value) || 0)); });
        lb.addEventListener('input', () => { tr.label = lb.value; });
        tierBox.appendChild(el('div', { class: 'px-tier' }, [el('span', { class: 'small', text: '庫存 ≥' }), mn, el('span', { class: 'small', text: '台 →' }), lb,
          tiers.length > 1 ? el('button', { class: 'copy danger', type: 'button', text: '刪除', 'aria-label': '刪除第 ' + (i + 1) + ' 級', onclick: () => { tiers.splice(i, 1); drawTiers(); } }) : null]));
      });
      const btns = el('div', { class: 'px-tier-act' }, [
        tiers.length < 6 ? el('button', { class: 'copy', type: 'button', text: '＋ 加一級', onclick: () => { tiers.push({ min: 0, label: '' }); drawTiers(); } }) : null,
        el('button', { class: 'copy', type: 'button', text: '恢復預設', onclick: () => { tiers = DEF_TIERS.map((x) => Object.assign({}, x)); drawTiers(); } })]);
      tierBox.appendChild(btns);
      tierBox.appendChild(el('p', { class: 'muted small', text: '從數字大的開始比，符合就用那一級；價格表找不到庫存的寫「請洽詢」。' }));
    }
    drawTiers();
    tierBox.hidden = mode !== 'tier';
    const stockBox = el('div', { class: 'field' }, [el('label', { text: '庫存顯示方式' }), el('div', { class: 'px-chips' }, modeBtns), tierBox]);
    stockBox.hidden = !pick.stock;
    const msg = el('p', { class: 'warn small', 'aria-live': 'polite' });
    const go = el('button', { class: 'btn btn-primary', type: 'button', text: '下載 Excel（' + basket.length + ' 個型號）' });
    let close;
    go.addEventListener('click', async () => {
      msg.textContent = '';
      if (mode === 'tier' && pick.stock && tiers.some((x) => !String(x.label).trim())) { msg.textContent = '庫存分級的顯示文字不能空白'; return; }
      const cols = COLS.filter((x) => pick[x.k]).map((x) => x.k);
      cfgSave({ cols: cols, stockMode: mode, tiers: tiers, note: note.value });
      go.disabled = true; go.textContent = '產生中…';
      try { await makeXlsx({ cols: cols, cust: cust.value.trim(), date: date.value.trim(), note: note.value.trim(), mode: mode, tiers: tiers }); close(); }
      catch (e) { msg.textContent = '匯出失敗：' + e.message; go.disabled = false; go.textContent = '下載 Excel（' + basket.length + ' 個型號）'; }
    });
    close = modal('匯出 Excel', [
      el('div', { class: 'px-2col' }, [el('div', { class: 'field' }, [el('label', { text: '客戶名稱' }), cust]), el('div', { class: 'field' }, [el('label', { text: '日期' }), date])]),
      el('div', { class: 'field' }, [el('label', { text: '備註（印在表格上方）' }), note]),
      el('div', { class: 'field' }, [el('label', { text: '要給客人的欄位' }), chips]),
      stockBox,
      el('p', { class: 'muted small', text: '成本、毛利不會出現在 Excel 裡。' }),
      msg, go]);
    cust.focus();
  }

  async function makeXlsx(o) {
    const P = X().prices();
    await window.GDScan.loadScript('lib/xlsx.full.min.js');
    const XL = window.XLSX;
    const H = { model: '型號', name: '品名', cat: '分類', msrp: '建議售價', dealer: '經銷價', vol: '量價', demo: '展示機', stock: '庫存', si: 'SI 價' };
    const num = (v) => (v === null || v === undefined || isNaN(v) ? '' : Math.round(v));
    const aoa = [['GD Audio 報價清單'], [[o.cust ? '客戶：' + o.cust : '', o.date].filter(Boolean).join('　')]];
    if (o.note) aoa.push([o.note]);
    aoa.push([]);
    const headRow = aoa.length;
    aoa.push(o.cols.map((k) => H[k]));
    const moneyCols = [];
    o.cols.forEach((k, i) => { if (['msrp', 'dealer', 'vol', 'si'].indexOf(k) >= 0 || (k === 'stock' && o.mode === 'num')) moneyCols.push(i); });
    let missing = 0;
    basket.forEach((m) => {
      const it = findItem(m);
      if (!it) { missing++; aoa.push(o.cols.map((k) => (k === 'model' ? m : k === 'name' ? '（價格表找不到）' : ''))); return; }
      aoa.push(o.cols.map((k) => {
        if (k === 'model') return it.model;
        if (k === 'name') return it.name || '';
        if (k === 'cat') return it.cat || '';
        if (k === 'vol') return num(it.vol);
        if (k === 'demo') return it.demo === null || it.demo === undefined ? '' : typeof it.demo === 'number' ? Math.round(it.demo) : String(it.demo);
        if (k === 'stock') return o.mode === 'num' ? num(it.stock) : tierOf(it.stock, o.tiers);
        if (k === 'si') return P.canSI ? num(it.si) : '';
        return num(it[k]);
      }));
    });
    if (o.cols.indexOf('vol') >= 0 && basket.some((m) => { const it = findItem(m); return it && it.volq; })) aoa.push([], ['量價：' + basket.map(findItem).filter((it) => it && it.volq).map((it) => it.model + ' ' + it.volq + ' 台以上').join('、')]);
    if (o.cols.indexOf('stock') >= 0 && P.stkStamp) aoa.push([], ['庫存以 ' + P.stkStamp + ' 為準，實際數量請以出貨時為準']);
    const ws = XL.utils.aoa_to_sheet(aoa);
    // 金額欄千分位；欄寬
    for (let r = headRow + 1; r < aoa.length; r++) moneyCols.forEach((ci) => { const a = XL.utils.encode_cell({ r: r, c: ci }); if (ws[a] && ws[a].t === 'n') ws[a].z = '#,##0'; });
    ws['!cols'] = o.cols.map((k) => ({ wch: k === 'name' ? 34 : k === 'model' ? 18 : k === 'cat' ? 14 : 12 }));
    ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: Math.max(0, o.cols.length - 1) } }];
    const wb = XL.utils.book_new();
    XL.utils.book_append_sheet(wb, ws, '報價清單');
    const safe = (s) => String(s || '').replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 30);
    const fn = ['報價清單', safe(o.cust), safe(o.date).replace(/\D/g, '')].filter(Boolean).join('_') + '.xlsx';
    XL.writeFile(wb, fn);
    X().toast('已下載 ' + fn + (missing ? '（' + missing + ' 個型號價格表找不到，表格裡有標示）' : ''));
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
      eolNote(it.model),
      el('div', { class: 'pgrid' }, cells),
      canSI ? el('p', { class: 'muted small', text: it.siWhy }) : null,
      it.manual && it.manual.note ? el('p', { class: 'muted small', text: '備註：' + it.manual.note }) : null,
      linkRow(it),
      el('div', { class: 'cust-act' }, [(() => { const b = el('button', { class: 'copy px-add', type: 'button' }); setBtn(b, inBasket(it.model)); b.addEventListener('click', () => toggle(it.model, b)); return b; })(),
        el('button', { class: 'copy', text: '複製型號與建議售價', onclick: () => {
        navigator.clipboard.writeText(text).then(() => X().toast('已複製'), () => X().toast('無法複製'));
      } }), X().prices().canEdit ? el('button', { class: 'copy', text: it.manual ? '修改手動價格' : '手動改價格', onclick: () => editForm(form, it) }) : null])
    ]);
  }

  /** 停產標示：已停產／即將停產＋替代型號（點替代型號直接查） */
  function eolNote(model) {
    const x = X().eolOf ? X().eolOf(model) : null;
    if (!x) return null;
    const el = X().el, st = X().eolState(x);
    if (st.k === 'gone') return null;
    const kids = [el('span', { class: 'eol-tag' + (st.k === 'soon' ? ' soon' : ''), text: st.t })];
    if (x.replace && !(X().noRepl && X().noRepl(x.replace))) {
      kids.push(el('span', { class: 'small', text: ' 替代：' }));
      kids.push(el('button', { type: 'button', class: 'eol-rep small', text: x.replace.slice(0, 60), title: '查 ' + x.replace,
        onclick: () => { const inp = box && box.querySelector('input[type=search]'); if (inp) { inp.value = (x.replace.match(/[A-Z0-9][A-Z0-9+\-\/=.]*\d[A-Z0-9+\-\/=.]*/i) || [x.replace])[0]; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus(); } } }));
    } else kids.push(el('span', { class: 'small muted', text: ' 無直接替代' }));
    if (x.note) kids.push(el('span', { class: 'small muted', text: '・' + x.note.slice(0, 80) }));
    return el('p', { class: 'eol-pnote' }, kids);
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
