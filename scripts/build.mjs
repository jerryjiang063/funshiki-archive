import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { home, archive, episode } from './pages.mjs';
import { formName, formPath, honeypot, metadataFields } from '../src/corrections.mjs';
import { CHUNK_SIZE, CROSS_PARAGRAPH_GAP, MAX_QUERY, POSITION_BASE, normalize, shardFor } from '../src/shared.mjs';

const records = JSON.parse(await readFile('recordings.json', 'utf8'));
const recordings = await Promise.all(Object.values(records).filter(record => ['reviewed', 'ai-reviewed'].includes(record.status)).map(async record => {
  const saved = JSON.parse(await readFile('corpus/' + record.id + '.json', 'utf8'));
  for (const [key, value] of Object.entries(record)) {
    if (JSON.stringify(saved[key]) !== JSON.stringify(value)) throw new Error('请重新导入：' + record.id);
  }
  return saved;
}));
recordings.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.id.localeCompare(b.id));
const buildHash = createHash('sha256').update('archive-index-v1').update(recordings.map(r => r.hash).join(','));
for (const file of ['scripts/build.mjs', 'src/shared.mjs']) buildHash.update(await readFile(file));
const version = buildHash.digest('hex').slice(0, 16);
const temporary = '.dist-' + process.pid;
const output = async (path, value) => {
  const target = join(temporary, path);
  await mkdir(dirname(target), {recursive:true});
  await writeFile(target, value);
};
const outputJSON = (path, value) => output('data/' + version + '/' + path, JSON.stringify(value));

function addPostings(index, rowId, own, continuation) {
  const chars = [...own, ...continuation];
  const shortGrams = new Set();
  for (let pos = 0; pos < chars.length; pos++) {
    for (let width = 1; width <= 3 && pos + width <= chars.length; width++) {
      // Short queries need one hit per paragraph. Three-character postings retain positions
      // in the continuation so longer queries can verify every character across a split.
      if (width < 3 && pos >= own.length) continue;
      const gram = chars.slice(pos, pos + width).join('');
      if (width < 3) {
        if (shortGrams.has(gram)) continue;
        shortGrams.add(gram);
      }
      const bucket = index[shardFor(gram)] ??= Object.create(null);
      (bucket[gram] ??= []).push(rowId * POSITION_BASE + pos);
    }
  }
}
const index = Object.create(null);
const catalog = [];
const timeline = [];
for (const recording of recordings) {
  const {id, rows, timed, plain, hash, file, ...metadata} = recording;
  const base = timeline.length;
  catalog.push({id, ...metadata, base, count: rows.length, manuscriptVersion: hash});
  const normalized = rows.map(row => Array.from(normalize(row.text)));
  for (const [i, row] of rows.entries()) {
    const own = normalized[i];
    if (own.length + MAX_QUERY >= POSITION_BASE) throw new Error('段落超出索引长度：' + row.id);
    const continuation = [];
    let added = 0;
    let last = row;
    for (let next = i + 1; next < rows.length && added < MAX_QUERY - 1; next++) {
      const following = rows[next];
      if (following.chapter !== row.chapter || following.speaker !== row.speaker || following.start - last.start > CROSS_PARAGRAPH_GAP) break;
      const tail = normalized[next].slice(0, MAX_QUERY - 1 - added);
      continuation.push(...tail);
      added += tail.length;
      last = following;
    }
    timeline.push([row.start, own.length]);
    if (!row.speaker) addPostings(index, base + i, own, continuation);
  }
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    await outputJSON('r/' + id + '/' + i / CHUNK_SIZE + '.json', rows.slice(i, i + CHUNK_SIZE));
  }
  const toText = markdown => markdown.replace(/^#{1,2} /gm, '').replace(/^> /gm, '').replace(/\*\*\[(\d+:\d+:\d+)\]\*\*/g, '[$1]');
  for (const [name, markdown] of [['timed', timed], ['plain', plain]]) {
    await output('data/' + version + '/r/' + id + '/' + name + '.md', markdown);
    await output('data/' + version + '/r/' + id + '/' + name + '.txt', toText(markdown));
  }
  await output('archive/' + id + '/index.html', episode(recording, version));
}
await Promise.all(Object.entries(index).map(([shard, bucket]) => outputJSON('i/' + shard + '.json', bucket)));
await outputJSON('catalog.json', catalog);
await outputJSON('timeline.json', timeline);
await outputJSON('shards.json', Object.keys(index));
await output('index.html', home(catalog, version));
await output('archive/index.html', archive(catalog, version));
await output(formPath.slice(1), `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>文稿纠错</title>
<form name="${formName}" method="POST" data-netlify="true" netlify-honeypot="${honeypot}" hidden>
<input type="hidden" name="form-name" value="${formName}"><input name="${honeypot}">
<input name="recording_name"><textarea name="suggested_text"></textarea><textarea name="reason"></textarea>
${metadataFields.filter(field => field !== 'recording_name').map(field => `<input type="hidden" name="${field}">`).join('')}
</form></html>`);
await cp('src', temporary, {recursive: true});
await rm('dist', {recursive: true, force: true});
await rename(temporary, 'dist');
console.log('已构建 dist · ' + catalog.length + ' 期 · ' + timeline.length + ' 段 · ' + Object.keys(index).length + ' 个索引分片');
