import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Article } from '../types/article';
import { getArticleBySlug } from '../utils/fileReader';
import { estimateReadingMinutes, formatDateLong } from '../utils/format';

type LinkElement = React.ReactElement<{ href?: string; children?: React.ReactNode }>;

type NodeWithChildren = React.ReactElement<{ children?: React.ReactNode }>;

/** 去掉空白文本节点,只留元素和有内容的文本 */
const kids = (children: React.ReactNode): React.ReactNode[] =>
  React.Children.toArray(children).filter((child) => typeof child !== 'string' || child.trim());

const nodesOf = (children: React.ReactNode): React.ReactNode[] => React.Children.toArray(children);

const textOf = (children: React.ReactNode): string =>
  React.Children.toArray(children)
    .map((child) => {
      if (typeof child === 'string' || typeof child === 'number') return String(child);
      return textOf((child as NodeWithChildren).props.children);
    })
    .join('');

/** 行内来源:上标小字 */
const CitationLink = ({ href, children }: { href?: string; children?: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="cite">{textOf(children)}</a>
);

/** 来源行 / 来源列表里的链接:正常字号 */
const SourceLink = ({ href, children }: { href?: string; children?: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="src">{textOf(children)}</a>
);

/** 相邻的行内来源合并为一组上标,并与前一个字粘在一起换行,避免上标单独掉到下一行 */
function foldCitations(children: React.ReactNode): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let group: LinkElement[] = [];
  let key = 0;

  const flush = () => {
    if (group.length === 0) return;
    const sup = (
      <sup key={`sup-${key++}`} className="cites">
        {group.map((link, i) => (
          <React.Fragment key={i}>
            {i > 0 && <span className="cite-sep">, </span>}
            {link}
          </React.Fragment>
        ))}
      </sup>
    );
    const last = out[out.length - 1];
    const trimmed = typeof last === 'string' ? last.replace(/\s+$/, '') : '';
    const start = trimmed.search(/(?:[A-Za-z0-9)\]]+|[\u4e00-\u9fff]{1,2})[”’》」】)\]]*$/);
    if (start >= 0) {
      const text = last as string;
      if (start > 0) out[out.length - 1] = text.slice(0, start);
      else out.pop();
      out.push(
        <span key={`glue-${key++}`} className="cite-glue">
          {text.slice(start)}
          {sup}
        </span>,
      );
    } else {
      out.push(sup);
    }
    group = [];
  };

  React.Children.toArray(children).forEach((child) => {
    if (React.isValidElement(child) && child.type === CitationLink) group.push(child as LinkElement);
    else {
      flush();
      out.push(child);
    }
  });
  flush();
  return out;
}

const plainLinks = (children: React.ReactNode): React.ReactNode =>
  React.Children.toArray(children).map((child) => {
    if (!React.isValidElement(child) || child.type !== CitationLink) return child;
    const { href, children: text } = child.props as LinkElement['props'];
    return (
      <SourceLink key={child.key} href={href}>
        {text}
      </SourceLink>
    );
  });

/** 链接之间的分隔符:顿号、逗号、分号、间隔号 */
const SEPARATOR_ONLY = /^[\s、，,;；·•|]*$/;

/** 这段内容是否只由来源链接和分隔符组成(每节末尾的来源列表 / 来源行) */
const onlySources = (nodes: React.ReactNode[]): boolean =>
  nodes.length > 0 &&
  nodes.some((node) => React.isValidElement(node) && node.type === CitationLink) &&
  nodes.every((node) =>
    typeof node === 'string'
      ? SEPARATOR_ONLY.test(node)
      : React.isValidElement(node) && node.type === CitationLink
  );

const components: Components = {
  // 正文开头的标题已提升为页头标题;正文里其余的一级标题降为小节标题
  h1: ({ children }) => <h2>{children}</h2>,
  p: ({ children }) => {
    const nodes = nodesOf(children);
    // 「来源:…」行,或整段只有链接的段落 → 小字
    if (/^来源[:：]/.test(textOf(nodes)) || onlySources(nodes)) {
      return <p className="sources">{plainLinks(nodes)}</p>;
    }
    return <p>{foldCitations(nodes)}</p>;
  },
  // 只含链接的列表(每节末尾的来源) → 小字
  ul: ({ children }) => {
    const items = kids(children);
    if (items.every((item) => React.isValidElement(item) && onlySources(nodesOf((item as NodeWithChildren).props.children)))) {
      return (
        <ul className="link-list">
          {items.map((item, i) => (
            <li key={i}>{plainLinks(nodesOf((item as NodeWithChildren).props.children))}</li>
          ))}
        </ul>
      );
    }
    return <ul>{children}</ul>;
  },
  li: ({ children }) => <li>{foldCitations(children)}</li>,
  a: CitationLink,
};

const ArticleDetail: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const [article, setArticle] = useState<Article | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchArticle = async () => {
      if (!slug) {
        setError('Article not found');
        setLoading(false);
        return;
      }

      try {
        setLoading(true);

        const data = await getArticleBySlug(slug);
        if (data) {
          setArticle(data);
        } else {
          setError('Article not found');
        }
      } catch (err) {
        setError('Failed to load article');
        console.error('Error fetching article:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchArticle();
  }, [slug]);

  // 从列表页点进来时还停在列表的滚动位置,文章会从中间开始显示
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [slug]);

  if (loading) {
    return (
      <main className="shell animate-pulse pt-9 pb-24">
        <div className="mb-4 h-4 w-56 rounded bg-line" />
        <div className="mb-4 h-10 w-3/5 rounded bg-line" />
        <div className="mb-2 h-4 w-4/5 rounded bg-line" />
        <div className="mb-10 h-4 w-2/5 rounded bg-line" />
        <div className="mb-8 h-7 w-2/5 rounded bg-line" />
        <div className="space-y-3">
          {[100, 88, 76, 100, 64].map((width, i) => (
            <div key={i} className="h-4 rounded bg-line" style={{ width: `${width}%` }} />
          ))}
        </div>
      </main>
    );
  }

  if (error || !article) {
    return (
      <main className="shell pt-9 pb-24">
        <div className="py-24 text-center">
          <p className="m-0 mb-2 text-2xl font-bold">
            {error === 'Article not found' ? '找不到这篇文章' : '文章加载失败'}
          </p>
          <p className="mb-6 text-muted">
            {error === 'Article not found' ? '文章可能已被清理，或链接有误。' : '请稍后重试。'}
          </p>
          <Link to="/news" className="text-accent no-underline hover:underline">
            ← 返回新闻列表
          </Link>
        </div>
      </main>
    );
  }

  const { title, date, summary, tags } = article.metadata;

  return (
    <main className="shell pt-9 pb-24">
      <article>
        <header>
          <p className="article-meta">
            <time dateTime={date}>{formatDateLong(date)}</time>
            <span>约 {estimateReadingMinutes(article.content)} 分钟读完</span>
          </p>
          <h1 className="article-title">{title}</h1>
          {summary && <p className="article-dek">{summary}</p>}
          {tags && tags.length > 0 && (
            <p className="m-0 mb-2 text-[13px] text-faint">标签：{tags.join(' · ')}</p>
          )}
        </header>

        <div className="article-body">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
            {article.content}
          </ReactMarkdown>
        </div>
      </article>

      <footer className="mt-12 border-t border-line pt-5 text-sm">
        <Link to="/news" className="text-muted no-underline hover:text-accent">
          ← 返回新闻列表
        </Link>
      </footer>
    </main>
  );
};

export default ArticleDetail;
