/**
 * RSS Reader - Side Panel UI
 * Single-page app with three views: feed list, article list, article content.
 *
 * All XML parsing (OPML, RSS, Atom) happens here in the panel,
 * because Service Worker does not have DOMParser.
 */

import { t, translateDOM } from '../lib/i18n.js';
import { parseOPML } from '../lib/opml-parser.js';
import { parseFeed, extractFeedTitle } from '../lib/feed-parser.js';

// --- State ---
let feeds = {};
let readStatus = {};
let bookmarks = {};
let currentView = 'feeds';
let currentFeedId = null;
let currentArticle = null;
let collapsedCategories = new Set();
let dragState = null; // { feedId, ghostEl, startX, startY, isDragging }

// --- DOM References ---
const $ = id => document.getElementById(id);

const dom = {
  toolbar: null, toolbarTitle: null,
  btnBack: null, btnRefresh: null, btnAdd: null, btnImport: null,
  btnMarkAllRead: null, btnOpenTab: null, btnMarkUnread: null, btnBookmark: null,
  addFeedBar: null, addFeedInput: null, addFeedCategory: null, addFeedConfirm: null, addFeedCancel: null,
  viewFeeds: null, viewArticles: null, viewContent: null, viewBookmarks: null,
  feedList: null, articleList: null, bookmarkList: null,
  articleTitle: null, articleMeta: null, articleBody: null,
  loadingOverlay: null,
  modalOverlay: null, modalTitle: null, modalBody: null, modalCancel: null, modalConfirm: null,
  fileInput: null,
  tabFeeds: null, tabBookmarks: null,
};

// --- Initialization ---

document.addEventListener('DOMContentLoaded', async () => {
  for (const key of Object.keys(dom)) {
    dom[key] = $(key.replace(/([A-Z])/g, '-$1').toLowerCase());
  }
  // Manual fixes for ids that don't match camelCase conversion
  dom.toolbarTitle = $('toolbar-title');
  dom.btnBack = $('btn-back');
  dom.btnRefresh = $('btn-refresh');
  dom.btnAdd = $('btn-add');
  dom.btnImport = $('btn-import');
  dom.btnMarkAllRead = $('btn-mark-all-read');
  dom.btnOpenTab = $('btn-open-tab');
  dom.btnMarkUnread = $('btn-mark-unread');
  dom.btnBookmark = $('btn-bookmark');
  dom.viewBookmarks = $('view-bookmarks');
  dom.bookmarkList = $('bookmark-list');
  dom.tabFeeds = $('tab-feeds');
  dom.tabBookmarks = $('tab-bookmarks');
  dom.addFeedBar = $('add-feed-bar');
  dom.addFeedInput = $('add-feed-input');
  dom.addFeedCategory = $('add-feed-category');
  dom.addFeedConfirm = $('add-feed-confirm');
  dom.addFeedCancel = $('add-feed-cancel');
  dom.viewFeeds = $('view-feeds');
  dom.viewArticles = $('view-articles');
  dom.viewContent = $('view-content');
  dom.feedList = $('feed-list');
  dom.articleList = $('article-list');
  dom.articleTitle = $('article-title');
  dom.articleMeta = $('article-meta');
  dom.articleBody = $('article-body');
  dom.loadingOverlay = $('loading-overlay');
  dom.modalOverlay = $('modal-overlay');
  dom.modalTitle = $('modal-title');
  dom.modalBody = $('modal-body');
  dom.modalCancel = $('modal-cancel');
  dom.modalConfirm = $('modal-confirm');
  dom.fileInput = $('file-input');

  translateDOM();
  setupEventListeners();
  await loadData();
  renderFeedList();
});

// --- Communication with service worker ---

async function sendMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (response?.success) {
        resolve(response.data);
      } else {
        reject(new Error(response?.error || 'Unknown error'));
      }
    });
  });
}

// --- Data Loading ---

async function loadData() {
  try {
    feeds = await sendMessage({ type: 'getFeeds' }) || {};
    readStatus = await sendMessage({ type: 'getReadStatus' }) || {};
    bookmarks = await sendMessage({ type: 'getBookmarks' }) || {};
  } catch (err) {
    console.error('Failed to load data:', err);
    feeds = {};
    readStatus = {};
    bookmarks = {};
  }
}

// --- Event Listeners ---

