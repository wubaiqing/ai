import React from 'react';

interface PixelDailyLogoProps {
  className?: string;
  /** 固定高度(px),仅在 responsive 为 false 时生效 */
  size?: number;
  /** 默认 true:高度随断点 28px → 32px */
  responsive?: boolean;
}

const PixelDailyLogo: React.FC<PixelDailyLogoProps> = ({ className = '', size = 32, responsive = true }) => {
  return (
    <img
      src="/logo.png"
      alt="像素简报"
      className={`w-auto object-contain ${responsive ? 'h-7 sm:h-8' : ''} ${className}`}
      style={responsive ? undefined : { height: size }}
    />
  );
};

export default PixelDailyLogo;
