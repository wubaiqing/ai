/**
 * AI 简报生成器 CLI
 *   node scripts/tasks/generate-report.js [-d YYYY-MM-DD] [--show-content]
 */

require('dotenv').config();
const config = require('../core/lib/config');
const { Logger } = require('../core/lib/utils');
const { reportGenerator } = require('../core/reports/generator');
const { closePool } = require('../core/data/database');

function displayHelp() {
  console.log(`
使用方法: node scripts/tasks/generate-report.js [选项]

选项:
  -h, --help        显示帮助
  -d, --date DATE   目标日期 (YYYY-MM-DD,默认当天,Asia/Shanghai)
  --show-content    输出生成的简报正文

配置要求: MYSQL_ROOT_PASSWORD, DEEPSEEK_API_KEY
`);
}

function parseDateArgument(dateStr) {
  if (!dateStr) return null; // 由 generator 默认取当天

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new Error(`无效的日期格式: ${dateStr},请使用 YYYY-MM-DD`);
  }
  if (Number.isNaN(new Date(`${dateStr}T00:00:00+08:00`).getTime())) {
    throw new Error(`无效的日期: ${dateStr}`);
  }
  return dateStr;
}

function parseArguments(args) {
  const options = { showContent: false, targetDate: null };

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--show-content') {
      options.showContent = true;
    } else if (args[i] === '-d' || args[i] === '--date') {
      if (i + 1 >= args.length) throw new Error('日期参数缺少值');
      options.targetDate = parseDateArgument(args[i + 1]);
      i++;
    } else if (args[i] === '-h' || args[i] === '--help') {
      displayHelp();
      process.exit(0);
    }
  }
  return options;
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  config.validate();
  Logger.info(`[CLI] 生成日期: ${options.targetDate || '当天'}`);

  const result = await reportGenerator.generateCompleteReport(options);
  await closePool();

  if (result.success) {
    console.log(`\n✅ 简报已生成: ${result.filePath}`);
    console.log(`   动态数量: ${result.postCount} | 耗时: ${result.duration}`);
    if (result.meta?.summary) console.log(`   摘要: ${result.meta.summary}`);
    if (options.showContent) console.log(`\n${'='.repeat(40)}\n${result.content}\n${'='.repeat(40)}`);
    process.exit(0);
  } else {
    console.error(`\n❌ 简报生成失败: ${result.error}`);
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch(async (error) => {
    console.error('程序执行失败:', error.message);
    await closePool();
    process.exit(1);
  });
}

module.exports = { main };
