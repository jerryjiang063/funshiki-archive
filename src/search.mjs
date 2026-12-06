import { MAX_QUERY, PAGE_SIZE, POSITION_BASE, normalize, parseTime, shardFor } from './shared.mjs';

const common = new Set(Array.from('我是的了在有和也他她它你您这那就都不又还能会去说吗呢啊哦嗯得着把给让对从而要可被为用与及个很好但没来到过中上下一多么嘛吧其所之于哪怎再向此每各'));
const segmenter = new Intl.Segmenter('zh', {granularity: 'word'});
const useful = (text) => /^[a-z0-9][a-z0-9+]{1,}$/i.test(text) || (Array.from(text).length >= 3 &&
  Array.from(text).some(char => !common.has(char)) && !/^\d+$/u.test(text));

export function queryTerms(raw, mode = 'partial') {
  const phrase = normalize(raw);
  const size = Array.from(phrase).length;
  if (!size) throw new Error('请输入一个关键词。');
  if (size > MAX_QUERY) throw new Error('查询最多可包含 48 个字，请缩短原句。');
  if (size === 1 && common.has(phrase)) throw new Error('这个单字过于常见，请输入更具体的关键词。');
  const terms = new Map([[phrase, 0]]);
  if (mode === 'exact' || size < 4) return terms;
  function add(value, tier, stripped = false) {
    const term = normalize(value);
    const shortCore = stripped && /^\p{Script=Han}{2}$/u.test(term) && Array.from(term).some(char => !common.has(char));
    if ((shortCore || useful(term)) && !terms.has(term) && terms.size < 8) terms.set(term, tier);
  }
  for (const part of raw.split(/[\p{P}\s]+/u)) add(part, 1);
  const core = phrase.replace(/^(?:我不是|他不是|她不是|你不是|我是|你是|他是|她是|这是|那是|这就是|我觉得|我喜欢|你觉得|你喜欢|关于|请问)/u, '');
  if (core !== phrase) add(core, 1, true);
  if (terms.size === 1 && !/^[a-z0-9]+$/i.test(phrase)) {
    const segments = [...segmenter.segment(phrase)].filter(part => part.isWordLike).map(part => part.segment).filter(useful);
    for (const term of segments.sort((a, b) => b.length - a.length).slice(0, 3)) add(term, terms.size === 1 ? 1 : 2);
  }
  return terms;
}

const lowerBound = (sorted, needle) => {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const middle = (lo + hi) >>> 1;
    if (sorted[middle] < needle) lo = middle + 1;
    else hi = middle;
  }
  return lo;
};

export function createSearch(catalog, timeline, loadShard) {
  const cache = new Map();
  async function match(term, tier, selected, from, to, found) {
    const chars = Array.from(term);
    const width = Math.min(chars.length, 3);
    const pieces = Array.from({length: chars.length - width + 1}, (_, at) => ({
      gram: chars.slice(at, at + width).join(''), at
    }));
    const shards = new Map();
    for (let i = 0; i < pieces.length; i += 6) {
      await Promise.all(pieces.slice(i, i + 6).map(async ({gram}) => {
        const shard = shardFor(gram);
        shards.set(shard, await loadShard(shard));
      }));
    }
    const lists = pieces.map(({gram, at}) => ({items: shards.get(shardFor(gram))[gram] ?? [], at}));
    lists.sort((a, b) => a.items.length - b.items.length);
    const [anchor, ...rest] = lists;
    if (!anchor.items.length) return;

    for (const recording of selected) {
      const start = lowerBound(anchor.items, recording.base * POSITION_BASE);
      const limit = (recording.base + recording.count) * POSITION_BASE;
      for (let index = start; index < anchor.items.length && anchor.items[index] < limit; index++) {
        const position = anchor.items[index] - anchor.at;
        const row = Math.floor(anchor.items[index] / POSITION_BASE);
        const at = position - row * POSITION_BASE;
        const [seconds, length] = timeline[row];
        if (found.has(row) || at < 0 || at >= length || seconds < from || seconds > to) continue;
        if (!rest.every(({items, at}) => items[lowerBound(items, position + at)] === position + at)) continue;
        let end = row;
        let remainder = chars.length - (length - at);
        while (remainder > 0 && end + 1 < recording.base + recording.count) {
          end++;
          remainder -= timeline[end][1];
        }
        found.set(row, {row: row - recording.base, end: end - recording.base, tier, term, id: recording.id, seconds});
        if (found.size > 20000) throw new Error('匹配超过 20,000 段，请限制录播、日期或视频时间。');
      }
    }
  }

  return async function search(options) {
    const {q, episode, dateFrom, dateTo, order, from, to, mode} = options;
    const first = from ? parseTime(from) : 0;
    const last = to ? parseTime(to) : Infinity;
    if (Number.isNaN(first) || Number.isNaN(last) || first > last) throw new Error('请输入有效的起止时间，例如 01:30:00。');
    if (dateFrom && dateTo && dateFrom > dateTo) throw new Error('直播开始日期应早于结束日期。');
    const terms = queryTerms(q, mode);
    const key = JSON.stringify([[...terms], episode, dateFrom, dateTo, order, first, last]);
    let hits = cache.get(key);
    if (!hits) {
      const selected = catalog.filter(r => (!episode || r.id === episode) &&
        (!dateFrom || (r.date && r.date >= dateFrom)) && (!dateTo || (r.date && r.date <= dateTo)));
      const found = new Map();
      for (const [term, tier] of terms) await match(term, tier, selected, first, last, found);
      // One hit per paragraph. A cross-paragraph hit subsumes lower-ranked hits within its span.
      hits = [];
      const ranks = new Map(catalog.map((r, i) => [r.id, {current: i, old: catalog.length - i, unknown: !r.date}]));
      const overlaps = new Map();
      for (const [row, hit] of [...found].sort(([a, x], [b, y]) => x.tier - y.tier || a - b)) {
        if (overlaps.has(row)) continue;
        for (let pos = 1; pos <= hit.end - hit.row; pos++) overlaps.set(row + pos, true);
        hits.push(hit);
      }
      const byEpisode = (a, b) => {
        const left = ranks.get(a.id);
        const right = ranks.get(b.id);
        if (left.unknown !== right.unknown) return Number(left.unknown) - Number(right.unknown);
        return order === 'old' ? left.old - right.old : left.current - right.current;
      };
      hits.sort((a, b) => (order === 'new' || order === 'old' ? byEpisode(a, b) || a.tier - b.tier :
        a.tier - b.tier || byEpisode(a, b)) || a.row - b.row);
      if (cache.size >= 12) cache.delete(cache.keys().next().value);
      cache.set(key, hits);
    }
    const total = hits.length;
    const page = Math.max(1, Math.min(Number(options.page) || 1, Math.ceil(total / PAGE_SIZE)));
    return {total, page, hits: hits.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)};
  };
}
