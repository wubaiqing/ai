#!/usr/bin/env node

/**
 * X AI Reporter 服务
 * node-cron 调度 + 进程内任务执行(不再 spawn npm 子进程)
 * 健康检查/状态接口:/health、/api/status
 */

require('dotenv').config();
const http = require('http');
const cron = require('node-cron');
const config = require('./scripts/core/lib/config');
const { Logger } = require('./scripts/core/lib/utils');
const { TimezoneUtils } = require('./scripts/core/lib/timezone');
const { scrapeXList } = require('./scripts/core/crawler/scraper');
const { reportGenerator } = require('./scripts/core/reports/generator');
const { closePool } = require('./scripts/core/data/database');

const state = {
  startedAt: new Date(),
  crawlRunning: false,
  reportRunning: false,
  lastCrawl: { at: null, result: null, count: null },
  lastReport: { at: null, result: null, filePath: null },
};

/* ---------------- 任务 ---------------- */

/** 爬取任务(单飞:上一轮没跑完则跳过本轮) */
async function runCrawlTask(trigger = 'cron') {
  if (state.crawlRunning) {
    Logger.warn('[调度] 上一次爬取尚未结束,跳过本轮');
    return;
  }

  state.crawlRunning = true;
  Logger.info(`[调度] 开始爬取任务 (${trigger})`);
  try {
    const posts = await scrapeXList(config.x.listId);
    state.lastCrawl = { at: TimezoneUtils.getTimestamp(), result: 'success', count: posts.length };
    Logger.info(`[调度] 爬取完成: ${posts.length} 条`);
  } catch (error) {
    state.lastCrawl = { at: TimezoneUtils.getTimestamp(), result: `failed: ${error.message}` };
    Logger.error(`[调度] 爬取任务失败: ${error.message}`);
  } finally {
    state.crawlRunning = false;
  }
}

/** 简报生成任务 */
async function runReportTask(trigger = 'cron') {
  if (state.reportRunning) {
    Logger.warn('[调度] 上一次报告生成尚未结束,跳过本轮');
    return;
  }

  state.reportRunning = true;
  Logger.info(`[调度] 开始简报生成任务 (${trigger})`);
  try {
    const result = await reportGenerator.generateCompleteReport();
    if (result.success) {
      state.lastReport = { at: TimezoneUtils.getTimestamp(), result: 'success', filePath: result.filePath };
    } else {
      state.lastReport = { at: TimezoneUtils.getTimestamp(), result: `failed: ${result.error}` };
    }
  } catch (error) {
    state.lastReport = { at: TimezoneUtils.getTimestamp(), result: `failed: ${error.message}` };
    Logger.error(`[调度] 简报生成任务失败: ${error.message}`);
  } finally {
    state.reportRunning = false;
  }
}

/* ---------------- 调度 ---------------- */

function startScheduler() {
  const jobs = [];

  const crawlJob = cron.schedule(config.schedule.crawlCron, () => runCrawlTask('cron'));
  jobs.push(crawlJob);
  Logger.info(`[调度] 爬取任务已注册: ${config.schedule.crawlCron}`);

  for (const expression of config.schedule.reportCrons) {
    if (!cron.validate(expression)) {
      Logger.error(`[调度] 无效的报告 cron 表达式,跳过: ${expression}`);
      continue;
    }
    jobs.push(cron.schedule(expression, () => runReportTask('cron')));
    Logger.info(`[调度] 简报任务已注册: ${expression}`);
  }

  return () => jobs.forEach((job) => job.stop());
}

/* ---------------- HTTP 服务 ---------------- */

function createServer() {
  return http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'healthy', timestamp: new Date().toISOString() }));
      return;
    }

    if (req.url === '/api/status') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        uptimeSeconds: Math.floor((Date.now() - state.startedAt.getTime()) / 1000),
        crawlRunning: state.crawlRunning,
        reportRunning: state.reportRunning,
        lastCrawl: state.lastCrawl,
        lastReport: state.lastReport,
      }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  });
}

/* ---------------- 主流程 ---------------- */

function main() {
  Logger.info('X AI Reporter 服务启动中...');
  config.validate();

  const server = createServer();
  server.listen(config.port, () => {
    Logger.info(`[HTTP] 健康检查服务已启动: http://localhost:${config.port}/health`);
  });

  const stopScheduler = startScheduler();

  // 启动后延迟 5 秒执行一次爬取
  const initialTimer = setTimeout(() => runCrawlTask('startup'), 5000);

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    Logger.info(`收到 ${signal},开始优雅关闭...`);
    clearTimeout(initialTimer);
    stopScheduler();
    server.close();
    await closePool();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  Logger.info('服务已就绪 (Ctrl+C 停止)');
}

if (require.main === module) {
  main();
}

module.exports = { runCrawlTask, runReportTask };
