/**
 * 往 X 列表批量添加成员(复用已登录 Cookie 的浏览器,走官方 UI 流程)
 *
 * 用法:
 *   node scripts/tasks/add-list-members.js                # dry-run:只读列表人数、打印待加清单
 *   node scripts/tasks/add-list-members.js --apply        # 真正执行,逐个账号勾选目标 List
 *   可选参数:--list <id> --targets <file> --list-name <name> --sleep <ms> --limit <n>
 *
 * 单个账号的流程:
 *   打开主页 → More → Add/remove from Lists → 找到目标 List 行
 *   → aria-checked=true 说明已在列表(幂等,自动跳过) → 否则勾选并 Save
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const config = require('../core/lib/config');
const { Logger } = require('../core/lib/utils');
const { launchBrowser, createPage, loadCookies } = require('../core/crawler/browser');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const RESULT_FILE = path.join(__dirname, 'add-list-members.result.json');
const DEFAULT_TARGETS = path.join(__dirname, 'ai-list-targets.json');

function parseArgs(argv) {
  const options = {
    apply: false,
    listId: config.x.listId,
    targetsPath: DEFAULT_TARGETS,
    listName: 'AI',
    sleepMs: 4500,
    limit: 0,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') options.apply = true;
    else if (a === '--dry-run') options.apply = false;
    else if (a === '--list' && argv[i + 1]) options.listId = argv[++i];
    else if (a === '--targets' && argv[i + 1]) options.targetsPath = path.resolve(argv[++i]);
    else if (a === '--list-name' && argv[i + 1]) options.listName = argv[++i];
    else if (a === '--sleep' && argv[i + 1]) options.sleepMs = parseInt(argv[++i], 10) || options.sleepMs;
    else if (a === '--limit' && argv[i + 1]) options.limit = parseInt(argv[++i], 10) || 0;
    else if (a === '-h' || a === '--help') {
      console.log('用法: node scripts/tasks/add-list-members.js [--apply] [--list ID] [--targets FILE] [--list-name NAME] [--sleep MS] [--limit N]');
      process.exit(0);
    }
  }
  return options;
}

/** 读列表页头部的 "N Members"(成员接口需要额外鉴权头,用页面文本最稳) */
async function readMemberCount(page, listId) {
  await page.goto(`https://x.com/i/lists/${listId}`, { waitUntil: 'domcontentloaded' });
  if (/\/login|\/i\/flow\/login/.test(page.url())) throw new Error('Cookie 已失效,跳到登录页');
  for (let i = 0; i < 12; i++) {
    const value = await page.evaluate(() => {
      const match = document.body.innerText.match(/([\d.,]+)\s*Members/i);
      return match ? match[1] : null;
    });
    if (value) return parseInt(value.replace(/[.,]/g, ''), 10);
    await sleep(1000);
  }
  return null;
}

/** 在页面里点击文本匹配的菜单项 */
async function clickMenuItem(page, pattern) {
  return page.evaluate((src) => {
    const re = new RegExp(src, 'i');
    const items = Array.from(document.querySelectorAll('[role="menuitem"]')).filter((e) => e.offsetParent !== null);
    const target = items.find((e) => re.test(e.innerText || ''));
    if (!target) return false;
    target.click();
    return true;
  }, pattern);
}

/** 打开某个用户主页的 "Add/remove from Lists" 弹窗 */
async function openPickListDialog(page, handle) {
  await page.goto(`https://x.com/${handle}`, { waitUntil: 'domcontentloaded' });
  await sleep(5500);
  if (/\/login|\/i\/flow\/login/.test(page.url())) throw new Error('Cookie 已失效,跳到登录页');

  const clickedMore = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('[aria-label="More"]')).filter((e) => e.offsetParent !== null);
    if (!els.length) return false;
    els[0].click();
    return true;
  });
  if (!clickedMore) throw new Error('页面找不到 More 按钮');
  await sleep(2000);

  const clickedItem = await clickMenuItem(page, 'Add\\/remove from Lists');
  if (!clickedItem) throw new Error('菜单里找不到 Add/remove from Lists');

  let ready = false;
  for (let i = 0; i < 16 && !ready; i++) {
    await sleep(500);
    ready = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      if (!dialog || !/Pick a List/i.test(dialog.innerText || '')) return false;
      return dialog.querySelectorAll('[role="switch"], [role="checkbox"]').length > 0;
    });
  }
  if (!ready) throw new Error('Pick a List 弹窗未出现');
}

