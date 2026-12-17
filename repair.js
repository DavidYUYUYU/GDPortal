/* GD 業務總入口 — 維修追蹤頁面 v0.8.0
 * 合併「客戶維修紀錄」（我的維修單）＋「維修部追蹤」（讀維修部表單）。
 * 所有文字用 textContent；資料只放記憶體，不寫進瀏覽器儲存。
 */
(function () {
  'use strict';
  const X = () => window.GDX;
  let box = null, Rd = null, tab = 'mine';
  let q = '', showClosed = false, dFilter = '需要注意', dSales = '', dq = '', sRange = 12, mq = '', mOnly = true;

  const ST = ['待收件', '已收件', '檢測中', '待客戶確認報價', '維修中', '送原廠', '修好待取件／寄回', '已結案', '退回不修'];
  const ST_CLS = { 待收件: 'warn', 已收件: 'muted', 檢測中: 'info', 待客戶確認報價: 'busy', 維修中: 'info', 送原廠: 'info', '修好待取件／寄回': 'ok', 已結案: 'ok', 退回不修: 'bad' };
  const OWN_CLS = { 'PM／採購': 'bad', 原廠: 'info', '業務／客戶': 'busy', 'PM／會計': 'warn', 維修部: 'info' };
  const OPEN = (s) => s !== '已結案' && s !== '退回不修';
  const HOW = ['尚未決定', '公司維修', '送原廠', '換新品'];
  const WAR = ['保固內', '保固外', '不確定'];
  const VIA = ['客戶親送', '寄送', '經銷商轉送', '業務收回'];
  const AGREE = ['', '待回覆', '同意維修', '不修'];
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => (Rd && Rd.today) || ymd(new Date());
  const days = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
  const md = (s) => (s ? s.slice(5).replace('-', '/') : '—');
  const money = (n) => (n ? 'NT$ ' + Math.round(n).toLocaleString('en-US') : '');
  const ageOf = (t) => (t.status === '待收件' || !t.recv ? 0 : days(t.recv, OPEN(t.status) ? today() : (t.closed || today())));
  const tag = (txt, cls) => X().el('span', { class: 'stag ' + (cls || ''), text: txt });
  const nameOf = (email) => { const u = (Rd.users || []).find((x) => x.email === email); return u ? (u.name || u.email) : email; };
  const deptByNo = (no) => (no ? Rd.dept.records.find((r) => r.no === no) : null);
  const myByDept = (no) => Rd.tickets.find((t) => t.deptNo === no && t.email === Rd.me) || Rd.tickets.find((t) => t.deptNo === no);

  /* ---------- 載入 ---------- */

  async function load(action) {
    const el = X().el;
    box.textContent = '';
    box.appendChild(header());
    box.appendChild(el('p', { class: 'muted', text: '載入中（第一次會讀維修部表單，約 5～10 秒）…' }));
    try { Rd = await X().api(action || 'repair.list'); } catch (e) {
      box.textContent = ''; box.appendChild(header());
      box.appendChild(el('p', { class: 'warn', text: '載入失敗：' + e.message })); return;
    }
    render();
  }

  function header() {
    const el = X().el;
    return el('div', { class: 'sv-head' }, [
      el('button', { class: 'btn btn-outline', text: '← 首頁', onclick: () => { location.hash = ''; } }),
      el('h1', { text: '維修追蹤' }),
      el('button', { class: 'btn btn-ghost', text: '重新整理', onclick: () => load(Rd && Rd.mgr ? 'repair.refresh' : 'repair.list') })
    ]);
  }

  function render() {
    const el = X().el;
    closeModal();
    box.textContent = '';
    box.appendChild(header());
    const open = Rd.tickets.filter((t) => OPEN(t.status));
    const flagged = Rd.dept.records.filter(flagOf);
    const tabs = [['mine', Rd.mgr ? '維修單' : '我的維修單', open.length], ['dept', '維修部進度', flagged.length], ['stats', '統計分析', 0]];
    if (Rd.mgr) tabs.push(['map', '客戶對應業務', (Rd.custs || []).filter((c) => !c.sales).length]);
    box.appendChild(el('div', { class: 'seg sv-tabs', role: 'tablist' }, tabs.map((t) =>
      el('button', { class: tab === t[0] ? 'on' : '', role: 'tab', 'aria-selected': String(tab === t[0]), onclick: () => { tab = t[0]; render(); } },
        [t[1] + (t[2] ? '（' + t[2] + '）' : '')]))));
    const body = el('div', { class: 'panel sv-body' });
    box.appendChild(body);
    if (tab === 'mine') mineTab(body);
    if (tab === 'dept') deptTab(body);
    if (tab === 'stats') statsTab(body);
    if (tab === 'map' && Rd.mgr) mapTab(body);
  }

  const flagOf = (r) => !r.closed && ((r.stale || 0) >= Rd.rules.stale || (r.age || 0) >= Rd.rules.warn);
  const stat = (v, label, cls) => X().el('div', { class: 'stat' + (cls && v ? ' ' + cls : '') }, [X().el('b', { text: String(v) }), X().el('span', { class: 'muted small', text: label })]);

  /* ---------- 我的維修單 ---------- */

  function mineTab(body) {
    const el = X().el;
    const open = Rd.tickets.filter((t) => OPEN(t.status));
    const late = open.filter((t) => ageOf(t) > Rd.rules.warn);
    body.appendChild(el('div', { class: 'stats' }, [
      stat(open.length, '處理中'),
      stat(late.length, '超過 ' + Rd.rules.warn + ' 天', 'bad'),
      stat(open.filter((t) => t.status === '待客戶確認報價').length, '等客戶回覆報價', 'hi'),
      stat(open.filter((t) => t.status === '修好待取件／寄回').length, '修好待取件'),
      stat(open.filter((t) => t.status === '待收件').length, '待收件')
    ]));
    const input = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋客戶、型號、序號、單號、故障…', 'aria-label': '搜尋維修單', maxlength: '60', value: q, autocomplete: 'off' });
    const cb = el('input', { type: 'checkbox', id: 'rp-closed' }); cb.checked = showClosed;
    body.appendChild(el('div', { class: 'admin-act' }, [
      el('button', { class: 'btn btn-primary', text: '＋ 新增維修單', onclick: () => ticketForm(null) }),
      el('label', { class: 'urgent', for: 'rp-closed' }, [cb, '顯示已結案'])
    ]));
    body.appendChild(input);
    if (Rd.mgr) body.appendChild(el('p', { class: 'muted small', text: '你是管理者，看得到所有人的維修單。' }));
    const list = el('div', { class: 'rows' });
    body.appendChild(list);
    function draw() {
      list.textContent = '';
      let L = Rd.tickets.filter((t) => showClosed || OPEN(t.status));
      const toks = q.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (toks.length) L = X().rank(L, toks, (t) => [[t.no, 2], [t.cust, 2], [t.model, 2], [t.sn, 2], [t.contact, 1], [t.fault, 1], [t.result, 1]], 500).map((x) => x.it);
      else L.sort((a, b) => (a.status === '待收件') - (b.status === '待收件') || (OPEN(b.status) - OPEN(a.status)) || ageOf(b) - ageOf(a));
      if (!L.length) list.appendChild(el('p', { class: 'muted small', text: Rd.tickets.length ? '沒有符合的維修單' : '還沒有維修單，按「＋ 新增維修單」開始' }));
      L.forEach((t) => list.appendChild(ticketCard(t)));
    }
    let tm;
    input.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { q = input.value; draw(); }, 150); });
    cb.addEventListener('change', () => { showClosed = cb.checked; draw(); });
    draw();
  }

  function ticketCard(t) {
    const el = X().el;
    const a = ageOf(t), late = OPEN(t.status) && a > Rd.rules.warn;
    const r = deptByNo(t.deptNo);
    const rep = t.sn ? Rd.tickets.filter((x) => x.no !== t.no && x.sn && X().norm(x.sn) === X().norm(t.sn) && X().norm(x.model) === X().norm(t.model)).length : 0;
    const dline = r ? el('span', { class: 'small' }, [
      r.closed ? tag('維修部已結案', 'ok') : tag('卡在：' + r.blocker, OWN_CLS[r.owner]),
      ' ' + r.no + '｜更新 ' + md(r.last_update) + (!r.closed && r.stale != null ? '｜' + r.stale + ' 天沒動' : ''),
      r.closed && OPEN(t.status) ? el('b', { class: 'warn', text: '　維修部已結案，你這邊還沒結' }) : null
    ]) : t.deptNo ? el('span', { class: 'muted small', text: '維修部 ' + t.deptNo + '（表單裡找不到）' })
      : t.guess ? el('span', { class: 'muted small', text: '可能是維修部 ' + t.guess.no + '，按「處理」對應' }) : null;
    return el('div', { class: 'ocard' + (late ? ' late' : '') }, [
      el('div', { class: 'ocard-top' }, [
        el('b', { text: t.no }), tag(t.status, ST_CLS[t.status]),
        t.status === '待收件' ? el('span', { class: 'small' + (t.eta && t.eta < today() ? ' warn' : ' muted'), text: t.eta ? '預計 ' + md(t.eta) + ' 到' : '東西還沒到' })
          : el('span', { class: 'small' + (late ? ' warn' : ' muted'), text: (OPEN(t.status) ? '第 ' : '共 ') + a + ' 天' }),
        rep ? tag('第 ' + (rep + 1) + ' 次送修', 'warn') : null,
        Rd.mgr && t.email !== Rd.me ? el('span', { class: 'muted small', text: t.owner }) : null
      ]),
      el('div', {}, [el('b', { text: t.cust }), el('span', { class: 'muted small', text: '　' + [t.contact, t.phone].filter(Boolean).join(' · ') })]),
      el('div', { class: 'small' }, [el('b', { text: t.model }), el('span', { class: 'muted', text: '　' + (t.sn ? '序號 ' + t.sn : '無序號') + '｜' + t.war })]),
      el('div', { class: 'muted small', text: '故障：' + t.fault.slice(0, 80) + (t.quote ? '｜報價 ' + money(t.quote) + (t.agree ? '（' + t.agree + '）' : '') : '') }),
      dline,
      el('div', { class: 'cust-act' }, [
        t.status === '待收件' ? el('button', { class: 'copy primary', text: '📦 已收到', onclick: () => arriveForm(t) }) : null,
        el('button', { class: 'copy' + (t.status === '待收件' ? '' : ' primary'), text: '處理', onclick: () => stepForm(t) }),
        el('a', { class: 'copy line', href: lineUrl(t), target: '_blank', rel: 'noopener noreferrer', text: 'LINE 通知客戶' })
      ])
    ]);
  }

  /* ---------- LINE 通知客戶的文字（只帶單號、型號、狀態，不帶電話） ---------- */

  function lineText(t) {
    const hi = (t.contact || t.cust) + ' 您好，';
    const item = t.model + (t.sn ? '（序號 ' + t.sn + '）' : '');
    const end = '\n\n維修單號：' + t.no + '\n' + Rd.sign;
    const s = t.status;
    if (s === '待收件') return hi + '已收到您的 ' + item + ' 送修通知。' + (Rd.addr ? '\n請寄送至：' + Rd.addr : '') + '\n收到後會再通知您檢測結果。' + end;
    if (s === '已收件' || s === '檢測中') return hi + '您的 ' + item + ' 已收到，目前檢測中，有結果會再通知您。' + end;
    if (s === '待客戶確認報價') return hi + '您的 ' + item + ' 檢測完成' + (t.result ? '：' + t.result : '') + '。\n維修費用 ' + (money(t.quote) || '（待報價）') + '，請問是否同意維修？' + end;
    if (s === '維修中') return hi + '您的 ' + item + ' 目前維修中' + (t.due ? '，預計 ' + md(t.due) + ' 完成' : '') + '，完成後會再通知您。' + end;
    if (s === '送原廠') return hi + '您的 ' + item + ' 需要送原廠處理，時間會比較長' + (t.due ? '，預計 ' + md(t.due) + ' 左右' : '') + '，有進度會再通知您。' + end;
    if (s === '修好待取件／寄回') return hi + '您的 ' + item + ' 已處理完成' + (t.result ? '：' + t.result : '') + '，請問要來取件還是寄回給您？' + end;
    if (s === '退回不修') return hi + '您的 ' + item + ' 依您的決定不進行維修，會將原機退回給您。' + end;
    return hi + '您的 ' + item + ' 已處理完成' + (t.result ? '：' + t.result : '') + '，謝謝您。' + end;
  }
  const lineUrl = (t) => 'https://line.me/R/share?text=' + encodeURIComponent(lineText(t));

  /* ---------- 表單小工具 ---------- */

  function field(label, input) { return X().el('div', { class: 'field' }, [X().el('label', { text: label }), input]); }
  function inp(id, val, attrs) { const n = X().el('input', Object.assign({ id: id, maxlength: '120' }, attrs || {})); n.value = val || ''; return n; }
  function area(id, val) { const n = X().el('textarea', { id: id, rows: '2', maxlength: '500' }); n.value = val || ''; return n; }
  function sel(id, list, val, labels) {
    const n = X().el('select', { id: id }, list.map((x, i) => X().el('option', { value: x, text: (labels && labels[i]) || x || '—' })));
    n.value = val || list[0]; return n;
  }
  const v = (id) => { const n = document.getElementById(id); return n ? n.value.trim() : ''; };

  async function send(action, data, msg) {
    try {
      const r = await X().api(action, data);
      X().toast(msg || '已儲存');
      await load();
      return r;
    } catch (e) { X().toast(e.message); return null; }
  }

  /* ---------- 新增／修改維修單 ---------- */

  function ticketForm(t, fromDept) {
    const el = X().el;
    const s = t || fromDept || {};
    const isNew = !t;
    const wait = isNew ? el('input', { type: 'checkbox', id: 'rf-wait' }) : null;
    const recvF = field('收件日', inp('rf-recv', s.recv || today(), { type: 'date' }));
    const etaF = field('預計到貨日', inp('rf-eta', s.eta || '', { type: 'date' }));
    etaF.hidden = !(t && t.status === '待收件');
    recvF.hidden = !!(t && t.status === '待收件');
    if (wait) wait.addEventListener('change', () => {
      recvF.hidden = wait.checked; etaF.hidden = !wait.checked;
      if (wait.checked && !v('rf-eta')) document.getElementById('rf-eta').value = ymd(new Date(Date.now() + 3 * 864e5));
    });
    const buy = inp('rf-buy', s.buy || '', { type: 'date' });
    const war = sel('rf-war', WAR, s.war && WAR.indexOf(s.war) >= 0 ? s.war : /保固內|新品不良/.test(s.war || '') ? '保固內' : /保固外/.test(s.war || '') ? '保固外' : '不確定');
    buy.addEventListener('change', () => {
      if (!buy.value) return;
      const end = new Date(buy.value); end.setMonth(end.getMonth() + Math.round(Rd.years * 12));
      war.value = ymd(end) >= today() ? '保固內' : '保固外';
      X().toast('依保固 ' + Rd.years + ' 年判斷：' + war.value);
    });
    const sn = inp('rf-sn', s.sn || '');
    sn.addEventListener('change', () => {
      const same = Rd.tickets.filter((x) => x !== t && x.sn && X().norm(x.sn) === X().norm(sn.value));
      if (!same.length) return;
      const last = same.sort((a, b) => (b.recv || '').localeCompare(a.recv || ''))[0];
      if (!buy.value && last.buy) { buy.value = last.buy; buy.dispatchEvent(new Event('change')); }
      if (!v('rf-cust')) document.getElementById('rf-cust').value = last.cust;
      X().toast('這台之前送修過 ' + same.length + ' 次（' + same.map((x) => x.no).join('、') + '）');
    });
    modal(isNew ? (fromDept ? '從維修部 ' + fromDept.deptNo + ' 建立維修單' : '新增維修單') : '修改 ' + t.no, [
      el('div', { class: 'grid2' }, [
        field('客戶／公司 *', inp('rf-cust', s.cust)), field('聯絡人', inp('rf-contact', s.contact)),
        field('電話／LINE', inp('rf-phone', s.phone)), field('經銷商（客戶從哪裡買的）', inp('rf-dealer', s.dealer)),
        field('型號 *', inp('rf-model', s.model, { placeholder: '例如 GLXD24+/SM58' })), field('序號', sn),
        field('購買日（發票日）', buy), field('保固', war)
      ]),
      field('故障描述（客戶怎麼說）*', area('rf-fault', s.fault)),
      el('div', { class: 'grid2' }, [
        field('收到的配件', inp('rf-acc', s.acc, { placeholder: '例如 主機、電池、充電座' })),
        field('外觀狀況', inp('rf-look', s.look, { placeholder: '例如 握把刮傷' })),
        field('收件方式', sel('rf-via', VIA, s.via)), field('預計完成日', inp('rf-due', s.due || '', { type: 'date' })),
        recvF, etaF
      ]),
      wait ? el('label', { class: 'urgent', for: 'rf-wait' }, [wait, '東西還沒到，只是先接到通知']) : null,
      el('div', { class: 'mact' }, [
        el('button', { class: 'btn btn-ghost', text: '取消', onclick: closeModal }),
        el('button', { class: 'btn btn-primary', text: isNew ? '建立' : '儲存', onclick: async (e) => {
          const d = { no: t ? t.no : '', cust: v('rf-cust'), contact: v('rf-contact'), phone: v('rf-phone'), dealer: v('rf-dealer'),
            model: v('rf-model'), sn: v('rf-sn'), buy: v('rf-buy'), war: v('rf-war'), fault: v('rf-fault'), acc: v('rf-acc'),
            look: v('rf-look'), via: v('rf-via'), due: v('rf-due'), recv: v('rf-recv'), eta: v('rf-eta'),
            wait: wait ? wait.checked : false, deptNo: fromDept ? fromDept.deptNo : '' };
          if (!d.cust || !d.model || !d.fault) { X().toast('客戶、型號、故障描述要填'); return; }
          e.target.disabled = true;
          const r = await send('repair.save', d, isNew ? '已建立' : '已儲存');
          if (r && r.no && isNew) { const nt = Rd.tickets.find((x) => x.no === r.no); if (nt) stepForm(nt); }
          else e.target.disabled = false;
        } })
      ])
    ], true);
  }

  function arriveForm(t) {
    const el = X().el;
    modal('已收到：' + t.no + '　' + t.model, [
      el('p', { class: 'muted small', text: t.cust + (t.eta ? '　原本預計 ' + md(t.eta) + ' 到' : '') }),
      el('div', { class: 'grid2' }, [field('收件日', inp('ra-date', today(), { type: 'date' })), field('序號（核對機身）', inp('ra-sn', t.sn))]),
      field('實際收到的配件', inp('ra-acc', t.acc)), field('外觀狀況', inp('ra-look', t.look)),
      el('div', { class: 'mact' }, [
        el('button', { class: 'btn btn-ghost', text: '取消', onclick: closeModal }),
        el('button', { class: 'btn btn-primary', text: '確認收件', onclick: (e) => { e.target.disabled = true; send('repair.arrive', { no: t.no, date: v('ra-date'), sn: v('ra-sn'), acc: v('ra-acc'), look: v('ra-look') }, '已收件，開始算處理天數'); } })
      ])
    ]);
  }

  /* ---------- 更新進度 ---------- */

  function stepForm(t) {
    const el = X().el;
    const r = deptByNo(t.deptNo);
    const st = sel('rs-st', ST, t.status);
    const how = sel('rs-how', HOW, t.how || '尚未決定');
    const agree = sel('rs-agree', AGREE, t.agree || '', ['—', '待回覆', '同意維修', '不修']);
    st.addEventListener('change', () => { if (st.value === '送原廠') how.value = '送原廠'; if (st.value === '待客戶確認報價' && !agree.value) agree.value = '待回覆'; });
    const deptIn = inp('rs-dept', t.deptNo, { placeholder: '例如 2026110201', maxlength: '30' });
    const save = async (extra, btn) => {
      if (btn) btn.disabled = true;
      const d = Object.assign({ no: t.no, status: st.value, how: how.value, date: v('rs-date'), quote: v('rs-quote'), agree: agree.value,
        vendorNo: v('rs-vendor'), due: v('rs-due'), deptNo: v('rs-dept'), note: v('rs-note'), result: v('rs-result') }, extra || {});
      const ok = await send('repair.step', d, '已更新');
      if (!ok && btn) btn.disabled = false;
    };
    const kids = [
      el('div', { class: 'ocard-top' }, [tag(t.status, ST_CLS[t.status]), el('span', { class: 'muted small', text: t.status === '待收件' ? '東西還沒到' : '收件 ' + t.recv + '，第 ' + ageOf(t) + ' 天' })]),
      el('div', { class: 'steps' }, ['已收件', '檢測中', '維修中', '修好待取件／寄回'].map((s, i) => {
        const idx = ['已收件', '檢測中', '待客戶確認報價', '維修中', '送原廠', '修好待取件／寄回', '已結案'].indexOf(t.status);
        const pos = [0, 1, 3, 5][i];
        return el('div', { class: 'step' + (idx >= pos || t.status === '已結案' ? ' done' : ''), text: s.replace('／寄回', '') });
      })),
      el('div', { class: 'grid2' }, [
        field('新狀態', st), field('處理方式', how), field('日期', inp('rs-date', today(), { type: 'date' })),
        field('維修報價（保固外）', inp('rs-quote', t.quote == null ? '' : String(t.quote), { type: 'number', min: '0', inputmode: 'numeric' })),
        field('客戶是否同意', agree), field('原廠／維修中心單號', inp('rs-vendor', t.vendorNo)),
        field('預計完成日', inp('rs-due', t.due || '', { type: 'date' })), field('對應的維修部編號', deptIn)
      ]),
      !t.deptNo && t.guess ? el('div', { class: 'admin-act' }, [
        el('span', { class: 'small', text: '可能是維修部 ' + t.guess.no + '（' + t.guess.cust + '，' + t.guess.model + '，' + md(t.guess.recv) + '）' }),
        el('button', { class: 'copy', text: '填入', onclick: () => { deptIn.value = t.guess.no; } })
      ]) : null,
      field('這一步做了什麼（檢測結果、換了什麼零件、寄回單號…）', inp('rs-note', '', { maxlength: '500' })),
      field('最終處理結果（結案時填，會帶進 LINE 通知）', inp('rs-result', t.result, { maxlength: '300' })),
      el('div', { class: 'mact' }, [
        el('button', { class: 'btn btn-ghost', text: '關閉', onclick: closeModal }),
        el('button', { class: 'btn btn-primary', text: '儲存進度', onclick: (e) => save(null, e.target) })
      ])
    ];
    if (r) {
      kids.push(el('div', { class: 'label', text: '維修部表單 ' + r.no }));
      kids.push(el('div', { class: 'ocard-top' }, [
        r.closed ? tag('維修部已結案', 'ok') : tag('卡在：' + r.blocker + '（' + r.owner + '）', OWN_CLS[r.owner]),
        el('span', { class: 'muted small', text: '收件 ' + (r.recv || '—') + '｜第 ' + (r.age == null ? '—' : r.age) + ' 天｜最後更新 ' + (r.last_update || '—') + ' ' + (r.last_by || '') + (r.shipped ? '｜寄出 ' + r.shipped : '') })
      ]));
      if (r.closed && OPEN(t.status)) kids.push(el('button', { class: 'btn btn-primary', text: '維修部已結案 → 我這邊也結案', onclick: (e) =>
        save({ status: '已結案', date: r.shipped || today(), note: '維修部已結案' + (r.shipped ? '，' + r.shipped + ' 寄出' : ''), result: v('rs-result') || r.final || '' }, e.target) }));
      kids.push(timeline((r.log || []).slice().reverse().map((l) => [l.date, l.by, l.note]), '表單沒有處理紀錄'));
      if (r.parts || r.final) kids.push(el('p', { class: 'muted small', text: '更換：' + (r.parts || '—') + '　最終處理：' + (r.final || '—') }));
    }
    kids.push(el('div', { class: 'label', text: '我的處理紀錄' }));
    kids.push(timeline((t.log || []).slice().reverse().map((l) => [l.date + '　' + l.status, l.by, l.note]), '沒有紀錄'));
    kids.push(el('div', { class: 'label', text: '基本資料' }));
    kids.push(el('p', { class: 'small', text: t.cust + '　' + [t.contact, t.phone].filter(Boolean).join(' · ') + (t.dealer ? '　經銷商：' + t.dealer : '') }));
    kids.push(el('p', { class: 'small', text: t.model + '　序號 ' + (t.sn || '—') + '　購買日 ' + (t.buy || '—') + '　' + t.war }));
    kids.push(el('p', { class: 'small', text: '故障：' + t.fault }));
    kids.push(el('p', { class: 'small', text: '配件：' + (t.acc || '—') + '　外觀：' + (t.look || '—') }));
    kids.push(el('div', { class: 'admin-act' }, [
      el('button', { class: 'copy', text: '修改基本資料', onclick: () => ticketForm(t) }),
      el('a', { class: 'copy line', href: lineUrl(t), target: '_blank', rel: 'noopener noreferrer', text: 'LINE 通知客戶' }),
      el('button', { class: 'copy', text: '刪除', onclick: () => { if (confirmDel(t)) send('repair.del', { no: t.no }, '已刪除'); } })
    ]));
    modal(t.no + '　' + t.model, kids, true);
  }
  function confirmDel(t) { return window.prompt('確定刪除 ' + t.no + '？請輸入單號確認', '') === t.no; }

  function timeline(items, empty) {
    const el = X().el;
    if (!items.length) return el('p', { class: 'muted small', text: empty });
    return el('div', { class: 'tl' }, items.map((x) => el('div', { class: 'tl-ev' }, [
      el('div', { class: 'small' }, [el('b', { text: x[0] || '—' }), el('span', { class: 'muted', text: x[1] ? '　' + x[1] : '' })]),
      el('div', { class: 'small', text: x[2] })
    ])));
  }

  /* ---------- 維修部進度 ---------- */

  function deptTab(body) {
    const el = X().el;
    const D = Rd.dept;
    if (D.error) { body.appendChild(el('p', { class: 'warn', text: D.error })); if (!D.records.length) return; }
    const recs = D.records;
    const open = recs.filter((r) => !r.closed), fl = open.filter(flagOf);
    body.appendChild(el('p', { class: 'muted small', text: '資料更新：' + (D.at || '—') + (Rd.mgr ? '｜' + D.title + '｜共 ' + D.total + ' 張' : '｜只顯示對應到你的客戶') + '（表單一改，重新整理就會讀到）' }));
    body.appendChild(el('div', { class: 'stats' }, [
      stat(open.length, '處理中'),
      stat(fl.length, '逾時或停滯', 'bad'),
      stat(open.filter((r) => (r.age || 0) >= Rd.rules.escalate).length, '超過 ' + Rd.rules.escalate + ' 天', 'bad'),
      stat(open.filter((r) => /PM/.test(r.owner || '')).length, '卡在 PM（等料／付款）', 'hi')
    ]));
    body.appendChild(el('p', { class: 'muted small', text: '逾時＝收件超過 ' + Rd.rules.warn + ' 天；停滯＝' + Rd.rules.stale + ' 天沒更新。點一張看處理紀錄。' }));
    const FIL = ['需要注意', '處理中', '已結案', '換新品', '全部'];
    body.appendChild(el('div', { class: 'chips' }, FIL.map((f) => el('button', { class: 'chip' + (dFilter === f ? ' on' : ''), text: f, onclick: () => { dFilter = f; render(); } }))));
    if (Rd.mgr) {
      const opts = [''].concat((Rd.users || []).map((u) => u.email)).concat(['__none']);
      const s = sel('rd-sales', opts, dSales, ['全部業務'].concat((Rd.users || []).map((u) => u.name || u.email)).concat(['未指定業務']));
      s.addEventListener('change', () => { dSales = s.value; draw(); });
      body.appendChild(field('業務', s));
    }
    const input = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋單號、客戶、型號、序號、處理內容…', 'aria-label': '搜尋維修部單', maxlength: '60', value: dq, autocomplete: 'off' });
    body.appendChild(input);
    const list = el('div', { class: 'rows' });
    body.appendChild(list);
    function draw() {
      list.textContent = '';
      let L = recs.filter((r) => dFilter === '全部' ? true : dFilter === '需要注意' ? flagOf(r) : dFilter === '處理中' ? !r.closed : dFilter === '已結案' ? r.closed : r.renew);
      if (Rd.mgr && dSales) L = L.filter((r) => (dSales === '__none' ? !r.sales : r.sales === dSales));
      const toks = dq.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (toks.length) L = X().rank(L, toks, (r) => [[r.no, 2], [r.cust, 2], [r.model, 2], [r.sn, 2], [r.reason, 1], [r.latest, 1]], 500).map((x) => x.it);
      else L.sort((a, b) => (a.closed - b.closed) || (b.age || 0) - (a.age || 0));
      if (!L.length) list.appendChild(el('p', { class: 'muted small', text: recs.length ? '沒有符合的單' : (Rd.mgr ? '還沒有資料' : '目前沒有對應到你的客戶的維修部單。請管理者在「客戶對應業務」把你的客戶指給你，或在你的維修單填維修部編號。') }));
      L.slice(0, 300).forEach((r) => list.appendChild(deptCard(r)));
      if (L.length > 300) list.appendChild(el('p', { class: 'muted small', text: '只顯示前 300 張，請用搜尋縮小範圍' }));
    }
    let tm;
    input.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { dq = input.value; draw(); }, 150); });
    draw();
  }

  function deptCard(r) {
    const el = X().el;
    const late = !r.closed && (r.age || 0) >= Rd.rules.warn, st = !r.closed && (r.stale || 0) >= Rd.rules.stale;
    const mine = myByDept(r.no);
    const more = el('div', { hidden: true }, [
      el('p', { class: 'small', text: '送修原因：' + (r.reason || '—') + '　保固：' + (r.war || '—') + (r.buy ? '　購買：' + r.buy : '') }),
      r.parts || r.final ? el('p', { class: 'small', text: '更換：' + (r.parts || '—') + '　最終處理：' + (r.final || '—') }) : null,
      r.ship ? el('p', { class: 'small', text: '寄出：' + r.ship }) : null,
      timeline((r.log || []).slice().reverse().map((l) => [l.date, l.by, l.note]), '沒有處理紀錄')
    ]);
    const main = el('button', { class: 'srow-main', 'aria-expanded': 'false', onclick: () => { more.hidden = !more.hidden; main.setAttribute('aria-expanded', String(!more.hidden)); } }, [
      el('div', { class: 'ocard-top' }, [
        el('b', { text: r.no }),
        r.closed ? tag('已結案', 'ok') : tag(r.blocker, OWN_CLS[r.owner]),
        r.renew ? tag('換新', 'warn') : null,
        el('span', { class: 'small' + (late ? ' warn' : ' muted'), text: (r.closed ? '共 ' : '第 ') + (r.age == null ? '—' : r.age) + ' 天' + (!r.closed && (r.age || 0) >= Rd.rules.escalate ? ' ⚠' : '') })
      ]),
      el('span', {}, [el('b', { text: r.cust }), el('span', { class: 'muted small', text: '　' + r.model + (r.sn ? '　' + r.sn : '') })]),
      el('span', { class: 'small' + (st ? ' warn' : ' muted'), text: '最後更新 ' + md(r.last_update) + (r.last_by ? ' ' + r.last_by : '') + (!r.closed && r.stale != null ? '｜' + r.stale + ' 天沒更新' : '') +
        (Rd.mgr ? '｜業務：' + (r.sales ? nameOf(r.sales) : '未指定') : '') }),
      r.latest ? el('span', { class: 'muted small', text: r.latest.slice(0, 90) }) : null
    ]);
    return el('div', { class: 'ocard' + (late || st ? ' late' : '') }, [
      main, more,
      el('div', { class: 'cust-act' }, [mine
        ? el('button', { class: 'copy', text: '📋 維修單 ' + mine.no, onclick: () => stepForm(mine) })
        : el('button', { class: 'copy', text: '＋ 建立我的維修單', onclick: () => ticketForm(null, {
          deptNo: r.no, cust: r.cust, model: r.model, sn: r.sn, war: r.war, fault: r.reason, recv: r.recv || today() }) })])
    ]);
  }

  /* ---------- 統計分析（只算你看得到的維修部單） ---------- */

  function statsTab(body) {
    const el = X().el;
    const all = Rd.dept.records;
    let from = '';
    if (sRange) { const d = new Date(); d.setMonth(d.getMonth() - sRange + 1, 1); from = ymd(d).slice(0, 7); }
    const L = all.filter((r) => !from || (r.recv || '').slice(0, 7) >= from);
    const rs = sel('rs-range', ['3', '6', '12', '0'], String(sRange), ['最近 3 個月', '最近 6 個月', '最近 12 個月', '全部']);
    rs.addEventListener('change', () => { sRange = Number(rs.value); render(); });
    body.appendChild(el('div', { class: 'admin-act' }, [rs, el('button', { class: 'btn btn-outline', text: '匯出 CSV', onclick: () => exportCsv(L) })]));
    if (!L.length) { body.appendChild(el('p', { class: 'muted small', text: '這段期間沒有資料' })); return; }
    const closed = L.filter((r) => r.closed && r.age != null), ages = closed.map((r) => r.age).sort((a, b) => a - b);
    const avg = ages.length ? Math.round(ages.reduce((a, b) => a + b, 0) / ages.length * 10) / 10 : '—';
    const pct = (n, d) => (d ? Math.round(n / d * 100) + '%' : '—');
    const over = closed.filter((r) => r.age > Rd.rules.warn).length, renew = closed.filter((r) => r.renew).length;
    body.appendChild(el('p', { class: 'muted small', text: L.length + ' 張（處理中 ' + L.filter((r) => !r.closed).length + '、已結案 ' + closed.length + '）' + (Rd.mgr ? '' : '，只算對應到你的客戶') }));
    body.appendChild(el('div', { class: 'stats' }, [
      stat(avg, '平均處理天數（中位數 ' + (ages.length ? ages[Math.floor(ages.length / 2)] : '—') + '）'),
      stat(pct(over, closed.length), '超過 ' + Rd.rules.warn + ' 天才結案'),
      stat(pct(renew, closed.length), '換新品比例'),
      stat(ages.length ? ages[ages.length - 1] : '—', '最長處理天數')
    ]));
    // 每月
    const months = {};
    L.forEach((r) => { const k = (r.recv || '').slice(0, 7) || '不明'; const o = months[k] || (months[k] = { n: 0, c: 0, d: 0, o: 0, rn: 0 }); o.n++; if (r.closed && r.age != null) { o.c++; o.d += r.age; if (r.age > Rd.rules.warn) o.o++; if (r.renew) o.rn++; } });
    body.appendChild(el('div', { class: 'label', text: '每月' }));
    body.appendChild(el('div', { class: 'tbl-wrap' }, [el('table', { class: 'tbl' }, [
      el('thead', {}, [el('tr', {}, ['月份', '收件', '已結案', '平均天數', '超過 ' + Rd.rules.warn + ' 天', '換新'].map((h) => el('th', { text: h })))]),
      el('tbody', {}, Object.keys(months).sort().reverse().map((k) => { const o = months[k]; return el('tr', {}, [k, o.n, o.c, o.c ? Math.round(o.d / o.c * 10) / 10 : '—', o.o, o.rn].map((x) => el('td', { text: String(x) }))); }))
    ])]));
    const cnt = (list, f) => { const m = {}; list.forEach((r) => { const k = f(r); if (k) m[k] = (m[k] || 0) + 1; }); return Object.keys(m).map((k) => [k, m[k]]).sort((a, b) => b[1] - a[1]); };
    const result = (r) => (r.renew ? '換新品' : /退回|不修|取消/.test(r.final) ? '退回／不修' : /原廠/.test(r.final + ' ' + (r.latest || '')) ? '送原廠處理' : '修好寄回');
    bars(body, '處理中卡在誰', cnt(L.filter((r) => !r.closed), (r) => r.owner), (n) => n + ' 張');
    bars(body, '處理結果', cnt(closed, result), (n) => n + ' 張（' + pct(n, closed.length) + '）');
    bars(body, '保固狀態', cnt(L, (r) => r.war || '未填'), (n) => n + ' 張（' + pct(n, L.length) + '）');
    bars(body, '送修最多的型號', cnt(L, (r) => r.model).slice(0, 10), (n) => n + ' 張');
    if (Rd.mgr) bars(body, '各業務', cnt(L, (r) => (r.sales ? nameOf(r.sales) : '未指定業務')), (n) => n + ' 張');
    const sn = {};
    L.forEach((r) => { if (!r.sn || r.sn.length < 3) return; const k = X().norm(r.model) + '|' + X().norm(r.sn); (sn[k] = sn[k] || []).push(r); });
    const rep = Object.keys(sn).map((k) => sn[k]).filter((a) => a.length > 1);
    body.appendChild(el('div', { class: 'label', text: '同一台重複送修' }));
    if (!rep.length) body.appendChild(el('p', { class: 'muted small', text: '沒有' }));
    rep.forEach((a) => body.appendChild(el('div', { class: 'row' }, [el('span', { text: a[0].model + '　' + a[0].sn + '　' + a[0].cust }), el('span', { class: 'row-r', text: a.length + ' 次：' + a.map((r) => r.no).join('、') })])));
  }

  function bars(body, title, rows, fmt) {
    const el = X().el;
    body.appendChild(el('div', { class: 'label', text: title }));
    if (!rows.length) { body.appendChild(el('p', { class: 'muted small', text: '沒有資料' })); return; }
    const mx = Math.max.apply(null, rows.map((r) => r[1]));
    body.appendChild(el('div', { class: 'hbars' }, rows.map((r) => el('div', { class: 'hbar' }, [
      el('span', { class: 'hbar-l', text: r[0] }),
      el('span', { class: 'hbar-t' }, [(() => { const b = el('span', { class: 'hbar-b' }); b.style.width = Math.max(2, r[1] / mx * 100) + '%'; return b; })()]),
      el('span', { class: 'hbar-v', text: fmt(r[1]) })
    ]))));
  }

  function exportCsv(L) {
    const esc = (s) => { s = String(s == null ? '' : s); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const head = ['維修編號', '分頁', '收件日', '客戶', '業務', '型號', '序號', '保固', '送修原因', '狀態', '卡在', '處理天數', '停滯天數', '最後更新', '最後處理人', '更換內容', '最終處理', '寄出', '換新', '最新處理內容'];
    const rows = L.map((r) => [r.no, r.tab, r.recv, r.cust, r.sales ? nameOf(r.sales) : '', r.model, r.sn, r.war, r.reason, r.closed ? '已結案' : '處理中', r.closed ? '' : r.blocker + '（' + r.owner + '）', r.age, r.stale, r.last_update, r.last_by, r.parts, r.final, r.ship, r.renew ? '是' : '', r.latest]);
    const csv = '\ufeff' + [head].concat(rows).map((r) => r.map(esc).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = '維修部分析_' + today() + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /* ---------- 客戶對應業務（管理者） ---------- */

  function mapTab(body) {
    const el = X().el;
    body.appendChild(el('p', { class: 'muted small', text: '維修部表單上的客戶名稱要對到業務，業務才看得到自己客戶的維修進度、收到逾時提醒。未指定的排在最上面。' }));
    const cb = el('input', { type: 'checkbox', id: 'rm-only' }); cb.checked = mOnly;
    const input = el('input', { type: 'search', class: 'sv-q', placeholder: '搜尋客戶', 'aria-label': '搜尋客戶', maxlength: '60', value: mq, autocomplete: 'off' });
    body.appendChild(el('label', { class: 'urgent', for: 'rm-only' }, [cb, '只顯示未指定業務']));
    body.appendChild(input);
    const list = el('div', { class: 'rows' });
    body.appendChild(list);
    const emails = [''].concat((Rd.users || []).map((u) => u.email));
    const labels = ['（未指定）'].concat((Rd.users || []).map((u) => u.name ? u.name + '（' + u.email + '）' : u.email));
    function draw() {
      list.textContent = '';
      let L = (Rd.custs || []).filter((c) => !mOnly || !c.sales);
      const toks = mq.trim().toLowerCase().split(/\s+/).filter(Boolean).map(X().norm).filter(Boolean);
      if (toks.length) L = X().rank(L, toks, (c) => [[c.cust, 2]], 500).map((x) => x.it);
      else L.sort((a, b) => (!!a.sales - !!b.sales) || b.open - a.open || (b.last || '').localeCompare(a.last || ''));
      if (!L.length) list.appendChild(el('p', { class: 'muted small', text: mOnly ? '所有客戶都指定好業務了 👍' : '沒有客戶' }));
      L.slice(0, 300).forEach((c) => {
        const s = sel('', emails, c.sales, labels);
        s.removeAttribute('id');
        s.setAttribute('aria-label', c.cust + ' 的業務');
        s.addEventListener('change', async () => {
          s.disabled = true;
          try { await X().api('repair.map', { cust: c.cust, email: s.value }); c.sales = s.value; Rd.dept.records.forEach((r) => { if ((r.cust || '').trim() === c.cust) r.sales = s.value; }); X().toast('已儲存'); }
          catch (e) { X().toast(e.message); s.value = c.sales; }
          s.disabled = false;
        });
        list.appendChild(el('div', { class: 'lrow' }, [
          el('div', { class: 'lrow-top' }, [el('b', { text: c.cust }), el('span', { class: 'muted small', text: c.n + ' 張｜處理中 ' + c.open + '｜最近 ' + md(c.last) })]),
          s
        ]));
      });
    }
    let tm;
    input.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(() => { mq = input.value; draw(); }, 150); });
    cb.addEventListener('change', () => { mOnly = cb.checked; draw(); });
    draw();
  }

  /* ---------- 對話框 ---------- */

  function modal(title, kids, wide) {
    const el = X().el;
    closeModal();
    const m = el('div', { id: 'rp-modal', class: 'drawer-bg', onclick: (e) => { if (e.target.id === 'rp-modal') closeModal(); } }, [
      el('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, [
        el('div', { class: 'drawer-head' }, [el('h2', { text: title }), el('button', { class: 'icon-btn', 'aria-label': '關閉', text: '✕', onclick: closeModal })])
      ].concat(kids))
    ]);
    document.body.appendChild(m);
    const first = m.querySelector('.modal input, .modal select, .modal textarea');
    if (first) first.focus();
  }
  function closeModal() { const m = document.getElementById('rp-modal'); if (m) m.remove(); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  window.GDRepair = {
    open(container) { box = container; load(); },
    close() { closeModal(); }
  };
})();
