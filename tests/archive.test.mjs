import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile, cp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createSearch, queryTerms} from '../src/search.mjs';
import {CROSS_PARAGRAPH_GAP, normalize, videoLinks} from '../src/shared.mjs';

const json = (file) => readFile(file, 'utf8').then(JSON.parse);
const fixture = await json('corpus/onenote-2024-06-29.json');
const [version] = await readdir('dist/data');
const data = join('dist/data', version);
const catalog = await json(join(data, 'catalog.json'));
const timeline = await json(join(data, 'timeline.json'));
const present = new Set(await json(join(data, 'shards.json')));
const seen = new Map();
const search = createSearch(catalog, timeline, key => {
  if (!present.has(key)) return {};
  if (!seen.has(key)) seen.set(key, json(join(data, 'i', key + '.json')));
  return seen.get(key);
});
const exact = (q, options = {}) => search({q, episode: fixture.id, mode: 'exact', ...options});

test('中英文原文、标点、页码、来源与原始时间', async () => {
  const expected = fixture.rows.flatMap((row, index) => !row.speaker && row.text.includes('京吹') ? [index] : []);
  const first = await exact('京吹');
  assert.equal(first.total, expected.length);
  assert.equal(first.hits.length, 20);
  const second = await exact('京吹', {page: 2});
  const third = await exact('京吹', {page: 3});
  assert.deepEqual([...first.hits, ...second.hits, ...third.hits].map(hit => hit.row), expected);
  for (const hit of first.hits) {
    assert.equal(hit.id, fixture.id);
    assert.equal(hit.seconds, fixture.rows[hit.row].start);
  }
  assert.deepEqual(await exact('GBC'), await exact('gbc'));
  assert.deepEqual(await exact('GBC'), await exact('Gbc'));
  assert.deepEqual(await exact('GBC'), await exact('G B·C'));
  assert.equal((await search({q:'吹响上低音号', episode: fixture.id})).total, 0);
});

test('完整短语优先、部分匹配可关闭、通用单字保护', async () => {
  const terms = [...queryTerms('我是九流美')];
  assert.deepEqual(terms, [['我是九流美', 0], ['九流美', 1]]);
  const mixed = await search({q:'我觉得京吹', episode: fixture.id});
  assert.equal(mixed.hits[0].tier, 0);
  assert.ok(fixture.rows[mixed.hits[0].row].text.includes('我觉得京吹'));
  assert.ok(mixed.hits.some(hit => hit.tier === 1 && hit.term === '京吹'));
  assert.equal((await exact('我觉得京吹')).total, 1);
  await assert.rejects(exact('我'), /过于常见/);
  assert.ok((await exact('京')).total >= 47);
});

test('跨原稿段落连续匹配、日期范围、录播内搜索与时间筛选', async () => {
  const left = fixture.rows[0];
  const right = fixture.rows[1];
  // Locate a real paragraph boundary with matching chapter and a small time gap.
  const boundary = fixture.rows.findIndex((row, i, rows) => {
    const next = rows[i + 1];
    return next && !row.speaker && !next.speaker && next.chapter === row.chapter &&
      next.start - row.start <= CROSS_PARAGRAPH_GAP && Array.from(normalize(row.text)).length >= 7;
  });
  assert.notEqual(boundary, -1);
  const [a,b] = fixture.rows.slice(boundary, boundary + 2);
  const crossing = Array.from(normalize(a.text)).slice(-7).join('') + Array.from(normalize(b.text)).slice(0, 7).join('');
  const results = await exact(crossing);
  assert.ok(results.hits.some(hit => hit.row === boundary && hit.end === boundary + 1));
  assert.deepEqual(await exact('GBC', {episode: fixture.id}), await exact('GBC'));
  assert.equal((await exact('GBC', {episode:'different-recording'})).total, 0);
  assert.equal((await exact('GBC', {dateFrom:'2024-06-30'})).total, 0);
  const filtered = await exact('GBC', {from:'00:07:00', to:'00:08:00'});
  assert.ok(filtered.total > 0 && filtered.hits.every(hit => hit.seconds >= 420 && hit.seconds <= 480));
  await assert.rejects(exact('GBC', {from:'01:95:00'}), /有效/);
  assert.ok(left.start < right.start);
});

