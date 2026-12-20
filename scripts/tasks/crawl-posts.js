/**
 * X.com 列表动态爬取 CLI
 *   node scripts/tasks/crawl-posts.js [--list LIST_ID] [--max-scrolls N]
 */

require('dotenv').config();
const config = require('../core/lib/config');
const { Logger } = require('../core/lib/utils');
const { scrapeXList } = require('../core/crawler/scraper');
const { closePool } = require('../core/data/database');

function parseArguments(args) {
  const options = { listId: config.x.listId, maxScrollCount: config.x.maxScrollCount };

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--list' && args[i + 1]) { options.listId = args[++i]; }
    if (args[i] === '--max-scrolls' && args[i + 1]) { options.maxScrollCount = parseInt(args[++i], 10) || options.maxScrollCount; }
    if (args[i] === '-h' || args[i] === '--help') {
      console.log('用法: node scripts/tasks/crawl-posts.js [--list LIST_ID] [--max-scrolls N]');
      process.exit(0);
    }
  }
  return options;
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  Logger.info('=== X.com 动态爬取任务启动 ===');

  const posts = await scrapeXList(options.listId, options.maxScrollCount);
  await closePool();

  console.log(`\n✅ 爬取完成,共 ${posts.length} 条 X 动态`);
  process.exit(0);
}

if (require.main === module) {
  main().catch(async (error) => {
    console.error(`❌ 爬取失败: ${error.message}`);
    await closePool();
    process.exit(1);
  });
}

module.exports = { main };
