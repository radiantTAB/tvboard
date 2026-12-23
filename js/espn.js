/* ESPN public scoreboard feed → normalized game objects. No API key required. */
(function (global) {
  'use strict';
  var T = global.TVB;

  function teamLogo(league, team) {
    var L = T.LEAGUES[league];
    if (team.logo) return team.logo;
    if (team.logos && team.logos.length) return team.logos[0].href;
    if (L.college) return 'https://a.espncdn.com/i/teamlogos/ncaa/500/' + team.id + '.png';
    if (team.abbreviation) return 'https://a.espncdn.com/i/teamlogos/' + L.logoDir + '/500/' + team.abbreviation.toLowerCase() + '.png';
    return '';
  }

  function recordOf(c) {
    var recs = c.records || [];
    var total = null;
    for (var i = 0; i < recs.length; i++) {
      if (recs[i].type === 'total' || recs[i].name === 'overall') { total = recs[i]; break; }
    }
    if (!total && recs.length) total = recs[0];
    return total && total.summary ? total.summary : '';
  }

  function normalizeCompetitor(c, league, situation) {
    var team = c.team || {};
    var rank = c.curatedRank && c.curatedRank.current;
    if (!(rank > 0 && rank <= 25)) rank = null;
    return {
      id: String(team.id || ''),
      abbr: team.abbreviation || team.shortDisplayName || '',
      name: team.displayName || team.name || '',
      shortName: team.shortDisplayName || team.name || team.abbreviation || '',
      logo: teamLogo(league, team),
      color: team.color ? '#' + team.color : null,
      score: c.score !== undefined && c.score !== null ? String(c.score) : '',
      record: recordOf(c),
      rank: rank,
      winner: !!c.winner,
      homeAway: c.homeAway,
      possession: !!(situation && situation.possession && String(situation.possession) === String(team.id))
    };
  }

  // Status text: "7:30 PM", "Thu 8:15 PM", "Q3 4:12", "Halftime", "Top 5th", "Final", "Final/OT".
  function statusText(ev, state, d, clock24) {
    var st = ev.status || {}, type = st.type || {};
    if (state === 'pre') {
      var now = new Date();
      if (type.detail && /TBD/i.test(type.detail)) return 'TBD';
      var t = T.formatTime(d, clock24);
      return T.isSameDay(d, now) ? t : T.DAYS[d.getDay()] + ' ' + t;
    }
    var s = type.shortDetail || type.detail || type.description || '';
    if (state === 'post') {
      if (/final/i.test(s)) return s.replace(/\s*-\s*/g, '/');
      return type.description || 'Final';
    }
    // in progress
    s = s.replace(/\s+-\s+/g, ' ');
    if (!s && st.period) s = 'P' + st.period + ' ' + (st.displayClock || '');
    return s;
  }

  function normalizeEvent(ev, league) {
    var comp = (ev.competitions && ev.competitions[0]) || {};
    var st = ev.status || comp.status || {};
    var state = (st.type && st.type.state) || 'pre';
    if (state !== 'pre' && state !== 'in' && state !== 'post') state = 'pre';
    var d = new Date(ev.date || comp.date);
    var comps = comp.competitors || [];
    var home = null, away = null;
    for (var i = 0; i < comps.length; i++) {
      var n = normalizeCompetitor(comps[i], league, comp.situation);
      if (comps[i].homeAway === 'home') home = n; else if (comps[i].homeAway === 'away') away = n;
      else if (!home) home = n; else away = n;
    }
    if (!home || !away) return null;

    var broadcast = '';
    if (comp.broadcasts && comp.broadcasts.length && comp.broadcasts[0].names && comp.broadcasts[0].names.length) {
      broadcast = comp.broadcasts[0].names[0];
    } else if (comp.geoBroadcasts && comp.geoBroadcasts.length) {
      var gb = comp.geoBroadcasts[0];
      broadcast = (gb.media && gb.media.shortName) || '';
    }

    var note = '';
    if (comp.notes && comp.notes.length && comp.notes[0].headline) note = comp.notes[0].headline;
    else if (ev.season && ev.season.slug === 'post-season' && ev.name && /bowl|championship|playoff/i.test(ev.name)) note = '';

    var situation = '';
    var sit = comp.situation || {};
    if (state === 'in') {
      if (sit.downDistanceText) situation = sit.downDistanceText;
      else if (sit.outs !== undefined && sit.outs !== null) situation = sit.outs + (sit.outs === 1 ? ' out' : ' outs');
      else if (sit.lastPlay && sit.lastPlay.text && sit.lastPlay.text.length < 60) situation = sit.lastPlay.text;
    }

    var neutral = !!comp.neutralSite;
    var odds = parseOdds(comp, home, away);
    return {
      id: league + ':' + ev.id,
      league: league,
      leagueLabel: T.LEAGUES[league].label,
      date: d,
      state: state,
      completed: !!(st.type && st.type.completed),
      statusDetail: (st.type && st.type.detail) || '',
      status: null, // filled by caller with clock format
      _statusEv: ev,
      home: home,
      away: away,
      broadcast: broadcast,
      note: note,
      situation: situation,
      neutral: neutral,
      venue: comp.venue && comp.venue.fullName ? comp.venue.fullName : '',
      odds: odds
    };
  }

  // ESPN attaches a betting line to most games: { details: "CIN -3.5", overUnder: 44.5,
  // spread: -3.5 (home), homeTeamOdds/awayTeamOdds: { moneyLine, favorite } }.
  // Returns { homeSpread, awaySpread, overUnder, homeML, awayML, provider } or null.
  function num(v) { var n = parseFloat(v); return isNaN(n) ? null : n; }
  function parseOdds(comp, home, away) {
    var o = comp.odds && comp.odds[0];
    if (!o) return null;
    var homeSpread = null, awaySpread = null;
    var m = /^([A-Z&.' ]+?)\s+([-+]?\d+(?:\.\d+)?)$/.exec((o.details || '').trim());
    if (m) {
      var who = m[1].trim().toUpperCase(), line = parseFloat(m[2]);
      if (who === (away.abbr || '').toUpperCase()) { awaySpread = line; homeSpread = -line; }
      else if (who === (home.abbr || '').toUpperCase()) { homeSpread = line; awaySpread = -line; }
    }
    if (homeSpread === null && typeof o.spread === 'number') { homeSpread = o.spread; awaySpread = -o.spread; }
    if (homeSpread === null && o.pointSpread && o.pointSpread.home && o.pointSpread.home.close) {
      homeSpread = num(o.pointSpread.home.close.line);
      if (homeSpread !== null) awaySpread = -homeSpread;
    }
    if (homeSpread === null && /EVEN|PK/i.test(o.details || '')) { homeSpread = 0; awaySpread = 0; }
    var homeML = o.homeTeamOdds && num(o.homeTeamOdds.moneyLine);
    var awayML = o.awayTeamOdds && num(o.awayTeamOdds.moneyLine);
    if ((homeML === null || homeML === undefined) && o.moneyline && o.moneyline.home && o.moneyline.home.close) homeML = num(o.moneyline.home.close.odds);
    if ((awayML === null || awayML === undefined) && o.moneyline && o.moneyline.away && o.moneyline.away.close) awayML = num(o.moneyline.away.close.odds);
    var ou = num(o.overUnder);
    if (ou === null && o.total && o.total.over && o.total.over.close) ou = num(o.total.over.close.line);
    if (homeSpread === null && ou === null && homeML == null && awayML == null) return null;
    return {
      homeSpread: homeSpread, awaySpread: awaySpread, overUnder: ou,
      homeML: homeML == null ? null : homeML, awayML: awayML == null ? null : awayML,
      provider: (o.provider && o.provider.name) || ''
    };
  }
  function fmtSpread(n) { if (n === null || n === undefined) return ''; if (n === 0) return 'PK'; return (n > 0 ? '+' : '') + n; }
  function fmtML(n) { if (n === null || n === undefined) return ''; return (n > 0 ? '+' : '') + n; }

  function scoreboardUrl(league, dateStr) {
    var L = T.LEAGUES[league];
    var url = T.ESPN_BASE + '/' + L.sport + '/' + L.slug + '/scoreboard';
    var q = [];
    if (L.params) q.push(L.params);
    if (dateStr) q.push('dates=' + dateStr);
    return q.length ? url + '?' + q.join('&') : url;
  }

  function fetchLeague(league, lookaheadDays, clock24) {
    var L = T.LEAGUES[league];
    var urls = [];
    if (L.weekly) {
      urls.push(scoreboardUrl(league, null)); // current week (NFL / CFB)
    } else {
      var today = new Date();
      for (var i = 0; i <= lookaheadDays; i++) {
        var d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
        urls.push(scoreboardUrl(league, T.yyyymmdd(d)));
      }
    }
    return Promise.all(urls.map(function (u) { return T.fetchJson(u, 15000); })).then(function (results) {
      var seen = {}, out = [];
      results.forEach(function (j) {
        (j.events || []).forEach(function (ev) {
          var g = normalizeEvent(ev, league);
          if (!g || seen[g.id]) return;
          seen[g.id] = true;
          g.status = statusText(ev, g.state, g.date, clock24);
          delete g._statusEv;
          out.push(g);
        });
      });
      return out;
    });
  }

  function teamsUrl(league, host) {
    var L = T.LEAGUES[league];
    return 'https://' + (host || 'site.api.espn.com') + '/apis/site/v2/sports/' + L.sport + '/' + L.slug + '/teams?limit=1000';
  }

  // Scoreboard over a date range: used to harvest a team list when the teams
  // endpoint is unavailable to the browser (Safari refuses it).
  function harvestUrl(league, from, to) {
    var L = T.LEAGUES[league];
    var q = ['dates=' + T.yyyymmdd(from) + '-' + T.yyyymmdd(to), 'limit=1000'];
    if (L.params) q.push(L.params.replace(/&?limit=\d+/, ''));
    return T.ESPN_BASE + '/' + L.sport + '/' + L.slug + '/scoreboard?' + q.filter(Boolean).join('&');
  }

  function teamFromApi(league, t) {
    return {
      id: String(t.id),
      abbr: t.abbreviation || '',
      name: t.displayName || t.name || '',
      shortName: t.shortDisplayName || t.nickname || t.name || '',
      logo: teamLogo(league, t),
      color: t.color ? '#' + t.color : null
    };
  }

  function parseTeamsPayload(league, j) {
    var raw = j.sports[0].leagues[0].teams || [];
    return raw.map(function (w) { return teamFromApi(league, w.team || w); });
  }

  function parseHarvest(league, j) {
    var seen = {}, out = [];
    (j.events || []).forEach(function (ev) {
      var comp = (ev.competitions && ev.competitions[0]) || {};
      (comp.competitors || []).forEach(function (c) {
        var t = c.team; if (!t || !t.id || seen[t.id]) return;
        seen[t.id] = true; out.push(teamFromApi(league, t));
      });
    });
    return out;
  }

  var TEAMS_CACHE_KEY = 'tvboard.teams.v1.';
  var TEAMS_TTL_MS = 7 * 24 * 3600 * 1000;
  var SEEN_KEY = 'tvboard.seenteams.v1.';

  // The board records every team it sees on a scoreboard, so the settings page
  // always has at least those to pick from.
  function rememberTeams(league, games) {
    try {
      var cur = JSON.parse(global.localStorage.getItem(SEEN_KEY + league) || '{}');
      var changed = false;
      games.forEach(function (g) {
        [g.home, g.away].forEach(function (t) {
          if (!t || !t.id || cur[t.id]) return;
          cur[t.id] = { id: t.id, abbr: t.abbr, name: t.name, shortName: t.shortName, logo: t.logo, color: t.color };
          changed = true;
        });
      });
      if (changed) global.localStorage.setItem(SEEN_KEY + league, JSON.stringify(cur));
    } catch (e) { /* ignore */ }
  }
  function seenTeams(league) {
    try {
      var cur = JSON.parse(global.localStorage.getItem(SEEN_KEY + league) || '{}');
      return Object.keys(cur).map(function (k) { return cur[k]; });
    } catch (e) { return []; }
  }

  function tryInOrder(attempts) {
    var errors = [];
    function next(i) {
      if (i >= attempts.length) return Promise.reject(new Error(errors.join(' | ')));
      return attempts[i]().then(function (list) {
        if (list && list.length) return { teams: list, source: i };
        errors.push('attempt ' + (i + 1) + ': empty');
        return next(i + 1);
      }, function (e) {
        errors.push('attempt ' + (i + 1) + ': ' + (e && e.message || e));
        return next(i + 1);
      });
    }
    return next(0);
  }

  function fetchTeams(league) {
    var key = TEAMS_CACHE_KEY + league;
    try {
      var cached = JSON.parse(global.localStorage.getItem(key) || 'null');
      if (cached && cached.at && Date.now() - cached.at < TEAMS_TTL_MS && cached.teams && cached.teams.length) {
        return Promise.resolve(cached.teams);
      }
    } catch (e) { /* ignore */ }
    var now = new Date();
    var from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 45);
    var to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 14);
    var attempts = [
      function () { return T.fetchJson(teamsUrl(league), 20000).then(function (j) { return parseTeamsPayload(league, j); }); },
      function () { return T.fetchJson(teamsUrl(league, 'site.web.api.espn.com'), 20000).then(function (j) { return parseTeamsPayload(league, j); }); },
      function () { return T.fetchJson(harvestUrl(league, from, to), 25000).then(function (j) { return parseHarvest(league, j); }); },
      function () { return T.fetchJson(scoreboardUrl(league, null), 15000).then(function (j) { return parseHarvest(league, j); }); }
    ];
    return tryInOrder(attempts).then(function (r) {
      // merge with anything the board has already seen, so partial harvests only grow
      var byId = {};
      seenTeams(league).concat(r.teams).forEach(function (t) { byId[t.id] = t; });
      var list = Object.keys(byId).map(function (k) { return byId[k]; });
      list.sort(function (a, b) { return a.name.localeCompare(b.name); });
      // Only cache the complete sources for a week; a harvest is retried next visit.
      try { global.localStorage.setItem(key, JSON.stringify({ at: r.source <= 1 ? Date.now() : 0, teams: list })); } catch (e) { /* ignore */ }
      return list;
    }, function (e) {
      var seen = seenTeams(league);
      if (seen.length) return seen.sort(function (a, b) { return a.name.localeCompare(b.name); });
      throw e;
    });
  }

  global.TVB.espn = {
    scoreboardUrl: scoreboardUrl,
    teamsUrl: teamsUrl,
    harvestUrl: harvestUrl,
    parseTeamsPayload: parseTeamsPayload,
    parseHarvest: parseHarvest,
    fetchLeague: fetchLeague,
    fetchTeams: fetchTeams,
    rememberTeams: rememberTeams,
    normalizeEvent: normalizeEvent,
    statusText: statusText,
    parseOdds: parseOdds,
    fmtSpread: fmtSpread,
    fmtML: fmtML
  };
})(window);
