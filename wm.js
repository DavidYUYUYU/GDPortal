/* GD 業務總入口 — 文件浮水印與防截圖（wm.js）v1.12.0
 * 用在：總入口裡看 PDF／圖片（同事）、臨時公開連結（外部的人）。
 * 截圖本身沒辦法完全擋（手機翻拍螢幕更擋不了），所以做法是「截了不好用、洗掉了還查得到」：
 *   1. 看得到的浮水印：名稱＋識別碼＋時間，斜斜鋪滿整頁、直接畫進頁面像素（不是另一層，不能關掉）
 *      壓過文字 → AI 要去浮水印就得重畫底下的字，型號、數字很容易變錯
 *      每一頁角度、位置都不一樣 → 不能用同一招整份洗掉
 *   2. 看不到的識別碼：極淡的小字鋪滿整頁，肉眼幾乎看不出來；看得到的浮水印被洗掉，通常這層還在
 *      管理者用「查截圖來源」把對比拉高就會浮出來
 *   3. 視窗失去焦點（Win+Shift+S、切換視窗、PrintScreen）→ 畫面立刻模糊
 *   4. 不能右鍵另存、不能拖曳、不能列印（列印出來是空白）
 *   5. 只畫到螢幕看得清楚的解析度，截下來放大就糊
 */
