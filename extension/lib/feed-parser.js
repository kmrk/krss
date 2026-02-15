/**
 * RSS/Atom Feed Parser - normalizes RSS 2.0, Atom, and RSS 1.0 (RDF) feeds
 * into a unified article format.
 */

/**
 * Parse a feed XML string into normalized articles.
 * @param {string} feedXml - Raw XML string
 * @param {string} feedId - The feed's canonical ID (xmlUrl)
 * @returns {Array<Article>}
 */
export function parseFeed(feedXml, feedId) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(feedXml, 'text/xml');

  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error('Invalid feed XML');
  }

  const root = doc.documentElement;
  const rootTag = root.tagName.toLowerCase();

  if (rootTag === 'feed' || root.namespaceURI === 'http://www.w3.org/2005/Atom') {
    return parseAtom(doc, feedId);
  } else if (rootTag === 'rss') {
    return parseRSS2(doc, feedId);
  } else if (rootTag === 'rdf:rdf' || root.namespaceURI === 'http://www.w3.org/1999/02/22-rdf-syntax-ns#') {
    return parseRSS1(doc, feedId);
  }

  throw new Error('Unsupported feed format: ' + rootTag);
}

/**
 * Extract the feed title from XML.
 * @param {string} feedXml
 * @returns {string|null}
 */
export function extractFeedTitle(feedXml) {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(feedXml, 'text/xml');
    const root = doc.documentElement;
    const rootTag = root.tagName.toLowerCase();

    if (rootTag === 'feed') {
      return getTextContent(root, 'title');
    } else if (rootTag === 'rss') {
      const channel = root.querySelector('channel');
      return channel ? getTextContent(channel, 'title') : null;
    } else if (rootTag === 'rdf:rdf') {
      const channel = doc.querySelector('channel');
      return channel ? getTextContent(channel, 'title') : null;
    }
  } catch {
    // ignore
  }
  return null;
}

// --- RSS 2.0 ---

function parseRSS2(doc, feedId) {
  const items = doc.querySelectorAll('item');
  const articles = [];
  const now = Date.now();

  for (const item of items) {
    const guid = getTextContent(item, 'guid');
    const link = getTextContent(item, 'link');
    const localId = guid || link || '';
    if (!localId) continue;

    const contentEncoded = getTextContentNS(item, 'http://purl.org/rss/1.0/modules/content/', 'encoded');
    const description = getTextContent(item, 'description');
    const content = contentEncoded || description || '';

    const author = getTextContent(item, 'author')
      || getTextContentNS(item, 'http://purl.org/dc/elements/1.1/', 'creator')
      || '';

    const pubDateStr = getTextContent(item, 'pubDate');
    const publishedAt = parseDate(pubDateStr);

    articles.push({
      id: feedId + '||' + localId,
      feedId,
      title: getTextContent(item, 'title') || 'Untitled',
      link: link || '',
      content,
      snippet: makeSnippet(content),
      author,
      publishedAt: publishedAt || now,
      fetchedAt: now
    });
  }

  return articles;
}

// --- Atom ---

function parseAtom(doc, feedId) {
  const entries = doc.querySelectorAll('entry');
  const articles = [];
  const now = Date.now();

  for (const entry of entries) {
    const id = getTextContent(entry, 'id');
    const link = getAtomLink(entry);
    const localId = id || link || '';
    if (!localId) continue;

    const content = getTextContent(entry, 'content')
      || getTextContent(entry, 'summary')
      || '';

    const authorEl = entry.querySelector('author');
    const author = authorEl ? getTextContent(authorEl, 'name') || '' : '';

    const publishedStr = getTextContent(entry, 'published')
      || getTextContent(entry, 'updated');
    const publishedAt = parseDate(publishedStr);

    articles.push({
      id: feedId + '||' + localId,
      feedId,
      title: getTextContent(entry, 'title') || 'Untitled',
      link: link || '',
      content,
      snippet: makeSnippet(content),
      author,
      publishedAt: publishedAt || now,
      fetchedAt: now
    });
  }

  return articles;
}

// --- RSS 1.0 (RDF) ---

function parseRSS1(doc, feedId) {
  const items = doc.querySelectorAll('item');
  const articles = [];
  const now = Date.now();

  for (const item of items) {
    const link = getTextContent(item, 'link');
    const localId = link || item.getAttribute('rdf:about') || '';
    if (!localId) continue;

    const content = getTextContent(item, 'description')
      || getTextContentNS(item, 'http://purl.org/rss/1.0/modules/content/', 'encoded')
      || '';

    const author = getTextContentNS(item, 'http://purl.org/dc/elements/1.1/', 'creator') || '';
    const dateStr = getTextContentNS(item, 'http://purl.org/dc/elements/1.1/', 'date');
    const publishedAt = parseDate(dateStr);

    articles.push({
      id: feedId + '||' + localId,
      feedId,
      title: getTextContent(item, 'title') || 'Untitled',
      link: link || '',
      content,
      snippet: makeSnippet(content),
      author,
      publishedAt: publishedAt || now,
      fetchedAt: now
    });
  }

  return articles;
}

// --- Helpers ---

function getTextContent(parent, tagName) {
  // Try direct children first to avoid grabbing nested elements
  for (const child of parent.children) {
    if (child.localName === tagName) {
      return child.textContent?.trim() || '';
    }
  }
  return '';
}

function getTextContentNS(parent, ns, localName) {
  const el = parent.getElementsByTagNameNS(ns, localName);
  return el.length > 0 ? el[0].textContent?.trim() || '' : '';
}

function getAtomLink(entry) {
  // Prefer rel="alternate", then any link with href
  const links = entry.querySelectorAll('link');
  let fallback = '';
  for (const link of links) {
    const href = link.getAttribute('href');
    if (!href) continue;
    const rel = link.getAttribute('rel') || 'alternate';
    if (rel === 'alternate') return href;
    if (!fallback) fallback = href;
  }
  return fallback;
}

/**
 * Parse a date string (RFC 2822, ISO 8601, or common variations).
 * Returns Unix timestamp in ms, or null if unparseable.
 */
function parseDate(str) {
  if (!str) return null;
  const d = new Date(str);
  if (!isNaN(d.getTime())) return d.getTime();
  return null;
}

/**
 * Strip HTML tags and create a plain-text snippet.
 */
function makeSnippet(html, maxLen = 200) {
  if (!html) return '';
  // Strip HTML tags
  const text = html.replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen).trimEnd() + '...';
}
