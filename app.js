import {
  compressImageFile,
  deleteItem,
  getAllItems,
  loadSettings,
  putItem,
  putItemsBulk,
  requestPersistence,
  saveSettings
} from './db.js';

const state = {
  items: [],
  settings: loadSettings(),
  filter: 'all', // 'all' | 'fav' | 'top' | 'unwatched'
  activeTag: '',
  search: '',
  selectedRating: 3,
  selectedFav: false,
  draftThumbData: '',
  currentRandomId: null,
  pinBuffer: '',
  locked: false
};

const els = {
  lockScreen: document.getElementById('lock-screen'),
  appShell: document.getElementById('app-shell'),
  pinDots: document.getElementById('pin-dots'),
  lockError: document.getElementById('lock-error'),
  statsLine: document.getElementById('stats-line'),
  btnRandom: document.getElementById('btn-random'),
  btnViewToggle: document.getElementById('btn-view-toggle'),
  btnPanicLock: document.getElementById('btn-panic-lock'),
  btnSettings: document.getElementById('btn-settings'),
  searchInput: document.getElementById('search-input'),
  btnClearSearch: document.getElementById('btn-clear-search'),
  sortSelect: document.getElementById('sort-select'),
  tagBar: document.getElementById('tag-bar'),
  openModeIndicator: document.getElementById('open-mode-indicator'),
  btnQuickBulk: document.getElementById('btn-quick-bulk'),
  clipList: document.getElementById('clip-list'),
  emptyState: document.getElementById('empty-state'),
  emptyTitle: document.getElementById('empty-title'),
  emptyDesc: document.getElementById('empty-desc'),
  btnEmptyAdd: document.getElementById('btn-empty-add'),
  btnEmptyBulk: document.getElementById('btn-empty-bulk'),
  fabAdd: document.getElementById('fab-add'),

  itemDialog: document.getElementById('item-dialog'),
  itemDialogTitle: document.getElementById('item-dialog-title'),
  itemForm: document.getElementById('item-form'),
  itemId: document.getElementById('item-id'),
  itemUrl: document.getElementById('item-url'),
  btnPasteUrl: document.getElementById('btn-paste-url'),
  itemTitle: document.getElementById('item-title'),
  ratingPicker: document.getElementById('rating-picker'),
  itemFav: document.getElementById('item-fav'),
  itemTags: document.getElementById('item-tags'),
  tagSuggestions: document.getElementById('tag-suggestions'),
  itemMemo: document.getElementById('item-memo'),
  itemThumbUrl: document.getElementById('item-thumb-url'),
  itemThumbFile: document.getElementById('item-thumb-file'),
  thumbPreviewWrap: document.getElementById('thumb-preview-wrap'),
  thumbPreview: document.getElementById('thumb-preview'),
  btnClearThumb: document.getElementById('btn-clear-thumb'),
  btnDeleteItem: document.getElementById('btn-delete-item'),

  bulkDialog: document.getElementById('bulk-dialog'),
  bulkForm: document.getElementById('bulk-form'),
  bulkText: document.getElementById('bulk-text'),
  bulkTags: document.getElementById('bulk-tags'),

  randomDialog: document.getElementById('random-dialog'),
  randomContent: document.getElementById('random-content'),
  btnReroll: document.getElementById('btn-reroll'),
  btnOpenRandom: document.getElementById('btn-open-random'),

  settingsDialog: document.getElementById('settings-dialog'),
  pinStatusText: document.getElementById('pin-status-text'),
  pinNewInput: document.getElementById('pin-new-input'),
  btnSavePin: document.getElementById('btn-save-pin'),
  btnRemovePin: document.getElementById('btn-remove-pin'),
  btnExportJson: document.getElementById('btn-export-json'),
  inputImportJson: document.getElementById('input-import-json'),

  toast: document.getElementById('toast')
};

