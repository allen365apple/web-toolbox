/*
  最後更新：2026-12-11 02:38（台北時間）
  誰幫忙的：網站小柏
  修改摘要：Taste Skill 版程式第一版：讀 resources.json、即時搜尋、類型與狀態篩選、網址同步、依狀態分組。
*/
(() => {
  'use strict';

  const DATA_URL = '../resources.json';
  // 排序規則（brief 指定）：已安裝在用 → 還沒裝待評估 → 參考用 → 不建議裝；其他狀態排最後
  const STATUS_ORDER = ['已安裝在用', '還沒裝待評估', '參考用', '不建議裝'];
  const SEARCH_FIELDS = ['name', 'summary', 'useFor', 'source', 'note', 'installedAt'];
  const ALL = '';

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const str = (v) => (v == null ? '' : String(v)).trim();
  const norm = (s) => str(s).normalize('NFKC').toLowerCase();
  const fmtNum = (n) => Number(n).toLocaleString('en-US');

  const state = { q: '', type: ALL, status: ALL };
  let items = [];
  let types = [];
  let statuses = [];
  let composing = false;

  const ui = {
    tally: $('tally'), updated: $('updated'), q: $('q'),
    typeChips: $('type-chips'), statusChips: $('status-chips'),
    count: $('count'), list: $('list'), resetTop: $('reset-top'),
  };

  /* ---------- 資料 ---------- */
  function uniqueOrdered(preferred, found) {
    const out = [];
    for (const v of [...preferred, ...found]) {
      const s = str(v);
      if (s && !out.includes(s)) out.push(s);
    }
    return out;
  }

  function prepare(data) {
    if (!data || typeof data !== 'object' || !Array.isArray(data.items)) {
      throw new Error('資料檔裡找不到 items 清單');
    }
    const guide = (data['說明'] && typeof data['說明'] === 'object') ? data['說明'] : {};
    const raw = data.items.filter((it) => it && typeof it === 'object');
    items = raw.map((it, i) => ({
      ...it,
      _i: i,
      _type: str(it.type),
      _status: str(it.status),
      _hay: norm(SEARCH_FIELDS.map((f) => str(it[f])).join('\n')),
    }));
    const foundTypes = items.map((it) => it._type);
    const foundStatus = items.map((it) => it._status);
    // 選項只列真的有資料的值（依「說明」裡的順序，再補上說明沒列到的）
    types = uniqueOrdered(Array.isArray(guide['type 可填']) ? guide['type 可填'] : [], foundTypes)
      .filter((t) => foundTypes.includes(t));
    statuses = uniqueOrdered(STATUS_ORDER, foundStatus).filter((s) => foundStatus.includes(s));
    items.sort((a, b) => rank(a._status) - rank(b._status) || a._i - b._i);
    return data;
  }

  function rank(status) {
    const i = STATUS_ORDER.indexOf(status);
    return i === -1 ? STATUS_ORDER.length : i;
  }

  /* ---------- 篩選 ---------- */
  function matches(it, { q = state.q, type = state.type, status = state.status } = {}) {
    if (type && it._type !== type) return false;
    if (status && it._status !== status) return false;
    if (q) {
      const words = norm(q).split(/\s+/).filter(Boolean);
      if (!words.every((w) => it._hay.includes(w))) return false;
    }
    return true;
  }

  const isFiltered = () => Boolean(state.q.trim() || state.type || state.status);

  /* ---------- 網址同步 ---------- */
  function readUrl() {
    const p = new URLSearchParams(location.search);
    state.q = p.get('q') || '';
    const t = p.get('type') || '';
    const s = p.get('status') || '';
    state.type = types.includes(t) ? t : ALL;
    state.status = statuses.includes(s) ? s : ALL;
  }

  function writeUrl() {
    const p = new URLSearchParams();
    if (state.q.trim()) p.set('q', state.q.trim());
    if (state.type) p.set('type', state.type);
    if (state.status) p.set('status', state.status);
    const qs = p.toString();
    const next = location.pathname + (qs ? '?' + qs : '') + location.hash;
    if (next !== location.pathname + location.search + location.hash) {
      history.replaceState(null, '', next);
    }
  }

  /* ---------- 畫面：頂部統計 ---------- */
  function renderTally(meta) {
    ui.tally.replaceChildren();
    const cell = (label, n, extra) => {
      const d = el('div', 'tally-cell' + (extra ? ' ' + extra : ''));
      d.append(el('dt', null, label), el('dd', null, fmtNum(n)));
      ui.tally.append(d);
    };
    cell('總數', items.length, 'is-total');
    for (const t of types) cell(t, items.filter((it) => it._type === t).length);

    const when = meta && str(meta['最後更新']);
    if (when) {
      ui.updated.textContent = '資料最後更新：' + when;
      ui.updated.hidden = false;
    }
  }

  /* ---------- 畫面：篩選按鈕 ---------- */
  function renderChips(box, key, values) {
    box.replaceChildren();
    const opts = [ALL, ...values];
    for (const v of opts) {
      const n = items.filter((it) => matches(it, { [key]: v })).length;
      const b = el('button', 'chip');
      b.type = 'button';
      b.dataset.key = key;
      b.dataset.value = v;
      const pressed = state[key] === v;
      b.setAttribute('aria-pressed', String(pressed));
      if (n === 0) b.classList.add('is-zero');
      b.append(el('span', 'chip-label', v || '全部'), el('span', 'chip-n', String(n)));
      b.setAttribute('aria-label', (v || '全部') + '，' + n + ' 筆');
      box.append(b);
    }
  }

  /* ---------- 畫面：清單 ---------- */
  function fact(dl, label, value, opts = {}) {
    const v = str(value);
    if (!v) return;
    const row = el('div', 'fact' + (opts.cls ? ' ' + opts.cls : ''));
    const dd = el('dd', opts.mono ? 'mono' : null, v);
    row.append(el('dt', null, label), dd);
    dl.append(row);
  }

  function renderItem(it) {
    const art = el('article', 'item');
    const main = el('div', 'item-main');

    const tags = el('p', 'tags');
    if (it._type) tags.append(el('span', 'tag-type', it._type));
    if (it._status) {
      const s = el('span', 'status', it._status);
      s.dataset.rank = String(rank(it._status));
      tags.append(s);
    }
    main.append(tags);

    main.append(el('h3', 'name', str(it.name) || '（沒有名稱）'));
    if (str(it.summary)) main.append(el('p', 'summary', str(it.summary)));
    art.append(main);

    const dl = el('dl', 'facts');
    fact(dl, '適合用在', it.useFor);
    fact(dl, '裝在哪裡', it.installedAt);
    if (typeof it.stars === 'number' && Number.isFinite(it.stars)) {
      const d = str(it.starsDate);
      fact(dl, 'GitHub 星星', '★ ' + fmtNum(it.stars) + (d ? '（' + d + ' 查）' : ''), { mono: true });
    }
    fact(dl, '加入日期', it.addedAt, { mono: true });
    fact(dl, '來源', it.source);
    fact(dl, '備註', it.note, { cls: 'is-note' });

    const linkRow = el('p', 'link-row');
    const url = str(it.url);
    if (/^https?:\/\//i.test(url)) {
      const a = el('a', 'link url', url);
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      linkRow.append(a);
    } else if (url) {
      linkRow.append(el('span', 'no-url', '網址：' + url));
    } else {
      linkRow.append(el('span', 'no-url', '沒有網址'));
    }
    main.append(linkRow);
    if (dl.childElementCount) art.append(dl);
    return art;
  }

  function renderList() {
    const shown = items.filter((it) => matches(it));
    const frag = document.createDocumentFragment();
    let groupIndex = 0;
    let itemIndex = 0;

    if (items.length === 0) {
      frag.append(notice('資料檔裡還沒有任何項目',
        ['在 resources.json 的 items 裡加一筆，重新整理這頁就會出現。']));
    } else if (shown.length === 0) {
      const box = notice('找不到符合的項目', [describeFilters() + '，沒有符合的資料。換個關鍵字，或放寬篩選看看。']);
      const btn = el('button', 'btn', '清除搜尋與篩選');
      btn.type = 'button';
      btn.addEventListener('click', clearAll);
      box.append(btn);
      frag.append(box);
    } else {
      const groupOrder = [...statuses];
      for (const it of shown) if (!groupOrder.includes(it._status)) groupOrder.push(it._status);
      for (const g of groupOrder) {
        const inGroup = shown.filter((it) => it._status === g);
        if (!inGroup.length) continue;
        const sec = el('section', 'group');
        const hid = 'g-' + groupIndex++;
        sec.setAttribute('aria-labelledby', hid);
        const h = el('h2', 'group-head');
        h.id = hid;
        h.append(el('span', null, g || '（沒有填狀態）'), ' ', el('span', 'n', '（' + inGroup.length + ' 筆）'));
        const ul = el('ul', 'items');
        for (const it of inGroup) {
          const li = el('li', 'item-wrap');
          // 前幾筆在第一屏，不延後畫；後面的交給 content-visibility 省效能
          if (itemIndex++ >= 4) li.classList.add('defer');
          li.append(renderItem(it));
          ul.append(li);
        }
        sec.append(h, ul);
        frag.append(sec);
      }
    }
    ui.list.replaceChildren(frag);

    ui.count.replaceChildren();
    if (items.length === 0) {
      ui.count.textContent = '目前沒有資料';
    } else {
      ui.count.append('顯示 ', el('b', null, String(shown.length)), ' / ' + items.length + ' 筆');
    }
    ui.resetTop.hidden = !isFiltered();
  }

  function describeFilters() {
    const parts = [];
    if (state.q.trim()) parts.push('「' + state.q.trim() + '」');
    if (state.type) parts.push('類型是 ' + state.type);
    if (state.status) parts.push('狀態是 ' + state.status);
    return parts.length ? '搜尋 ' + parts.join('、') : '目前的條件';
  }

  function notice(title, lines, isError) {
    const box = el('div', 'notice' + (isError ? ' is-error' : ''));
    if (isError) box.setAttribute('role', 'alert');
    box.append(el('h2', null, title));
    for (const l of lines) box.append(l instanceof Node ? l : el('p', null, l));
    return box;
  }

  function renderAll() {
    renderChips(ui.typeChips, 'type', types);
    renderChips(ui.statusChips, 'status', statuses);
    renderList();
  }

  function update() {
    writeUrl();
    renderAll();
  }

  function clearAll() {
    state.q = '';
    state.type = ALL;
    state.status = ALL;
    ui.q.value = '';
    update();
    ui.q.focus();
  }

  /* ---------- 事件 ---------- */
  function bind() {
    ui.q.value = state.q;
    // 注音／拼音組字中先不過濾，組完字再過濾，避免畫面閃成「找不到」
    ui.q.addEventListener('compositionstart', () => { composing = true; });
    ui.q.addEventListener('compositionend', () => { composing = false; state.q = ui.q.value; update(); });
    ui.q.addEventListener('input', (e) => {
      if (composing || e.isComposing) return;
      state.q = ui.q.value;
      update();
    });
    ui.q.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && ui.q.value) { e.preventDefault(); ui.q.value = ''; state.q = ''; update(); }
    });

    const onChip = (e) => {
      const b = e.target.closest('button.chip');
      if (!b) return;
      const key = b.dataset.key;
      state[key] = b.dataset.value;
      update();
      // 重畫後把焦點放回同一個按鈕
      const box = key === 'type' ? ui.typeChips : ui.statusChips;
      const same = [...box.querySelectorAll('button.chip')].find((x) => x.dataset.value === state[key]);
      if (same) same.focus();
    };
    ui.typeChips.addEventListener('click', onChip);
    ui.statusChips.addEventListener('click', onChip);
    ui.resetTop.addEventListener('click', clearAll);

    // 按「/」直接跳到搜尋框（正在輸入時不攔）
    document.addEventListener('keydown', (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || (t && t.isContentEditable)) return;
      e.preventDefault();
      ui.q.focus();
    });
  }

  /* ---------- 錯誤 ---------- */
  function showError(err) {
    ui.tally.replaceChildren();
    const d = el('div', 'tally-cell is-total');
    d.append(el('dt', null, '總數'), el('dd', null, '—'));
    ui.tally.append(d);
    ui.count.textContent = '資料讀取失敗';
    ui.typeChips.replaceChildren(el('p', 'hint', '讀到資料後才會出現選項。'));
    ui.statusChips.replaceChildren(el('p', 'hint', '讀到資料後才會出現選項。'));
    ui.q.disabled = true;

    const why = el('p', null, '原因：' + (err && err.message ? err.message : String(err)));
    const tip = el('p', null, '請確認 resources.json 跟這個資料夾放在一起（路徑 ../resources.json），而且是用網址打開這頁，不是直接雙擊 HTML 檔。');
    const box = notice('讀不到資料檔 resources.json', [why, tip], true);
    const retry = el('button', 'btn', '重新讀取');
    retry.type = 'button';
    retry.addEventListener('click', () => location.reload());
    box.append(retry);
    ui.list.replaceChildren(box);
  }

  /* ---------- 開始 ---------- */
  async function start() {
    let data;
    try {
      const res = await fetch(DATA_URL, { cache: 'no-cache' });
      if (!res.ok) throw new Error('伺服器回應 ' + res.status);
      try {
        data = await res.json();
      } catch {
        throw new Error('檔案內容不是正確的 JSON（可能少了逗號或括號）');
      }
      prepare(data);
    } catch (err) {
      showError(err);
      return;
    }
    readUrl();
    renderTally(data._meta);
    bind();
    renderAll();
  }

  start();
})();
