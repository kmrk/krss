/**
 * Storage layer for RSS Reader extension.
 * Uses chrome.storage.local with per-feed article partitioning.
 *
 * Storage keys:
 *   "feeds"              -> { [feedId]: Feed }
 *   "articles::{feedId}" -> Article[]
 *   "readStatus"         -> { [articleId]: timestamp }
 *   "preferences"        -> { refreshIntervalMinutes, articlesPerFeed }
 */

const ARTICLES_PREFIX = 'articles::';
const MAX_ARTICLES_PER_FEED = 200;

// --- Low-level helpers ---

async function storageGet(keys) {
  return chrome.storage.local.get(keys);
}

async function storageSet(items) {
  return chrome.storage.local.set(items);
}

async function storageRemove(keys) {
  return chrome.storage.local.remove(keys);
}

// --- Feeds ---

export async function getAllFeeds() {
  const result = await storageGet('feeds');
  return result.feeds || {};
}

export async function saveFeed(feed) {
  const feeds = await getAllFeeds();
  feeds[feed.id] = feed;
  await storageSet({ feeds });
}

export async function removeFeed(feedId) {
  const feeds = await getAllFeeds();
  delete feeds[feedId];
  await storageSet({ feeds });
  // Also remove articles for this feed
  await storageRemove(ARTICLES_PREFIX + feedId);
  // Clean up read status for this feed's articles
  const readStatus = await getReadStatus();
  let changed = false;
  for (const key of Object.keys(readStatus)) {
    if (key.startsWith(feedId + '||')) {
      delete readStatus[key];
      changed = true;
    }
  }
  if (changed) {
    await storageSet({ readStatus });
  }
}

export async function saveAllFeeds(feeds) {
  await storageSet({ feeds });
}

// --- Articles ---

export async function getFeedArticles(feedId) {
  const key = ARTICLES_PREFIX + feedId;
  const result = await storageGet(key);
  return result[key] || [];
}

export async function saveArticles(feedId, articles) {
  const key = ARTICLES_PREFIX + feedId;
  // Enforce max articles per feed
  const trimmed = articles.slice(0, MAX_ARTICLES_PER_FEED);
  await storageSet({ [key]: trimmed });
}

// --- Read Status ---

export async function getReadStatus() {
  const result = await storageGet('readStatus');
  return result.readStatus || {};
}

export async function isArticleRead(articleId) {
  const status = await getReadStatus();
  return !!status[articleId];
}

export async function markArticleRead(articleId) {
  const status = await getReadStatus();
  status[articleId] = Date.now();
  await storageSet({ readStatus: status });
}

export async function markArticleUnread(articleId) {
  const status = await getReadStatus();
  delete status[articleId];
  await storageSet({ readStatus: status });
}

export async function markFeedAllRead(feedId) {
  const articles = await getFeedArticles(feedId);
  const status = await getReadStatus();
  const now = Date.now();
  for (const article of articles) {
    status[article.id] = now;
  }
  await storageSet({ readStatus: status });
}

/**
 * Compute and update the unread count for a feed.
 * Returns the unread count.
 */
export async function computeUnreadCount(feedId) {
  const articles = await getFeedArticles(feedId);
  const status = await getReadStatus();
  let unread = 0;
  for (const article of articles) {
    if (!status[article.id]) {
      unread++;
    }
  }
  // Update the feed's unread count
  const feeds = await getAllFeeds();
  if (feeds[feedId]) {
    feeds[feedId].unreadCount = unread;
    await storageSet({ feeds });
  }
  return unread;
}

/**
 * Recompute unread counts for all feeds.
 */
export async function recomputeAllUnreadCounts() {
  const feeds = await getAllFeeds();
  const status = await getReadStatus();
  for (const feedId of Object.keys(feeds)) {
    const articles = await getFeedArticles(feedId);
    let unread = 0;
    for (const article of articles) {
      if (!status[article.id]) {
        unread++;
      }
    }
    feeds[feedId].unreadCount = unread;
  }
  await storageSet({ feeds });
}

// --- Bookmarks ---

/**
 * Bookmarks are stored as { [articleId]: { title, link, savedAt } }
 * under the key "bookmarks".
 */
export async function getBookmarks() {
  const result = await storageGet('bookmarks');
  return result.bookmarks || {};
}

export async function addBookmark(article) {
  const bookmarks = await getBookmarks();
  bookmarks[article.id] = {
    title: article.title,
    link: article.link,
    savedAt: Date.now()
  };
  await storageSet({ bookmarks });
}

export async function removeBookmark(articleId) {
  const bookmarks = await getBookmarks();
  delete bookmarks[articleId];
  await storageSet({ bookmarks });
}

// --- Preferences ---

const DEFAULT_PREFERENCES = {
  refreshIntervalMinutes: 30,
  articlesPerFeed: 200
};

export async function getPreferences() {
  const result = await storageGet('preferences');
  return { ...DEFAULT_PREFERENCES, ...result.preferences };
}

export async function savePreferences(prefs) {
  const current = await getPreferences();
  await storageSet({ preferences: { ...current, ...prefs } });
}
