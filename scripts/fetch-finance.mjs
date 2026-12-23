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
    .map(l => { const [symbol, label] = l.split('|').map(x => x.trim()); return { symbol, label: label || symbol }; });
}

async function getJson(url, headers = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

function sparkFrom(values, n = 40) {
  const v = values.filter(x => typeof x === 'number' && isFinite(x));
  if (v.length <= n) return v;
  const step = v.length / n;
  return Array.from({ length: n }, (_, i) => v[Math.floor(i * step)]).concat([v[v.length - 1]]);
}

async function yahoo(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=5m&includePrePost=false`;
  const j = await getJson(url);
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
let ok = 0, failed = 0;
for (const { symbol, label } of symbols) {
  try {
    quotes[symbol] = { symbol, label, ...(await yahoo(symbol)) };
    ok++; console.log(`OK   ${symbol.padEnd(6)} ${label.padEnd(14)} ${quotes[symbol].price} (${quotes[symbol].changePct?.toFixed(2)}%)`);
  } catch (e) {
    failed++; console.log(`FAIL ${symbol.padEnd(6)} ${label.padEnd(14)} ${e.message}`);
    if (prev[symbol]) { quotes[symbol] = { ...prev[symbol], label, stale: true }; console.log(`     kept previous value from ${prev[symbol].time}`); }
  }
  await new Promise(r => setTimeout(r, 400)); // be polite to Yahoo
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