(function () {
  'use strict';

  function hash(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rnd(seed) { let x = seed || 1; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 10000) / 10000; }; }

  /** 在已經畫好的頁面上蓋浮水印。opt：{ text, code, seed }；W/H 是畫布像素 */
  function draw(ctx, W, H, opt) {
    const r = rnd(hash((opt.seed || 0) + '|' + opt.code + '|' + opt.text));
    const fs = Math.max(14, Math.round(W / 34));
    const label = opt.text + '　' + opt.code;
    ctx.save();
    // 1. 斜向鋪滿：角度每頁不同（-18°～-34°），起點也隨機位移
    const ang = -(18 + r() * 16) * Math.PI / 180;
    ctx.translate(W / 2, H / 2); ctx.rotate(ang);
    ctx.font = '500 ' + fs + 'px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width;
    const gx = tw + fs * 3, gy = fs * 4.2, R = Math.hypot(W, H);
    const ox = r() * gx, oy = r() * gy;
    ctx.lineWidth = Math.max(1, fs / 14);
    for (let y = -R + oy, row = 0; y < R; y += gy, row++) {
      for (let x = -R + ox + (row % 2) * gx / 2; x < R; x += gx) {
        // 深色字＋淺色描邊：白底黑底都看得到，AI 也比較難用單一顏色去掉
        ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.strokeText(label, x, y);
        ctx.fillStyle = 'rgba(30,30,30,0.17)'; ctx.fillText(label, x, y);
      }
    }
    ctx.restore();
    // 2. 波浪細線：穿過文字，讓「補背景」的方法留下痕跡
    ctx.save();
    ctx.strokeStyle = 'rgba(30,30,30,0.07)'; ctx.lineWidth = Math.max(1, W / 900);
    const waves = 7, amp = H / 40, per = W / (2 + r() * 2);
    for (let k = 0; k < waves; k++) {
      const y0 = (k + 0.5 + r() * 0.5) * H / waves, ph = r() * Math.PI * 2;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 6) ctx.lineTo(x, y0 + Math.sin(x / per * Math.PI * 2 + ph) * amp);
      ctx.stroke();
    }
    ctx.restore();
    // 3. 隱藏識別碼：很淡的小字鋪滿（肉眼幾乎看不到，拉高對比才看得到）
    ctx.save();
    const ms = Math.max(9, Math.round(W / 130));
    ctx.font = '500 ' + ms + 'px monospace';
    ctx.fillStyle = 'rgba(128,128,128,0.065)';   // 中灰：白底會變暗一點、黑底會變亮一點，兩種底都留得下
    ctx.textBaseline = 'top';
    const mw = ctx.measureText(opt.code).width + ms * 2.5;
    for (let y = ms * 0.7, row = 0; y < H; y += ms * 2.4, row++) {
      for (let x = (row % 3) * mw / 3; x < W; x += mw) ctx.fillText(opt.code, x, y);
    }
    ctx.restore();
  }

  /** 解析度上限：畫布最寬 1800 像素（截圖放大就糊，拿去印刷或重排不好用） */
  function capScale(scale, pageW) { return Math.min(scale, 1800 / pageW); }

  /** 一張浮水印磁磚（給文章用：蓋在文章上面的一層） */
  function tile(opt) {
    const c = document.createElement('canvas');
    c.width = 520; c.height = 300;
    const ctx = c.getContext('2d');
    draw(ctx, c.width, c.height, opt);
    return c.toDataURL('image/png');
  }

  let bound = false;
  /** 防護：右鍵、拖曳、列印、Ctrl+S／P、PrintScreen、失去焦點就模糊 */
  function protect() {
    document.body.classList.add('wm-on');
    if (bound) return;
    bound = true;
    const hide = () => { if (document.body.classList.contains('wm-on')) document.body.classList.add('wm-hide'); };
    const show = () => document.body.classList.remove('wm-hide');
    const inStage = (e) => e.target && e.target.closest && e.target.closest('.wm-stage');
    document.addEventListener('contextmenu', (e) => { if (inStage(e)) e.preventDefault(); });
    document.addEventListener('dragstart', (e) => { if (inStage(e)) e.preventDefault(); });
    window.addEventListener('blur', hide);
    window.addEventListener('focus', show);
    document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); else show(); });
    document.addEventListener('keydown', (e) => {
      if (!document.body.classList.contains('wm-on')) return;
      const k = (e.key || '').toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === 's' || k === 'p')) { e.preventDefault(); }
      if (k === 'printscreen' || (e.metaKey && e.shiftKey && /^[345]$/.test(k))) { hide(); setTimeout(show, 1500); }
    });
    document.addEventListener('keyup', (e) => {
      if (document.body.classList.contains('wm-on') && (e.key || '').toLowerCase() === 'printscreen') {
        hide();
        try { navigator.clipboard.writeText('').catch(() => {}); } catch (x) { /* 不支援就算了 */ }
        setTimeout(show, 1500);
      }
    });
    // 模糊後點一下回來
    document.addEventListener('pointerdown', show);
  }
  function unprotect() { document.body.classList.remove('wm-on', 'wm-hide'); }

  /** 查截圖來源：每一點跟周圍平均比，差一點點的地方放大（隱藏識別碼會浮出來；白底、深色底都可以） */
  function reveal(img) {
    const W = img.naturalWidth, H = img.naturalHeight;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const src = ctx.getImageData(0, 0, W, H);
    // 周圍平均：縮小再放大（等於模糊）
    const k = 6, sw = Math.max(1, Math.round(W / k)), shh = Math.max(1, Math.round(H / k));
    const s1 = document.createElement('canvas'); s1.width = sw; s1.height = shh;
    const x1 = s1.getContext('2d'); x1.imageSmoothingEnabled = true; x1.imageSmoothingQuality = 'high'; x1.drawImage(img, 0, 0, sw, shh);
    const s2 = document.createElement('canvas'); s2.width = W; s2.height = H;
    const x2 = s2.getContext('2d'); x2.imageSmoothingEnabled = true; x2.imageSmoothingQuality = 'high'; x2.drawImage(s1, 0, 0, W, H);
    const blur = x2.getImageData(0, 0, W, H).data, p = src.data;
    for (let i = 0; i < p.length; i += 4) {
      const v = (p[i] + p[i + 1] + p[i + 2]) / 3, b = (blur[i] + blur[i + 1] + blur[i + 2]) / 3;
      const d = Math.abs(v - b);
      // 小差異（隱藏字）放大成黑字；大差異（原本的文字、圖）也會是黑的，但隱藏字是鋪滿整頁的規律小字
      const o = d > 60 ? 160 : 255 - Math.min(255, d * 22);
      p[i] = p[i + 1] = p[i + 2] = o;
    }
    ctx.putImageData(src, 0, 0);
    return c;
  }

  window.GDWM = { draw: draw, tile: tile, capScale: capScale, protect: protect, unprotect: unprotect, reveal: reveal };
})();
