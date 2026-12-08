import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseTime } from '../src/shared.mjs';

const clean = value => value.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
export const stamp = /\*\*\[(\d{1,3}:[0-5]\d:[0-5]\d)\]\*\* /g;
export const digest = value => createHash('sha256').update(value).digest('hex');
export const manuscriptVersion = (record, timed, plain) => digest(JSON.stringify([record, timed, plain, 2]));

export async function readManuscript(final, file) {
  const paths = ['有时间轴', '无时间轴'].map(dir => join(final, dir, file));
  const raw = await Promise.all(paths.map(path => readFile(path, 'utf8')));
  const [timed, plain] = raw.map(clean);
  if (timed.replace(stamp, '').trim() !== plain.trim()) throw new Error('两份文稿正文不同：' + file);
  return {paths, raw, timed, plain};
}

export function parseManuscript(timed, duration, file) {
  const chapters = [];
  const rows = [];
  const locations = [];
  const blocks = timed.trim().split(/\n[\t ]*\n+/);
  if (!blocks.some(block => block.startsWith('## '))) chapters.push({title: '全文', row: 0});
  let offset = 0;
  for (const block of blocks) {
    const first = timed.indexOf(block, offset);
    offset = first + block.length;
    if (/^# /.test(block)) continue;
    if (/^## /.test(block)) {
      chapters.push({title: block.slice(3).trim(), row: rows.length});
      continue;
    }
    const match = /^(?:(> .+?) )?\*\*\[(\d{1,3}:[0-5]\d:[0-5]\d)\]\*\* ([\s\S]+)$/.exec(block);
    if (!match || chapters.length === 0) throw new Error('缺少段落时间或章节：' + block.slice(0, 80));
    const start = parseTime(match[2]);
    if (start < (rows.at(-1)?.start ?? 0) || start >= duration) throw new Error('段落时间无效：' + match[2]);
    rows.push({id: 'p' + (rows.length + 1), start, chapter: chapters.length - 1, text: match[3], speaker: match[1]?.slice(2) ?? null});
    locations.push(offset - match[3].length);
  }
  if (!rows.length) throw new Error('空文稿：' + file);
  rows.forEach((row, index) => { row.end = rows[index + 1]?.start ?? duration; row.endBasis = 'next-start-boundary'; });
  return {chapters, rows, locations};
}
