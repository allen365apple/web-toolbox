/* 最後更新：2026-12-11 02:36（台北時間） */
/* 誰幫忙的：網站小柏 */
/* 修改摘要：Hallmark 版第一版，讀 ../resources.json，算數量、搜尋、篩選、排序，並把條件同步到網址。 */
(() => {
  'use strict';

  const DATA_URL = '../resources.json';
  // 預設排序用的狀態順序（brief 指定）；資料裡出現別的狀態就排在最後。
  const STATUS_ORDER = ['已安裝在用', '還沒裝待評估', '參考用', '不建議裝'];
  const SEARCH_FIELDS = ['name', 'summary', 'useFor', 'source', 'note', 'installedAt'];
  const DEFER_FROM = 6;

  const $ = (id) => document.getElementById(id);
  const els = {
    q: $('q'),
    stats: $('stats'),
    updated: $('updated'),
    count: $('count'),
    reset: $('reset'),
    state: $('state'),
    list: $('list'),
    filters: $('filters'),
    type: $('filter-type').querySelector('[data-chips]'),
    status: $('filter-status').querySelector('[data-chips]'),
  };

  const numberFormat = new Intl.NumberFormat('en-US');
  const state = { q: '', type: '', status: '' };
  let rows = [];
  let types = [];
  let statuses = [];
  let loaded = false;

  const text = (value) => (typeof value === 'string' ? value.trim() : '');
  const norm = (value) => String(value ?? '').normalize('NFKC').toLowerCase();

  function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }

  function statusRank(status) {
    const i = STATUS_ORDER.indexOf(status);
    return i === -1 ? STATUS_ORDER.length : i;
  }

  function httpUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
    } catch {
      return '';
    }
  }

  /* ---------- 畫面狀態：讀取中、出錯、空的 ---------- */

  function showState(node) {
    els.state.replaceChildren(...(node ? [node] : []));
  }

  function showLoading() {
    const wrap = el('div');
    wrap.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 4; i += 1) {
      const row = el('div', 'skeleton');
      row.append(el('span'), el('span'), el('span'), el('span'));
      wrap.append(row);
    }
    showState(wrap);
    els.count.textContent = '資料讀取中';
  }

  function showError(reason) {
    const box = el('div', 'state state--error');
    box.setAttribute('role', 'alert');
    box.append(
      el('h3', '', '資料讀不到'),
      el('p', '', '沒辦法讀取資料檔 resources.json，所以清單出不來。可能是網路斷了，或是資料檔的格式寫壞了。'),
    );
    if (reason) box.append(el('p', 'facts__sub', `詳細原因：${reason}`));
    const retry = el('button', 'btn btn--primary', '再讀一次');
    retry.type = 'button';
    retry.addEventListener('click', load);
    box.append(retry);
    showState(box);
    els.list.replaceChildren();
    els.count.textContent = '資料讀取失敗';
    els.filters.hidden = true;
    els.stats.hidden = true;
    els.updated.hidden = true;
    els.reset.hidden = true;
  }

  function showNoItems() {
    const box = el('div', 'state');
    box.append(
      el('h3', '', '資料檔裡還沒有任何項目'),
      el('p', '', '在 resources.json 的 items 裡加一筆，這裡就會自動出現。'),
    );
    const link = el('a', 'textlink', '打開原始資料');
    link.href = DATA_URL;
    box.append(link);
    showState(box);
  }

  function showNoMatch() {
    const box = el('div', 'state');
    box.append(
      el('h3', '', '找不到符合的項目'),
      el('p', '', '換個關鍵字試試，或把搜尋和篩選清掉，回到完整清單。'),
    );
    const clear = el('button', 'btn btn--primary', '清除搜尋與篩選');
    clear.type = 'button';
    clear.addEventListener('click', resetAll);
    box.append(clear);
    showState(box);
  }

  /* ---------- 建立每一筆 ---------- */

  function addFact(dl, label, value, sub) {
    if (!value) return;
    const dd = el('dd', '', value);
    if (sub) dd.append(' ', el('span', 'facts__sub', sub));
    dl.append(el('dt', '', label), dd);
  }

  function buildEntry(item) {
    const li = el('li', 'entry');
    const main = el('div', 'entry__main');
    const name = text(item.name) || '（沒有名稱）';
    main.append(el('h3', '', name));

    const type = text(item.type);
    const status = text(item.status);
    if (type || status) {
      const tags = el('p', 'entry__tags');
      if (type) {
        const tag = el('span', 'tag tag--type');
        tag.append(el('span', 'visually-hidden', '類型：'), type);
        tags.append(tag);
      }
      if (status) {
        const tag = el('span', 'tag');
        tag.dataset.rank = String(statusRank(status));
        tag.append(el('span', 'visually-hidden', '狀態：'), status);
        tags.append(tag);
      }
      main.append(tags);
    }
    if (text(item.summary)) main.append(el('p', 'entry__summary', text(item.summary)));

    const facts = el('dl', 'facts');
    addFact(facts, '適合用在', text(item.useFor));
    addFact(facts, '裝在哪裡', text(item.installedAt));
    if (typeof item.stars === 'number' && Number.isFinite(item.stars)) {
      const date = text(item.starsDate);
      const dd = el('dd');
      dd.append(el('span', 'num', numberFormat.format(item.stars)), ' 顆');
      if (date) dd.append(' ', el('span', 'facts__sub', `（${date} 查的）`));
      facts.append(el('dt', '', '星星數'), dd);
    }
    addFact(facts, '加入日期', text(item.addedAt));
    addFact(facts, '來源', text(item.source));
    addFact(facts, '備註', text(item.note));

    const rawUrl = text(item.url);
    const href = httpUrl(rawUrl);
    const urlDd = el('dd');
    if (href) {
      const link = el('a', 'facts__link', rawUrl);
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('aria-label', `${name} 的網址（另開分頁）：${rawUrl}`);
      urlDd.append(link);
    } else if (rawUrl) {
      urlDd.textContent = rawUrl;
    } else {
      urlDd.append(el('span', 'facts__none', '沒有網址'));
    }
    facts.append(el('dt', '', '網址'), urlDd);

    li.append(main, facts);
    return li;
  }

  /* ---------- 篩選按鈕 ---------- */

  function uniqueValues(items, key, preferred) {
    const seen = [...new Set(items.map((item) => text(item[key])).filter(Boolean))];
    const order = Array.isArray(preferred) ? preferred : [];
    const rank = (value) => {
      const i = order.indexOf(value);
      return i === -1 ? order.length : i;
    };
    return seen.sort((a, b) => rank(a) - rank(b));
  }

  function buildChips(container, key, values) {
    const make = (value, label) => {
      const button = el('button', 'chip');
      button.type = 'button';
      button.dataset.value = value;
      const mark = el('span', 'chip__mark');
      mark.setAttribute('aria-hidden', 'true');
      button.append(
        mark,
        el('span', 'chip__name', label),
        el('span', 'chip__count num'),
        el('span', 'visually-hidden', '筆'),
      );
      button.addEventListener('click', () => {
        state[key] = value;
        apply();
      });
      return button;
    };
    container.replaceChildren(make('', '全部'), ...values.map((value) => make(value, value)));
  }

  function updateChips(container, key, counts, total) {
    for (const button of container.children) {
      const value = button.dataset.value;
      button.setAttribute('aria-pressed', String(state[key] === value));
      button.querySelector('.chip__count').textContent = numberFormat.format(value ? counts.get(value) || 0 : total);
    }
  }

  /* ---------- 套用搜尋與篩選 ---------- */

  function readUrl() {
    const params = new URLSearchParams(location.search);
    state.q = params.get('q') || '';
    state.type = params.get('type') || '';
    state.status = params.get('status') || '';
  }

  function writeUrl() {
    const params = new URLSearchParams();
    if (state.q.trim()) params.set('q', state.q.trim());
    if (state.type) params.set('type', state.type);
    if (state.status) params.set('status', state.status);
    const query = params.toString();
    const next = `${location.pathname}${query ? `?${query}` : ''}${location.hash}`;
    if (next !== `${location.pathname}${location.search}${location.hash}`) {
      try {
        history.replaceState(null, '', next);
      } catch {
        /* 用 file:// 打開時瀏覽器不讓改網址，照常顯示就好 */
      }
    }
  }

  function apply() {
    if (!loaded) return;
    // 網址帶了資料裡沒有的類型或狀態，就當成「全部」。
    if (state.type && !types.includes(state.type)) state.type = '';
    if (state.status && !statuses.includes(state.status)) state.status = '';
    if (els.q.value !== state.q) els.q.value = state.q;

    const terms = norm(state.q).split(/\s+/).filter(Boolean);
    const typeCounts = new Map();
    const statusCounts = new Map();
    let typeTotal = 0;
    let statusTotal = 0;
    let shown = 0;

    for (const row of rows) {
      const hitQ = terms.every((term) => row.haystack.includes(term));
      const hitType = !state.type || row.type === state.type;
      const hitStatus = !state.status || row.status === state.status;
      // 每個選項旁的數字：按下去之後會剩幾筆。
      if (hitQ && hitStatus) {
        typeTotal += 1;
        typeCounts.set(row.type, (typeCounts.get(row.type) || 0) + 1);
      }
      if (hitQ && hitType) {
        statusTotal += 1;
        statusCounts.set(row.status, (statusCounts.get(row.status) || 0) + 1);
      }
      const visible = hitQ && hitType && hitStatus;
      row.node.hidden = !visible;
      if (visible) {
        row.node.classList.toggle('entry--deferred', shown >= DEFER_FROM);
        shown += 1;
      }
    }

    updateChips(els.type, 'type', typeCounts, typeTotal);
    updateChips(els.status, 'status', statusCounts, statusTotal);

    const total = rows.length;
    const filtered = Boolean(terms.length || state.type || state.status);
    els.reset.hidden = !filtered || shown === 0;
    if (total === 0) {
      els.count.textContent = '共 0 筆';
      showNoItems();
    } else if (shown === 0) {
      els.count.textContent = `共 ${numberFormat.format(total)} 筆，沒有符合的`;
      showNoMatch();
    } else {
      els.count.textContent = filtered
        ? `符合 ${numberFormat.format(shown)} 筆，共 ${numberFormat.format(total)} 筆`
        : `共 ${numberFormat.format(total)} 筆`;
      showState(null);
    }
    writeUrl();
  }

  function resetAll() {
    state.q = '';
    state.type = '';
    state.status = '';
    apply();
    els.q.focus();
  }

  /* ---------- 頂部數字 ---------- */

  function renderTop(data, items) {
    const counts = new Map();
    for (const item of items) {
      const type = text(item.type);
      if (type) counts.set(type, (counts.get(type) || 0) + 1);
    }
    const stat = (label, n) => {
      const wrap = el('div', 'stats__item');
      wrap.append(el('dt', '', label), el('dd', '', numberFormat.format(n)));
      return wrap;
    };
    els.stats.replaceChildren(stat('全部', items.length), ...types.map((type) => stat(type, counts.get(type) || 0)));
    els.stats.hidden = false;

    const updated = text(data && data._meta && data._meta['最後更新']);
    els.updated.textContent = updated ? `資料最後更新：${updated}` : '';
    els.updated.hidden = !updated;
  }

  /* ---------- 讀資料 ---------- */

  async function load() {
    loaded = false;
    showLoading();
    let data;
    try {
      const response = await fetch(DATA_URL, { cache: 'no-cache' });
      if (!response.ok) throw new Error(`伺服器回應 ${response.status}`);
      data = await response.json();
      if (!data || !Array.isArray(data.items)) throw new Error('資料檔裡找不到 items 清單');
    } catch (error) {
      showError(error && error.message ? error.message : '');
      return;
    }

    const items = data.items.filter((item) => item && typeof item === 'object');
    const hint = data['說明'] || {};
    types = uniqueValues(items, 'type', hint['type 可填']);
    statuses = uniqueValues(items, 'status', STATUS_ORDER);

    // 依狀態排序；同狀態保持 JSON 裡的順序。
    rows = items
      .map((item, index) => ({ item, index, rank: statusRank(text(item.status)) }))
      .sort((a, b) => a.rank - b.rank || a.index - b.index)
      .map(({ item }) => ({
        type: text(item.type),
        status: text(item.status),
        haystack: norm(SEARCH_FIELDS.map((field) => text(item[field])).join('\n')),
        node: buildEntry(item),
      }));

    renderTop(data, items);
    buildChips(els.type, 'type', types);
    buildChips(els.status, 'status', statuses);
    els.filters.hidden = items.length === 0;
    els.list.replaceChildren(...rows.map((row) => row.node));
    loaded = true;
    apply();
  }

  els.q.addEventListener('input', () => {
    state.q = els.q.value;
    apply();
  });
  els.reset.addEventListener('click', resetAll);
  window.addEventListener('popstate', () => {
    readUrl();
    apply();
  });

  readUrl();
  els.q.value = state.q;
  load();
})();
