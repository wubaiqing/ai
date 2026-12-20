/**
 * 正文规整:AI 生成的 Markdown 结构不固定,这里整理成前端可直接渲染的形态
 * - 去掉旧报告里与页头重复的「📊 AI科技简报 - 日期」标题、「内容概览」「报告信息」小节和分隔线
 * - 正文开头若还有一级标题,提取为 headline;其后的第一段(旧报告的导语)可作为 lead
 */

/** 旧报告里与页头重复的标题/小节 */
const isBoilerplateHeading = (level: string, text: string) =>
  (level === '#' && /AI\s*科技简报/.test(text)) ||
  (level === '##' && /^(内容概览|📋\s*报告信息)$/.test(text));

/** 导语只能是纯文字段落,不能是标题/列表/引用/表格/代码 */
const BLOCK_MARKER = /^(#|>|\s*[-*+]\s|\s*\d+\.\s|\||```)/;

export interface NormalizedArticle {
  /** 正文自带的一级标题(已去掉与页头重复的那种) */
  headline: string | null;
  /** 标题后的导语段 */
  lead: string | null;
  content: string;
}

/**
 * @param takeLead 导语段是否从正文里拿掉(用作页头摘要时传 true)
 */
export function normalizeArticleBody(body: string, { takeLead = false } = {}): NormalizedArticle {
  const kept: string[] = [];
  let skipping = false;
  for (const line of body.split('\n')) {
    const heading = line.match(/^(#{1,2})\s+(.*)$/);
    if (heading) skipping = isBoilerplateHeading(heading[1], heading[2].trim());
    if (/^\s*---+\s*$/.test(line)) {
      skipping = false;
      continue;
    }
    if (!skipping) kept.push(line);
  }

  const lines = kept.join('\n').trim().split('\n');
  const headline = lines[0]?.match(/^#\s+(.+)$/)?.[1].trim() ?? null;
  const rest = headline ? lines.slice(1) : lines;
  while (rest.length > 0 && rest[0].trim() === '') rest.shift();

  let end = rest.findIndex((line) => line.trim() === '');
  if (end === -1) end = rest.length;
  const block = rest.slice(0, end);
  const lead =
    headline && block.length > 0 && block.every((line) => !BLOCK_MARKER.test(line))
      ? block.join(' ').replace(/\s+/g, ' ').trim()
      : null;

  const content = (takeLead && lead ? rest.slice(end) : rest).join('\n').trim();
  return { headline, lead, content };
}

/**
 * 页头标题:优先正文标题,其次 frontmatter 标题(文件名式的不算),
 * 并去掉与日期栏重复的日期后缀
 */
export function pickArticleTitle(
  headline: string | null,
  frontTitle: string | undefined,
  fallbackDate: string,
): string {
  const stripDate = (text: string) => text.replace(/\s*[-·|]\s*\d{4}-\d{2}-\d{2}\s*$/, '').trim();
  const usable = (text?: string) => !!text && !/^📊/.test(text) && !/^\d{4}-\d{2}-\d{2}-/.test(text);
  return (
    (headline && stripDate(headline)) ||
    (usable(frontTitle) ? stripDate(frontTitle as string) : '') ||
    `AI 简报${fallbackDate ? ` · ${fallbackDate}` : ''}`
  );
}