function setupEventListeners() {
  dom.btnBack.addEventListener('click', goBack);
  dom.btnRefresh.addEventListener('click', handleRefresh);
  dom.btnAdd.addEventListener('click', toggleAddFeedBar);
  dom.btnImport.addEventListener('click', () => dom.fileInput.click());
  dom.btnMarkAllRead.addEventListener('click', handleMarkFeedAllRead);
  dom.btnOpenTab.addEventListener('click', handleOpenInTab);
  dom.btnMarkUnread.addEventListener('click', handleMarkUnread);
  dom.btnBookmark.addEventListener('click', handleBookmark);

  dom.tabFeeds.addEventListener('click', () => switchTab('feeds'));
  dom.tabBookmarks.addEventListener('click', () => switchTab('bookmarks'));

  dom.addFeedConfirm.addEventListener('click', handleAddFeed);
  dom.addFeedCancel.addEventListener('click', () => {
    dom.addFeedBar.classList.add('hidden');
    dom.addFeedInput.value = '';
  });
  dom.addFeedInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleAddFeed();
    if (e.key === 'Escape') {
      dom.addFeedBar.classList.add('hidden');
      dom.addFeedInput.value = '';
    }
  });

  dom.fileInput.addEventListener('change', handleFileSelect);
  dom.modalCancel.addEventListener('click', hideModal);

  // Feed list: double-click or right-click on empty space for new category
  dom.feedList.addEventListener('dblclick', handleFeedListDblClick);
  dom.feedList.addEventListener('contextmenu', handleFeedListContextMenu);

  // Listen for messages from service worker
  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === 'alarmRefresh') {
      // Background alarm triggered - do refresh from panel (we have DOMParser)
      handleRefreshAll();
    }
  });
}

// --- Navigation ---

function navigateTo(view, params = {}) {
  currentView = view;

  dom.viewFeeds.classList.remove('active');
  dom.viewArticles.classList.remove('active');
  dom.viewContent.classList.remove('active');
  dom.viewBookmarks.classList.remove('active');

  // Reset toolbar buttons
  dom.btnBack.classList.add('hidden');
  dom.btnAdd.classList.add('hidden');
  dom.btnImport.classList.add('hidden');
  dom.btnRefresh.classList.add('hidden');
  dom.btnMarkAllRead.classList.add('hidden');
  dom.btnOpenTab.classList.add('hidden');
  dom.btnMarkUnread.classList.add('hidden');
  dom.btnBookmark.classList.add('hidden');
  dom.addFeedBar.classList.add('hidden');

  switch (view) {
    case 'feeds':
      dom.viewFeeds.classList.add('active');
      dom.toolbarTitle.textContent = t('allFeeds');
      dom.btnRefresh.classList.remove('hidden');
      dom.btnAdd.classList.remove('hidden');
      dom.btnImport.classList.remove('hidden');
      currentFeedId = null;
      currentArticle = null;
      break;

    case 'articles':
      dom.viewArticles.classList.add('active');
      dom.btnBack.classList.remove('hidden');
      dom.btnRefresh.classList.remove('hidden');
      dom.btnMarkAllRead.classList.remove('hidden');
      currentFeedId = params.feedId;
      currentArticle = null;
      dom.toolbarTitle.textContent = feeds[currentFeedId]?.title || '';
      renderArticleList(currentFeedId);
      break;

    case 'content':
      dom.viewContent.classList.add('active');
      dom.btnBack.classList.remove('hidden');
      dom.btnOpenTab.classList.remove('hidden');
      dom.btnMarkUnread.classList.remove('hidden');
      dom.btnBookmark.classList.remove('hidden');
      currentArticle = params.article;
      dom.toolbarTitle.textContent = '';
      renderArticleContent(currentArticle);
      updateBookmarkButton(currentArticle.id);
      break;
  }
}

// --- Tab Switching ---

let currentTab = 'feeds'; // 'feeds' | 'bookmarks'

function switchTab(tab) {
  currentTab = tab;
  dom.tabFeeds.classList.toggle('active', tab === 'feeds');
  dom.tabBookmarks.classList.toggle('active', tab === 'bookmarks');

  if (tab === 'feeds') {
    // Restore feeds tab: go back to feed list
    navigateTo('feeds');
    renderFeedList();
  } else if (tab === 'bookmarks') {
    // Show bookmarks view, hide toolbar extras
    dom.viewFeeds.classList.remove('active');
    dom.viewArticles.classList.remove('active');
    dom.viewContent.classList.remove('active');
    dom.viewBookmarks.classList.add('active');

    dom.btnBack.classList.add('hidden');
    dom.btnAdd.classList.add('hidden');
    dom.btnImport.classList.add('hidden');
    dom.btnRefresh.classList.add('hidden');
    dom.btnMarkAllRead.classList.add('hidden');
    dom.btnOpenTab.classList.add('hidden');
    dom.btnMarkUnread.classList.add('hidden');
    dom.btnBookmark.classList.add('hidden');
    dom.addFeedBar.classList.add('hidden');

    dom.toolbarTitle.textContent = t('bookmarks');
    currentView = 'bookmarks';
    currentFeedId = null;
    currentArticle = null;

    renderBookmarkList();
  }
}

