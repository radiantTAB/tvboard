// Fetches index/stock quotes (Yahoo Finance chart API) and Bitcoin (CoinGecko) and writes
// data/finance.json for the board. Runs in GitHub Actions on a schedule; browsers can't call
// Yahoo directly, which is why this exists. Keeps the previously published values for any
// symbol whose fetch fails, so a flaky source never blanks the strip.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const OUT = 'data/finance.json';
const PUBLISHED_URL = process.env.PUBLISHED_URL || ''; // e.g. https://user.github.io/tvboard/data/finance.json
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function readSymbols() {
  return readFileSync('symbols.txt', 'utf8').split('\n')
    .map(l => l.trim()).filter(l => l && !l.startsWith('#'))
    .map(l => { const [symbol, label, stooq] = l.split('|').map(x => x.trim()); return { symbol, label: label || symbol, stooq: stooq || '' }; });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJson(url, headers = {}, retries = 2) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers } });
    if (r.ok) return r.json();
    if ((r.status === 429 || r.status >= 500) && i < retries) { await sleep(2500 * (i + 1)); continue; }
    throw new Error(`HTTP ${r.status}`);
  }
}
async function getText(url, headers = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, ...headers } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

// Yahoo wants a consent cookie and a matching "crumb" before it serves data to automated clients.
let yahooAuth = null;
async function yahooSession() {
  if (yahooAuth) return yahooAuth;
  const r1 = await fetch('https://fc.yahoo.com/', { headers: { 'User-Agent': UA }, redirect: 'manual' });
  const cookies = (typeof r1.headers.getSetCookie === 'function' ? r1.headers.getSetCookie() : [r1.headers.get('set-cookie') || '']).filter(Boolean);
  const cookie = cookies.map(c => c.split(';')[0]).join('; ');
  const r2 = await fetch('https://query2.finance.yahoo.com/v1/test/getcrumb', { headers: { 'User-Agent': UA, Cookie: cookie, Accept: 'text/plain' } });
  const crumb = (await r2.text()).trim();
  if (!r2.ok || !crumb || crumb.includes('<')) throw new Error(`crumb failed (HTTP ${r2.status})`);
  yahooAuth = { cookie, crumb };
  console.log('yahoo session ok');
  return yahooAuth;
}

function sparkFrom(values, n = 40) {
  const v = values.filter(x => typeof x === 'number' && isFinite(x));
  if (v.length <= n) return v;
  const step = v.length / n;
  return Array.from({ length: n }, (_, i) => v[Math.floor(i * step)]).concat([v[v.length - 1]]);
}

async function yahoo(symbol) {
  let auth = null;
  try { auth = await yahooSession(); } catch (e) { console.log('yahoo session:', e.message); }
  const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=5m&includePrePost=false` + (auth ? `&crumb=${encodeURIComponent(auth.crumb)}` : '');
  const j = await getJson(url, auth ? { Cookie: auth.cookie } : {});
  const res = j.chart && j.chart.result && j.chart.result[0];
  if (!res) throw new Error((j.chart && j.chart.error && j.chart.error.description) || 'no result');
  const meta = res.meta || {};
  const price = meta.regularMarketPrice;
  const prev = meta.chartPreviousClose ?? meta.previousClose;
  if (typeof price !== 'number') throw new Error('no price');
  const closes = (res.indicators && res.indicators.quote && res.indicators.quote[0] && res.indicators.quote[0].close) || [];
  const change = typeof prev === 'number' ? price - prev : null;
  return {
    price, prevClose: prev ?? null, change,
    changePct: change !== null && prev ? (change / prev) * 100 : null,
    spark: sparkFrom(closes),
    time: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : new Date().toISOString(),
    currency: meta.currency || 'USD',
    source: 'yahoo'
  };
}

// Stooq fallback: current quote from the "light" CSV, previous close from the daily history CSV.
async function stooq(sym) {
  if (!sym) throw new Error('no stooq symbol');
  const light = await getText(`https://stooq.com/q/l/?s=${encodeURIComponent(sym)}&f=sd2t2ohlcv&h&e=csv`);
  const rows = light.trim().split('\n');
  if (rows.length < 2 || /exceeded/i.test(light)) throw new Error('stooq: ' + rows[0].slice(0, 60));
  const [, date, , , , , close] = rows[1].split(',');
  const price = parseFloat(close);
  if (!isFinite(price)) throw new Error('stooq: no price');
  const hist = await getText(`https://stooq.com/q/d/l/?s=${encodeURIComponent(sym)}&i=d`);
  const days = hist.trim().split('\n').slice(1).map(r => r.split(',')).filter(r => r.length >= 5 && r[0] < date);
  const prev = days.length ? parseFloat(days[days.length - 1][4]) : null;
  const change = prev ? price - prev : null;
  return { price, prevClose: prev, change, changePct: change !== null ? (change / prev) * 100 : null, spark: [], time: new Date().toISOString(), currency: 'USD', source: 'stooq' };
}

// Symbol spellings on the fallback sources. Unknown symbols fall through to the plain
// ticker on CNBC (works for ordinary stocks) and are skipped on TradingView.
const ALT = {
  '^GSPC': { cnbc: '.SPX',  tv: 'SP:SPX' },
  '^DJI':  { cnbc: '.DJI',  tv: 'DJ:DJI' },
  '^IXIC': { cnbc: '.IXIC', tv: 'NASDAQ:IXIC' },
  '^RUT':  { cnbc: '.RUT',  tv: 'TVC:RUT' },
  '^VIX':  { cnbc: '.VIX',  tv: 'CBOE:VIX' },
  '^TNX':  { cnbc: 'US10Y', tv: 'TVC:US10Y' },
  'GC=F':  { cnbc: '@GC.1', tv: 'COMEX:GC1!' },
  'CL=F':  { cnbc: '@CL.1', tv: 'NYMEX:CL1!' }
};
const num = v => { const n = parseFloat(String(v ?? '').replace(/[,%+\s]/g, '')); return isFinite(n) ? n : null; };

