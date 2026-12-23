// Fetches the RSS feeds in news-feeds.txt and writes data/news.json for the ticker.
// No dependencies: a small regex parser is enough for RSS/Atom titles.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const OUT = 'data/news.json';
const PER_SOURCE = 15;
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const feeds = readFileSync('news-feeds.txt', 'utf8').split('\n')
  .map(l => l.trim()).filter(l => l && !l.startsWith('#'))
  .map(l => { const i = l.indexOf('|'); return { source: l.slice(0, i).trim(), url: l.slice(i + 1).trim() }; });

function decode(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function tag(block, name) {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return m ? decode(m[1]) : '';
}
function parse(xml, source) {
  const items = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const b of blocks) {
    const title = tag(b, 'title');
    if (!title) continue;
    const when = tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date');
    const t = when ? Date.parse(when) : NaN;
    items.push({ source, title, time: isNaN(t) ? null : new Date(t).toISOString() });
    if (items.length >= PER_SOURCE) break;
  }
  return items;
}

const all = [];
let failed = 0;
for (const f of feeds) {
  try {
    const r = await fetch(f.url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml, */*' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const items = parse(await r.text(), f.source);
    if (!items.length) throw new Error('no items parsed');
    console.log(`OK   ${f.source.padEnd(10)} ${items.length} headlines — "${items[0].title}"`);
    all.push(items);
  } catch (e) {
    failed++; console.log(`FAIL ${f.source.padEnd(10)} ${e.message}`);
  }
}
// Interleave sources so the ticker alternates between them.
const merged = [];
for (let i = 0; i < PER_SOURCE; i++) for (const list of all) if (list[i]) merged.push(list[i]);

mkdirSync('data', { recursive: true });
writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString(), sources: feeds.map(f => f.source), items: merged }, null, 1));
console.log(`\nwrote ${OUT}: ${merged.length} headlines from ${all.length} of ${feeds.length} sources`);
if (!merged.length) process.exit(1);