// --- Rendering: Bookmark List ---

function renderBookmarkList() {
  const list = dom.bookmarkList;
  list.innerHTML = '';

  const entries = Object.entries(bookmarks).sort((a, b) => (b[1].savedAt || 0) - (a[1].savedAt || 0));

  if (entries.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
          <path d="M12 6h24a2 2 0 012 2v32l-14-7-14 7V8a2 2 0 012-2z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
        </svg>
        <p><strong>${t('noBookmarks')}</strong></p>
        <p>${t('noBookmarksHint')}</p>
      </div>
    `;
    return;
  }

  for (const [articleId, bk] of entries) {
    const item = document.createElement('div');
    item.className = 'bookmark-item';

    const date = formatDate(bk.savedAt);

    item.innerHTML = `
      <span class="bookmark-title">${escapeHtml(bk.title)}</span>
      <span class="bookmark-date">${date}</span>
      <button class="bookmark-remove" title="${t('unbookmark')}">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
        </svg>
      </button>
    `;

    // Click title area → open link
    item.addEventListener('click', (e) => {
      if (e.target.closest('.bookmark-remove')) return;
      if (bk.link) chrome.tabs.create({ url: bk.link });
    });

    // Remove button
    item.querySelector('.bookmark-remove').addEventListener('click', async (e) => {
      e.stopPropagation();
      await sendMessage({ type: 'removeBookmark', articleId });
      delete bookmarks[articleId];
      renderBookmarkList();
    });

    list.appendChild(item);
  }
}

function goBack() {
  if (currentView === 'content') {
    navigateTo('articles', { feedId: currentFeedId });
  } else if (currentView === 'articles') {
    navigateTo('feeds');
    renderFeedList();
  }
}

// --- Feed Fetch + Parse (in panel, since we have DOMParser) ---

const CONCURRENT_FETCHES = 5;

/**
 * Fetch a single feed: SW fetches raw text, panel parses XML.
 */
async function fetchAndParseFeed(feedUrl) {
  const raw = await sendMessage({ type: 'fetchFeedRaw', feedUrl });
  if (raw.notModified) {
    return { notModified: true };
  }

  const articles = parseFeed(raw.text, feedUrl);
  const feedTitle = extractFeedTitle(raw.text);

  return {
    notModified: false,
    articles,
    feedTitle,
    etag: raw.etag,
    lastModified: raw.lastModified
  };
}

/**
 * Refresh a single feed: fetch, parse, save.
 */
async function refreshSingleFeed(feedUrl) {
  try {
    const result = await fetchAndParseFeed(feedUrl);
    if (result.notModified) return;

    await sendMessage({
      type: 'saveFeedData',
      feedId: feedUrl,
      feedMeta: {
        etag: result.etag,
        lastModified: result.lastModified,
        title: result.feedTitle
      },
      articles: result.articles
    });
  } catch (err) {
    await sendMessage({
      type: 'saveFeedError',
      feedId: feedUrl,
      error: err.message
    }).catch(() => { });
  }
}

/**
 * Refresh all feeds with concurrency control.
 */
async function handleRefreshAll() {
  const feedUrls = Object.keys(feeds);
  if (feedUrls.length === 0) return;

  let index = 0;
  const worker = async () => {
    while (index < feedUrls.length) {
      const url = feedUrls[index++];
      await refreshSingleFeed(url);
    }
  };

  const workers = Array.from(
    { length: Math.min(CONCURRENT_FETCHES, feedUrls.length) },
    () => worker()
  );
  await Promise.allSettled(workers);

  await loadData();
  if (currentView === 'feeds') renderFeedList();
  if (currentView === 'articles' && currentFeedId) renderArticleList(currentFeedId);
}

// --- Rendering: Feed List ---

function renderFeedList() {
  const feedList = dom.feedList;
  feedList.innerHTML = '';

  const feedArray = Object.values(feeds);
  if (feedArray.length === 0) {
    feedList.innerHTML = `
      <div class="empty-state">
        <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
          <rect x="8" y="8" width="32" height="32" rx="4" stroke="currentColor" stroke-width="2"/>
          <path d="M16 20h16M16 26h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        </svg>
        <p><strong>${t('noFeeds')}</strong></p>
        <p>${t('noFeedsHint')}</p>
      </div>
    `;
    return;
  }

  // Group by category
  const categories = {};
  const uncategorizedFeeds = [];
  const uncatLabel = t('uncategorized');
  for (const feed of feedArray) {
    const cat = feed.category || '';
    if (!cat || cat === uncatLabel || cat === 'Uncategorized') {
      uncategorizedFeeds.push(feed);
    } else {
      if (!categories[cat]) categories[cat] = [];
      categories[cat].push(feed);
    }
  }

  const sortedCats = Object.keys(categories).sort();

  // Also include manually created empty categories
  for (const emptyCat of emptyCategories) {
    if (!categories[emptyCat]) {
      sortedCats.push(emptyCat);
      categories[emptyCat] = [];
    }
  }
  sortedCats.sort();

  for (const catName of sortedCats) {
    const catFeeds = categories[catName];
    const catUnread = catFeeds.reduce((sum, f) => sum + (f.unreadCount || 0), 0);
    const isCollapsed = collapsedCategories.has(catName);

    const header = document.createElement('div');
    header.className = 'category-header' + (isCollapsed ? ' collapsed' : '');
    header.dataset.category = catName;
    header.innerHTML = `
      <span class="collapse-icon">▼</span>
      <span>${escapeHtml(catName)}</span>
      ${catUnread > 0 ? `<span class="category-unread">${catUnread}</span>` : ''}
    `;
    header.addEventListener('click', () => {
      if (dragState?.isDragging) return; // ignore click after drag
      if (collapsedCategories.has(catName)) {
        collapsedCategories.delete(catName);
      } else {
        collapsedCategories.add(catName);
      }
      renderFeedList();
    });

    feedList.appendChild(header);

    const feedsContainer = document.createElement('div');
    feedsContainer.className = 'category-feeds' + (isCollapsed ? ' collapsed' : '');

    catFeeds.sort((a, b) => a.title.localeCompare(b.title));

    for (const feed of catFeeds) {
      feedsContainer.appendChild(createFeedItem(feed));
    }

    feedList.appendChild(feedsContainer);
  }

  // Render uncategorized feeds directly at root level (no header)
  if (uncategorizedFeeds.length > 0) {
    uncategorizedFeeds.sort((a, b) => a.title.localeCompare(b.title));
    for (const feed of uncategorizedFeeds) {
      feedList.appendChild(createFeedItem(feed));
    }
  }
}

// --- Feed Item Factory ---

function createFeedItem(feed) {
  const item = document.createElement('div');
  item.className = 'feed-item';
  item.dataset.feedId = feed.id;

  const domain = extractDomain(feed.htmlUrl || feed.xmlUrl);
  const faviconUrl = `https://www.google.com/s2/favicons?domain=${domain}&sz=32`;

  let badges = '';
  if (feed.unreadCount > 0) {
    badges += `<span class="unread-badge">${feed.unreadCount}</span>`;
  }
  if (feed.lastError) {
    badges += `<span class="feed-error" title="${escapeHtml(feed.lastError)}">!</span>`;
  }

  item.innerHTML = `
    <img class="favicon" src="${faviconUrl}" alt="" loading="lazy" onerror="this.style.display='none'">
    <span class="feed-title">${escapeHtml(feed.title)}</span>
    ${badges}
  `;

  // Custom drag via mousedown
  item.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    dragState = {
      feedId: feed.id,
      feedTitle: feed.title,
      ghostEl: null,
      startX: e.clientX,
      startY: e.clientY,
      isDragging: false,
      sourceItem: item
    };
  });

  item.addEventListener('click', (e) => {
    if (dragState?.isDragging) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    navigateTo('articles', { feedId: feed.id });
  });

  item.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    showFeedContextMenu(e, feed);
  });

  return item;
}

