/**
 * MySQL 数据层(唯一入口)
 *
 * - mysql2 连接池管理连接
 * - X 动态表 ai_news.x_posts,post_id 唯一键去重
 * - published_at 为非空索引列:GraphQL 给精确发布时间,DOM 兜底给相对时间换算值或回退爬取时间
 */

const mysql = require('mysql2/promise');
const config = require('../lib/config');
const { Logger } = require('../lib/utils');

let pool = null;

function getPool() {
  if (!pool) {
    pool = mysql.createPool(config.mysql);
    Logger.info(`[数据库] 连接池已创建: ${config.mysql.host}:${config.mysql.port}/${config.mysql.database}`);
  }
  return pool;
}

const UPSERT_SQL = `
  INSERT INTO x_posts (post_id, list_id, author_handle, author_name, content, url, metrics, published_at, created_at)
  VALUES ?
  ON DUPLICATE KEY UPDATE
    list_id = VALUES(list_id),
    author_handle = COALESCE(VALUES(author_handle), author_handle),
    author_name = COALESCE(VALUES(author_name), author_name),
    content = VALUES(content),
    metrics = COALESCE(VALUES(metrics), metrics),
    published_at = LEAST(published_at, VALUES(published_at))
`;

/**
 * 批量写入 X 动态(按 post_id 去重)
 * @param {Array<{post_id: string, author_handle?: string, author_name?: string,
 *   url: string, content: string, published_at?: Date, metrics?: object, list_id?: string}>} posts
 * @returns {Promise<{success: boolean, count: number, message: string}>}
 */
async function storePosts(posts) {
  if (!Array.isArray(posts) || posts.length === 0) {
    return { success: true, count: 0, message: '没有数据需要存储' };
  }

  const BATCH_SIZE = 100;
  const crawledAt = new Date();
  let inserted = 0;
  let lastError = null;

  for (let i = 0; i < posts.length; i += BATCH_SIZE) {
    const batch = posts.slice(i, i + BATCH_SIZE).map((p) => [
      p.post_id,
      p.list_id || null,
      p.author_handle || null,
      p.author_name || null,
      p.content,
      p.url,
      p.metrics ? JSON.stringify(p.metrics) : null,
      p.published_at || crawledAt,
      crawledAt,
    ]);

    try {
      const [result] = await getPool().query(UPSERT_SQL, [batch]);
      // affectedRows: 1=新增, 2=更新, 0=无变化
      inserted += batch.length - result.changedRows;
    } catch (error) {
      lastError = error;
      Logger.error(`[数据库] 批次写入失败 (${batch.length} 条): ${error.message}`);
    }
  }

  if (lastError) {
    return { success: false, count: inserted, message: lastError.message };
  }
  return { success: true, count: inserted, message: `成功处理 ${posts.length} 条 X 动态` };
}

/**
 * 查询指定时刻范围的 X 动态,按发布时间倒序(走 idx_published_at 索引)
 * @param {Date} startInclusive - 起始时刻(含)
 * @param {Date} endExclusive - 结束时刻(不含)
 * @returns {Promise<Array>}
 */
async function getPostsBetween(startInclusive, endExclusive) {
  const [rows] = await getPool().query(
    `SELECT * FROM x_posts
     WHERE published_at >= ? AND published_at < ?
     ORDER BY published_at DESC`,
    [startInclusive, endExclusive]
  );
  Logger.info(`[数据库] 查询到 ${rows.length} 条 X 动态 (${startInclusive.toISOString()} ~ ${endExclusive.toISOString()})`);
  return rows;
}

/**
 * 查询指定本地日期(YYYY-MM-DD, Asia/Shanghai)的 X 动态
 * 本地日界转 UTC:Asia/Shanghai = UTC+8,无夏令时
 */
async function getPostsByLocalDate(localDate) {
  const start = new Date(`${localDate}T00:00:00+08:00`);
  const end = new Date(start.getTime() + 24 * 3600 * 1000);
  return getPostsBetween(start, end);
}

async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
    Logger.info('[数据库] 连接池已关闭');
  }
}

module.exports = {
  getPool,
  storePosts,
  getPostsBetween,
  getPostsByLocalDate,
  closePool,
};
