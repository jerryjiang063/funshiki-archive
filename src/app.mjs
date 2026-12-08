import { CHUNK_SIZE, PAGE_SIZE, normalize, timeString, videoLinks } from './shared.mjs';
import { correctionEditor, correctionLabel } from './corrections.mjs';

const {page, index, recording} = document.documentElement.dataset;
const root = '/data/' + index + '/';
const get = async (path) => {
  const response = await fetch(root + path);
  if (!response.ok) throw new Error('档案数据加载失败，请重试。');
  return response.json();
};
const $ = (selector) => document.querySelector(selector);
const recruitment = $('#review-recruitment');
if (recruitment) {
  try {
    const key = 'funshiki-archive:review-recruitment-seen';
    if (sessionStorage.getItem(key) === null) {
      sessionStorage.setItem(key, '1');
      recruitment.showModal();
    }
  } catch {
    // Skip the announcement if the browser cannot remember it for this tab.
  }
}
function element(tag, text, attrs = {}) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}
function correctionControl(record, row, showTime = false) {
  const wrapper = element('div');
  const button = element('button', correctionLabel + (showTime ? ' · ' + timeString(row.start) : ''),
    {type: 'button', class: 'correction-trigger'});
  wrapper.append(button);
  button.onclick = () => correctionEditor(button, record, row, element);
  return wrapper;
}
const catalog = () => catalog.pending ??= get('catalog.json').catch(error => { catalog.pending = null; throw error; });
const chunks = new Map();
function getRows(id, count, first, last) {
  const start = Math.max(0, first);
  const end = Math.min(last, count - 1);
  if (end < start) return Promise.resolve([]);
  const size = Math.floor(end / CHUNK_SIZE) - Math.floor(start / CHUNK_SIZE) + 1;
  return Promise.all(Array.from({length: size}, (_, i) => {
    const number = Math.floor(start / CHUNK_SIZE) + i;
    const path = 'r/' + id + '/' + number + '.json';
    if (!chunks.has(path)) {
      chunks.set(path, get(path).catch(error => { chunks.delete(path); throw error; }));
      if (chunks.size > 64) chunks.delete(chunks.keys().next().value);
    }
    return chunks.get(path);
  })).then(data => data.flat().slice(start % CHUNK_SIZE, start % CHUNK_SIZE + end - start + 1));
}

function setThemeLabel() {
  const dark = document.documentElement.dataset.theme === 'dark' ||
    (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  $('#theme').setAttribute('aria-label', dark ? '切换浅色模式' : '切换深色模式');
  return dark;
}
setThemeLabel();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', setThemeLabel);
$('#theme').addEventListener('click', () => {
  const theme = setThemeLabel() ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('archive-theme', theme); } catch { /* Theme remains active on this page. */ }
  setThemeLabel();
});

