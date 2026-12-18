(function () {
  'use strict';
  const { t } = I18N;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));

  const KEYS = { history: 'ipq.history', privacy: 'ipq.privacy', theme: 'ipq.theme', view: 'ipq.view', last: 'ipq.last' };
  const HISTORY_MAX = 30;
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* 忽略 */ } },
    del(k) { try { localStorage.removeItem(k); } catch (_) { /* 忽略 */ } }
  };

  const state = {
    result: null,       // { self, trace, geo, at }
    purity: null,
    purityFor: null,
    view: store.get(KEYS.view, 'cards'),
    batch: [],
    busy: false
  };

  /* ---------- 小工具 ---------- */
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg; el.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => { el.hidden = true; }, 1800);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); }
    catch (_) {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta);
      ta.select(); document.execCommand('copy'); ta.remove();
    }
    toast(t('copied'));
  }
  function countryName(cc) {
    if (!cc) return null;
    try { return new Intl.DisplayNames([I18N.locale], { type: 'region' }).of(cc.toUpperCase()); } catch (_) { return null; }
  }
  function fmtTime(date, tz) {
    try {
      return new Intl.DateTimeFormat(I18N.locale, {
        dateStyle: 'medium', timeStyle: 'medium', ...(tz ? { timeZone: tz } : {})
      }).format(date);
    } catch (_) { return date.toISOString(); }
  }
  function errText(e) {
    if (!e) return '';
    if (e.errors) return e.errors.map(x => `${x.source}: ${x.status ? 'HTTP ' + x.status : x.message}`).join(' · ');
    return e.status ? `HTTP ${e.status}` : (e.message || String(e));
  }

  /* ---------- 主題 ---------- */
  const THEMES = ['auto', 'light', 'dark'];
  const THEME_ICON = { auto: '◐', light: '☀', dark: '☾' };
  function applyTheme(th) {
    document.documentElement.dataset.theme = th;
    $('#themeIcon').textContent = THEME_ICON[th];
    const label = `${t('theme')}: ${t('theme_' + th)}`;
    $('#themeBtn').title = label; $('#themeBtn').setAttribute('aria-label', label);
  }

  /* ---------- 查詢 ---------- */
  function setStatus(msg, isErr) {
    const el = $('#status');
    el.textContent = msg || '';
    el.classList.toggle('err', !!isErr);
  }

  async function lookup(ip, opts = {}) {
    if (state.busy) return;
    state.busy = true;
    $('#formError').hidden = true;
    setBusy(true);
    setStatus(t('loading'));
    const onRetry = () => setStatus(t('retrying'));
    const self = !ip;
    try {
      let tr = null;
      let target = ip;
      if (self) {
        try { tr = await Sources.trace(onRetry); target = tr.ip; } catch (_) { tr = null; }
      }
      const g = await Sources.geo(target || '', onRetry);
      state.result = { self, trace: tr, geo: g, at: Date.now() };
      if (!store.get(KEYS.privacy, false)) store.set(KEYS.last, state.result);
      state.purity = null; state.purityFor = null;
      render();
      setStatus(`${t('lastUpdated')}: ${fmtTime(new Date())}`);
      if (!opts.noHistory) addHistory(g);
      updateUrl(self ? null : g.ip);
      if (!$('#panel-purity').hidden) runPurity();
    } catch (e) {
      setStatus(`${t('errorAllSources')} (${errText(e)})`, true);
    } finally {
      state.busy = false;
      setBusy(false);
    }
  }

  function setBusy(b) {
    ['#refreshBtn', '#myIpBtn', '#queryForm button[type=submit]'].forEach(s => { $(s).disabled = b; });
    $('#heroIp').classList.toggle('skeleton', b && !state.result);
  }

  function updateUrl(ip) {
    const u = new URL(location.href);
    if (ip) u.searchParams.set('ip', ip); else u.searchParams.delete('ip');
    history.replaceState(null, '', u);
  }

  /* ---------- 呈現 ---------- */
  function fieldList() {
    const r = state.result;
    if (!r) return [];
    const g = r.geo, tr = r.trace;
    const na = r.self ? null : t('notApplicable');
    const ts = tr && tr.ts ? new Date(parseFloat(tr.ts) * 1000) : null;
    const cName = countryName(g.countryCode) || g.country;
    const coords = g.lat !== null && g.lon !== null && g.lat !== undefined ? `${g.lat.toFixed(4)}, ${g.lon.toFixed(4)}` : null;
    let tzText = g.timezone || null;
    if (g.timezone) tzText = `${g.timezone} · ${fmtTime(new Date(), g.timezone)}`;
    return [
      { k: 'ip', v: g.ip, mono: true },
      { k: 'timestamp', v: ts ? `${fmtTime(ts)} (${Math.floor(ts.getTime() / 1000)})` : (na || fmtTime(new Date(r.at))) },
      { k: 'countryCode', v: g.countryCode ? g.countryCode.toUpperCase() : null },
      { k: 'country', v: cName },
      { k: 'region', v: g.region },
      { k: 'city', v: g.city },
      { k: 'latlon', v: coords },
      { k: 'timezone', v: tzText },
      { k: 'asn', v: g.asn ? `AS${g.asn}` : null },
      { k: 'org', v: g.org || g.isp },
      { k: 'iata', v: tr ? tr.colo : na, naFlag: !tr },
      { k: 'http', v: tr ? tr.http : na, naFlag: !tr },
      { k: 'tls', v: tr ? tr.tls : na, naFlag: !tr },
      { k: 'userAgent', v: r.self ? (tr && tr.uag) || navigator.userAgent : na, wide: true, naFlag: !r.self }
    ];
  }

  function render() {
    const r = state.result;
    if (!r) return;
    const g = r.geo;
    $('#heroIp').textContent = g.ip;
    $('#heroIp').classList.remove('skeleton');
    const loc = [g.city, g.region, countryName(g.countryCode) || g.country].filter(Boolean).join(', ');
    $('#heroLoc').textContent = loc;
    const flag = $('#flag');
    if (g.countryCode && /^[a-z]{2}$/i.test(g.countryCode)) {
      flag.src = `https://flagcdn.com/${g.countryCode.toLowerCase()}.svg`;
      flag.alt = countryName(g.countryCode) || g.countryCode;
      flag.hidden = false;
    } else flag.hidden = true;

    const list = fieldList();
    const box = $('#fields');
    box.className = `fields ${state.view}`;
    const val = f => f.v === null || f.v === undefined || f.v === ''
      ? `<span class="v na">—</span>`
      : `<span class="v${f.naFlag ? ' na' : ''}">${esc(f.v)}</span>`;
    if (state.view === 'table') {
      box.innerHTML = `<div class="table-wrap"><table class="tbl"><tbody>${list.map(f =>
        `<tr><td>${esc(t('f_' + f.k))}</td><td class="mono">${val(f)}</td></tr>`).join('')}</tbody></table></div>`;
    } else {
      box.innerHTML = list.map(f =>
        `<div class="f${f.wide ? ' wide' : ''}"><div class="k">${esc(t('f_' + f.k))}</div><div>${val(f)}</div></div>`).join('');
    }
    $$('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.view === state.view));

    const srcs = [`${t('geoSource')}: ${g._src}`];
    if (r.trace) srcs.push(`HTTP/TLS/IATA: ${r.trace._src}`);
    $('#sourceLine').textContent = srcs.join(' · ');

    renderMap(g);
  }

  function renderMap(g) {
    const frame = $('#mapFrame');
    const has = typeof g.lat === 'number' && typeof g.lon === 'number';
    $('#mapEmpty').hidden = has;
    frame.hidden = !has;
    $('#gmapLink').hidden = !has; $('#osmLink').hidden = !has;
    if (!has) { frame.removeAttribute('src'); return; }
    const d = 0.12;
    const bbox = [g.lon - d, g.lat - d * 0.6, g.lon + d, g.lat + d * 0.6].map(n => n.toFixed(5)).join(',');
    const src = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${g.lat},${g.lon}`;
    if (frame.getAttribute('src') !== src) frame.src = src;
    $('#gmapLink').href = `https://www.google.com/maps/search/?api=1&query=${g.lat},${g.lon}`;
    $('#osmLink').href = `https://www.openstreetmap.org/?mlat=${g.lat}&mlon=${g.lon}#map=11/${g.lat}/${g.lon}`;
  }

  function resultAsText() {
    return fieldList().map(f => `${t('f_' + f.k)}: ${f.v ?? '—'}`).join('\n');
  }

  /* ---------- 歷史 ---------- */
  function addHistory(g) {
    if (store.get(KEYS.privacy, false)) return;
    let h = store.get(KEYS.history, []).filter(x => x.ip !== g.ip);
    h.unshift({ ip: g.ip, cc: g.countryCode || '', city: g.city || '', at: Date.now() });
    store.set(KEYS.history, h.slice(0, HISTORY_MAX));
    renderHistory();
  }
  function renderHistory() {
    const h = store.get(KEYS.history, []);
    const ul = $('#historyList');
    if (!h.length) { ul.innerHTML = `<li class="hint" style="border:0">${esc(t('historyEmpty'))}</li>`; return; }
    ul.innerHTML = h.map(x => `<li><button type="button" data-ip="${esc(x.ip)}">
      <span class="h-ip">${esc(x.ip)}</span>
      <span class="h-meta">${esc([x.cc && x.cc.toUpperCase(), new Intl.DateTimeFormat(I18N.locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(x.at)].filter(Boolean).join(' · '))}</span>
    </button></li>`).join('');
  }

  /* ---------- 純淨度 ---------- */
  function currentIp() { return state.result && state.result.geo.ip; }

  async function runPurity() {
    const ip = currentIp();
    if (!ip) return;
    if (state.purityFor === ip && state.purity) { renderPurity(); return; }
    const btn = $('#purityRun');
    btn.disabled = true;
    $('#purityIp').textContent = ip;
    $('#purityLevel').textContent = t('loading');
    $('#gaugeNum').textContent = '…';
    $('#puritySources').innerHTML = '';
    $('#dnsblTable tbody').innerHTML = '';
    try {
      state.purity = await Sources.purity(ip);
      state.purityFor = ip;
      renderPurity();
    } finally { btn.disabled = false; }
  }

  function badge(state_, text) { return `<span class="badge ${state_}">${esc(text)}</span>`; }

  function levelOf(score) {
    if (score === null) return { key: 'purityUnknown', color: 'var(--muted)' };
    if (score >= 85) return { key: 'purityClean', color: 'var(--good)' };
    if (score >= 65) return { key: 'purityLow', color: 'var(--good)' };
    if (score >= 40) return { key: 'purityMedium', color: 'var(--warn)' };
    return { key: 'purityHigh', color: 'var(--bad)' };
  }

  function renderPurity() {
    const p = state.purity;
    if (!p) return;
    const lv = levelOf(p.score);
    const gauge = $('#gauge');
    gauge.style.setProperty('--p', p.score ?? 0);
    gauge.style.setProperty('--c', lv.color);
    $('#gaugeNum').textContent = p.score ?? '—';
    $('#purityLevel').textContent = t(lv.key);
    $('#purityLevel').style.color = lv.color;
    $('#purityIp').textContent = p.ip;

    const FLAG_ORDER = ['vpn', 'proxy', 'tor', 'datacenter', 'abuser', 'mobile', 'relay'];
    $('#puritySources').innerHTML = p.sources.map(s => {
      let body;
      if (!s.ok) {
        body = `<div class="kv"><span>${esc(t('sourceFailed'))}</span>${badge('mute', s.status ? 'HTTP ' + s.status : (s.error || 'error'))}</div>`;
      } else {
        body = FLAG_ORDER.filter(f => f in s.flags).map(f => {
          const on = s.flags[f];
          const cls = f === 'mobile' ? (on ? 'warn' : 'ok') : (on ? 'bad' : 'ok');
          return `<div class="kv"><span>${esc(t('flag_' + f))}</span>${badge(cls, on ? t('yes') : t('no'))}</div>`;
        }).join('');
        if (typeof s.riskScore === 'number') body += `<div class="kv"><span>${esc(t('riskScore'))}</span>${badge(s.riskScore >= 60 ? 'bad' : s.riskScore >= 25 ? 'warn' : 'ok', s.riskScore)}</div>`;
        if (s.asnType) body += `<div class="kv"><span>${esc(t('asnType'))}</span>${badge('mute', s.asnType)}</div>`;
        body += `<div class="kv"><span>${esc(t('sourceScore'))}</span><strong>${s.score}</strong></div>`;
      }
      return `<div class="card"><h3>${esc(s.id)} <a href="${esc(s.home)}" target="_blank" rel="noopener">↗</a></h3>${body}</div>`;
    }).join('');

    const map = { clean: ['ok', 'notListed'], listed: ['bad', 'listed'], skipped: ['mute', 'ipv6Skipped'], unknown: ['mute', 'unknown'], error: ['mute', 'sourceFailed'] };
    $('#dnsblTable tbody').innerHTML = p.dnsbl.map(d => {
      const [cls, key] = map[d.state];
      const extra = d.codes ? ` <small class="hint">${esc(d.codes.join(', '))}</small>` : '';
      return `<tr><td>${esc(d.name)} <small class="hint">${esc(d.zone)}</small></td><td>${badge(cls, t(key))}${extra}</td></tr>`;
    }).join('');
  }

  /* ---------- 批量 ---------- */
  function parseBatch(txt) {
    const items = Array.from(new Set(txt.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean)));
    return { valid: items.filter(Sources.isIP).slice(0, 50), invalid: items.filter(s => !Sources.isIP(s)) };
  }

  async function runBatch() {
    const { valid, invalid } = parseBatch($('#batchInput').value);
    const tbody = $('#batchTable tbody');
    if (!valid.length) { $('#batchProgress').textContent = t('errorInvalidIp'); return; }
    const btn = $('#batchRun'); btn.disabled = true;
    state.batch = [];
    tbody.innerHTML = '';
    let done = 0;
    const queue = valid.slice();
    const worker = async () => {
      while (queue.length) {
        const ip = queue.shift();
        let row;
        try {
          const g = await Sources.geo(ip);
          row = { ip, country: countryName(g.countryCode) || g.country || '', city: g.city || '', asn: g.asn ? 'AS' + g.asn : '', org: g.org || '', timezone: g.timezone || '' };
        } catch (e) {
          row = { ip, country: t('sourceFailed'), city: '', asn: '', org: errText(e), timezone: '' };
        }
        state.batch.push(row);
        done++;
        $('#batchProgress').textContent = `${done} / ${valid.length}` + (invalid.length ? ` · ${t('skippedInvalid', { n: invalid.length })}` : '');
        await Sources.sleep(150); // 減輕來源端限流
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    const order = new Map(valid.map((ip, i) => [ip, i]));
    state.batch.sort((a, b) => order.get(a.ip) - order.get(b.ip));
    tbody.innerHTML = state.batch.map(r => `<tr><td class="mono">${esc(r.ip)}</td><td>${esc(r.country)}</td><td>${esc(r.city)}</td><td class="mono">${esc(r.asn)}</td><td>${esc(r.org)}</td><td>${esc(r.timezone)}</td></tr>`).join('');
    btn.disabled = false;
  }

  function exportCsv() {
    if (!state.batch.length) return;
    const cols = ['ip', 'country', 'city', 'asn', 'org', 'timezone'];
    const q = v => `"${String(v).replace(/"/g, '""')}"`;
    const csv = '\uFEFF' + [cols.join(','), ...state.batch.map(r => cols.map(c => q(r[c])).join(','))].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `ip-batch-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------- 分頁 ---------- */
  function showTab(name) {
    $$('.tab').forEach(b => { const on = b.dataset.tab === name; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
    ['details', 'purity', 'batch'].forEach(n => { $('#panel-' + n).hidden = n !== name; });
    const u = new URL(location.href);
    if (name === 'details') u.searchParams.delete('tab'); else u.searchParams.set('tab', name);
    history.replaceState(null, '', u);
    if (name === 'purity') runPurity();
  }

  /* ---------- 綁定事件 ---------- */
  function bind() {
    const sel = $('#lang');
    sel.innerHTML = I18N.LANGS.map(l => `<option value="${l.code}">${esc(l.name)}</option>`).join('');
    sel.addEventListener('change', () => {
      I18N.setLanguage(sel.value, true);
      const u = new URL(location.href); u.searchParams.set('lang', sel.value); history.replaceState(null, '', u);
    });

    $('#themeBtn').addEventListener('click', () => {
      const cur = document.documentElement.dataset.theme;
      const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
      store.set(KEYS.theme, next); applyTheme(next);
    });

    $('#queryForm').addEventListener('submit', e => {
      e.preventDefault();
      const v = $('#ipInput').value.trim();
      if (!v) { lookup(null); return; }
      if (!Sources.isIP(v)) { const el = $('#formError'); el.textContent = t('errorInvalidIp'); el.hidden = false; return; }
      lookup(v);
    });
    $('#myIpBtn').addEventListener('click', () => { $('#ipInput').value = ''; lookup(null); });
    $('#refreshBtn').addEventListener('click', () => {
      const r = state.result;
      lookup(r && !r.self ? r.geo.ip : null, { noHistory: true });
    });

    $('#copyIp').addEventListener('click', () => currentIp() && copy(currentIp()));
    $('#copyAll').addEventListener('click', () => state.result && copy(resultAsText()));
    $('#shareBtn').addEventListener('click', async () => {
      const u = new URL(location.origin + location.pathname);
      if (currentIp()) u.searchParams.set('ip', currentIp());
      u.searchParams.set('lang', I18N.current.code);
      const url = u.toString();
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        try { await navigator.share({ title: t('appTitle'), url }); return; } catch (_) { /* 取消或不支援則改複製 */ }
      }
      await copy(url);
    });

    $$('.seg-btn').forEach(b => b.addEventListener('click', () => { state.view = b.dataset.view; store.set(KEYS.view, state.view); render(); }));
    $$('.tab').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

    const priv = $('#privacyMode');
    priv.checked = store.get(KEYS.privacy, false);
    priv.addEventListener('change', () => {
      store.set(KEYS.privacy, priv.checked);
      if (priv.checked) { store.del(KEYS.history); store.del(KEYS.last); renderHistory(); }
    });
    $('#clearHistory').addEventListener('click', () => { store.del(KEYS.history); renderHistory(); });
    $('#historyList').addEventListener('click', e => {
      const b = e.target.closest('button[data-ip]');
      if (b) { $('#ipInput').value = b.dataset.ip; lookup(b.dataset.ip, { noHistory: false }); showTab('details'); }
    });

    $('#purityRun').addEventListener('click', () => { state.purity = null; runPurity(); });
    $('#batchRun').addEventListener('click', runBatch);
    $('#batchExport').addEventListener('click', exportCsv);

    const net = () => { $('#offlineBar').hidden = navigator.onLine; };
    addEventListener('online', () => { net(); if (!state.result) lookup(null); });
    addEventListener('offline', net);
    net();

    document.addEventListener('langchange', () => {
      sel.value = I18N.current.code;
      applyTheme(document.documentElement.dataset.theme);
      render(); renderHistory(); renderPurity();
    });
  }

  /* ---------- 啟動 ---------- */
  async function init() {
    applyTheme(store.get(KEYS.theme, 'auto'));
    bind();
    await I18N.setLanguage(I18N.detect().code, false);

    const params = new URLSearchParams(location.search);
    const ip = (params.get('ip') || '').trim();
    const tab = params.get('tab');

    // 離線時先顯示上次結果
    const last = store.get(KEYS.last, null);
    if (last && !navigator.onLine && !store.get(KEYS.privacy, false)) { state.result = last; render(); }

    if (ip && Sources.isIP(ip)) { $('#ipInput').value = ip; await lookup(ip); }
    else await lookup(null);
    if (tab === 'purity' || tab === 'batch') showTab(tab);

    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').catch(() => { /* 不影響主功能 */ });
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
