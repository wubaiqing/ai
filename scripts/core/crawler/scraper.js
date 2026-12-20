/**
 * X.com 列表动态采集
 *
 * 主通道:拦截 X.com 内部 GraphQL 响应(注:路径中仍包含 X 服务端沿用的
 * ListLatestTweetsTimeline / tweets_timeline / tweet_results 等协议字段),
 * 获得结构化数据(精确发布时间/作者/互动数)。
 * 兜底通道:页面 DOM 解析(content + url + 相对时间换算)。
 */

const config = require('../lib/config');
const { Logger } = require('../lib/utils');
const { launchBrowser, createPage, loadCookies } = require('./browser');
const { savePageDiagnostics } = require('./diagnostics');
const { handleCookieConsentWithRetry } = require('../lib/cookieConsent');
const { storePosts } = require('../data/database');

const SCROLL = {
  MAX_EMPTY: 5,          // 连续空滚动次数上限
  HEIGHT: [300, 600],
  DELAY: [1500, 2500],
  BATCH_SIZE: 20,
};

// X.com 服务端 GraphQL 端点路径(保留官方操作名)
const GRAPHQL_PATTERN = /\/i\/api\/graphql\/[^/]+\/(ListLatestTweetsTimeline|ListTimeline|TweetDetail)/;

/* ---------------- GraphQL 响应解析 ---------------- */

/** 从单条 X GraphQL tweet_results.result 节点提取动态记录 */
function extractPostResult(result, listId) {
  if (!result || result.__typename === 'TweetTombstone') return null;

  // X 协议:TweetWithVisibilityResults 的主体包在 tweet 字段里
  const node = result.__typename === 'TweetWithVisibilityResults' ? result.tweet : result;
  if (!node?.legacy || !node?.rest_id) return null;

  // 转发(原 retweeted_status_result):取原帖内容
  const repostSource = node.legacy.retweeted_status_result?.result;
  if (repostSource && repostSource.rest_id) {
    return extractPostResult(repostSource, listId);
  }

  const legacy = node.legacy;
  const userResult = node.core?.user_results?.result || {};
  const userLegacy = userResult.legacy || {};
  const userCore = userResult.core || {}; // X 2026 起将 screen_name/name 迁入 core
  const handle = userCore.screen_name || userLegacy.screen_name || '';
  const authorName = userCore.name || userLegacy.name || null;

  return {
    post_id: node.rest_id,
    author_handle: handle || null,
    author_name: authorName,
    url: `https://x.com/${handle || 'i'}/status/${node.rest_id}`,
    content: legacy.full_text || '',
    published_at: legacy.created_at ? new Date(legacy.created_at) : null,
    metrics: {
      likes: legacy.favorite_count ?? null,
      reposts: legacy.retweet_count ?? null,
      replies: legacy.reply_count ?? null,
      quotes: legacy.quote_count ?? null,
      views: node.views?.count ? parseInt(node.views.count, 10) : null,
    },
    list_id: listId || null,
    _source: 'api',
  };
}

/** 解析一条 X GraphQL 时间线响应,返回动态数组 */
function parseTimelineResponse(payload, listId) {
  // X 协议字段路径仍为 tweets_timeline
  const instructions = payload?.data?.list?.tweets_timeline?.timeline?.instructions || [];
  const posts = [];

  for (const instruction of instructions) {
    const entries = instruction.type === 'TimelineAddEntries'
      ? instruction.entries || []
      : instruction.type === 'TimelineAddToModule'
        ? (instruction.moduleItems || []).map((m) => m.item || m)
        : [];

    for (const entry of entries) {
      // TimelineTimelineItem 是 entry.content.itemContent,module item 是 entry.itemContent
      const itemContent = entry?.content?.itemContent ?? entry?.itemContent;
      const result = itemContent?.tweet_results?.result;
      const post = extractPostResult(result, listId);
      if (post && post.content.trim()) posts.push(post);
    }
  }

  return posts;
}

/* ---------------- DOM 兜底解析 ---------------- */

/**
 * 从单个 article 的原始文本行解析动态(X 2026 改版:无 data-testid)。
 * 结构: [作者名, @handle, 相对时间, ...正文行, (视频时长), 指标数字×3]
 * 纯函数,可单元测试。
 * @returns {{post_id, author_handle, author_name, url, content, published_at, metrics}|null}
 */
