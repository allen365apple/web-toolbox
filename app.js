// 最後更新：2026-12-11 03:23（台北時間）
// 誰幫忙的：網站小柏
// 修改摘要：正式版：讀 resources.json，按類型分區、按狀態決定卡片大小，自動排成 bento 磚；搜尋、篩選、跳轉、網址同步。

(() => {
  'use strict';

  // 類型與狀態的「長相」。這裡只定義順序、色標、圖示、卡片大小；有哪些項目、各有幾個，全部從資料算。
  const TYPE_ORDER = ['skill', '靈感網站', '工具軟體', '服務平台'];
  const TYPE_LOOK = {
    'skill': { tone: 'violet', icon: 'i-diamond' },
    '靈感網站': { tone: 'orange', icon: 'i-rings' },
    '工具軟體': { tone: 'sage', icon: 'i-block' },
    '服務平台': { tone: 'plum', icon: 'i-layers' },
  };
  const UNKNOWN_TYPE_LOOK = { tone: 'neutral', icon: 'i-dashed' };
  const STATUS_ORDER = ['已安裝在用', '還沒裝待評估', '參考用', '不建議裝'];
  const STATUS_LOOK = {
    '已安裝在用': { size: 'l', mark: 's-full' },
    '還沒裝待評估': { size: 'm', mark: 's-half' },
    '參考用': { size: 's', mark: 's-ring' },
    '不建議裝': { size: 's', mark: 's-cross', dim: true },
  };
  const UNKNOWN_STATUS_LOOK = { size: 's', mark: 's-square' };
  const NO_TYPE = '未分類';
  const NO_STATUS = '未標示狀態';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  document.documentElement.classList.add('js');

  const $ = (id) => document.getElementById(id);
  const els = {
    q: $('q'), bar: $('bar'), toggle: $('filter-toggle'), badge: $('filter-badge'), badgeText: $('filter-badge-text'),
    panel: $('filter-panel'), optType: $('opt-type'), optStatus: $('opt-status'), panelClear: $('panel-clear'), panelClose: $('panel-close'),
    jump: $('jump'), jumpTrack: $('jump-track'), result: $('result'), sections: $('sections'),
    loading: $('state-loading'), message: $('state-message'), stateTitle: $('state-title'), stateText: $('state-text'), stateAction: $('state-action'),
    tally: $('tally'), total: $('total-count'), typeTally: $('type-tally'), updated: $('updated'),
  };

  const state = { q: '', type: '', status: '' };
  let cards = [];      // { item, el, typeKey, statusKey, size, hay, compact, long, more }
  let sections = [];   // { type, el, grid, heading, count, chip, chipCount, cards }
  let typeOpts = [];   // { value, el, count }
  let statusOpts = [];
  let stateActionFn = null;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- 小工具 ---------- */

  const text = (v) => (typeof v === 'string' ? v.trim() : (typeof v === 'number' && Number.isFinite(v) ? String(v) : ''));
  // 全形轉半形、大寫轉小寫，搜尋時兩邊都先過這一關
  const norm = (s) => s.normalize('NFKC').toLowerCase();
  // 粗估文字佔的寬度：中日韓字算 2，其他算 1
  const units = (s) => { let n = 0; for (const ch of s) n += ch.codePointAt(0) > 0x2e7f ? 2 : 1; return n; };

  function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }

  function icon(id, size) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#' + id);
    svg.append(use);
    return svg;
  }

  const typeLook = (type) => TYPE_LOOK[type] || UNKNOWN_TYPE_LOOK;
  const statusLook = (status) => STATUS_LOOK[status] || UNKNOWN_STATUS_LOOK;

  function orderIndex(order, value) {
    const i = order.indexOf(value);
    return i === -1 ? order.length : i;
  }

  // 已知的照固定順序，沒看過的照資料裡出現的先後排在後面
  function sortedKeys(values, order) {
    const seen = [...new Set(values)];
    return seen.sort((a, b) => (orderIndex(order, a) - orderIndex(order, b)) || (seen.indexOf(a) - seen.indexOf(b)));
  }

  function safeUrl(raw) {
    try {
      const u = new URL(raw);
      return (u.protocol === 'http:' || u.protocol === 'https:') ? u : null;
    } catch (err) {
      return null;
    }
  }

  function urlLabel(u) {
    let path = u.pathname.replace(/\/+$/, '');
    try { path = decodeURI(path); } catch (err) { /* 解不開就照原樣 */ }
    return u.hostname.replace(/^www\./, '') + path + u.search;
  }

  function starsText(v) {
    const n = typeof v === 'number' ? v : (typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : NaN);
    return Number.isFinite(n) ? n.toLocaleString('en-US') : '';
  }

  /* ---------- 狀態畫面 ---------- */

  function showState(kind, title, body, actionLabel, actionFn) {
    els.loading.hidden = true;
    els.message.hidden = false;
    els.message.dataset.kind = kind;
    els.stateTitle.textContent = title;
    els.stateText.textContent = body;
    els.stateAction.hidden = !actionLabel;
    els.stateAction.textContent = actionLabel || '';
    stateActionFn = actionFn || null;
  }

  function hideState() {
    els.loading.hidden = true;
    els.message.hidden = true;
    stateActionFn = null;
  }

  els.stateAction.addEventListener('click', () => { if (stateActionFn) stateActionFn(); });

  /* ---------- 讀資料 ---------- */

  async function load() {
    els.message.hidden = true;
    els.loading.hidden = false;
    els.sections.replaceChildren();
    els.result.textContent = '';
    let raw;
    try {
      const res = await fetch('./resources.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error('伺服器回應 ' + res.status);
      raw = await res.text();
    } catch (err) {
      showState('error', '資料讀不到', '沒辦法讀取 resources.json（' + (err && err.message ? err.message : '連線失敗') + '）。可能是網路斷了或檔案不在，稍後再試一次。', '再讀一次', load);
      return;
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch (err) {
      showState('error', '資料檔的格式壞了', 'resources.json 讀得到，但內容不是正確的 JSON（常見原因：少了逗號或引號）。請把檔案修好後再讀一次。', '再讀一次', load);
      return;
    }
    if (!data || typeof data !== 'object' || !Array.isArray(data.items)) {
      showState('error', '資料檔的格式壞了', 'resources.json 裡找不到 items 清單。請確認檔案最外層有 "items": [ … ]。', '再讀一次', load);
      return;
    }
    build(data);
  }

  /* ---------- 建畫面 ---------- */

  function build(data) {
    const items = data.items.filter((it) => it && typeof it === 'object' && !Array.isArray(it));
    const updated = data._meta && typeof data._meta === 'object' ? text(data._meta['最後更新']) : '';
    els.updated.hidden = !updated;
    els.updated.textContent = updated ? '資料最後更新：' + updated : '';

    cards = items.map((item, i) => makeCard(item, i));
    const types = sortedKeys(cards.map((c) => c.typeKey), TYPE_ORDER);
    const statuses = sortedKeys(cards.map((c) => c.statusKey), STATUS_ORDER);

    // 頂部數量
    els.total.textContent = String(cards.length);
    els.typeTally.replaceChildren(...types.map((type) => {
      const li = el('li');
      li.dataset.tone = typeLook(type).tone;
      li.append(icon(typeLook(type).icon, 18), el('span', '', type), el('b', 'num', String(cards.filter((c) => c.typeKey === type).length)));
      return li;
    }));
    els.tally.hidden = false;

    if (!cards.length) {
      els.jump.hidden = true;
      els.result.textContent = '共 0 項';
      showState('empty', '資料檔裡還沒有任何資源', '在 resources.json 的 items 裡加一筆，這裡就會出現第一張卡片。');
      return;
    }
    els.jump.hidden = false;

    // 區塊、跳轉按鈕
    els.sections.replaceChildren();
    els.jumpTrack.replaceChildren();
    sections = types.map((type, i) => {
      const look = typeLook(type);
      const sec = el('section', 'sec');
      sec.id = 'sec-' + i;
      sec.dataset.tone = look.tone;
      const head = el('div', 'sec__head');
      const heading = el('h2', '', type);
      heading.id = 'sec-h-' + i;
      heading.tabIndex = -1;
      const count = el('span', 'sec__count num');
      head.append(icon(look.icon, 28), heading, count);
      sec.setAttribute('aria-labelledby', heading.id);
      const grid = el('div', 'grid');
      sec.append(head, grid);
      els.sections.append(sec);

      const chip = el('button', 'chip');
      chip.type = 'button';
      chip.dataset.tone = look.tone;
      const chipCount = el('span', 'chip__count num');
      chip.append(icon(look.icon, 16), el('span', 'chip__label', type), chipCount);
      chip.addEventListener('click', () => jumpTo(sec, heading));
      els.jumpTrack.append(chip);

      const own = cards.filter((c) => c.typeKey === type);
      own.forEach((c) => { c.el.dataset.tone = look.tone; c.iconSlot.replaceWith(icon(look.icon, c.size === 'l' ? 24 : 20)); });
      return { type, el: sec, grid, heading, count, chip, chipCount, cards: own };
    });

    // 篩選選項
    typeOpts = buildOptions(els.optType, 'type', types, (type) => ({ tone: typeLook(type).tone, icon: typeLook(type).icon, size: 16 }));
    statusOpts = buildOptions(els.optStatus, 'status', statuses, (status) => ({ icon: statusLook(status).mark, size: 12 }));

    // 網址帶來的條件，資料裡沒有的值就丟掉
    if (!types.includes(state.type)) state.type = '';
    if (!statuses.includes(state.status)) state.status = '';

    hideState();
    apply();
  }

  function buildOptions(host, key, values, lookOf) {
    const make = (value, label, look) => {
      const btn = el('button', 'opt');
      btn.type = 'button';
      if (look && look.tone) btn.dataset.tone = look.tone;
      if (look) btn.append(icon(look.icon, look.size));
      const count = el('span', 'opt__count num');
      btn.append(el('span', 'opt__label', label), count);
      btn.addEventListener('click', () => { state[key] = value; apply(); });
      return { value, el: btn, count };
    };
    const opts = [make('', '全部', null), ...values.map((v) => make(v, v, lookOf(v)))];
    host.replaceChildren(...opts.map((o) => o.el));
    return opts;
  }

  // 大卡夠寬時直接攤開「更多」（來源、提醒），窄的時候收起來讓卡片短一點
  const wideWatch = new ResizeObserver((entries) => {
    entries.forEach((entry) => {
      const wide = entry.contentRect.width >= 400;
      const card = entry.target;
      if ((card.dataset.wide === 'true') === wide) return;
      card.dataset.wide = String(wide);
      const more = card.querySelector('.more');
      if (more) more.open = wide;
    });
  });

  function fact(label, value, className) {
    const row = el('div', className || '');
    row.append(el('dt', '', label), el('dd', '', value));
    return row;
  }

  function makeCard(item, i) {
    const name = text(item.name);
    const summary = text(item.summary);
    const useFor = text(item.useFor);
    const installedAt = text(item.installedAt);
    const addedAt = text(item.addedAt);
    const source = text(item.source);
    const note = text(item.note);
    const rawUrl = text(item.url);
    const status = text(item.status);
    const stars = starsText(item.stars);
    const starsDate = text(item.starsDate);
    const look = statusLook(status);
    const size = status ? look.size : 's';
    const large = size === 'l';

    const card = el('article', 'card');
    card.dataset.size = size;
    if (status && look.dim) card.dataset.dim = 'true';
    const inner = el('div', 'card__in');
    const main = el('div', 'card__main');

    const head = el('header', 'card__head');
    const iconSlot = el('span');
    const title = el('h3', '', name || '（沒有名稱）');
    title.id = 'card-h-' + i;
    card.setAttribute('aria-labelledby', title.id);
    head.append(iconSlot, title);
    main.append(head);

    if (status) {
      const tag = el('p', 'tag');
      tag.dataset.mark = look.mark.slice(2);
      tag.append(icon(look.mark, 12), el('span', '', status));
      main.append(tag);
    }
    if (summary) main.append(el('p', 'card__sum', summary));

    // 欄位明細：空的就整行不放。extra 是大卡在窄畫面收進「更多」的那幾行
    const rows = [];
    const extra = large ? [] : rows;
    if (!large && useFor) rows.push(fact('適合用在', useFor, 'facts__wide'));
    if (stars) {
      const row = el('div', 'facts__stars');
      const dd = el('dd');
      dd.append(el('b', 'num', stars));
      if (starsDate) dd.append(el('small', '', starsDate + ' 查的'));
      row.append(el('dt', '', 'GitHub 星星'), dd);
      rows.push(row);
    }
    if (addedAt) rows.push(fact('加入日期', addedAt));
    if (installedAt) rows.push(fact('裝在哪裡', installedAt, 'facts__wide'));
    if (source) extra.push(fact('來源', source, 'facts__wide'));
    if (note) extra.push(fact('提醒', note, 'facts__wide'));

    if (large && useFor) {
      const use = el('dl', 'card__use');
      use.append(el('dt', '', '適合用在'), el('dd', '', useFor));
      main.append(use);
    }

    const foot = el('div', 'card__foot');
    const url = rawUrl ? safeUrl(rawUrl) : null;
    if (url) {
      const a = el('a', 'card__link');
      a.href = url.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.title = url.href;
      a.append(el('span', '', urlLabel(url)), el('span', 'visually-hidden', '（' + (name || '這一項') + ' 的網址，另開分頁）'));
      foot.append(a);
    } else {
      foot.append(el('p', 'card__nolink', rawUrl ? '網址格式看不懂：' + rawUrl : '沒有網址'));
    }
    let more = null;
    if (extra.length) {
      more = el('details', 'more');
      const sum = el('summary');
      sum.append(el('span', '', '更多'), el('span', 'visually-hidden', (name || '這一項') + ' 的細節'));
      const facts = el('dl', 'facts');
      facts.append(...extra);
      more.append(sum, facts);
    }
    main.append(foot);
    inner.append(main);

    if (large) {
      if (rows.length) {
        const facts = el('dl', 'facts');
        facts.append(...rows);
        inner.append(facts);
      }
      if (more) { inner.append(more); wideWatch.observe(card); }
    } else if (more) {
      foot.append(more);
    }
    card.append(inner);

    const c = {
      item, el: card, iconSlot, size, more,
      typeKey: text(item.type) || NO_TYPE,
      statusKey: status || NO_STATUS,
      hay: norm([name, summary, useFor, source, note, installedAt].join('\n')),
      compact: units(name) <= 26 && units(summary) <= 72,
      long: units(name) >= 30 || units(summary) >= 84,
      weight: units(name) + units(summary),
      open: false,
    };
    if (more && !large) {
      more.addEventListener('toggle', () => {
        c.open = more.open;
        const sec = sections.find((s) => s.cards.includes(c));
        if (sec) layout(sec);
      });
    }
    return c;
  }

  /* ---------- 搜尋、篩選 ---------- */

  function apply() {
    const terms = norm(state.q).split(/\s+/).filter(Boolean);
    const hitQ = (c) => terms.every((t) => c.hay.includes(t));
    const hitType = (c) => !state.type || c.typeKey === state.type;
    const hitStatus = (c) => !state.status || c.statusKey === state.status;

    let shown = 0;
    cards.forEach((c) => {
      c.visible = hitQ(c) && hitType(c) && hitStatus(c);
      c.el.hidden = !c.visible;
      if (c.visible) shown += 1;
    });

    sections.forEach((sec) => {
      const n = sec.cards.filter((c) => c.visible).length;
      sec.el.hidden = n === 0;
      sec.count.textContent = n + ' 項';
      sec.chipCount.textContent = String(n);
      sec.chip.disabled = n === 0;
      if (n) layout(sec);
    });

    // 每個選項旁的數字：按下去會剩幾項
    const forType = cards.filter((c) => hitQ(c) && hitStatus(c));
    const forStatus = cards.filter((c) => hitQ(c) && hitType(c));
    updateOptions(typeOpts, state.type, forType, 'typeKey');
    updateOptions(statusOpts, state.status, forStatus, 'statusKey');

    const applied = (state.type ? 1 : 0) + (state.status ? 1 : 0);
    els.badge.hidden = applied === 0;
    els.badge.textContent = String(applied);
    els.badgeText.textContent = applied ? '，已套用 ' + applied + ' 個條件' : '，沒有套用條件';
    els.panelClear.disabled = applied === 0;

    const filtering = applied > 0 || terms.length > 0;
    els.result.textContent = filtering ? '符合 ' + shown + ' 項，共 ' + cards.length + ' 項' : '共 ' + cards.length + ' 項';

    if (shown === 0) {
      showState('empty', '找不到符合的資源', '換個關鍵字，或把篩選條件放寬一點。', '清除搜尋與篩選', clearAll);
    } else {
      hideState();
    }
    syncUrl();
  }

  function updateOptions(opts, current, pool, key) {
    opts.forEach((o) => {
      const n = o.value ? pool.filter((c) => c[key] === o.value).length : pool.length;
      const pressed = o.value === current;
      o.count.textContent = String(n);
      o.el.setAttribute('aria-pressed', String(pressed));
      o.el.disabled = n === 0 && !pressed;
    });
  }

  function clearAll() {
    state.q = '';
    state.type = '';
    state.status = '';
    els.q.value = '';
    apply();
  }

  function syncUrl() {
    const params = new URLSearchParams();
    if (state.q.trim()) params.set('q', state.q.trim());
    if (state.type) params.set('type', state.type);
    if (state.status) params.set('status', state.status);
    const qs = params.toString();
    const next = location.pathname + (qs ? '?' + qs : '') + location.hash;
    if (next !== location.pathname + location.search + location.hash) history.replaceState(null, '', next);
  }

  function readUrl() {
    const params = new URLSearchParams(location.search);
    state.q = params.get('q') || '';
    state.type = params.get('type') || '';
    state.status = params.get('status') || '';
    els.q.value = state.q;
  }

  // 注音／拼音還在組字時不過濾，選好字才過濾
  let composing = false;
  els.q.addEventListener('compositionstart', () => { composing = true; });
  els.q.addEventListener('compositionend', () => { composing = false; onQuery(); });
  els.q.addEventListener('input', (e) => { if (!composing && !e.isComposing) onQuery(); });
  els.q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && !composing) els.q.blur(); });

  function onQuery() {
    if (state.q === els.q.value) return;
    state.q = els.q.value;
    if (cards.length) apply();
  }

  /* ---------- 篩選面板 ---------- */

  function setPanel(open) {
    els.panel.hidden = !open;
    els.toggle.setAttribute('aria-expanded', String(open));
  }
  els.toggle.addEventListener('click', () => setPanel(els.panel.hidden));
  els.panelClose.addEventListener('click', () => { setPanel(false); els.toggle.focus(); });
  els.panelClear.addEventListener('click', () => { state.type = ''; state.status = ''; apply(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.panel.hidden) { setPanel(false); els.toggle.focus(); }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!els.panel.hidden && !els.bar.contains(e.target)) setPanel(false);
  });

  /* ---------- 類別跳轉 ---------- */

  function jumpTo(sec, heading) {
    sec.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
    heading.focus({ preventScroll: true });
  }

  // 手機上往下滑時把跳轉列收起來，往上滑就回來，少佔一點畫面
  let lastY = window.scrollY;
  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    if (Math.abs(y - lastY) < 8) return;
    els.jump.dataset.tucked = String(y > lastY && y > 240);
    lastY = y;
  }, { passive: true });

  /* ---------- 排磚 ---------- */

  function colsOf(grid) {
    return Math.max(1, parseInt(getComputedStyle(grid).getPropertyValue('--cols'), 10) || 1);
  }

  // 每張卡想佔幾欄幾列：大小由狀態決定，手機上短的小卡可以兩張並排
  function wantSpan(c, cols) {
    if (cols === 1) return [1, 1];
    if (c.size === 'l') return cols >= 3 ? [2, 2] : [2, 1];
    if (c.size === 'm') return [2, 1];
    if (cols === 2) return c.compact && !c.open ? [1, 1] : [2, 1];
    return [c.long ? 2 : 1, 1];
  }

  // 排出有節奏的順序：一張大卡配幾張中小卡，大卡左右輪流；剩下的一列一列湊滿
  function arrange(list, cols) {
    const tiles = list.map((c) => { const [w, h] = wantSpan(c, cols); return { card: c, w: Math.min(w, cols), h, x: 0, y: 0, right: false }; });
    const large = tiles.filter((t) => t.card.size === 'l');
    const pool = tiles.filter((t) => t.card.size !== 'l');
    const smallOf = (w) => pool.filter((t) => t.card.size === 's' && t.w === w);
    if (cols === 3) {
      // 三欄時兩欄寬的卡要有一欄寬的卡作伴，不然會整列拉滿變成列表
      let ones = Math.max(0, smallOf(1).length - large.length * 2);
      let twos = pool.length - smallOf(1).length;
      const wide = smallOf(2).sort((a, b) => a.card.weight - b.card.weight);
      while (twos > ones && wide.length) { wide.shift().w = 1; twos -= 1; ones += 1; }
    }
    // 格子總數湊不滿整列時，把字最多的幾張小卡加寬一欄，尾巴才不會只剩一張拉得很長
    const need = (cols - (tiles.reduce((n, t) => n + t.w * t.h, 0) % cols)) % cols;
    if (cols > 1 && cols !== 3) smallOf(1).sort((a, b) => b.card.weight - a.card.weight).slice(0, need).forEach((t) => { t.w = 2; });

    const take = (test) => { const i = pool.findIndex(test); return i === -1 ? null : pool.splice(i, 1)[0]; };
    const out = [];
    // 三欄時先替每張中卡留一張小卡作伴，剩下的才分給大卡
    const reserve = cols === 3 ? pool.filter((t) => t.card.size === 'm').length : 0;
    const fillRow = (room, smallFirst, keep) => {
      let first = true;
      while (room > 0) {
        if (keep && smallOf(1).length <= keep) break;
        const fits = (t) => t.w <= room;
        const t = ((smallFirst || !first) && take((x) => x.card.size === 's' && fits(x))) || take(fits);
        if (!t) break;
        room -= t.w;
        first = false;
        out.push(t);
      }
    };
    large.forEach((big, k) => {
      // 小卡快用完時，先把「中卡＋小卡」那幾列排掉，免得預留的小卡被前面的空位吸走
      if (reserve && smallOf(1).length <= reserve) while (pool.some((t) => t.card.size === 'm')) fillRow(cols, false);
      big.right = cols >= 3 && k % 2 === 1;
      out.push(big);
      if (cols >= 3) { fillRow(cols - 2, k % 3 !== 1, reserve); fillRow(cols - 2, true, reserve); }
      else fillRow(cols, k % 2 === 0);
    });
    while (pool.length) fillRow(cols, false);
    return out;
  }

  // 往空格裡塞，最後把剩下的洞用旁邊的卡補滿，區塊尾巴不留空洞
  function pack(tiles, cols) {
    const occ = [];
    const cell = (r, c) => (occ[r] ? occ[r][c] : null);
    const free = (r, c, w, h) => {
      for (let y = r; y < r + h; y += 1) for (let x = c; x < c + w; x += 1) if (cell(y, x)) return false;
      return true;
    };
    const mark = (t) => {
      for (let y = t.y; y < t.y + t.h; y += 1) {
        if (!occ[y]) occ[y] = new Array(cols).fill(null);
        for (let x = t.x; x < t.x + t.w; x += 1) occ[y][x] = t;
      }
    };
    tiles.forEach((t) => {
      t.w = Math.min(t.w, cols);
      for (let r = 0; ; r += 1) {
        const starts = [];
        for (let c = 0; c <= cols - t.w; c += 1) starts.push(c);
        if (t.right) starts.reverse();
        const c = starts.find((x) => free(r, x, t.w, t.h));
        if (c !== undefined) { t.y = r; t.x = c; mark(t); break; }
      }
    });
    for (let guard = 0; guard < 400; guard += 1) {
      let changed = false;
      for (let r = 0; r < occ.length && !changed; r += 1) {
        for (let c = 0; c < cols && !changed; c += 1) {
          if (cell(r, c)) continue;
          const left = c > 0 ? cell(r, c - 1) : null;
          const right = c < cols - 1 ? cell(r, c + 1) : null;
          const up = r > 0 ? cell(r - 1, c) : null;
          const down = cell(r + 1, c);
          if (left && free(left.y, c, 1, left.h)) { left.w += 1; mark(left); changed = true; }
          else if (right && free(right.y, c, 1, right.h)) { right.x -= 1; right.w += 1; mark(right); changed = true; }
          else if (up && free(r, up.x, up.w, 1)) { up.h += 1; mark(up); changed = true; }
          else if (down && free(r, down.x, down.w, 1)) { down.y -= 1; down.h += 1; mark(down); changed = true; }
        }
      }
      if (!changed) break;
    }
    return tiles.sort((a, b) => (a.y - b.y) || (a.x - b.x));
  }

  function layout(sec) {
    const cols = colsOf(sec.grid);
    sec.cols = cols;
    const list = sec.cards.filter((c) => c.visible);
    list.sort((a, b) => (orderIndex(STATUS_ORDER, a.statusKey) - orderIndex(STATUS_ORDER, b.statusKey)) || (cards.indexOf(a) - cards.indexOf(b)));
    const tiles = pack(arrange(list, cols), cols);
    const active = document.activeElement;
    tiles.forEach((t, i) => {
      const node = t.card.el;
      node.style.gridColumn = (t.x + 1) + ' / span ' + t.w;
      node.style.gridRow = (t.y + 1) + ' / span ' + t.h;
      if (sec.grid.children[i] !== node) {
        if (node.isConnected && node.parentNode === sec.grid && typeof sec.grid.moveBefore === 'function') sec.grid.moveBefore(node, sec.grid.children[i] || null);
        else sec.grid.insertBefore(node, sec.grid.children[i] || null);
      }
    });
    sec.cards.filter((c) => !c.visible).forEach((c) => { if (c.el.parentNode !== sec.grid) sec.grid.append(c.el); });
    if (active && active !== document.activeElement && sec.grid.contains(active)) active.focus({ preventScroll: true });
  }

  let resizeQueued = false;
  window.addEventListener('resize', () => {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => {
      resizeQueued = false;
      sections.forEach((sec) => { if (!sec.el.hidden && colsOf(sec.grid) !== sec.cols) layout(sec); });
    });
  });

  readUrl();
  load();
})();
