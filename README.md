# X AI Reporter 📊

X.com 列表动态采集 + DeepSeek 每日简报生成系统。定时爬取 AI 领域 X 动态存入本地 MySQL,由 DeepSeek 生成中文资讯简报,前端以静态站点展示。

## 架构

```
node-cron 调度(app.js,进程内执行,无子进程)
  ├─ 每 2 小时:爬虫(scripts/core/crawler/)
  │    GraphQL 响应拦截为主(X.com 内部接口,拿真实发布时间/作者/互动数)
  │    DOM 解析兜底 → mysql2 批量 upsert 到 ai_news.x_posts
  └─ 每天 9:30 / 15:00:简报生成(scripts/core/reports/)
       按本地时区日界查当日 X 动态 → DeepSeek 输出 META{summary,tags}+正文
       → gray-matter 写 frontmatter 到 frontend/public/outputs/YYYY-MM-DD-ai-tech-brief.md
       → 重新生成 file-list.json(前端文章索引)

前端:React + TS + Vite,nginx 容器静态托管 /outputs 下的 Markdown
```

## 目录结构

```
app.js                      服务入口:调度 + 健康检查(/health)+ 状态(/api/status)
scripts/
  core/
    lib/                    config(唯一配置)/ utils(日志)/ timezone / retry / cookieConsent
    data/database.js        MySQL 数据层(连接池 + x_posts 写入与索引查询)
    crawler/                browser(启动/代理/UA)/ scraper(GraphQL 拦截+DOM)/ diagnostics
    services/               aiService(DeepSeek)/ fileService(frontmatter+索引)
    reports/generator.js    简报生成编排
  tasks/                    CLI 入口:crawl-posts / generate-report / update-cookies
  migration/                Supabase → MySQL 一次性迁移脚本(已完成,留档)
  tests/                    jest 单元测试(解析器/重试/文件服务)
frontend/                   React 前端
027-AI/                     简报输出目录(挂载进 nginx 容器)
```

## 快速开始

```bash
cp .env.example .env         # 填写 MySQL 密码、代理、DeepSeek Key、X 账号
pnpm install
pnpm start                   # 启动服务(调度 + 健康检查)
pnpm crawl                   # 手动爬取一次
pnpm generate-report -d 2026-12-20   # 生成指定日期简报
pnpm update-cookies          # X 登录 Cookie 过期后更新
```

### Docker

```bash
docker compose up -d --build
# 前端: http://localhost:8096   后端健康检查: http://localhost:3001/health
# 服务状态: http://localhost:3001/api/status
```

## 配置(.env)

| 变量 | 说明 |
|---|---|
| MYSQL_HOST / MYSQL_ROOT_PASSWORD | 数据库地址与密码(容器内走服务名 `mysql`) |
| X_LIST_ID / MAX_SCROLLS | 爬取的 X 列表 ID 与滚动上限 |
| PROXY_HOST / PROXY_PORT | X.com 出网代理 |
| DEEPSEEK_API_KEY | 简报生成(国内直连) |
| CRAWL_CRON / REPORT_CRON | 调度节奏,默认 `0 */2 * * *` 与 `30 9 * * *,0 15 * * *` |

## 数据说明

- 表 `ai_news.x_posts`:`post_id` 唯一键去重;`published_at` 为非空索引列(GraphQL 通道给精确发布时间,DOM 兜底给相对时间换算值或回退爬取时间);`updated_at` 记录互动数据刷新时间
- 简报元数据(标题/摘要/标签)写入 Markdown frontmatter,`file-list.json` 由后端生成,前端只消费索引

## 故障排查

- 爬取失败时 `outputs/crawl-debug/` 下会有截图 + HTML + JSON 摘要
- Cookie 过期表现为导航后被踢到登录页:跑 `pnpm update-cookies`
- 日志在 `logs/YYYY-MM-DD.log`,自动清理 30 天前的旧文件
- User-Agent 自动匹配容器内 Chromium 版本(版本不匹配会触发 X.com 风控)
```