function parseDomPost({ href, lines }, nowMs = Date.now()) {
  const match = (href || '').match(/^\/([^/]+)\/status\/(\d+)/);
  if (!match) return null;
  const [, handle, postId] = match;

  const clean = (lines || []).map((s) => String(s).trim()).filter(Boolean);
  const handleIdx = clean.indexOf(`@${handle}`);
  const contentStart = handleIdx >= 0 ? handleIdx + 2 : 0;
  const authorName = handleIdx > 0 ? clean[handleIdx - 1] : null;
  const timeLabel = handleIdx >= 0 ? (clean[handleIdx + 1] || '') : '';

  // 尾部至多 3 个纯数字行是互动指标(顺序:回复/转发/点赞)
  let end = clean.length;
  const tailMetrics = [];
  while (end - 1 >= contentStart && /^\d+$/.test(clean[end - 1]) && tailMetrics.length < 3) {
    tailMetrics.unshift(parseInt(clean[end - 1], 10));
    end--;
  }

  // 正文:去掉视频时长(00:57)等噪音行
  const content = clean
    .slice(contentStart, end)
    .filter((l) => !/^\d{1,2}:\d{2}$/.test(l))
    .join('\n')
    .trim();
  if (!content) return null;

  // 相对时间("3h"/"45m"/"2小时")换算为近似发布时间
  const rel = timeLabel.match(/(\d+)\s*(s|m|h|d|w|秒|分钟|分|小时|时|天|日|周)/);
  const UNIT_MS = { s: 1e3, m: 60e3, h: 3600e3, d: 86400e3, w: 6048e5, 秒: 1e3, 分: 60e3, 分钟: 60e3, 时: 3600e3, 小时: 3600e3, 天: 86400e3, 日: 86400e3, 周: 6048e5 };
  const publishedAt = rel ? new Date(nowMs - parseInt(rel[1], 10) * UNIT_MS[rel[2]]) : null;

  const metrics = {};
  ['replies', 'reposts', 'likes'].forEach((key, i) => {
    if (tailMetrics[i] !== undefined) metrics[key] = tailMetrics[i];
  });

  return {
    post_id: postId,
    author_handle: handle,
    author_name: authorName || null,
    url: `https://x.com/${handle}/status/${postId}`,
    content,
    published_at: publishedAt,
    metrics: Object.keys(metrics).length ? metrics : null,
  };
}

/** 收集页面上所有动态 article 的原始数据(href + 文本行),再交给 parseDomPost 解析 */
async function extractDomPosts(page, listId) {
  const rawArticles = await page.evaluate(() =>
    [...document.querySelectorAll('article')]
      .map((el) => {
        const link = el.querySelector('a[href*="/status/"]');
        return link ? { href: link.getAttribute('href'), lines: (el.innerText || '').split('\n') } : null;
      })
      .filter(Boolean)
  );

  const nowMs = Date.now();
  const seen = new Set();
  return rawArticles
    .map((raw) => parseDomPost(raw, nowMs))
    .filter((post) => post && !seen.has(post.post_id) && seen.add(post.post_id))
    .map((post) => ({ ...post, list_id: listId || null, _source: 'dom' }));
}

/* ---------------- 主流程 ---------------- */

/**
 * 爬取指定 X 列表的动态并存库
 * @param {string} listId - X 列表 ID
 * @param {number} [maxScrollCount] - 最大滚动次数
 * @returns {Promise<Array>} 采集到的动态
 */