/* ---------- Utilities ---------- */
function generateId() {
  if (crypto && crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeSafeUrl(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function getDomain(urlStr) {
  try {
    return new URL(urlStr).hostname.replace(/^www\./, '');
  } catch {
    return 'link';
  }
}

function autoTitleFromUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    const segs = u.pathname.split('/').filter(Boolean);
    const last = segs[segs.length - 1];
    if (last && last.length > 2) {
      return `${decodeURIComponent(last).replace(/[-_]+/g, ' ').slice(0, 48)} (${u.hostname.replace(/^www\./, '')})`;
    }
    return u.hostname.replace(/^www\./, '');
  } catch {
    return '無題のアイテム';
  }
}

function parseTags(str) {
  return [...new Set(
    (str || '')
      .split(/[,\s、　#]+/)
      .map((t) => t.trim())
      .filter(Boolean)
  )];
}

function gradientForDomain(domain) {
  let hash = 0;
  for (let i = 0; i < domain.length; i++) {
    hash = ((hash << 5) - hash + domain.charCodeAt(i)) | 0;
  }
  const h1 = Math.abs(hash) % 360;
  const h2 = (h1 + 42) % 360;
  return `linear-gradient(135deg, hsl(${h1} 62% 34%), hsl(${h2} 58% 24%))`;
}

function formatRelativeTime(ts) {
  if (!ts) return '未視聴';
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'たった今';
  if (min < 60) return `${min}分前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}時間前`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}日前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

async function hashPin(pin) {
  const payload = `clipvault_salt_v1:${pin}`;
  if (crypto && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Safe deterministic fallback for non-secure LAN test contexts
  let h = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv:${(h >>> 0).toString(16)}`;
}

let toastTimer;
function showToast(msg) {
  clearTimeout(toastTimer);
  els.toast.textContent = msg;
  els.toast.hidden = false;
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2400);
}

/* ---------- Dialog Light-Dismiss Fallback (Safari) ---------- */
function setupDialogFallbacks() {
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e, dialog)) dialog.close();
      });
    }
  }
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('close', () => {
      dialog.returnValue = '';
    });
  }
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.close);
      if (target && target.open) target.close();
    });
  });
}

/* ---------- Form ARIA-Invalid Sync (Modern Web Guidance) ---------- */
function setupAriaValidationSync() {
  const sync = (el) => {
    if (!el.matches?.('input, textarea, select')) return;
    const isInvalid = el.matches(':user-invalid') || el.classList.contains('user-invalid-fallback');
    el.setAttribute('aria-invalid', isInvalid ? 'true' : 'false');
    const errId = el.dataset.error;
    if (!errId) return;
    const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter((id) => id && id !== errId);
    if (isInvalid) ids.push(errId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };
  document.querySelectorAll('input, textarea').forEach(sync);
  document.addEventListener('blur', (e) => sync(e.target), true);
  document.addEventListener('input', (e) => {
    if (e.target.hasAttribute('aria-invalid')) {
      e.target.classList.remove('user-invalid-fallback');
      sync(e.target);
    }
  });
}

/* ---------- Theme & Settings UI ---------- */
function applySettings() {
  const { theme, viewMode, openMode, sort, pinHash } = state.settings;
  if (theme === 'dark' || theme === 'light') {
    document.documentElement.setAttribute('data-theme', theme);
  } else {
    document.documentElement.removeAttribute('data-theme');
  }

  els.clipList.classList.toggle('list-mode', viewMode === 'list');
  els.btnViewToggle.textContent = viewMode === 'list' ? '☰' : '▦';
  els.sortSelect.value = sort;

  const modeLabels = {
    default: '開き方: 標準ブラウザ',
    brave: '開き方: Brave（広告ブロック最強）',
    copy: '開き方: URLコピー'
  };
  els.openModeIndicator.textContent = modeLabels[openMode] || modeLabels.default;

  document.querySelectorAll('[data-open-mode]').forEach((b) => {
    b.classList.toggle('active', b.dataset.openMode === openMode);
  });
  document.querySelectorAll('[data-theme]').forEach((b) => {
    b.classList.toggle('active', b.dataset.theme === theme);
  });

  const hasPin = Boolean(pinHash);
  els.btnPanicLock.hidden = !hasPin;
  els.btnRemovePin.hidden = !hasPin;
  els.pinStatusText.textContent = hasPin
    ? '現在: オン（起動時・バックグラウンド復帰時にロックされます）'
    : '現在: オフ（設定すると起動時・アプリ復帰時にロックされます）';
}

/* ---------- PIN Lock ---------- */
function lockApp() {
  if (!state.settings.pinHash) return;
  state.locked = true;
  state.pinBuffer = '';
  els.lockError.textContent = '';
  renderPinDots();
  els.lockScreen.hidden = false;
  els.appShell.hidden = true;
}

function unlockApp() {
  state.locked = false;
  state.pinBuffer = '';
  els.lockError.textContent = '';
  els.lockScreen.hidden = true;
  els.appShell.hidden = false;
}

function renderPinDots() {
  const dots = els.pinDots.querySelectorAll('.pin-dot');
  dots.forEach((dot, idx) => {
    dot.classList.toggle('filled', idx < state.pinBuffer.length);
  });
}

async function handleKeypad(key) {
  if (key === 'clear') {
    state.pinBuffer = '';
    els.lockError.textContent = '';
    renderPinDots();
    return;
  }
  if (key === 'back') {
    state.pinBuffer = state.pinBuffer.slice(0, -1);
    els.lockError.textContent = '';
    renderPinDots();
    return;
  }
  if (state.pinBuffer.length >= 4) return;
  state.pinBuffer += key;
  renderPinDots();
  if (state.pinBuffer.length === 4) {
    const h = await hashPin(state.pinBuffer);
    if (h === state.settings.pinHash) {
      unlockApp();
    } else {
      els.lockError.textContent = 'PINが違います';
      state.pinBuffer = '';
      setTimeout(renderPinDots, 260);
    }
  }
}

/* ---------- Filtering & Rendering ---------- */
function getFilteredItems() {
  const q = state.search.trim().toLowerCase();
  let list = state.items.filter((item) => {
    if (state.filter === 'fav' && !item.favorite) return false;
    if (state.filter === 'top' && (item.rating || 0) < 5) return false;
    if (state.filter === 'unwatched' && (item.viewCount || 0) > 0) return false;
    if (state.activeTag && !(item.tags || []).includes(state.activeTag)) return false;
    if (q) {
      const hay = [item.title, item.url, item.memo, ...(item.tags || [])].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sort = state.settings.sort;
  list.sort((a, b) => {
    if (sort === 'recent-view') return (b.lastViewedAt || 0) - (a.lastViewedAt || 0) || b.createdAt - a.createdAt;
    if (sort === 'newest') return b.createdAt - a.createdAt;
    if (sort === 'rating') return (b.rating || 0) - (a.rating || 0) || (b.viewCount || 0) - (a.viewCount || 0);
    if (sort === 'views') return (b.viewCount || 0) - (a.viewCount || 0) || (b.lastViewedAt || 0) - (a.lastViewedAt || 0);
    if (sort === 'oldest-view') return (a.lastViewedAt || 0) - (b.lastViewedAt || 0) || a.createdAt - b.createdAt;
    return b.createdAt - a.createdAt;
  });
  return list;
}

function getAllTagCounts() {
  const counts = new Map();
  for (const item of state.items) {
    for (const tag of (item.tags || [])) {
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

function renderTagBar() {
  const tags = getAllTagCounts();
  els.tagBar.replaceChildren();
  if (tags.length === 0) {
    els.tagBar.hidden = true;
    return;
  }
  els.tagBar.hidden = false;

  if (state.activeTag) {
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'chip tag-chip';
    clearBtn.textContent = '✕ タグ解除';
    clearBtn.addEventListener('click', () => {
      state.activeTag = '';
      render();
    });
    els.tagBar.append(clearBtn);
  }

  for (const [tag, count] of tags.slice(0, 24)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip tag-chip${state.activeTag === tag ? ' active' : ''}`;
    btn.textContent = `#${tag} (${count})`;
    btn.addEventListener('click', () => {
      state.activeTag = state.activeTag === tag ? '' : tag;
      render();
    });
    els.tagBar.append(btn);
  }
}

function buildThumbElement(item) {
  const domain = getDomain(item.url);
  if (item.thumb) {
    const img = document.createElement('img');
    img.className = 'card-thumb-img';
    img.src = item.thumb;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', () => {
      img.replaceWith(buildFallbackThumb(domain));
    });
    return img;
  }
  return buildFallbackThumb(domain);
}

function buildFallbackThumb(domain) {
  const box = document.createElement('div');
  box.className = 'card-thumb-fallback';
  box.style.background = gradientForDomain(domain);
  const dom = document.createElement('span');
  dom.className = 'fallback-domain';
  dom.textContent = domain;
  const play = document.createElement('span');
  play.className = 'fallback-play';
  play.textContent = '▶';
  box.append(dom, play);
  return box;
}

function getActionHref(safeUrl) {
  if (state.settings.openMode === 'brave') {
    return `brave://open-url?url=${encodeURIComponent(safeUrl)}`;
  }
  return safeUrl;
}

function recordViewNonBlocking(item, metaEl = null) {
  item.viewCount = (item.viewCount || 0) + 1;
  item.lastViewedAt = Date.now();
  if (metaEl) {
    metaEl.textContent = `${item.viewCount}回・${formatRelativeTime(item.lastViewedAt)}`;
  }
  putItem(item).catch(() => {});
}

function configureOpenLink(anchor, item, metaEl = null) {
  const safeUrl = normalizeSafeUrl(item.url);
  if (!safeUrl) {
    anchor.href = '#';
    anchor.addEventListener('click', (e) => {
      e.preventDefault();
      showToast('無効なURLです');
    });
    return;
  }

  const mode = state.settings.openMode;
  anchor.href = getActionHref(safeUrl);
  if (mode === 'default') {
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
  } else {
    anchor.removeAttribute('target');
    anchor.removeAttribute('rel');
  }

  anchor.addEventListener('click', (e) => {
    recordViewNonBlocking(item, metaEl);
    if (state.settings.openMode === 'copy') {
      e.preventDefault();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(safeUrl)
          .then(() => showToast('URLをコピーしました'))
          .catch(() => showToast('コピーに失敗しました'));
      } else {
        showToast('コピーに失敗しました');
      }
    }
    // For 'default' and 'brave', allow native <a> navigation immediately without await or DOM replacement
    // so iOS Safari / standalone PWA never blocks opening the link.
  });
}