// --- Custom Drag & Drop (mouse events) ---

document.addEventListener('mousemove', (e) => {
  if (!dragState) return;

  const dx = e.clientX - dragState.startX;
  const dy = e.clientY - dragState.startY;

  // Start dragging after 5px movement threshold
  if (!dragState.isDragging) {
    if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
    dragState.isDragging = true;
    dragState.sourceItem.classList.add('dragging');
    document.body.classList.add('dragging-feed');

    // Create ghost element
    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost';
    ghost.textContent = dragState.feedTitle;
    document.body.appendChild(ghost);
    dragState.ghostEl = ghost;
  }

  // Move ghost
  if (dragState.ghostEl) {
    dragState.ghostEl.style.left = e.clientX + 12 + 'px';
    dragState.ghostEl.style.top = e.clientY - 10 + 'px';
  }

  // Highlight category header under cursor
  const headers = document.querySelectorAll('.category-header');
  for (const h of headers) {
    const rect = h.getBoundingClientRect();
    if (e.clientX >= rect.left && e.clientX <= rect.right &&
      e.clientY >= rect.top && e.clientY <= rect.bottom) {
      h.classList.add('drag-over');
    } else {
      h.classList.remove('drag-over');
    }
  }
});

document.addEventListener('mouseup', (e) => {
  if (!dragState) return;

  const wasDragging = dragState.isDragging;

  if (wasDragging) {
    // Find which category header is under the cursor
    const headers = document.querySelectorAll('.category-header');
    let targetCategory = null;

    for (const h of headers) {
      h.classList.remove('drag-over');
      const rect = h.getBoundingClientRect();
      if (e.clientX >= rect.left && e.clientX <= rect.right &&
        e.clientY >= rect.top && e.clientY <= rect.bottom) {
        targetCategory = h.dataset.category;
      }
    }

    // If dropped outside any header, move to root level (no category)
    if (!targetCategory) {
      targetCategory = '';
    }

    moveFeedToCategory(dragState.feedId, targetCategory);

    // Cleanup ghost
    if (dragState.ghostEl) {
      dragState.ghostEl.remove();
    }
    dragState.sourceItem?.classList.remove('dragging');
    document.body.classList.remove('dragging-feed');
  }

  // Delay clearing so click handler can check isDragging
  const ds = dragState;
  dragState = null;
  if (wasDragging) {
    setTimeout(() => { ds.isDragging = false; }, 0);
  }
});