/** 勾选目标 List 并保存 */
async function pickListAndSave(page, listName) {
  const picked = await page.evaluate((name) => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return { ok: false, reason: 'no-dialog' };
    const switches = Array.from(dialog.querySelectorAll('[role="switch"], [role="checkbox"]'));
    for (const sw of switches) {
      const row = sw.closest('div[role="button"]') || sw.parentElement?.parentElement || sw;
      const firstLine = ((row.innerText || '').trim().split('\n')[0] || '').trim();
      if (firstLine === name) {
        if (sw.getAttribute('aria-checked') === 'true') return { ok: true, already: true };
        sw.click();
        return { ok: true, already: false };
      }
    }
    return { ok: false, reason: 'list-row-not-found' };
  }, listName);

  if (!picked.ok) return { status: 'failed', reason: picked.reason };
  if (picked.already) return { status: 'already' };

  await sleep(1200);
  const saved = await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('[role="dialog"] [role="button"]'))
      .find((e) => (e.innerText || '').trim() === 'Save' && e.offsetParent !== null);
    if (!btn) return false;
    btn.click();
    return true;
  });
  if (!saved) return { status: 'failed', reason: 'save-not-found' };
  await sleep(2500);
  return { status: 'added' };
}

/** 单个账号:开弹窗 + 勾选保存(失败重试一次) */
async function addOne(page, handle, listName, retries = 2) {
  let lastError = 'unknown';
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await openPickListDialog(page, handle);
      const result = await pickListAndSave(page, listName);
      if (result.status !== 'failed') return result;
      lastError = result.reason;
    } catch (error) {
      lastError = error.message;
    }
    Logger.warn(`[加成员] @${handle} 第 ${attempt} 次失败: ${lastError}`);
    await sleep(3000);
  }
  return { status: 'failed', reason: lastError };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const targets = JSON.parse(fs.readFileSync(options.targetsPath, 'utf-8'));

  Logger.info(`=== 列表成员批量添加(${options.apply ? 'APPLY' : 'DRY-RUN'}) list=${options.listId} 目标=${targets.length} ===`);

  const browser = await launchBrowser();
  const page = await createPage(browser);
  await loadCookies(page);

  const before = await readMemberCount(page, options.listId);
  Logger.info(`[列表] 当前 ${before ?? '?'} 人`);
  console.log(`\n列表当前 ${before ?? '?'} 人,目标清单 ${targets.length} 个:`);
  console.log('  ' + targets.map((t) => '@' + t.screen_name).join(', '));

  if (!options.apply) {
    console.log('\n[dry-run] 未做任何修改。加 --apply 执行(已在列表的账号会自动跳过)。');
    await browser.close();
    return;
  }

  const queue = options.limit > 0 ? targets.slice(0, options.limit) : targets;
  const results = [];

  for (let i = 0; i < queue.length; i++) {
    const target = queue[i];
    const result = await addOne(page, target.screen_name, options.listName);
    results.push({ screen_name: target.screen_name, ...result, at: new Date().toISOString() });
    Logger.info(`[加成员] (${i + 1}/${queue.length}) @${target.screen_name} → ${result.status}${result.reason ? ' / ' + result.reason : ''}`);
    console.log(`  (${i + 1}/${queue.length}) @${target.screen_name} → ${result.status}${result.reason ? ' / ' + result.reason : ''}`);
    if (i < queue.length - 1) await sleep(options.sleepMs);
  }

  const after = await readMemberCount(page, options.listId);
  const added = results.filter((r) => r.status === 'added').length;
  const already = results.filter((r) => r.status === 'already').length;
  const failed = results.filter((r) => r.status === 'failed');

  const summary = {
    listId: options.listId,
    listName: options.listName,
    finishedAt: new Date().toISOString(),
    membersBefore: before,
    membersAfter: after,
    added,
    already,
    failed: failed.map((r) => ({ screen_name: r.screen_name, reason: r.reason })),
    results,
  };
  fs.writeFileSync(RESULT_FILE, JSON.stringify(summary, null, 2));

  console.log(`\n✅ 新增 ${added},已在列表 ${already},失败 ${failed.length}`);
  console.log(`成员数 ${before ?? '?'} → ${after ?? '?'}`);
  if (failed.length) console.log(`失败: ${failed.map((r) => '@' + r.screen_name + '(' + r.reason + ')').join(', ')}`);
  console.log(`明细: ${RESULT_FILE}`);
  Logger.info(`[完成] 新增 ${added} / 已存在 ${already} / 失败 ${failed.length};成员 ${before} → ${after}`);

  await browser.close();
  process.exit(0);
}

if (require.main === module) {
  main().catch(async (error) => {
    console.error(`❌ 失败: ${error.message}`);
    process.exit(1);
  });
}
