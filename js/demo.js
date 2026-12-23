/* Demo data for layout checks: open index.html?demo=1. Not used otherwise. */
(function (global) {
  'use strict';
  var T = global.TVB;
  function team(league, id, abbr, name, shortName, color, score, record, rank, winner, poss) {
    var L = T.LEAGUES[league];
    var logo = L.college ? 'https://a.espncdn.com/i/teamlogos/ncaa/500/' + id + '.png'
                         : 'https://a.espncdn.com/i/teamlogos/' + L.logoDir + '/500/' + abbr.toLowerCase() + '.png';
    return { id: String(id), abbr: abbr, name: name, shortName: shortName, logo: logo, color: color, score: score, record: record, rank: rank || null, winner: !!winner, possession: !!poss };
  }
  function game(league, state, status, away, home, extra) {
    var d = new Date(); d.setHours(d.getHours() + (extra && extra.hoursFromNow || 0));
    away.homeAway = 'away'; home.homeAway = 'home';
    return Object.assign({
      id: league + ':' + Math.random().toString(36).slice(2), league: league, leagueLabel: T.LEAGUES[league].label,
      date: d, state: state, completed: state === 'post', status: status, home: home, away: away,
      broadcast: '', note: '', situation: '', neutral: false, venue: ''
    }, extra || {});
  }
  var demoGames = {
    nfl: [
      game('nfl', 'in', 'Q3 4:12', team('nfl', 4, 'CIN', 'Cincinnati Bengals', 'Bengals', '#FB4F14', '24', '10-4', null, false, true), team('nfl', 23, 'PIT', 'Pittsburgh Steelers', 'Steelers', '#FFB612', '17', '9-5'), { broadcast: 'CBS', situation: '2nd & 7 at PIT 34' }),
      game('nfl', 'pre', 'Thu 8:15 PM', team('nfl', 12, 'KC', 'Kansas City Chiefs', 'Chiefs', '#E31837', '', '11-3'), team('nfl', 7, 'DEN', 'Denver Broncos', 'Broncos', '#FB4F14', '', '8-6'), { broadcast: 'Prime Video', hoursFromNow: 50 }),
      game('nfl', 'post', 'Final/OT', team('nfl', 21, 'PHI', 'Philadelphia Eagles', 'Eagles', '#004C54', '27', '12-2', null, true), team('nfl', 6, 'DAL', 'Dallas Cowboys', 'Cowboys', '#003594', '21', '6-8'))
    ],
    nba: [
      game('nba', 'in', '4th 2:08', team('nba', 2, 'BOS', 'Boston Celtics', 'Celtics', '#008348', '104', '20-6'), team('nba', 5, 'CLE', 'Cleveland Cavaliers', 'Cavaliers', '#860038', '101', '19-7'), { broadcast: 'ESPN' }),
      game('nba', 'pre', '7:30 PM', team('nba', 13, 'LAL', 'Los Angeles Lakers', 'Lakers', '#552583', '', '15-11'), team('nba', 9, 'GS', 'Golden State Warriors', 'Warriors', '#1D428A', '', '14-12'), { broadcast: 'TNT', hoursFromNow: 3 })
    ],
    nhl: [
      game('nhl', 'post', 'Final', team('nhl', 29, 'CBJ', 'Columbus Blue Jackets', 'Blue Jackets', '#002654', '2', '14-12-4'), team('nhl', 5, 'PIT', 'Pittsburgh Penguins', 'Penguins', '#000000', '4', '13-13-5', null, true)),
      game('nhl', 'in', '2nd 12:34', team('nhl', 10, 'TOR', 'Toronto Maple Leafs', 'Maple Leafs', '#00205B', '1', '18-9-2'), team('nhl', 1, 'BOS', 'Boston Bruins', 'Bruins', '#FFB81C', '1', '16-11-3'))
    ],
    mlb: [],
    cfb: [
      game('cfb', 'pre', 'Sat 1:00 PM', team('cfb', 194, 'OSU', 'Ohio State Buckeyes', 'Ohio State', '#BB0000', '', '11-1', 3), team('cfb', 130, 'MICH', 'Michigan Wolverines', 'Michigan', '#00274C', '', '9-3', 14), { note: 'Rose Bowl', broadcast: 'ESPN', neutral: true, venue: 'Rose Bowl, Pasadena', hoursFromNow: 90 })
    ],
    cbb: [
      game('cbb', 'post', 'Final', team('cbb', 150, 'DUKE', 'Duke Blue Devils', 'Duke', '#003087', '78', '11-1', 2, true), team('cbb', 153, 'UNC', 'North Carolina Tar Heels', 'North Carolina', '#7BAFD4', '70', '9-3', 11)),
      game('cbb', 'in', 'Halftime', team('cbb', 2305, 'KU', 'Kansas Jayhawks', 'Kansas', '#0051BA', '35', '10-2', 7), team('cbb', 2250, 'GONZ', 'Gonzaga Bulldogs', 'Gonzaga', '#002967', '38', '10-1', 5))
    ],
    wcbb: []
  };
  function weather(units) {
    var now = new Date(); var hours = [];
    var codes = [3, 3, 61, 61, 80, 3, 2, 2, 0, 0, 0, 1, 1, 2, 3, 3, 71, 71, 73, 3, 3, 1, 0, 0];
    for (var i = 0; i < 24; i++) {
      var t = new Date(now.getTime()); t.setMinutes(0, 0, 0); t.setHours(t.getHours() + i);
      var h = t.getHours();
      hours.push({ time: t, temp: 34 + Math.round(6 * Math.sin((h - 9) / 24 * Math.PI * 2)), code: codes[i], pop: i >= 2 && i <= 4 ? 60 : i >= 16 && i <= 18 ? 45 : 5, isDay: h >= 7 && h < 18 });
    }
    var sunrise = new Date(now); sunrise.setHours(7, 52, 0, 0);
    var sunset = new Date(now); sunset.setHours(17, 18, 0, 0);
    var d1 = new Date(now); d1.setDate(d1.getDate() + 1); var d2 = new Date(now); d2.setDate(d2.getDate() + 2);
    return {
      fetchedAt: now, units: units,
      current: { temp: 36, feels: 29, humidity: 71, code: 3, isDay: now.getHours() >= 7 && now.getHours() < 18, wind: 12, gust: 21, windDir: 250, precip: 0 },
      today: { hi: 41, lo: 28, pop: 60, sunrise: sunrise, sunset: sunset, code: 61 },
      hours: hours,
      days: [{ date: d1, hi: 38, lo: 24, code: 71, pop: 70 }, { date: d2, hi: 33, lo: 19, code: 2, pop: 10 }]
    };
  }
  global.TVB.demo = { games: function (lg) { return demoGames[lg] || []; }, weather: weather };
})(window);