// --- Drag & Drop: Move feed to a category ---

async function moveFeedToCategory(feedId, category) {
  try {
    await sendMessage({ type: 'updateFeedCategory', feedId, category });
    await loadData();
    renderFeedList();
  } catch (err) {
    console.error('Failed to move feed:', err);
  }
}

// --- New Category via double-click / right-click ---

function handleFeedListDblClick(e) {
  // Trigger on any empty space in feed list (not on feed items or category headers)
  if (e.target.closest('.feed-item') || e.target.closest('.category-header')) return;
  promptNewCategory();
}

function handleFeedListContextMenu(e) {
  // Only trigger on empty space (not on feed items or category headers)
  if (e.target.closest('.feed-item') || e.target.closest('.category-header')) return;
  e.preventDefault();

  const existing = document.querySelector('.context-menu');
  if (existing) existing.remove();

  const menu = document.createElement('div');
  menu.className = 'context-menu';
  menu.style.cssText = `
    position: fixed;
    top: ${e.clientY}px;
    left: ${e.clientX}px;
    background: var(--bg-primary);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow-md);
    z-index: 200;
    min-width: 150px;
    padding: 4px 0;
  `;

  const el = document.createElement('div');
  el.style.cssText = `padding: 6px 12px; font-size: 12px; cursor: pointer; color: var(--text-primary);`;
  el.textContent = t('newCategory');
  el.addEventListener('mouseenter', () => el.style.background = 'var(--bg-hover)');
  el.addEventListener('mouseleave', () => el.style.background = '');
  el.addEventListener('click', () => {
    menu.remove();
    promptNewCategory();
  });
  menu.appendChild(el);
  document.body.appendChild(menu);

  const closeMenu = (ev) => {
    if (!menu.contains(ev.target)) {
      menu.remove();
      document.removeEventListener('click', closeMenu);
    }
  };
  setTimeout(() => document.addEventListener('click', closeMenu), 0);
}

async function promptNewCategory() {
  const name = prompt(t('newCategoryPrompt'));
  if (!name || !name.trim()) return;
  const catName = name.trim();

  // Create an empty category by checking if it already exists
  const feedArray = Object.values(feeds);
  const existingCats = new Set(feedArray.map(f => f.category || t('uncategorized')));
  if (existingCats.has(catName)) {
    // Already exists, just make sure it's visible (un-collapse)
    collapsedCategories.delete(catName);
    renderFeedList();
    return;
  }

  // We can't create a truly empty category in storage (categories are derived from feeds)
  // But we can store empty categories in a local set so they show up
  emptyCategories.add(catName);
  renderFeedList();
}

// Track manually created empty categories (no feeds yet)
let emptyCategories = new Set();

// --- Rendering: Article List ---

