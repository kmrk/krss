/**
 * Convenience wrapper around chrome.i18n.getMessage.
 * @param {string} key - Message key from _locales
 * @param {...string} substitutions - Placeholder values
 * @returns {string}
 */
export function t(key, ...substitutions) {
  return chrome.i18n.getMessage(key, substitutions) || key;
}

/**
 * Scan the DOM for elements with data-i18n attributes and replace
 * their textContent / title / placeholder with localized strings.
 *
 * Usage in HTML:
 *   <button data-i18n="refresh"></button>
 *   <button data-i18n-title="refresh"></button>
 *   <input data-i18n-placeholder="feedUrlPlaceholder">
 */
export function translateDOM(root = document) {
  root.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-title]').forEach(el => {
    el.title = t(el.dataset.i18nTitle);
  });
  root.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
}
