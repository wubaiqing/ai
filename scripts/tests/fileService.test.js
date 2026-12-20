/**
 * fileService frontmatter 往返 + 文件列表生成单元测试
 */

const path = require('path');
const fs = require('fs');

const tmpDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'aibrief-test-'));
process.env.REPORT_OUTPUT_DIR = tmpDir;

const { fileService } = require('../core/services/fileService');
const matter = require('gray-matter');

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('fileService.saveReport', () => {
  test('写入 frontmatter + 正文,字段完整', async () => {
    const filePath = await fileService.saveReport('# 正文\n\n内容', {
      targetDate: '2026-12-19',
      meta: { summary: '测试摘要', tags: ['AI', '测试'] },
      postsCount: 42,
      model: 'deepseek-chat',
    });

    expect(filePath).toContain('2026-12-19-ai-tech-brief.md');

    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = matter(raw);
    expect(parsed.data.title).toContain('AI科技简报');
    expect(parsed.data.date).toBe('2026-12-19');
    expect(parsed.data.summary).toBe('测试摘要');
    expect(parsed.data.tags).toEqual(['AI', '测试']);
    expect(parsed.data.postsCount).toBe(42);
    expect(parsed.content.trim()).toBe('# 正文\n\n内容');
  });

  test('空内容抛错', async () => {
    await expect(fileService.saveReport('', {})).rejects.toThrow('报告内容不能为空');
    await expect(fileService.saveReport('   ', {})).rejects.toThrow('报告内容不能为空');
  });
});

describe('fileService.generateFileListJson', () => {
  test('生成的列表按日期倒序,含 slug/summary', async () => {
    await fileService.saveReport('# B', { targetDate: '2026-12-18', meta: { summary: 'B 摘要', tags: [] } });

    await fileService.generateFileListJson();
    const list = JSON.parse(fs.readFileSync(path.join(tmpDir, 'file-list.json'), 'utf8'));

    expect(list.totalFiles).toBe(2);
    expect(list.files[0].date).toBe('2026-12-19');
    expect(list.files[1].slug).toBe('2026-12-18-ai-tech-brief');
    expect(list.files[1].summary).toBe('B 摘要');
  });
});

describe('fileService.cleanupOldReports', () => {
  test('仅保留最近 N 篇', async () => {
    for (const day of ['2026-12-01', '2026-12-02', '2026-12-03']) {
      await fileService.saveReport('# x', { targetDate: day, meta: {} });
    }
    const deleted = await fileService.cleanupOldReports(3);

    const files = fs.readdirSync(tmpDir).filter((f) => f.endsWith('.md'));
    expect(deleted).toBeGreaterThanOrEqual(2);
    expect(files.length).toBe(3);
    expect(files).toContain('2026-12-19-ai-tech-brief.md');
  });
});
