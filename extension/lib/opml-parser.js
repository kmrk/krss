/**
 * OPML Parser - parse and generate OPML format for RSS subscriptions.
 */

/**
 * Parse an OPML string into a structured array of feeds.
 * @param {string} opmlText - Raw OPML XML string
 * @returns {{ feeds: Array<{title: string, xmlUrl: string, htmlUrl: string, category: string}> }}
 */
export function parseOPML(opmlText) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(opmlText, 'text/xml');

  // Check for parse errors
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error('Invalid OPML: ' + parseError.textContent.slice(0, 100));
  }

  const feeds = [];
  const seen = new Set();

  // Find all outline elements with xmlUrl (these are feed entries)
  const outlines = doc.querySelectorAll('outline[xmlUrl]');

  for (const outline of outlines) {
    const xmlUrl = outline.getAttribute('xmlUrl')?.trim();
    if (!xmlUrl || seen.has(xmlUrl)) continue;
    seen.add(xmlUrl);

    // Determine category from parent outline
    const category = getCategoryPath(outline);

    const title = outline.getAttribute('title')?.trim()
      || outline.getAttribute('text')?.trim()
      || extractDomain(xmlUrl);

    const htmlUrl = outline.getAttribute('htmlUrl')?.trim() || '';

    feeds.push({ title, xmlUrl, htmlUrl, category });
  }

  return { feeds };
}

/**
 * Walk up the DOM to build a category path from parent outlines.
 * @param {Element} outline
 * @returns {string}
 */
function getCategoryPath(outline) {
  const parts = [];
  let parent = outline.parentElement;

  while (parent && parent.tagName === 'outline') {
    const name = parent.getAttribute('title')?.trim()
      || parent.getAttribute('text')?.trim();
    if (name) {
      parts.unshift(name);
    }
    parent = parent.parentElement;
  }

  return parts.join(' / ') || 'Uncategorized';
}

/**
 * Extract domain from a URL for fallback title.
 * @param {string} url
 * @returns {string}
 */
function extractDomain(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/**
 * Generate OPML XML string from a list of feeds (for export).
 * @param {Array<{title: string, xmlUrl: string, htmlUrl: string, category: string}>} feeds
 * @returns {string}
 */
export function generateOPML(feeds) {
  // Group feeds by category
  const categories = {};
  for (const feed of feeds) {
    const cat = feed.category || 'Uncategorized';
    if (!categories[cat]) categories[cat] = [];
    categories[cat].push(feed);
  }

  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<opml version="2.0">\n';
  xml += '  <head>\n';
  xml += '    <title>RSS Reader Export</title>\n';
  xml += '  </head>\n';
  xml += '  <body>\n';

  for (const [catName, catFeeds] of Object.entries(categories)) {
    xml += `    <outline text="${escapeXml(catName)}" title="${escapeXml(catName)}">\n`;
    for (const feed of catFeeds) {
      xml += `      <outline type="rss" text="${escapeXml(feed.title)}" title="${escapeXml(feed.title)}" xmlUrl="${escapeXml(feed.xmlUrl)}" htmlUrl="${escapeXml(feed.htmlUrl || '')}"/>\n`;
    }
    xml += '    </outline>\n';
  }

  xml += '  </body>\n';
  xml += '</opml>\n';
  return xml;
}

function escapeXml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
