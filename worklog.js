/* GD 業務總入口 — 每日工作紀錄 v1.0.0（由離線版 v1.7.0 搬進來）
 * 資料是你自己的（只有你看得到），計算都在瀏覽器做，改完 0.8 秒自動存。
 * 所有文字用 textContent。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  const DEFAULT_CATS = [['客戶聯繫／拜訪', '#2a78d6'], ['報價／詢價', '#eb6834'], ['訂單／出貨處理', '#1baf7a'], ['技術支援／售後', '#eda100'],
    ['展示機／樣品', '#e87ba4'], ['行銷／活動／KOL', '#008300'], ['內部會議／回報', '#6250d6'], ['資料整理／工具', '#e34948'], ['其他', '#85837d']];
  const PALETTE = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948', '#85837d', '#0e9aa7', '#b25f00', '#8b5cf6'];
  const MINS = [15, 30, 60, 90, 120, 180, 240];
  const RES = [['', '—'], ['quote', '報價'], ['deal', '成交'], ['follow', '跟進']];
  const EXP_CATS = [['meal', '餐飲'], ['gift', '禮品'], ['trans', '交通'], ['other', '其他']];
  const EXP_ST = { todo: ['未申請', 'warn'], applied: ['已申請', 'info'], paid: ['已撥款', 'ok'] };
  const WD = ['日', '一', '二', '三', '四', '五', '六'];

  let box = null, S = null, D = null, tab = 'today', day = '', weekOf = '', monthOf = '', expMonth = '';
  let F = { cat: '', mins: 30, res: '', editId: null }, XF = { cat: 'meal', editId: null }, statusEl = null;

  /* ---------- 小工具 ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = (s) => { const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
  const today = () => ymd(new Date());
  const md = (s) => { const d = parse(s); return (d.getMonth() + 1) + '/' + d.getDate() + '（' + WD[d.getDay()] + '）'; };
  const mdS = (s) => { const d = parse(s); return (d.getMonth() + 1) + '/' + d.getDate(); };
  const hrs = (m) => String(Math.round(m / 60 * 10) / 10);
  const money = (n) => (n ? 'NT$ ' + Math.round(n).toLocaleString('en-US') : '');
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const weekStart = (s) => { const d = parse(s), w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return ymd(d); };
  const catColor = (n) => ((D.cats.find((c) => c.name === n) || {}).color || '#85837d');
  const minsLabel = (m) => (m < 60 ? m + ' 分' : hrs(m) + ' 小時');
  const resLabel = (k) => (RES.find((r) => r[0] === k) || ['', ''])[1];
  const invNorm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const invShow = (s) => { const n = invNorm(s); return /^[A-Z]{2}\d{8}$/.test(n) ? n.slice(0, 2) + '-' + n.slice(2) : n; };
  const tag = (t, cls) => X().el('span', { class: 'stag ' + (cls || ''), text: t });
  const dot = (c) => { const s = X().el('span', { class: 'cdot' }); s.style.background = c; return s; };
  async function copy(t) { try { await navigator.clipboard.writeText(t); X().toast('已複製'); } catch (e) { X().toast('複製失敗，請手動選取'); } }
  function gcalUrl(e) {
    const d = (e.follow || addDays(e.date, 3)).replace(/-/g, '');
    const nd = addDays(e.follow || addDays(e.date, 3), 1).replace(/-/g, '');
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent('跟進：' + [e.who, e.note].filter(Boolean).join(' ')) +
      '&dates=' + d + '/' + nd + '&details=' + encodeURIComponent('來自 GD 業務總入口 每日工作紀錄');
  }

  /* ---------- 載入與儲存 ---------- */
  function blank() {
    return { cats: DEFAULT_CATS.map((c) => ({ name: c[0], color: c[1] })), entries: [], exp: [], plans: {}, hours: 8, name: '' };
  }
  function fix(d) {
    d = Object.assign(blank(), d || {});
    if (!Array.isArray(d.cats) || !d.cats.length) d.cats = blank().cats;
    d.cats = d.cats.map((c) => ({ name: String(c.name || '其他').slice(0, 20), color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#85837d' }));
    if (!Array.isArray(d.entries)) d.entries = [];
    if (!Array.isArray(d.exp)) d.exp = [];
    if (!d.plans || typeof d.plans !== 'object') d.plans = {};
    return d;
  }
  function summary() {
    const t = today();
    return {
      date: t, mins: D.entries.filter((e) => e.date === t).reduce((s, e) => s + (+e.mins || 0), 0), hours: +D.hours || 8,
      follow: D.entries.filter((e) => e.res === 'follow' && !e.done).map((e) => e.follow || addDays(e.date, 3)).sort().slice(0, 60),
      expTodo: D.exp.filter((e) => e.status === 'todo').length
    };
  }
  function save() { S.save(D, summary()); }

  async function open(container, force) {
    if (!force && box === container && D && box.childNodes.length) return;   // 已經開著就不重讀（避免蓋掉還沒存的修改）
    box = container;
    const el = X().el;
    box.textContent = '';
    box.appendChild(header());
    box.appendChild(el('p', { class: 'muted', text: '載入中…' }));
    S = X().store('worklog');
    S.status((t) => { if (statusEl) statusEl.textContent = t; });
    S.conflict(() => { if (window.confirm('另一台裝置剛改過工作紀錄。要重新載入最新的嗎？（這邊剛剛的修改會不見）')) open(box, true); });
    try { D = fix(await S.load()); } catch (e) {
      box.textContent = ''; box.appendChild(header());
      box.appendChild(el('p', { class: 'warn', text: '載入失敗：' + e.message })); return;
    }
    if (!D.name) D.name = (X().me().name || '');
    day = today(); weekOf = weekStart(day); monthOf = day.slice(0, 7); expMonth = monthOf;
    if (!F.cat) F.cat = D.cats[0].name;
    render();
  }

  function header() {
    const el = X().el;
    statusEl = el('span', { class: 'muted small', text: '' });
    return el('div', { class: 'sv-head' }, [
      el('button', { class: 'btn btn-outline', text: '← 首頁', onclick: () => { location.hash = ''; } }),
      el('h1', { text: '每日工作紀錄' }), statusEl
    ]);
  }

  function render() {
    const el = X().el;
    closeModal();
    box.textContent = '';
    box.appendChild(header());
    const t = today();
    const due = D.entries.filter((e) => e.res === 'follow' && !e.done && (e.follow || '') <= t).length;
    const tabs = [['today', '今天', 0], ['week', '週報', 0], ['month', '月統計', 0], ['follow', '待跟進', due], ['exp', '交際費', D.exp.filter((e) => e.status === 'todo').length], ['set', '設定', 0]];
    box.appendChild(el('div', { class: 'seg sv-tabs', role: 'tablist' }, tabs.map((x) =>
      el('button', { class: tab === x[0] ? 'on' : '', role: 'tab', 'aria-selected': String(tab === x[0]), onclick: () => { tab = x[0]; render(); } }, [x[1] + (x[2] ? '（' + x[2] + '）' : '')]))));
    const body = el('div', { class: 'panel sv-body' });
    box.appendChild(body);
    ({ today: todayTab, week: weekTab, month: monthTab, follow: followTab, exp: expTab, set: setTab })[tab](body);
  }

  /* ---------- 今天 ---------- */
  function todayTab(body) {
    const el = X().el;
    const t = today();
    // 日期
    const dIn = el('input', { type: 'date', 'aria-label': '日期', class: 'mini-in' }); dIn.value = day;
    dIn.addEventListener('change', () => { if (dIn.value) { day = dIn.value; render(); } });
    body.appendChild(el('div', { class: 'admin-act' }, [
      el('button', { class: 'btn btn-outline', text: '◀', 'aria-label': '前一天', onclick: () => { day = addDays(day, -1); render(); } }),
      dIn,
      el('button', { class: 'btn btn-outline', text: '▶', 'aria-label': '後一天', onclick: () => { day = addDays(day, 1); render(); } }),
      day !== t ? el('button', { class: 'btn btn-ghost', text: '回到今天', onclick: () => { day = t; render(); } }) : null
    ]));
    // 今天要跟進
    const due = D.entries.filter((e) => e.res === 'follow' && !e.done && (e.follow || addDays(e.date, 3)) <= t).sort((a, b) => (a.follow || '').localeCompare(b.follow || ''));
    if (due.length && day === t) {
      body.appendChild(el('div', { class: 'label', text: '今天要跟進（做完就勾，會順便記一筆）' }));
      due.forEach((e) => {
        const f = e.follow || addDays(e.date, 3), late = Math.round((parse(t) - parse(f)) / 864e5);
        const cb = el('input', { type: 'checkbox', 'aria-label': '完成：' + (e.who || e.note) });
        cb.addEventListener('change', () => { cb.checked = false; doneForm(e); });
        body.appendChild(el('label', { class: 'ck duerow' }, [cb, el('span', {}, [el('b', { text: e.who || '' }), '　' + (e.note || '')]), late > 0 ? tag('逾期 ' + late + ' 天', 'bad') : tag('今天', 'warn')]));
      });
    }
    // 表單
    body.appendChild(el('div', { class: 'label', text: F.editId ? '修改紀錄' : '新增一筆　' + (day === t ? '今天 ' : '') + md(day) }));
    body.appendChild(el('div', { class: 'chips' }, D.cats.map((c) => {
      const b = el('button', { class: 'chip' + (F.cat === c.name ? ' on' : ''), onclick: () => { F.cat = c.name; render(); } }, [dot(c.color), c.name]);
      return b;
    })));
    const who = el('input', { id: 'wl-who', maxlength: '60', placeholder: '客戶／經銷商／同事', 'aria-label': '對象', autocomplete: 'off' });
    const note = el('input', { id: 'wl-note', maxlength: '200', placeholder: '例如 GLXD+ 10 套報價', 'aria-label': '做了什麼', autocomplete: 'off' });
    const ed = F.editId ? D.entries.find((x) => x.id === F.editId) : null;
    if (ed) { who.value = ed.who || ''; note.value = ed.note || ''; }
    const dl = el('datalist', { id: 'wl-whos' }, [...new Set(D.entries.slice(-400).map((e) => e.who).filter(Boolean))].slice(-80).map((w) => el('option', { value: w })));
    who.setAttribute('list', 'wl-whos');
    body.appendChild(dl);
    body.appendChild(el('div', { class: 'grid2' }, [field('對象', who), field('做了什麼', note)]));
    const custom = el('input', { type: 'number', min: '1', max: '720', placeholder: '其他（分）', 'aria-label': '其他分鐘數', class: 'mini-in' });
    if (MINS.indexOf(F.mins) < 0) custom.value = F.mins;
    custom.addEventListener('input', () => { if (+custom.value > 0) F.mins = Math.min(720, Math.round(+custom.value)); });
    body.appendChild(el('div', { class: 'chips' }, MINS.map((m) => el('button', { class: 'chip' + (F.mins === m ? ' on' : ''), text: minsLabel(m), onclick: () => { F.mins = m; render(); } })).concat([custom])));
    const amt = el('input', { type: 'number', min: '0', placeholder: '金額 NT$', 'aria-label': '金額', class: 'mini-in' });
    const fol = el('input', { type: 'date', 'aria-label': '跟進日期', class: 'mini-in' });
    if (ed) { amt.value = ed.amt || ''; fol.value = ed.follow || ''; }
    if (!fol.value) fol.value = addDays(day, 3);
    const extra = el('span', {}, F.res === 'quote' || F.res === 'deal' ? [amt] : F.res === 'follow' ? [el('span', { class: 'small muted', text: '哪天跟進 ' }), fol] : []);
    body.appendChild(el('div', { class: 'chips' }, [el('span', { class: 'small muted', text: '結果：' })].concat(RES.map((r) =>
      el('button', { class: 'chip' + (F.res === r[0] ? ' on' : ''), text: r[1], onclick: () => { F.res = r[0]; keep(); render(); } }))).concat([extra])));
    function keep() { F.who = who.value; F.note = note.value; F.amt = amt.value; F.fol = fol.value; }
    if (F.who !== undefined && !ed) { who.value = F.who || ''; note.value = F.note || ''; amt.value = F.amt || ''; if (F.fol) fol.value = F.fol; }
    const add = () => {
      const w = who.value.trim(), n = note.value.trim();
      if (!w && !n) { X().toast('至少填「對象」或「做了什麼」'); note.focus(); return; }
      const rec = { date: day, cat: F.cat, who: w, note: n, mins: F.mins || 30, res: F.res,
        amt: F.res === 'quote' || F.res === 'deal' ? Math.round(+amt.value || 0) : 0, follow: F.res === 'follow' ? (fol.value || addDays(day, 3)) : '' };
      let added = null;
      if (ed) { Object.assign(ed, rec); X().toast('已修改'); }
      else { added = Object.assign({ id: uid(), ts: Date.now(), done: false }, rec); D.entries.push(added); }
      F = { cat: F.cat, mins: F.mins, res: '', editId: null };
      save(); render();
      if (added && added.res === 'follow') X().toast('已加入待跟進（' + mdS(added.follow) + '）');
      const nw = document.getElementById('wl-who'); if (nw) nw.focus();
    };
    [who, note, amt].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(); } }));
    body.appendChild(el('div', { class: 'mact' }, [
      ed ? el('button', { class: 'btn btn-ghost', text: '取消修改', onclick: () => { F = { cat: F.cat, mins: 30, res: '', editId: null }; render(); } }) : null,
      el('button', { class: 'btn btn-primary', text: ed ? '儲存修改' : '＋ 加入（Enter）', onclick: add })
    ]));
    // 常做的事
    const since = addDays(day, -21), cnt = {};
    D.entries.filter((e) => e.date >= since).forEach((e) => { const k = e.cat + '|' + (e.who || '') + '|' + (e.note || ''); cnt[k] = cnt[k] || { n: 0, e: e }; cnt[k].n++; cnt[k].e = e; });
    const top = Object.keys(cnt).map((k) => cnt[k]).sort((a, b) => b.n - a.n).slice(0, 8);
    if (top.length && !ed) {
      body.appendChild(el('div', { class: 'label', text: '常做的事（點一下帶入）' }));
      body.appendChild(el('div', { class: 'chips' }, top.map((o) => el('button', { class: 'chip', onclick: () => { F.cat = o.e.cat; F.mins = o.e.mins; F.res = ''; F.who = o.e.who; F.note = o.e.note; F.amt = ''; render(); } },
        [dot(catColor(o.e.cat)), [o.e.who, o.e.note].filter(Boolean).join('・') || o.e.cat]))));
    }
    // 當天清單
    const list = D.entries.filter((e) => e.date === day).sort((a, b) => a.ts - b.ts);
    const tot = list.reduce((s, e) => s + e.mins, 0), target = (+D.hours || 8) * 60;
    body.appendChild(el('div', { class: 'label', text: md(day) + '　' + hrs(tot) + ' / ' + (D.hours || 8) + ' 小時' + (tot >= target ? '　記滿了 👍' : '　還有 ' + hrs(target - tot) + ' 小時沒記') }));
    const bar = el('div', { class: 'catbar' });
    const sums = catSums(list);
    D.cats.filter((c) => sums[c.name]).forEach((c) => { const s = el('span', { title: c.name + ' ' + hrs(sums[c.name]) + 'h' }); s.style.width = (sums[c.name] / Math.max(tot, target) * 100) + '%'; s.style.background = c.color; bar.appendChild(s); });
    body.appendChild(bar);
    if (!list.length) body.appendChild(el('p', { class: 'muted small', text: '這天還沒有紀錄' }));
    list.forEach((e) => body.appendChild(entryRow(e)));
    const prev = (() => { for (let i = 1; i < 8; i++) { const d = addDays(day, -i); if (D.entries.some((e) => e.date === d)) return d; } return ''; })();
    body.appendChild(el('div', { class: 'admin-act' }, [
      prev ? el('button', { class: 'btn btn-outline', text: '複製 ' + mdS(prev) + ' 的常態工作', onclick: () => {
        const src = D.entries.filter((e) => e.date === prev && !e.res);
        if (!src.length) { X().toast('那天沒有可以複製的（有結果的不複製）'); return; }
        src.forEach((e) => D.entries.push(Object.assign({}, e, { id: uid(), ts: Date.now() + Math.random(), date: day, done: false })));
        save(); render(); X().toast('已複製 ' + src.length + ' 筆');
      } }) : null,
      list.length ? el('button', { class: 'btn btn-outline', text: '複製今日摘要', onclick: () => copy(dayText(day)) }) : null
    ]));
  }

  function catSums(list) { const m = {}; list.forEach((e) => { m[e.cat] = (m[e.cat] || 0) + (+e.mins || 0); }); return m; }

  function entryRow(e, showDate) {
    const el = X().el;
    const kids = [
      dot(catColor(e.cat)),
      el('div', { class: 'er-main' }, [
        el('div', {}, [showDate ? el('span', { class: 'muted small', text: md(e.date) + '　' }) : null, e.who ? el('b', { text: e.who }) : null, e.who && e.note ? '　' : '', e.note || '']),
        el('div', { class: 'muted small' }, [e.cat + '｜' + minsLabel(e.mins),
          e.res ? '｜' + resLabel(e.res) + (e.amt ? ' ' + money(e.amt) : '') + (e.res === 'follow' ? ' ' + mdS(e.follow || addDays(e.date, 3)) + (e.done ? ' ✓' : '') : '') : ''])
      ]),
      el('button', { class: 'copy', text: '改', 'aria-label': '修改', onclick: () => { day = e.date; F = { cat: e.cat, mins: e.mins, res: e.res || '', editId: e.id }; tab = 'today'; render(); } }),
      el('button', { class: 'copy', text: '刪', 'aria-label': '刪除', onclick: () => {
        const i = D.entries.indexOf(e); if (i < 0) return;
        D.entries.splice(i, 1); save(); render();
        undoToast('已刪除', () => { D.entries.splice(i, 0, e); save(); render(); });
      } })
    ];
    return el('div', { class: 'erow' }, kids);
  }

  function undoToast(msg, fn) {
    const el = X().el;
    const old = document.getElementById('wl-undo'); if (old) old.remove();
    const t = el('div', { id: 'wl-undo', class: 'undo-bar', role: 'status' }, [msg + '　', el('button', { class: 'copy', text: '復原', onclick: () => { t.remove(); fn(); } })]);
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 6000);
  }

  function dayText(d) {
    const L = D.entries.filter((e) => e.date === d).sort((a, b) => a.ts - b.ts);
    const tot = L.reduce((s, e) => s + e.mins, 0);
    return ['【' + md(d) + ' 工作】' + hrs(tot) + ' 小時'].concat(L.map((e, i) => (i + 1) + '. [' + e.cat + '] ' + [e.who, e.note].filter(Boolean).join('：') + '（' + minsLabel(e.mins) + (e.res ? '，' + resLabel(e.res) + (e.amt ? ' ' + money(e.amt) : '') : '') + '）')).join('\n');
  }

  /* ---------- 完成跟進 ---------- */
  function doneForm(e) {
    const el = X().el;
    const noteIn = el('input', { id: 'wd-note', maxlength: '200', placeholder: '結果一句話（選填）：例如 已回覆交期' });
    const logCb = el('input', { type: 'checkbox', id: 'wd-log' }); logCb.checked = true;
    let mins = 30;
    const minsBox = el('div', { class: 'chips' });
    const drawM = () => { minsBox.textContent = ''; [15, 30, 60, 90, 120].forEach((m) => minsBox.appendChild(el('button', { class: 'chip' + (mins === m ? ' on' : ''), text: minsLabel(m), onclick: () => { mins = m; drawM(); } }))); minsBox.hidden = !logCb.checked; };
    logCb.addEventListener('change', drawM); drawM();
    const again = el('input', { type: 'checkbox', id: 'wd-again' });
    const againDate = el('input', { type: 'date', 'aria-label': '下次跟進日', class: 'mini-in' }); againDate.value = addDays(today(), 7); againDate.disabled = true;
    again.addEventListener('change', () => { againDate.disabled = !again.checked; });
    modal('完成跟進', [
      el('p', {}, [el('b', { text: e.who || '' }), '　' + (e.note || ''), el('span', { class: 'muted small', text: '（原定 ' + mdS(e.follow || addDays(e.date, 3)) + '）' })]),
      field('結果', noteIn),
      el('label', { class: 'ck', for: 'wd-log' }, [logCb, '同時記一筆「完成」的工作紀錄（算進今天的時數）']), minsBox,
      el('label', { class: 'ck', for: 'wd-again' }, [again, '還要再跟進（改下次日期，不結案）']), againDate,
      el('div', { class: 'mact' }, [
        el('button', { class: 'btn btn-ghost', text: '取消', onclick: closeModal }),
        el('button', { class: 'btn btn-primary', text: '完成', onclick: () => {
          const n = noteIn.value.trim(), t = today();
          if (again.checked) {
            (e.hist = e.hist || []).push({ d: t, n: n });
            e.follow = againDate.value || addDays(t, 7);
          } else { e.done = true; e.doneDate = t; e.doneNote = n; }
          if (logCb.checked) D.entries.push({ id: uid(), ts: Date.now(), date: t, cat: e.cat, who: e.who, note: '完成：' + (e.note || '') + (n ? '（' + n + '）' : ''), mins: mins, res: '', amt: 0, follow: '', done: false, from: e.id });
          save(); render(); X().toast(again.checked ? '已改到 ' + mdS(e.follow) + ' 再跟進' : '已完成');
        } })
      ])
    ]);
  }

  /* ---------- 週報 ---------- */
  function stats(list) {
    const tot = list.reduce((s, e) => s + e.mins, 0), who = new Set(list.filter((e) => e.who).map((e) => e.who.trim()));
    const q = list.filter((e) => e.res === 'quote'), d = list.filter((e) => e.res === 'deal');
    return { tot: tot, who: who.size, q: q.length, qAmt: q.reduce((s, e) => s + (e.amt || 0), 0), d: d.length, dAmt: d.reduce((s, e) => s + (e.amt || 0), 0), days: new Set(list.map((e) => e.date)).size };
  }
  function kpis(st) {
    const el = X().el;
    const k = (v, l) => el('div', { class: 'stat' }, [el('b', { text: String(v) }), el('span', { class: 'muted small', text: l })]);
    return el('div', { class: 'stats' }, [k(hrs(st.tot) + ' h', st.days + ' 天'), k(st.who, '接觸對象'), k(st.q + ' 筆', '報價 ' + (money(st.qAmt) || '')), k(st.d + ' 筆', '成交 ' + (money(st.dAmt) || ''))]);
  }
  function catTable(list) {
    const el = X().el;
    const s = catSums(list), tot = list.reduce((a, e) => a + e.mins, 0) || 1;
    const rows = D.cats.filter((c) => s[c.name]).sort((a, b) => s[b.name] - s[a.name]);
    if (!rows.length) return el('p', { class: 'muted small', text: '沒有紀錄' });
    return el('div', { class: 'hbars' }, rows.map((c) => {
      const b = el('span', { class: 'hbar-b' }); b.style.width = (s[c.name] / tot * 100) + '%'; b.style.background = c.color;
      return el('div', { class: 'hbar' }, [el('span', { class: 'hbar-l', text: c.name }), el('span', { class: 'hbar-t' }, [b]), el('span', { class: 'hbar-v', text: hrs(s[c.name]) + 'h（' + Math.round(s[c.name] / tot * 100) + '%）' })]);
    }));
  }
  function weekText(ws) {
    const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(ws, i));
    const list = D.entries.filter((e) => e.date >= days[0] && e.date <= days[6]), st = stats(list), s = catSums(list), tot = st.tot || 1;
    const cats = D.cats.filter((c) => s[c.name]).sort((a, b) => s[b.name] - s[a.name]).map((c) => c.name + ' ' + hrs(s[c.name]) + 'h（' + Math.round(s[c.name] / tot * 100) + '%）').join('、');
    const key = list.filter((e) => e.res === 'quote' || e.res === 'deal').sort((a, b) => (b.amt || 0) - (a.amt || 0));
    const other = list.filter((e) => !e.res).sort((a, b) => b.mins - a.mins).slice(0, Math.max(0, 6 - key.length));
    const items = key.concat(other).sort((a, b) => a.date.localeCompare(b.date));
    const fol = D.entries.filter((e) => e.res === 'follow' && !e.done).sort((a, b) => (a.follow || '').localeCompare(b.follow || ''));
    const L = ['【週報】' + md(days[0]) + '–' + md(days[6]) + '　' + (D.name || ''), '', '一、本週概況',
      '工作 ' + hrs(st.tot) + ' 小時（' + st.days + ' 天），接觸 ' + st.who + ' 位客戶／對象；報價 ' + st.q + ' 筆' + (st.qAmt ? ' ' + money(st.qAmt) : '') + '，成交 ' + st.d + ' 筆' + (st.dAmt ? ' ' + money(st.dAmt) : '') + '。',
      '', '二、時間分配', cats || '（無）', '', '三、重點事項'];
    if (items.length) items.forEach((e, i) => L.push((i + 1) + '. ' + md(e.date) + ' [' + e.cat + '] ' + [e.who, e.note].filter(Boolean).join('：') + (e.res ? '（' + resLabel(e.res) + (e.amt ? ' ' + money(e.amt) : '') + '）' : '')));
    else L.push('（無）');
    L.push('', '四、待跟進（' + fol.length + '）');
    if (fol.length) fol.slice(0, 10).forEach((e, i) => L.push((i + 1) + '. ' + (e.follow ? mdS(e.follow) + ' ' : '') + [e.who, e.note].filter(Boolean).join('：')));
    else L.push('（無）');
    L.push('', '五、下週計畫', (D.plans[ws] || '').trim() || '（請在上面填寫）');
    return L.join('\n');
  }
  function weekTab(body) {
    const el = X().el;
    const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(weekOf, i));
    const list = D.entries.filter((e) => e.date >= days[0] && e.date <= days[6]);
    body.appendChild(el('div', { class: 'admin-act' }, [
      el('button', { class: 'btn btn-outline', text: '◀', 'aria-label': '上一週', onclick: () => { weekOf = addDays(weekOf, -7); render(); } }),
      el('b', { text: md(days[0]) + ' – ' + md(days[6]) }),
      el('button', { class: 'btn btn-outline', text: '▶', 'aria-label': '下一週', onclick: () => { weekOf = addDays(weekOf, 7); render(); } }),
      el('button', { class: 'btn btn-ghost', text: '匯出 CSV', onclick: () => exportCsv(list, '工作紀錄_' + days[0] + '_' + days[6]) })
    ]));
    body.appendChild(kpis(stats(list)));
    // 每天時數
    const mx = Math.max(60, ...days.map((d) => list.filter((e) => e.date === d).reduce((s, e) => s + e.mins, 0)));
    body.appendChild(el('div', { class: 'label', text: '每天' }));
    body.appendChild(el('div', { class: 'hbars' }, days.map((d) => {
      const L = list.filter((e) => e.date === d), s = catSums(L), t = L.reduce((a, e) => a + e.mins, 0);
      const track = el('span', { class: 'hbar-t stack' });
      D.cats.filter((c) => s[c.name]).forEach((c) => { const b = el('span', {}); b.style.width = (s[c.name] / mx * 100) + '%'; b.style.background = c.color; track.appendChild(b); });
      return el('div', { class: 'hbar' }, [el('span', { class: 'hbar-l', text: md(d) }), track, el('span', { class: 'hbar-v', text: hrs(t) + 'h' })]);
    })));
    body.appendChild(el('div', { class: 'label', text: '時間分配' }));
    body.appendChild(catTable(list));
    const plan = el('textarea', { rows: '3', maxlength: '2000', placeholder: '下週計畫（會放進週報）', 'aria-label': '下週計畫', class: 'wl-ta' });
    plan.value = D.plans[weekOf] || '';
    const txt = el('textarea', { rows: '14', maxlength: '8000', 'aria-label': '週報文字', class: 'wl-ta' });
    txt.value = D.plans[weekOf + '#text'] || weekText(weekOf);
    plan.addEventListener('input', () => { D.plans[weekOf] = plan.value; if (!D.plans[weekOf + '#text']) txt.value = weekText(weekOf); save(); });
    txt.addEventListener('input', () => { D.plans[weekOf + '#text'] = txt.value; save(); });
    body.appendChild(el('div', { class: 'label', text: '下週計畫' }));
    body.appendChild(plan);
    body.appendChild(el('div', { class: 'label', text: '週報文字（可以直接改，複製貼到 LINE 或 Email）' }));
    body.appendChild(txt);
    body.appendChild(el('div', { class: 'mact' }, [
      el('button', { class: 'btn btn-ghost', text: '重新產生', onclick: () => { delete D.plans[weekOf + '#text']; txt.value = weekText(weekOf); save(); } }),
      el('button', { class: 'btn btn-primary', text: '複製週報', onclick: () => copy(txt.value) })
    ]));
  }

  /* ---------- 月統計 ---------- */
  function monthTab(body) {
    const el = X().el;
    const [y, m] = monthOf.split('-').map(Number);
    const list = D.entries.filter((e) => e.date.slice(0, 7) === monthOf);
    const shift = (n) => { const d = new Date(y, m - 1 + n, 1); monthOf = d.getFullYear() + '-' + pad(d.getMonth() + 1); render(); };
    body.appendChild(el('div', { class: 'admin-act' }, [
      el('button', { class: 'btn btn-outline', text: '◀', 'aria-label': '上個月', onclick: () => shift(-1) }),
      el('b', { text: y + ' 年 ' + m + ' 月' }),
      el('button', { class: 'btn btn-outline', text: '▶', 'aria-label': '下個月', onclick: () => shift(1) }),
      el('button', { class: 'btn btn-ghost', text: '匯出 CSV', onclick: () => exportCsv(list, '工作紀錄_' + monthOf) })
    ]));
    body.appendChild(kpis(stats(list)));
    body.appendChild(el('div', { class: 'label', text: '時間分配' }));
    body.appendChild(catTable(list));
    const w = {};
    list.filter((e) => e.who).forEach((e) => { const k = e.who.trim(); w[k] = w[k] || { m: 0, n: 0 }; w[k].m += e.mins; w[k].n++; });
    const top = Object.keys(w).sort((a, b) => w[b].m - w[a].m).slice(0, 12);
    body.appendChild(el('div', { class: 'label', text: '花最多時間的對象' }));
    if (!top.length) body.appendChild(el('p', { class: 'muted small', text: '沒有資料' }));
    top.forEach((k) => body.appendChild(el('div', { class: 'row' }, [el('span', { text: k }), el('span', { class: 'row-r', text: hrs(w[k].m) + 'h｜' + w[k].n + ' 筆' })])));
  }

  function exportCsv(list, name) {
    const esc = (s) => { s = String(s == null ? '' : s); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const head = ['日期', '星期', '類別', '對象', '內容', '分鐘', '結果', '金額', '跟進日', '已完成'];
    const rows = list.slice().sort((a, b) => a.date.localeCompare(b.date) || a.ts - b.ts).map((e) => [e.date, WD[parse(e.date).getDay()], e.cat, e.who, e.note, e.mins, resLabel(e.res), e.amt || '', e.follow || '', e.res === 'follow' ? (e.done ? '是' : '否') : '']);
    const csv = '\ufeff' + [head].concat(rows).map((r) => r.map(esc).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = name + '.csv'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /* ---------- 待跟進 ---------- */
  function followTab(body) {
    const el = X().el;
    const t = today();
    const L = D.entries.filter((e) => e.res === 'follow');
    const open = L.filter((e) => !e.done).sort((a, b) => (a.follow || '9').localeCompare(b.follow || '9'));
    const done = L.filter((e) => e.done).sort((a, b) => (b.doneDate || '').localeCompare(a.doneDate || '')).slice(0, 30);
    body.appendChild(el('p', { class: 'muted small', text: '新增紀錄時結果選「跟進」就會出現在這裡。「加到 Google 日曆」會開新分頁讓你按儲存，手機就會提醒。' }));
    if (!open.length) body.appendChild(el('p', { class: 'muted small', text: '沒有待跟進的事項 👍' }));
    open.forEach((e) => {
      const f = e.follow || addDays(e.date, 3), late = f < t;
      const cb = el('input', { type: 'checkbox', 'aria-label': '完成' }); cb.addEventListener('change', () => { cb.checked = false; doneForm(e); });
      const dIn = el('input', { type: 'date', 'aria-label': '改跟進日期', class: 'mini-in' }); dIn.value = f;
      dIn.addEventListener('change', () => { if (dIn.value) { e.follow = dIn.value; save(); render(); } });
      body.appendChild(el('div', { class: 'erow' + (late ? ' late' : '') }, [
        cb,
        el('div', { class: 'er-main' }, [
          el('div', {}, [e.who ? el('b', { text: e.who }) : null, (e.who ? '　' : '') + (e.note || '')]),
          el('div', { class: 'muted small', text: e.cat + '｜' + md(e.date) + ' 記錄' + ((e.hist || []).length ? '｜已跟進 ' + e.hist.length + ' 次' : '') }),
          (e.hist || []).length ? el('div', { class: 'muted small', text: e.hist.map((h) => '↻ ' + mdS(h.d) + (h.n ? '：' + h.n : '')).join('　') }) : null
        ]),
        late ? tag('逾期 ' + Math.round((parse(t) - parse(f)) / 864e5) + ' 天', 'bad') : f === t ? tag('今天', 'warn') : null,
        dIn,
        el('a', { class: 'copy', href: gcalUrl(e), target: '_blank', rel: 'noopener noreferrer', text: '📅 日曆' })
      ]));
    });
    if (done.length) {
      body.appendChild(el('div', { class: 'label', text: '最近完成' }));
      done.forEach((e) => body.appendChild(el('div', { class: 'erow done' }, [
        el('div', { class: 'er-main' }, [el('div', {}, [e.who ? el('b', { text: e.who }) : null, (e.who ? '　' : '') + (e.note || '')]),
          el('div', { class: 'muted small', text: '✓ ' + (e.doneDate ? mdS(e.doneDate) : '') + ' 完成' + (e.doneNote ? '：' + e.doneNote : '') })]),
        el('button', { class: 'copy', text: '取消完成', onclick: () => {
          const dd = e.doneDate;
          e.done = false; delete e.doneDate; delete e.doneNote;
          const i = D.entries.findIndex((x) => x.from === e.id && (!dd || x.date === dd) && /^完成：/.test(x.note || ''));
          if (i >= 0 && window.confirm('一起刪掉當時記的「完成」工作紀錄？')) D.entries.splice(i, 1);
          save(); render();
        } })
      ])));
    }
  }

  /* ---------- 交際費 ---------- */
  function expTab(body) {
    const el = X().el;
    const ed = XF.editId ? D.exp.find((x) => x.id === XF.editId) : null;
    body.appendChild(el('div', { class: 'label', text: ed ? '修改交際費' : '登記交際費發票' }));
    body.appendChild(el('p', { class: 'muted small', text: '拿到發票就記：金額、發票號碼、跟誰、為了什麼。月底照下面的明細填紙本零用金單。' }));
    const dIn = el('input', { type: 'date', id: 'xe-date' }); dIn.value = ed ? ed.date : today();
    const amt = el('input', { type: 'number', min: '0', id: 'xe-amt', inputmode: 'numeric' }); amt.value = ed ? ed.amt : '';
    const inv = el('input', { id: 'xe-inv', maxlength: '14', placeholder: 'AB-12345678', autocapitalize: 'characters' }); inv.value = ed ? ed.inv || '' : '';
    const shop = el('input', { id: 'xe-shop', maxlength: '40' }); shop.value = ed ? ed.shop || '' : '';
    const who = el('input', { id: 'xe-who', maxlength: '60' }); who.value = ed ? ed.who || '' : '';
    const ppl = el('input', { type: 'number', min: '1', id: 'xe-ppl' }); ppl.value = ed && ed.ppl ? ed.ppl : '';
    const note = el('input', { id: 'xe-note', maxlength: '200', placeholder: '例如：GLXD+ 案子餐敘' }); note.value = ed ? ed.note || '' : '';
    const tax = el('input', { type: 'checkbox', id: 'xe-tax' }); tax.checked = ed ? !!ed.tax : true;
    const logCb = el('input', { type: 'checkbox', id: 'xe-log' }); logCb.checked = false;
    const warn = el('p', { class: 'warn small', role: 'status' });
    const check = () => {
      const n = invNorm(inv.value), w = [];
      if (n && !/^[A-Z]{2}\d{8}$/.test(n)) w.push('發票號碼應該是 2 個英文字＋8 個數字');
      if (n && D.exp.some((e) => e.inv === n && e.id !== XF.editId)) w.push('這張發票已經登記過');
      warn.textContent = w.join('　');
    };
    inv.addEventListener('input', check);
    if (!ed) XF.cat = XF.cat || 'meal';
    const cats = el('div', { class: 'chips' }, EXP_CATS.map((c) => el('button', { class: 'chip' + ((ed ? ed.cat : XF.cat) === c[0] ? ' on' : ''), text: c[1], onclick: () => { if (ed) ed.cat = c[0]; XF.cat = c[0]; cats.querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', b.textContent === c[1])); } })));
    body.appendChild(el('div', { class: 'grid2' }, [field('日期', dIn), field('金額（含稅）*', amt), field('發票號碼', inv), field('店家', shop), field('對象（客戶）', who), field('人數', ppl)]));
    body.appendChild(cats);
    body.appendChild(field('事由', note));
    body.appendChild(el('label', { class: 'ck', for: 'xe-tax' }, [tax, '發票有打公司統編']));
    if (!ed) body.appendChild(el('label', { class: 'ck', for: 'xe-log' }, [logCb, '同時記一筆工作紀錄（客戶聯繫 1 小時）']));
    body.appendChild(warn);
    body.appendChild(el('div', { class: 'mact' }, [
      ed ? el('button', { class: 'btn btn-ghost', text: '取消', onclick: () => { XF.editId = null; render(); } }) : null,
      el('button', { class: 'btn btn-primary', text: ed ? '儲存修改' : '＋ 加入', onclick: () => {
        const a = Math.round(+amt.value || 0), n = invNorm(inv.value);
        if (!a) { X().toast('請填金額'); amt.focus(); return; }
        if (n && D.exp.some((e) => e.inv === n && e.id !== XF.editId) && !window.confirm('這個發票號碼已經登記過，確定還要再加一筆？')) return;
        const rec = { date: dIn.value || today(), amt: a, inv: n, shop: shop.value.trim(), cat: XF.cat || 'meal', who: who.value.trim(), note: note.value.trim(), ppl: +ppl.value || null, tax: tax.checked };
        if (ed) { Object.assign(ed, rec); X().toast('已修改'); }
        else {
          const x = Object.assign({ id: uid(), status: 'todo', ts: Date.now() }, rec);
          if (logCb.checked) {
            const cat = (D.cats.find((c) => c.name === '客戶聯繫／拜訪') || D.cats[0]).name;
            const en = { id: uid(), ts: Date.now(), date: x.date, cat: cat, who: x.who, note: '交際：' + (x.note || (EXP_CATS.find((c) => c[0] === x.cat) || EXP_CATS[3])[1]), mins: 60, res: '', amt: 0, follow: '', done: false };
            D.entries.push(en); x.entryId = en.id;
          }
          D.exp.push(x); X().toast('已加入 ' + money(a));
        }
        expMonth = rec.date.slice(0, 7); XF.editId = null; save(); render();
      } })
    ]));
    // 當月
    const [y, m] = expMonth.split('-').map(Number);
    const L = D.exp.filter((e) => e.date.slice(0, 7) === expMonth).sort((a, b) => a.date.localeCompare(b.date) || a.ts - b.ts);
    const shift = (n) => { const d = new Date(y, m - 1 + n, 1); expMonth = d.getFullYear() + '-' + pad(d.getMonth() + 1); render(); };
    body.appendChild(el('div', { class: 'admin-act' }, [
      el('button', { class: 'btn btn-outline', text: '◀', 'aria-label': '上個月', onclick: () => shift(-1) }),
      el('b', { text: y + ' 年 ' + m + ' 月' }),
      el('button', { class: 'btn btn-outline', text: '▶', 'aria-label': '下個月', onclick: () => shift(1) })
    ]));
    const sum = (f) => L.filter(f).reduce((a, e) => a + e.amt, 0), cnt = (f) => L.filter(f).length;
    const k = (v, l) => el('div', { class: 'stat' }, [el('b', { text: v }), el('span', { class: 'muted small', text: l })]);
    body.appendChild(el('div', { class: 'stats' }, [k(money(sum(() => 1)) || 'NT$ 0', '本月合計 ' + L.length + ' 張')].concat(['todo', 'applied', 'paid'].map((s) => k(money(sum((e) => e.status === s)) || 'NT$ 0', EXP_ST[s][0] + ' ' + cnt((e) => e.status === s) + ' 張')))));
    body.appendChild(el('p', { class: 'muted small', text: '流程：未申請 → 填紙本零用金單後標「已申請」→ 拿到錢標「已撥款」' }));
    if (!L.length) body.appendChild(el('p', { class: 'muted small', text: '這個月還沒有交際費' }));
    const invCount = {};
    D.exp.forEach((e) => { if (e.inv) invCount[e.inv] = (invCount[e.inv] || 0) + 1; });
    L.forEach((e) => {
      const st = el('select', { 'aria-label': '狀態', class: 'mini-in' }, Object.keys(EXP_ST).map((s) => el('option', { value: s, text: EXP_ST[s][0] })));
      st.value = e.status || 'todo';
      st.addEventListener('change', () => { e.status = st.value; save(); render(); });
      body.appendChild(el('div', { class: 'erow' }, [
        el('div', { class: 'er-main' }, [
          el('div', {}, [el('b', { text: money(e.amt) }), '　' + mdS(e.date) + '　' + (e.shop || '') + (e.who ? '｜' + e.who : '') + (e.ppl ? '｜' + e.ppl + ' 人' : '')]),
          el('div', { class: 'muted small' }, [(e.inv ? invShow(e.inv) : '（無發票號碼）') + '｜' + (EXP_CATS.find((c) => c[0] === e.cat) || EXP_CATS[3])[1] + (e.note ? '｜' + e.note : ''),
            e.inv && invCount[e.inv] > 1 ? tag('重複', 'bad') : null, e.tax === false ? tag('沒統編', 'warn') : null])
        ]),
        st,
        el('button', { class: 'copy', text: '改', onclick: () => { XF.editId = e.id; XF.cat = e.cat; render(); window.scrollTo(0, 0); } }),
        el('button', { class: 'copy', text: '刪', onclick: () => { if (!window.confirm('刪除這筆交際費？')) return; D.exp.splice(D.exp.indexOf(e), 1); save(); render(); } })
      ]));
    });
    const todo = L.filter((e) => e.status === 'todo'), applied = L.filter((e) => e.status === 'applied');
    body.appendChild(el('div', { class: 'admin-act' }, [
      el('button', { class: 'btn btn-outline', text: '複製未申請明細', onclick: () => {
        if (!todo.length) { X().toast('這個月沒有未申請的發票'); return; }
        copy(['【交際費】' + y + ' 年 ' + m + ' 月　' + (D.name || '')].concat(todo.map((e, i) => (i + 1) + '. ' + mdS(e.date) + '　' + (e.inv ? invShow(e.inv) : '（無發票號碼）') + '　' + (e.shop || '') + '　' + money(e.amt) + '　' + [e.who, e.note].filter(Boolean).join('／') + (e.ppl ? '（' + e.ppl + ' 人）' : '')))
          .concat(['共 ' + todo.length + ' 張，合計 ' + money(todo.reduce((a, e) => a + e.amt, 0))]).join('\n'));
      } }),
      el('button', { class: 'btn btn-outline', text: '未申請 → 已申請', onclick: () => { if (!todo.length) return X().toast('沒有未申請的'); if (!window.confirm('把本月 ' + todo.length + ' 張未申請的標成「已申請」？')) return; todo.forEach((e) => { e.status = 'applied'; }); save(); render(); } }),
      el('button', { class: 'btn btn-outline', text: '已申請 → 已撥款', onclick: () => { if (!applied.length) return X().toast('沒有已申請的'); if (!window.confirm('把本月 ' + applied.length + ' 張已申請的標成「已撥款」？')) return; applied.forEach((e) => { e.status = 'paid'; }); save(); render(); } })
    ]));
  }

  /* ---------- 設定 ---------- */
  function setTab(body) {
    const el = X().el;
    const name = el('input', { id: 'ws-name', maxlength: '30' }); name.value = D.name || '';
    const hours = el('input', { id: 'ws-hours', type: 'number', min: '1', max: '16', step: '0.5' }); hours.value = D.hours || 8;
    name.addEventListener('change', () => { D.name = name.value.trim(); save(); });
    hours.addEventListener('change', () => { D.hours = Math.min(16, Math.max(1, +hours.value || 8)); save(); });
    body.appendChild(el('div', { class: 'grid2' }, [field('我的名字（週報標題用）', name), field('每天工時（小時）', hours)]));
    body.appendChild(el('div', { class: 'label', text: '類別' }));
    D.cats.forEach((c, i) => {
      const col = el('input', { type: 'color', 'aria-label': c.name + ' 顏色' }); col.value = c.color;
      col.addEventListener('change', () => { c.color = col.value; save(); });
      const nm = el('input', { maxlength: '20', 'aria-label': '類別名稱' }); nm.value = c.name;
      nm.addEventListener('change', () => {
        const v = nm.value.trim();
        if (!v || D.cats.some((k) => k !== c && k.name === v)) { nm.value = c.name; X().toast('名稱不能空白或重複'); return; }
        D.entries.forEach((e) => { if (e.cat === c.name) e.cat = v; });
        if (F.cat === c.name) F.cat = v;
        c.name = v; save();
      });
      body.appendChild(el('div', { class: 'catrow' }, [col, nm,
        el('button', { class: 'mini', text: '↑', 'aria-label': '上移', disabled: i === 0, onclick: () => { D.cats.splice(i - 1, 0, D.cats.splice(i, 1)[0]); save(); render(); } }),
        el('button', { class: 'mini', text: '↓', 'aria-label': '下移', disabled: i === D.cats.length - 1, onclick: () => { D.cats.splice(i + 1, 0, D.cats.splice(i, 1)[0]); save(); render(); } }),
        el('button', { class: 'mini', text: '✕', 'aria-label': '刪除類別', onclick: () => {
          if (D.cats.length <= 1) return;
          const n = D.entries.filter((e) => e.cat === c.name).length;
          if (n && !window.confirm('「' + c.name + '」有 ' + n + ' 筆紀錄，刪除後會改成「其他」。確定？')) return;
          if (!D.cats.some((k) => k.name === '其他' && k !== c)) D.cats.push({ name: '其他', color: '#85837d' });
          D.entries.forEach((e) => { if (e.cat === c.name) e.cat = '其他'; });
          D.cats.splice(D.cats.indexOf(c), 1); if (F.cat === c.name) F.cat = D.cats[0].name; save(); render();
        } })]));
    });
    const nc = el('input', { maxlength: '20', placeholder: '新類別', 'aria-label': '新類別名稱' });
    body.appendChild(el('div', { class: 'catrow' }, [nc, el('button', { class: 'btn btn-outline', text: '＋ 新增類別', onclick: () => {
      const v = nc.value.trim(); if (!v || D.cats.some((c) => c.name === v)) return;
      D.cats.push({ name: v, color: PALETTE[D.cats.length % PALETTE.length] }); save(); render();
    } })]));
    body.appendChild(el('div', { class: 'label', text: '搬家與備份' }));
    body.appendChild(el('p', { class: 'muted small', text: '離線版「每日工作紀錄」→ 設定 →「匯出備份」得到的 .json，可以在這裡匯入。匯入會取代總入口裡現在的工作紀錄。' }));
    const fin = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
    fin.addEventListener('change', async () => {
      const f = fin.files && fin.files[0]; fin.value = ''; if (!f) return;
      try {
        const d = JSON.parse(await f.text());
        if (!Array.isArray(d.entries)) throw new Error('x');
        if (!window.confirm('匯入 ' + d.entries.length + ' 筆工作紀錄、' + ((d.exp || []).length) + ' 筆交際費，會取代目前的資料。確定？')) return;
        D = fix({ cats: d.cats, entries: d.entries, exp: d.exp, plans: d.plans, hours: d.hours, name: d.name || D.name });
        save(); render(); X().toast('已匯入');
      } catch (e) { X().toast('檔案格式不對'); }
    });
    body.appendChild(fin);
    body.appendChild(el('div', { class: 'admin-act' }, [
      el('button', { class: 'btn btn-outline', text: '匯入離線版備份', onclick: () => fin.click() }),
      el('button', { class: 'btn btn-outline', text: '匯出備份（JSON）', onclick: () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(D, null, 1)], { type: 'application/json' }));
        a.download = '工作紀錄備份_' + today() + '.json'; document.body.appendChild(a); a.click(); a.remove();
      } }),
      el('button', { class: 'btn btn-outline', text: '匯出全部 CSV', onclick: () => exportCsv(D.entries, '工作紀錄_全部_' + today()) })
    ]));
    body.appendChild(el('p', { class: 'muted small', text: '資料只有你自己看得到（用你的 Google 帳號區分），存在公司的總入口試算表裡。' }));
  }

  /* ---------- 共用 ---------- */
  function field(label, input) { return X().el('div', { class: 'field' }, [X().el('label', { text: label }), input]); }
  function modal(title, kids) {
    const el = X().el;
    closeModal();
    const m = el('div', { id: 'wl-modal', class: 'drawer-bg', onclick: (e) => { if (e.target.id === 'wl-modal') closeModal(); } }, [
      el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [
        el('div', { class: 'drawer-head' }, [el('h2', { text: title }), el('button', { class: 'icon-btn', 'aria-label': '關閉', text: '✕', onclick: closeModal })])
      ].concat(kids))
    ]);
    document.body.appendChild(m);
    const f = m.querySelector('input:not([type=checkbox])'); if (f) f.focus();
  }
  function closeModal() { const m = document.getElementById('wl-modal'); if (m) m.remove(); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  window.GDWorklog = { open: open, close() { closeModal(); if (S) S.flush(); } };
})();
