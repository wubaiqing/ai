import React from 'react';
import { Link } from 'react-router-dom';
import { ArticleListItem } from '../types/article';
import { stripMarkdown, toDate } from '../utils/format';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const pad2 = (n: number) => String(n).padStart(2, '0');

interface ArticleEntryProps {
  article: ArticleListItem;
  title: string;
}

/** 列表页的一条简报:左侧日期,右侧标题 + 摘要 */
const ArticleEntry: React.FC<ArticleEntryProps> = ({ article, title }) => {
  const { date, summary, tags, slug } = article.metadata;
  const d = toDate(date);
  const tagLine = (tags ?? []).slice(0, 5).join(' · ');

  return (
    <li className="border-t border-line">
      <Link
        to={`/article/${slug}`}
        className={`group grid gap-6 py-6 text-ink no-underline ${
          d ? 'grid-cols-[84px_minmax(0,1fr)]' : 'grid-cols-1'
        }`}
      >
        {d && (
          <div className="flex flex-col leading-[1.15]">
            <b className="text-4xl font-bold tabular-nums">{pad2(d.getDate())}</b>
            <span className="mt-1 font-mono text-xs text-faint">
              {d.getFullYear()}.{pad2(d.getMonth() + 1)}
            </span>
            <i className="not-italic text-xs text-faint">周{WEEKDAYS[d.getDay()]}</i>
          </div>
        )}
        <div className="min-w-0">
          <h2 className="m-0 mb-2 text-xl font-bold leading-[1.4] group-hover:text-accent">{title}</h2>
          {summary && (
            <p className="m-0 mb-3 line-clamp-2 text-[15px] leading-[1.75] text-muted">
              {stripMarkdown(summary)}
            </p>
          )}
          {tagLine && <p className="m-0 text-[13px] text-faint">标签：{tagLine}</p>}
        </div>
      </Link>
    </li>
  );
};

export default ArticleEntry;
