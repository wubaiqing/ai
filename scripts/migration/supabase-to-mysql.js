/**
 * Supabase → MySQL 数据迁移脚本
 *
 * 用法:
 *   node supabase-to-mysql.js                # 全量导出并导入
 *   node supabase-to-mysql.js --check-only   # 只统计两边行数,不写入
 *
 * 前置条件:
 *   - Supabase 项目已恢复(域名可解析)
 *   - MySQL 容器已启动(compose 里的 ai-mysql),宿主机 3306 可达
 *   - 本目录已 npm install mysql2
 *
 * 说明:
 *   - 通过 PostgREST REST API 导出(用 .env 的 service_role key,无需数据库密码)
 *   - 表结构以 Supabase 实际数据为准自动建表/补列
 *   - 按 url 唯一键 ON DUPLICATE KEY UPDATE,与代码里 upsert(onConflict: 'url') 语义一致
 */

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const CHECK_ONLY = process.argv.includes('--check-only');
const PAGE_SIZE = 1000;

// ---- 读取项目根目录 .env ----
const envPath = path.join(__dirname, '..', '..', '.env');
const env = Object.fromEntries(
  fs.readFileSync(envPath, 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    })
);

const SUPABASE_URL = env.SUPABASE_URL;
const SERVICE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;
const MYSQL_CONF = {
  host: '127.0.0.1',
  port: 3306,
  user: 'root',
  password: env.MYSQL_ROOT_PASSWORD,
  database: 'ai_news',
  timezone: 'Z', // 按 UTC 序列化 Date,与 Supabase timestamptz 语义一致
  charset: 'utf8mb4',
  allowPublicKeyRetrieval: true, // 本地容器,允许非 TLS 连接获取 RSA 公钥
};

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('❌ .env 缺少 SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

// ---- 列类型映射 ----
function mapType(key, sample) {
  if (key === 'id' && Number.isInteger(sample)) return 'BIGINT';
  if (key === 'url') return 'VARCHAR(500)';
  if (key === 'list_id') return 'VARCHAR(100)';
  if (key === 'content') return 'TEXT';
  if (typeof sample === 'number') return Number.isInteger(sample) ? 'BIGINT' : 'DOUBLE';
  if (typeof sample === 'boolean') return 'TINYINT(1)';
  if (typeof sample === 'string' && !Number.isNaN(Date.parse(sample))) return 'DATETIME(3)';
  if (sample !== null && typeof sample === 'object') return 'JSON';
  return 'TEXT';
}

async function fetchPage(offset) {
  const url = `${SUPABASE_URL}/rest/v1/tweets?select=*&order=created_at.asc,url.asc&limit=${PAGE_SIZE}&offset=${offset}`;
  const res = await fetch(url, {
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
    },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) {
    throw new Error(`REST 查询失败 HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  return res.json();
}

async function fetchTotalCount() {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/tweets?select=url`, {
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      Prefer: 'count=exact',
      Range: '0-0',
    },
    signal: AbortSignal.timeout(30000),
  });
  const range = res.headers.get('content-range') || ''; // 形如 "0-0/12345"
  return range.includes('/') ? Number(range.split('/')[1]) : null;
}

function toMysqlValue(col, v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object' && !(v instanceof Date)) return JSON.stringify(v);
  return v;
}

async function ensureSchema(conn, firstRow) {
  const keys = Object.keys(firstRow);
  const [cols] = await conn.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME='tweets'`,
    [MYSQL_CONF.database]
  );
  const existing = new Set(cols.map((c) => c.COLUMN_NAME));

  if (existing.size === 0) {
    const defs = keys.map((k) => {
      if (k === 'id') return '`id` BIGINT';
      return `\`${k}\` ${mapType(k, firstRow[k])}`;
    });
    defs.push('PRIMARY KEY (`id`)', 'UNIQUE KEY `uniq_url` (`url`)');
    await conn.query(`CREATE TABLE \`tweets\` (${defs.join(', ')}) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    console.log(`✅ 已建表 tweets(${keys.join(', ')})`);
    return;
  }

  // 已有表:补缺失列(不含主键/唯一键)
  for (const k of keys) {
    if (existing.has(k) || k === 'id') continue;
    await conn.query(`ALTER TABLE \`tweets\` ADD COLUMN \`${k}\` ${mapType(k, firstRow[k])}`);
    console.log(`➕ 已补列 ${k}`);
  }
  // 确保 url 唯一索引存在
  const [idx] = await conn.query(
    `SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=? AND TABLE_NAME='tweets' AND INDEX_NAME='uniq_url'`,
    [MYSQL_CONF.database]
  );
  if (idx[0].n === 0) {
    await conn.query(`ALTER TABLE \`tweets\` ADD UNIQUE KEY \`uniq_url\` (\`url\`)`);
    console.log('➕ 已补 url 唯一索引');
  }
}

