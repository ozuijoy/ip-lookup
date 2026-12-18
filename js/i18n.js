/* 多語言：介面文字放在 i18n/<code>.json，缺字時退回英文。 */
(function () {
  'use strict';

  // code：檔名；tag：BCP 47（給 Intl 與 <html lang> 用）；name：語言自稱
  const LANGS = [
    { code: 'zh-TW', tag: 'zh-Hant-TW', name: '正體中文' },
    { code: 'en', tag: 'en', name: 'English' },
    { code: 'ja', tag: 'ja', name: '日本語' },
    { code: 'ko', tag: 'ko', name: '한국어' },
    { code: 'es', tag: 'es', name: 'Español' },
    { code: 'fr', tag: 'fr', name: 'Français' },
    { code: 'de', tag: 'de', name: 'Deutsch' },
    { code: 'pt', tag: 'pt-BR', name: 'Português' },
    { code: 'ru', tag: 'ru', name: 'Русский' },
    { code: 'vi', tag: 'vi', name: 'Tiếng Việt' },
    { code: 'th', tag: 'th', name: 'ไทย' },
    { code: 'id', tag: 'id', name: 'Bahasa Indonesia' }
  ];
  const FALLBACK = 'en';
  const STORE_KEY = 'ipq.lang';

  let dict = {};
  let fallbackDict = {};
  let current = LANGS[0];

  function find(code) {
    if (!code) return null;
    const c = String(code).toLowerCase();
    // 所有中文變體一律使用正體中文
    if (c === 'zh' || c.startsWith('zh-')) return LANGS[0];
    return LANGS.find(l => l.code.toLowerCase() === c) ||
           LANGS.find(l => l.code.toLowerCase() === c.split('-')[0]) || null;
  }

  function detect() {
    const q = new URLSearchParams(location.search).get('lang');
    const picked = find(q) || find(safeGet(STORE_KEY));
    if (picked) return picked;
    for (const l of (navigator.languages || [navigator.language])) {
      const m = find(l);
      if (m) return m;
    }
    return LANGS[0];
  }

  function safeGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  function safeSet(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* 無痕模式等 */ } }

  async function loadJson(code) {
    const res = await fetch(`i18n/${code}.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`i18n ${code}: HTTP ${res.status}`);
    return res.json();
  }

  async function setLanguage(code, persist) {
    const lang = find(code) || LANGS[0];
    try { dict = await loadJson(lang.code); } catch (e) { console.warn(e); dict = {}; }
    if (lang.code !== FALLBACK && !Object.keys(fallbackDict).length) {
      try { fallbackDict = await loadJson(FALLBACK); } catch (_) { fallbackDict = {}; }
    }
    current = lang;
    if (persist) safeSet(STORE_KEY, lang.code);
    document.documentElement.lang = lang.tag;
    apply();
    document.dispatchEvent(new CustomEvent('langchange', { detail: lang }));
  }

  function t(key, vars) {
    let s = dict[key] ?? fallbackDict[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
    return s;
  }

  function apply(root) {
    const r = root || document;
    r.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    r.querySelectorAll('[data-i18n-placeholder]').forEach(el => { el.placeholder = t(el.dataset.i18nPlaceholder); });
    document.title = t('appTitle');
  }

  window.I18N = {
    LANGS, detect, setLanguage, t, apply,
    get current() { return current; },
    get locale() { return current.tag; }
  };
})();