if (page === 'archive') {
  const form = $('#archive-filters');
  const list = $('#archive-list');
  const cards = [...list.children];
  const status = $('#archive-status');
  const navigation = $('#archive-pages');
  let matches = cards;
  let pageSize = 10;

  function renderPage(number = 1) {
    const total = matches.length;
    const last = Math.max(1, Math.ceil(total / pageSize));
    const current = Math.max(1, Math.min(last, number));
    const start = (current - 1) * pageSize;
    const end = Math.min(start + pageSize, total);
    list.replaceChildren(...matches.slice(start, end));
    status.textContent = total ? '共 ' + total + ' 期录播' : '没有符合筛选条件的录播。';
    navigation.hidden = last === 1;
    navigation.replaceChildren();
    if (last === 1) return;
    status.textContent += ' · 显示第 ' + (start + 1) + '–' + end + ' 条';

    function goTo(target) {
      renderPage(target);
      status.focus({preventScroll: true});
      status.scrollIntoView({block: 'start'});
    }
    function pageButton(label, target, disabled = false) {
      const button = element('button', label, {type: 'button'});
      if (typeof label === 'number') {
        button.setAttribute('aria-label', '第 ' + target + ' 页');
        if (target === current) button.setAttribute('aria-current', 'page');
      }
      button.disabled = disabled;
      button.onclick = () => goTo(target);
      return button;
    }

    const firstMiddle = last <= 7 ? 2 : Math.max(2, Math.min(current - 1, last - 3));
    const lastMiddle = last <= 7 ? last - 1 : firstMiddle + 2;
    navigation.append(pageButton('上一页', current - 1, current === 1), pageButton(1, 1));
    if (firstMiddle > 2) navigation.append(element('span', '…'));
    for (let n = firstMiddle; n <= lastMiddle; n++) navigation.append(pageButton(n, n));
    if (lastMiddle < last - 1) navigation.append(element('span', '…'));
    navigation.append(pageButton(last, last), pageButton('下一页', current + 1, current === last));

    const jump = element('form');
    const input = element('input', null, {
      type: 'number', min: '1', max: String(last), step: '1', value: String(current), 'aria-label': '跳转页码', required: ''
    });
    jump.append(input, element('button', '跳转', {type: 'submit'}));
    jump.addEventListener('submit', event => {
      event.preventDefault();
      goTo(input.valueAsNumber);
    });
    navigation.append(jump);
  }

  function filter() {
    const {title, reviewStatus, order, dateFrom, dateTo, pageSize: size} = Object.fromEntries(new FormData(form));
    const query = normalize(title);
    const direction = order === 'old' ? 1 : -1;
    matches = cards.filter(({dataset: {title: name, date, status}}) =>
      normalize(name).includes(query) && (!reviewStatus || status === reviewStatus) &&
      (!dateFrom || date >= dateFrom) && (!dateTo || (date && date <= dateTo))
    ).sort((a, b) => {
      if (!a.dataset.date || !b.dataset.date) return Number(Boolean(b.dataset.date)) - Number(Boolean(a.dataset.date));
      return direction * a.dataset.date.localeCompare(b.dataset.date);
    });
    pageSize = size === 'all' ? Math.max(1, matches.length) : Number(size);
    renderPage();
    if (dateFrom && dateTo && dateFrom > dateTo) {
      status.textContent = '直播日期起不能晚于直播日期止。';
    }
  }
  form.addEventListener('input', filter);
  form.addEventListener('submit', event => { event.preventDefault(); filter(); });
  $('#archive-clear').addEventListener('click', () => { form.reset(); filter(); });
  filter();
}

function highlight(rows, term) {
  const value = rows.map(row => row.text).join('\n\n');
  let folded = '';
  let offset = 0;
  const positions = [];
  for (const char of value) {
    const normalized = normalize(char);
    for (let i = 0; i < normalized.length; i++) positions.push([offset, offset + char.length]);
    offset += char.length;
    folded += normalized;
  }
  const fragment = document.createDocumentFragment();
  let cursor = 0;
  let from = 0;
  for (let at = folded.indexOf(term); at !== -1; at = folded.indexOf(term, from)) {
    const start = positions[at][0];
    const end = positions[at + term.length - 1][1];
    fragment.append(value.slice(cursor, start), element('mark', value.slice(start, end)));
    cursor = end;
    from = at + term.length;
  }
  fragment.append(value.slice(cursor));
  return fragment;
}

const RANKS = ['完整匹配', '主要关键词', '部分匹配'];
async function resultCard(hit, records) {
  const record = records.find(r => r.id === hit.id);
  const rows = await getRows(record.id, record.count, hit.row - 1, hit.end + 1);
  const row = rows.findIndex(r => r.id === 'p' + (hit.row + 1));
  const excerpt = rows.slice(row, row + hit.end - hit.row + 1);
  const link = '/archive/' + record.id + '/?at=' + excerpt[0].id + '&end=' + excerpt.at(-1).id + '#' + excerpt[0].id;
  const read = '/archive/' + record.id + '/#' + excerpt[0].id;
  const card = element('article', null, {class: 'result'});
  const top = element('div', null, {class: 'result-top'});
  top.append(element('span', RANKS[hit.tier], {class: 'badge rank-' + hit.tier}), element('span', record.date ?? '日期未知'),
    element('time', timeString(hit.seconds)), element('a', record.title, {href: read}));
  const quote = element('a', null, {href: link, class: 'result-quote'});
  quote.append(highlight(excerpt, hit.term));
  const actions = element('div', null, {class:'result-actions'});
  actions.append(element('a', '查看完整文稿', {href: read}), element('a', '定位原视频 ↗', {href: link}));
  const context = element('details', null, {class: 'result-context'});
  context.append(element('summary', '查看前后文'));
  if (row > 0) context.append(element('p', timeString(rows[row - 1].start) + ' · ' + (rows[row - 1].speaker ? rows[row - 1].speaker + ' ' : '') + rows[row - 1].text));
  const next = rows[row + excerpt.length];
  if (next) context.append(element('p', timeString(next.start) + ' · ' + (next.speaker ? next.speaker + ' ' : '') + next.text));
  card.append(top, quote, actions);
  for (const item of excerpt) card.append(correctionControl(record, item, excerpt.length > 1));
  if (context.childElementCount > 1) card.append(context);
  return card;
}