test('真实全文阅读、四种下载及 Bilibili 映射', async () => {
  const dir = join(data, 'r', fixture.id);
  const read = name => readFile(join(dir, name), 'utf8');
  assert.equal(await read('timed.md'), fixture.timed);
  assert.equal(await read('plain.md'), fixture.plain);
  assert.match(await read('timed.txt'), /\[00:03:27\] 嗯，喂喂喂/);
  assert.match(await read('plain.txt'), /^泛式录播 · 致敬传奇 OneNote 使用者/);
  assert.doesNotMatch(await read('plain.txt'), /\[00:03:27\]/);
  const html = await readFile(join('dist/archive', fixture.id, 'index.html'), 'utf8');
  assert.equal([...html.matchAll(/class="speech" id="p\d+"/g)].length, fixture.rows.length);
  assert.ok(html.includes(fixture.rows.at(-1).text));
  const {source, embed} = videoLinks(fixture, fixture.rows[6].start);
  assert.equal(new URL(source).searchParams.get('t'), '426');
  assert.equal(new URL(embed).searchParams.get('t'), '426');
  assert.equal(new URL(embed).searchParams.get('autoplay'), '0');
  assert.equal(new URL(embed).searchParams.get('cid'), '1600165428');
  const multipart = {...fixture, parts:[{p:1,from:0,to:200,offset:10}, {p:2,from:200,to:400,offset:4}]};
  assert.equal(videoLinks(multipart, 215).target, 19);
  assert.equal(new URL(videoLinks(multipart, 215).source).searchParams.get('p'), '2');
  assert.equal(videoLinks(multipart, 420).embed, undefined);
});

test('从空站增量导入真实文稿、更新索引且重复运行不重写', async () => {
  const work = await mkdtemp(join(tmpdir(), 'archive-import-'));
  try {
    await Promise.all(['scripts','src'].map(dir => cp(dir, join(work,dir), {recursive:true})));
    const execute = (script, ...args) => {
      const result = spawnSync(process.execPath, [script,...args], {cwd:work, encoding:'utf8'});
      assert.equal(result.status, 0, result.stderr);
      return result.stdout;
    };
    const manifest = join(work, 'recordings.json');
    await writeFile(manifest, '{}');
    assert.match(execute('scripts/build.mjs'), /0 期/);
    const final = join(work, 'Final');
    for (const [dir, body] of [['有时间轴', fixture.timed],['无时间轴', fixture.plain]]) {
      await mkdir(join(final, dir), {recursive: true});
      await writeFile(join(final, dir, fixture.file), body);
    }
    const registered = await json('recordings.json');
    await writeFile(manifest, JSON.stringify({[fixture.file]: registered[fixture.file]}));
    assert.match(execute('scripts/import.mjs', final), /更新 1 \/ 1 期/);
    assert.match(execute('scripts/import.mjs', final), /更新 0 \/ 1 期/);
    assert.match(execute('scripts/build.mjs'), /1 期 · 816 段/);
    assert.ok((await readFile(join(work,'dist/archive/index.html'),'utf8')).includes(fixture.title));
    const [hash] = await readdir(join(work, 'dist/data'));
    const base = join(work,'dist/data',hash);
    const nextSearch = createSearch(await json(join(base,'catalog.json')), await json(join(base,'timeline.json')),
      key => json(join(base, 'i', key + '.json')));
    assert.equal((await nextSearch({q:'京吹',mode:'exact'})).total, 47);
  } finally {
    await rm(work, {recursive:true, force:true});
  }
});