async function renderArticleList(feedId) {
  const articleList = dom.articleList;
  articleList.innerHTML = `<div class="loading-inline"><div class="spinner"></div><span>${t('loading')}</span></div>`;

  try {
    const articles = await sendMessage({ type: 'getArticles', feedId });
    readStatus = await sendMessage({ type: 'getReadStatus' }) || {};

    articleList.innerHTML = '';

    if (!articles || articles.length === 0) {
      articleList.innerHTML = `
        <div class="empty-state">
          <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
            <path d="M12 16h24M12 24h18M12 32h12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </svg>
          <p><strong>${t('noArticles')}</strong></p>
          <p>${t('noArticlesHint')}</p>
        </div>
      `;
      return;
    }

    for (const article of articles) {
      const isRead = !!readStatus[article.id];
      const item = document.createElement('div');
      item.className = 'article-item' + (isRead ? ' read' : ' unread');
      item.dataset.articleId = article.id;

      const date = formatDate(article.publishedAt);

      item.innerHTML = `
        <div class="article-title-row">
          ${!isRead ? '<span class="unread-dot"></span>' : ''}
          <span class="article-title">${escapeHtml(article.title)}</span>
        </div>
        <div class="article-meta">${date}${article.author ? ' · ' + escapeHtml(article.author) : ''}</div>
        ${article.snippet ? `<div class="article-snippet">${escapeHtml(article.snippet)}</div>` : ''}
      `;

      item.addEventListener('click', async () => {
        if (!readStatus[article.id]) {
          readStatus[article.id] = Date.now();
          await sendMessage({ type: 'markRead', articleId: article.id, feedId });
          if (feeds[feedId]) {
            feeds[feedId].unreadCount = Math.max(0, (feeds[feedId].unreadCount || 0) - 1);
          }
          item.classList.remove('unread');
          item.classList.add('read');
          const dot = item.querySelector('.unread-dot');
          if (dot) dot.remove();
        }
        navigateTo('content', { article });
      });

      articleList.appendChild(item);
    }
  } catch (err) {
    articleList.innerHTML = `<div class="error-banner">${escapeHtml(err.message)}</div>`;
  }
}

// --- Rendering: Article Content ---

function renderArticleContent(article) {
  dom.articleTitle.textContent = article.title;

  const date = formatDate(article.publishedAt);
  const parts = [date];
  if (article.author) parts.push(article.author);
  const feedTitle = feeds[article.feedId]?.title;
  if (feedTitle) parts.push(feedTitle);
  dom.articleMeta.textContent = parts.join(' · ');

  dom.articleBody.innerHTML = sanitizeHTML(article.content);

  dom.articleBody.querySelectorAll('a').forEach(a => {
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  });

  dom.viewContent.scrollTop = 0;
}

// --- HTML Sanitizer ---

const ALLOWED_TAGS = new Set([
  'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'a', 'img', 'figure', 'figcaption',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'blockquote', 'pre', 'code', 'em', 'strong', 'b', 'i', 'u', 's',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'div', 'span', 'sup', 'sub', 'abbr', 'details', 'summary'
]);

const ALLOWED_ATTRS = {
  'a': ['href', 'title'],
  'img': ['src', 'alt', 'width', 'height'],
  'td': ['colspan', 'rowspan'],
  'th': ['colspan', 'rowspan'],
  'abbr': ['title'],
};

function sanitizeHTML(html) {
  if (!html) return '<p style="color:var(--text-muted)"><em>' + t('noArticles') + '</em></p>';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  cleanNode(doc.body);
  return doc.body.innerHTML;
}

function cleanNode(node) {
  const children = Array.from(node.childNodes);
  for (const child of children) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = child.tagName.toLowerCase();
      if (!ALLOWED_TAGS.has(tag)) {
        while (child.firstChild) {
          node.insertBefore(child.firstChild, child);
        }
        node.removeChild(child);
      } else {
        const allowedAttrs = ALLOWED_ATTRS[tag] || [];
        for (const attr of Array.from(child.attributes)) {
          if (!allowedAttrs.includes(attr.name)) {
            child.removeAttribute(attr.name);
          }
        }
        if (child.hasAttribute('href')) {
          const href = child.getAttribute('href');
          if (href.trim().toLowerCase().startsWith('javascript:')) {
            child.setAttribute('href', '#');
          }
          child.setAttribute('target', '_blank');
          child.setAttribute('rel', 'noopener noreferrer');
        }
        if (child.hasAttribute('src')) {
          const src = child.getAttribute('src');
          if (src.trim().toLowerCase().startsWith('javascript:')) {
            child.removeAttribute('src');
          }
        }
        cleanNode(child);
      }
    }
  }
}

// --- Handlers ---

async function handleRefresh() {
  dom.btnRefresh.classList.add('spinning');

  try {
    if (currentView === 'articles' && currentFeedId) {
      // Refresh single feed
      await refreshSingleFeed(currentFeedId);
      await loadData();
      renderArticleList(currentFeedId);
    } else {
      // Refresh all feeds
      await handleRefreshAll();
    }
  } catch (err) {
    console.error('Refresh failed:', err);
  } finally {
    dom.btnRefresh.classList.remove('spinning');
  }
}

