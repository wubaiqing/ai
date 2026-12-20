/**
 * 探针 v3:检查新 DOM 结构 + SSR 内嵌 JSON + time 元素
 */
const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: '/usr/bin/chromium',
    args: [
      '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu',
      '--proxy-server=http://192.168.5.201:7897',
      '--proxy-bypass-list=<-loopback>',
      '--ignore-certificate-errors',
    ],
    protocolTimeout: 180000,
    waitForInitialPage: false,
  });

  const page = await browser.newPage();
  await page.setUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36');
  const cookies = JSON.parse(require('fs').readFileSync('/app/cookies.json', 'utf-8'));
  await page.setCookie(...cookies.map((c) => ({ ...c, domain: '.x.com', path: '/', secure: true, sameSite: 'None' })));

  await page.goto('https://x.com/i/lists/1950374938378113192', { waitUntil: 'networkidle2', timeout: 60000 });
  await new Promise((r) => setTimeout(r, 6000));

  const info = await page.evaluate(() => {
    const articles = [...document.querySelectorAll('article')];
    const first = articles.find((a) => a.querySelector('a[href*="/status/"]'));

    // 全部出现的 data-testid(前 40 个)
    const testids = [...new Set([...document.querySelectorAll('[data-testid]')].map((el) => el.getAttribute('data-testid')))].slice(0, 40);

    // SSR 内嵌 JSON 候选
    const jsonScripts = [...document.querySelectorAll('script[type="text/json"], script#__NEXT_DATA__, script[data-runtime], script#react-data')].map((s) => ({ id: s.id, type: s.type, len: s.textContent.length }));
    const hasInitialState = document.documentElement.innerHTML.includes('__INITIAL_STATE__');
    const reactDataScript = document.querySelector('script#react-data');
    const reactDataLen = reactDataScript ? reactDataScript.textContent.length : 0;

    return {
      articleCount: articles.length,
      testids,
      jsonScripts,
      hasInitialState,
      reactDataLen,
      firstArticle: first ? {
        hrefs: [...first.querySelectorAll('a[href*="/status/"]')].map((a) => a.getAttribute('href')).slice(0, 3),
        time: first.querySelector('time')?.getAttribute('datetime') || null,
        textPreview: (first.innerText || '').slice(0, 300),
        htmlHead: first.innerHTML.slice(0, 600),
      } : null,
    };
  });

  console.log(JSON.stringify(info, null, 1));
  await browser.close();
  process.exit(0);
})().catch((e) => { console.error('PROBE FAIL:', e.message); process.exit(1); });
