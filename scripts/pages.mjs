import {timeString} from '../src/shared.mjs';
import {correctionLabel} from '../src/corrections.mjs';

export const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[char]));

const magnifier = '<span class="magnifier" aria-hidden="true"></span>';
const reviewRecruitment = `<dialog id="review-recruitment" aria-labelledby="review-recruitment-title">
<header><h2 id="review-recruitment-title">人工复核志愿者招募</h2><form method="dialog"><button type="submit" aria-label="关闭招募公告" autofocus>×</button></form></header>
<p>泛式档案正在招募语音核实小伙伴，想请大家帮忙回听有疑问的片段，确认原话。AI 语音识别偶尔会听错人名、作品名等专有名词。如果你对本项目感兴趣，或者有空帮忙听校几条字幕，欢迎进入以下人工审核网站，协助我们完善泛式语料库。</p>
<p><a href="https://review.spyccb.top/">进入人工审核网站</a></p>
<p>如果你希望出现在网站未来的致谢名单中，可以在进入审核网站时填写你的昵称。我们将记录你的贡献，并在致谢名单中向你表示感谢。</p>
<p>如果有任何问题，欢迎通过电子邮件与我联系：<a href="mailto:fanshidegou@outlook.com">fanshidegou@outlook.com</a>。</p>
<p>十分感谢你为泛式语料库的建设与完善所做出的贡献！</p>
<img src="/visuals/review-recruitment.png" width="300" height="300" alt="贴贴表情包">
</dialog>`;
function shell(title, page, main, data, episode = '', manuscript = '') {
  return `<!DOCTYPE html>
<html lang="zh-CN" data-index="${data}" data-page="${page}" data-recording="${episode}" data-manuscript="${manuscript}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="description" content="泛式直播录播的非官方粉丝文字档案。">
<title>${escape(title)} · 泛式录播档案</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="icon" href="/visuals/avatar.ico" sizes="16x16 32x32 48x48">
<link rel="stylesheet" href="/style.css"><script src="/theme.js"></script>
<script type="module" src="/app.mjs"></script>
</head>
<body><a class="skip" href="#main">跳到正文</a>
<header class="site-header"><div class="site-width topbar">
<a class="brand" href="/"><img class="brand-icon" src="/visuals/avatar.webp" alt="" width="40" height="40"><span><strong>泛式录播档案</strong><small>FUNSHIKI ARCHIVE</small></span></a>
<nav aria-label="主导航">
<a href="/" ${page === 'search' ? 'aria-current="page"' : ''}>全文搜索</a>
<a href="/archive/" ${page !== 'search' ? 'aria-current="page"' : ''}>录播档案</a>
</nav>
<button type="button" id="theme" class="theme" aria-label="切换深色模式" title="切换显示模式"><span aria-hidden="true">◐</span></button>
</div></header>
<main id="main" class="site-width">${main}</main>
<footer class="site-footer"><div class="site-width"><span>FUNSHIKI ARCHIVE</span><span>非官方粉丝档案 · 视频来自 <a href="https://space.bilibili.com/281341996?spm_id_from=333.337.0.0" target="_blank" rel="noopener">下播型泛式录播组</a> · By <a href="https://github.com/jerryjiang063" target="_blank" rel="noopener">Jerry Jiang</a> · <a href="https://www.netlify.com/" target="_blank" rel="noopener">This site is powered by Netlify</a></span></div></footer>
${page === 'episode' ? player : ''}
${page === 'search' ? reviewRecruitment : ''}
</body></html>`;
}

