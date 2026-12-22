/* GD 業務總入口 — 掃條碼（樣品借還、到貨入庫共用）v1.10.0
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
      closeCam();
    };
    stop.addEventListener('click', done);
    camModal('掃條碼', [el('div', { class: 'sv-cambox' }, [video, el('span', { class: 'sv-aim' })]), msg, act, el('div', { class: 'mact' }, [shotBtn, shot, stop])]);
    camStop = done;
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


  window.GDScan = { openCamera: function (onCode, keep) { return openCamera(onCode, keep); }, cleanCode: cleanCode, beep: beep, loadScript: loadScript,
    stop: function () { if (camStop) camStop(); } };
})();