test('纠错只合并通过的台词，保留两个 Final 版本的时间和其余内容，再生成搜索和下载', async () => {
  const work = await mkdtemp(join(tmpdir(), 'archive-corrections-'));
  const final = join(work, 'Final');
  const timed = join(final, '有时间轴', fixture.file);
  const plain = join(final, '无时间轴', fixture.file);
  const beforeTimed = '\uFEFF' + fixture.timed.replaceAll('\n', '\r\n');
  const beforePlain = fixture.plain;
  const input = join(work, 'reviews.json');
  const row = fixture.rows[0];
  const replacement = row.text + '\n蓝色校对示例。';
  const entry = (i, overrides = {}) => ({
    submission_key: randomUUID(), recording_id: fixture.id, status: 'accepted', manuscript_version: fixture.hash,
    line_id: fixture.rows[i].id, timestamp: fixture.rows[i].start, original_text: fixture.rows[i].text,
    accepted_text: replacement, ...overrides
  });
  const accepted = entry(0);
  const reviews = [accepted, accepted, entry(1, {timestamp: 1}), entry(2, {original_text: '旧原文'}),
    entry(3, {line_id: 'p9999'}), entry(4), entry(4, {accepted_text: '另一个改法'}),
    entry(5, {status: 'rejected'}), entry(6, {status: 'pending'}), entry(7, {recording_id: 'unknown'})];
  const execute = (script, ...args) => {
    const result = spawnSync(process.execPath, ['scripts/' + script + '.mjs', ...args], {cwd: work, encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  try {
    const registered = await json('recordings.json');
    await Promise.all([
      ...['scripts', 'src'].map(dir => cp(dir, join(work, dir), {recursive: true})),
      writeFile(join(work, 'recordings.json'), JSON.stringify({[fixture.file]: registered[fixture.file]}))
    ]);
    await Promise.all(['有时间轴', '无时间轴'].map(dir => mkdir(join(final, dir), {recursive: true})));
    await Promise.all([[timed, beforeTimed], [plain, beforePlain], [input, JSON.stringify({version: 1, reviews})]]
      .map(([path, body]) => writeFile(path, body)));
    const run = (...args) => execute('merge-corrections', input, '--final', final, ...args);
    assert.match(run(), /预检：1 条通过，1 条重复，6 条冲突/);
    assert.equal(await readFile(timed, 'utf8'), beforeTimed);
    assert.match(run('--apply'), /应用：1 条通过，1 条重复，6 条冲突/);
    assert.equal(await readFile(timed, 'utf8'), beforeTimed.replace(row.text, replacement.replaceAll('\n', '\r\n')));
    assert.equal(await readFile(plain, 'utf8'), beforePlain.replace(row.text, replacement));
    assert.match(run('--apply'), /应用：0 条通过，2 条重复，6 条冲突/);
    const log = await readFile(join(final, '.community-corrections', 'applied.jsonl'), 'utf8');
    assert.equal(JSON.parse(log).submission_key, accepted.submission_key);
    assert.match(execute('import', final), /更新 1 \/ 1 期/);
    assert.match(execute('build'), /816 段/);
    const result = await json(join(work, 'corpus', fixture.id + '.json'));
    assert.notEqual(result.hash, fixture.hash);
    assert.deepEqual(result.rows, [{...row, text: replacement}, ...fixture.rows.slice(1)]);
    const [hash] = await readdir(join(work, 'dist/data'));
    const base = join(work, 'dist/data', hash);
    const rebuilt = createSearch(await json(join(base, 'catalog.json')), await json(join(base, 'timeline.json')),
      key => json(join(base, 'i', key + '.json')));
    assert.equal((await rebuilt({q: '蓝色校对示例', mode: 'exact'})).hits[0].seconds, row.start);
    assert.ok((await readFile(join(base, 'r', fixture.id, 'plain.md'), 'utf8')).includes(replacement));
  } finally {
    await rm(work, {recursive: true, force: true});
  }
});