function toggleAddFeedBar() {
  const isHidden = dom.addFeedBar.classList.contains('hidden');
  if (isHidden) {
    dom.addFeedBar.classList.remove('hidden');
    populateCategorySelect();
    dom.addFeedInput.focus();
  } else {
    dom.addFeedBar.classList.add('hidden');
    dom.addFeedInput.value = '';
  }
}

function populateCategorySelect() {
  const select = dom.addFeedCategory;
  select.innerHTML = '';
  const feedArray = Object.values(feeds);
  const cats = new Set(feedArray.map(f => f.category || t('uncategorized')));
  for (const c of emptyCategories) cats.add(c);
  const sorted = [...cats].sort();
  for (const cat of sorted) {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = cat;
    select.appendChild(opt);
  }
  // Add "New Category" option
  const newOpt = document.createElement('option');
  newOpt.value = '__new__';
  newOpt.textContent = '+ ' + t('newCategory');
  select.appendChild(newOpt);

  select.addEventListener('change', () => {
    if (select.value === '__new__') {
      const name = prompt(t('newCategoryPrompt'));
      if (name && name.trim()) {
        const catName = name.trim();
        // Add new option and select it
        const opt = document.createElement('option');
        opt.value = catName;
        opt.textContent = catName;
        select.insertBefore(opt, select.lastElementChild);
        select.value = catName;
        emptyCategories.add(catName);
      } else {
        select.value = sorted[0] || t('uncategorized');
      }
    }
  }, { once: false });
}

async function handleAddFeed() {
  const url = dom.addFeedInput.value.trim();
  if (!url) return;

  try {
    new URL(url);
  } catch {
    alert(t('invalidUrl'));
    return;
  }

  dom.addFeedBar.classList.add('hidden');
  showLoading();

  try {
    // Fetch raw text via SW, parse here in panel
    const raw = await sendMessage({ type: 'fetchFeedRaw', feedUrl: url });
    if (raw.notModified) throw new Error('Empty response');

    const articles = parseFeed(raw.text, url);
    const feedTitle = extractFeedTitle(raw.text) || extractDomain(url);

    const feed = {
      id: url,
      title: feedTitle,
      xmlUrl: url,
      htmlUrl: '',
      category: dom.addFeedCategory.value === '__new__' ? t('uncategorized') : (dom.addFeedCategory.value || t('uncategorized')),
      addedAt: Date.now(),
      lastFetchedAt: Date.now(),
      lastError: null,
      etag: raw.etag,
      lastModified: raw.lastModified,
      unreadCount: articles.length
    };

    await sendMessage({ type: 'addFeedWithData', feed, articles });
    dom.addFeedInput.value = '';
    await loadData();
    renderFeedList();
  } catch (err) {
    alert(err.message);
  } finally {
    hideLoading();
  }
}

async function handleFileSelect(e) {
  const file = e.target.files[0];
  if (!file) return;

  try {
    const text = await file.text();
    // Parse OPML here in panel (we have DOMParser)
    const { feeds: parsedFeeds } = parseOPML(text);

    showModal(
      t('importConfirmTitle'),
      createImportPreview(parsedFeeds),
      async () => {
        showLoading();
        try {
          // Send pre-parsed feeds array to SW for storage
          const result = await sendMessage({ type: 'importFeeds', feeds: parsedFeeds });
          await loadData();
          renderFeedList();
          hideModal();
        } catch (err) {
          alert(err.message);
        } finally {
          hideLoading();
        }
      }
    );
  } catch (err) {
    alert(err.message);
  }

  dom.fileInput.value = '';
}

function createImportPreview(parsedFeeds) {
  let html = `<p>${t('importConfirmBody', String(parsedFeeds.length))}</p>`;
  html += '<div class="feed-preview-list">';
  for (const feed of parsedFeeds.slice(0, 50)) {
    html += `<div class="feed-preview-item">${escapeHtml(feed.title)}</div>`;
  }
  if (parsedFeeds.length > 50) {
    html += `<div class="feed-preview-item">... +${parsedFeeds.length - 50} more</div>`;
  }
  html += '</div>';
  return html;
}

async function handleMarkFeedAllRead() {
  if (!currentFeedId) return;
  try {
    await sendMessage({ type: 'markFeedAllRead', feedId: currentFeedId });
    await loadData();
    renderArticleList(currentFeedId);
  } catch (err) {
    console.error('Mark all read failed:', err);
  }
}

function handleOpenInTab() {
  if (currentArticle?.link) {
    chrome.tabs.create({ url: currentArticle.link });
  }
}

