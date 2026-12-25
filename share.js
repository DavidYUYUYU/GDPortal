/* GD 業務總入口 — 臨時公開連結頁 v1.12.0
 * https://<組織>.github.io/#<22 碼連結碼>（舊格式 share.html#t=<48 碼> 也能開）：輸入名稱＋密碼＋勾選同意 → 線上看（不能下載）。
 * 連結碼放在 # 後面：不會出現在伺服器紀錄或傳給其他網站。
 * 每頁都畫上「名稱＋識別碼＋時間」浮水印（wm.js），識別碼對應後端的觀看紀錄。
 */
(function () {
  'use strict';
  const CFG = window.GD_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const main = $('sh-main');
  let token = '', S = null, leftT = 0;

  function el(tag, attrs, kids) {
    const n = document.createElement(tag);
    Object.keys(attrs || {}).forEach((k) => {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    });
    (kids || []).forEach((c) => { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  async function call(action, data) {
    const res = await fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: action, data: data || null }), credentials: 'omit', referrerPolicy: 'no-referrer' });
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || '錯誤');
    return j.data;
  }
  function paint(kids) { main.textContent = ''; kids.forEach((k) => { if (k) main.appendChild(k); }); }
  function leftText(ms) {
    if (ms <= 0) return '已過期';
    const h = Math.floor(ms / 3600000);
    return h >= 24 ? '剩 ' + Math.floor(h / 24) + ' 天 ' + (h % 24) + ' 小時' : h >= 1 ? '剩 ' + h + ' 小時' : '剩 ' + Math.max(1, Math.floor(ms / 60000)) + ' 分鐘';
  }
  function countdown(left) {
    const end = Date.now() + left;
    clearInterval(leftT);
    const tick = () => { const ms = end - Date.now(); $('sh-left').textContent = leftText(ms); if (ms <= 0) { clearInterval(leftT); dead('連結已到期'); } };
    tick(); leftT = setInterval(tick, 30000);
  }
  function dead(msg) {
    if (window.GDWM) window.GDWM.unprotect();
    S = null;
    $('sh-left').textContent = '';
    paint([el('div', { class: 'sh-card sh-dead' }, [el('b', { text: msg || '連結已失效' }), el('p', { class: 'sh-muted', text: '這個連結已經過期或被撤銷，如果還需要觀看，請聯絡提供連結給您的 GDAUDIO 人員。' })])]);
  }

  /* ---------- 入口：名稱＋密碼＋同意 ---------- */
  async function start() {
    token = (location.hash.match(/^#(?:t=)?([0-9A-Za-z]{22}|[0-9a-f]{48})$/) || [])[1] || '';
    if (!CFG.API_URL || !token) { dead('連結不完整'); return; }
    let info;
    try { info = await call('share.info', { t: token }); } catch (e) { paint([el('div', { class: 'sh-card' }, [el('p', { class: 'sh-err', text: '暫時連不上：' + e.message })])]); return; }
    if (!info.valid) { dead(); return; }
    countdown(info.left);
    gate(info);
  }
  /** 進度圈：白色頁面（投影片比例）＋正中央圓圈。等待時會慢慢往目標推進，不會卡在同一點 */
  function makeLoader() {
    const R = 27, C = 2 * Math.PI * R, NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 64 64'); svg.setAttribute('class', 'sh-ring'); svg.setAttribute('aria-hidden', 'true');
    const c0 = document.createElementNS(NS, 'circle'), c1 = document.createElementNS(NS, 'circle');
    [c0, c1].forEach((c) => { c.setAttribute('cx', '32'); c.setAttribute('cy', '32'); c.setAttribute('r', String(R)); c.setAttribute('fill', 'none'); c.setAttribute('stroke-width', '6'); svg.appendChild(c); });
    c0.setAttribute('class', 'sh-ring-bg'); c1.setAttribute('class', 'sh-ring-fg');
    c1.setAttribute('stroke-dasharray', String(C)); c1.setAttribute('transform', 'rotate(-90 32 32)');
    const pct = el('span', { class: 'sh-pct' });
    const lmsg = el('span', { class: 'sh-lmsg', 'aria-live': 'polite' });
    const node = el('div', { class: 'sh-load' }, [el('div', { class: 'sh-ringbox' }, [svg, pct]), lmsg]);
    let p = 0, target = 0, t = 0;
    const draw = () => { c1.setAttribute('stroke-dashoffset', String(C * (1 - p))); pct.textContent = Math.round(p * 100) + '%'; };
    const L = {
      node: node,
      msg(text) { lmsg.textContent = text; return L; },
      set(v) { p = Math.max(p, Math.min(1, v)); target = Math.max(target, p); draw(); return L; },
      creep(to) {   // 慢慢推到 to（每次走剩下距離的 6%，所以不會先到）
        target = Math.max(target, Math.min(0.99, to));
        if (!t) t = setInterval(() => { if (p < target - 0.002) { p += (target - p) * 0.06; draw(); } }, 120);
        return L;
      },
      stop() { clearInterval(t); t = 0; node.remove(); }
    };
    draw();
    return L;
  }

  function gate(info) {
    let saved = '';
    try { saved = sessionStorage.getItem('gd_share_name') || ''; } catch (e) { /* 不支援 */ }
    const name = el('input', { type: 'text', id: 'sh-name', maxlength: '40', autocomplete: 'name', placeholder: '例：XX 音響 王小明', 'aria-describedby': 'sh-err' });
    name.value = saved;
    const pw = el('input', { type: 'password', id: 'sh-pw', inputmode: 'numeric', maxlength: '8', autocomplete: 'off', placeholder: '請輸入密碼', 'aria-describedby': 'sh-err' });
    const agree = el('input', { type: 'checkbox', id: 'sh-agree' });
    const err = el('p', { class: 'sh-err', id: 'sh-err', 'aria-live': 'polite' });
    const btn = el('button', { class: 'sh-btn', type: 'button', text: '開始觀看' });
    const go = async () => {
      err.textContent = '';
      if (name.value.trim().length < 2) { err.textContent = '請輸入您的名稱（公司／姓名，至少 2 個字）'; name.focus(); return; }
      if (!pw.value.trim()) { err.textContent = '請輸入密碼'; pw.focus(); return; }
      if (!agree.checked) { err.textContent = '請先勾選同意'; agree.focus(); return; }
      btn.disabled = true; btn.textContent = '核對中…';
      // 一按就切到白色頁面＋進度圈（核對密碼這段最久，不讓畫面停在輸入框）
      const LD = makeLoader().msg('核對名稱和密碼…').set(0.03).creep(0.3);
      paint([el('div', { class: 'sh-head' }, [el('h1', { text: info.name }), el('span', { class: 'sh-muted', text: '觀看者：' + name.value.trim() })]),
        el('div', { class: 'sh-stage' }, [LD.node])]);
      try {
        S = await call('share.open', { t: token, name: name.value.trim(), pw: pw.value.trim(), agree: true });
        try { sessionStorage.setItem('gd_share_name', name.value.trim()); } catch (e) { /* 不支援 */ }
        countdown(S.left);
        LD.set(0.3);
        view(LD);
      } catch (e) {
        LD.stop();
        if (/失效/.test(e.message)) { dead(); return; }
        paint([card]);   // 回到輸入畫面，名稱和密碼都還在
        if (/鎖|太多次/.test(e.message)) { btn.disabled = true; btn.textContent = '請 10 分鐘後再試'; err.textContent = e.message; return; }
        err.textContent = e.message; btn.disabled = false; btn.textContent = '開始觀看';
        pw.focus();
      }
    };
    btn.addEventListener('click', go);
    [name, pw].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }));
    [name, pw, agree].forEach((i) => i.addEventListener('input', () => { err.textContent = ''; }));
    const card = el('div', { class: 'sh-card' }, [
      el('h1', { text: info.name }),
      el('p', { class: 'sh-muted', text: 'GDAUDIO Academy 提供・' + info.expires + ' 前有效・只能線上觀看' }),
      el('label', { for: 'sh-name', text: '您的名稱（公司／姓名）' }), name,
      el('label', { for: 'sh-pw', text: '密碼' }), pw,
      el('label', { class: 'sh-agree', for: 'sh-agree' }, [agree, el('span', { text: '我了解：畫面上會印出我的名稱與識別碼，本文件僅供觀看，截圖、翻拍或外流皆可追查到我。' })]),
      err, btn
    ]);
    paint([card]);
    (saved ? pw : name).focus();
  }

  /* ---------- 觀看 ---------- */
  function wm(seed) { return { text: S.viewer, code: S.code, time: String(S.at || '').replace(/^\d{4}\//, '').replace(/^0/, ''), seed: seed }; }
  function b64ToU8(s) { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  async function fetchFile(extra, onProg) {
    const parts = [];
    const r = await call('share.file', Object.assign({ sid: S.sid, part: 0 }, extra || {}));
    parts.push(b64ToU8(r.b64));
    for (let i = 1; i < r.parts; i++) { if (onProg) onProg(i / r.parts); const x = await call('share.file', Object.assign({ sid: S.sid, part: i }, extra || {})); parts.push(b64ToU8(x.b64)); }
    const all = new Uint8Array(parts.reduce((t, p) => t + p.length, 0));
    let o = 0; parts.forEach((p) => { all.set(p, o); o += p.length; });
    return { bytes: all, mime: r.mime };
  }
  function u8ToDataUrl(u, mime) { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return 'data:' + mime + ';base64,' + btoa(s); }
  function imgToCanvas(cvs, src, seed) {
    return new Promise((ok, bad) => {
      const im = new Image();
      im.onload = () => {
        const k = Math.min(1, 1800 / im.naturalWidth);
        cvs.width = Math.round(im.naturalWidth * k); cvs.height = Math.round(im.naturalHeight * k);
        const ctx = cvs.getContext('2d'); ctx.drawImage(im, 0, 0, cvs.width, cvs.height);
        window.GDWM.draw(ctx, cvs.width, cvs.height, wm(seed));
        ok();
      };
      im.onerror = () => bad(new Error('圖片讀不到'));
      im.src = src;
    });
  }
  let saveT = 0;
  function report(page, pages) {
    clearTimeout(saveT);
    saveT = setTimeout(() => { if (S) call('share.page', { sid: S.sid, page: page, pages: pages }).catch((e) => { if (/失效|重新開啟|時間到/.test(e.message)) dead(e.message); }); }, 1500);
  }
  function fail(e) { if (/失效|重新開啟|時間到/.test(e.message)) dead(e.message); else main.appendChild(el('p', { class: 'sh-err', text: '打不開：' + e.message })); }

  async function view(LD) {
    window.GDWM.protect();
    LD = LD || makeLoader();
    const head = el('div', { class: 'sh-head' }, [el('h1', { text: S.name }), el('span', { class: 'sh-muted', text: '觀看者：' + S.viewer })]);
    const note = el('p', { class: 'sh-note', text: '本文件由 GDAUDIO Academy 提供，僅供線上觀看。畫面含觀看者名稱與識別碼，到期後無法開啟。' });
    if (S.kind === 'article') { LD.stop(); return article(head, note); }
    if (S.mime && /^image\//.test(S.mime)) {
      const stage = el('div', { class: 'sh-stage wm-stage' });
      const cvs = el('canvas', { role: 'img', 'aria-label': S.name, class: 'sh-hide' });
      stage.appendChild(cvs); stage.appendChild(LD.node);
      LD.msg('下載圖片…').creep(0.9);
      paint([head, stage, note]);
      try { const f = await fetchFile(null, (p) => LD.set(0.3 + p * 0.6)); await imgToCanvas(cvs, u8ToDataUrl(f.bytes, f.mime), 1); LD.set(1); LD.stop(); cvs.classList.remove('sh-hide'); report(1, 1); }
      catch (e) { LD.stop(); cvs.classList.remove('sh-hide'); fail(e); }
      return;
    }
    return pdf(head, note, LD);
  }

  async function article(head, note) {
    const art = el('article', { class: 'sh-art wm-stage' });
    const ov = el('div', { class: 'wm-over', 'aria-hidden': 'true' });
    ov.style.backgroundImage = 'url(' + window.GDWM.tile(wm(9)) + ')';
    art.appendChild(ov);
    art.appendChild(el('h2', { text: S.name }));
    paint([head, art, note]);
    for (const b of S.blocks || []) {
      if (b.t === 'h') art.appendChild(el('h3', { text: b.text }));
      else if (b.t === 'p') String(b.text).split(/\n{2,}/).forEach((p) => art.appendChild(el('p', { text: p })));
      else if (b.t === 'img') {
        const cvs = el('canvas', { role: 'img', 'aria-label': b.cap || '圖片' });
        art.appendChild(el('figure', {}, [cvs, b.cap ? el('figcaption', { text: b.cap }) : null]));
        fetchFile({ img: b.f }).then((f) => imgToCanvas(cvs, u8ToDataUrl(f.bytes, f.mime), b.f.length)).catch(() => {});
      } else if ((b.t === 'video' || b.t === 'link') && /^https:\/\//.test(b.url || '')) {
        art.appendChild(el('p', {}, [el('a', { href: b.url, target: '_blank', rel: 'noopener noreferrer', text: (b.t === 'video' ? '▶ ' : '🔗 ') + (b.text || b.url) })]));
      }
    }
    report(1, 1);
  }

  async function pdf(head, note, LD) {
    const stage = el('div', { class: 'sh-stage wm-stage' });
    const cv = el('canvas', { role: 'img', 'aria-label': S.name, class: 'sh-hide' });
    stage.appendChild(cv);
    stage.appendChild(LD.node);
    const prev = el('button', { class: 'sh-btn2', type: 'button', text: '← 上一頁' });
    const next = el('button', { class: 'sh-btn2', type: 'button', text: '下一頁 →' });
    const pn = el('span', { class: 'sh-pn', 'aria-live': 'polite' });
    const full = el('button', { class: 'sh-btn2', type: 'button', text: '⛶ 全螢幕' });
    prev.disabled = true; next.disabled = true; full.disabled = true; pn.textContent = '— / —';
    paint([head, stage, el('div', { class: 'sh-ctl' }, [prev, pn, next, full]), note]);
    let doc, N = 0, page = 1, busy = false, want = 0, fs = null, hideT = 0;
    try {
      LD.msg('下載文件…').creep(0.8);
      const f = await fetchFile(null, (p) => LD.set(0.3 + p * 0.5));
      LD.set(0.82).msg('準備顯示…').creep(0.97);
      await loadScript('lib/pdf.min.js');
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
      doc = await window.pdfjsLib.getDocument({ data: f.bytes, isEvalSupported: false, disableAutoFetch: true }).promise;
      f.bytes = null;
    } catch (e) { LD.stop(); cv.classList.remove('sh-hide'); fail(e); return; }
    LD.set(0.92);
    N = doc.numPages;
    full.disabled = false;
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
          const tgt = fs ? fs.cv : cv;
          const fit = fs ? Math.min(fs.ov.clientWidth / v1.width, (fs.ov.clientHeight - 4) / v1.height) : (stage.clientWidth || 800) / v1.width;
          const vp = pg.getViewport({ scale: window.GDWM.capScale(Math.min(4, fit * dpr), v1.width) });
          tgt.width = Math.round(vp.width); tgt.height = Math.round(vp.height);
          if (fs) { tgt.style.width = Math.round(vp.width / dpr) + 'px'; tgt.style.height = Math.round(vp.height / dpr) + 'px'; }
          else { tgt.style.width = '100%'; tgt.style.height = 'auto'; }
          const ctx = tgt.getContext('2d');
          await pg.render({ canvasContext: ctx, viewport: vp }).promise;
          window.GDWM.draw(ctx, tgt.width, tgt.height, wm(p));
          if (LD.node.parentNode) { LD.set(1); LD.stop(); cv.classList.remove('sh-hide'); }
          page = p;
          pn.textContent = p + ' / ' + N;
          prev.disabled = p <= 1; next.disabled = p >= N;
          if (fs) { fs.pn.textContent = p + ' / ' + N; }
          report(p, N);
        }
      } finally { busy = false; }
    }
    const go = (k) => { if (k < 0 && page > 1) render(page - 1); if (k > 0 && page < N) render(page + 1); };
    prev.addEventListener('click', () => go(-1)); next.addEventListener('click', () => go(1));
    function poke() { if (!fs) return; fs.ov.classList.remove('idle'); clearTimeout(hideT); hideT = setTimeout(() => { if (fs) fs.ov.classList.add('idle'); }, 3000); }
    function enterFs() {
      const fcv = el('canvas', { role: 'img', 'aria-label': S.name });
      const fpn = el('span', { 'aria-live': 'polite' });
      const fp = el('button', { type: 'button', text: '←', 'aria-label': '上一頁' }), fn = el('button', { type: 'button', text: '→', 'aria-label': '下一頁' });
      const fx = el('button', { type: 'button', text: '✕ 離開（Esc）' });
      const zl = el('div', { class: 'sh-fs-z l' }), zr = el('div', { class: 'sh-fs-z r' });
      const ov = el('div', { class: 'sh-fs wm-stage', role: 'dialog', 'aria-modal': 'true', 'aria-label': S.name }, [fcv, zl, zr, el('div', { class: 'sh-fs-bar' }, [fp, fpn, fn, fx])]);
      document.body.appendChild(ov);
      fs = { ov: ov, cv: fcv, pn: fpn };
      fp.addEventListener('click', () => { poke(); go(-1); }); fn.addEventListener('click', () => { poke(); go(1); });
      zl.addEventListener('click', () => { poke(); go(-1); }); zr.addEventListener('click', () => { poke(); go(1); });
      fx.addEventListener('click', exitFs);
      ov.addEventListener('mousemove', poke);
      let tx = 0;
      ov.addEventListener('touchstart', (e) => { poke(); tx = e.touches[0].clientX; }, { passive: true });
      ov.addEventListener('touchend', (e) => { const dx = e.changedTouches[0].clientX - tx; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); });
      const req = ov.requestFullscreen || ov.webkitRequestFullscreen;
      if (req) { try { const r = req.call(ov); if (r && r.catch) r.catch(() => {}); } catch (e) { /* 不支援 */ } }
      poke(); fx.focus();
      setTimeout(() => render(page), 60);
    }
    function exitFs() {
      if (!fs) return;
      const f = fs; fs = null; f.ov.remove();
      const fe = document.fullscreenElement || document.webkitFullscreenElement;
      if (fe) { const ex = document.exitFullscreen || document.webkitExitFullscreen; try { const r = ex.call(document); if (r && r.catch) r.catch(() => {}); } catch (e) { /* 已離開 */ } }
      render(page); full.focus();
    }
    document.addEventListener('fullscreenchange', () => { if (fs && !document.fullscreenElement && fs.was) exitFs(); else if (fs) { fs.was = !!document.fullscreenElement; render(page); } });
    full.addEventListener('click', enterFs);
    document.addEventListener('keydown', (e) => {
      if (/INPUT|TEXTAREA/.test((e.target || {}).tagName || '')) return;
      if (e.key === 'ArrowRight') { poke(); go(1); }
      if (e.key === 'ArrowLeft') { poke(); go(-1); }
      if (e.key === 'Escape') exitFs();
    });
    let sx = 0;
    stage.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
    stage.addEventListener('touchend', (e) => { const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); });
    let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => render(page), 200); });
    render(1);
  }

  function loadScript(src) {
    return new Promise((ok, bad) => {
      if (document.querySelector('script[data-src="' + src + '"]')) { ok(); return; }
      const s = document.createElement('script');
      s.src = src; s.setAttribute('data-src', src);
      s.onload = ok; s.onerror = () => bad(new Error('載入失敗：' + src));
      document.head.appendChild(s);
    });
  }

  window.addEventListener('hashchange', () => location.reload());
  document.addEventListener('DOMContentLoaded', start);
})();
