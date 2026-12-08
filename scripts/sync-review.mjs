import {execFileSync} from 'node:child_process';
import {readFile, readdir, mkdir, writeFile, rename} from 'node:fs/promises';
import {join, resolve, basename} from 'node:path';
import {manuscriptVersion, parseManuscript, readManuscript, stamp} from './manuscript.mjs';

const root = resolve(process.argv[2] || '../FunshikiModel');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const optional = path => json(path).catch(e => { if (e.code !== 'ENOENT') throw e; });
const registry = await json('recordings.json');
const published = {};
const titles = await json('publisher-titles.json');
let newTitles = false;
function displayTitle(record) {
  if (!titles[record.bvid]) {
    titles[record.bvid] = JSON.parse(execFileSync('python', ['scripts/bilibili-metadata.py',record.bvid,root], {encoding:'utf8'}));
    newTitles = true;
  }
  const {title,pages} = titles[record.bvid];
  const number = record.parts[0]?.p;
  const part = pages.find(page => page.p === number);
  if (!part || !title?.trim()) throw Error('缺少已核实的视频或分 P 标题 ' + record.bvid);
  if (pages.length === 1) return title;
  const descriptive = part.name && !/^20\d{6}_\d{6}/.test(part.name) && !/^【\d+月\d+日】P\d+$/i.test(part.name);
  return title + ' · P' + number + (descriptive ? ' ' + part.name : '');
}
const local = join(root, 'local_review');
const read = async path => (await readFile(path, 'utf8')).replace(/^\uFEFF/, '').replaceAll('\r\n','\n');
async function save(path, data) {
  await writeFile(path + '.tmp', data);
  await rename(path + '.tmp', path);
}
await mkdir('corpus', {recursive:true});
async function publish(file, metadata, results, draft) {
  const delivery = await optional(join(results, 'delivery_status.json'));
  const remaining = await optional(join(results, 'needs_recheck.json'));
  const confirmed = delivery?.status === 'confirmed' && delivery.unresolved?.length === 0 && remaining?.length === 0;
  const record = {...metadata, title:displayTitle(metadata), status:confirmed ? 'reviewed' : 'ai-reviewed'};
  let manuscript;
  if (confirmed) manuscript = await readManuscript(join(root,'Final'),file);
  else {
    const paths = draft ? ['draft_timed.md','draft.md'] : ['transcript_reviewed_timed.md','transcript_reviewed.md'];
    const [timed, plain] = await Promise.all(paths.map(async name => (await read(join(draft || results,name)))
      .replace(/^> 已完成全文文字审阅，人工确认状态见本地复核后台。\n\n/m,'')));
    if (timed.replace(stamp,'').trim() !== plain.trim()) throw Error('两版正文不一致 ' + file);
    manuscript = {timed,plain};
  }
  const {timed,plain} = manuscript;
  const hash = manuscriptVersion(record,timed,plain);
  const path = join('corpus',record.id + '.json');
  if ((await optional(path))?.hash !== hash) {
    const {chapters,rows} = parseManuscript(timed,record.duration,file);
    const url = new URL('https://www.bilibili.com/video/' + record.bvid + '/');
    if (record.parts.length === 1 && record.parts[0].p > 1) url.searchParams.set('p',record.parts[0].p);
    const words = rows.reduce((n,r) => n + (r.text.match(/[\p{L}\p{N}]/gu) || []).length,0);
    await save(path,JSON.stringify({...record,videoUrl:url.href,file,hash,words,chapters,rows,timed,plain}));
  }
  published[file] = record;
}
const legacy = Object.entries(registry).find(([,r]) => r.id === 'onenote-2024-06-29');
if (legacy && (await json(join(root,'stage3_episode1_review','quality_report.json'))).episode === 'E01')
  await publish(...legacy,join(local,'results'));

for (const episode of (await readdir(join(root,'outputs'))).sort()) {
  const dir = join(root,'outputs',episode);
  const draft = join(dir,'ai_review');
  const coverage = await optional(join(draft,'coverage.json'));
  if (!coverage?.full_text_reviewed) continue;
  const report = await json(join(draft,'quality_report.json'));
  const source = await json(join(dir,'quality_report.json'));
  let next = 1;
  for (const span of coverage.spans) {
    if (span.first_id !== 'S'+String(next).padStart(7,'0')) throw Error('审阅范围不连续 ' + episode);
    next = Number(span.last_id.slice(1))+1;
  }
  if (!report.full_text_reviewed || !source.complete_video || !coverage.source_fingerprint ||
      [coverage,report].some(r => r.source_fingerprint !== source.source_fingerprint ||
        r.reviewed !== source.raw_segments || r.total !== next-1 || r.total !== r.reviewed)) continue;
  const stem = basename(source.settings.path,'.mp4');
  const file = stem+'.md';
  const [,bvid,part] = /^(BV[\da-z]{10})_P(\d+)/i.exec(stem);
  const duration = Math.ceil(source.media.duration_ms/1000);
  const date = stem.match(/_(20\d\d)(\d\d)(\d\d)_/);
  const record = registry[file] || {id:bvid.toLowerCase()+'-p'+Number(part),
    date:date ? date.slice(1).join('-') : null,bvid,duration,topics:[],parts:[{p:Number(part),from:0,to:duration,offset:0}]};
  await publish(file,record,join(local,'batch_results',episode),draft);
}
if (newTitles) await save('publisher-titles.json',JSON.stringify(titles,null,2)+'\n');
await save('recordings.json',JSON.stringify(published,null,2)+'\n');
console.log(Object.keys(published).length+' 期');