if ($('#search-form')) {
  const form = $('#search-form');
  const results = $('#results');
  const status = $('#search-status');
  const pages = $('#pages');
  let worker;
  let sequence = 0;
  let pending = false;
  let lastQuery = 0;
  let options;
  function request(pageNumber = 1, append = false) {
    if (pending) return;
    pending = true;
    if (!append) results.replaceChildren();
    pages.hidden = true;
    status.textContent = '正在查找原文…';
    worker ??= new Worker('/worker.mjs', {type: 'module'});
    worker.onerror = () => {
      worker.terminate();
      worker = null;
      pending = false;
      status.textContent = '搜索加载失败，请重试。';
    };
    const requestSequence = ++sequence;
    worker.onmessage = async ({data}) => {
      if (data.sequence !== requestSequence) return;
      try {
        if (data.error) throw new Error(data.error);
        const {total, page, hits} = data.result;
        const cards = hits.length ? await catalog().then(records => Promise.all(hits.map(hit => resultCard(hit, records)))) : [];
        if (append) results.append(...cards);
        else results.replaceChildren(...cards);
        status.textContent = total ? '找到 ' + total.toLocaleString('zh-CN') + ' 段发言' : '没有找到字面匹配的发言。';
        const last = Math.ceil(total / PAGE_SIZE);
        if (last <= 1) return;
        const go = element('form');
        const number = element('input', null, {type: 'number', min: '1', max: String(last), value: String(page), 'aria-label': '页码', required: ''});
        go.append(number, element('button', '跳转', {type: 'submit'}));
        go.addEventListener('submit', event => { event.preventDefault(); request(Number(number.value)); });
        const previous = element('button', '上一页');
        const next = element('button', '下一页');
        const more = element('button', '继续加载');
        previous.disabled = page <= 1;
        next.disabled = more.disabled = page >= last;
        previous.onclick = () => request(page - 1);
        next.onclick = () => request(page + 1);
        more.onclick = () => request(page + 1, true);
        pages.replaceChildren(previous, element('span', '第 ' + page + ' / ' + last + ' 页'), next, more, go);
        pages.hidden = false;
      } catch (error) {
        status.textContent = error.message;
      } finally {
        pending = false;
      }
    };
    worker.postMessage({root, options: {...options, page: pageNumber}, sequence: requestSequence});
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (pending || performance.now() - lastQuery < 250 && lastQuery !== 0) return;
    lastQuery = performance.now();
    options = Object.fromEntries(new FormData(form));
    options.order = options.sort;
    if (recording) options.episode = recording;
    request();
  });
  for (const button of document.querySelectorAll('[data-query]')) {
    button.addEventListener('click', () => {
      form.elements.q.value = button.dataset.query;
      form.requestSubmit();
    });
  }
}

