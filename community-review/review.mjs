import { timeString, videoLinks } from '/shared.mjs';

const $ = selector => document.querySelector(selector);
const items = new Map();
const records = new Map(Object.values(await fetch('/recordings.json').then(response => response.json()))
  .filter(record => record.status === 'reviewed').map(record => [record.id, record]));
const states = {pending: '待审核', accepted: '已通过', rejected: '已拒绝'};
const fields = ['submission_key', 'recording_name', 'recording_id', 'line_id', 'timestamp',
  'original_text', 'suggested_text', 'reason', 'submitted_at', 'manuscript_version'];
const reviewFields = ['status', 'accepted_text', 'review_note', 'reviewed_at'];
const lineEndings = value => String(value ?? '').replaceAll('\r\n', '\n');

function csvRows(text) {
  const rows = [];
  const cell = /("(?:[^"]|"")*"|[^",\r\n]*)(,|\r\n|\n|\r|$)/y;
  let cursor = 0;
  while (cursor < text.length) {
    const row = [];
    let match;
    do {
      cell.lastIndex = cursor;
      match = cell.exec(text);
      if (!match) throw new Error('CSV 格式无效。');
      cursor = cell.lastIndex;
      const value = match[1];
      row.push(value.startsWith('"') ? value.slice(1, -1).replaceAll('""', '"') : value);
    } while (match[2] === ',');
    if (row.length > 1 || row[0]) rows.push(row);
  }
  const header = rows.shift();
  if (!header?.includes('submission_key')) throw new Error('CSV 中缺少提交编号列。');
  return rows.map(row => {
    if (row.length !== header.length) throw new Error('CSV 数据列与标题列不一致。');
    return Object.fromEntries(header.map((key, i) => [key, row[i]]));
  });
}

function importRows(text, csv) {
  text = text.replace(/^\uFEFF/, '');
  const source = csv ? csvRows(text) : JSON.parse(text);
  const reviewed = source?.version === 1 && Array.isArray(source.reviews);
  const rows = reviewed ? source.reviews : source;
  if (!Array.isArray(rows)) throw new Error('请选择 Netlify 数据或本页导出的审核文件。');
  return rows.map(row => {
    const values = row.data ?? row;
    const item = Object.fromEntries(fields.map(field => [field, lineEndings(values[field])]));
    if (!item.submission_key || !item.recording_id || !item.line_id || !item.original_text || !item.suggested_text) {
      throw new Error('导入数据缺少纠错字段。');
    }
    item.netlify_submitted_at = row.created_at ?? row['Created At'] ?? row.netlify_submitted_at ?? '';
    if (reviewed) for (const field of reviewFields) item[field] = lineEndings(values[field]);
    if (!Object.hasOwn(states, item.status)) item.status = 'pending';
    return item;
  });
}

function render() {
  const filter = $('#filter').value;
  const list = $('#items');
  const cards = [];
  for (const item of items.values()) {
    if (filter !== 'all' && filter !== item.status) continue;
    const card = $('#card').content.firstElementChild.cloneNode(true);
    const find = selector => card.querySelector(selector);
    const record = records.get(item.recording_id);
    const seconds = /^\d+$/.test(item.timestamp) ? Number(item.timestamp) : NaN;
    find('h2').textContent = record?.title ?? item.recording_name;
    find('.details').textContent = [item.recording_id, item.line_id,
      Number.isSafeInteger(seconds) ? timeString(seconds) : '时间未知',
      states[item.status], item.netlify_submitted_at || item.submitted_at,
      '文稿版本 ' + item.manuscript_version].join(' · ');
    const video = find('.video');
    if (record) {
      const videoUrl = 'https://www.bilibili.com/video/' + record.bvid + '/';
      const {source, target} = videoLinks({...record, videoUrl}, seconds);
      video.href = source;
      if (target === undefined) video.textContent = '打开 Bilibili 原视频（该段无时间映射）↗';
    } else video.hidden = true;
    find('.original').textContent = item.original_text;
    find('.suggestion').textContent = item.suggested_text;
    find('.reason').textContent = item.reason ? '修改理由　' + item.reason : '';
    const text = find('[name=accepted_text]');
    const note = find('[name=review_note]');
    text.value = item.accepted_text || item.suggested_text;
    note.value = item.review_note ?? '';
    card.addEventListener('click', event => {
      const action = event.target.dataset.action;
      if (!action) return;
      const accepted = action === 'accept' || action === 'edited';
      const value = (action === 'accept' ? item.suggested_text : text.value).trim();
      if (accepted && (!value || value === item.original_text || /\n[\t ]*\n/.test(value))) {
        find('.message').textContent = '请填写一段与原文不同的台词。';
        return;
      }
      item.status = accepted ? 'accepted' : action === 'reject' ? 'rejected' : 'pending';
      item.accepted_text = accepted ? value : '';
      item.review_note = note.value.trim();
      item.reviewed_at = new Date().toISOString();
      render();
    });
    // Preserve in-progress edits when filters or other decisions re-render the list.
    text.addEventListener('input', () => {
      item.accepted_text = text.value;
      item.status = 'pending';
      item.reviewed_at = new Date().toISOString();
    });
    note.addEventListener('input', () => { item.review_note = note.value; item.reviewed_at = new Date().toISOString(); });
    cards.push(card);
  }
  list.replaceChildren(...cards);
  $('#export').disabled = items.size === 0;
  $('#status').textContent = '共 ' + items.size + ' 条 · 待审核 ' +
    [...items.values()].filter(item => item.status === 'pending').length + ' 条 · 当前显示 ' + cards.length + ' 条';
}

$('#file').addEventListener('change', async event => {
  try {
    for (const file of event.target.files) {
      for (const item of importRows(await file.text(), /\.csv$/i.test(file.name))) {
        const existing = items.get(item.submission_key);
        if (!existing || (item.reviewed_at && item.reviewed_at >= (existing.reviewed_at ?? ''))) items.set(item.submission_key, item);
      }
    }
    render();
  } catch (error) {
    render();
    $('#status').textContent += '。导入失败：' + error.message;
  } finally {
    event.target.value = '';
  }
});
$('#filter').addEventListener('change', render);
$('#export').addEventListener('click', () => {
  const data = JSON.stringify({version: 1, reviews: [...items.values()]}, null, 2);
  const url = URL.createObjectURL(new Blob([data], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'correction-reviews-' + new Date().toISOString().slice(0, 10) + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
render();
