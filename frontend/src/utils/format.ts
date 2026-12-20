/** 日期/标题格式化(Home、News 共用) */

export function formatDate(dateString: string): string {
  return new Date(dateString)
    .toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
    .replace(/\//g, '-');
}

export function formatDateCompact(dateString: string): string {
  return new Date(dateString)
    .toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
    .replace(/\//g, '');
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

/** 按本地时间正午解析 YYYY-MM-DD,避免跨时区偏移一天;无效日期返回 null */
export function toDate(dateString: string): Date | null {
  const d = new Date(`${dateString}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 2026 年 12 月 20 日 星期日 */
export function formatDateLong(dateString: string): string {
  const d = toDate(dateString);
  if (!d) return dateString;
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 星期${WEEKDAYS[d.getDay()]}`;
}

/** 按汉字数(350 字/分钟)+ 英文词数(180 词/分钟)估算阅读时长 */
export function estimateReadingMinutes(text: string): number {
  const plain = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[#*`>-]/g, ' ');
  const cjk = (plain.match(/[\u4e00-\u9fff]/g) || []).length;
  const words = (plain.match(/[A-Za-z0-9][A-Za-z0-9.\-+]*/g) || []).length;
  return Math.max(1, Math.round(cjk / 350 + words / 180));
}

/** 去掉摘要里的 Markdown 标记(旧报告摘要含 **加粗**) */
export function stripMarkdown(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
