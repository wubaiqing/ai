import React, { useEffect, useState } from 'react';
import { ArticleListItem } from '../types/article';
import { getArticles } from '../utils/fileReader';
import { formatDateCompact } from '../utils/format';
import ArticleEntry from '../components/ArticleEntry';

const ALL_TAGS = '';

const News: React.FC = () => {
  const [articles, setArticles] = useState<ArticleListItem[]>([]);
  const [filteredArticles, setFilteredArticles] = useState<ArticleListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState(ALL_TAGS);

  useEffect(() => {
    const fetchArticles = async () => {
      try {
        setLoading(true);
        const data = await getArticles();
        setArticles(data);
        setFilteredArticles(data);
      } catch (err) {
        setError('Failed to load articles');
        console.error('Error fetching articles:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchArticles();
  }, []);

  useEffect(() => {
    let filtered = articles;

    // 按关键词过滤(标题/摘要/标签)
    if (searchQuery.trim()) {
      const term = searchQuery.trim().toLowerCase();
      filtered = filtered.filter(article =>
        article.metadata.title?.toLowerCase().includes(term) ||
        article.metadata.summary?.toLowerCase().includes(term) ||
        article.metadata.tags?.some(tag => tag.toLowerCase().includes(term))
      );
    }

    // 按标签过滤
    if (selectedTag) {
      filtered = filtered.filter(article =>
        article.metadata.tags?.includes(selectedTag)
      );
    }

    setFilteredArticles(filtered);
  }, [articles, searchQuery, selectedTag]);

  const formatTitle = (date: string) => {
    return `像素简报 ${formatDateCompact(date)}`;
  };

  const getAllTags = () => {
    const tagSet = new Set<string>();
    articles.forEach(article => {
      article.metadata.tags?.forEach(tag => tagSet.add(tag));
    });
    return Array.from(tagSet).sort();
  };

  const handleSearch = (query: string) => {
    setSearchQuery(query);
  };

  if (loading) {
    return (
      <main className="shell animate-pulse pt-9 pb-24">
        <div className="mb-8 h-10 w-44 rounded bg-line" />
        <div className="mb-10 h-11 rounded bg-line" />
        {[0, 1, 2].map((i) => (
          <div key={`loading-${i}`} className="flex gap-6 border-t border-line py-6">
            <div className="h-16 w-[84px] rounded bg-line" />
            <div className="flex-1">
              <div className="mb-3 h-6 w-2/5 rounded bg-line" />
              <div className="mb-2 h-4 rounded bg-line" />
              <div className="h-4 w-3/4 rounded bg-line" />
            </div>
          </div>
        ))}
      </main>
    );
  }

  if (error) {
    return (
      <main className="shell pt-9 pb-24">
        <div className="py-24 text-center">
          <p className="m-0 mb-6 text-muted">文章加载失败，请稍后重试。</p>
          <button type="button" onClick={() => window.location.reload()} className="text-accent hover:underline">
            重新加载
          </button>
        </div>
      </main>
    );
  }

  const allTags = getAllTags();

  return (
    <main className="shell pt-9 pb-24">
      <header className="mb-8">
        <h1 className="article-title">像素日报</h1>
        <input
          type="search"
          placeholder="搜索关键词、标签…"
          value={searchQuery}
          onChange={(e) => handleSearch(e.target.value)}
          className="w-full border-0 border-b border-line bg-transparent py-2.5 text-base text-ink outline-none placeholder:text-faint focus:border-accent"
        />
      </header>

      {/* 标签过滤 */}
      {allTags.length > 0 && (
        <div className="mb-6 flex flex-wrap gap-2">
          {[ALL_TAGS, ...allTags].map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setSelectedTag(tag)}
              className={`rounded-full border px-3.5 py-1.5 text-sm transition-colors ${
                selectedTag === tag
                  ? 'border-ink bg-ink text-paper'
                  : 'border-line text-muted hover:text-ink'
              }`}
            >
              {tag === ALL_TAGS ? '全部' : tag}
            </button>
          ))}
        </div>
      )}

      {/* 文章列表 */}
      <ol className="m-0 list-none border-b border-line p-0">
        {filteredArticles.map((article) => (
          <ArticleEntry
            key={article.metadata.slug}
            article={article}
            title={formatTitle(article.metadata.date)}
          />
        ))}
      </ol>

      {/* 无结果 */}
      {filteredArticles.length === 0 && (
        <div className="py-12 text-center">
          <p className="m-0 mb-2 text-lg font-semibold">
            {searchQuery || selectedTag ? '未找到文章' : '暂时没有可用的文章'}
          </p>
          {(searchQuery || selectedTag) && (
            <>
              <p className="m-0 mb-4 text-muted">请尝试调整搜索条件或筛选器。</p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedTag(ALL_TAGS);
                }}
                className="text-sm text-muted hover:text-accent"
              >
                清除所有筛选
              </button>
            </>
          )}
        </div>
      )}

      {/* 结果数量 */}
      {filteredArticles.length > 0 && (
        <p className="mt-8 text-center text-sm text-faint">
          显示 {filteredArticles.length} / {articles.length} 篇文章
        </p>
      )}
    </main>
  );
};

export default News;
