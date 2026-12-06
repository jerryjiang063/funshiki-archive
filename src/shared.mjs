export const PAGE_SIZE = 20;
export const CHUNK_SIZE = 32;
export const MAX_QUERY = 48;
export const CROSS_PARAGRAPH_GAP = 12;
export const POSITION_BASE = 65536;
export const normalize = (text) => Array.from(text, (char) =>
  (/^[\p{P}\p{Z}\s]$/u.test(char) ? '' : char.toLowerCase())).join('');

export function shardFor(gram) {
  let hash = 0;
  for (const char of gram) hash = (Math.imul(hash, 31) + char.codePointAt(0)) >>> 0;
  return Array.from(gram).length + '/' + (hash % 256).toString(16).padStart(2, '0');
}

export function timeString(seconds) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60]
    .map(part => String(part).padStart(2, '0')).join(':');
}

export function parseTime(value) {
  if (!/^\d{1,3}(?::[0-5]\d){1,2}$/.test(value)) return NaN;
  return value.split(':').reduce((value, part) => value * 60 + Number(part), 0);
}

export function videoLinks(recording, start) {
  const part = recording.parts.find(({from, to}) => start >= from && start < to);
  const source = new URL(recording.videoUrl);
  if (!part) return {source: source.href};
  const target = Math.max(0, Math.floor(start - part.from + part.offset));
  source.searchParams.set('p', part.p);
  source.searchParams.set('t', target);
  const embed = new URL('https://player.bilibili.com/player.html');
  for (const [key, value] of Object.entries({bvid: recording.bvid, p: part.p, cid: part.cid, t: target, autoplay: 0, danmaku: 0})) {
    if (value != null) embed.searchParams.set(key, value);
  }
  return {source: source.href, embed: embed.href, target};
}
