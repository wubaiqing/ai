import { Link } from 'react-router-dom';
import PixelDailyLogo from './PixelDailyLogo';

export default function Navigation() {
  return (
    <nav className="sticky top-0 z-50 bg-paper">
      <div className="shell flex h-14 items-center justify-between">
        <Link to="/" className="flex items-center gap-2 text-[17px] font-semibold text-ink no-underline">
          <PixelDailyLogo size={26} responsive={false} />
          <span>像素简报</span>
        </Link>
        <div className="flex gap-5 text-sm">
          <Link to="/" className="text-muted no-underline hover:text-ink">首页</Link>
          <Link to="/news" className="text-muted no-underline hover:text-ink">新闻</Link>
        </div>
      </div>
    </nav>
  );
}