async function handleMarkUnread() {
  if (!currentArticle) return;
  try {
    await sendMessage({ type: 'markUnread', articleId: currentArticle.id, feedId: currentArticle.feedId });
    delete readStatus[currentArticle.id];
    if (feeds[currentArticle.feedId]) {
      feeds[currentArticle.feedId].unreadCount = (feeds[currentArticle.feedId].unreadCount || 0) + 1;
    }
  } catch (err) {
    console.error('Mark unread failed:', err);
  }
}

async function handleBookmark() {
  if (!currentArticle) return;
  try {
    if (bookmarks[currentArticle.id]) {
      await sendMessage({ type: 'removeBookmark', articleId: currentArticle.id });
      delete bookmarks[currentArticle.id];
    } else {
      await sendMessage({ type: 'addBookmark', article: currentArticle });
      bookmarks[currentArticle.id] = { title: currentArticle.title, link: currentArticle.link, savedAt: Date.now() };
    }
    updateBookmarkButton(currentArticle.id);
  } catch (err) {
    console.error('Bookmark toggle failed:', err);
  }
}

function updateBookmarkButton(articleId) {
  const isBookmarked = !!bookmarks[articleId];
  const svg = dom.btnBookmark.querySelector('svg path');
  if (svg) {
    svg.setAttribute('fill', isBookmarked ? 'currentColor' : 'none');
  }
  dom.btnBookmark.title = t(isBookmarked ? 'unbookmark' : 'bookmark');
}

// --- Feed Context Menu ---

function showFeedContextMenu(e, feed) {
  const existing = document.querySelector('.context-menu');
  if (existing) existing.remove();

  const menu = document.createElement('div');
  menu.className = 'context-menu';
  menu.style.cssText = `
    position: fixed;
    top: ${e.clientY}px;
    left: ${e.clientX}px;
    background: var(--bg-primary);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow-md);
    z-index: 200;
    min-width: 150px;
    padding: 4px 0;
  `;

  const items = [
    { label: t('markAllRead'), action: () => markFeedAllReadFromMenu(feed.id) },
    { label: t('refresh'), action: () => refreshSingleFromMenu(feed.id) },
    { label: t('removeFeed'), action: () => removeFeedFromMenu(feed) },
  ];

  for (const item of items) {
    const el = document.createElement('div');
    el.style.cssText = `
      padding: 6px 12px;
      font-size: 12px;
      cursor: pointer;
      color: var(--text-primary);
    `;
    el.textContent = item.label;
    el.addEventListener('mouseenter', () => el.style.background = 'var(--bg-hover)');
    el.addEventListener('mouseleave', () => el.style.background = '');
    el.addEventListener('click', () => {
      menu.remove();
      item.action();
    });
    menu.appendChild(el);
  }

  document.body.appendChild(menu);

  const closeMenu = (ev) => {
    if (!menu.contains(ev.target)) {
      menu.remove();
      document.removeEventListener('click', closeMenu);
    }
  };
  setTimeout(() => document.addEventListener('click', closeMenu), 0);
}

async function markFeedAllReadFromMenu(feedId) {
  try {
    await sendMessage({ type: 'markFeedAllRead', feedId });
    await loadData();
    renderFeedList();
  } catch (err) {
    console.error(err);
  }
}

async function refreshSingleFromMenu(feedId) {
  try {
    await refreshSingleFeed(feedId);
    await loadData();
    renderFeedList();
  } catch (err) {
    console.error(err);
  }
}

function removeFeedFromMenu(feed) {
  showModal(
    t('removeFeed'),
    `<p>${t('removeFeedConfirm', feed.title)}</p>`,
    async () => {
      try {
        await sendMessage({ type: 'removeFeed', feedId: feed.id });
        await loadData();
        renderFeedList();
        hideModal();
      } catch (err) {
        console.error(err);
      }
    }
  );
}

// --- Modal ---

function showModal(title, bodyHtml, onConfirm) {
  dom.modalTitle.textContent = title;
  dom.modalBody.innerHTML = bodyHtml;
  dom.modalOverlay.classList.remove('hidden');

  const newConfirm = dom.modalConfirm.cloneNode(true);
  dom.modalConfirm.parentNode.replaceChild(newConfirm, dom.modalConfirm);
  dom.modalConfirm = newConfirm;
  dom.modalConfirm.textContent = t('confirm');
  dom.modalConfirm.addEventListener('click', onConfirm);
}

function hideModal() {
  dom.modalOverlay.classList.add('hidden');
}

// --- Loading ---

function showLoading() {
  dom.loadingOverlay.classList.remove('hidden');
}

function hideLoading() {
  dom.loadingOverlay.classList.add('hidden');
}

// --- Utilities ---

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function extractDomain(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function formatDate(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  const now = new Date();
  const diff = now - date;

  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  if (diff < 7 * 24 * 60 * 60 * 1000) {
    return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
