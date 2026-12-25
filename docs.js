/* GD 業務總入口 — 技術文件／教育訓練 v1.12.0（浮水印、臨時公開連結）
 * #docs 文件中心（分類、品牌、搜尋）；#docs/<編號> 看文件；#docs/new 上傳
 * PDF 用 lib/pdf.min.js 在網頁裡一頁一頁畫（用到才載入）；檔案內容透過後端拿（登入才看得到，不是公開連結）。
 * 教育訓練：記錄讀到第幾頁、按「我讀完了」；必修的管理者看得到誰還沒讀。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  let box = null, L = null, cat = '全部', brand = '全部', q = '';
  const fileCache = {};     // 文件編號 → { bytes, mime }
  let viewer = null;        // 目前開著的 PDF 檢視器（離開時清掉）

  const DEF = { on: true, dark: '#000000', nav: '#000000', accent: '#B2FF33', gray: '#F2F2F2', square: true };
  function theme(node) { const bt = ((X().site() || {}).card || {}).bt || {}; X().applyBt(node, Object.assign({}, DEF, bt.Shure || {})); node.classList.add('bt', 'sv-bt', 'dc'); }
  const typeLabel = (d) => d.kind === 'article' ? '文章' : d.kind === 'link' ? '連結' : d.type === '圖片' ? '圖片' : d.cat === '教育訓練' ? '簡報' : 'PDF';

  /** 公司內部看文件也印浮水印：自己的名字＋email＋時間（截圖外流看得出是誰） */
  function wmOpt(seed) {
    const me = X().me() || {};
    const t = new Date(), p = (n) => String(n).padStart(2, '0');
    return { text: me.name || '', code: me.email || 'GD', time: (t.getMonth() + 1) + '/' + p(t.getDate()) + ' ' + p(t.getHours()) + ':' + p(t.getMinutes()), seed: seed };
  }

  async function loadList(force) {
    if (L && !force) return L;
    L = await X().api('docs.list');
    return L;
  }
  function paint(kids) { box.textContent = ''; theme(box); kids.forEach((k) => { if (k) box.appendChild(k); }); window.scrollTo(0, 0); }
  function header(title, back) {
    const el = X().el;
    return el('div', { class: 'sv-head' }, [
      el('button', { class: 'btn btn-outline', text: back ? '← 文件中心' : '← 首頁', onclick: () => { location.hash = back ? '#docs' : ''; } }),
      el('h1', { text: title }),
      el('span')
    ]);
  }

  /* ---------- 文件中心 ---------- */

  async function center() {
    const el = X().el;
    try { await loadList(true); } catch (e) { paint([header('技術文件'), el('p', { class: 'warn', text: '載入失敗：' + e.message })]); return; }
    const req = L.docs.filter((d) => d.req), reqLeft = req.filter((d) => !(L.mine[d.id] && L.mine[d.id].done));
    const done = L.docs.filter((d) => L.mine[d.id] && L.mine[d.id].done).length;
    const cats = L.cats.concat(Array.from(new Set(L.docs.map((d) => d.cat).filter((c) => c && L.cats.indexOf(c) < 0))));
    const brands = Array.from(new Set(L.docs.map((d) => d.brand).filter(Boolean)));
    const grid = el('div', { class: 'dc-grid' });
    const qi = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋文件名稱、型號、關鍵字', value: q, 'aria-label': '搜尋文件' });
    const nav = el('div', { class: 'sv-nav', role: 'tablist' });
    const bchips = el('div', { class: 'chips' });
    function draw() {
      nav.textContent = '';
      ['全部'].concat(cats).forEach((c) => {
        const n = c === '全部' ? L.docs.length : L.docs.filter((d) => d.cat === c).length;
        nav.appendChild(el('button', { class: cat === c ? 'on' : '', role: 'tab', 'aria-selected': String(cat === c), onclick: () => { cat = c; draw(); } }, [c, n ? el('span', { class: 'sv-n', text: String(n) }) : null]));
      });
      bchips.textContent = '';
      if (brands.length > 1) ['全部'].concat(brands).forEach((b) => bchips.appendChild(el('button', { class: 'chip' + (brand === b ? ' on' : ''), text: b === '全部' ? '全部品牌' : b, onclick: () => { brand = b; draw(); } })));
      grid.textContent = '';
      let items = L.docs.filter((d) => (cat === '全部' || d.cat === cat) && (brand === '全部' || d.brand === brand));
      const toks = q.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (toks.length) items = X().rank(items, toks, (d) => [[d.name, 2], [d.kw, 2], [d.desc, 1], [d.brand, 1], [d.cat, 1]], 300).map((r) => r.it);
      if (!items.length) grid.appendChild(el('p', { class: 'muted small', text: L.docs.length ? '找不到符合的文件' : '還沒有文件' + (L.canEdit ? '，按「＋ 上傳」新增' : '') }));
      items.forEach((d) => {
        const m = L.mine[d.id] || {};
        const pct = m.done ? 100 : d.pages ? Math.min(100, Math.round((m.page || 0) / d.pages * 100)) : 0;
        const bar = el('i'); bar.style.width = pct + '%';
        const a = el('a', { class: 'dc-card', href: d.kind === 'link' ? d.url || '#docs' : '#docs/' + encodeURIComponent(d.id) }, [
          el('div', { class: 'dc-cv' }, [el('span', { class: 'dc-ty', text: typeLabel(d) + (d.pages ? ' ' + d.pages + ' 頁' : '') }), d.req ? el('span', { class: 'doc-req', text: '必修' }) : null,
            el('b', { text: d.brand || '' })]),
          d.cat === '教育訓練' || d.req ? el('div', { class: 'dc-pg' }, [bar]) : null,
          el('div', { class: 'dc-bd' }, [el('b', { text: d.name }), el('small', { class: 'muted', text: [d.cat, d.by, d.date].filter(Boolean).join('・') }),
            m.done ? el('span', { class: 'dc-done', text: '✓ 已讀完' }) : m.page ? el('small', { text: '讀到第 ' + m.page + ' 頁' }) : null,
            d.desc ? el('small', { class: 'muted dc-desc', text: d.desc }) : null])
        ]);
        if (d.kind === 'link') { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
        grid.appendChild(a);
      });
    }
    let t; qi.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { q = qi.value; draw(); }, 150); });
    paint([header('技術文件'),
      el('div', { class: 'sv-stats' }, [stat(L.docs.length, '全部文件'), stat(done + ' / ' + L.docs.length, '我已讀完'), stat(reqLeft.length, '必修還沒讀', reqLeft.length ? 'hot' : '')]),
      reqLeft.length ? el('div', { class: 'sv-hit' }, [el('b', { text: '必修還沒讀：' }), el('span', { class: 'small', text: reqLeft.map((d) => d.name).join('、') })]) : null,
      el('div', { class: 'panel sv-body' }, [
        L.canEdit ? el('div', { class: 'admin-act' }, [el('a', { class: 'btn btn-primary', href: '#docs/new', text: '＋ 上傳文件／寫文章' })]) : null,
        nav, qi, bchips, grid
      ])]);
    draw();
  }
  function stat(n, label, cls) { return X().el('div', { class: 'sv-stat' + (cls ? ' ' + cls : '') }, [X().el('b', { text: String(n) }), X().el('span', { text: label })]); }

  /* ---------- 看文件 ---------- */

  async function view(id) {
    const el = X().el;
    let d;
    try { d = await X().api('docs.get', { id: id }); } catch (e) { paint([header('文件', true), el('p', { class: 'warn', text: '打不開：' + e.message })]); return; }
    try { await loadList(); } catch (e) { L = L || { docs: [], mine: {}, canEdit: false, cats: [] }; }
    const mine = (L.mine || {})[d.id] || {};
    const side = el('aside', { class: 'dc-side' }, [
      el('b', { text: d.name }),
      el('small', { class: 'muted', text: [d.cat, d.brand, d.req ? '必修' : '', d.pages ? d.pages + ' 頁' : ''].filter(Boolean).join('・') }),
      el('small', { class: 'muted', text: (d.by ? d.by + '・' : '') + d.date }),
      d.desc ? el('p', { class: 'small', text: d.desc }) : null,
      L.canEdit ? el('div', { class: 'cust-act' }, [el('button', { class: 'copy', text: '修改', onclick: () => editor(d) }),
        el('button', { class: 'copy', text: '刪除', onclick: () => del(d) })]) : null,
      L.canShare && d.kind !== 'link' ? el('button', { class: 'btn btn-outline', text: '🔗 臨時公開連結', onclick: () => shareDialog(d) }) : null,
      L.canShare ? el('button', { class: 'copy', text: '🔍 查截圖來源', onclick: () => traceDialog() }) : null,
      L.canEdit && (d.req || d.cat === '教育訓練') ? readersBox(d) : null
    ]);
    const main = el('div', { class: 'dc-main' });
    const doneBtn = el('button', { class: 'btn btn-primary big dc-fin', text: mine.done ? '✓ 已讀完（' + mine.done + '）' : '✓ 我讀完了' });
    doneBtn.addEventListener('click', async () => {
      try { const r = await X().api('docs.progress', { id: d.id, page: d.pages || 0, done: true }, { silent: true }); L.mine[d.id] = r; doneBtn.textContent = '✓ 已讀完（' + r.done + '）'; X().toast('已記錄讀完'); }
      catch (e) { X().toast(e.message); }
    });
    paint([header(d.name, true), el('div', { class: 'dc-view' }, [main, side])]);
    if (d.kind !== 'link' && window.GDWM) { main.classList.add('wm-stage'); window.GDWM.protect(); }
    if (d.kind === 'link') {
      main.appendChild(el('div', { class: 'sv-hit' }, [el('b', { text: '這份文件是外部連結' }), d.url ? el('a', { class: 'btn btn-primary', href: d.url, target: '_blank', rel: 'noopener noreferrer', text: '打開連結' }) : null]));
    } else if (d.kind === 'article') {
      await article(main, d);
      main.appendChild(doneBtn);
    } else if (d.mime && /^image\//.test(d.mime)) {
      const cvs = el('canvas', { class: 'dc-img', role: 'img', 'aria-label': d.name });
      main.appendChild(cvs);
      try { const f = await getFile(d.id); await wmImage(cvs, 'data:' + f.mime + ';base64,' + toB64(f.bytes), wmOpt(1)); } catch (e) { main.appendChild(el('p', { class: 'warn', text: '讀不到圖片：' + e.message })); }
      main.appendChild(doneBtn);
    } else {
      await pdf(main, d, mine, doneBtn);
    }
  }

  /** 圖片畫到畫布上再蓋浮水印（不給原圖） */
  function wmImage(cvs, src, opt) {
    return new Promise((ok, bad) => {
      const im = new Image();
      im.onload = () => {
        const k = Math.min(1, 1800 / im.naturalWidth);
        cvs.width = Math.round(im.naturalWidth * k); cvs.height = Math.round(im.naturalHeight * k);
        const ctx = cvs.getContext('2d');
        ctx.drawImage(im, 0, 0, cvs.width, cvs.height);
        if (window.GDWM) window.GDWM.draw(ctx, cvs.width, cvs.height, opt);
        ok();
      };
      im.onerror = () => bad(new Error('圖片格式不支援'));
      im.src = src;
    });
  }

  function readersBox(d) {
    const el = X().el;
    const b = el('div', { class: 'dc-readers' }, [el('button', { class: 'copy', text: '誰讀了／誰還沒讀', onclick: async () => {
      b.textContent = '讀取中…';
      try {
        const list = await X().api('docs.readers', { id: d.id });
        b.textContent = '';
        const no = list.filter((u) => !u.done), yes = list.filter((u) => u.done);
        b.appendChild(el('div', { class: 'small' }, [el('b', { text: '還沒讀（' + no.length + '）' })]));
        no.forEach((u) => b.appendChild(el('div', { class: 'small', text: u.name + (u.page ? '（讀到第 ' + u.page + ' 頁）' : '') })));
        b.appendChild(el('div', { class: 'small dc-gap' }, [el('b', { text: '已讀完（' + yes.length + '）' })]));
        yes.forEach((u) => b.appendChild(el('div', { class: 'small muted', text: u.name + '・' + u.done })));
      } catch (e) { b.textContent = e.message; }
    } })]);
    return b;
  }

  /** 從後端拿檔案（分段），存在記憶體裡，同一份第二次打開不用再下載 */
  async function getFile(id, onProg) {
    if (fileCache[id]) return fileCache[id];
    const parts = [];
    let r = await X().api('docs.file', { id: id, part: 0 });
    parts.push(fromB64(r.b64));
    for (let i = 1; i < r.parts; i++) { if (onProg) onProg(i / r.parts); const x = await X().api('docs.file', { id: id, part: i }, { silent: true }); parts.push(fromB64(x.b64)); }
    const all = new Uint8Array(parts.reduce((t, p) => t + p.length, 0));
    let o = 0; parts.forEach((p) => { all.set(p, o); o += p.length; });
    fileCache[id] = { bytes: all, mime: r.mime };
    return fileCache[id];
  }
  function fromB64(s) { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function toB64(u) { let s = ''; const CH = 0x8000; for (let i = 0; i < u.length; i += CH) s += String.fromCharCode.apply(null, u.subarray(i, i + CH)); return btoa(s); }

  async function loadPdfJs() {
    await window.GDScan.loadScript('lib/pdf.min.js');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
    return window.pdfjsLib;
  }

  /** PDF：一頁一頁畫在畫布上；上一頁／下一頁、鍵盤左右鍵、手機左右滑；記住讀到第幾頁 */
  async function pdf(main, d, mine, doneBtn) {
    const el = X().el;
    const stage = el('div', { class: 'dc-stage' });
    const cv = el('canvas', { class: 'dc-canvas', role: 'img', 'aria-label': d.name });
    stage.appendChild(cv);
    const msg = el('p', { class: 'small muted', text: '下載文件中…' });
    const pn = el('span', { class: 'dc-pn', 'aria-live': 'polite' });
    const prev = el('button', { class: 'btn btn-outline', text: '← 上一頁' }), next = el('button', { class: 'btn btn-outline', text: '下一頁 →' });
    const jump = el('select', { 'aria-label': '跳到第幾頁' });
    const full = el('button', { class: 'btn btn-primary', text: '⛶ 全螢幕' });
    let fs = null;   // 全螢幕：{ ov, cv, pn, bar, pg }
    main.appendChild(stage); main.appendChild(msg);
    main.appendChild(el('div', { class: 'dc-ctl' }, [prev, pn, jump, next, full]));
    main.appendChild(doneBtn);
    let doc, page = 1, busy = false, want = 0, saveT = 0;
    try {
      const f = await getFile(d.id, (p) => { msg.textContent = '下載文件中… ' + Math.round(p * 100) + '%'; });
      const lib = await loadPdfJs();
      doc = await lib.getDocument({ data: f.bytes.slice(), isEvalSupported: false, disableAutoFetch: true }).promise;
    } catch (e) { msg.textContent = '打不開這份 PDF：' + (e.message || e); return; }
    msg.textContent = '';
    const N = doc.numPages;
    for (let i = 1; i <= N; i++) jump.appendChild(el('option', { value: String(i), text: '第 ' + i + ' 頁' }));
    page = Math.min(N, Math.max(1, mine.page || 1));
    async function render(n) {
      want = n;
      if (busy) return;
      busy = true;
      try {
        while (want) {
          const p = want; want = 0;
          const pg = await doc.getPage(p);
          const v1 = pg.getViewport({ scale: 1 });
          const dpr = window.devicePixelRatio || 1;
          // 一般：跟畫面一樣寬；全螢幕：整頁塞進螢幕（不切掉）
          const tgt = fs ? fs.cv : cv;
          const fit = fs ? Math.min(fs.ov.clientWidth / v1.width, (fs.ov.clientHeight - 6) / v1.height) : (stage.clientWidth || 800) / v1.width;
          const vp = pg.getViewport({ scale: window.GDWM ? window.GDWM.capScale(Math.min(5, fit * dpr), v1.width) : Math.min(5, fit * dpr) });
          tgt.width = Math.round(vp.width); tgt.height = Math.round(vp.height);
          tgt.style.width = Math.round(vp.width / dpr) + 'px'; tgt.style.height = Math.round(vp.height / dpr) + 'px';
          if (!fs) { cv.style.width = '100%'; cv.style.height = 'auto'; }
          await pg.render({ canvasContext: tgt.getContext('2d'), viewport: vp }).promise;
          if (window.GDWM) window.GDWM.draw(tgt.getContext('2d'), tgt.width, tgt.height, wmOpt(p));
          page = p;
          pn.textContent = p + ' / ' + N; jump.value = String(p);
          if (fs) { fs.pn.textContent = p + ' / ' + N; fs.pg.style.width = (p / N * 100) + '%'; fs.prev.disabled = p <= 1; fs.next.disabled = p >= N; }
          cv.setAttribute('aria-label', d.name + '，第 ' + p + ' 頁，共 ' + N + ' 頁');
          prev.disabled = p <= 1; next.disabled = p >= N;
          doneBtn.classList.toggle('pulse', p >= N);
          clearTimeout(saveT);
          saveT = setTimeout(() => { X().api('docs.progress', { id: d.id, page: p, done: false }, { silent: true }).then((r) => { L.mine[d.id] = r; }).catch(() => {}); }, 1500);
        }
      } finally { busy = false; }
    }
    prev.addEventListener('click', () => { if (page > 1) render(page - 1); });
    next.addEventListener('click', () => { if (page < N) render(page + 1); });
    jump.addEventListener('change', () => render(Number(jump.value)));
    // ---------- 全螢幕：黑底、整頁顯示；點左右兩側、←／→、手機左右滑換頁；3 秒沒動作控制列自動藏 ----------
    let hideT = 0;
    function poke() {
      if (!fs) return;
      fs.ov.classList.remove('idle'); clearTimeout(hideT);
      hideT = setTimeout(() => { if (fs) fs.ov.classList.add('idle'); }, 3000);
    }
    function enterFs() {
      if (fs) return;
      const fcv = el('canvas', { class: 'dc-fs-cv', role: 'img', 'aria-label': d.name });
      const fpn = el('span', { class: 'dc-fs-n', 'aria-live': 'polite' });
      const fprev = el('button', { type: 'button', text: '←', 'aria-label': '上一頁' }), fnext = el('button', { type: 'button', text: '→', 'aria-label': '下一頁' });
      const fx = el('button', { type: 'button', text: '✕ 離開全螢幕（Esc）' });
      const fpg = el('i');
      const zl = el('div', { class: 'dc-fs-z l', role: 'button', tabindex: '0', 'aria-label': '上一頁' }), zr = el('div', { class: 'dc-fs-z r', role: 'button', tabindex: '0', 'aria-label': '下一頁' });
      const ov = el('div', { class: 'dc-fs wm-stage', role: 'dialog', 'aria-modal': 'true', 'aria-label': d.name + ' 全螢幕' }, [
        fcv, zl, zr, el('div', { class: 'dc-fs-pg' }, [fpg]), el('div', { class: 'dc-fs-bar' }, [fprev, fpn, fnext, fx])]);
      document.body.appendChild(ov);
      document.body.classList.add('dc-fs-on');
      fs = { ov: ov, cv: fcv, pn: fpn, pg: fpg, prev: fprev, next: fnext };
      const go = (k) => { poke(); if (k < 0 && page > 1) render(page - 1); if (k > 0 && page < N) render(page + 1); };
      fprev.addEventListener('click', () => go(-1)); fnext.addEventListener('click', () => go(1)); fx.addEventListener('click', exitFs);
      zl.addEventListener('click', () => go(-1)); zr.addEventListener('click', () => go(1));
      [zl, zr].forEach((z, i) => z.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(i ? 1 : -1); } }));
      ov.addEventListener('mousemove', poke); ov.addEventListener('touchstart', poke, { passive: true });
      let tx = 0;
      ov.addEventListener('touchstart', (e) => { tx = e.touches[0].clientX; }, { passive: true });
      ov.addEventListener('touchend', (e) => { const dx = e.changedTouches[0].clientX - tx; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); });
      // 電腦、Android：真的全螢幕；iPhone Safari 不支援，就用鋪滿畫面的方式
      const req = ov.requestFullscreen || ov.webkitRequestFullscreen;
      if (req) { try { const r = req.call(ov); if (r && r.catch) r.catch(() => {}); } catch (e) { /* 不支援就算了 */ } }
      poke(); fx.focus();
      setTimeout(() => render(page), 60);
    }
    function exitFs() {
      if (!fs) return;
      const f = fs; fs = null; clearTimeout(hideT);
      f.ov.remove(); document.body.classList.remove('dc-fs-on');
      const fe = document.fullscreenElement || document.webkitFullscreenElement;
      if (fe) { const ex = document.exitFullscreen || document.webkitExitFullscreen; try { const r = ex.call(document); if (r && r.catch) r.catch(() => {}); } catch (e) { /* 已經離開 */ } }
      render(page); full.focus();
    }
    // 使用者用瀏覽器的方式離開全螢幕（按 Esc）：一起關掉
    const onFsChange = () => { if (fs && !(document.fullscreenElement || document.webkitFullscreenElement) && fs.wasFull) exitFs(); else if (fs) { fs.wasFull = !!(document.fullscreenElement || document.webkitFullscreenElement); render(page); } };
    document.addEventListener('fullscreenchange', onFsChange); document.addEventListener('webkitfullscreenchange', onFsChange);
    full.addEventListener('click', enterFs);
    const key = (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || '')) return;
      if (e.key === 'ArrowRight' && page < N) { poke(); render(page + 1); }
      if (e.key === 'ArrowLeft' && page > 1) { poke(); render(page - 1); }
      if (e.key === 'Escape' && fs) exitFs();
    };
    document.addEventListener('keydown', key);
    let sx = 0;
    stage.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
    stage.addEventListener('touchend', (e) => { const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) { if (dx < 0 && page < N) render(page + 1); if (dx > 0 && page > 1) render(page - 1); } });
    let rt; const onResize = () => { clearTimeout(rt); rt = setTimeout(() => render(page), 200); };
    window.addEventListener('resize', onResize);
    viewer = { stop() { exitFs(); document.removeEventListener('keydown', key); window.removeEventListener('resize', onResize);
      document.removeEventListener('fullscreenchange', onFsChange); document.removeEventListener('webkitfullscreenchange', onFsChange); try { doc.destroy(); } catch (e) {} } };
    render(page);
  }

  /** 文章：像部落格一樣往下讀；圖片從後端拿；影片、連結開新分頁（網頁安全設定不允許內嵌其他網站） */
  async function article(main, d) {
    const el = X().el;
    const art = el('article', { class: 'dc-art wm-art' });
    main.appendChild(art);
    if (window.GDWM) { const ov = el('div', { class: 'wm-over', 'aria-hidden': 'true' }); ov.style.backgroundImage = 'url(' + window.GDWM.tile(wmOpt(9)) + ')'; art.appendChild(ov); }
    art.appendChild(el('small', { class: 'muted', text: [d.cat, d.brand, d.by, d.date].filter(Boolean).join('・') }));
    art.appendChild(el('h2', { text: d.name }));
    for (const b of d.blocks || []) {
      if (b.t === 'h') art.appendChild(el('h3', { text: b.text }));
      else if (b.t === 'p') b.text.split(/\n{2,}/).forEach((para) => art.appendChild(el('p', { text: para })));
      else if (b.t === 'img') {
        const fig = el('figure', {}, [el('div', { class: 'dc-imgph', text: '圖片載入中…' }), b.cap ? el('figcaption', { class: 'small muted', text: b.cap }) : null]);
        art.appendChild(fig);
        X().api('docs.file', { id: d.id, img: b.f }, { silent: true }).then(async (r) => {
          const cvs = el('canvas', { class: 'dc-img', role: 'img', 'aria-label': b.cap || '圖片' });
          await wmImage(cvs, 'data:' + r.mime + ';base64,' + r.b64, wmOpt(b.f.length));
          fig.firstChild.replaceWith(cvs);
        }).catch(() => { fig.firstChild.textContent = '圖片讀不到'; });
      } else if (b.t === 'video' || b.t === 'link') {
        const yt = /youtu\.?be/.test(b.url);
        art.appendChild(el('a', { class: 'dc-link', href: b.url, target: '_blank', rel: 'noopener noreferrer' }, [
          el('span', { class: 'dc-link-ic', text: b.t === 'video' || yt ? '▶' : '🔗' }),
          el('span', {}, [el('b', { text: b.text || (yt ? 'YouTube 影片' : b.t === 'video' ? '影片' : '連結') }), el('small', { class: 'muted', text: b.url })])
        ]));
      }
    }
  }

  /* ---------- 臨時公開連結（只有管理者） ---------- */

  function modal(title, kids) {
    const el = X().el;
    const close = () => bg.remove();
    const bg = el('div', { class: 'drawer-bg', onclick: (e) => { if (e.target === bg) close(); } }, [
      el('div', { class: 'modal dc-share', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [
        el('div', { class: 'drawer-head' }, [el('h2', { text: title }), el('button', { class: 'icon-btn', text: '✕', 'aria-label': '關閉', onclick: close })])
      ].concat(kids))]);
    document.body.appendChild(bg);
    bg.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    return { bg: bg, close: close, body: bg.firstChild };
  }
  function leftText(ms) {
    if (ms <= 0) return '已過期';
    const h = Math.floor(ms / 3600000);
    return h >= 24 ? '剩 ' + Math.floor(h / 24) + ' 天 ' + (h % 24) + ' 小時' : '剩 ' + h + ' 小時 ' + Math.floor(ms % 3600000 / 60000) + ' 分';
  }
  /** 有設定獨立網址（GitHub 組織）就用它：https://gd-audio-docs.github.io/#<碼>；沒設定才用總入口自己的 share.html */
  function shareUrl(token, base) {
    if (base) return base + '#' + token;
    return location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, '') + 'share.html#' + token;
  }
  function baseRow() {
    const el = X().el;
    const txt = el('span', { class: 'small' });
    const show = () => {
      txt.textContent = L.shareBase ? '連結網址：' + L.shareBase.replace(/^https:\/\//, '') : '連結網址：還沒設定獨立網址（目前會顯示總入口的網址）';
      txt.className = 'small' + (L.shareBase ? ' muted' : ' warn');
    };
    show();
    const edit = el('button', { type: 'button', class: 'copy', text: '設定', onclick: async () => {
      const v = window.prompt('分享頁網址（GitHub 組織的網址，例：https://gd-audio-docs.github.io/）\n留空＝改回用總入口的網址', L.shareBase || 'https://gd-audio-docs.github.io/');
      if (v === null) return;
      try { const r = await X().api('docs.shareBase', { base: v }); L.shareBase = r.base; show(); X().toast('已儲存，之後產生的連結會用這個網址'); } catch (e) { X().toast(e.message); }
    } });
    return el('div', { class: 'dc-share-top' }, [txt, edit]);
  }

  function shareDialog(d) {
    const el = X().el;
    let days = 3;
    const chips = [1, 3, 7].map((n) => el('button', { type: 'button', class: 'chip' + (n === days ? ' on' : ''), text: n + ' 天', 'aria-pressed': String(n === days) }));
    chips.forEach((c, i) => c.addEventListener('click', () => { days = [1, 3, 7][i]; chips.forEach((x, j) => { x.classList.toggle('on', i === j); x.setAttribute('aria-pressed', String(i === j)); }); }));
    const pw = el('input', { type: 'text', inputmode: 'numeric', maxlength: '8', value: String(Math.floor(1000 + Math.random() * 9000)), 'aria-label': '密碼' });
    const regen = el('button', { type: 'button', class: 'copy', text: '重產', onclick: () => { pw.value = String(Math.floor(1000 + Math.random() * 9000)); } });
    const names = el('textarea', { rows: '3', id: 'dc-share-names', class: 'dc-share-ta dc-share-names-in', placeholder: '例：\nXX音響 王小明\nYY科技 陳美華', 'aria-describedby': 'dc-share-names-hint' });
    const make = el('button', { type: 'button', class: 'btn btn-primary', text: '產生連結' });
    const out = el('div', { class: 'dc-share-out' });
    const list = el('div', { class: 'dc-share-list' }, [el('p', { class: 'small muted', text: '讀取已發出的連結…' })]);
    modal('🔗 臨時公開連結', [
      el('p', { class: 'small muted', text: d.name }),
      el('p', { class: 'small warn', text: '拿到連結＋密碼的人不用登入就能線上看（不能下載）。每頁都會印上對方輸入的名稱和識別碼。' }),
      baseRow(),
      el('div', { class: 'field' }, [el('label', { text: '有效期限' }), el('div', { class: 'chips' }, chips)]),
      el('div', { class: 'field' }, [el('label', { text: '密碼（4～8 位數字）' }), el('div', { class: 'dc-share-pw' }, [pw, regen])]),
      el('div', { class: 'field' }, [el('label', { for: 'dc-share-names', text: '限定觀看者名稱（選填，一行一個）' }), names,
        el('small', { id: 'dc-share-names-hint', class: 'muted', text: '空白＝任何名稱都能進；有填的話，對方要輸入其中一個名稱才能看（比對會忽略空白、全形半形、大小寫）' })]),
      make, out,
      el('h3', { text: '已發出的連結' }), list
    ]);
    async function loadList() {
      try {
        const rows = await X().api('docs.shareList', { id: d.id }, { silent: true });
        list.textContent = '';
        if (!rows.length) { list.appendChild(el('p', { class: 'small muted', text: '還沒有發過連結' })); return; }
        rows.forEach((s) => {
          const act = s.state === '有效' ? el('button', { class: 'copy danger', text: '撤銷', onclick: async () => {
            if (!confirmBox('撤銷後這個連結馬上不能看，確定嗎？')) return;
            try { await X().api('docs.shareRevoke', { sid: s.id }); X().toast('已撤銷'); loadList(); } catch (e) { X().toast(e.message); }
          } }) : el('span', { class: 'small muted', text: s.state });
          const logs = el('div', { class: 'dc-share-logs' }, s.logs.length ? s.logs.map((g) => g.blocked
            ? el('div', { class: 'small dc-share-blocked', text: '✕ 被擋：「' + g.name + '」' + g.at })
            : el('div', { class: 'small' }, [el('b', { text: g.name }), el('span', { class: 'muted', text: '　' + g.code + '・' + g.at + '・看到 ' + g.page + (g.pages ? '／' + g.pages : '') + ' 頁' })])) : [el('div', { class: 'small muted', text: '還沒有人打開' })]);
          list.appendChild(el('div', { class: 'dc-share-row' + (s.state === '有效' ? '' : ' off') }, [
            el('div', { class: 'dc-share-top' }, [el('span', { text: (s.state === '有效' ? leftText(s.left) : s.at + ' 發出') + '・開啟 ' + s.opens + ' 次・密碼 ' + s.pw }), act]),
            s.names && s.names.length ? el('div', { class: 'small dc-share-names', text: '限定：' + s.names.join('、') }) : null,
            logs]));
        });
      } catch (e) { list.textContent = ''; list.appendChild(el('p', { class: 'warn', text: e.message })); }
    }
    make.addEventListener('click', async () => {
      if (!/^\d{4,8}$/.test(pw.value.trim())) { X().toast('密碼請用 4～8 位數字'); pw.focus(); return; }
      make.disabled = true;
      try {
        const r = await X().api('docs.shareCreate', { id: d.id, days: days, pw: pw.value.trim(), names: names.value });
        const url = shareUrl(r.token, r.base);
        const who = r.names && r.names.length ? '\n請輸入名稱：' + (r.names.length === 1 ? r.names[0] : '您的公司＋姓名') : '';
        const msg = d.name + '\n' + url + '\n密碼：' + r.pw + who + '\n（' + r.expires + ' 前有效，只能線上觀看）';
        const ta = el('textarea', { class: 'dc-share-ta', readonly: 'readonly', rows: '4', 'aria-label': '連結和密碼' });
        ta.value = msg;
        const cp = el('button', { type: 'button', class: 'btn btn-primary', text: '📋 複製連結＋密碼', onclick: () => {
          navigator.clipboard.writeText(msg).then(() => X().toast('已複製，可以直接貼到 LINE'), () => { ta.select(); X().toast('請手動複製'); });
        } });
        out.textContent = '';
        out.appendChild(el('p', { class: 'small', text: '✓ 已產生。這個連結只會顯示這一次（系統只存加密後的碼），請現在複製。' }));
        out.appendChild(ta); out.appendChild(cp);
        loadList();
      } catch (e) { X().toast(e.message); }
      finally { make.disabled = false; }
    });
    loadList();
  }
  function confirmBox(t) { return window.confirm(t); }

  /** 查截圖來源：丟截圖進來 → 拉高對比讓隱藏識別碼浮出來 → 輸入識別碼查是誰 */
  function traceDialog() {
    const el = X().el;
    const file = el('input', { type: 'file', accept: 'image/*', 'aria-label': '選截圖' });
    const view = el('div', { class: 'dc-trace-view' });
    const code = el('input', { type: 'text', maxlength: '4', placeholder: '例：K7QA', 'aria-label': '識別碼' });
    const go = el('button', { type: 'button', class: 'btn btn-primary', text: '查詢' });
    const res = el('div', { class: 'dc-trace-res', 'aria-live': 'polite' });
    modal('🔍 查截圖來源', [
      el('p', { class: 'small muted', text: '1. 選外流的截圖 → 會把很淡的地方拉高對比，畫面上會浮出重複的 4 碼小字（就是識別碼）。看得到的浮水印被 AI 洗掉，通常這層還在。' }),
      el('p', { class: 'small muted', text: '2. 輸入看到的識別碼查詢。公司同事看文件的浮水印是 email，直接就看得出是誰。' }),
      file, view,
      el('div', { class: 'dc-share-pw' }, [code, go]), res
    ]);
    file.addEventListener('change', () => {
      const f = file.files && file.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        const im = new Image();
        im.onload = () => {
          const c = window.GDWM.reveal(im);
          c.className = 'dc-trace-cv';
          view.textContent = '';
          view.appendChild(el('small', { class: 'muted', text: '對比拉高後（可以點開看大圖、放大找小字）：' }));
          view.appendChild(c);
          c.addEventListener('click', () => { const w = window.open(); if (w) { const i = w.document.createElement('img'); i.src = c.toDataURL('image/png'); i.style.maxWidth = 'none'; w.document.body.appendChild(i); } });
        };
        im.src = rd.result;
      };
      rd.readAsDataURL(f);
    });
    go.addEventListener('click', async () => {
      res.textContent = '';
      try {
        const rows = await X().api('docs.shareTrace', { code: code.value });
        if (!rows.length) { res.appendChild(el('p', { class: 'small muted', text: '查不到這個識別碼（可能看錯字，識別碼不會有 0、O、1、I、L、2、Z、5、S、6、B、8）' })); return; }
        rows.forEach((g) => res.appendChild(el('div', { class: 'dc-share-row' }, [el('b', { text: g.name }),
          el('div', { class: 'small muted', text: g.doc + '・' + g.at + ' 開啟・看到 ' + g.page + (g.pages ? '／' + g.pages : '') + ' 頁・最後 ' + g.last })])));
      } catch (e) { res.appendChild(el('p', { class: 'warn', text: e.message })); }
    });
  }

  async function del(d) {
    if (!confirm('刪除「' + d.name + '」？上傳的檔案會丟到你雲端硬碟的垃圾桶（30 天內可以救回）。')) return;
    try { await X().api('docs.delete', { id: d.id }); X().toast('已刪除'); L = null; location.hash = '#docs'; } catch (e) { X().toast(e.message); }
  }

  /* ---------- 上傳／寫文章／修改 ---------- */

  async function editor(d) {
    const el = X().el;
    try { await loadList(); } catch (e) { /* 用預設分類 */ }
    if (!L || !L.canEdit) { paint([header('上傳文件', true), el('p', { class: 'warn', text: '只有管理者和 PM 可以上傳文件' })]); return; }
    d = d || {};
    let kind = d.kind || 'file', fileId = '', mime = d.mime || '', pages = d.pages || 0;
    const cats = L.cats.concat(Array.from(new Set(L.docs.map((x) => x.cat).filter((c) => c && L.cats.indexOf(c) < 0))));
    const f = {
      name: el('input', { maxlength: '120', value: d.name || '', placeholder: '例如：SLXD 規格書、Shure 無線系統入門' }),
      brand: el('input', { maxlength: '30', value: d.brand || 'Shure', list: 'dc-brands' }),
      cat: el('select', {}, cats.map((c) => el('option', { value: c, text: c }))),
      roles: el('select', {}, [['', '全部同事'], ['業務', '只有業務'], ['PM', '只有 PM'], ['業務,PM', '業務和 PM']].map((o) => el('option', { value: o[0], text: o[1] }))),
      req: el('input', { type: 'checkbox' }),
      desc: el('textarea', { rows: '2', maxlength: '300', placeholder: '一兩句話說明這份文件（選填）' }),
      kw: el('input', { maxlength: '200', placeholder: '搜尋用的型號、關鍵字，空白分開（選填）', value: d.kw || '' }),
      url: el('input', { type: 'url', maxlength: '500', placeholder: 'https://…', value: d.url || '' })
    };
    f.cat.value = d.cat || (location.hash.indexOf('training') >= 0 ? '教育訓練' : cats[0]);
    f.roles.value = d.roles || ''; f.req.checked = !!d.req; f.desc.value = d.desc || '';
    const brands = el('datalist', { id: 'dc-brands' }, Array.from(new Set(['Shure', 'ifi'].concat((L.docs || []).map((x) => x.brand).filter(Boolean)))).map((b) => el('option', { value: b })));
    const area = el('div', { class: 'dc-kind' });
    const seg = el('div', { class: 'seg' });
    const msg = el('p', { class: 'warn small', role: 'alert' });
    const save = el('button', { class: 'btn btn-primary big', text: d.id ? '儲存' : '發布' });
    let blocks = (d.blocks || []).map((b) => Object.assign({}, b));
    if (d.id && d.kind === 'article' && !d.blocks) { try { const full = await X().api('docs.get', { id: d.id }); blocks = full.blocks || []; } catch (e) { /* 空的 */ } }
    if (!blocks.length) blocks = [{ t: 'p', text: '' }];
    function drawSeg() {
      seg.textContent = '';
      [['file', '上傳 PDF／圖片'], ['article', '寫文章'], ['link', '外部連結']].forEach((k) => seg.appendChild(el('button', { type: 'button', class: kind === k[0] ? 'on' : '', 'aria-pressed': String(kind === k[0]), text: k[1],
        onclick: () => { kind = k[0]; drawSeg(); drawArea(); } })));
    }
    function drawArea() {
      area.textContent = '';
      if (kind === 'file') fileArea(); else if (kind === 'article') articleArea(); else area.appendChild(field('網址', f.url));
    }
    function fileArea() {
      const inp = el('input', { type: 'file', accept: 'application/pdf,image/png,image/jpeg,image/webp', 'aria-label': '選檔案' });
      const st = el('p', { class: 'small', text: d.id && d.kind === 'file' ? '目前的檔案：' + (d.type || '') + (d.pages ? ' ' + d.pages + ' 頁' : '') + '（要換才需要重新選）' : '' });
      area.appendChild(el('div', { class: 'drop dc-drop' }, [el('b', { text: '選 PDF 或圖片（最大 10MB）' }), el('br'),
        el('span', { class: 'small muted', text: 'PowerPoint／Keynote 請先「另存新檔 → PDF」，簡報每一頁就是 PDF 的一頁；手機也能翻。' }), el('br'), inp]));
      area.appendChild(st);
      inp.addEventListener('change', async () => {
        const file = inp.files[0]; if (!file) return;
        if (file.size > 10 * 1024 * 1024) { st.textContent = '檔案超過 10MB：PDF 可以先用「縮小檔案大小」或線上壓縮'; inp.value = ''; return; }
        if (!/^(application\/pdf|image\/(png|jpeg|webp))$/.test(file.type)) { st.textContent = '只能選 PDF 或圖片'; inp.value = ''; return; }
        st.textContent = '準備上傳…'; save.disabled = true;
        try {
          const buf = new Uint8Array(await file.arrayBuffer());
          if (file.type === 'application/pdf') {
            const lib = await loadPdfJs();
            const pd = await lib.getDocument({ data: buf.slice(), isEvalSupported: false }).promise;
            pages = pd.numPages; pd.destroy();
          } else pages = 0;
          st.textContent = '上傳中…（' + Math.round(file.size / 1024) + ' KB' + (pages ? '，' + pages + ' 頁' : '') + '）';
          const r = await X().api('docs.upload', { name: file.name, mime: file.type, b64: toB64(buf) });
          fileId = r.fileId; mime = file.type;
          if (!f.name.value.trim()) f.name.value = file.name.replace(/\.[^.]+$/, '');
          st.textContent = '✓ 已上傳：' + file.name + (pages ? '（' + pages + ' 頁）' : '') + '，按「' + save.textContent + '」完成';
        } catch (e) { st.textContent = '上傳失敗：' + e.message; }
        save.disabled = false;
      });
    }
    function articleArea() {
      const list = el('div', { class: 'dc-blocks' });
      area.appendChild(el('p', { class: 'small muted', text: '一塊一塊往下排：段落、小標題、圖片、影片或連結。可以用 ↑↓ 調順序。' }));
      area.appendChild(list);
      const add = (t) => { blocks.push(t === 'img' ? { t: 'img', f: '', cap: '' } : t === 'video' ? { t: 'video', url: '', text: '' } : { t: t, text: '' }); drawBlocks(); const last = list.lastChild && list.lastChild.querySelector('textarea,input'); if (last) last.focus(); };
      area.appendChild(el('div', { class: 'cust-act' }, [['p', '＋ 段落'], ['h', '＋ 小標題'], ['img', '＋ 圖片'], ['video', '＋ 影片／連結']].map((x) =>
        el('button', { type: 'button', class: 'copy', text: x[1], onclick: () => add(x[0]) }))));
      function drawBlocks() {
        list.textContent = '';
        blocks.forEach((b, i) => {
          const tools = el('div', { class: 'dc-btools' }, [
            el('span', { class: 'small muted', text: { p: '段落', h: '小標題', img: '圖片', video: '影片／連結' }[b.t] || '段落' }),
            el('button', { type: 'button', class: 'copy', text: '↑', 'aria-label': '往上', disabled: i === 0, onclick: () => { blocks.splice(i - 1, 0, blocks.splice(i, 1)[0]); drawBlocks(); } }),
            el('button', { type: 'button', class: 'copy', text: '↓', 'aria-label': '往下', disabled: i === blocks.length - 1, onclick: () => { blocks.splice(i + 1, 0, blocks.splice(i, 1)[0]); drawBlocks(); } }),
            el('button', { type: 'button', class: 'copy', text: '✕', 'aria-label': '刪除這塊', onclick: () => { blocks.splice(i, 1); if (!blocks.length) blocks.push({ t: 'p', text: '' }); drawBlocks(); } })
          ]);
          let body;
          if (b.t === 'p') { body = el('textarea', { rows: '4', maxlength: '5000', placeholder: '寫一段文字（空一行＝分段）', 'aria-label': '段落' }); body.value = b.text || ''; body.addEventListener('input', () => { b.text = body.value; }); }
          else if (b.t === 'h') { body = el('input', { maxlength: '120', placeholder: '小標題', value: b.text || '', 'aria-label': '小標題' }); body.addEventListener('input', () => { b.text = body.value; }); }
          else if (b.t === 'video') {
            const u = el('input', { type: 'url', maxlength: '500', placeholder: 'https://youtu.be/…', value: b.url || '', 'aria-label': '影片網址' });
            const tx = el('input', { maxlength: '200', placeholder: '顯示的文字（選填）', value: b.text || '', 'aria-label': '顯示文字' });
            u.addEventListener('input', () => { b.url = u.value.trim(); }); tx.addEventListener('input', () => { b.text = tx.value; });
            body = el('div', { class: 'dc-bgrid' }, [u, tx]);
          } else {
            const inp = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', 'aria-label': '選圖片' });
            const cap = el('input', { maxlength: '200', placeholder: '圖說（選填）', value: b.cap || '', 'aria-label': '圖說' });
            const st = el('span', { class: 'small', text: b.f ? '✓ 已有圖片' : '' });
            cap.addEventListener('input', () => { b.cap = cap.value; });
            inp.addEventListener('change', async () => {
              const file = inp.files[0]; if (!file) return;
              st.textContent = '壓縮上傳中…';
              try { const s = await shrinkImg(file); const r = await X().api('docs.upload', { name: file.name.replace(/\.[^.]+$/, '') + '.jpg', mime: 'image/jpeg', b64: s }, { silent: true }); b.f = r.fileId; st.textContent = '✓ 已上傳'; }
              catch (e) { st.textContent = '上傳失敗：' + e.message; }
            });
            body = el('div', { class: 'dc-bgrid' }, [inp, st, cap]);
          }
          list.appendChild(el('div', { class: 'dc-block' }, [tools, body]));
        });
      }
      drawBlocks();
    }
    save.addEventListener('click', async () => {
      msg.textContent = '';
      if (!f.name.value.trim()) { msg.textContent = '請填文件名稱'; return; }
      const data = { id: d.id, kind: kind, name: f.name.value, brand: f.brand.value, cat: f.cat.value, roles: f.roles.value, req: f.req.checked, desc: f.desc.value, kw: f.kw.value };
      if (kind === 'file') { if (!fileId && !(d.id && d.kind === 'file')) { msg.textContent = '請先選檔案（上傳完成才能發布）'; return; } data.fileId = fileId; data.mime = mime; data.pages = pages; }
      if (kind === 'link') data.url = f.url.value.trim();
      if (kind === 'article') {
        if (blocks.some((b) => b.t === 'img' && !b.f)) { msg.textContent = '有圖片還沒選檔案（或刪掉那塊）'; return; }
        data.blocks = blocks;
      }
      save.disabled = true;
      try { const r = await X().api('docs.save', data); L = null; X().toast('已發布'); location.hash = '#docs/' + encodeURIComponent(r.id); }
      catch (e) { msg.textContent = e.message; save.disabled = false; }
    });
    paint([header(d.id ? '修改：' + d.name : '上傳文件／寫文章', true), el('div', { class: 'panel sv-body dc-form' }, [
      seg, area,
      field('名稱', f.name),
      el('div', { class: 'dc-2' }, [field('品牌', f.brand), field('分類', f.cat)]), brands,
      el('div', { class: 'dc-2' }, [field('給誰看', f.roles), el('label', { class: 'ck dc-reqck' }, [f.req, '必修（首頁提醒還沒讀的人）'])]),
      field('說明', f.desc), field('搜尋關鍵字', f.kw),
      msg, el('div', { class: 'sendbar' }, [el('span', { class: 'sendbar-t', text: '發布後同事在首頁「技術文件」就看得到' }), save])
    ])]);
    drawSeg(); drawArea();
  }

  /** 文章圖片：最長邊 1600、JPEG，避免手機照片太大 */
  function shrinkImg(file) {
    return new Promise((ok, bad) => {
      const rd = new FileReader();
      rd.onload = () => {
        const im = new Image();
        im.onload = () => {
          const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
          const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
          const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
          ok(c.toDataURL('image/jpeg', 0.82).split(',')[1]);
        };
        im.onerror = () => bad(new Error('不是圖片')); im.src = rd.result;
      };
      rd.onerror = () => bad(new Error('讀檔失敗')); rd.readAsDataURL(file);
    });
  }

  let fid = 0;
  function field(label, input) {
    const el = X().el;
    input.id = input.id || 'df-' + (++fid);
    return el('div', { class: 'field' }, [el('label', { for: input.id, text: label }), input]);
  }

  window.GDDocs = {
    open(container, sub) {
      box = container;
      if (viewer) { viewer.stop(); viewer = null; }
      if (window.GDWM) window.GDWM.unprotect();
      box.classList.remove('dc-full');
      sub = sub ? decodeURIComponent(sub) : '';
      if (!sub) center(); else if (sub === 'new' || sub === 'training') editor(null); else view(sub);
    },
    close() { if (viewer) { viewer.stop(); viewer = null; } if (window.GDWM) window.GDWM.unprotect(); if (box) box.classList.remove('dc-full'); }
  };
})();
