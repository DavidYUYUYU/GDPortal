/* GD 業務總入口 — 業績表讀取（瀏覽器端）v0.9.0
 * 有密碼的 .xlsx 在你的瀏覽器裡解密、解析，只把「型號 × 年 × 類別 × 數量」交給後端。
 * 密碼和原始檔案都不會離開這台電腦，也不會存進瀏覽器。
 * 支援：.xlsx（有沒有密碼都可以，Excel 2010 以後的加密方式）。
 */
(function () {
  'use strict';

  /* ---------- 小工具 ---------- */
  const cat = (...a) => { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
  const i32 = (i) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, i, true); return b; };
  const utf16 = (s) => { const b = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); b[2 * i] = c & 255; b[2 * i + 1] = c >> 8; } return b; };
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const digest = async (alg, d) => new Uint8Array(await crypto.subtle.digest(alg, d));
  const fit = (b, n, pad) => { if (b.length >= n) return b.slice(0, n); const o = new Uint8Array(n).fill(pad); o.set(b); return o; };
  const HALG = { SHA1: 'SHA-1', 'SHA-1': 'SHA-1', SHA256: 'SHA-256', 'SHA-256': 'SHA-256', SHA384: 'SHA-384', 'SHA-384': 'SHA-384', SHA512: 'SHA-512', 'SHA-512': 'SHA-512' };

  /* ---------- 加密的 Excel 外殼（Compound File）---------- */
  function cfbStreams(buf) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const u32 = (o) => dv.getUint32(o, true), u16 = (o) => dv.getUint16(o, true);
    const ssz = 1 << u16(0x1E), mssz = 1 << u16(0x20), cutoff = u32(0x38);
    const sec = (id) => buf.subarray((id + 1) * ssz, (id + 2) * ssz);
    const END = 0xFFFFFFFA;
    // FAT 的位置：表頭 109 個，加上 DIFAT 鏈
    const fatSecs = [];
    for (let i = 0; i < 109; i++) { const v = u32(0x4C + i * 4); if (v < END) fatSecs.push(v); }
    let dif = u32(0x44);
    for (let n = u32(0x48); n > 0 && dif < END; n--) {
      const s = sec(dif), d2 = new DataView(s.buffer, s.byteOffset, s.byteLength);
      for (let i = 0; i < ssz / 4 - 1; i++) { const v = d2.getUint32(i * 4, true); if (v < END) fatSecs.push(v); }
      dif = d2.getUint32(ssz - 4, true);
    }
    const fat = [];
    fatSecs.forEach((id) => { const s = sec(id), d2 = new DataView(s.buffer, s.byteOffset, s.byteLength); for (let i = 0; i < ssz / 4; i++) fat.push(d2.getUint32(i * 4, true)); });
    const chain = (start, table) => { const out = []; let c = start, guard = 0; while (c < END && guard++ < 1e7) { out.push(c); c = table[c]; } return out; };
    const readBig = (start, size) => { const ids = chain(start, fat), o = new Uint8Array(ids.length * ssz); ids.forEach((id, i) => o.set(sec(id), i * ssz)); return o.subarray(0, size); };
    // 目錄
    const dirBytes = readBig(u32(0x30), Infinity);
    const entries = [];
    for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
      const d2 = new DataView(dirBytes.buffer, dirBytes.byteOffset + off, 128);
      const nl = d2.getUint16(0x40, true), type = d2.getUint8(0x42);
      if (!type) continue;
      let name = ''; for (let i = 0; i < Math.max(0, nl - 2); i += 2) name += String.fromCharCode(d2.getUint16(i, true));
      entries.push({ name: name, type: type, start: d2.getUint32(0x74, true), size: d2.getUint32(0x78, true) });
    }
    const root = entries.find((e) => e.type === 5);
    const mini = root ? readBig(root.start, root.size) : new Uint8Array(0);
    const minifat = [];
    if (u32(0x3C) < END) { const mb = readBig(u32(0x3C), u32(0x40) * ssz), d2 = new DataView(mb.buffer, mb.byteOffset, mb.byteLength); for (let i = 0; i < mb.length / 4; i++) minifat.push(d2.getUint32(i * 4, true)); }
    const get = (name) => {
      const e = entries.find((x) => x.name === name && x.type === 2);
      if (!e) return null;
      if (e.size >= cutoff) return readBig(e.start, e.size);
      const ids = chain(e.start, minifat), o = new Uint8Array(ids.length * mssz);
      ids.forEach((id, i) => o.set(mini.subarray(id * mssz, (id + 1) * mssz), i * mssz));
      return o.subarray(0, e.size);
    };
    return get;
  }

  async function aesNoPad(key, iv, data) {
    const k = await crypto.subtle.importKey('raw', key, 'AES-CBC', false, ['encrypt', 'decrypt']);
    const tail = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: data.slice(data.length - 16) }, k, new Uint8Array(16).fill(16))).slice(0, 16);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: iv }, k, cat(data, tail)));
  }

  async function decrypt(buf, pw, onStep) {
    const get = cfbStreams(buf);
    const info = get('EncryptionInfo'), pkg = get('EncryptedPackage');
    if (!info || !pkg) throw new Error('這個檔案不是有密碼的 .xlsx');
    if (!((info[0] | info[1] << 8) === 4 && (info[2] | info[3] << 8) === 4)) throw new Error('這個檔案用的是舊版 Excel 的加密方式，請用 Excel 2010 以後的版本存檔');
    const xml = new DOMParser().parseFromString(new TextDecoder().decode(info.slice(8)), 'application/xml');
    const kd = xml.getElementsByTagNameNS('*', 'keyData')[0], ek = xml.getElementsByTagNameNS('*', 'encryptedKey')[0];
    const alg = HALG[ek.getAttribute('hashAlgorithm')], kb = +ek.getAttribute('keyBits') / 8, salt = b64(ek.getAttribute('saltValue'));
    onStep('驗證密碼中…');
    let h = await digest(alg, cat(salt, utf16(pw)));
    const spin = +ek.getAttribute('spinCount');
    for (let i = 0; i < spin; i++) h = await digest(alg, cat(i32(i), h));
    const kk = fit(await digest(alg, cat(h, new Uint8Array([0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6]))), kb, 0x36);
    const secret = (await aesNoPad(kk, fit(salt, +ek.getAttribute('blockSize'), 0x36), b64(ek.getAttribute('encryptedKeyValue')))).slice(0, kb);
    const kalg = HALG[kd.getAttribute('hashAlgorithm')], ksalt = b64(kd.getAttribute('saltValue')), kbs = +kd.getAttribute('blockSize');
    const dv = new DataView(pkg.buffer, pkg.byteOffset);
    const size = dv.getUint32(0, true) + dv.getUint32(4, true) * 4294967296;
    const enc = pkg.slice(8), parts = [];
    onStep('解密中…');
    for (let i = 0; i * 4096 < enc.length; i++) parts.push(digest(kalg, cat(ksalt, i32(i))).then((iv) => aesNoPad(secret, fit(iv, kbs, 0x36), enc.slice(i * 4096, (i + 1) * 4096))));
    const out = cat(...await Promise.all(parts)).slice(0, size);
    if (out[0] !== 0x50 || out[1] !== 0x4B) throw new Error('密碼不對，請再確認一次（大小寫有差）');
    return out;
  }

  /* ---------- 解開 xlsx（zip）---------- */
  async function unzip(buf, want) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('檔案不是 .xlsx');
    let p = dv.getUint32(eocd + 16, true);
    const n = dv.getUint16(eocd + 10, true), files = {};
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nl));
      files[name] = { method: method, csize: csize, lo: lo };
      p += 46 + nl + xl + cl;
    }
    const read = async (name) => {
      const f = files[name]; if (!f) return '';
      const lnl = dv.getUint16(f.lo + 26, true), lxl = dv.getUint16(f.lo + 28, true);
      const data = buf.subarray(f.lo + 30 + lnl + lxl, f.lo + 30 + lnl + lxl + f.csize);
      if (f.method === 0) return new TextDecoder().decode(data);
      const ds = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return await new Response(ds).text();
    };
    const out = {};
    for (const w of want) out[w] = typeof w === 'string' ? await read(w) : '';
    out._names = Object.keys(files);
    out._read = read;
    return out;
  }

  const xmlText = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16))).replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');

  async function sheetRows(zipBuf, onStep) {
    onStep('讀取工作表…');
    const z = await unzip(zipBuf, ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml']);
    let sheet = 'xl/worksheets/sheet1.xml';
    const first = z['xl/workbook.xml'].match(/<sheet\b[^>]*r:id="([^"]+)"/);
    if (first) {
      const rels = z['xl/_rels/workbook.xml.rels'];
      const m = rels.match(new RegExp('<Relationship\\b[^>]*Id="' + first[1] + '"[^>]*Target="([^"]+)"')) || rels.match(new RegExp('<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="' + first[1] + '"'));
      if (m) sheet = m[1].replace(/^\/?(xl\/)?/, 'xl/');
    }
    const ss = (z['xl/sharedStrings.xml'].match(/<si>[\s\S]*?<\/si>/g) || [])
      .map((si) => xmlText((si.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('')));
    const body = await z._read(sheet);
    if (!body) throw new Error('找不到第一個工作表');
    const col = (ref) => { let n = 0; for (let i = 0; i < ref.length; i++) n = n * 26 + ref.charCodeAt(i) - 64; return n - 1; };
    const rows = [];
    const reRow = /<row\b([^>]*)>([\s\S]*?)<\/row>/g, reCell = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let m;
    while ((m = reRow.exec(body))) {
      const rn = +((m[1].match(/\br="(\d+)"/) || [])[1] || rows.length + 1) - 1;
      const r = [];
      let c;
      reCell.lastIndex = 0;
      while ((c = reCell.exec(m[2]))) {
        const a = c[1], inner = c[2] || '';
        const ref = (a.match(/\br="([A-Z]+)\d+"/) || [])[1];
        const t = (a.match(/\bt="([^"]+)"/) || [])[1] || '';
        const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        let val = '';
        if (t === 's') val = ss[+v] || '';
        else if (t === 'inlineStr') val = xmlText((inner.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1] || '');
        else if (t === 'str' || t === 'e') val = v === undefined ? '' : xmlText(v);
        else val = v === undefined ? '' : (isFinite(+v) ? +v : xmlText(v));
        r[ref ? col(ref) : r.length] = val;
      }
      for (let i = 0; i < r.length; i++) if (r[i] === undefined) r[i] = '';
      rows[rn] = r;
    }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    return rows;
  }

  /* ---------- 找欄位、彙總（跟後端 StockLevel.gs 同一套規則）---------- */
  const P = {
    model: [/^型號$/, /型號|model/i, /品號|料號|產品編號|貨號|sku/i, /品名|產品名稱|名稱/],
    year: [/^年(度|份)?$/, /年度|年份|^year$/i, /日期|date|出貨|銷貨|單據/i],
    qty: [/銷售?數量|銷量|出貨量|銷售量/, /數量|qty|台數|pcs/i],
    cat: [/產品類別|商品類別|類別|分類|品牌|brand|category/i]
  };
  const SKIP = /合計|總計|小計|^total$|^sum$/i;
  const find = (H, pats, ex) => { for (const p of pats) { const i = H.findIndex((h, j) => (ex || []).indexOf(j) < 0 && p.test(h)); if (i >= 0) return i; } return -1; };
  const headerYear = (h) => { const s = String(h).trim(); let m = s.match(/^(?:FY)?\s*((19|20)\d{2})\s*(年|年度)?/i); if (m) return +m[1]; m = s.match(/^(?:民國)?\s*(\d{2,3})\s*年/); return m && +m[1] >= 80 && +m[1] <= 200 ? +m[1] + 1911 : null; };
  const yearOf = (v) => {
    if (typeof v === 'number') { if (v >= 1900 && v <= 2200) return Math.floor(v); if (v >= 80 && v <= 200) return Math.floor(v) + 1911; if (v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5)).getUTCFullYear(); return null; }
    const s = String(v).trim(); if (!s) return null;
    let m = s.match(/(19|20)\d{2}/); if (m) return +m[0];
    m = s.match(/^(?:民國)?\s*(\d{2,3})\s*(?:年|[\/\-.])/); return m && +m[1] >= 80 && +m[1] <= 200 ? +m[1] + 1911 : null;
  };
  const num = (v) => { if (typeof v === 'number') return isFinite(v) ? v : null; const s = String(v).replace(/[,\s]/g, ''); return /^-?\d+(\.\d+)?$/.test(s) ? +s : null; };

  function summarize(rows) {
    let hr = -1, H = [];
    for (let r = 0; r < Math.min(30, rows.length) && hr < 0; r++) {
      const h = (rows[r] || []).map((v) => String(v).trim());
      if (find(h, P.model) >= 0 && (find(h, P.qty) >= 0 || h.filter((x) => headerYear(x)).length >= 2)) { hr = r; H = h; }
    }
    if (hr < 0) throw new Error('第一個工作表找不到表頭（需要型號，以及數量或年份欄）');
    const model = find(H, P.model);
    const ycols = H.map((h, i) => (headerYear(h) ? i : -1)).filter((i) => i >= 0);
    const year = find(H, P.year, [model].concat(ycols));
    const qty = find(H, P.qty, [model, year]);
    const catc = find(H, P.cat, [model, year, qty]);
    const wide = ycols.length >= 2 && year < 0;
    const agg = {};
    const add = (name, y, c, q) => {
      if (!y || !q) return;
      const k = name + '\u0001' + y + '\u0001' + c;
      agg[k] = (agg[k] || 0) + q;
    };
    let used = 0;
    rows.slice(hr + 1).forEach((r) => {
      const name = String(r[model] == null ? '' : r[model]).trim().slice(0, 60);
      if (!name || SKIP.test(name)) return;
      const c = catc >= 0 ? String(r[catc] == null ? '' : r[catc]).trim().slice(0, 30) : '';
      used++;
      if (wide) ycols.forEach((ci) => add(name, headerYear(H[ci]), c, num(r[ci])));
      else if (year >= 0 && qty >= 0) add(name, yearOf(r[year]), c, num(r[qty]));
    });
    const out = Object.keys(agg).map((k) => { const p = k.split('\u0001'); return [p[0], +p[1], p[2], Math.round(agg[k] * 100) / 100]; });
    return {
      rows: out, lines: used,
      map: { 型號: H[model] || '', 年份: wide ? '（年份欄 ' + ycols.length + ' 個）' : (H[year] || '（找不到）'), 數量: wide ? '' : (H[qty] || '（找不到）'), 類別: catc >= 0 ? H[catc] : '' }
    };
  }

  /** 讀檔：回傳 { rows:[[型號, 年, 類別, 數量]], map, lines, years:{2026: 總數} } */
  async function read(file, pw, onStep) {
    onStep = onStep || (() => {});
    if (!window.crypto || !crypto.subtle || typeof DecompressionStream === 'undefined') throw new Error('這個瀏覽器太舊，請用最新版 Chrome、Edge 或 Safari');
    if (file.size > 60 * 1024 * 1024) throw new Error('檔案超過 60 MB');
    let buf = new Uint8Array(await file.arrayBuffer());
    if (buf[0] === 0xD0 && buf[1] === 0xCF && buf[2] === 0x11 && buf[3] === 0xE0) {
      if (!pw) { const e = new Error('這個檔案有密碼，請輸入密碼'); e.needPw = true; throw e; }
      buf = await decrypt(buf, pw, onStep);
    }
    if (buf[0] !== 0x50 || buf[1] !== 0x4B) throw new Error('只支援 .xlsx（舊版 .xls 請在 Excel 另存成 .xlsx）');
    const rows = await sheetRows(buf, onStep);
    onStep('整理型號與數量…');
    const s = summarize(rows);
    const years = {};
    s.rows.forEach((r) => { years[r[1]] = (years[r[1]] || 0) + r[3]; });
    s.years = years;
    return s;
  }

  /** 讀第一個工作表成二維陣列（應收匯入用）；有密碼要給密碼。也接受 CSV。 */
  async function rows(file, pw) {
    if (/\.csv$/i.test(file.name)) {
      let t = await file.text(); t = t.replace(/^\uFEFF/, '');
      const out = []; let row = [], cur = '', q = false;
      for (let i = 0; i < t.length; i++) {
        const c = t[i];
        if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
        else if (c === '"') q = true;
        else if (c === ',') { row.push(cur); cur = ''; }
        else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); out.push(row); row = []; cur = ''; }
        else cur += c;
      }
      if (cur || row.length) { row.push(cur); out.push(row); }
      return out;
    }
    let buf = new Uint8Array(await file.arrayBuffer());
    if (buf[0] === 0xD0 && buf[1] === 0xCF && buf[2] === 0x11 && buf[3] === 0xE0) {
      if (!pw) { const e = new Error('這個檔案有密碼，請輸入密碼'); e.needPw = true; throw e; }
      buf = await decrypt(buf, pw, () => {});
    }
    if (buf[0] !== 0x50 || buf[1] !== 0x4B) throw new Error('只支援 .xlsx 或 .csv（舊版 .xls 請另存成 .xlsx）');
    return await sheetRows(buf, () => {});
  }

  window.GDSalesFile = { read: read, rows: rows };
})();
