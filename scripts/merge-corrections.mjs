import { mkdir, open, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { POSITION_BASE, MAX_QUERY, normalize } from '../src/shared.mjs';
import { manuscriptVersion, parseManuscript, readManuscript, stamp } from './manuscript.mjs';

const {values: options, positionals: [input, ...extra]} = parseArgs({
  options: { apply: {type: 'boolean'}, final: {type: 'string'} }, allowPositionals: true
});
if (!input || extra.length) throw new Error('用法：npm run corrections:merge -- <审核结果.json> [--apply] [--final <Final 路径>]');
const {version, reviews} = JSON.parse(await readFile(input, 'utf8'));
if (version !== 1 || !Array.isArray(reviews)) throw new Error('请选择本地审核页导出的 JSON。');
const final = await realpath(resolve(options.final ?? '../FunshikiModel/Final'));
const work = join(final, '.community-corrections');
const journalPath = join(work, 'pending.json');
const logPath = join(work, 'applied.jsonl');
const conflictPath = join(work, 'conflicts.jsonl');
const registry = JSON.parse(await readFile('recordings.json', 'utf8'));
const records = new Map(Object.entries(registry).filter(([file, record]) => basename(file) === file &&
  record.status === 'reviewed').map(([file, record]) => [record.id, {file, record}]));
const readOptional = path => readFile(path, 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});
const jsonl = rows => rows.map(row => JSON.stringify(row) + '\n').join('');
async function atomicWrite(path, value) {
  const temp = path + '.corrections-tmp';
  await writeFile(temp, value);
  await rename(temp, path);
}

// Finish an interrupted write only when each file still matches its recorded before/after state.
async function finish(entries) {
  const current = await Promise.all(entries.map(entry => readOptional(entry.path)));
  for (const [i, {path, before, after}] of entries.entries()) {
    if (current[i] !== before && current[i] !== after) throw new Error('恢复中发现外部改动：' + path);
  }
  for (const [i, {path, after}] of entries.entries()) {
    if (current[i] !== after) await atomicWrite(path, after);
  }
  await rm(journalPath);
}

function replaceText(raw, changes) {
  const bom = raw.startsWith('\uFEFF') ? 1 : 0;
  const breaks = [...raw.matchAll(/\r\n/g)].map(({index}, i) => index - bom - i);
  const offset = position => position + bom + breaks.filter(at => at < position).length;
  const newline = breaks.length ? '\r\n' : '\n';
  let result = raw;
  for (const {at, original, text} of changes.sort((a, b) => b.at - a.at)) {
    const first = offset(at);
    const end = offset(at + original.length);
    if (raw.slice(first, end).replaceAll('\r\n', '\n') !== original) throw new Error('定位正文失败');
    result = result.slice(0, first) + text.replaceAll('\n', newline) + result.slice(end);
  }
  return result;
}

