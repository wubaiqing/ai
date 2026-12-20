/**
 * 浏览器生命周期管理:启动(Docker 参数/代理)+ 页面创建
 */

const puppeteer = require('puppeteer');
const config = require('../lib/config');
const { Logger } = require('../lib/utils');
const { withRetry } = require('../lib/retry');

/**
 * 启动 Chromium(带重试)
 */
async function launchBrowser() {
  const args = [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--disable-extensions',
    '--disable-background-timer-throttling',
  ];

  if (config.x.proxyHost) {
    args.push(
      `--proxy-server=http://${config.x.proxyHost}:${config.x.proxyPort}`,
      '--proxy-bypass-list=<-loopback>',
      '--ignore-certificate-errors'
    );
    Logger.info(`[浏览器] 已配置代理: ${config.x.proxyHost}:${config.x.proxyPort}`);
  }

  const launchOptions = {
    headless: config.x.headless,
    executablePath: config.x.chromeExecutablePath || undefined,
    defaultViewport: null,
    timeout: 0,
    args,
    protocolTimeout: 180000,
    waitForInitialPage: false,
  };

  return withRetry(async () => {
    const browser = await puppeteer.launch(launchOptions);
    // 启动后做一次连接稳定性检查
    const pages = await browser.pages();
    if (pages.length === 0) await browser.newPage();
    Logger.info('[浏览器] 启动成功');
    return browser;
  }, { name: 'launch-browser' });
}

/**
 * 创建页面:UA 与容器 Chromium 版本匹配 + 代理认证 + 错误监听
 */
async function createPage(browser) {
  const page = await browser.newPage();

  page.on('error', (error) => Logger.error(`[页面] 页面崩溃: ${error.message}`));
  page.on('pageerror', () => {}); // X.com 自身 JS 报错不关心
  page.setDefaultTimeout(60000);
  page.setDefaultNavigationTimeout(60000);

  await page.setUserAgent(config.getUserAgent());

  if (config.x.proxyUsername && config.x.proxyPassword) {
    await page.authenticate({
      username: config.x.proxyUsername,
      password: config.x.proxyPassword,
    });
  }

  return page;
}

/** 设置登录 Cookie */
async function loadCookies(page) {
  const fs = require('fs');
  const { cookiesFilePath } = config.x;

  if (!fs.existsSync(cookiesFilePath)) {
    throw new Error(`未找到 cookies.json (${cookiesFilePath}),请先导出 X 登录 Cookie`);
  }

  const saved = JSON.parse(fs.readFileSync(cookiesFilePath, 'utf-8'));
  const formatted = saved.map((cookie) => ({
    ...cookie,
    domain: '.x.com',
    path: '/',
    secure: true,
    sameSite: 'None',
  }));
  await page.setCookie(...formatted);
  Logger.info(`[浏览器] 已加载 ${formatted.length} 条 Cookie`);
}

module.exports = { launchBrowser, createPage, loadCookies };
