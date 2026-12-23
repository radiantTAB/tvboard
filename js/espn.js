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
      venue: comp.venue && comp.venue.fullName ? comp.venue.fullName : ''
    };
  }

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

  function teamsUrl(league) {
    var L = T.LEAGUES[league];
    return T.ESPN_BASE + '/' + L.sport + '/' + L.slug + '/teams?limit=1000';
  }

  var TEAMS_CACHE_KEY = 'tvboard.teams.v1.';
  var TEAMS_TTL_MS = 7 * 24 * 3600 * 1000;

  function fetchTeams(league) {
    var key = TEAMS_CACHE_KEY + league;
    try {
      var cached = JSON.parse(global.localStorage.getItem(key) || 'null');
      if (cached && cached.at && Date.now() - cached.at < TEAMS_TTL_MS && cached.teams && cached.teams.length) {
        return Promise.resolve(cached.teams);
      }
    } catch (e) { /* ignore */ }
    return T.fetchJson(teamsUrl(league), 20000).then(function (j) {
      var list = [];
      try {
        var raw = j.sports[0].leagues[0].teams || [];
        raw.forEach(function (w) {
          var t = w.team || w;
          list.push({
            id: String(t.id),
            abbr: t.abbreviation || '',
            name: t.displayName || t.name || '',
            shortName: t.shortDisplayName || t.nickname || t.name || '',
            logo: teamLogo(league, t),
            color: t.color ? '#' + t.color : null
          });
        });
      } catch (e) { throw new Error('Unexpected teams payload for ' + league); }
      list.sort(function (a, b) { return a.name.localeCompare(b.name); });
      try { global.localStorage.setItem(key, JSON.stringify({ at: Date.now(), teams: list })); } catch (e) { /* ignore */ }
      return list;
    });
  }

  global.TVB.espn = {
    scoreboardUrl: scoreboardUrl,
    teamsUrl: teamsUrl,
    fetchLeague: fetchLeague,
    fetchTeams: fetchTeams,
    normalizeEvent: normalizeEvent,
    statusText: statusText
  };
})(window);