async function scrapeXList(listId, maxScrollCount = config.x.maxScrollCount) {
  if (!listId) throw new Error('列表 ID 不能为空');

  const targetUrl = `https://x.com/i/lists/${listId}`;
  Logger.info(`[爬虫] 开始爬取 X 列表 ${listId}(最多 ${maxScrollCount} 次滚动)`);

  const browser = await launchBrowser();
  const page = await createPage(browser);
  const apiPosts = new Map(); // post_id -> record

  // 挂载 GraphQL 响应拦截
  page.on('response', async (response) => {
    if (!GRAPHQL_PATTERN.test(response.url())) return;
    try {
      const payload = await response.json();
      for (const post of parseTimelineResponse(payload, listId)) {
        if (!apiPosts.has(post.post_id)) apiPosts.set(post.post_id, post);
      }
    } catch {
      // 独立的拦截失败不影响主流程
    }
  });

  try {
    await loadCookies(page);
    await page.goto(targetUrl, { waitUntil: 'networkidle2', timeout: 60000 });
    await handleCookieConsentWithRetry(page, { maxRetries: 2, retryDelay: 1500, timeout: 5000, waitAfterClick: 1000 });

    // 等待时间线渲染:DOM article 出现,或 GraphQL 拦截已捕获数据。
    // 两者取其一即可继续——GraphQL 为主通道,DOM 只是兜底。
    await page.waitForSelector('article', { timeout: 45000 }).catch(() => {});
    if (apiPosts.size === 0) {
      // 未渲染时先滚一屏再等一次(时间线常在首次滚动后才加载)
      await page.evaluate(() => window.scrollBy(0, 600)).catch(() => {});
      await page.waitForSelector('article', { timeout: 30000 }).catch(() => {});
    }

    if (apiPosts.size === 0) {
      const domPosts = await extractDomPosts(page, listId).catch(() => []);
      if (domPosts.length === 0) {
        await savePageDiagnostics(page, {
          stage: 'empty-crawl',
          targetUrl,
          errorMessage: '页面已加载但未捕获任何动态(GraphQL 与 DOM 均为空)',
        });
        throw new Error('页面已加载但未捕获任何动态,可能遇到风控或改版');
      }
    }

    Logger.info(`[爬虫] 页面就绪 (GraphQL 已捕获 ${apiPosts.size} 条)`);

    // 滚动采集:collected 全量收集(不删),storedIds 记录已落库
    const collected = new Map(); // post_id -> record
    const storedIds = new Set();
    let emptyScrolls = 0;

    for (let scroll = 0; scroll < maxScrollCount && emptyScrolls < SCROLL.MAX_EMPTY; scroll++) {
      const sizeBefore = collected.size;

      // API 数据优先
      for (const [id, post] of apiPosts) {
        if (!collected.has(id)) collected.set(id, post);
      }

      // DOM 兜底(仅补充 API 没覆盖到的)
      const domPosts = await extractDomPosts(page, listId);
      for (const post of domPosts) {
        if (!post.post_id || collected.has(post.post_id)) continue;
        const urlTaken = [...collected.values()].some((p) => p.url === post.url);
        if (!urlTaken) collected.set(post.post_id, post);
      }

      if (collected.size === sizeBefore) {
        emptyScrolls++;
        if (emptyScrolls >= SCROLL.MAX_EMPTY) {
          Logger.info(`[爬虫] 连续 ${SCROLL.MAX_EMPTY} 次无新动态,停止滚动`);
          break;
        }
      } else {
        emptyScrolls = 0;
        Logger.info(`[爬虫] 滚动 ${scroll + 1}:累计 ${collected.size} 条 (API ${apiPosts.size})`);
      }

      // 达到批量阈值就落库,降低中断丢失
      if (collected.size - storedIds.size >= SCROLL.BATCH_SIZE) {
        await flushBatch(collected, storedIds);
      }

      await page.evaluate(([min, max]) => {
        window.scrollBy(0, Math.floor(Math.random() * (max - min)) + min);
      }, SCROLL.HEIGHT);
      await new Promise((resolve) => setTimeout(resolve, SCROLL.DELAY[Math.floor(Math.random() * 2)]));
    }

    // 剩余未落库的全部写入
    const pending = [...collected.values()].filter((p) => !storedIds.has(p.post_id));
    const result = await storePosts(pending);
    Logger.info(`[爬虫] 完成:采集 ${collected.size} 条,落库新增 ${result.count} 条`);

    if (collected.size === 0) {
      await savePageDiagnostics(page, { stage: 'empty-crawl', targetUrl, errorMessage: '未采集到任何动态' });
    }

    return [...collected.values()];
  } catch (error) {
    Logger.error(`[爬虫] 爬取失败: ${error.message}`);
    await savePageDiagnostics(page, { stage: 'crawl-error', errorMessage: error.message, targetUrl }).catch(() => {});
    throw error;
  } finally {
    await browser.close().catch((error) => Logger.error(`[爬虫] 关闭浏览器失败: ${error.message}`));
  }
}

/** 把 collected 中尚未落库的前一批写入数据库 */
async function flushBatch(collected, storedIds) {
  const batch = [...collected.values()]
    .filter((p) => !storedIds.has(p.post_id))
    .slice(0, SCROLL.BATCH_SIZE);
  for (const post of batch) storedIds.add(post.post_id);

  const result = await storePosts(batch);
  if (!result.success) {
    Logger.error(`[爬虫] 批次落库失败: ${result.message}`);
  }
}

module.exports = { scrapeXList, parseTimelineResponse, extractPostResult, parseDomPost };