async function importBatch(conn, rows) {
  if (rows.length === 0) return 0;
  const keys = Object.keys(rows[0]);
  const placeholders = rows.map(() => `(${keys.map(() => '?').join(',')})`).join(',');
  const values = rows.flatMap((r) => keys.map((k) => toMysqlValue(k, r[k])));
  const updateCols = keys.filter((k) => k !== 'url');
  const updateClause = updateCols.map((k) => `\`${k}\`=VALUES(\`${k}\`)`).join(',');
  const [ret] = await conn.query(
    `INSERT INTO \`tweets\` (${keys.map((k) => `\`${k}\``).join(',')}) VALUES ${placeholders}
     ON DUPLICATE KEY UPDATE ${updateClause}`,
    values
  );
  return ret.affectedRows;
}

async function main() {
  console.log('== 1. 连接 MySQL ==');
  const conn = await mysql.createConnection(MYSQL_CONF);
  console.log('✅ MySQL 已连接', MYSQL_CONF.host, MYSQL_CONF.port, MYSQL_CONF.database);

  console.log('== 2. 探测 Supabase ==');
  let total = null;
  try {
    total = await fetchTotalCount();
    console.log(`✅ Supabase 可达,服务端总行数: ${total}`);
  } catch (e) {
    console.error(`❌ Supabase 不可达: ${e.message}`);
    console.error('   请先到 supabase.com/dashboard 恢复(Restore)项目后再运行本脚本');
    process.exit(2);
  }

  if (CHECK_ONLY) {
    const [[m]] = await conn.query(`SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME='tweets'`, [MYSQL_CONF.database]);
    let local = 0;
    if (m.n > 0) {
      const [[c]] = await conn.query(`SELECT COUNT(*) AS n FROM tweets`);
      local = c.n;
    }
    console.log(`--check-only: Supabase=${total ?? '?'} 行, MySQL=${local} 行`);
    await conn.end();
    return;
  }

  console.log('== 3. 分页导出并导入 ==');
  let offset = 0;
  let imported = 0;
  let firstRow = null;
  for (;;) {
    const rows = await fetchPage(offset);
    if (!Array.isArray(rows)) throw new Error('返回数据格式异常');
    if (rows.length === 0) break;
    if (!firstRow) {
      firstRow = rows[0];
      await ensureSchema(conn, firstRow);
    }
    imported += await importBatch(conn, rows);
    offset += rows.length;
    console.log(`  已处理 ${offset} 行 (本批 ${rows.length})`);
    if (rows.length < PAGE_SIZE) break;
  }

  const [[c]] = await conn.query(`SELECT COUNT(*) AS n FROM tweets`);
  console.log('== 4. 校验 ==');
  console.log(`Supabase 服务端计数: ${total ?? '未知'}`);
  console.log(`本次 REST 拉取行数: ${offset}`);
  console.log(`MySQL 实际行数:     ${c.n}`);
  if (total !== null && c.n === total) {
    console.log('🎉 数据一致,迁移完成');
  } else {
    console.log('⚠️ 行数不一致,请检查上面的数字');
  }
  await conn.end();
}

main().catch((e) => {
  console.error('❌ 迁移失败:', e.message);
  process.exit(1);
});
