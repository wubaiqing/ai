/**
 * AI 服务:调用 DeepSeek 生成简报
 *
 * 约定输出协议:正文第一行为 <!--META {...}--> HTML 注释,
 * 携带 summary/tags 结构化元数据,其后为简报 Markdown 正文。
 * 解析失败时优雅降级(元数据留空,正文原样返回)。
 */

const OpenAI = require('openai');
const config = require('../lib/config');
const { Logger, ValidationUtils, DataFormatter } = require('../lib/utils');

const META_PATTERN = /^<!--META\s+([\s\S]+?)\s*-->\s*\n?/;

class AIService {
  constructor() {
    this.client = null;
  }

  ensureClient() {
    if (this.client) return;

    const apiKey = (config.ai.apiKey || '').trim();
    if (!apiKey) {
      throw new Error('DEEPSEEK_API_KEY 未配置,请检查环境变量');
    }

    this.client = new OpenAI({
      baseURL: config.ai.baseUrl,
      apiKey,
    });
    Logger.info(`[AI] DeepSeek 客户端就绪 (model=${config.ai.model})`);
  }

  /**
   * 基于 X 动态生成简报
   * @param {Array<Object>} posts - 数据库动态记录
   * @returns {Promise<{content: string, meta: {summary: string, tags: string[]}, model: string}>}
   */
  async analyzePostsAndGenerateReport(posts) {
    if (ValidationUtils.isEmptyOrInvalidArray(posts)) {
      throw new Error('X 动态数据不能为空');
    }

    this.ensureClient();

    const { systemPrompt, userPrompt } = this.buildPrompt(posts);
    const startedAt = Date.now();
    Logger.info(`[AI] 开始生成简报 (${posts.length} 条 X 动态)...`);

    const completion = await this.client.chat.completions.create({
      model: config.ai.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: config.ai.temperature,
      stream: false,
    });

    const raw = completion.choices?.[0]?.message?.content || '';
    Logger.info(`[AI] 响应完成 (${Date.now() - startedAt}ms, ${raw.length} 字符)`);

    return {
      ...this.parseMeta(raw),
      model: completion.model || config.ai.model,
    };
  }

  /** 从输出头部提取 <!--META {...}-->,返回 {content, meta} */
  parseMeta(raw) {
    const match = raw.match(META_PATTERN);
    let meta = { summary: '', tags: [] };

    if (match) {
      try {
        const parsed = JSON.parse(match[1]);
        meta = {
          summary: String(parsed.summary || '').slice(0, 200),
          tags: Array.isArray(parsed.tags) ? parsed.tags.map(String).slice(0, 5) : [],
        };
      } catch (error) {
        Logger.warn(`[AI] META 注释解析失败,忽略: ${error.message}`);
      }
    }

    return { content: raw.replace(META_PATTERN, '').trim(), meta };
  }

  buildPrompt(posts) {
    const { maxReportItems, categories } = config.report;

    const formatted = posts
      .map((post, index) => {
        const published = post.published_at || post.created_at;
        const time = published ? require('../lib/timezone').TimezoneUtils.formatDateTime(new Date(published)) : '未知';
        const author = post.author_handle ? `@${post.author_handle}` : '未知';
        const content = DataFormatter.truncateTextToLength(
          DataFormatter.sanitizeTextForHtml(post.content || ''), 500
        );
        return `${index + 1}. [${time}] ${author}: ${content}\n   链接: ${post.url}`;
      })
      .join('\n\n');

    const systemPrompt = `你是一名 AI 行业资讯编辑,请基于用户提供的 X.com 动态数据生成中文简报。

## 输出协议(严格遵守)

第一行输出一条 HTML 注释,内容为 JSON 对象,包含两个字段:
- summary: 一段 120 字以内的简报摘要
- tags: 3-5 个主题标签(字符串数组,如 ["AI", "大模型", "开源"])

示例:
<!--META {"summary":"今日聚焦 OpenAI 新模型发布与国产大模型开源动态...","tags":["AI","大模型","开源"]}-->

从第二行开始输出简报正文(Markdown)。

## 写作要求

1. 只保留有信息密度的${categories.join('、')}相关内容
2. 按事件重要性排序,最多保留${maxReportItems}个重点主题
3. 同一公司/产品/技术线的相关动态合并,减少重复
4. 每个主题先给一句结论,再补充关键信息与影响
5. 原文为英文时转写成自然中文,风格"资讯感",避免模板化
6. 允许保留适度观点,但不要编造事实

## 事实与来源

- 消息来源必须使用输入数据中的原始链接,格式 [来源名称](链接)
- 严禁输出输入数据之外的虚构来源`;

    const userPrompt = `请基于以下 X.com 动态数据生成"AI 资讯风格"的中文简报(记住第一行输出 <!--META {...}--> 注释)。

## X.com 动态数据

${formatted}`;

    return { systemPrompt, userPrompt };
  }
}

module.exports = { AIService, aiService: new AIService() };
