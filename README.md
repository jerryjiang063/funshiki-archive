# 泛式录播档案

泛式直播录播的非官方杂谈回录播档案。网站提供中文原话搜索、录播目录、全文阅读、文稿下载和 Bilibili 时间定位。

[访问泛式录播档案](https://funshiki.spyccb.top/)

## 待改进

- **增加语料和更多直播内容**。持续整理和复核更多直播录播，逐步扩大全文搜索与文稿下载的覆盖范围。

本项目独立于转录项目 FunshikiModel。构建使用 Node.js 和本项目的 `corpus/` 快照。在浏览器中，搜索使用 Web Worker 和预构建索引。播放器按需向 Bilibili 加载。网站可部署为纯静态文件。

## 本地启动

使用 Node.js 24，在本项目目录运行以下命令。

```powershell
npm ci
npm run dev
```

访问 [本地网站](http://localhost:4173/)。`npm run dev` 会先构建。`npm run preview` 可直接预览现有的 `dist/`。

## 同步录播及复核状态

在网站项目运行 `node scripts/sync-review.mjs ../FunshikiModel`，再运行 `npm run build`。同步器逐期核验完整视频、源指纹、全文报告和连续审阅范围。OneNote 首期使用独立的第三阶段审阅记录。AI Review 完成后发布两份阅读稿。后台确认完成且待复核列表为空时，自动切换到 Final 和「已完成复核」标签。重新开启复核后恢复「未完成复核」。网站从同步后的登记表与语料快照构建。

Windows 发布机使用专用 Git checkout 定期执行 `scripts/publish-reviews.ps1 -ModelRoot H:/FunshikiModel`，有变更时构建、提交并推送，由 Netlify 部署。

`parts` 负责把文稿时间映射到对应 Bilibili 分 P。每一项提供分 P 序号 `p`，可选 `cid`，以及原稿时间范围 `from`（含）、`to`（不含）、该范围起点在分 P 中的秒数 `offset`。目标秒数为文稿秒数减 `from` 再加 `offset`。确认有裁切、合并或片头差异时，按连续区间登记。未确认的区间可以留空，页面会提供原视频链接。仅保留可核实的数据。

文稿段落的开始时间来自对应版本的时间轴阅读稿。结束边界来自下一段开始时间或视频结束，标记为 `next-start-boundary`。原项目的中间 ASR、SRT 和 JSONL 可供校对参考；网站全文及下载来自同一发布快照。标为「疑似观众提问」的段落保留在正文及上下文，主播搜索索引会排除这些段落。

## 搜索

默认每页 20 条。完整短语、主要关键词和部分词分别标注。短语中的通用字正常参与匹配。匹配可忽略标点、空白及拉丁字母大小写，显示保留成稿原文。相隔 12 秒以内且同章节、同发言归属的邻接段落支持跨段字面匹配。一个段落内重复出现关键词合并为一条。查询可以按录播、日期和视频时间缩小范围。超过 20,000 个匹配段落时，页面会要求缩小范围。

构建将索引按字符数和散列值分片。Web Worker 按查询读取倒排索引，界面按页加载正文和前后文。查询结果和索引分片有内存缓存，静态数据使用带版本的 URL 和 HTTP 缓存。关键词搜索不需要账号、AI API、数据库或常驻服务器。

## 社区纠错

读者可在搜索结果、全文和播放器上下文逐段提交纠错。跨段搜索结果按时间列出各段入口。网站记录录播 ID、段落 ID、原视频秒数和该期成稿指纹。Netlify Forms 保存建议，使用原生垃圾信息过滤和隐藏字段筛查。

### 收件与审核

1. 打开项目的 [Netlify Forms 后台](https://app.netlify.com/projects/funshiki-archive/forms)，在 `transcript-correction` 里选 **Download as CSV**。后台的 Spam 栏也能查看被误判的建议。邮件通知由同一后台的 **Submission notifications** 配置。
2. 运行 `npm run corrections:review`，打开 [本地审核页](http://localhost:4174/)，导入 Netlify 的 CSV 或从 Netlify 表单 API 导出的 JSON 数组。审核页对照原文与建议，可按时间打开 Bilibili 原视频，并接受、修改后接受或拒绝。每项可写审核意见。
3. 导出审核结果 JSON。下次可以导入该 JSON 续审，也可以继续导入新的 Netlify 导出。审核页只在本机回环地址提供，审核数据由本地浏览器读取。

### 合并至 Final

把审核结果交给本地 Codex，先预检，再应用确认通过的建议。

```powershell
npm run corrections:merge -- 'H:/路径/correction-reviews.json'
npm run corrections:merge -- 'H:/路径/correction-reviews.json' --apply
npm run import
npm run build
npm test
```

默认使用相邻项目的 `Final`。验收时可用 `--final <路径>` 指向隔离副本。合并逐段核对录播 ID、段落 ID、秒数和原文。若提交来自旧版，只在这些信息和当前段落一致时应用。发生原文或审核结果冲突时，查看 `Final/.community-corrections/conflicts.jsonl`。已应用的提交编号及修改记录见同目录的 `applied.jsonl`。写入中断时，确认没有另一合并进程后，清理残留的 `merge.lock`（文件中有进程号），再用相同命令加 `--apply` 续跑。

合并只更新两份 Final 成稿的指定段落，保留段落时间、顺序和说话人。完成后提交生成的 `corpus/` 快照，通过现有 GitHub–Netlify 流程批量发布新版文稿、索引和下载。

## Netlify 本地预览与正式部署

[netlify.toml](netlify.toml) 中的构建命令为 `npm run build`，发布目录为 `dist`。

正式站已连接 GitHub。推送到 `main` 后，Netlify 会自动构建并发布到 [funshiki.spyccb.top](https://funshiki.spyccb.top/)。

```powershell
npm run netlify:build
npm run netlify:dev
```

访问 [Netlify 本地预览](http://localhost:8888/)。首次运行 CLI 脚本可能需要 npm 网络访问来安装所固定的 CLI 版本。

确认公开发布范围后，在项目目录用 Netlify CLI 登录并关联获准发布的站点，然后执行部署命令。

```powershell
npx --yes netlify-cli@27.23.0 login
npx --yes netlify-cli@27.23.0 link
npm run netlify:deploy
```

如果还没有目标站点，确认发布后可先用 `npx --yes netlify-cli@27.23.0 sites:create` 创建。部署脚本先构建，再通过 CLI 发布 `dist/`。在已连接 Git 自动部署的站点中，后续 production 分支构建会替代手动部署。网站的发布目录只含静态页面、公开范围内的文字与索引，Bilibili 视频以官方嵌入和原站链接提供。

## 验收命令

```powershell
npm test
```

测试直接使用已导入的《致敬传奇OneNote使用者》，覆盖精确搜索、分页、跨段匹配、下载内容、视频链接和增量导入。第一期原视频为单 P，Bilibili 标示 05:57:02，本地素材约 05:57:01.504。浏览器测试读取官方播放器实际报告的时间和暂停状态。备用链接始终携带目标分 P 和秒数。

[原始录播](https://www.bilibili.com/video/BV1bJ4m1T7ot/) · [Bilibili 外链播放器参数](https://player.bilibili.com/) · [Netlify CLI 本地预览](https://docs.netlify.com/api-and-cli-guides/cli-guides/local-development/)

使用 Netlify 本地预览时，可以另起终端运行 Chrome 浏览器检查。这项测试会打开实际的 Bilibili 嵌入播放器。

```powershell
npx --yes --package @playwright/cli playwright-cli -s=archive open http://localhost:8888/ --browser=chrome
npx --yes --package @playwright/cli playwright-cli -s=archive run-code --filename tests/browser-check.js
```

### 本次本地验收记录

- 共导入 816 段，54,422 字。「京吹」47 段，分页为 20 / 20 / 7。「GBC」及大小写变体均为 33 段。
- Chrome 桌面及 390 像素移动视口通过搜索、录播筛选、当前录播搜索、主题切换和全文布局检查。四种下载均已实际下载。
- 实际播放器在 00:03:27、00:07:06、02:29:33、05:56:17 停在目标秒数并保持暂停。手动从 00:07:06 开始播放，时间随后前进。相同四个时间点的本地和线上画面对应。点击 00:03:27 的备用链接，Bilibili 原视频也报告到达目标秒数。
- 以首期索引重复扩展至约 184 小时、25,296 段做隔离负载测试。「京吹」共返回 1,457 段，每页仍为 20 条。该次查询读取一个分片，gzip 约 36 KB；计时与数据量仅用于说明该样本的本地测试。
- Netlify CLI 离线生产构建、本地预览和正式站点均已验证。生产站点的版本化索引与下载文件启用了长期缓存。

## 开源许可与社区 / License and community

本项目自有的软件源代码及技术文档采用 [MIT License](LICENSE)。直播录像、录播文稿、语料数据、第三方图片及角色形象等内容不包含在此许可中，相关权利仍归各自权利人所有。本项目为非商业、非官方粉丝项目，欢迎参与软件开发及纠错，并请遵守 [Code of Conduct](CODE_OF_CONDUCT.md)。

Original software and technical documentation owned by the maintainers are licensed under MIT. Livestream recordings, transcripts, corpus data, images and other third-party content are excluded. All contributors are welcome and should follow our Code of Conduct.

This site is powered by [Netlify](https://www.netlify.com/).
