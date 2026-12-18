/* 資料來源：全部是免 API Key、支援 CORS 的公開介面，從瀏覽器直接呼叫。 */
(function () {
  'use strict';

  const TIMEOUT_MS = 4000;
  const RETRIES = 1; // 每個來源失敗後再重試一次，之後換下一個來源

  class HttpError extends Error {
    constructor(status, url, msg) {
      super(msg || `HTTP ${status}`);
      this.status = status;
      this.url = url;
    }
  }

  async function fetchOnce(url, opts = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeout || TIMEOUT_MS);
    try {
      const res = await fetch(url, { cache: 'no-store', referrerPolicy: 'no-referrer', ...opts, signal: ctrl.signal });
      if (!res.ok) throw new HttpError(res.status, url);
      return opts.text ? await res.text() : await res.json();
    } catch (e) {
      if (e.name === 'AbortError') throw new HttpError(0, url, 'timeout');
      if (e instanceof HttpError) throw e;
      throw new HttpError(0, url, e.message || 'network');
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchRetry(url, opts = {}, onRetry) {
    let last;
    for (let i = 0; i <= RETRIES; i++) {
      try { return await fetchOnce(url, opts); } catch (e) {
        last = e;
        // 4xx（429 除外）重試沒有意義
        if (e.status >= 400 && e.status < 500 && e.status !== 429) break;
        if (i < RETRIES) { onRetry && onRetry(e); await sleep(400 * (i + 1)); }
      }
    }
    throw last;
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* ---------- IP 驗證 ---------- */
  const V4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
  function isIPv4(s) { return V4.test(s); }
  function isIPv6(s) {
    if (!s || s.indexOf(':') < 0) return false;
    try { new URL(`http://[${s}]/`); return true; } catch (_) { return false; }
  }
  function isIP(s) { return isIPv4(s) || isIPv6(s); }

  function expandIPv6(ip) {
    let [head, tail] = ip.split('::');
    let h = head ? head.split(':') : [];
    let t = tail !== undefined ? (tail ? tail.split(':') : []) : [];
    // 內嵌 IPv4（::ffff:1.2.3.4）
    const lastPart = (t.length ? t : h)[(t.length ? t : h).length - 1];
    if (lastPart && lastPart.includes('.')) {
      const p = lastPart.split('.').map(Number);
      const arr = t.length ? t : h;
      arr.splice(arr.length - 1, 1, ((p[0] << 8) | p[1]).toString(16), ((p[2] << 8) | p[3]).toString(16));
    }
    const fill = tail !== undefined ? 8 - h.length - t.length : 0;
    return [...h, ...Array(fill).fill('0'), ...t].map(x => x.padStart(4, '0')).join('');
  }

  /* ---------- Cloudflare trace：本機連線的 HTTP / TLS / IATA / UA / 時間戳記 ---------- */
  const TRACE_URLS = ['/cdn-cgi/trace', 'https://www.cloudflare.com/cdn-cgi/trace', 'https://1.1.1.1/cdn-cgi/trace', 'https://one.one.one.one/cdn-cgi/trace'];

  function parseTrace(txt) {
    const o = {};
    txt.split('\n').forEach(line => { const i = line.indexOf('='); if (i > 0) o[line.slice(0, i)] = line.slice(i + 1).trim(); });
    if (!o.ip) throw new Error('bad trace');
    return o;
  }

  async function trace(onRetry) {
    let last;
    for (const url of TRACE_URLS) {
      // 同網域的 /cdn-cgi/trace 只在 Cloudflare 託管時存在；其他平台會 404，直接換下一個
      try { return { ...parseTrace(await fetchRetry(url, { text: true }, onRetry)), _src: url.startsWith('/') ? 'cloudflare (same-origin)' : new URL(url).host }; }
      catch (e) { last = e; }
    }
    throw last;
  }

  /* ---------- 地理資料：多來源依序備援，統一欄位 ---------- */
  const num = v => (v === null || v === undefined || v === '' || isNaN(+v) ? null : +v);
  const asnNum = v => { const m = String(v ?? '').match(/(\d+)/); return m ? +m[1] : null; };

  const GEO = [
    {
      id: 'ipwho.is', home: 'https://ipwhois.io/',
      url: ip => `https://ipwho.is/${ip || ''}`,
      map: d => {
        if (d.success === false) throw new HttpError(200, 'ipwho.is', d.message || 'failed');
        return {
          ip: d.ip, countryCode: d.country_code, country: d.country, region: d.region, city: d.city,
          lat: num(d.latitude), lon: num(d.longitude), timezone: d.timezone && d.timezone.id,
          asn: num(d.connection && d.connection.asn), org: d.connection && (d.connection.org || d.connection.isp),
          isp: d.connection && d.connection.isp
        };
      }
    },
    {
      id: 'ipquery.io', home: 'https://ipquery.io/',
      url: ip => `https://api.ipquery.io/${ip || ''}?format=json`,
      map: d => ({
        ip: d.ip, countryCode: d.location && d.location.country_code, country: d.location && d.location.country,
        region: d.location && d.location.state, city: d.location && d.location.city,
        lat: num(d.location && d.location.latitude), lon: num(d.location && d.location.longitude),
        timezone: d.location && d.location.timezone, asn: asnNum(d.isp && d.isp.asn),
        org: d.isp && d.isp.org, isp: d.isp && d.isp.isp
      })
    },
    {
      id: 'geojs.io', home: 'https://www.geojs.io/',
      url: ip => ip ? `https://get.geojs.io/v1/ip/geo/${ip}.json` : 'https://get.geojs.io/v1/ip/geo.json',
      map: d => ({
        ip: d.ip, countryCode: d.country_code, country: d.country, region: d.region, city: d.city,
        lat: num(d.latitude), lon: num(d.longitude), timezone: d.timezone, asn: num(d.asn), org: d.organization_name
      })
    },
    {
      id: 'freeipapi.com', home: 'https://freeipapi.com/',
      url: ip => `https://free.freeipapi.com/api/v1/json/${ip || ''}`,
      map: d => ({
        ip: d.ipAddress, countryCode: d.countryCode, country: d.countryName, region: d.regionName, city: d.cityName,
        lat: num(d.latitude), lon: num(d.longitude), timezone: (d.timeZones || [])[0], asn: asnNum(d.asn), org: d.asnOrganization
      })
    },
    {
      id: 'ipinfo.io', home: 'https://ipinfo.io/',
      url: ip => ip ? `https://ipinfo.io/${ip}/json` : 'https://ipinfo.io/json',
      map: d => {
        const [lat, lon] = String(d.loc || ',').split(',');
        const m = String(d.org || '').match(/^AS(\d+)\s*(.*)$/);
        return {
          ip: d.ip, countryCode: d.country, region: d.region, city: d.city, lat: num(lat), lon: num(lon),
          timezone: d.timezone, asn: m ? +m[1] : null, org: m ? m[2] : d.org, hostname: d.hostname
        };
      }
    }
  ];

  async function geo(ip, onRetry) {
    const errors = [];
    for (const s of GEO) {
      try {
        const data = s.map(await fetchRetry(s.url(ip), {}, onRetry));
        if (!data.ip) throw new Error('empty');
        return { ...data, _src: s.id, _home: s.home };
      } catch (e) { errors.push({ source: s.id, status: e.status, message: e.message }); }
    }
    const err = new Error('all geo sources failed');
    err.errors = errors;
    throw err;
  }

  /* ---------- 純淨度：多來源 ---------- */
  const PURITY = [
    {
      id: 'ipquery.io', home: 'https://ipquery.io/', weight: 1,
      url: ip => `https://api.ipquery.io/${ip}?format=json`,
      map: d => {
        const r = d.risk || {};
        const flags = { vpn: !!r.is_vpn, proxy: !!r.is_proxy, tor: !!r.is_tor, datacenter: !!r.is_datacenter, mobile: !!r.is_mobile };
        return { flags, riskScore: num(r.risk_score), score: scoreFromFlags(flags, num(r.risk_score)) };
      }
    },
    {
      id: 'iplocate.io', home: 'https://www.iplocate.io/', weight: 1,
      url: ip => `https://www.iplocate.io/api/lookup/${ip}`,
      map: d => {
        if (d.error) throw new Error(d.error);
        const p = d.privacy || {};
        const flags = {
          vpn: !!p.is_vpn, proxy: !!p.is_proxy, tor: !!p.is_tor, datacenter: !!p.is_hosting,
          abuser: !!p.is_abuser, relay: !!p.is_icloud_relay
        };
        return { flags, asnType: d.asn && d.asn.type, score: scoreFromFlags(flags) };
      }
    },
    {
      id: 'freeipapi.com', home: 'https://freeipapi.com/', weight: 0.5,
      url: ip => `https://free.freeipapi.com/api/v1/json/${ip}`,
      map: d => {
        const flags = { proxy: !!d.isProxy };
        return { flags, score: scoreFromFlags(flags) };
      }
    }
  ];

  function scoreFromFlags(f, riskScore) {
    let s = 100;
    if (f.tor) s -= 45;
    if (f.proxy) s -= 25;
    if (f.vpn) s -= 25;
    if (f.datacenter) s -= 30; // 機房 IP 非住宅 IP，純淨度要求下明顯扣分
    if (f.abuser) s -= 20;
    if (typeof riskScore === 'number') s = Math.min(s, 100 - riskScore * 0.6);
    return Math.max(0, Math.round(s));
  }

  // DNS 黑名單，經 DNS-over-HTTPS 查詢（Spamhaus 拒絕公共解析器，不列入）
  const DNSBL = [
    { zone: 'torexit.dan.me.uk', name: 'dan.me.uk Tor exit', v6: true, tor: true },
    { zone: 'dnsbl.dronebl.org', name: 'DroneBL', v6: true },
    { zone: 'bl.spamcop.net', name: 'SpamCop', v6: false },
    { zone: 'b.barracudacentral.org', name: 'Barracuda', v6: false },
    { zone: 'dnsbl-1.uceprotect.net', name: 'UCEPROTECT L1', v6: false },
    { zone: 'psbl.surriel.com', name: 'PSBL', v6: false },
    { zone: 'all.s5h.net', name: 's5h.net', v6: false }
  ];
  const DOH = [
    name => `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=A`,
    name => `https://dns.google/resolve?name=${encodeURIComponent(name)}&type=A`
  ];

  function reverseName(ip) {
    if (isIPv4(ip)) return ip.split('.').reverse().join('.');
    return expandIPv6(ip).split('').reverse().join('.');
  }

  async function dnsblOne(ip, list) {
    if (!isIPv4(ip) && !list.v6) return { ...list, state: 'skipped' };
    const name = `${reverseName(ip)}.${list.zone}`;
    let last;
    for (const u of DOH) {
      try {
        const d = await fetchOnce(u(name), { headers: { accept: 'application/dns-json' } });
        const answers = (d.Answer || []).filter(a => a.type === 1).map(a => a.data);
        if (d.Status === 3 || (d.Status === 0 && !answers.length)) return { ...list, state: 'clean' };
        if (d.Status !== 0) throw new Error(`DNS status ${d.Status}`);
        // 127.255.255.x 是清單服務本身的錯誤碼，不是真的列入
        if (answers.every(a => /^127\.255\.255\./.test(a))) return { ...list, state: 'unknown', codes: answers };
        return { ...list, state: 'listed', codes: answers };
      } catch (e) { last = e; }
    }
    return { ...list, state: 'error', error: last && last.message };
  }

  async function purity(ip) {
    const sourceJobs = PURITY.map(async s => {
      try {
        const d = s.map(await fetchRetry(s.url(ip)));
        return { id: s.id, home: s.home, weight: s.weight, ok: true, ...d };
      } catch (e) {
        return { id: s.id, home: s.home, weight: s.weight, ok: false, status: e.status, error: e.message };
      }
    });
    const [sources, dnsbl] = await Promise.all([
      Promise.all(sourceJobs),
      Promise.all(DNSBL.map(l => dnsblOne(ip, l)))
    ]);

    const ok = sources.filter(s => s.ok);
    let score = null;
    if (ok.length) {
      const w = ok.reduce((a, s) => a + s.weight, 0);
      score = ok.reduce((a, s) => a + s.score * s.weight, 0) / w;
      const listed = dnsbl.filter(x => x.state === 'listed');
      score -= Math.min(30, listed.length * 8);
      // 任一來源或 Tor 名單判定 Tor，上限 40
      if (ok.some(s => s.flags.tor) || listed.some(x => x.tor)) score = Math.min(score, 40);
      score = Math.max(0, Math.round(score));
    }
    return { ip, score, sources, dnsbl };
  }

  window.Sources = { trace, geo, purity, isIP, isIPv4, isIPv6, HttpError, GEO, PURITY, DNSBL, sleep };
})();
