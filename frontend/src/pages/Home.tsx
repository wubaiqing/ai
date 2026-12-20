import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArticleListItem } from '../types/article';
import { getArticles } from '../utils/fileReader';
import { formatDateCompact } from '../utils/format';
import ArticleEntry from '../components/ArticleEntry';

const Home: React.FC = () => {
  const [articles, setArticles] = useState<ArticleListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchArticles = async () => {
      try {
        setLoading(true);
        const data = await getArticles();
        // 只显示最新的10篇文章
        setArticles(data.slice(0, 10));
      } catch (err) {
        setError('Failed to load articles');
        console.error('Error fetching articles:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchArticles();
  }, []);

  if (loading) {
    return (
      <main className="shell animate-pulse pt-9 pb-24">
        <div className="mb-10 h-10 w-44 rounded bg-line" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-6 border-t border-line py-6">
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

  return (
    <main className="shell pt-9 pb-24">
      <header className="mb-10">
        <h1 className="article-title">像素简报</h1>
        <p className="article-dek">像素看AI，洞见新未来。</p>
      </header>

      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="m-0 text-base font-semibold">最新文章</h2>
        <Link to="/news" className="text-sm text-muted no-underline hover:text-accent">
          查看全部 →
        </Link>
      </div>

      <ol className="m-0 list-none border-b border-line p-0">
        {articles.map((article) => (
          <ArticleEntry
            key={article.metadata.slug}
            article={article}
            title={`AI 简报 ${formatDateCompact(article.metadata.date)}`}
          />
        ))}
      </ol>

      {articles.length === 0 && <p className="py-8 text-center text-muted">暂无文章</p>}
    </main>
  );
};

export default Home;