function searchForm(catalog, scoped = false) {
  return `<section id="search-area" aria-label="${scoped ? '本期搜索' : '全文搜索'}"><form id="search-form">
<label class="searchbar">${magnifier}<input name="q" type="search" placeholder="${scoped ? '搜索本期原文' : '输入番名、人物或一句原话'}" aria-label="搜索关键词" required maxlength="120"><button class="primary">搜索</button></label>
<details class="filters"><summary>筛选与排序</summary><div class="filter-grid">
${scoped ? '' : `<label>录播<select name="episode"><option value="">全部录播</option>${catalog.map(r => `<option value="${escape(r.id)}">${escape(r.title)}</option>`).join('')}</select></label>
<label>复核状态<select name="reviewStatus"><option value="">全部</option><option value="reviewed">已完成复核</option><option value="ai-reviewed">未完成复核</option></select></label>
<label>直播日期起<input name="dateFrom" type="date"></label><label>直播日期止<input name="dateTo" type="date"></label>`}
<label>视频时间起<input name="from" placeholder="00:00:00" autocomplete="off"></label>
<label>视频时间止<input name="to" placeholder="01:30:00" autocomplete="off"></label>
<label>匹配范围<select name="mode"><option value="partial">完整和部分匹配</option><option value="exact">仅完整匹配</option></select></label>
<label>排序<select name="sort"><option value="relevance">完整匹配优先</option><option value="new">直播日期由新到旧</option><option value="old">直播日期由旧到新</option></select></label>
</div></details></form><p id="search-status" role="status" aria-live="polite"></p>
<div id="results"></div><nav id="pages" class="pagination" aria-label="搜索结果分页" hidden></nav></section>`;
}

const metadata = r => `<span>${r.date ?? '日期未知'}</span><span>${timeString(r.duration)}</span><span>${r.words.toLocaleString('zh-CN')} 字</span>`;
const reviewLabel = r => r.status === 'reviewed' ? '已完成复核' : '未完成复核';
function card(r) {
  return `<article class="record-card" data-card data-status="${r.status}" data-title="${escape(r.title)}" data-date="${r.date ?? ''}" data-topics="${escape(r.topics.join('|'))}">
<div class="record-symbol" aria-hidden="true"><span>▶</span></div><div class="record-body">
<div class="record-meta">${metadata(r)}</div>
<h3><a href="/archive/${r.id}/">${escape(r.title)}</a></h3>
<div class="tags">${r.topics.map(topic => `<span>${escape(topic)}</span>`).join('')}</div></div>
<div class="record-aside"><span class="review">${reviewLabel(r)}</span><a href="${r.videoUrl}" target="_blank" rel="noopener">Bilibili ↗</a></div></article>`;
}

export function home(catalog, data) {
  const seconds = catalog.reduce((sum, r) => sum + r.duration, 0);
  const topics = Array.from(new Set(catalog.flatMap(r => r.topics))).slice(0, 4);
  return shell('全文搜索', 'search', `<section class="hero">
<div class="hero-copy"><p class="eyebrow"><span></span> 非官方粉丝档案</p>
<h1>泛式录播档案</h1><p class="hero-description">按原话查找泛式的直播发言，读上下文，回到录播时间点。</p></div>
<div class="hero-art" aria-hidden="true">
<img src="/visuals/portrait-360.webp" srcset="/visuals/portrait-360.webp 360w, /visuals/portrait-640.webp 640w" sizes="(max-width: 700px) 34vw, 320px" width="360" height="338" alt="" fetchpriority="high">
</div>
<div class="hero-stats"><span><strong>${catalog.length}</strong> 期录播</span><span><strong>${Math.floor(seconds / 3600)} 小时 ${Math.floor(seconds % 3600 / 60)} 分</strong> 录像</span><span><strong>${catalog.reduce((sum, r) => sum + r.count, 0).toLocaleString('zh-CN')}</strong> 段文稿</span></div></section>
<section class="search-panel"><h2>全文搜索</h2>${searchForm(catalog)}
<div class="suggestions">${topics.map(topic => `<button type="button" data-query="${escape(topic)}">${escape(topic)}</button>`).join('')}</div></section>
<section id="recent"><div class="section-title"><h2>最近收录</h2></div>
${catalog.slice(0, 5).map(card).join('') || '<p>暂无已复核录播。</p>'}
<a class="primary" href="/archive/">查看完整录播</a></section>`, data);
}

