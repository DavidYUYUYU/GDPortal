/* GD 業務總入口 — 掃條碼（樣品借還、到貨入庫共用）v1.15.4（連續讀、上中下輪流看、可讀歪的；音效檔＋畫面閃）
 * window.GDScan.openCamera(onCode, keep)：onCode(code) 回傳 { ok, text, add: { label, fn } }
 * 鏡頭：Chrome 用內建 BarcodeDetector；iPhone 用 lib/zxing.min.js（用到才載入）。也可以「改用拍照」。
 */
(function () {
  'use strict';
  const X = () => window.GDX;

  function camModal(title, kids) {
    const el = X().el;
    closeCam();
    const m = el('div', { id: 'scan-modal', class: 'drawer-bg' }, [
      el('div', { class: 'modal sv-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [el('h2', { text: title })].concat(kids))
    ]);
    const bt = ((X().site() || {}).card || {}).bt || {};
    X().applyBt(m, Object.assign({ on: true, dark: '#000000', nav: '#000000', accent: '#B2FF33', gray: '#F2F2F2', square: true }, bt.Shure || {}));
    m.classList.add('bt');
    m.addEventListener('click', (e) => { if (e.target === m && camStop) camStop(); });
    document.body.appendChild(m);
  }
  let camStop = null;
  function closeCam() { const m = document.getElementById('scan-modal'); if (m) m.remove(); }

  /** 掃到時的聲音：成功「嗶嗶」、重複／錯誤「嘟—嘟—嘟」。
   *  用音效檔（lib/sounds/*.wav）播：iPhone 開靜音模式時，網頁的合成聲音會被靜音，音效檔像影片聲音一樣還是會響。
   *  第一次要在使用者按按鈕或掃描槍輸入時「解鎖」（瀏覽器規定），之後每次掃到都能馬上響。
   *  Android 另外會震動；另外鏡頭畫面會閃綠色 ✓／紅色 ✗（沒聲音也看得到） */
  const SND = {};
  function sndEl(k) {
    if (!SND[k]) { const a = new Audio('lib/sounds/' + k + '.wav'); a.preload = 'auto'; a.setAttribute('playsinline', ''); SND[k] = a; }
    return SND[k];
  }
  function unlockSound() {
    if (unlockSound.done) return;
    unlockSound.done = true;
    ['ok', 'bad'].forEach((k) => { const a = sndEl(k); a.muted = true; const p = a.play(); if (p && p.then) p.then(() => { a.pause(); a.currentTime = 0; a.muted = false; }).catch(() => { a.muted = false; unlockSound.done = false; }); else { a.muted = false; } });
  }
  // 使用者第一次點畫面或按鍵（掃描槍也算）就解鎖
  ['pointerdown', 'keydown', 'touchend'].forEach((ev) => document.addEventListener(ev, unlockSound, { capture: true, passive: true }));
  let flashFn = null;
  function beep(ok, label) {
    const k = ok ? 'ok' : 'bad';
    let played = false;
    try {
      const a = sndEl(k);
      if (!a.paused) a.pause();
      a.currentTime = 0; a.muted = false; a.volume = 1;
      const p = a.play(); played = true;
      if (p && p.catch) p.catch(() => synth(ok));
    } catch (e) { /* 換合成聲音 */ }
    if (!played) synth(ok);
    if (navigator.vibrate) navigator.vibrate(ok ? 60 : [120, 80, 120, 80, 200]);
    if (flashFn) flashFn(ok, label); else pageFlash(ok, label);
  }
  /** 沒開鏡頭（用掃描槍）時：畫面上方閃一條綠色／紅色 */
  function pageFlash(ok, label) {
    let f = document.getElementById('sv-pflash');
    if (!f) { f = document.createElement('div'); f.id = 'sv-pflash'; f.setAttribute('aria-hidden', 'true'); document.body.appendChild(f); }
    f.className = ''; void f.offsetWidth; f.className = (ok ? 'ok' : 'bad') + (label && label.cls ? ' ' + label.cls : '');
    f.textContent = label && label.text ? label.text : ok ? '✓ 已掃入' : '✗ 沒算進去，請看紅字';
    clearTimeout(pageFlash.t); pageFlash.t = setTimeout(() => { f.className = ''; }, ok ? 650 : 1500);
  }
  function synth(ok) {
    try {
      const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      const a = beep.ctx || (beep.ctx = new C()); if (a.state === 'suspended') a.resume();
      const o = a.createOscillator(), g = a.createGain();
      o.type = 'square'; o.frequency.value = ok ? 1800 : 300; g.gain.value = 0.15; o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + (ok ? 0.12 : 0.4));
    } catch (e) { /* 沒聲音也沒關係 */ }
  }

  /* ---------- 手機／電腦鏡頭掃條碼 ---------- */

  /** 掃描引擎：zxing-cpp 的 WebAssembly 版（比原本的 JS 版準很多、也快；實測真實箱子標籤 JS 版讀不到的它都讀得到）。載入失敗就退回 JS 版 */
  const WFMT = { CODE_128: 'Code128', CODE_39: 'Code39', CODE_93: 'Code93', EAN_13: 'EAN-13', EAN_8: 'EAN-8', UPC_A: 'UPC-A', UPC_E: 'UPC-E', ITF: 'ITF', QR_CODE: 'QRCode', DATA_MATRIX: 'DataMatrix', PDF_417: 'PDF417', CODABAR: 'Codabar', AZTEC: 'Aztec' };
  function wasmReady() {
    if (!wasmReady.p) {
      wasmReady.p = (typeof WebAssembly === 'object' ? loadScript('lib/zxing-wasm.js') : Promise.reject(new Error('no wasm')))
        .then(() => window.ZXingWASM.prepareZXingModule({ overrides: { locateFile: (f) => 'lib/' + f }, fireImmediately: true }))
        .then(() => true).catch(() => false);
    }
    return wasmReady.p;
  }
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

  /** ZXing 解一格畫面（iPhone 沒有內建條碼辨識，用這個）。
   *  每次輪流看不同位置：中間、偏上、偏下的橫條；每隔幾次也轉 ±8° 看（標籤拿歪了也讀得到）。
   *  formats：只找需要的格式（到貨箱號只要 Code 128）會快很多；平常用快速模式，每 4 次用一次仔細模式。 */
  const ALL_FMT = ['CODE_128', 'CODE_39', 'CODE_93', 'EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'ITF', 'CODABAR', 'QR_CODE', 'DATA_MATRIX'];
  function zxDecoder(formats) {
    const Z = window.ZXing;
    const mk = (hard) => {
      const hints = new Map();
      hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, (formats && formats.length ? formats : ALL_FMT).map((f) => Z.BarcodeFormat[f]).filter((f) => f !== undefined));
      if (hard) hints.set(Z.DecodeHintType.TRY_HARDER, true);
      const r = new Z.MultiFormatReader(); r.setHints(hints); return r;
    };
    const fast = mk(false), hard = mk(true);
    const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
    const BANDS = [[0.3, 0.4], [0.08, 0.42], [0.5, 0.42]];   // [上緣, 高度]（佔畫面比例）
    let n = 0;
    const one = (src, w, h, band, rot, reader) => {
      const sx = Math.round(w * 0.04), sw = Math.round(w * 0.92), sy = Math.round(h * band[0]), sh = Math.round(h * band[1]);
      const k = Math.min(1, 1280 / sw);
      cv.width = Math.round(sw * k); cv.height = Math.round(sh * k);
      if (rot) {
        // 轉一點點：以這個橫條的中心旋轉（標籤拿歪時把條碼轉正）
        g.save(); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
        g.translate(cv.width / 2, cv.height / 2); g.rotate(rot * Math.PI / 180); g.scale(k, k);
        g.drawImage(src, -(sx + sw / 2), -(sy + sh / 2));
        g.restore();
      } else g.drawImage(src, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
      try {
        const r = reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(cv)))); reader.reset();
        return r && r.getText ? r.getText() : '';
      } catch (e) { try { reader.reset(); } catch (e2) { /* 沒關係 */ } return ''; }
    };
    // rect＝{x,y,w,h}（0～1，畫面比例）：按鈕掃時只看瞄準框那一塊；沒給就輪流看中、上、下三條
    return (src, w, h, rect) => {
      const i = n++;
      const rot = i % 4 === 3 ? (i % 8 === 3 ? 8 : -8) : 0;
      if (rect) return oneRect(src, w, h, rect, rot, i % 4 === 2 ? hard : fast);
      const band = BANDS[i % 3];
      return one(src, w, h, band, rot, i % 4 === 2 ? hard : fast);
    };
    function oneRect(src, w, h, r, rot, reader) {
      const sx = Math.round(w * r.x), sy = Math.round(h * r.y), sw = Math.round(w * r.w), sh = Math.round(h * r.h);
      const k = Math.min(1, 1280 / sw);
      cv.width = Math.max(1, Math.round(sw * k)); cv.height = Math.max(1, Math.round(sh * k));
      if (rot) {
        g.save(); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
        g.translate(cv.width / 2, cv.height / 2); g.rotate(rot * Math.PI / 180); g.scale(k, k);
        g.drawImage(src, -(sx + sw / 2), -(sy + sh / 2));
        g.restore();
      } else g.drawImage(src, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
      try {
        const res = reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(cv)))); reader.reset();
        return res && res.getText ? res.getText() : '';
      } catch (e) { try { reader.reset(); } catch (e2) { /* 沒關係 */ } return ''; }
    }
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
  async function openCamera(onCode, keep, opt) {
    opt = opt || {};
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
    let pauseSeq = 0, stream = null, timer = 0, closed = false, lastCode = '', lastAt = 0, busy = false, paused = false;
    const done = () => {
      if (closed) return;
      closed = true; clearTimeout(timer); camStop = null; flashFn = null;
      try { document.removeEventListener('keydown', onKey); clearTimeout(armTimer); } catch (e) { /* 還沒建立 */ }
      if (stream) stream.getTracks().forEach((t) => t.stop());
      closeCam();
    };
    stop.addEventListener('click', done);
    // noPhoto：只用即時掃描（到貨入庫用；不出現「改用拍照」）
    unlockSound();
    const flash = el('span', { class: 'sv-flash', 'aria-hidden': 'true' });
    const box = el('div', { class: 'sv-cambox' }, [video, el('span', { class: 'sv-aim' }), flash]);
    // 掃描方式：按鈕掃（預設，只讀瞄準框裡、按了才讀）／自動連續（對準就讀）；記在這台手機
    let mode = 'btn';
    try { mode = localStorage.getItem('gd_scan_mode') === 'auto' ? 'auto' : 'btn'; } catch (e) { /* 預設按鈕掃 */ }
    const mBtn = el('button', { type: 'button', class: 'sv-mode-b', text: '按鈕掃' }), mAuto = el('button', { type: 'button', class: 'sv-mode-b', text: '自動連續' });
    const modeSw = el('div', { class: 'sv-mode', role: 'group', 'aria-label': '掃描方式' }, [mBtn, mAuto]);
    const trig = el('button', { type: 'button', class: 'sv-trig', text: '掃描', 'aria-label': '掃描（按一下讀一個，按住連續讀）' });
    const trigHint = el('p', { class: 'sv-trig-h', text: '按一下讀一個・按住不放連續讀' });
    // 小字：畫面解析度、每次辨識花多久（手機很慢時，看這行就知道是鏡頭還是程式）
    const diag = el('span', { class: 'sv-diag', 'aria-hidden': 'true' });
    const head = el('div', { class: 'sv-camhead' }, [diag, modeSw]);
    camModal(opt.title || '掃條碼', [head, box, msg, act, trig, trigHint, el('div', { class: 'mact' }, opt.noPhoto ? [stop] : [shotBtn, shot, stop])]);
    let armUntil = 0, holding = false, longPress = false, hitInPress = false, holdT = 0, armTimer = 0;
    const armed = () => mode === 'auto' || holding || Date.now() < armUntil;
    function setMode(m) {
      mode = m; try { localStorage.setItem('gd_scan_mode', m); } catch (e) { /* 存不了就算了 */ }
      mBtn.classList.toggle('on', m === 'btn'); mAuto.classList.toggle('on', m === 'auto');
      mBtn.setAttribute('aria-pressed', String(m === 'btn')); mAuto.setAttribute('aria-pressed', String(m === 'auto'));
      trig.hidden = m !== 'btn'; trigHint.hidden = m !== 'btn';
      box.classList.toggle('btnmode', m === 'btn');
      disarm();
      if (msg.textContent && /對準|按/.test(msg.textContent)) msg.textContent = idleText();
    }
    const idleText = () => (mode === 'btn' ? '把條碼放進框裡（離 20～30 公分），按下面的「掃描」' : '把條碼放進框裡（離 20～30 公分），對焦清楚就會自動讀到');
    function arm(ms) { armUntil = Date.now() + ms; trig.classList.add('busy'); trig.textContent = '讀取中…'; box.classList.add('reading');
      clearTimeout(armTimer); armTimer = setTimeout(() => { if (!holding && Date.now() >= armUntil && trig.classList.contains('busy')) { disarm(); msg.textContent = '沒讀到：條碼放進框裡、離 20～30 公分（太近會對不到焦），拿穩再按'; msg.className = 'small sv-cammsg bad'; } }, ms + 30); }
    function disarm() { armUntil = 0; holding = false; longPress = false; clearTimeout(holdT); trig.classList.remove('busy'); trig.textContent = '掃描'; box.classList.remove('reading'); }
    mBtn.addEventListener('click', () => setMode('btn')); mAuto.addEventListener('click', () => setMode('auto'));
    trig.addEventListener('pointerdown', (e) => {
      e.preventDefault(); if (paused) return;
      lastCode = ''; holding = true; longPress = false; hitInPress = false; arm(2000);
      clearTimeout(holdT); holdT = setTimeout(() => { if (holding) { longPress = true; trig.textContent = '連續讀取中…（放開就停）'; } }, 450);
    });
    // 放開：按住過（連續）或按的時候已經讀到 → 停；短按還沒讀到 → 繼續找到 2 秒
    const release = () => { if (!holding) return; holding = false; clearTimeout(holdT); if (longPress || hitInPress) disarm(); };
    trig.addEventListener('pointerup', release); trig.addEventListener('pointercancel', release); trig.addEventListener('pointerleave', release);
    trig.addEventListener('contextmenu', (e) => e.preventDefault());
    // 電腦：空白鍵也可以當掃描鍵
    const onKey = (e) => { if (mode === 'btn' && e.code === 'Space' && !e.repeat && document.getElementById('scan-modal') && !/INPUT|TEXTAREA/.test((e.target || {}).tagName || '')) { e.preventDefault(); lastCode = ''; arm(2000); } };
    document.addEventListener('keydown', onKey);
    setMode(mode);
    // 掃到時鏡頭畫面閃一下：綠色 ✓＝入庫了、紅色 ✗＝重複或錯誤
    let ft = 0;
    flashFn = (ok, label) => { const lk = label && label.cls === 'look'; flash.textContent = lk ? (ok ? '?' : '✗') : ok ? '✓' : '✗'; flash.className = 'sv-flash on ' + (ok ? 'ok' : 'bad') + (lk ? ' look' : ''); box.classList.remove('hit-ok', 'hit-bad'); void box.offsetWidth; box.classList.add(ok ? 'hit-ok' : 'hit-bad');
      clearTimeout(ft); ft = setTimeout(() => { flash.className = 'sv-flash'; box.classList.remove('hit-ok', 'hit-bad'); }, ok ? 700 : 1400); };
    camStop = done;
    const got = async (raw) => {
      const code = cleanCode(raw);
      if (!code) return;
      const now = Date.now();
      // 同一個條碼一直對著鏡頭：不重複觸發（要移開超過 2.5 秒、或掃了別的，再掃回來才會再算一次）
      if (code === lastCode && now - lastAt < 2500) { lastAt = now; return; }
      if (paused) return;   // 有提醒等使用者選，先不收下一個條碼
      lastCode = code; lastAt = now;
      if (mode === 'btn') { if (holding) { hitInPress = true; armUntil = Infinity; } else disarm(); }   // 按一下＝讀一個就停；按住＝一直讀
      let r = onCode(code);
      if (r && typeof r.then === 'function') {
        // 要先問後端（例如這台記得掃過、但可能別台改回未到了）：核對完才決定
        paused = true; msg.textContent = '核對中…'; msg.className = 'small sv-cammsg';
        try { r = await r; } catch (e) { r = { ok: false, text: e.message }; }
        paused = false;
        if (closed) return;
      }
      r = r || { ok: true, text: '掃到：' + code };
      msg.textContent = r.text || ('掃到：' + code);
      msg.className = 'small sv-cammsg ' + (r.ok ? 'ok' : 'bad');
      act.textContent = '';
      // pause：重複或明細外的箱子 → 暫停掃描，等使用者按「不要」或「確定」（鏡頭不關）
      if (r.pause && r.confirm) {
        paused = true;
        msg.className = 'small sv-cammsg ' + (r.ask ? 'sv-camask' : 'bad sv-camwarn');   // ask＝逐箱確認（不是錯誤）
        const resume = (t) => { paused = false; lastCode = code; lastAt = Date.now(); act.textContent = ''; msg.className = 'small sv-cammsg'; msg.textContent = t || '繼續掃下一箱…'; };
        if (r.formEl) act.appendChild(r.formEl);
        const yes = el('button', { class: 'btn btn-primary big sv-camyes' + (r.ask ? ' ask' : ''), text: r.confirm.label });
        yes.addEventListener('click', async () => { yes.disabled = true; try { const t = await r.confirm.fn(); resume(t && t.text ? t.text : ''); if (t && t.text) msg.className = 'small sv-cammsg ' + (t.ok === false ? 'bad' : 'ok'); } catch (e) { yes.disabled = false; msg.textContent = e.message; } });
        act.appendChild(el('div', { class: 'sv-camchoice' }, [el('button', { class: 'btn btn-outline big', text: r.cancelLabel || '不要，繼續掃', onclick: () => resume() }), yes]));
        // 背景核對完發現不用問了（例如別台已改回未到、這次直接算到貨）：提醒自動收掉
        const pid = ++pauseSeq;
        if (r.later && r.later.then) r.later.then((x) => { if (!x || closed || !paused || pid !== pauseSeq) return; resume(x.text); msg.className = 'small sv-cammsg ok'; }).catch(() => {});
        return;
      }
      if (r.add) {
        // 例如沒登記的序號：直接開「新增」，序號已經填好（按了會先關鏡頭）
        act.appendChild(el('button', { class: 'btn btn-primary big', text: r.add.label, onclick: () => { done(); r.add.fn(); } }));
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
      let decode, dn = 0, dms = 0, engine = 'BarcodeDetector' in window ? '內建' : 'ZXing';
      msg.textContent = '載入掃描程式…';
      const useW = await wasmReady();
      if (closed) return;
      if (useW) {
        // 只把瞄準框那一塊交給 zxing-cpp
        engine = 'zxing-cpp';
        const wf = (opt.formats && opt.formats.length ? opt.formats : ALL_FMT).map((f) => WFMT[f]).filter(Boolean);
        const wc = document.createElement('canvas'), wg = wc.getContext('2d', { willReadFrequently: true });
        let wi = 0;
        decode = async (rect) => {
          const W = video.videoWidth, H = video.videoHeight, r = rect || { x: 0, y: 0, w: 1, h: 1 };
          const sx = Math.round(W * r.x), sy = Math.round(H * r.y), sw = Math.max(1, Math.round(W * r.w)), sh = Math.max(1, Math.round(H * r.h));
          // 輪流：原尺寸、放大 1.5 倍、仔細找＋轉向、放大 2.5 倍（條碼很小、線只有 1～2 像素時放大才讀得到）
          const step = wi++ % 4, hard = step === 2;
          const k = Math.min([1, 1.5, 1, 2.5][step], 2400 / sw);
          wc.width = Math.round(sw * k); wc.height = Math.round(sh * k);
          wg.imageSmoothingQuality = 'high';
          wg.drawImage(video, sx, sy, sw, sh, 0, 0, wc.width, wc.height);
          const res = await window.ZXingWASM.readBarcodesFromImageData(wg.getImageData(0, 0, wc.width, wc.height), { formats: wf, tryHarder: hard, tryRotate: hard, maxNumberOfSymbols: 4 });
          // 只收「中心在框中間」的：隔壁條碼只有邊緣幾條線伸進框裡，它也讀得到，要排除
          const ch = wc.height, cw = wc.width;
          const ok = (res || []).filter((x) => x && x.text && x.position).map((x) => {
            const q = x.position, cy = (q.topLeft.y + q.topRight.y + q.bottomLeft.y + q.bottomRight.y) / 4, cx = (q.topLeft.x + q.topRight.x + q.bottomLeft.x + q.bottomRight.x) / 4;
            return { t: x.text, dy: Math.abs(cy / ch - 0.5), dx: Math.abs(cx / cw - 0.5) };
          }).filter((x) => x.dy < 0.3 && x.dx < 0.35).sort((a, b) => a.dy - b.dy);
          return ok[0] ? ok[0].t : '';
        };
      } else if ('BarcodeDetector' in window) {
        const want = (opt.formats && opt.formats.length ? opt.formats : ALL_FMT).map((f) => f.toLowerCase());
        let sup = want; try { const ok = await window.BarcodeDetector.getSupportedFormats(); sup = want.filter((f) => ok.indexOf(f) >= 0); } catch (e) { /* 舊版沒有這個函式 */ }
        const det = new window.BarcodeDetector({ formats: sup.length ? sup : want });
        decode = async (rect) => {
          const r = await det.detect(video); if (!r || !r.length) return '';
          if (!rect) return r[0].rawValue;
          // 按鈕掃：只要瞄準框裡的，挑最靠中間的那一個
          const W = video.videoWidth, H = video.videoHeight, cx = (rect.x + rect.w / 2) * W, cy = (rect.y + rect.h / 2) * H;
          const inR = r.filter((b) => { const bb = b.boundingBox, x = bb.x + bb.width / 2, y = bb.y + bb.height / 2; return x >= rect.x * W && x <= (rect.x + rect.w) * W && y >= rect.y * H && y <= (rect.y + rect.h) * H; });
          inR.sort((a, b) => Math.hypot(a.boundingBox.x + a.boundingBox.width / 2 - cx, a.boundingBox.y + a.boundingBox.height / 2 - cy) - Math.hypot(b.boundingBox.x + b.boundingBox.width / 2 - cx, b.boundingBox.y + b.boundingBox.height / 2 - cy));
          return inR[0] ? inR[0].rawValue : '';
        };
      } else {
        msg.textContent = '載入掃描程式…（第一次約 330KB）';
        await loadScript('lib/zxing.min.js');
        if (closed) return;
        const zx = zxDecoder(opt.formats);
        decode = async (rect) => zx(video, video.videoWidth, video.videoHeight, rect);
      }
      msg.textContent = idleText();
      // 瞄準框在畫面上的位置 → 換算成鏡頭原始畫面的位置（畫面是裁切顯示的），上下多留一點容錯
      const aimRect = () => {
        const W = video.videoWidth, H = video.videoHeight, bw = box.clientWidth || 4, bh = box.clientHeight || 3;
        const s2 = Math.max(bw / W, bh / H), dw = bw / s2, dh = bh / s2, ox = (W - dw) / 2, oy = (H - dh) / 2;
        const ax = 0.12, ay = 0.35, aw = 0.76, ah = 0.30, padY = 0.02, padX = 0.02;
        const x = (ox + dw * Math.max(0, ax - padX)) / W, y = (oy + dh * Math.max(0, ay - padY)) / H;
        return { x: x, y: y, w: Math.min(1 - x, dw * Math.min(1, aw + 2 * padX) / W), h: Math.min(1 - y, dh * (ah + 2 * padY) / H) };
      };
      // 一直讀：讀完一格馬上讀下一格（中間讓畫面喘口氣），比固定每 0.18 秒一次快很多
      const tick = async () => {
        if (closed) return;
        if (!paused && armed() && video.readyState >= 2 && video.videoWidth) {
          const t0 = performance.now();
          try { const c = await decode(aimRect()); if (c) got(c); } catch (e) { /* 這一格沒掃到 */ }
          dn++; dms += performance.now() - t0;
          if (dn >= 3) { diag.textContent = video.videoWidth + '×' + video.videoHeight + '・每次 ' + Math.round(dms / dn) + 'ms・' + engine; dn = 0; dms = 0; }
        }
        timer = setTimeout(tick, 15);
      };
      tick();
    } catch (e) {
      msg.textContent = /Permission|NotAllowed/i.test(String(e && e.name || e)) ? '沒有鏡頭權限：請在瀏覽器允許使用相機（iPhone：設定 → Safari → 相機）' : '開不了鏡頭：' + (e.message || e);
      msg.className = 'small sv-cammsg bad';
    }
  }


  /** 一張照片讀很多個條碼（外箱標籤一次 6～幾十個序號）：切成橫條逐條讀，讀到一個就塗白再讀下一個 */
  function multiDecode(img, maxW, opt) {
  opt = opt || {};
  const Z = window.ZXing;
  const W0 = img.naturalWidth || img.width, H0 = img.naturalHeight || img.height;
  const k = Math.min(opt.up || 1, (maxW || 2400) / W0);   // up：小照片放大（條碼太細讀不到）
  const c = document.createElement('canvas'); c.width = Math.round(W0 * k); c.height = Math.round(H0 * k);
  const g = c.getContext('2d', { willReadFrequently: true });
  if (opt.rot) {   // 標籤歪一點點時轉正再讀（右邊那一排常常因為這樣讀不到）
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.translate(c.width / 2, c.height / 2); g.rotate(opt.rot * Math.PI / 180); g.translate(-c.width / 2, -c.height / 2);
  }
  g.drawImage(img, 0, 0, c.width, c.height);
  g.setTransform(1, 0, 0, 1, 0, 0);
  const hints = new Map();
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, ['CODE_128', 'CODE_39', 'CODE_93', 'EAN_13', 'UPC_A', 'ITF', 'QR_CODE', 'DATA_MATRIX'].map((f) => Z.BarcodeFormat[f]));
  hints.set(Z.DecodeHintType.TRY_HARDER, true);
  const reader = new Z.MultiFormatReader(); reader.setHints(hints);
  const found = new Map();
  const strip = document.createElement('canvas'), sg = strip.getContext('2d', { willReadFrequently: true });
  const H = c.height, W = c.width;
  for (const frac of (opt.fracs || [0.06, 0.1, 0.16])) {
    const sh = Math.max(40, Math.round(H * frac)), step = Math.round(sh / 2);
    for (let y = 0; y + sh <= H + step; y += step) {
      const yy = Math.min(y, H - sh);
      strip.width = W; strip.height = sh;
      sg.drawImage(c, 0, yy, W, sh, 0, 0, W, sh);
      for (let t = 0; t < 8; t++) {
        let r;
        try { r = reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(strip)))); } catch (e) { reader.reset(); break; }
        reader.reset();
        const txt = r.getText();
        if (!found.has(txt)) found.set(txt, { text: txt, fmt: String(r.getBarcodeFormat()), y: yy });
        const pts = r.getResultPoints() || [];
        let x0 = W, x1 = 0; pts.forEach((p) => { x0 = Math.min(x0, p.getX()); x1 = Math.max(x1, p.getX()); });
        if (!pts.length) break;
        const pad = Math.max(20, (x1 - x0) * 0.08);
        sg.fillStyle = '#fff'; sg.fillRect(Math.max(0, x0 - pad), 0, Math.min(W, x1 - x0 + 2 * pad), sh);
      }
    }
  }
  return [...found.values()];
  }

  /** 一張照片讀很多次（正的、左右轉 3°／6°、小照片放大 2 倍），把讀到的全部合起來。
   *  外箱貼紙常常有幾個條碼只在某個角度讀得到（實測 MV7X 8 個、60 格標籤都要多讀幾次才全）。
   *  連續 2 次都沒讀到新的就停，最多約 12 秒；每讀完一次回報目前讀到幾個（onProg） */
  async function multiDecodeAll(img, maxW, onProg) {
    const W0 = img.naturalWidth || img.width;
    const small = W0 < 1800;
    const passes = [{}, { rot: 3 }, { rot: -3 }]
      .concat(small ? [{ up: 2 }, { up: 2, rot: 3 }] : [])
      .concat([{ rot: 6 }, { rot: -6 }]);
    const all = new Map(), t0 = Date.now();
    let dry = 0;
    for (let i = 0; i < passes.length; i++) {
      const before = all.size;
      multiDecode(img, maxW, passes[i]).forEach((x) => { if (!all.has(x.text)) all.set(x.text, x); });
      dry = all.size > before ? 0 : dry + 1;
      if (onProg) { try { onProg(all.size, i + 1, passes.length); } catch (e) { /* 畫面更新失敗不影響 */ } }
      if (i >= 2 && dry >= 2) break;
      if (Date.now() - t0 > 12000) break;
      await new Promise((r) => setTimeout(r, 0));   // 讓畫面有機會更新進度
    }
    return [...all.values()];
  }

  /** 開相機拍照（或選照片）→ 回傳照片 Image；取消回傳 null */
  function pickPhoto() {
    return new Promise((ok, bad) => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', 'environment');
      inp.addEventListener('change', () => {
        const f = inp.files[0]; if (!f) { ok(null); return; }
        const rd = new FileReader();
        rd.onload = () => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => bad(new Error('不是圖片')); im.src = rd.result; };
        rd.onerror = () => bad(new Error('讀檔失敗')); rd.readAsDataURL(f);
      });
      inp.click();
    });
  }

  /** 照片 → 讀出所有條碼（照片很大時先縮到寬 3000） */
  async function decodePhoto(im, onProg) {
    await loadScript('lib/zxing.min.js');
    await new Promise((r) => setTimeout(r, 50));   // 先讓「讀取中」畫面出來
    return (await multiDecodeAll(im, 3000, onProg)).map((x) => ({ text: cleanCode(x.text), fmt: x.fmt }));
  }

  /** 分類：哪些是序號、哪些是型號、哪些是其他（UPC、外箱編號、數量） */
  function classify(list, models) {
    const K = (t) => String(t || '').toUpperCase().replace(/\s+/g, '');
    const mk = {}; (models || []).forEach((m) => { mk[K(m)] = m; });
    const out = { models: [], serials: [], other: [] };
    list.forEach((x) => {
      const t = x.text, k = K(t);
      if (mk[k]) out.models.push(mk[k]);
      else if (/^(?=.*[A-Z])(?=(?:.*\d){5})[A-Z0-9]{7,24}$/i.test(t)) out.serials.push(t);
      else if (/[A-Z]/i.test(t) && /-/.test(t) && t.length <= 30) out.models.push(t);   // 有字母和「-」：多半是型號（例如 MV6G2-K）
      else out.other.push(t);
    });
    return out;
  }

  window.GDScan = { openCamera: function (onCode, keep, opt) { return openCamera(onCode, keep, opt); }, cleanCode: cleanCode, beep: beep, unlockSound: unlockSound, loadScript: loadScript,
    stop: function () { if (camStop) camStop(); }, pickPhoto: pickPhoto, decodePhoto: decodePhoto, classify: classify, multiDecode: multiDecode, multiDecodeAll: multiDecodeAll };
})();
