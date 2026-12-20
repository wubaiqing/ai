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
