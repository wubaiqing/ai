import { Article, ArticleMetadata, ArticleListItem } from '../types/article';
import { normalizeArticleBody, pickArticleTitle } from './markdown';

/**
 * 数据源:后端 fileService 生成的 /outputs/file-list.json
 * (旧方案的 knownFiles 硬编码兜底和目录列表探测已删除)
 */

interface FileListEntry {
  filename: string;
  title: string;
  date: string;
  author?: string;
  summary?: string;
  tags?: string[];
  path: string;
  slug: string;
}

interface FileListResponse {
  lastUpdated: string;
  totalFiles: number;
  files: FileListEntry[];
}

let listCache: { at: number; data: ArticleListItem[] } | null = null;
const CACHE_TTL = 60 * 1000; // 列表页 60 秒内不重复拉取

function toListItem(entry: FileListEntry): ArticleListItem {
  return {
    metadata: {
      title: entry.title,
      date: entry.date,
      author: entry.author || '像素简报',
      summary: entry.summary || '',
      tags: entry.tags || [],
      slug: entry.slug,
    },
    filename: entry.filename,
  };
}

/** 获取全部文章列表(带 60s 内存缓存) */
export async function getArticles(): Promise<ArticleListItem[]> {
  if (listCache && Date.now() - listCache.at < CACHE_TTL) {
    return listCache.data;
  }

  const response = await fetch(`/outputs/file-list.json?_t=${Date.now()}`);
  if (!response.ok) {
    console.warn('file-list.json 加载失败,HTTP', response.status);
    return [];
  }

  const fileList: FileListResponse = await response.json();
  const articles = (fileList.files || []).map(toListItem);
  listCache = { at: Date.now(), data: articles };
  return articles;
}

/** 解码 YAML 双引号标量里的 \U 转义(gray-matter 对 emoji 的序列化形式) */
function decodeYamlEscapes(value: string): string {
  return value.replace(/\\U([0-9a-fA-F]{8})/g, (_, hex) =>
    String.fromCodePoint(parseInt(hex, 16))
  );
}

/** 解析 markdown frontmatter(支持内联 [a,b] 与块状 "- item" 两种 tags 写法) */
function parseFrontmatter(content: string): { metadata: Partial<ArticleMetadata>; body: string } {
  const match = content.match(/^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/);

  if (!match) {
    const titleMatch = content.match(/^#\s+(.+)$/m);
    return {
      metadata: titleMatch ? { title: titleMatch[1].trim() } : {},
      body: content,
    };
  }

  const lines = match[1].split('\n');
  const metadata: Partial<ArticleMetadata> = {};

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const rawValue = line.slice(idx + 1).trim();

    if (key === 'tags') {
      if (rawValue.startsWith('[')) {
        // 内联写法: tags: [AI, 开源]
        const tagsMatch = rawValue.match(/\[([^\]]*)\]/);
        metadata.tags = tagsMatch
          ? tagsMatch[1].split(',').map((t) => t.trim().replace(/^["']|["']$/g, '')).filter(Boolean)
          : [];
      } else if (!rawValue) {
        // 块状写法: tags:\n  - AI\n  - 开源
        const items: string[] = [];
        while (i + 1 < lines.length && /^\s+-\s+/.test(lines[i + 1])) {
          items.push(lines[++i].replace(/^\s+-\s+/, '').trim().replace(/^["']|["']$/g, ''));
        }
        metadata.tags = items;
      }
    } else if (key === 'title' || key === 'date' || key === 'author' || key === 'summary') {
      if (/^[>|][+-]?$/.test(rawValue)) {
        // 块标量(summary >- 折叠 / | 保留换行)
        const collected: string[] = [];
        while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) {
          collected.push(lines[++i].trim());
        }
        (metadata as Record<string, unknown>)[key] = collected.join(rawValue.startsWith('|') ? '\n' : ' ');
      } else {
        const value = rawValue.replace(/^["']|["']$/g, '');
        (metadata as Record<string, unknown>)[key] = decodeYamlEscapes(value);
      }
    }
  }

  return { metadata, body: match[2].trim() };
}

/** 按 slug 获取单篇文章 */
export async function getArticleBySlug(slug: string): Promise<Article | null> {
  try {
    const response = await fetch(`/outputs/${encodeURIComponent(slug)}.md?_t=${Date.now()}`);
    if (!response.ok) return null;

    const raw = await response.text();
    const { metadata, body } = parseFrontmatter(raw);

    const dateFromSlug = slug.match(/(\d{4}-\d{2}-\d{2})/)?.[1] || '';
    // 旧报告没有摘要:把标题后的导语段拿到页头
    const { headline, lead, content } = normalizeArticleBody(body, { takeLead: !metadata.summary });

    return {
      metadata: {
        title: pickArticleTitle(headline, metadata.title, dateFromSlug),
        date: metadata.date || dateFromSlug,
        author: metadata.author || '像素简报',
        summary: metadata.summary || lead || '',
        tags: metadata.tags || [],
        slug,
      },
      content,
      filename: `${slug}.md`,
    };
  } catch (error) {
    console.error(`获取文章失败 ${slug}:`, error);
    return null;
  }
}

/** 搜索文章(纯客户端过滤,基于同一缓存列表) */
export async function searchArticles(query: string): Promise<ArticleListItem[]> {
  const all = await getArticles();
  const term = query.trim().toLowerCase();
  if (!term) return all;

  return all.filter((article) =>
    article.metadata.title?.toLowerCase().includes(term) ||
    article.metadata.summary?.toLowerCase().includes(term) ||
    article.metadata.tags?.some((tag) => tag.toLowerCase().includes(term))
  );
}
