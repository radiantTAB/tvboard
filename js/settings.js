/* TV Board — settings page controller. Every change saves immediately to localStorage. */
(function (global) {
  'use strict';
  var T = global.TVB;
  var el = T.el;
  var settings = T.importSettingsFromUrl() || T.loadSettings();
  var savedTimer = null;

  function $(id) { return document.getElementById(id); }
  function save() {
    settings = T.saveSettings(settings);
    var s = $('saved'); s.textContent = 'Saved'; s.classList.add('on');
    clearTimeout(savedTimer); savedTimer = setTimeout(function () { s.classList.remove('on'); }, 1500);
    renderLink();
    $('json').value = JSON.stringify(settings, null, 2);
  }

  // ---------- leagues ----------
  function renderLeagues() {
    var box = $('leagues'); box.innerHTML = '';
    T.LEAGUE_ORDER.forEach(function (k) {
      var L = T.LEAGUES[k];
      var lab = el('label', 'check');
      var cb = el('input'); cb.type = 'checkbox'; cb.checked = settings.leagues.indexOf(k) >= 0;
      cb.addEventListener('change', function () {
        settings.leagues = T.LEAGUE_ORDER.filter(function (x) { return x === k ? cb.checked : settings.leagues.indexOf(x) >= 0; });
        save();
      });
      lab.appendChild(cb); lab.appendChild(document.createTextNode(' ' + L.label));
      box.appendChild(lab);
    });
  }

  // ---------- favorites ----------
  var pickerLeague = settings.leagues[0] || 'nfl';
  var teamsCache = {};

  function favIndex(league, id) {
    for (var i = 0; i < settings.favorites.length; i++) {
      if (settings.favorites[i].league === league && String(settings.favorites[i].id) === String(id)) return i;
    }
    return -1;
  }
  function toggleFav(league, team) {
    var i = favIndex(league, team.id);
    if (i >= 0) settings.favorites.splice(i, 1);
    else settings.favorites.push({ league: league, id: String(team.id), abbr: team.abbr, name: team.name, shortName: team.shortName, logo: team.logo });
    save(); renderFavList(); renderTeamGrid();
  }
  function renderFavList() {
    var box = $('fav-list'); box.innerHTML = '';
    if (!settings.favorites.length) { box.appendChild(el('div', 'empty', 'No favorites yet.')); return; }
    settings.favorites.forEach(function (f) {
      var chip = el('span', 'chip');
      if (f.logo) { var img = el('img'); img.src = f.logo; img.alt = ''; chip.appendChild(img); }
      chip.appendChild(el('span', 'lg', T.LEAGUES[f.league] ? T.LEAGUES[f.league].label.replace(/^Men's /, '').replace(/College /, '') : f.league));
      chip.appendChild(document.createTextNode(f.shortName || f.name || f.abbr));
      var x = el('button', null, '×'); x.title = 'Remove'; x.type = 'button';
      x.addEventListener('click', function () { toggleFav(f.league, f); });
      chip.appendChild(x);
      box.appendChild(chip);
    });
  }
  function renderFavTabs() {
    var box = $('fav-leagues'); box.innerHTML = '';
    T.LEAGUE_ORDER.forEach(function (k) {
      var b = el('button', k === pickerLeague ? 'on' : '', T.LEAGUES[k].label); b.type = 'button';
      b.addEventListener('click', function () { pickerLeague = k; renderFavTabs(); loadTeams(); });
      box.appendChild(b);
    });
  }
  function loadTeams() {
    var grid = $('team-grid');
    if (teamsCache[pickerLeague]) { renderTeamGrid(); return; }
    grid.innerHTML = ''; grid.appendChild(el('div', 'hint', 'Loading ' + T.LEAGUES[pickerLeague].label + ' teams…'));
    T.espn.fetchTeams(pickerLeague).then(function (teams) {
      teamsCache[pickerLeague] = teams; renderTeamGrid();
    }, function (e) {
      grid.innerHTML = ''; grid.appendChild(el('div', 'err', 'Could not load teams from ESPN (' + (e && e.message || e) + '). Check the connection and try again.'));
    });
  }
  function renderTeamGrid() {
    var grid = $('team-grid'); grid.innerHTML = '';
    var teams = teamsCache[pickerLeague] || [];
    var q = ($('team-search').value || '').trim().toLowerCase();
    var shown = 0;
    teams.forEach(function (t) {
      if (q && (t.name + ' ' + t.abbr + ' ' + t.shortName).toLowerCase().indexOf(q) < 0) return;
      shown++;
      var b = el('button', 'team' + (favIndex(pickerLeague, t.id) >= 0 ? ' on' : '')); b.type = 'button';
      if (t.logo) { var img = el('img'); img.src = t.logo; img.alt = ''; img.loading = 'lazy'; b.appendChild(img); }
      var n = el('span', 'n'); n.textContent = t.name; b.appendChild(n);
      b.appendChild(el('span', 'abbr', t.abbr));
      b.addEventListener('click', function () { toggleFav(pickerLeague, t); });
      grid.appendChild(b);
    });
    if (!shown) grid.appendChild(el('div', 'hint', teams.length ? 'No teams match.' : 'No teams.'));
  }
  $('team-search').addEventListener('input', renderTeamGrid);

  // ---------- weather ----------
  function renderWeatherLoc() {
    $('wx-current').textContent = settings.weather.name + '  (' + Number(settings.weather.lat).toFixed(3) + ', ' + Number(settings.weather.lon).toFixed(3) + ')';
    $('units').value = settings.units;
  }
  $('units').addEventListener('change', function () { settings.units = $('units').value; save(); });
  $('geo-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var q = $('geo-q').value.trim(); if (!q) return;
    var box = $('geo-results'); box.innerHTML = ''; box.appendChild(el('div', 'hint', 'Searching…'));
    // "Middletown OH" → search "Middletown", then prefer results whose state matches "OH"
    var m = /^(.*?)[,\s]+([A-Za-z]{2})$/.exec(q);
    var name = m ? m[1] : q, st = m ? m[2].toUpperCase() : null;
    var STATES = { AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming',DC:'District of Columbia' };
    T.weather.geocode(name).then(function (results) {
      if (st && STATES[st]) {
        var pref = results.filter(function (r) { return r.admin1 === STATES[st]; });
        results = pref.concat(results.filter(function (r) { return r.admin1 !== STATES[st]; }));
      }
      box.innerHTML = '';
      if (!results.length) { box.appendChild(el('div', 'hint', 'No places found.')); return; }
      results.slice(0, 8).forEach(function (r) {
        var b = el('button', 'btn'); b.type = 'button';
        b.appendChild(document.createTextNode(r.name));
        b.appendChild(el('span', 'coords', r.lat.toFixed(2) + ', ' + r.lon.toFixed(2)));
        b.addEventListener('click', function () {
          settings.weather = { name: r.name, lat: r.lat, lon: r.lon };
          save(); renderWeatherLoc(); box.innerHTML = '';
        });
        box.appendChild(b);
      });
    }, function (e) {
      box.innerHTML = ''; box.appendChild(el('div', 'err', 'Location search failed (' + (e && e.message || e) + ').'));
    });
  });

  // ---------- panels / options / timing ----------
  function bindCheck(id, get, set) {
    var cb = $(id); cb.checked = !!get();
    cb.addEventListener('change', function () { set(cb.checked); save(); });
  }
  function bindSelect(id, get, set) {
    var s = $(id); s.value = String(get());
    if (s.value !== String(get())) { // value not in list: add it
      var o = el('option', null, String(get())); o.value = String(get()); s.appendChild(o); s.value = o.value;
    }
    s.addEventListener('change', function () { set(s.value); save(); });
  }
  bindCheck('p-scores', function () { return settings.panels.scores; }, function (v) { settings.panels.scores = v; });
  bindCheck('p-weather', function () { return settings.panels.weather; }, function (v) { settings.panels.weather = v; });
  bindCheck('p-hourly', function () { return settings.panels.hourly; }, function (v) { settings.panels.hourly = v; });
  bindCheck('p-clock', function () { return settings.panels.clock; }, function (v) { settings.panels.clock = v; });
  bindCheck('p-news', function () { return settings.panels.news; }, function (v) { settings.panels.news = v; });
  bindCheck('o-favonly', function () { return settings.favoritesOnly; }, function (v) { settings.favoritesOnly = v; });
  bindCheck('o-ranked', function () { return settings.collegeRankedOnly; }, function (v) { settings.collegeRankedOnly = v; });
  bindCheck('o-24h', function () { return settings.clock24; }, function (v) { settings.clock24 = v; });
  bindCheck('o-odds', function () { return settings.showOdds; }, function (v) { settings.showOdds = v; });
  bindCheck('f-enabled', function () { return settings.finance.enabled; }, function (v) { settings.finance.enabled = v; });

  // ---------- markets ----------
  var FALLBACK_SYMBOLS = [['^GSPC', 'S&P 500'], ['^DJI', 'Dow'], ['^IXIC', 'Nasdaq'], ['^RUT', 'Russell 2000'], ['^VIX', 'VIX'], ['^TNX', '10-yr Yield'], ['GC=F', 'Gold'], ['CL=F', 'Crude Oil'], ['BTC', 'Bitcoin']];
  var available = null;
  function renderSymbols() {
    var box = $('f-symbols'); box.innerHTML = '';
    var list = available || FALLBACK_SYMBOLS;
    list.forEach(function (pair) {
      var sym = pair[0], label = pair[1];
      var lab = el('label', 'check');
      var cb = el('input'); cb.type = 'checkbox'; cb.checked = settings.finance.symbols.indexOf(sym) >= 0;
      cb.addEventListener('change', function () {
        var order = list.map(function (p) { return p[0]; });
        var set = settings.finance.symbols.filter(function (x) { return x !== sym; });
        if (cb.checked) set.push(sym);
        settings.finance.symbols = order.filter(function (x) { return set.indexOf(x) >= 0; }).concat(set.filter(function (x) { return order.indexOf(x) < 0; }));
        save();
      });
      lab.appendChild(cb); lab.appendChild(document.createTextNode(' ' + label + ' '));
      lab.appendChild(el('span', 'abbr', sym));
      box.appendChild(lab);
    });
  }
  T.finance.fetchData().then(function (d) {
    var order = d.order || Object.keys(d.quotes || {});
    available = order.filter(function (s) { return d.quotes && d.quotes[s]; }).map(function (s) { return [s, d.quotes[s].label || s]; });
    if (available.length) renderSymbols();
  }, function () { /* keep fallback list */ });
  bindSelect('refresh', function () { return settings.refreshSec; }, function (v) { settings.refreshSec = parseInt(v, 10); });
  bindSelect('pagesec', function () { return settings.pageSec; }, function (v) { settings.pageSec = parseInt(v, 10); });
  bindSelect('lookahead', function () { return settings.lookaheadDays; }, function (v) { settings.lookaheadDays = parseInt(v, 10); });

  // ---------- share / JSON ----------
  function boardUrl() {
    var href = global.location.href.replace(/settings\.html.*$/, '').replace(/[?#].*$/, '');
    return href + 'index.html?s=' + T.encodeSettings(settings);
  }
  function renderLink() { $('tv-link').value = boardUrl(); }
  $('copy-link').addEventListener('click', function () {
    var inp = $('tv-link'); inp.select();
    var done = function () { $('copy-link').textContent = 'Copied'; setTimeout(function () { $('copy-link').textContent = 'Copy'; }, 1500); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inp.value).then(done, function () { document.execCommand('copy'); done(); });
    else { document.execCommand('copy'); done(); }
  });
  $('json-apply').addEventListener('click', function () {
    try {
      settings = T.mergeDefaults(JSON.parse($('json').value));
      save(); renderAll();
    } catch (e) { alert('That JSON could not be parsed: ' + e.message); }
  });
  $('reset').addEventListener('click', function () {
    if (!confirm('Reset all settings to defaults?')) return;
    settings = T.mergeDefaults(null); save(); renderAll();
  });

  function renderAll() {
    renderLeagues(); renderFavList(); renderFavTabs(); renderWeatherLoc(); renderLink();
    ['p-scores', 'p-weather', 'p-hourly', 'p-clock', 'p-news'].forEach(function (id) { $(id).checked = settings.panels[id.slice(2)]; });
    $('o-favonly').checked = settings.favoritesOnly; $('o-ranked').checked = settings.collegeRankedOnly; $('o-24h').checked = settings.clock24;
    $('o-odds').checked = settings.showOdds; $('f-enabled').checked = settings.finance.enabled; renderSymbols();
    $('refresh').value = String(settings.refreshSec); $('pagesec').value = String(settings.pageSec); $('lookahead').value = String(settings.lookaheadDays);
    $('json').value = JSON.stringify(settings, null, 2);
    renderTeamGrid();
  }

  renderAll();
  loadTeams();
})(window);