async function merge() {
  const pending = await readOptional(journalPath);
  if (pending) {
    if (!options.apply) throw new Error('上次写入需要恢复，请重跑带 --apply 的命令。');
    await finish(JSON.parse(pending));
  }
  const previous = await readOptional(logPath);
  const seen = new Set((previous ?? '').split('\n').filter(Boolean).map(line => JSON.parse(line).submission_key));
  const accepted = reviews.filter(row => row?.status === 'accepted');
  const byKey = Map.groupBy(accepted, entry => entry.submission_key);
  const conflicts = [];
  const applied = [];
  const writes = [];
  let skipped = 0;
  const conflict = (entry, reason, current) => conflicts.push({...entry, conflict: reason, current});
  const candidates = [];
  for (const [key, items] of byKey) {
    if (seen.has(key)) { skipped += items.length; continue; }
    const [entry] = items;
    const same = item => ['recording_id', 'line_id', 'timestamp', 'original_text', 'manuscript_version', 'accepted_text']
      .every(field => item[field] === entry[field]);
    if (!items.every(same)) {
      items.forEach(item => conflict(item, '同一提交编号有不同审核结果'));
      continue;
    }
    if (typeof key !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(key)) {
      conflict(entry, '提交编号无效'); continue;
    }
    skipped += items.length - 1;
    candidates.push(entry);
  }
  for (const [id, entries] of Map.groupBy(candidates, entry => entry.recording_id)) {
    const metadata = records.get(id);
    if (!metadata) { entries.forEach(entry => conflict(entry, '找不到已复核录播')); continue; }
    const {file, record} = metadata;
    let document, parsed;
    try {
      document = await readManuscript(final, file);
      parsed = parseManuscript(document.timed, record.duration, file);
    } catch (error) {
      entries.forEach(entry => conflict(entry, error.message));
      continue;
    }
    const {paths, raw, timed, plain} = document;
    const {rows, locations} = parsed;
    const currentVersion = manuscriptVersion(record, timed, plain);
    const plainOffset = plain.length - plain.trimStart().length;
    const untimed = timed.replace(stamp, '');
    const leading = untimed.length - untimed.trimStart().length;
    const timedChanges = [];
    const plainChanges = [];
    for (const [line, suggestions] of Map.groupBy(entries, entry => entry.line_id)) {
      const n = /^p[1-9]\d*$/.test(line) ? Number(line.slice(1)) - 1 : -1;
      const row = rows[n];
      const valid = suggestions.filter(entry => {
        if (!row || String(entry.timestamp) !== String(row.start) || entry.original_text !== row.text ||
            !/^[\da-f]{64}$/.test(entry.manuscript_version)) {
          conflict(entry, '段落编号、时间戳、原文或版本无法核对', row);
          return false;
        }
        const text = entry.accepted_text;
        if (typeof text !== 'string' || !text.trim() || text.trim() !== text || text === row.text ||
            /[\r\u0000]|\n[\t ]*\n/.test(text) || text.replace(stamp, '') !== text ||
            Array.from(normalize(text)).length + MAX_QUERY >= POSITION_BASE) {
          conflict(entry, '审核文本为空、未变化、携带时间标记、跨段或超出索引长度');
          return false;
        }
        return true;
      });
      if (new Set(valid.map(entry => entry.accepted_text)).size > 1) {
        valid.forEach(entry => conflict(entry, '同一段落有多条不同的通过建议', row));
        continue;
      }
      if (!valid.length) continue;
      const at = locations[n];
      const text = valid[0].accepted_text;
      timedChanges.push({at, original: row.text, text});
      plainChanges.push({at: timed.slice(0, at).replace(stamp, '').length - leading + plainOffset, original: row.text, text});
      for (const entry of valid) applied.push({...entry, previous_version: currentVersion, applied_at: new Date().toISOString()});
    }
    if (timedChanges.length) {
      const updated = [replaceText(raw[0], timedChanges), replaceText(raw[1], plainChanges)];
      for (const [i, path] of paths.entries()) writes.push({path, before: raw[i], after: updated[i]});
    }
  }
  console.log((options.apply ? '应用' : '预检') + '：' + applied.length + ' 条通过，' + skipped + ' 条重复，' + conflicts.length + ' 条冲突。');
  if (conflicts.length) {
    for (const entry of conflicts) console.log([entry.recording_id, entry.line_id, entry.submission_key, entry.conflict].join(' · '));
    await atomicWrite(conflictPath, jsonl(conflicts));
    console.log('冲突明细：' + conflictPath);
  }
  if (!options.apply || !writes.length) return;
  writes.push({path: logPath, before: previous, after: (previous ?? '') + jsonl(applied)});
  await atomicWrite(journalPath, JSON.stringify(writes));
  await finish(writes);
  console.log('修改日志：' + logPath);
}

await mkdir(work, {recursive: true});
const lockPath = join(work, 'merge.lock');
const lock = await open(lockPath, 'wx').catch(error => {
  if (error.code !== 'EEXIST') throw error;
  throw new Error('已有合并锁，请核对进程：' + lockPath);
});
try {
  await lock.writeFile(String(process.pid));
  await merge();
} finally {
  await lock.close();
  await rm(lockPath);
}
