/**
 * RSS Reader - Background Service Worker
 * Handles: feed fetching (raw text only), storage operations, periodic refresh.
 *
 * NOTE: Service Worker does NOT have DOMParser. All XML parsing (OPML, RSS, Atom)
 * is done in the Side Panel which has full DOM APIs. The SW only fetches raw text
 * and manages storage.
 */

import {
  getAllFeeds, saveFeed, removeFeed,
  getFeedArticles, saveArticles,
  markArticleRead, markArticleUnread, markFeedAllRead,
  getReadStatus, computeUnreadCount,
  getBookmarks, addBookmark, removeBookmark
} from '../lib/storage.js';

// --- Constants ---
const FETCH_TIMEOUT_MS = 15000;
const DEFAULT_REFRESH_MINUTES = 30;

// --- Lifecycle ---

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  await chrome.alarms.create('refreshFeeds', {
    periodInMinutes: DEFAULT_REFRESH_MINUTES
  });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'refreshFeeds') {
    // Notify panel to do the refresh (panel has DOMParser for XML parsing)
    try {
      await chrome.runtime.sendMessage({ type: 'alarmRefresh' });
    } catch {
      // Panel might not be open - that's fine
    }
  }
});

// --- Message Router ---

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handlers = {
    // Storage reads
    getFeeds: () => getAllFeeds(),
    getArticles: () => getFeedArticles(message.feedId),
    getReadStatus: () => getReadStatus(),

    // Network fetch (returns raw text, no XML parsing)
    fetchFeedRaw: () => fetchFeedRaw(message.feedUrl),

    // Storage writes (panel sends pre-parsed data)
    importFeeds: () => handleImportFeeds(message.feeds),
    saveFeedData: () => handleSaveFeedData(message.feedId, message.feedMeta, message.articles),
    saveFeedError: () => handleSaveFeedError(message.feedId, message.error),
    addFeedWithData: () => handleAddFeedWithData(message.feed, message.articles),
    removeFeed: () => handleRemoveFeed(message.feedId),
    updateFeedCategory: () => handleUpdateFeedCategory(message.feedId, message.category),

    // Read status
    markRead: () => handleMarkRead(message.articleId, message.feedId),
    markUnread: () => handleMarkUnread(message.articleId, message.feedId),
    markFeedAllRead: () => handleMarkFeedAllRead(message.feedId),

    // Bookmarks
    getBookmarks: () => getBookmarks(),
    addBookmark: () => addBookmark(message.article),
    removeBookmark: () => removeBookmark(message.articleId),
  };

  const handler = handlers[message.type];
  if (handler) {
    handler()
      .then(data => sendResponse({ success: true, data }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // async sendResponse
  }
});

// --- Core: Fetch raw feed text (no parsing) ---

async function fetchFeedRaw(feedUrl) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const feeds = await getAllFeeds();
    const feed = feeds[feedUrl];
    const headers = {};
    if (feed?.etag) headers['If-None-Match'] = feed.etag;
    if (feed?.lastModified) headers['If-Modified-Since'] = feed.lastModified;

    const response = await fetch(feedUrl, {
      signal: controller.signal,
      headers
    });

    if (response.status === 304) {
      return { notModified: true };
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const text = await response.text();

    return {
      notModified: false,
      text,
      etag: response.headers.get('ETag'),
      lastModified: response.headers.get('Last-Modified')
    };
  } finally {
    clearTimeout(timeout);
  }
}

// --- Storage handlers (receive pre-parsed data from panel) ---

async function handleImportFeeds(feedsList) {
  const existingFeeds = await getAllFeeds();
  let imported = 0;

  for (const pf of feedsList) {
    if (!existingFeeds[pf.xmlUrl]) {
      await saveFeed({
        id: pf.xmlUrl,
        title: pf.title,
        xmlUrl: pf.xmlUrl,
        htmlUrl: pf.htmlUrl,
        category: pf.category,
        addedAt: Date.now(),
        lastFetchedAt: null,
        lastError: null,
        etag: null,
        lastModified: null,
        unreadCount: 0
      });
      imported++;
    }
  }

  return { imported, total: feedsList.length };
}

async function handleSaveFeedData(feedId, feedMeta, articles) {
  // Merge new articles with existing
  const existing = await getFeedArticles(feedId);
  const existingIds = new Set(existing.map(a => a.id));
  const newArticles = articles.filter(a => !existingIds.has(a.id));
  const merged = [...newArticles, ...existing]
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, 200);

  await saveArticles(feedId, merged);

  // Update feed metadata
  const feeds = await getAllFeeds();
  const feed = feeds[feedId];
  if (feed) {
    feed.lastFetchedAt = Date.now();
    feed.lastError = null;
    if (feedMeta.etag) feed.etag = feedMeta.etag;
    if (feedMeta.lastModified) feed.lastModified = feedMeta.lastModified;
    if (feedMeta.title && feed.title === extractDomain(feedId)) {
      feed.title = feedMeta.title;
    }
    await saveFeed(feed);
    await computeUnreadCount(feedId);
  }

  return { newCount: newArticles.length };
}

async function handleSaveFeedError(feedId, error) {
  const feeds = await getAllFeeds();
  const feed = feeds[feedId];
  if (feed) {
    feed.lastError = error;
    feed.lastErrorAt = Date.now();
    await saveFeed(feed);
  }
  return { success: true };
}

async function handleAddFeedWithData(feed, articles) {
  await saveFeed(feed);
  if (articles && articles.length > 0) {
    await saveArticles(feed.id, articles.slice(0, 200));
  }
  return { success: true };
}

async function handleUpdateFeedCategory(feedId, category) {
  const feeds = await getAllFeeds();
  const feed = feeds[feedId];
  if (feed) {
    feed.category = category;
    await saveFeed(feed);
  }
  return { success: true };
}

async function handleRemoveFeed(feedId) {
  await removeFeed(feedId);
  return { success: true };
}

// --- Mark Read/Unread ---

async function handleMarkRead(articleId, feedId) {
  await markArticleRead(articleId);
  if (feedId) await computeUnreadCount(feedId);
  return { success: true };
}

async function handleMarkUnread(articleId, feedId) {
  await markArticleUnread(articleId);
  if (feedId) await computeUnreadCount(feedId);
  return { success: true };
}

async function handleMarkFeedAllRead(feedId) {
  await markFeedAllRead(feedId);
  await computeUnreadCount(feedId);
  return { success: true };
}

// --- Helpers ---

function extractDomain(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}