// CNBC's quote service: one call for every symbol, no key.
let cnbcCache = null;
async function cnbc(symbol) {
  if (!cnbcCache) {
    const list = symbols.map(s => (ALT[s.symbol] && ALT[s.symbol].cnbc) || s.symbol);
    const url = 'https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=' + encodeURIComponent(list.join('|')) + '&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json';
    const j = await getJson(url);
    const arr = (j.FormattedQuoteResult && j.FormattedQuoteResult.FormattedQuote) || [];
    cnbcCache = {};
    for (const q of arr) cnbcCache[q.symbol] = q;
  }
  const key = (ALT[symbol] && ALT[symbol].cnbc) || symbol;
  const q = cnbcCache[key];
  if (!q) throw new Error('cnbc: not in response');
  const price = num(q.last), change = num(q.change), pct = num(q.change_pct);
  if (price === null) throw new Error('cnbc: no price');
  const prev = num(q.previous_day_closing) ?? (change !== null ? price - change : null);
  return { price, prevClose: prev, change, changePct: pct ?? (change !== null && prev ? change / prev * 100 : null), spark: [], time: new Date().toISOString(), currency: 'USD', source: 'cnbc' };
}

// TradingView's public scanner: one POST for every symbol, no key.
let tvCache = null;
async function tradingview(symbol) {
  const tvSym = ALT[symbol] && ALT[symbol].tv;
  if (!tvSym) throw new Error('tradingview: no symbol mapping');
  if (!tvCache) {
    const tickers = symbols.map(s => ALT[s.symbol] && ALT[s.symbol].tv).filter(Boolean);
    const r = await fetch('https://scanner.tradingview.com/global/scan', {
      method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ symbols: { tickers, query: { types: [] } }, columns: ['close', 'change', 'change_abs'] })
    });
    if (!r.ok) throw new Error(`tradingview HTTP ${r.status}`);
    const j = await r.json();
    tvCache = {};
    for (const row of j.data || []) tvCache[row.s] = row.d;
  }
  const d = tvCache[tvSym];
  if (!d) throw new Error('tradingview: not in response');
  const [price, pct, change] = d;
  if (typeof price !== 'number') throw new Error('tradingview: no price');
  return { price, prevClose: typeof change === 'number' ? price - change : null, change: change ?? null, changePct: pct ?? null, spark: [], time: new Date().toISOString(), currency: 'USD', source: 'tradingview' };
}

async function bitcoin() {
  const j = await getJson('https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=1');
  const pts = (j.prices || []).map(p => p[1]);
  if (!pts.length) throw new Error('no prices');
  const price = pts[pts.length - 1], prev = pts[0];
  return { price, prevClose: prev, change: price - prev, changePct: ((price - prev) / prev) * 100, spark: sparkFrom(pts), time: new Date().toISOString(), currency: 'USD', source: 'coingecko', changeBasis: '24h' };
}

async function previous() {
  if (!PUBLISHED_URL) return {};
  try { const j = await getJson(PUBLISHED_URL + '?t=' + Date.now()); return j.quotes || {}; }
  catch (e) { console.log('no previous data:', e.message); return {}; }
}

const symbols = readSymbols();
const prev = await previous();
const quotes = {};
let ok = 0, failed = 0, yahooBlocked = false;
for (const { symbol, label, stooq: stooqSym } of symbols) {
  let q = null, errs = [];
  const sources = [['yahoo', () => yahoo(symbol)], ['cnbc', () => cnbc(symbol)], ['tradingview', () => tradingview(symbol)], ['stooq', () => stooq(stooqSym)]];
  for (const [name, fn] of sources) {
    if (name === 'yahoo' && yahooBlocked) { errs.push('yahoo: skipped (rate limited earlier)'); continue; }
    try { q = await fn(); break; }
    catch (e) {
      errs.push(name + ': ' + e.message);
      if (name === 'yahoo' && /429/.test(e.message)) yahooBlocked = true;
    }
  }
  if (q) {
    quotes[symbol] = { symbol, label, ...q };
    ok++; console.log(`OK   ${symbol.padEnd(6)} ${label.padEnd(14)} ${q.price} (${q.changePct?.toFixed(2)}%) via ${q.source}${errs.length ? ' [' + errs.join('; ') + ']' : ''}`);
  } else {
    failed++; console.log(`FAIL ${symbol.padEnd(6)} ${label.padEnd(14)} ${errs.join('; ')}`);
    if (prev[symbol]) { quotes[symbol] = { ...prev[symbol], label, stale: true }; console.log(`     kept previous value from ${prev[symbol].time}`); }
  }
  await sleep(600); // be polite to the sources
}
try {
  quotes.BTC = { symbol: 'BTC', label: 'Bitcoin', ...(await bitcoin()) };
  ok++; console.log(`OK   BTC    Bitcoin        ${quotes.BTC.price} (${quotes.BTC.changePct.toFixed(2)}%)`);
} catch (e) {
  failed++; console.log(`FAIL BTC    Bitcoin        ${e.message}`);
  if (prev.BTC) quotes.BTC = { ...prev.BTC, stale: true };
}

mkdirSync('data', { recursive: true });
writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString(), order: symbols.map(s => s.symbol).concat(['BTC']), quotes }, null, 1));
console.log(`\nwrote ${OUT}: ${Object.keys(quotes).length} symbols (${ok} fresh, ${failed} failed)`);
if (Object.keys(quotes).length === 0) process.exit(1);