function buildCard(item) {
  const article = document.createElement('article');
  article.className = 'clip-card';

  const meta = document.createElement('span');
  meta.className = 'card-meta';
  meta.textContent = `${item.viewCount || 0}回・${formatRelativeTime(item.lastViewedAt)}`;

  const thumbLink = document.createElement('a');
  thumbLink.className = 'card-thumb-btn';
  thumbLink.setAttribute('aria-label', `${item.title} を開く`);
  thumbLink.append(buildThumbElement(item));

  if (item.thumb) {
    const domBadge = document.createElement('span');
    domBadge.className = 'badge-domain';
    domBadge.textContent = getDomain(item.url);
    thumbLink.append(domBadge);
  }

  if (item.rating) {
    const rateBadge = document.createElement('span');
    rateBadge.className = 'badge-rating';
    rateBadge.textContent = `★${item.rating}`;
    thumbLink.append(rateBadge);
  }

  configureOpenLink(thumbLink, item, meta);

  const body = document.createElement('div');
  body.className = 'card-body';

  const titleLink = document.createElement('a');
  titleLink.className = 'card-title-btn';
  titleLink.textContent = item.title || autoTitleFromUrl(item.url);
  configureOpenLink(titleLink, item, meta);
  body.append(titleLink);

  if (item.memo) {
    const memo = document.createElement('p');
    memo.className = 'card-memo';
    memo.textContent = item.memo;
    body.append(memo);
  }

  if (item.tags && item.tags.length > 0) {
    const tagsWrap = document.createElement('div');
    tagsWrap.className = 'card-tags';
    for (const t of item.tags.slice(0, 4)) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'mini-tag';
      chip.textContent = `#${t}`;
      chip.addEventListener('click', () => {
        state.activeTag = state.activeTag === t ? '' : t;
        render();
      });
      tagsWrap.append(chip);
    }
    body.append(tagsWrap);
  }

  const footer = document.createElement('div');
  footer.className = 'card-footer';

  const actions = document.createElement('div');
  actions.className = 'card-actions';

  const favBtn = document.createElement('button');
  favBtn.type = 'button';
  favBtn.className = `card-act-btn${item.favorite ? ' fav-on' : ''}`;
  favBtn.textContent = item.favorite ? '♥' : '♡';
  favBtn.setAttribute('aria-label', item.favorite ? 'お気に入り解除' : 'お気に入り登録');
  favBtn.addEventListener('click', async () => {
    item.favorite = !item.favorite;
    await putItem(item);
    render();
  });

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'card-act-btn';
  editBtn.textContent = '✎';
  editBtn.setAttribute('aria-label', '編集');
  editBtn.addEventListener('click', () => openItemDialog(item));

  actions.append(favBtn, editBtn);
  footer.append(meta, actions);
  body.append(footer);
  article.append(thumbLink, body);
  return article;
}

