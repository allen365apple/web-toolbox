// 最後更新：2026-12-11 04:21（台北時間）
// 誰幫忙的：網站小柏
// 修改摘要：v5：卡片右上加推薦分數圓點、「更多」裡寫理由；狀態標籤縮小並移到右下角（和「更多」同一行）；排序改為狀態→分數→星星，篩選面板新增「分數高到低」。

(() => {
  'use strict';

  // 類型與狀態的「長相」。這裡只定義順序、色標、圖示；有哪些項目、各有幾個，全部從資料算。
  const TYPE_ORDER = ['skill', '靈感網站', '工具軟體', '服務平台'];
  const TYPE_LOOK = {
    'skill': { tone: 'violet', icon: 'i-diamond' },
    '靈感網站': { tone: 'orange', icon: 'i-rings' },
    '工具軟體': { tone: 'sage', icon: 'i-block' },
    '服務平台': { tone: 'plum', icon: 'i-layers' },
  };
  const UNKNOWN_TYPE_LOOK = { tone: 'neutral', icon: 'i-dashed' };
  const STATUS_ORDER = ['已安裝在用', '參考用', '還沒裝待評估', '不建議裝'];
  const STATUS_LOOK = {
    '已安裝在用': { mark: 's-full' },
    '還沒裝待評估': { mark: 's-half' },
    '參考用': { mark: 's-ring' },
    '不建議裝': { mark: 's-cross', dim: true },
  };
  const UNKNOWN_STATUS_LOOK = { mark: 's-square' };
  // 圖片的 width／height 屬性，先佔好位置，圖載進來版面才不會跳
  const BANNER_BOX = [480, 200];
  const LOGO_BOX = [40, 40];
  const GLUE_STARS_MAX = 11;
  // 名稱超過這個長度（中日韓字算 2）就截成幾行，完整名稱放進「更多」
  const LONG_NAME = 90;
  const NO_TYPE = '未分類';
  const NO_STATUS = '未標示狀態';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  document.documentElement.classList.add('js');

  const $ = (id) => document.getElementById(id);
  const els = {
    q: $('q'), bar: $('bar'), toggle: $('filter-toggle'), badge: $('filter-badge'), badgeText: $('filter-badge-text'),
    panel: $('filter-panel'), optType: $('opt-type'), optStatus: $('opt-status'), optSort: $('opt-sort'), panelClear: $('panel-clear'), panelClose: $('panel-close'),
    jump: $('jump'), jumpTrack: $('jump-track'), result: $('result'), sections: $('sections'),
    loading: $('state-loading'), message: $('state-message'), stateTitle: $('state-title'), stateText: $('state-text'), stateAction: $('state-action'),
    tally: $('tally'), total: $('total-count'), typeTally: $('type-tally'), updated: $('updated'),
  };

  const state = { q: '', type: '', status: '', sort: '' };
  let cards = [];      // { item, el, typeKey, statusKey, hay }
  let sections = [];   // { type, el, heading, count, chip, chipCount, cards }
  let typeOpts = [];   // { value, el, count }
  let statusOpts = [];
  let sortOpts = [];
  let stateActionFn = null;
  let sortedBy = '';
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

  const typeLook = (type) => Object.hasOwn(TYPE_LOOK, type) ? TYPE_LOOK[type] : UNKNOWN_TYPE_LOOK;
  const statusLook = (status) => Object.hasOwn(STATUS_LOOK, status) ? STATUS_LOOK[status] : UNKNOWN_STATUS_LOOK;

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

  // 圖片只收同一個網站底下的相對路徑，別的網域一律不載
  function imageSrc(raw) {
    if (!raw || raw.startsWith('/') || raw.startsWith('\\')) return '';
    try {
      const u = new URL(raw, document.baseURI);
      return u.origin === location.origin ? u.href : '';
    } catch (err) {
      return '';
    }
  }

  // 分數只收 1 到 5 的數字，其他當作沒有
  function scoreOf(v) {
    const n = typeof v === 'number' ? v : Number(text(v));
    return Number.isFinite(n) && n >= 1 && n <= 5 ? Math.round(n * 10) / 10 : null;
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
      head.append(icon(look.icon, 24), heading, count);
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
      own.sort(compareCards);
      grid.append(...own.map((c) => c.el));
      return { type, el: sec, grid, heading, count, chip, chipCount, cards: own };
    });

    // 篩選選項
    buildSortOptions(els.optSort);
    typeOpts = buildOptions(els.optType, 'type', types, (type) => ({ tone: typeLook(type).tone, icon: typeLook(type).icon, size: 16 }));
    statusOpts = buildOptions(els.optStatus, 'status', statuses, (status) => ({ icon: statusLook(status).mark, size: 12 }));

    // 網址帶來的條件，資料裡沒有的值就丟掉
    if (!types.includes(state.type)) state.type = '';
    if (!statuses.includes(state.status)) state.status = '';
    if (state.sort !== 'score') state.sort = '';

    hideState();
    apply();
  }

  // 排序：預設先照狀態（已安裝在用 → 參考用 → 還沒裝待評估 → 不建議裝），同狀態照推薦分數高到低，
  // 分數一樣再看 GitHub 星星多到少（沒星星的排後面），最後照資料原本順序。
  // 選「分數高到低」時，分數最優先，不分狀態。
  function compareCards(a, b) {
    const byStatus = orderIndex(STATUS_ORDER, a.statusKey) - orderIndex(STATUS_ORDER, b.statusKey);
    const byScore = (b.score || 0) - (a.score || 0);
    const byStars = (Number(b.stars !== null) - Number(a.stars !== null))
      || ((a.stars !== null && b.stars !== null) ? (b.stars - a.stars) : 0);
    const first = state.sort === 'score' ? [byScore, byStatus] : [byStatus, byScore];
    return first[0] || first[1] || byStars || (a.idx - b.idx);
  }

  function resort() {
    sections.forEach((sec) => {
      sec.cards.sort(compareCards);
      sec.grid.append(...sec.cards.map((c) => c.el));
    });
  }

  function buildSortOptions(host) {
    const defs = [['', '預設：狀態優先，再看分數'], ['score', '分數高到低，不分狀態']];
    sortOpts = defs.map(([value, label]) => {
      const btn = el('button', 'opt');
      btn.type = 'button';
      btn.append(el('span', 'opt__label', label));
      btn.addEventListener('click', () => { state.sort = value; apply(); });
      return { value, el: btn };
    });
    host.replaceChildren(...sortOpts.map((o) => o.el));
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

  function fact(label, value) {
    const row = el('div');
    row.append(el('dt', '', label), el('dd', '', value));
    return row;
  }

  // 圖片：橫幅圖是卡片頂部一條扁帶；小標誌放在名稱左邊。
  // 沒圖、圖壞了就在名稱旁放類別圖示。
  function addMedia(item, look, card, head) {
    const mark = el('span', 'card__mark');
    const useIcon = () => {
      delete mark.dataset.kind;
      mark.replaceChildren(icon(look.icon, 22));
      if (!mark.parentNode) head.prepend(mark);
    };
    const src = imageSrc(text(item.image));
    if (!src) { useIcon(); return false; }
    const kind = text(item.imageKind);
    const box = kind === 'logo' ? LOGO_BOX : BANNER_BOX;
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.width = box[0];
    img.height = box[1];
    if (kind === 'logo') {
      mark.dataset.kind = 'logo';
      mark.append(img);
      head.prepend(mark);
      img.addEventListener('error', useIcon, { once: true });
      img.src = src;
      return true;
    }
    const banner = el('div', 'card__banner');
    banner.dataset.kind = kind === 'banner' ? 'banner' : 'other';
    banner.append(img);
    card.prepend(banner);
    img.addEventListener('error', () => { banner.remove(); useIcon(); }, { once: true });
    img.src = src;
    return true;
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
    const score = scoreOf(item.score);
    const scoreReason = text(item.scoreReason);
    const typeKey = text(item.type) || NO_TYPE;
    const tLook = typeLook(typeKey);
    const sLook = statusLook(status);

    const card = el('article', 'card');
    card.dataset.tone = tLook.tone;
    if (status && sLook.dim) card.dataset.dim = 'true';
    const body = el('div', 'card__body');
    const head = el('div', 'card__head');

    // 名稱就是連結；沒有網址（或網址看不懂）就是純文字
    const title = el('h3', 'card__name');
    title.id = 'card-h-' + i;
    card.setAttribute('aria-labelledby', title.id);
    const label = name || '（沒有名稱）';
    const url = rawUrl ? safeUrl(rawUrl) : null;
    // 名稱尾端與星星共用一個不換行的小段。
    // 星星數字長到離譜（超過 GLUE_STARS_MAX 個字）就不黏，免得那一小段比卡片還寬。
    const nameText = el('span', 'card__text');
    let star = null;
    if (stars) {
      star = el('span', 'card__stars');
      star.append('\u00a0', icon('i-star', 12), el('span', 'visually-hidden', 'GitHub 星星 '), el('span', 'num', stars));
    }
    if (star && stars.length <= GLUE_STARS_MAX) {
      const chars = Array.from(label);
      const tailLength = /\p{Pe}$/u.test(label) && stars.length <= 7 ? 2 : 1;
      const cut = Math.max(0, chars.length - tailLength);
      const glue = el('span', 'card__glue', chars.slice(cut).join(''));
      glue.append(star);
      nameText.append(chars.slice(0, cut).join(''), glue);
    } else {
      nameText.append(label);
      if (star) {
        star.dataset.long = 'true';
        nameText.append(star);
      }
    }
    if (url) {
      const a = el('a', 'card__link');
      a.href = url.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.append(nameText, el('span', 'visually-hidden', '（另開分頁）'));
      title.append(a);
    } else {
      title.append(nameText);
    }
    head.append(title);
    if (score !== null) {
      const badge = el('span', 'score');
      badge.dataset.score = String(score);
      badge.append(el('span', 'visually-hidden', '網站小柏推薦 '), el('span', 'num', String(score)), el('span', 'visually-hidden', ' 分（滿分 5）'));
      head.append(badge);
    }
    body.append(head);

    if (summary) body.append(el('p', 'card__sum', summary));

    // 狀態標籤：小小一顆，放卡片右下角，和「更多」同一行
    let tag = null;
    if (status) {
      tag = el('span', 'tag');
      tag.dataset.mark = sLook.mark.slice(2);
      tag.append(icon(sLook.mark, 8), el('span', '', status));
    }

    // 其他欄位收進「更多」：空的那行不放，全空就沒有「更多」
    const rows = [];
    if (score !== null && scoreReason) rows.push(fact('推薦理由（' + score + '／5 分）', scoreReason));
    if (units(name) > LONG_NAME) {
      nameText.dataset.long = 'true';
      rows.push(fact('完整名稱', name));
    }
    if (useFor) rows.push(fact('適合用在', useFor));
    if (installedAt) rows.push(fact('裝在哪裡', installedAt));
    if (source) rows.push(fact('來源', source));
    if (addedAt) rows.push(fact('加入日期', addedAt));
    if (note) rows.push(fact('備註', note));
    if (stars && starsDate) rows.push(fact('星星查詢日期', starsDate));
    if (rawUrl && !url) rows.push(fact('網址（格式看不懂）', rawUrl));
    if (rows.length) {
      const more = el('details', 'more');
      const sum = el('summary');
      sum.append(el('span', '', '更多'), el('span', 'visually-hidden', label + ' 的細節'));
      if (tag) sum.append(tag);
      const facts = el('dl', 'facts');
      facts.append(...rows);
      more.append(sum, facts);
      body.append(more);
    } else {
      // 沒有「更多」可以展開，說明就不截斷
      card.dataset.plain = 'true';
      if (tag) {
        const foot = el('div', 'card__foot');
        foot.append(tag);
        body.append(foot);
      }
    }
    card.append(body);
    const hasImage = addMedia(item, tLook, card, head);

    return {
      item, el: card, typeKey, hasImage, idx: i,
      score: score === null ? 0 : score,
      stars: (typeof item.stars === 'number' && Number.isFinite(item.stars)) ? item.stars : null,
      statusKey: status || NO_STATUS,
      hay: norm([name, summary, useFor, source, note, installedAt].join('\n')),
    };
  }

  /* ---------- 搜尋、篩選 ---------- */

  function apply() {
    const terms = norm(state.q).split(/\s+/).filter(Boolean);
    const hitQ = (c) => terms.every((t) => c.hay.includes(t));
    const hitType = (c) => !state.type || c.typeKey === state.type;
    const hitStatus = (c) => !state.status || c.statusKey === state.status;

    if (sortedBy !== state.sort) { sortedBy = state.sort; resort(); }
    sortOpts.forEach((o) => o.el.setAttribute('aria-pressed', String(o.value === state.sort)));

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
    if (state.sort) params.set('sort', state.sort);
    const qs = params.toString();
    const next = location.pathname + (qs ? '?' + qs : '') + location.hash;
    if (next !== location.pathname + location.search + location.hash) history.replaceState(null, '', next);
  }

  function readUrl() {
    const params = new URLSearchParams(location.search);
    state.q = params.get('q') || '';
    state.type = params.get('type') || '';
    state.status = params.get('status') || '';
    state.sort = params.get('sort') || '';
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
    const headerBottom = els.bar.offsetHeight + els.jump.offsetHeight;
    const top = sec.getBoundingClientRect().top + window.scrollY - headerBottom;
    window.scrollTo({ top, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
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

  readUrl();
  load();
})();