export function archive(catalog, data) {
  return shell('录播档案', 'archive', `<div class="page-heading"><h1>录播档案</h1><p>浏览直播录播与完整文字稿。</p></div>
<form id="archive-filters" class="archive-filters"><label>标题<input name="title" type="search" placeholder="搜索录播标题"></label>
<details class="filters"><summary>进一步筛选</summary><div class="filter-grid">
<label>复核状态<select name="reviewStatus"><option value="">全部</option><option value="reviewed">已完成复核</option><option value="ai-reviewed">未完成复核</option></select></label>
<label>直播日期起<input name="dateFrom" type="date"></label>
<label>直播日期止<input name="dateTo" type="date"></label>
<label>日期顺序<select name="order"><option value="new">由新到旧</option><option value="old">由旧到新</option></select></label>
<label>每页显示<select name="pageSize">${[10, 20, 30, 40, 50].map(size => `<option value="${size}">${size} 条</option>`).join('')}<option value="all">全部显示</option></select></label>
<button id="archive-clear" type="button">清除筛选</button>
</div></details></form>
<p id="archive-status" role="status" tabindex="-1">${catalog.length} 期录播</p><div id="archive-list">${catalog.map(card).join('')}</div>
<nav id="archive-pages" class="pagination" aria-label="录播档案分页" hidden></nav>`, data);
}

const external = 'target="_blank" rel="noopener"';
const player = `<dialog id="player" aria-labelledby="player-title"><div class="player-top"><div><h2 id="player-title">视频定位</h2><p id="player-recording"></p></div><form method="dialog"><button type="submit" aria-label="关闭播放器">×</button></form></div>
<div id="player-frame"></div><div class="player-actions"><a id="player-link" class="primary" ${external}>在 Bilibili 打开 ↗</a><button type="button" id="jump-text">跳到正文</button></div>
<p id="player-note" class="muted">内嵌播放器的起播位置由 Bilibili 决定。如未停在目标时间，可打开带时间参数的原视频。</p>
<div id="player-context" class="player-context"></div></dialog>`;

export function episode(record, data) {
  const {id, chapters, rows} = record;
  const links = [['timed.md','Markdown · 有时间轴'], ['timed.txt','TXT · 有时间轴'], ['plain.md','Markdown · 无时间轴'], ['plain.txt','TXT · 无时间轴']];
  const reading = chapters.map(({title, row}, chapter) => `<section class="chapter" id="c${chapter + 1}"><h2>${escape(title)}</h2>
${rows.slice(row, chapters[chapter + 1]?.row).map(item => `<div class="speech" id="${item.id}" data-row>
<button type="button" data-play="${item.id}" class="stamp" aria-label="定位视频 ${timeString(item.start)}"><time>${timeString(item.start)}</time></button>
<button type="button" data-play="${item.id}" class="speech-text">${item.speaker ? `<small>${escape(item.speaker)}</small>` : ''}<span>${escape(item.text)}</span></button>
<div class="speech-correction"><button type="button" class="correction-trigger" data-correct="${item.start}">${correctionLabel}</button></div></div>`).join('')}</section>`).join('');
  return shell(record.title, 'episode', `<a class="back" href="/archive/">← 返回录播档案</a>
<header class="episode-header"><div class="record-meta">${metadata(record)}<span class="review">${reviewLabel(record)}</span></div><h1>${escape(record.title)}</h1>
${record.status === 'ai-reviewed' ? '<p>本文已完成 AI Review，仍在人工复核中。人名、断句和听写可能有误，欢迎<a href="https://review.spyccb.top/">参与听校</a>。</p>' : ''}
<div class="tags">${record.topics.map(t => `<span>${escape(t)}</span>`).join('')}</div>
<div class="episode-actions"><button id="episode-video" class="primary">打开嵌入播放器</button><a href="${record.videoUrl}" ${external}>Bilibili 原视频 ↗</a></div>
<details class="downloads" open><summary>下载完整文稿</summary><div>${links.map(([file, label]) => `<a download="${escape(record.title)}-${file}" href="/data/${data}/r/${id}/${file}">${label} ↓</a>`).join('')}</div></details></header>
<section class="episode-search"><h2>搜索本期</h2>${searchForm([], true)}</section>
<div class="reading"><aside><nav aria-label="章节导航"><strong>章节</strong><ol>${chapters.map(({title}, i) => `<li><a href="#c${i + 1}">${escape(title)}</a></li>`).join('')}</ol></nav></aside>
<div class="transcript">${reading}</div></div>`, data, id, record.hash);
}