function render() {
  const filtered = getFilteredItems();
  const total = state.items.length;
  els.statsLine.textContent =
    filtered.length === total
      ? `${total}件の保存`
      : `${filtered.length}件表示 / 全${total}件`;

  renderTagBar();
  els.clipList.replaceChildren();

  if (filtered.length === 0) {
    els.emptyState.hidden = false;
    if (total === 0) {
      els.emptyTitle.textContent = 'まだ保存がありません';
      els.emptyDesc.textContent = '右下の「＋」から1本ずつ追加するか、溜まったタブのURLをまとめてコピペで登録できます。データは100%この端末内だけに保存されます。';
    } else {
      els.emptyTitle.textContent = '条件に一致するアイテムがありません';
      els.emptyDesc.textContent = '検索キーワードやタグ絞り込みを解除して確認してみてください。';
    }
    return;
  }

  els.emptyState.hidden = true;
  const frag = document.createDocumentFragment();
  for (const item of filtered) {
    frag.append(buildCard(item));
  }
  els.clipList.append(frag);
}

/* ---------- Item Modal ---------- */
function renderRatingPicker() {
  els.ratingPicker.querySelectorAll('.star-btn').forEach((btn) => {
    const val = Number(btn.dataset.star);
    btn.classList.toggle('on', val <= state.selectedRating);
  });
}

