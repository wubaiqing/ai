/**
 * 爬取诊断转储:失败时保存页面截图/HTML/摘要,便于排查风控与改版
 */

const fs = require('fs');
const path = require('path');
const config = require('../lib/config');
const { Logger } = require('../lib/utils');

const DEBUG_OUTPUT_DIR = process.env.CRAWL_DEBUG_OUTPUT_DIR
  || path.resolve(__dirname, '..', '..', '..', 'outputs', 'crawl-debug');

/**
 * 保存页面诊断信息(HTML/截图/JSON 摘要)
 * @param {Object|null} page - Puppeteer 页面(可能已关闭)
 * @param {Object} context - { stage, errorMessage, targetUrl }
 * @returns {Promise<string|null>} 摘要文件路径
 */
async function savePageDiagnostics(page, context = {}) {
  const { stage = 'unknown-stage', errorMessage = 'unknown-error', targetUrl = '' } = context;
  fs.mkdirSync(DEBUG_OUTPUT_DIR, { recursive: true });

  const basePath = path.join(DEBUG_OUTPUT_DIR, `${stage}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  const summary = {
    stage,
    errorMessage,
    targetUrl,
    timestamp: new Date().toISOString(),
    userAgent: config.getUserAgent(),
    proxyHost: config.x.proxyHost || null,
    currentUrl: null,
    title: null,
    readyState: null,
    bodyTextPreview: null,
    htmlSaved: false,
    screenshotSaved: false,
  };

  if (!page || page.isClosed()) {
    const summaryPath = `${basePath}.json`;
    fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf-8');
    Logger.warn(`[诊断] 页面不可用,已保存基础诊断: ${summaryPath}`);
    return summaryPath;
  }

  try {
    summary.currentUrl = page.url();
    summary.title = await page.title();
    const snapshot = await page.evaluate(() => ({
      readyState: document.readyState,
      bodyTextPreview: document.body ? document.body.innerText.slice(0, 1000) : '',
    }));
    summary.readyState = snapshot.readyState;
    summary.bodyTextPreview = snapshot.bodyTextPreview;

    fs.writeFileSync(`${basePath}.html`, await page.content(), 'utf-8');
    summary.htmlSaved = true;
    await page.screenshot({ path: `${basePath}.png`, fullPage: true });
    summary.screenshotSaved = true;
  } catch (error) {
    summary.diagnosticsError = error.message;
  }

  const summaryPath = `${basePath}.json`;
  fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf-8');
  Logger.warn(`[诊断] 诊断文件已保存: ${summaryPath}`);
  return summaryPath;
}

module.exports = { savePageDiagnostics };
