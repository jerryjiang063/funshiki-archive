import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseTime } from '../src/shared.mjs';

const final = resolve(process.argv[2] ?? '../FunshikiModel/Final');
const metadata = JSON.parse(await readFile('recordings.json', 'utf8'));
await mkdir('corpus', {recursive: true});

const clean = (value) => value.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
const stamp = /\*\*\[(\d{1,3}:[0-5]\d:[0-5]\d)\]\*\* /g;
const promised = [];
for (const [file, record] of Object.entries(metadata)) {
  if (record.status !== 'reviewed') continue;
  if (!/^[a-z0-9-]+$/.test(record.id) || basename(file) !== file ||
      !/^BV[\da-z]{10}$/i.test(record.bvid) || !Number.isInteger(record.duration) || record.duration <= 0 ||
      (record.date != null && !/^\d{4}-\d{2}-\d{2}$/.test(record.date))) {
    throw new Error('录播元数据无效：' + file);
  }
  for (const [i, part] of record.parts.entries()) {
    if (![part.from, part.to, part.offset, part.p].every(Number.isInteger) || part.p < 1 ||
        part.from < (record.parts[i - 1]?.to ?? 0) || part.to <= part.from || part.offset < 0 || part.to > record.duration) {
      throw new Error('分 P 时间映射无效：' + file);
    }
  }
  promised.push({file, record});
}
if (new Set(promised.map(({record}) => record.id)).size !== promised.length ||
    new Set(promised.map(({record}) => record.bvid + ':' + record.parts.map(({p}) => p).join(','))).size !== promised.length) {
  throw new Error('录播 ID 或 Bilibili 分 P 重复');
}

const prepared = [];
for (const {file, record} of promised) {
  const [timed, plain] = await Promise.all(['有时间轴', '无时间轴'].map(dir => readFile(join(final, dir, file), 'utf8').then(clean)));
  if (timed.replace(stamp, '').trim() !== plain.trim()) throw new Error('两份文稿正文不同：' + file);
  const target = join('corpus', record.id + '.json');
  const hash = createHash('sha256').update(JSON.stringify([record, timed, plain, 2])).digest('hex');
  const existing = await readFile(target, 'utf8').then(JSON.parse).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (existing?.hash === hash) continue;
  const chapters = [];
  const rows = [];
  for (const block of timed.trim().split(/\n[\t ]*\n+/)) {
    if (/^# /.test(block)) continue;
    if (/^## /.test(block)) {
      chapters.push({title: block.slice(3).trim(), row: rows.length});
      continue;
    }
    const match = /^(?:(> .+?) )?\*\*\[(\d{1,3}:[0-5]\d:[0-5]\d)\]\*\* ([\s\S]+)$/.exec(block);
    if (!match || chapters.length === 0) throw new Error('缺少段落时间或章节：' + block.slice(0, 80));
    const start = parseTime(match[2]);
    if (start < (rows.at(-1)?.start ?? 0) || start >= record.duration) throw new Error('段落时间无效：' + match[2]);
    rows.push({id: 'p' + (rows.length + 1), start, chapter: chapters.length - 1, text: match[3], speaker: match[1]?.slice(2) ?? null});
  }
  if (!rows.length) throw new Error('空文稿：' + file);
  // The reading edition gives start times. The next start is an upper bound, not a subtitle end.
  rows.forEach((row, index) => { row.end = rows[index + 1]?.start ?? record.duration; row.endBasis = 'next-start-boundary'; });
  const videoUrl = 'https://www.bilibili.com/video/' + record.bvid + '/';
  const words = rows.reduce((sum, row) => sum + Array.from(row.text.matchAll(/[\p{L}\p{N}]/gu)).length, 0);
  prepared.push({target, data: {...record, videoUrl, file, hash, words, chapters, rows, timed, plain}});
}
for (const {target, data} of prepared) {
  const temporary = target + '.tmp';
  await writeFile(temporary, JSON.stringify(data));
  await rename(temporary, target);
  console.log(data.rows.length + ' 段  ' + data.title);
}
const matched = new Set(promised.map(({file}) => file));
for (const name of await readdir(join(final, '有时间轴'))) {
  if (name.endsWith('.md') && !matched.has(name)) console.log('跳过未登记或未复核文稿：' + name);
}
console.log('更新 ' + prepared.length + ' / ' + promised.length + ' 期');

