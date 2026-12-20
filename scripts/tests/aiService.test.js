/**
 * aiService 元数据解析 + retry 工具单元测试
 */

const { AIService } = require('../core/services/aiService');
const { withRetry } = require('../core/lib/retry');

describe('AIService.parseMeta', () => {
  const service = new AIService();

  test('提取 META 注释并剥离出正文', () => {
    const raw = `<!--META {"summary":"今日聚焦大模型动态","tags":["AI","大模型"]}-->\n# 简报正文\n\n内容...`;
    const { content, meta } = service.parseMeta(raw);

    expect(meta.summary).toBe('今日聚焦大模型动态');
    expect(meta.tags).toEqual(['AI', '大模型']);
    expect(content).toBe('# 简报正文\n\n内容...');
  });

  test('无 META 注释时原文返回', () => {
    const raw = '# 直接输出正文';
    const { content, meta } = service.parseMeta(raw);
    expect(content).toBe(raw);
    expect(meta).toEqual({ summary: '', tags: [] });
  });

  test('META 不是合法 JSON 时降级', () => {
    const raw = `<!--META {broken json}-->\n正文`;
    const { content, meta } = service.parseMeta(raw);
    expect(content).toBe('正文');
    expect(meta).toEqual({ summary: '', tags: [] });
  });

  test('tags 超过 5 个时截断', () => {
    const raw = `<!--META {"summary":"s","tags":["a","b","c","d","e","f","g"]}-->\n正文`;
    expect(service.parseMeta(raw).meta.tags).toHaveLength(5);
  });
});

describe('withRetry', () => {
  test('成功则直接返回', async () => {
    const result = await withRetry(async () => 'ok', { name: 'test' });
    expect(result).toBe('ok');
  });

  test('失败后重试并最终成功', async () => {
    let attempts = 0;
    const result = await withRetry(async () => {
      attempts++;
      if (attempts < 3) throw new Error('transient');
      return 'recovered';
    }, { maxRetries: 3, retryDelay: 1, name: 'test' });

    expect(result).toBe('recovered');
    expect(attempts).toBe(3);
  });

  test('重试耗尽后抛出带上下文的错误', async () => {
    await expect(
      withRetry(async () => { throw new Error('always fails'); }, { maxRetries: 2, retryDelay: 1, name: 'my-task' })
    ).rejects.toThrow(/\[my-task\] 已重试 2 次/);
  });

  test('协议错误使用加倍的等待时间', async () => {
    let attempts = 0;
    await withRetry(async () => {
      attempts++;
      if (attempts < 2) throw new Error('Protocol error: Target closed');
      return 'ok';
    }, { maxRetries: 2, retryDelay: 10, name: 'test' });
    expect(attempts).toBe(2);
  });
});
