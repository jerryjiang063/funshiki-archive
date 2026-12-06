async page => {
  const status = page.locator('#search-status');
  const results = page.locator('#results article');
  const iframe = page.locator('#player-frame iframe');
  const assert = (ok, text) => { if (!ok) throw Error(text); };
  await page.goto('http://localhost:8888/');
  const input = page.getByRole('searchbox', {name:'搜索关键词'});
  async function search(text) {
    await input.fill(text);
    await input.press('Enter');
    await page.waitForFunction(() => /找到|过于常见|失败/.test(document.querySelector('#search-status').textContent), null, {timeout:8000});
    return status.textContent();
  }
  const start = Date.now();
  const first = await search('京吹');
  const latency = Date.now()-start;
  assert(first.includes('47') && await results.count() === 20, 'pagination size or exact count');
  assert(await results.first().locator('mark').first().textContent() === '京吹', 'highlight');
  await page.getByRole('button', {name:'继续加载'}).click();
  await page.getByText('第 2 / 3 页').waitFor();
  assert(await results.count() === 40, 'append page');
  await page.getByRole('button', {name:'下一页'}).click();
  await page.getByText('第 3 / 3 页').waitFor();
  assert(await results.count() === 7, 'last page');
  await page.getByRole('spinbutton', {name:'页码'}).fill('1');
  await page.getByRole('button', {name:'跳转'}).click();
  await page.getByText('第 1 / 3 页').waitFor();
  await results.first().getByRole('link', {name:'定位原视频'}).click();
  await page.getByRole('heading', {name:'视频定位 · 00:07:06'}).waitFor();
  assert(await page.locator('#p7').evaluate(n => n.classList.contains('is-active')), 'search navigation');
  const state = async () => {
    const v = page.frameLocator('#player-frame iframe').locator('video').first();
    return v.evaluate(video => ({time:video.currentTime,paused:video.paused,ready:video.readyState}));
  };
  async function waitForTime(target) {
    let observed;
    for (let i = 0; i < 30; i++) {
      observed = await state();
      if (observed.ready >= 2 && Math.abs(observed.time - target) < 0.05) return observed;
      await page.waitForTimeout(500);
    }
    throw Error('播放器未定位到 ' + target + ' 秒 ' + JSON.stringify(observed));
  }
  const searchEntry = await waitForTime(426);
  assert(searchEntry.paused, 'player unexpectedly autoplayed');
  await page.waitForTimeout(1000);
  assert((await state()).time === searchEntry.time, 'paused position advanced');
  const play = page.frameLocator('#player-frame iframe').getByLabel('播放/暂停');
  await play.click({force:true});
  await page.waitForTimeout(1500);
  const playing = await state();
  assert(!playing.paused && playing.time > 426, 'manual play did not advance');
  await page.getByRole('button',{name:'关闭播放器'}).click();
  await page.locator('#p1 [data-play]').first().click();
  await page.getByRole('heading', {name:'视频定位 · 00:03:27'}).waitFor();
  const transcriptEntry = await waitForTime(207);
  const backup = new URL(await page.locator('#player-link').getAttribute('href')).searchParams.get('t');
  assert(new URL(await iframe.getAttribute('src')).searchParams.get('t') === '207' && backup === '207', 'player timestamp');
  assert(transcriptEntry.time === 207 && transcriptEntry.paused, 'player state at 207 ' + JSON.stringify(transcriptEntry));
  await page.getByRole('button',{name:'关闭播放器'}).click();
  const scoped = await search('gbc');
  assert(scoped.includes('33'), 'recording-scoped search');
  const downloads = [];
  for (const link of await page.locator('a[download]').all()) {
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
    assert(await download.failure() === null, 'download failed');
    downloads.push(download.suggestedFilename());
  }
  await page.goto('http://localhost:8888/archive/');
  await page.getByRole('searchbox', {name:'标题'}).fill('onenote');
  await page.getByLabel('话题').selectOption('京吹');
  assert(await page.locator('[data-card]:visible').count() === 1, 'archive filters');
  await page.setViewportSize({width:390,height:844});
  await page.goto('http://localhost:8888/');
  const heading = await page.getByRole('heading',{name:'泛式录播档案',exact:true}).isVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  await page.getByRole('button',{name:'切换深色模式'}).click();
  assert(await page.locator('html').getAttribute('data-theme') === 'dark', 'dark theme');

  assert(heading && !overflow, 'mobile home overflow');
  await page.goto('http://localhost:8888/archive/onenote-2024-06-29/');
  const mobileReading = await page.evaluate(() => ({overflow:document.documentElement.scrollWidth > innerWidth, rows:document.querySelectorAll('[data-row]').length}));
  assert(!mobileReading.overflow && mobileReading.rows === 816, 'mobile reading');
  await page.setViewportSize({width:1440,height:940});
  await page.goto('http://localhost:8888/');
  await page.getByRole('button',{name:'切换浅色模式'}).click();

  return {first,latency,searchEntry,playing,transcriptEntry,backup,scoped,downloads,mobileReading};
}