function renderFavButton() {
  els.itemFav.setAttribute('aria-pressed', state.selectedFav ? 'true' : 'false');
  els.itemFav.textContent = state.selectedFav ? '♥ オン' : '♡ オフ';
}

function renderTagSuggestions() {
  els.tagSuggestions.replaceChildren();
  const topTags = getAllTagCounts().slice(0, 10);
  for (const [tag] of topTags) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mini-tag';
    b.textContent = `+ ${tag}`;
    b.addEventListener('click', () => {
      const current = parseTags(els.itemTags.value);
      if (!current.includes(tag)) current.push(tag);
      els.itemTags.value = current.join(' ');
    });
    els.tagSuggestions.append(b);
  }
}

function setThumbPreview(src) {
  if (src) {
    els.thumbPreview.src = src;
    els.thumbPreviewWrap.hidden = false;
  } else {
    els.thumbPreview.removeAttribute('src');
    els.thumbPreviewWrap.hidden = true;
  }
}

function openItemDialog(item = null, prefill = null) {
  els.itemForm.reset();
  els.itemUrl.classList.remove('user-invalid-fallback');
  els.itemUrl.setAttribute('aria-invalid', 'false');
  state.draftThumbData = '';

  if (item) {
    els.itemDialogTitle.textContent = 'アイテムを編集';
    els.itemId.value = item.id;
    els.itemUrl.value = item.url || '';
    els.itemTitle.value = item.title || '';
    els.itemTags.value = (item.tags || []).join(' ');
    els.itemMemo.value = item.memo || '';
    state.selectedRating = item.rating || 3;
    state.selectedFav = Boolean(item.favorite);
    if (item.thumb && item.thumb.startsWith('data:')) {
      state.draftThumbData = item.thumb;
      els.itemThumbUrl.value = '';
    } else {
      els.itemThumbUrl.value = item.thumb || '';
    }
    setThumbPreview(item.thumb || '');
    els.btnDeleteItem.hidden = false;
  } else {
    els.itemDialogTitle.textContent = 'アイテムを追加';
    els.itemId.value = '';
    if (prefill?.url) els.itemUrl.value = prefill.url;
    if (prefill?.title) els.itemTitle.value = prefill.title;
    state.selectedRating = 4;
    state.selectedFav = false;
    setThumbPreview('');
    els.btnDeleteItem.hidden = true;
  }

  renderRatingPicker();
  renderFavButton();
  renderTagSuggestions();
  els.itemDialog.showModal();
}

