/**
 * 简报文件服务:frontmatter 写入 / 文件列表 JSON 生成 / 过期清理
 */

const fs = require('fs').promises;
const path = require('path');
const matter = require('gray-matter');
const config = require('../lib/config');
const { TimezoneUtils } = require('../lib/timezone');
const { Logger, ValidationUtils } = require('../lib/utils');

class FileService {
  constructor() {
    this.outputDir = config.report.outputDir;
  }

  /**
   * 保存简报:frontmatter(标题/日期/摘要/标签)+ AI 正文
   * @param {string} markdownBody - AI 生成的正文
   * @param {Object} options - { targetDate: 'YYYY-MM-DD', meta: {summary, tags}, postsCount, model }
   * @returns {Promise<string>} 文件路径
   */
  async saveReport(markdownBody, options = {}) {
    if (ValidationUtils.isEmptyOrWhitespace(markdownBody)) {
      throw new Error('报告内容不能为空');
    }

    await fs.mkdir(this.outputDir, { recursive: true });

    const targetDate = options.targetDate || TimezoneUtils.formatDate(new Date());
    const filePath = config.getReportFilePath(`${targetDate}T00:00:00+08:00`);
    const title = `AI科技简报 - ${TimezoneUtils.formatDate(new Date(`${targetDate}T00:00:00+08:00`))}`;

    const frontmatter = {
      title,
      date: targetDate,
      author: '像素简报',
      summary: options.meta?.summary || '',
      tags: options.meta?.tags || [],
      postsCount: options.postsCount || 0,
      model: options.model || '',
    };

    const fileContent = matter.stringify(markdownBody, frontmatter);
    await fs.writeFile(filePath, fileContent, 'utf8');
    Logger.info(`[文件] 简报已保存: ${filePath}`);

    await this.generateFileListJson();
    return filePath;
  }

  /**
   * 扫描输出目录生成 file-list.json(前端文章索引)
   * frontmatter 是唯一数据源,不再从正文正则猜测
   */
  async generateFileListJson() {
    const files = (await fs.readdir(this.outputDir))
      .filter((name) => name.endsWith('.md'))
      .sort((a, b) => b.localeCompare(a));

    const fileList = [];
    for (const fileName of files) {
      try {
        const filePath = path.join(this.outputDir, fileName);
        const raw = await fs.readFile(filePath, 'utf8');
        const { data, content } = matter(raw);
        const dateMatch = fileName.match(/^(\d{4}-\d{2}-\d{2})-/);

        // 旧格式报告没有 frontmatter,从「内容概览」段落兜底提取摘要
        let summary = data.summary || '';
        if (!summary) {
          const overview = content.match(/##\s*内容概览\s*\n+([\s\S]*?)(?=\n##|\n---|$)/);
          if (overview) {
            summary = overview[1].trim().replace(/^-\s*/gm, '').slice(0, 200);
          }
        }

        fileList.push({
          filename: fileName,
          title: data.title || path.basename(fileName, '.md'),
          date: data.date || (dateMatch ? dateMatch[1] : ''),
          author: data.author || '像素简报',
          summary,
          tags: data.tags || [],
          path: `/outputs/${fileName}`,
          slug: path.basename(fileName, '.md'),
        });
      } catch (error) {
        Logger.warn(`[文件] 解析 ${fileName} 失败,跳过: ${error.message}`);
      }
    }

    fileList.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    const jsonPath = path.join(this.outputDir, 'file-list.json');
    await fs.writeFile(jsonPath, JSON.stringify({
      lastUpdated: new Date().toISOString(),
      totalFiles: fileList.length,
      files: fileList,
    }, null, 2), 'utf8');

    Logger.info(`[文件] 文件列表已更新: ${jsonPath} (${fileList.length} 篇)`);
  }

  /** 读取单个报告全文 */
  async readReport(filePath) {
    return fs.readFile(filePath, 'utf8');
  }

  /**
   * 清理过期简报,保留最近 keepCount 篇
   * @returns {Promise<number>} 删除数量
   */
  async cleanupOldReports(keepCount = 30) {
    const files = (await fs.readdir(this.outputDir))
      .filter((name) => /^\d{4}-\d{2}-\d{2}-ai-tech-brief\.md$/.test(name))
      .sort((a, b) => b.localeCompare(a));

    const expired = files.slice(keepCount);
    for (const name of expired) {
      await fs.unlink(path.join(this.outputDir, name));
      Logger.info(`[文件] 清理过期简报: ${name}`);
    }
    return expired.length;
  }
}

module.exports = { FileService, fileService: new FileService() };
