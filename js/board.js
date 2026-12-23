/* TV Board — page controller: fetch, filter, paginate, render, refresh. */
(function (global) {
  'use strict';
  var T = global.TVB;
  var W = T.weather;
  var el = T.el;

  var DEMO = /[?&]demo(=|&|$)/.test(global.location.search);
  var settings = T.importSettingsFromUrl() || T.loadSettings();

  var state = {
    games: [],              // normalized + filtered + sorted
    byLeague: {},           // league -> {ok, error, count}
    weather: null,
    weatherError: null,
    finance: null,
    financeError: null,
    news: null,
    newsError: null,
    btcLive: null,
    lastScores: null,
    page: 0,
    pages: 1,
    perPage: 8,
    timers: {}
  };

  // ---------- helpers ----------
  function $(id) { return document.getElementById(id); }
  function favKey(league, id) { return league + ':' + id; }
  var favSet = {};
  settings.favorites.forEach(function (f) {
    favSet[favKey(f.league, f.id)] = true;
    if (f.abbr) favSet[favKey(f.league, 'abbr:' + f.abbr.toUpperCase())] = true;
  });
  function isFavTeam(league, t) {
    return !!(favSet[favKey(league, t.id)] || (t.abbr && favSet[favKey(league, 'abbr:' + t.abbr.toUpperCase())]));
  }
  function isFav(g) { return isFavTeam(g.league, g.home) || isFavTeam(g.league, g.away); }
  function hasRanked(g) { return !!(g.home.rank || g.away.rank); }

  function applyBodyClasses() {
    var b = document.body;
    var p = settings.panels;
    b.classList.toggle('no-clock', !p.clock);
    b.classList.toggle('no-weather', !p.weather);
    b.classList.toggle('no-scores', !p.scores);
    b.classList.toggle('no-hourly', !(p.weather && p.hourly));
    b.classList.toggle('no-top', !(p.clock || p.weather));
    var fin = !!(settings.finance && settings.finance.enabled);
    b.classList.toggle('no-finance', !fin);
    b.classList.toggle('no-news', !p.news);
    b.classList.toggle('has-finance', fin);
    // Build the row template from the panels that are on.
    var rows = [];
    if (p.clock || p.weather) rows.push('var(--rows-top)');
    if (fin) rows.push('var(--rows-finance)');
    rows.push('1fr');
    if (p.weather && p.hourly) rows.push('var(--rows-hourly)');
    if (p.news) rows.push('var(--rows-ticker)');
    b.style.gridTemplateRows = rows.join(' ');
    $('wx-main').hidden = !(p.weather && !p.scores);
    var loc = settings.weather && settings.weather.name ? settings.weather.name : '';
    $('meta-location').textContent = p.weather ? loc : '';
  }

  // ---------- clock ----------
  function tickClock() {
    var now = new Date();
    var h = now.getHours(), m = T.pad2(now.getMinutes());
    if (settings.clock24) {
      $('clock-time').textContent = T.pad2(h) + ':' + m;
      $('clock-ampm').textContent = '';
    } else {
      var ap = h >= 12 ? 'PM' : 'AM'; h = h % 12; if (h === 0) h = 12;
      $('clock-time').textContent = h + ':' + m;
      $('clock-ampm').textContent = ap;
    }
    $('clock-date').textContent = T.DAYS_LONG[now.getDay()] + ', ' + T.MONTHS_LONG[now.getMonth()] + ' ' + now.getDate();
  }

  // ---------- scores ----------
  function sortKey(g) {
    var fav = isFav(g) ? 0 : 1;
    var st = g.state === 'in' ? 0 : g.state === 'pre' ? 1 : 2;
    return [fav, st, g.date.getTime()];
  }
  function compareGames(a, b) {
    var ka = sortKey(a), kb = sortKey(b);
    for (var i = 0; i < ka.length; i++) { if (ka[i] !== kb[i]) return ka[i] - kb[i]; }
    return a.id < b.id ? -1 : 1;
  }

  function filterGames(all) {
    return all.filter(function (g) {
      var L = T.LEAGUES[g.league];
      if (settings.favoritesOnly) return isFav(g);
      if (L.college && settings.collegeRankedOnly) return hasRanked(g) || isFav(g);
      return true;
    });
  }

  function refreshScores() {
    if (!settings.panels.scores) return Promise.resolve();
    var leagues = settings.leagues.slice();
    var fetches = leagues.map(function (lg) {
      var p = DEMO ? Promise.resolve(T.demo.games(lg)) : T.espn.fetchLeague(lg, settings.lookaheadDays, settings.clock24);
      return p.then(function (games) {
        state.byLeague[lg] = { ok: true, count: games.length, games: games };
        if (!DEMO) T.espn.rememberTeams(lg, games);
      }, function (err) {
        var prev = state.byLeague[lg];
        state.byLeague[lg] = { ok: false, error: String(err && err.message || err), games: prev && prev.games ? prev.games : [] };
      });
    });
    return Promise.all(fetches).then(function () {
      var all = [];
      leagues.forEach(function (lg) { var r = state.byLeague[lg]; if (r && r.games) all = all.concat(r.games); });
      state.games = filterGames(all).sort(compareGames);
      state.lastScores = new Date();
      layoutAndRender();
      renderMeta();
    });
  }

  function chooseLayout(n) {
    if (n <= 1) return { cols: 1, rows: 1, scale: 1.7 };
    if (n === 2) return { cols: 2, rows: 1, scale: 1.45 };
    if (n <= 4) return { cols: 2, rows: 2, scale: 1.3 };
    if (n <= 6) return { cols: 3, rows: 2, scale: 1.12 };
    return { cols: 4, rows: 2, scale: 1 };
  }

  // Balance games across pages (10 games → 5 + 5, not 8 + 2) and size each page's
  // grid to what it holds, so the screen is always full.
  function layoutAndRender() {
    var n = state.games.length;
    var MAX = 8;
    state.pages = Math.max(1, Math.ceil(n / MAX));
    state.perPage = Math.max(1, Math.ceil(n / state.pages));
    if (state.page >= state.pages) state.page = 0;
    renderGames();
    renderPager();
  }
  function applyLayout(count) {
    var lay = chooseLayout(count);
    var root = $('games');
    root.style.setProperty('--cols', lay.cols);
    root.style.setProperty('--rows', lay.rows);
    root.style.setProperty('--tile-scale-base', lay.scale);
  }

  function teamRow(t, g) {
    var row = el('div', 'team ' + t.homeAway);
    if (g.state === 'post') row.classList.add(t.winner ? 'winner' : 'loser');
    if (t.possession) row.classList.add('poss');
    if (t.color) row.style.setProperty('--team-color', t.color);

    var lw = el('div', 'logo-wrap');
    var fb = el('div', 'logo-fallback', (t.abbr || '?').slice(0, 4));
    if (t.logo) {
      var img = el('img', 'logo');
      img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      img.src = t.logo;
      img.onerror = function () { lw.replaceChild(fb, img); };
      lw.appendChild(img);
    } else lw.appendChild(fb);
    row.appendChild(lw);

    var who = el('div', 'who');
    var label = t.shortName || t.name;
    var name = el('div', 'name' + (label.length > 16 ? ' xlong' : label.length > 11 ? ' long' : ''));
    if (t.rank) name.appendChild(el('span', 'rank', '#' + t.rank));
    name.appendChild(document.createTextNode(label));
    who.appendChild(name);
    var sub = el('div', 'sub', t.record || '');
    if (settings.showOdds && g.odds && g.state !== 'post') {
      var sp = t.homeAway === 'home' ? g.odds.homeSpread : g.odds.awaySpread;
      var ml = t.homeAway === 'home' ? g.odds.homeML : g.odds.awayML;
      var bits = [];
      if (sp !== null && sp !== undefined) bits.push(T.espn.fmtSpread(sp));
      if (ml !== null && ml !== undefined) bits.push(T.espn.fmtML(ml));
      if (bits.length) {
        var line = el('span', 'line', bits.join(' · '));
        if (sp !== null && sp !== undefined && sp < 0) line.classList.add('fav-line');
        sub.appendChild(line);
      }
    }
    if (t.possession) sub.appendChild(el('span', 'poss', '●'));
    who.appendChild(sub);
    row.appendChild(who);

    row.appendChild(el('div', 'score', g.state === 'pre' ? '' : (t.score || '0')));
    return row;
  }

  function renderTile(g) {
    var tile = el('div', 'tile state-' + g.state + ' league-' + g.league + (isFav(g) ? ' fav' : ''));
    var top = el('div', 'tile-top');
    top.appendChild(el('span', 'lg', g.leagueLabel.replace(/^Men's /, '').replace(/^Women's /, 'W ').replace('College Football', 'CFB').replace('College Basketball', 'CBB')));
    if (g.note) top.appendChild(el('span', 'note', g.note));
    else top.appendChild(el('span', 'spacer'));
    top.appendChild(el('span', 'status', g.status || ''));
    tile.appendChild(top);

    tile.appendChild(teamRow(g.away, g));
    tile.appendChild(teamRow(g.home, g));

    var bot = el('div', 'tile-bot');
    var ou = settings.showOdds && g.odds && g.odds.overUnder !== null && g.state !== 'post' ? 'O/U ' + g.odds.overUnder : '';
    if (g.state === 'in' && g.situation) bot.appendChild(el('span', 'sit', g.situation + (ou ? '  ·  ' + ou : '')));
    else if (g.state === 'pre' && !T.isSameDay(g.date, new Date())) bot.appendChild(el('span', 'venue', T.DAYS[g.date.getDay()] + ' ' + T.MONTHS[g.date.getMonth()] + ' ' + g.date.getDate() + (ou ? '  ·  ' + ou : '')));
    else if (ou) bot.appendChild(el('span', 'venue', ou + (g.neutral && g.venue ? '  ·  ' + g.venue : '')));
    else if (g.state === 'pre' && g.neutral && g.venue) bot.appendChild(el('span', 'venue', g.venue));
    else bot.appendChild(el('span', 'venue', ''));
    if (g.broadcast && g.state !== 'post') bot.appendChild(el('span', 'tv', g.broadcast));
    tile.appendChild(bot);
    return tile;
  }

  function renderGames() {
    var root = $('games');
    root.innerHTML = '';
    if (!state.games.length) {
      var anyErr = Object.keys(state.byLeague).some(function (k) { return state.byLeague[k] && !state.byLeague[k].ok; });
      var anyOk = Object.keys(state.byLeague).some(function (k) { return state.byLeague[k] && state.byLeague[k].ok; });
      var msg = !settings.leagues.length ? 'No leagues selected. Open settings to pick some.'
        : anyErr && !anyOk ? 'Scores unavailable right now. Retrying…'
        : settings.favoritesOnly ? 'No games for your favorite teams today.'
        : 'No games scheduled.';
      applyLayout(1);
      root.appendChild(el('div', 'empty', msg));
      return;
    }
    var start = state.page * state.perPage;
    var slice = state.games.slice(start, start + state.perPage);
    applyLayout(slice.length);
    slice.forEach(function (g) { root.appendChild(renderTile(g)); });
  }

  function renderPager() {
    var p = $('pager');
    p.innerHTML = '';
    if (state.pages <= 1 || !settings.panels.scores) return;
    for (var i = 0; i < state.pages; i++) p.appendChild(el('i', i === state.page ? 'on' : ''));
  }

  function nextPage() {
    if (state.pages <= 1) return;
    state.page = (state.page + 1) % state.pages;
    renderGames();
    renderPager();
  }

  function renderMeta() {
    var m = $('meta-status');
    m.innerHTML = '';
    if (!settings.panels.scores) return;
    var live = state.games.filter(function (g) { return g.state === 'in'; }).length;
    var parts = [];
    if (live) parts.push(el('span', 'live-count', live + ' LIVE'));
    settings.leagues.forEach(function (lg) {
      var r = state.byLeague[lg];
      if (r && !r.ok) {
        var s = el('span', 'err', T.LEAGUES[lg].label.replace(/^Men's College Basketball$/, 'CBB').replace(/^Women's College Basketball$/, 'WCBB').replace('College Football', 'CFB') + ' feed error');
        s.title = r.error || 'feed error';
        parts.push(s);
      }
    });
    if (state.lastScores) parts.push(el('span', '', 'updated ' + T.formatTime(state.lastScores, settings.clock24)));
    parts.forEach(function (s, i) { if (i) m.appendChild(document.createTextNode(' · ')); m.appendChild(s); });
  }

  // ---------- weather ----------
  function deg(units) { return '°' + (units === 'c' ? 'C' : 'F'); }

  function renderWeather() {
    var box = $('wx-now');
    var hr = $('hourly');
    var main = $('wx-main');
    if (!settings.panels.weather) return;
    var w = state.weather;
    if (!w) {
      var msg = state.weatherError ? 'Weather unavailable' : 'Loading weather…';
      box.innerHTML = '<div class="' + (state.weatherError ? 'wx-error' : 'wx-loading') + '">' + msg + '</div>';
      hr.innerHTML = '<div class="' + (state.weatherError ? 'wx-error' : 'wx-loading') + '">' + msg + '</div>';
      return;
    }
    var c = w.current, d = W.describe(c.code);
    box.innerHTML = '';
    var ic = el('div'); ic.innerHTML = W.icon(d.cat, !c.isDay); box.appendChild(ic.firstChild);
    var temp = el('div', 'wx-temp'); temp.textContent = c.temp; var sup = el('sup', null, deg(w.units)); temp.appendChild(sup); box.appendChild(temp);
    var desc = el('div', 'wx-desc');
    desc.appendChild(el('div', 'wx-label', d.label));
    var sub = el('div', 'wx-sub');
    sub.innerHTML = 'Feels <b>' + c.feels + '°</b>' + (w.today.hi != null ? ' &nbsp; H <b>' + w.today.hi + '°</b> L <b>' + w.today.lo + '°</b>' : '');
    desc.appendChild(sub);
    box.appendChild(desc);
    var stats = el('div', 'wx-stats');
    var line1 = 'Wind <b>' + c.wind + '</b> mph ' + W.windCompass(c.windDir) + ' &nbsp;·&nbsp; Humidity <b>' + c.humidity + '%</b>';
    var line2 = (w.today.pop != null ? 'Precip <b>' + w.today.pop + '%</b>' : '') +
      (w.today.sunset ? (w.today.pop != null ? ' &nbsp;·&nbsp; ' : '') + (c.isDay ? 'Sunset <b>' + T.formatTime(w.today.sunset, settings.clock24) : 'Sunrise <b>' + T.formatTime(w.today.sunrise, settings.clock24)) + '</b>' : '');
    stats.innerHTML = '<span>' + line1 + '</span><span>' + line2 + '</span>';
    box.appendChild(stats);

    // hourly strip: 12 columns
    hr.innerHTML = '';
    var hours = w.hours.slice(0, 12);
    hours.forEach(function (h, i) {
      var col = el('div', 'hour' + (i === 0 ? ' now' : ''));
      var hh = h.time.getHours();
      var label = i === 0 ? 'Now' : settings.clock24 ? T.pad2(hh) + ':00' : ((hh % 12) || 12) + (hh >= 12 ? ' PM' : ' AM');
      col.appendChild(el('div', 'h-time', label));
      var wi = el('div'); wi.innerHTML = W.icon(W.describe(h.code).cat, !h.isDay); col.appendChild(wi.firstChild);
      col.appendChild(el('div', 'h-temp', h.temp + '°'));
      col.appendChild(el('div', 'h-pop', h.pop != null && h.pop >= 15 ? h.pop + '%' : ''));
      hr.appendChild(col);
    });

    // big weather panel (only when scores are off)
    if (!main.hidden) {
      main.innerHTML = '';
      var card = el('div', 'card');
      var big = el('div', 'big');
      var bi = el('div'); bi.innerHTML = W.icon(d.cat, !c.isDay); big.appendChild(bi.firstChild);
      var tt = el('div');
      var t = el('div', 't'); t.textContent = c.temp; t.appendChild(el('sup', null, deg(w.units))); tt.appendChild(t);
      tt.appendChild(el('div', 'l', d.label));
      tt.appendChild(el('div', 's', 'Feels like ' + c.feels + '°  ·  High ' + w.today.hi + '° / Low ' + w.today.lo + '°  ·  Wind ' + c.wind + ' mph ' + W.windCompass(c.windDir)));
      big.appendChild(tt);
      card.appendChild(big);
      main.appendChild(card);
      var days = el('div', 'days');
      w.days.slice(0, 2).forEach(function (dy) {
        var dc = el('div', 'card day');
        var dd = W.describe(dy.code);
        var left = el('div');
        left.appendChild(el('div', 'd', T.DAYS_LONG[dy.date.getDay()]));
        left.appendChild(el('div', 'dl', dd.label + (dy.pop != null && dy.pop >= 15 ? ' · ' + dy.pop + '% precip' : '')));
        dc.appendChild(left);
        var di = el('div'); di.innerHTML = W.icon(dd.cat, false); dc.appendChild(di.firstChild);
        var hl = el('div', 'hl'); hl.innerHTML = dy.hi + '° <span>/ ' + dy.lo + '°</span>'; dc.appendChild(hl);
        days.appendChild(dc);
      });
      main.appendChild(days);
    }
  }

  function refreshWeather() {
    if (!settings.panels.weather) return Promise.resolve();
    var p = DEMO ? Promise.resolve(T.demo.weather(settings.units)) : W.fetchWeather(settings.weather, settings.units);
    return p.then(function (w) { state.weather = w; state.weatherError = null; renderWeather(); },
                  function (e) { state.weatherError = String(e && e.message || e); if (!state.weather) renderWeather(); });
  }

  // ---------- markets ----------
  var F = T.finance;
  function renderFinance() {
    var box = $('finance');
    if (!(settings.finance && settings.finance.enabled)) return;
    var d = state.finance;
    if (!d) {
      box.innerHTML = '<div class="' + (state.financeError ? 'wx-error' : 'wx-loading') + '">' + (state.financeError ? 'Market data unavailable' : 'Loading markets…') + '</div>';
      return;
    }
    box.innerHTML = '';
    var want = settings.finance.symbols.length ? settings.finance.symbols : (d.order || Object.keys(d.quotes));
    var shown = 0;
    want.forEach(function (sym) {
      var q = d.quotes[sym];
      if (!q) return;
      if (sym === 'BTC' && state.btcLive) q = Object.assign({}, q, state.btcLive, { stale: false });
      var up = (q.change !== null && q.change !== undefined) ? q.change >= 0 : (q.changePct || 0) >= 0;
      var tile = el('div', 'quote ' + (up ? 'up' : 'down'));
      var label = el('div', 'q-label', q.label || sym);
      tile.appendChild(label);
      var price = el('div', 'q-price', (sym === 'BTC' ? '$' : '') + F.fmtPrice(sym, q.price) + (sym === '^TNX' ? '%' : ''));
      tile.appendChild(price);
      var ch = el('div', 'q-change', F.fmtChange(sym, q));
      if (q.stale) ch.appendChild(el('span', 'q-stale', 'stale'));
      tile.appendChild(ch);
      var sp = el('div'); sp.innerHTML = F.sparkSvg(q.spark, up); if (sp.firstChild) tile.appendChild(sp.firstChild);
      box.appendChild(tile);
      shown++;
    });
    if (!shown) box.innerHTML = '<div class="wx-error">No market symbols selected</div>';
  }
  function refreshFinance() {
    if (!(settings.finance && settings.finance.enabled)) return Promise.resolve();
    var p = DEMO ? Promise.resolve(T.demo.finance()) : F.fetchData();
    return p.then(function (d) { state.finance = d; state.financeError = null; renderFinance(); },
                  function (e) { state.financeError = String(e && e.message || e); if (!state.finance) renderFinance(); });
  }
  function refreshBitcoin() {
    if (!(settings.finance && settings.finance.enabled) || settings.finance.symbols.indexOf('BTC') < 0 || DEMO) return Promise.resolve();
    return F.fetchBitcoin().then(function (b) { state.btcLive = b; renderFinance(); }, function () { /* keep job data */ });
  }

  // ---------- news ticker ----------
  function srcClass(name) {
    var n = (name || '').toLowerCase();
    if (n.indexOf('fox') >= 0) return 'fox';
    if (n.indexOf('abc') >= 0) return 'abc';
    if (n.indexOf('cnn') >= 0) return 'cnn';
    if (n.indexOf('npr') >= 0) return 'npr';
    return '';
  }
  function renderNews() {
    var track = $('ticker-track');
    if (!settings.panels.news) return;
    var d = state.news;
    if (!d || !d.items || !d.items.length) {
      track.className = 'ticker-track static';
      track.innerHTML = '<div class="' + (state.newsError ? 'wx-error' : 'wx-loading') + '">' + (state.newsError ? 'Headlines unavailable' : 'Loading headlines…') + '</div>';
      return;
    }
    track.className = 'ticker-track';
    track.innerHTML = '';
    function build() {
      var frag = document.createDocumentFragment();
      d.items.forEach(function (it) {
        var h = el('span', 'headline');
        h.appendChild(el('span', 'src ' + srcClass(it.source), it.source));
        h.appendChild(el('span', 'txt', it.title));
        frag.appendChild(h);
      });
      return frag;
    }
    // Two copies make the loop seamless (the animation slides exactly one copy's width).
    track.appendChild(build()); track.appendChild(build());
    var w = track.scrollWidth / 2;
    var pxPerSec = Math.max(60, global.innerWidth * 0.055); // ~105 px/s at 1080p
    track.style.setProperty('--ticker-dur', Math.max(20, Math.round(w / pxPerSec)) + 's');
  }
  function refreshNews() {
    if (!settings.panels.news) return Promise.resolve();
    var p = DEMO ? Promise.resolve(T.demo.news()) : T.fetchJson('data/news.json?t=' + Date.now(), 15000);
    return p.then(function (d) { state.news = d; state.newsError = null; renderNews(); },
                  function (e) { state.newsError = String(e && e.message || e); if (!state.news) renderNews(); });
  }

  // ---------- scheduling ----------
  function schedule() {
    clearInterval(state.timers.clock); clearInterval(state.timers.scores);
    clearInterval(state.timers.weather); clearInterval(state.timers.page); clearTimeout(state.timers.reload);
    clearInterval(state.timers.finance); clearInterval(state.timers.btc); clearInterval(state.timers.news);
    state.timers.clock = setInterval(tickClock, 1000);
    state.timers.scores = setInterval(function () { refreshScores(); }, settings.refreshSec * 1000);
    state.timers.weather = setInterval(function () { refreshWeather(); }, 10 * 60 * 1000);
    state.timers.page = setInterval(nextPage, settings.pageSec * 1000);
    state.timers.finance = setInterval(function () { refreshFinance(); }, 5 * 60 * 1000);
    state.timers.btc = setInterval(function () { refreshBitcoin(); }, 60 * 1000);
    state.timers.news = setInterval(function () { refreshNews(); }, 5 * 60 * 1000);
    // Full reload every 12 hours keeps long-running TV browsers from leaking memory
    // and picks up new versions of the board.
    state.timers.reload = setTimeout(function () { global.location.reload(); }, 12 * 3600 * 1000);
  }

  // Refresh promptly when the tab becomes visible again (TV woke up).
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) { refreshScores(); refreshWeather(); refreshFinance(); refreshBitcoin(); refreshNews(); }
  });

  // Remote-control friendly keys: arrows page, S opens settings, R refreshes.
  document.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowRight' || e.key === 'PageDown') nextPage();
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { state.page = (state.page - 1 + state.pages) % state.pages; renderGames(); renderPager(); }
    else if (e.key === 's' || e.key === 'S') global.location.href = 'settings.html';
    else if (e.key === 'r' || e.key === 'R') { refreshScores(); refreshWeather(); refreshFinance(); refreshBitcoin(); refreshNews(); }
  });

  // ---------- boot ----------
  applyBodyClasses();
  tickClock();
  renderWeather();
  renderFinance();
  renderNews();
  refreshNews();
  refreshScores();
  refreshWeather();
  refreshFinance().then(refreshBitcoin);
  schedule();

  global.TVB.board = { state: state, settings: settings, refreshScores: refreshScores, refreshWeather: refreshWeather, nextPage: nextPage };
})(window);