/* ---------- Random Modal ---------- */
function rollRandom() {
  const pool = getFilteredItems();
  if (pool.length === 0) {
    showToast('抽選できるアイテムがありません');
    return;
  }
  let pick = pool[Math.floor(Math.random() * pool.length)];
  if (pool.length > 1 && pick.id === state.currentRandomId) {
    pick = pool[(pool.indexOf(pick) + 1) % pool.length];
  }
  state.currentRandomId = pick.id;

  els.randomContent.replaceChildren();
  const wrap = document.createElement('div');
  wrap.className = 'random-card';

  const thumb = document.createElement('div');
  thumb.className = 'random-thumb';
  thumb.append(buildThumbElement(pick));

  const title = document.createElement('h2');
  title.className = 'random-title';
  title.textContent = pick.title;

  const meta = document.createElement('p');
  meta.className = 'hint';
  meta.textContent = `${getDomain(pick.url)} ・ ★${pick.rating || 3} ・ ${pick.viewCount || 0}回視聴`;

  wrap.append(thumb, title, meta);
  if (pick.memo) {
    const memo = document.createElement('p');
    memo.className = 'hint';
    memo.textContent = `メモ: ${pick.memo}`;
    wrap.append(memo);
  }
  els.randomContent.append(wrap);

  const safeUrl = normalizeSafeUrl(pick.url);
  if (safeUrl) {
    els.btnOpenRandom.href = getActionHref(safeUrl);
    if (state.settings.openMode === 'default') {
      els.btnOpenRandom.target = '_blank';
      els.btnOpenRandom.rel = 'noopener noreferrer';
    } else {
      els.btnOpenRandom.removeAttribute('target');
      els.btnOpenRandom.removeAttribute('rel');
    }
  } else {
    els.btnOpenRandom.href = '#';
  }

  if (!els.randomDialog.open) els.randomDialog.showModal();
}

