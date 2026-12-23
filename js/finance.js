/* Market strip: index quotes from data/finance.json (written by the scheduled GitHub
   Actions job) plus a live Bitcoin price from CoinGecko, with Coinbase as a backup. */
(function (global) {
  'use strict';
  var T = global.TVB;

  function fetchData() {
    return T.fetchJson('data/finance.json?t=' + Date.now(), 15000);
  }

  function fetchBitcoin() {
    return T.fetchJson('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true', 10000)
      .then(function (j) {
        var b = j.bitcoin; if (!b || typeof b.usd !== 'number') throw new Error('no price');
        var pct = typeof b.usd_24h_change === 'number' ? b.usd_24h_change : null;
        return { price: b.usd, changePct: pct, change: pct !== null ? b.usd - b.usd / (1 + pct / 100) : null, source: 'coingecko', live: true };
      })
      .catch(function () {
        return T.fetchJson('https://api.coinbase.com/v2/prices/BTC-USD/spot', 10000).then(function (j) {
          var p = parseFloat(j.data && j.data.amount); if (isNaN(p)) throw new Error('no price');
          return { price: p, changePct: null, change: null, source: 'coinbase', live: true };
        });
      });
  }

  function fmtPrice(symbol, n) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    var dp = n >= 1000 ? 0 : n >= 100 ? 1 : 2;
    if (symbol === '^TNX') dp = 2;
    var s = n.toFixed(dp);
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function fmtChange(symbol, q) {
    if (q.change === null || q.change === undefined) return q.changePct != null ? (q.changePct >= 0 ? '+' : '') + q.changePct.toFixed(2) + '%' : '';
    var c = q.change, sign = c >= 0 ? '+' : '−';
    var abs = Math.abs(c);
    var dp = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
    var s = sign + abs.toFixed(dp).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    if (q.changePct !== null && q.changePct !== undefined) s += ' (' + sign + Math.abs(q.changePct).toFixed(2) + '%)';
    return s;
  }

  function sparkSvg(values, up) {
    var v = (values || []).filter(function (x) { return typeof x === 'number' && isFinite(x); });
    if (v.length < 2) return '';
    var min = Math.min.apply(null, v), max = Math.max.apply(null, v);
    var span = max - min || 1;
    var W = 100, H = 36;
    var pts = v.map(function (y, i) { return (i / (v.length - 1) * W).toFixed(1) + ',' + ((1 - (y - min) / span) * (H - 4) + 2).toFixed(1); });
    return '<svg class="spark ' + (up ? 'up' : 'down') + '" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' +
      '<polyline points="' + pts.join(' ') + '" fill="none" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>';
  }

  global.TVB.finance = { fetchData: fetchData, fetchBitcoin: fetchBitcoin, fmtPrice: fmtPrice, fmtChange: fmtChange, sparkSvg: sparkSvg };
})(window);
