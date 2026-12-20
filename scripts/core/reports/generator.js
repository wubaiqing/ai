/**
 * 简报生成器:取数 → AI 分析 → 落盘
 */

const { Logger, ValidationUtils } = require('../lib/utils');
const { TimezoneUtils } = require('../lib/timezone');
const { getPostsByLocalDate } = require('../data/database');
const { aiService } = require('../services/aiService');
const { fileService } = require('../services/fileService');

class ReportGenerator {
  /**
   * 生成指定日期的简报
   * @param {Object} options - { targetDate: 'YYYY-MM-DD'(本地日期), showContent: boolean }
   * @returns {Promise<{success: boolean, filePath?: string, postCount?: number,
   *   content?: string, meta?: object, duration?: string, error?: string}>}
   */
  async generateCompleteReport(options = {}) {
    const startedAt = Date.now();
    const targetDate = options.targetDate || TimezoneUtils.formatDate(new Date());
    Logger.info(`[简报] 开始生成 ${targetDate} 的简报...`);

    try {
      // 1. 取数(按本地时区日界查询)
      const posts = await getPostsByLocalDate(targetDate);
      if (posts.length === 0) {
        throw new Error(`${targetDate} 没有 X 动态数据,无法生成简报`);
      }

      // 2. AI 分析
      const { content, meta, model } = await aiService.analyzePostsAndGenerateReport(posts);
      if (ValidationUtils.isEmptyOrWhitespace(content)) {
        throw new Error('AI 返回内容为空');
      }
      if (content.length < 100) {
        throw new Error(`生成内容过短: ${content.length} < 100 字`);
      }

      // 3. 落盘(frontmatter + 正文),顺带清理过期简报
      const filePath = await fileService.saveReport(content, {
        targetDate,
        meta,
        postsCount: posts.length,
        model,
      });
      await fileService.cleanupOldReports(30);

      const duration = TimezoneUtils.formatDuration(Date.now() - startedAt);
      Logger.info(`[简报] 生成完成: ${filePath} (${posts.length} 条 X 动态, ${duration})`);

      return {
        success: true,
        filePath,
        postCount: posts.length,
        content,
        meta,
        duration,
      };
    } catch (error) {
      Logger.error(`[简报] 生成失败: ${error.message}`);
      return {
        success: false,
        error: error.message,
        errorCode: error.code || 'REPORT_GENERATION_ERROR',
      };
    }
  }
}

module.exports = { ReportGenerator, reportGenerator: new ReportGenerator() };