if (page === 'episode') {
  const dialog = $('#player');
  const frame = $('#player-frame');
  const context = $('#player-context');
  const transcript = $('.transcript');
  let active;
  let selection = 0;
  let opener;
  const getIndex = id => /^p[1-9]\d*$/.test(id ?? '') ? Number(id.slice(1)) - 1 : -1;

  function selectRows(first, last = first) {
    const target = document.getElementById(first);
    if (!target?.hasAttribute('data-row')) return false;
    for (const previous of transcript.querySelectorAll('.is-active')) previous.classList.remove('is-active');
    for (let i = getIndex(first); i <= Math.min(getIndex(last), getIndex(first) + 50); i++) {
      document.getElementById('p' + (i + 1))?.classList.add('is-active');
    }
    active = target;
    active.scrollIntoView({block: 'center'});
    return true;
  }

  async function openPlayer(id, through = id, trigger) {
    const requested = id ? getIndex(id) : 0;
    if (requested < 0 || (id && !selectRows(id, through))) return;
    if (!dialog.open) {
      opener = trigger;
      dialog.showModal();
    }
    const token = ++selection;
    frame.replaceChildren();
    context.replaceChildren();
    $('#player-link').removeAttribute('href');
    $('#player-note').textContent = '正在载入原文与视频…';
    $('#jump-text').hidden = !id;
    try {
      const record = (await catalog()).find(r => r.id === recording);
      const last = Math.max(requested, Math.min(getIndex(through), requested + 50));
      const rows = await getRows(record.id, record.count, requested - 2, id ? requested + 7 : 0);
      if (token !== selection || !dialog.open) return;
      const selected = id ? rows.find(row => row.id === id) : null;
      const start = selected?.start ?? 0;
      const links = videoLinks(record, start);
      $('#player-title').textContent = selected ? '视频定位 · ' + timeString(start) : '录播播放器';
      $('#player-recording').textContent = record.title;
      $('#player-link').href = links.source;
      $('#player-link').textContent = selected && links.embed ? '在 Bilibili 跳到 ' + timeString(links.target) + ' ↗' : '在 Bilibili 打开 ↗';
      $('#player-note').textContent = links.embed
        ? '内嵌播放器的起播位置由 Bilibili 决定。如未停在目标时间，可打开带时间参数的原视频。'
        : '此段尚未确认与 Bilibili 的时间映射，请打开原视频。';
      if (links.embed) {
        frame.append(element('iframe', null, {
          src: links.embed, title: 'Bilibili 录播播放器', allow: "autoplay 'none'; fullscreen; picture-in-picture", allowfullscreen: '',
          referrerpolicy: 'strict-origin-when-cross-origin'
        }));
      }
      for (const row of rows) {
        const i = getIndex(row.id);
        const selectedRow = i >= requested && i <= last;
        const paragraph = element('p', null, {class: selectedRow ? 'current-quote' : ''});
        const button = element('button', timeString(row.start), {class: 'stamp', 'aria-label': '定位视频 ' + timeString(row.start)});
        button.addEventListener('click', () => openPlayer(row.id));
        paragraph.append(button, document.createTextNode((row.speaker ? row.speaker + ' ' : '') + row.text));
        const item = element('div');
        item.append(paragraph, correctionControl(record, row));
        context.append(item);
      }
      if (id) {
        const footer = element('footer');
        const fullText = element('button', '查看完整正文', {type: 'button'});
        fullText.addEventListener('click', () => {
          const url = new URL(location.href);
          url.searchParams.delete('at');
          url.searchParams.delete('end');
          url.hash = id;
          history.replaceState(null, '', url);
          $('#jump-text').click();
        });
        footer.append(element('strong', '更多内容请至详情页查看。'), fullText);
        context.append(footer);
        const current = context.querySelector('.current-quote');
        if (current) context.scrollTop += current.getBoundingClientRect().top - context.getBoundingClientRect().top;
      }
    } catch (error) {
      if (token === selection) $('#player-note').textContent = error.message;
    }
  }

  function closePlayer() {
    selection++;
    frame.replaceChildren();
    if (opener?.isConnected) opener.focus({preventScroll: true});
  }
  dialog.addEventListener('close', closePlayer);
  $('#jump-text').addEventListener('click', () => {
    opener = null;
    dialog.close();
    active?.scrollIntoView({block:'center'});
    active?.querySelector('button')?.focus({preventScroll: true});
  });
  $('#episode-video').addEventListener('click', event => openPlayer(null, null, event.currentTarget));
  transcript.addEventListener('click', event => {
    const button = event.target.closest('[data-play]');
    if (button) openPlayer(button.dataset.play, button.dataset.play, button);
    const correction = event.target.closest('[data-correct]');
    if (correction) {
      const speech = correction.closest('[data-row]');
      const record = {id: recording, title: $('.episode-header h1').textContent,
        manuscriptVersion: document.documentElement.dataset.manuscript};
      const row = {id: speech.id, start: Number(correction.dataset.correct),
        text: speech.querySelector('.speech-text span').textContent};
      correctionEditor(correction, record, row, element);
    }
  });
  const params = new URLSearchParams(location.search);
  if (params.has('at')) openPlayer(params.get('at'), params.get('end') ?? params.get('at'));
  else if (getIndex(location.hash.slice(1)) >= 0) selectRows(location.hash.slice(1));
  window.addEventListener('hashchange', () => {
    if (getIndex(location.hash.slice(1)) >= 0) selectRows(location.hash.slice(1));
  });
}
