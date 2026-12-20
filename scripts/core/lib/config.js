/**
 * 统一配置模块(唯一入口)
 *
 * 所有模块从这里取配置,不再各自读环境变量。
 * 环境变量参考 .env.example。
 */

require('dotenv').config();
const path = require('path');
const { spawnSync } = require('child_process');

function intEnv(name, defaultValue) {
  const parsed = parseInt(process.env[name], 10);
  return Number.isFinite(parsed) ? parsed : defaultValue;
}

class Config {
  constructor() {
    this.env = process.env.NODE_ENV || 'production';
    this.timezone = 'Asia/Shanghai';
    this.port = intEnv('PORT', 3000);

    // MySQL(容器内通过服务名访问,宿主机默认 127.0.0.1)
    this.mysql = {
      host: process.env.MYSQL_HOST || '127.0.0.1',
      port: intEnv('MYSQL_PORT', 3306),
      user: process.env.MYSQL_USER || 'root',
      password: process.env.MYSQL_ROOT_PASSWORD || process.env.MYSQL_PASSWORD || '',
      database: process.env.MYSQL_DATABASE || 'ai_news',
      connectionLimit: intEnv('MYSQL_POOL_SIZE', 10),
      timezone: 'Z', // 按 UTC 序列化 Date,与 DATETIME(3) 语义一致
      charset: 'utf8mb4',
      allowPublicKeyRetrieval: true,
    };

    // X.com 采集
    this.x = {
      listId: process.env.X_LIST_ID || '1950374938378113192',
      cookiesFilePath: process.env.COOKIES_FILE
        || path.resolve(__dirname, '..', '..', '..', 'cookies.json'),
      maxScrollCount: intEnv('MAX_SCROLLS', 300),
      chromeExecutablePath: process.env.CHROME_EXECUTABLE_PATH
        || (process.platform === 'linux' ? '/usr/bin/chromium' : ''),
      headless: process.env.HEADLESS !== 'false',
      proxyHost: process.env.PROXY_HOST || '',
      proxyPort: process.env.PROXY_PORT || '7890',
      proxyUsername: process.env.PROXY_USERNAME || '',
      proxyPassword: process.env.PROXY_PASSWORD || '',
    };

    // AI 服务
    this.ai = {
      apiKey: process.env.DEEPSEEK_API_KEY || '',
      baseUrl: process.env.DEEPSEEK_API_BASE_URL || 'https://api.deepseek.com',
      model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
      temperature: 0.7,
    };

    // 简报输出
    this.report = {
      outputDir: process.env.REPORT_OUTPUT_DIR
        || path.join(__dirname, '..', '..', '..', 'frontend', 'public', 'outputs'),
      fileNameTemplate: '{date}-ai-tech-brief.md',
      maxReportItems: 20,
      categories: ['科技', 'AI', '编程'],
    };

    // 调度
    this.schedule = {
      crawlCron: process.env.CRAWL_CRON || '0 */2 * * *',
      reportCrons: (process.env.REPORT_CRON || '30 9 * * *,0 15 * * *').split(','),
    };

    // 日志
    this.logLevel = process.env.LOG_LEVEL || 'INFO';
    this.logsDir = path.resolve(__dirname, '..', '..', '..', 'logs');
  }

  /** 缺失关键配置时抛错(启动即失败,避免带病运行) */
  validate() {
    const missing = [];
    if (!this.mysql.password) missing.push('MYSQL_ROOT_PASSWORD');
    if (!this.ai.apiKey) missing.push('DEEPSEEK_API_KEY');
    if (missing.length > 0) {
      throw new Error(`缺少必需的环境变量: ${missing.join(', ')}`);
    }
  }

  /** 构建代理 URL(无认证时返回 null) */
  buildProxyUrl() {
    if (!this.x.proxyHost) return null;
    const auth = this.x.proxyUsername
      ? `${this.x.proxyUsername}:${this.x.proxyPassword}@`
      : '';
    return `http://${auth}${this.x.proxyHost}:${this.x.proxyPort}`;
  }

  /**
   * 获取与容器内 Chromium 版本匹配的 User-Agent。
   * UA 与浏览器真实版本不一致会被 X.com 风控,所以从二进制探测主版本号。
   */
  getUserAgent() {
    if (process.env.USER_AGENT) return process.env.USER_AGENT;

    const major = this.getChromiumMajorVersion() || '120';
    if (process.platform === 'linux') {
      return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
    }
    return `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
  }

  /** Chromium 主版本号(带缓存) */
  getChromiumMajorVersion() {
    if (this._chromiumMajor) return this._chromiumMajor;

    if (process.env.CHROME_MAJOR_VERSION) {
      this._chromiumMajor = process.env.CHROME_MAJOR_VERSION;
      return this._chromiumMajor;
    }

    const executablePath = this.x.chromeExecutablePath;
    if (!executablePath) return null;

    try {
      const result = spawnSync(executablePath, ['--version'], { encoding: 'utf-8', timeout: 3000 });
      const match = `${result.stdout || ''} ${result.stderr || ''}`.match(/(\d+)\.\d+\.\d+\.\d+/);
      if (match) this._chromiumMajor = match[1];
      return this._chromiumMajor || null;
    } catch {
      return null;
    }
  }

  /** 报告文件完整路径(YYYY-MM-DD-ai-tech-brief.md);targetDate 接受 Date 或可解析的日期字符串 */
  getReportFilePath(targetDate = null) {
    const date = targetDate instanceof Date ? targetDate : (targetDate ? new Date(targetDate) : new Date());
    const formatted = require('./timezone').TimezoneUtils.formatDate(date);
    return path.join(this.report.outputDir, this.report.fileNameTemplate.replace('{date}', formatted));
  }
}

module.exports = new Config();
