/* TV Board — shared configuration, settings storage, and helpers.
   Plain ES2019+ so it runs in Fire TV Silk, Chrome, Edge and Safari without a build step. */
(function (global) {
  'use strict';

  var ESPN_BASE = 'https://site.api.espn.com/apis/site/v2/sports';

  // Leagues the board knows about. `weekly` leagues return the current week from
  // the default scoreboard call; daily leagues are fetched per date.
  var LEAGUES = {
    nfl:  { key: 'nfl',  label: 'NFL',            sport: 'football',   slug: 'nfl',                       weekly: true,  logoDir: 'nfl' },
    nba:  { key: 'nba',  label: 'NBA',            sport: 'basketball', slug: 'nba',                       weekly: false, logoDir: 'nba' },
    nhl:  { key: 'nhl',  label: 'NHL',            sport: 'hockey',     slug: 'nhl',                       weekly: false, logoDir: 'nhl' },
    mlb:  { key: 'mlb',  label: 'MLB',            sport: 'baseball',   slug: 'mlb',                       weekly: false, logoDir: 'mlb' },
    cfb:  { key: 'cfb',  label: 'College Football', sport: 'football', slug: 'college-football',          weekly: true,  college: true, params: 'groups=80&limit=300' },
    cbb:  { key: 'cbb',  label: "Men's College Basketball", sport: 'basketball', slug: 'mens-college-basketball', weekly: false, college: true, params: 'groups=50&limit=400' },
    wcbb: { key: 'wcbb', label: "Women's College Basketball", sport: 'basketball', slug: 'womens-college-basketball', weekly: false, college: true, params: 'groups=50&limit=400' }
  };
  var LEAGUE_ORDER = ['nfl', 'nba', 'nhl', 'mlb', 'cfb', 'cbb', 'wcbb'];

  var DEFAULTS = {
    version: 2,
    leagues: ['nfl', 'nba', 'nhl', 'cfb', 'cbb'],
    favorites: [],                       // [{league, id, abbr, name, logo}]
    weather: { name: 'Middletown, OH', lat: 39.5151, lon: -84.3983 },
    units: 'f',                          // 'f' | 'c'
    panels: { scores: true, weather: true, hourly: false, clock: true, news: true },
    refreshSec: 60,                      // score refresh
    pageSec: 12,                         // seconds per page of tiles
    lookaheadDays: 1,                    // extra days of upcoming games for daily leagues
    collegeRankedOnly: true,             // college: only ranked teams + favorites
    favoritesOnly: false,                // only show favorites' games
    clock24: false,
    showOdds: true,                      // spread, over/under, moneyline on game tiles
    finance: { enabled: true, symbols: ['^GSPC', '^DJI', '^IXIC', 'BTC'] },
    theme: 'dark'
  };

  var STORAGE_KEY = 'tvboard.settings.v1';

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function mergeDefaults(s) {
    var out = clone(DEFAULTS);
    if (!s || typeof s !== 'object') return out;
    // v1 → v2: the hourly strip gave way to the news ticker.
    if (!s.version || s.version < 2) {
      s = clone(s); s.panels = Object.assign({}, s.panels || {}, { hourly: false, news: true }); s.version = 2;
    }
    Object.keys(DEFAULTS).forEach(function (k) {
      if (s[k] === undefined || s[k] === null) return;
      if (k === 'panels' || k === 'weather' || k === 'finance') {
        out[k] = Object.assign({}, DEFAULTS[k], s[k]);
      } else {
        out[k] = s[k];
      }
    });
    out.version = DEFAULTS.version;
    out.leagues = (out.leagues || []).filter(function (k) { return LEAGUES[k]; });
    out.favorites = (out.favorites || []).filter(function (f) { return f && f.league && f.id; });
    if (!Array.isArray(out.finance.symbols)) out.finance.symbols = DEFAULTS.finance.symbols.slice();
    out.refreshSec = Math.max(15, parseInt(out.refreshSec, 10) || DEFAULTS.refreshSec);
    out.pageSec = Math.max(5, parseInt(out.pageSec, 10) || DEFAULTS.pageSec);
    out.lookaheadDays = Math.min(7, Math.max(0, parseInt(out.lookaheadDays, 10) || 0));
    return out;
  }

  function loadSettings() {
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      return mergeDefaults(raw ? JSON.parse(raw) : null);
    } catch (e) {
      return clone(DEFAULTS);
    }
  }

  function saveSettings(s) {
    var merged = mergeDefaults(s);
    try { global.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged)); } catch (e) { /* private mode */ }
    return merged;
  }

  // Settings can travel in the URL (?s=<base64url json>) so a board can be
  // configured on a phone and the link opened on a TV with no typing.
  function encodeSettings(s) {
    var json = JSON.stringify(mergeDefaults(s));
    var b64 = btoa(unescape(encodeURIComponent(json)));
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodeSettings(str) {
    try {
      var b64 = str.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      return mergeDefaults(JSON.parse(decodeURIComponent(escape(atob(b64)))));
    } catch (e) { return null; }
  }
  function importSettingsFromUrl() {
    var m = /[?&]s=([^&]+)/.exec(global.location.search);
    if (!m) return null;
    var s = decodeSettings(m[1]);
    if (s) {
      saveSettings(s);
      try {
        var clean = global.location.pathname + global.location.search.replace(/([?&])s=[^&]+&?/, '$1').replace(/[?&]$/, '') + global.location.hash;
        global.history.replaceState(null, '', clean);
      } catch (e) { /* ignore */ }
    }
    return s;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function yyyymmdd(d) { return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()); }
  function isSameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }
  function formatTime(d, h24) {
    var h = d.getHours(), m = pad2(d.getMinutes());
    if (h24) return pad2(h) + ':' + m;
    var ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12; if (h === 0) h = 12;
    return h + ':' + m + ' ' + ap;
  }
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }

  function fetchJson(url, timeoutMs) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 15000) : null;
    return fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url);
        return r.json();
      })
      .then(function (j) { if (timer) clearTimeout(timer); return j; },
            function (e) { if (timer) clearTimeout(timer); throw e; });
  }

  global.TVB = {
    ESPN_BASE: ESPN_BASE,
    LEAGUES: LEAGUES,
    LEAGUE_ORDER: LEAGUE_ORDER,
    DEFAULTS: DEFAULTS,
    STORAGE_KEY: STORAGE_KEY,
    loadSettings: loadSettings,
    saveSettings: saveSettings,
    mergeDefaults: mergeDefaults,
    encodeSettings: encodeSettings,
    decodeSettings: decodeSettings,
    importSettingsFromUrl: importSettingsFromUrl,
    pad2: pad2, yyyymmdd: yyyymmdd, isSameDay: isSameDay, formatTime: formatTime,
    DAYS: DAYS, DAYS_LONG: DAYS_LONG, MONTHS: MONTHS, MONTHS_LONG: MONTHS_LONG,
    el: el, fetchJson: fetchJson
  };
})(window);