/* ---------- Event Listeners ---------- */
function bindEvents() {
  els.searchInput.addEventListener('input', () => {
    state.search = els.searchInput.value;
    els.btnClearSearch.hidden = !state.search;
    render();
  });

  els.btnClearSearch.addEventListener('click', () => {
    state.search = '';
    els.searchInput.value = '';
    els.btnClearSearch.hidden = true;
    render();
  });

  els.sortSelect.addEventListener('change', () => {
    state.settings.sort = els.sortSelect.value;
    saveSettings(state.settings);
    render();
  });

  document.querySelectorAll('.quick-bar .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.filter = chip.dataset.filter;
      document.querySelectorAll('.quick-bar .chip').forEach((c) => {
        const active = c === chip;
        c.classList.toggle('active', active);
        c.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      render();
    });
  });

  els.btnViewToggle.addEventListener('click', () => {
    state.settings.viewMode = state.settings.viewMode === 'grid' ? 'list' : 'grid';
    saveSettings(state.settings);
    applySettings();
  });

  els.btnRandom.addEventListener('click', rollRandom);
  els.btnReroll.addEventListener('click', rollRandom);
  els.btnOpenRandom.addEventListener('click', (e) => {
    const item = state.items.find((i) => i.id === state.currentRandomId);
    if (!item) {
      e.preventDefault();
      return;
    }
    const safeUrl = normalizeSafeUrl(item.url);
    recordViewNonBlocking(item);
    if (state.settings.openMode === 'copy') {
      e.preventDefault();
      if (safeUrl && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(safeUrl)
          .then(() => showToast('URLをコピーしました'))
          .catch(() => showToast('コピーに失敗しました'));
      }
      els.randomDialog.close();
      render();
      return;
    }
    setTimeout(() => {
      if (els.randomDialog.open) els.randomDialog.close();
      render();
    }, 300);
  });

  els.btnPanicLock.addEventListener('click', lockApp);
  els.btnSettings.addEventListener('click', () => {
    applySettings();
    els.pinNewInput.value = '';
    els.settingsDialog.showModal();
  });

  els.fabAdd.addEventListener('click', () => openItemDialog());
  els.btnEmptyAdd.addEventListener('click', () => openItemDialog());
  els.btnQuickBulk.addEventListener('click', () => {
    els.bulkForm.reset();
    els.bulkDialog.showModal();
  });
  els.btnEmptyBulk.addEventListener('click', () => {
    els.bulkForm.reset();
    els.bulkDialog.showModal();
  });

  // Rating & Fav in item modal
  els.ratingPicker.addEventListener('click', (e) => {
    const btn = e.target.closest('.star-btn');
    if (!btn) return;
    state.selectedRating = Number(btn.dataset.star);
    renderRatingPicker();
  });

  els.itemFav.addEventListener('click', () => {
    state.selectedFav = !state.selectedFav;
    renderFavButton();
  });

  els.btnPasteUrl.addEventListener('click', async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt) {
        els.itemUrl.value = txt.trim();
        els.itemUrl.dispatchEvent(new Event('input', { bubbles: true }));
        showToast('URLを貼り付けました');
      }
    } catch {
      showToast('URL欄を長押ししてペーストしてください');
    }
  });

  els.itemThumbUrl.addEventListener('input', () => {
    state.draftThumbData = '';
    const safe = normalizeSafeUrl(els.itemThumbUrl.value);
    setThumbPreview(safe || '');
  });

  els.itemThumbFile.addEventListener('change', async () => {
    const file = els.itemThumbFile.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file);
      state.draftThumbData = dataUrl;
      els.itemThumbUrl.value = '';
      setThumbPreview(dataUrl);
      showToast('サムネ画像を圧縮保存しました');
    } catch (err) {
      showToast(err.message || '画像の処理に失敗しました');
    }
  });

  els.btnClearThumb.addEventListener('click', () => {
    state.draftThumbData = '';
    els.itemThumbUrl.value = '';
    els.itemThumbFile.value = '';
    setThumbPreview('');
  });

  els.itemForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const safeUrl = normalizeSafeUrl(els.itemUrl.value);
    if (!safeUrl) {
      els.itemUrl.classList.add('user-invalid-fallback');
      els.itemUrl.setAttribute('aria-invalid', 'true');
      els.itemUrl.focus();
      return;
    }

    const editId = els.itemId.value;
    const existing = editId ? state.items.find((i) => i.id === editId) : null;
    const thumb = state.draftThumbData || normalizeSafeUrl(els.itemThumbUrl.value) || '';
    const now = Date.now();

    const record = {
      id: existing ? existing.id : generateId(),
      url: safeUrl,
      title: els.itemTitle.value.trim() || autoTitleFromUrl(safeUrl),
      tags: parseTags(els.itemTags.value),
      memo: els.itemMemo.value.trim(),
      rating: state.selectedRating,
      favorite: state.selectedFav,
      thumb,
      viewCount: existing ? existing.viewCount || 0 : 0,
      lastViewedAt: existing ? existing.lastViewedAt || 0 : 0,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now
    };

    await putItem(record);
    if (existing) {
      const idx = state.items.findIndex((i) => i.id === record.id);
      if (idx >= 0) state.items[idx] = record;
      showToast('更新しました');
    } else {
      state.items.unshift(record);
      showToast('追加しました');
    }
    els.itemDialog.close();
    render();
  });

  els.btnDeleteItem.addEventListener('click', async () => {
    const id = els.itemId.value;
    if (!id) return;
    if (!window.confirm('このアイテムを削除しますか？')) return;
    await deleteItem(id);
    state.items = state.items.filter((i) => i.id !== id);
    els.itemDialog.close();
    render();
    showToast('削除しました');
  });

  // Bulk import
  els.bulkForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = els.bulkText.value || '';
    const matches = raw.match(/https?:\/\/[^\s<>"']+/g) || [];
    const uniqueUrls = [...new Set(matches.map(normalizeSafeUrl).filter(Boolean))];
    if (uniqueUrls.length === 0) {
      showToast('有効なURLが見つかりませんでした');
      return;
    }
    const existingSet = new Set(state.items.map((i) => i.url));
    const commonTags = parseTags(els.bulkTags.value);
    const now = Date.now();
    const toAdd = [];

    for (let idx = 0; idx < uniqueUrls.length; idx++) {
      const url = uniqueUrls[idx];
      if (existingSet.has(url)) continue;
      toAdd.push({
        id: generateId(),
        url,
        title: autoTitleFromUrl(url),
        tags: commonTags,
        memo: '',
        rating: 3,
        favorite: false,
        thumb: '',
        viewCount: 0,
        lastViewedAt: 0,
        createdAt: now - idx,
        updatedAt: now
      });
    }

    if (toAdd.length === 0) {
      showToast('すべて登録済みのURLでした');
      els.bulkDialog.close();
      return;
    }
    await putItemsBulk(toAdd);
    state.items = [...toAdd, ...state.items];
    els.bulkDialog.close();
    render();
    showToast(`${toAdd.length}件を一括登録しました`);
  });

  // Settings
  document.querySelectorAll('[data-open-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.openMode = btn.dataset.openMode;
      saveSettings(state.settings);
      applySettings();
      render();
      showToast('開き方を変更しました');
    });
  });

  document.querySelectorAll('[data-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.theme = btn.dataset.theme;
      saveSettings(state.settings);
      applySettings();
    });
  });

  els.btnSavePin.addEventListener('click', async () => {
    const pin = (els.pinNewInput.value || '').trim();
    if (!/^\d{4}$/.test(pin)) {
      showToast('4桁の数字を入力してください');
      return;
    }
    state.settings.pinHash = await hashPin(pin);
    saveSettings(state.settings);
    els.pinNewInput.value = '';
    applySettings();
    showToast('4桁PINロックを有効にしました');
  });

  els.btnRemovePin.addEventListener('click', () => {
    state.settings.pinHash = '';
    saveSettings(state.settings);
    applySettings();
    showToast('PINロックを解除しました');
  });

  els.btnExportJson.addEventListener('click', () => {
    const payload = {
      app: 'ClipVault',
      version: 1,
      exportedAt: new Date().toISOString(),
      items: state.items
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clipvault-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`バックアップを書き出しました (${state.items.length}件)`);
  });

  els.inputImportJson.addEventListener('change', async () => {
    const file = els.inputImportJson.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const incoming = Array.isArray(parsed) ? parsed : parsed.items;
      if (!Array.isArray(incoming)) throw new Error('不正なJSON形式です');
      const existingByUrl = new Map(state.items.map((i) => [i.url, i]));
      const toPut = [];
      for (const raw of incoming) {
        const safeUrl = normalizeSafeUrl(raw.url);
        if (!safeUrl || existingByUrl.has(safeUrl)) continue;
        toPut.push({
          id: raw.id || generateId(),
          url: safeUrl,
          title: String(raw.title || autoTitleFromUrl(safeUrl)),
          tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
          memo: String(raw.memo || ''),
          rating: Math.min(5, Math.max(1, Number(raw.rating) || 3)),
          favorite: Boolean(raw.favorite),
          thumb: typeof raw.thumb === 'string' && (raw.thumb.startsWith('data:image/') || normalizeSafeUrl(raw.thumb)) ? raw.thumb : '',
          viewCount: Number(raw.viewCount) || 0,
          lastViewedAt: Number(raw.lastViewedAt) || 0,
          createdAt: Number(raw.createdAt) || Date.now(),
          updatedAt: Date.now()
        });
      }
      await putItemsBulk(toPut);
      state.items = await getAllItems();
      render();
      showToast(`${toPut.length}件を復元しました`);
    } catch (err) {
      showToast(err.message || '復元に失敗しました');
    } finally {
      els.inputImportJson.value = '';
    }
  });

  // Keypad
  document.querySelector('.keypad').addEventListener('click', (e) => {
    const btn = e.target.closest('.key-btn');
    if (!btn) return;
    handleKeypad(btn.dataset.key);
  });

  // Auto-lock when returning from background
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && state.settings.pinHash) {
      lockApp();
    }
  });
}

/* ---------- URL Shortcut Hook (?add=1&url=...&title=...) ---------- */
function checkIncomingAddParams() {
  const params = new URLSearchParams(window.location.search);
  const urlParam = params.get('url');
  const titleParam = params.get('title') || '';
  if (params.get('add') === '1' || urlParam) {
    const cleanUrl = window.location.pathname;
    window.history.replaceState({}, '', cleanUrl);
    openItemDialog(null, { url: urlParam || '', title: titleParam });
  }
}

/* ---------- Service Worker ---------- */
function registerSW() {
  if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      reg.update().catch(() => {});
    }).catch(() => {});
  }
}

/* ---------- Init ---------- */
async function init() {
  setupDialogFallbacks();
  setupAriaValidationSync();
  applySettings();
  bindEvents();
  await requestPersistence();
  state.items = await getAllItems();
  render();
  if (state.settings.pinHash) {
    lockApp();
  }
  checkIncomingAddParams();
  registerSW();
}

init();
