import React from 'react';

interface BooklyLogoProps {
  variant?: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg' | 'hero';
  showCrown?: boolean;
}

export const BooklyLogo: React.FC<BooklyLogoProps> = ({
  variant = 'dark',
  size = 'md',
  showCrown = true,
}) => {
  const iconSizes = {
    sm: 'w-7 h-7',
    md: 'w-9 h-9',
    lg: 'w-11 h-11',
    hero: 'w-16 h-16 sm:w-20 sm:h-20',
  };

  const textSizes = {
    sm: 'text-lg',
    md: 'text-xl',
    lg: 'text-2xl',
    hero: 'text-5xl sm:text-6xl lg:text-7xl',
  };

  const baseColor = variant === 'light' ? 'text-white' : 'text-[#120D1F]';

  return (
    <span className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <svg
        viewBox="0 0 64 64"
        fill="none"
        className={iconSizes[size]}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="bk-grad" x1="10" y1="10" x2="54" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#A78BFA" />
            <stop offset="55%" stopColor="#7C3AED" />
            <stop offset="100%" stopColor="#5B21B6" />
          </linearGradient>
          <linearGradient id="bk-crown" x1="20" y1="4" x2="44" y2="18" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDE68A" />
            <stop offset="100%" stopColor="#F59E0B" />
          </linearGradient>
        </defs>
        {showCrown && (
          <path d="M22 17 L25 7 L32 13 L39 7 L42 17 Z" fill="url(#bk-crown)" />
        )}
        <path
          d="M16 19 H35 C44 19 50 24 50 31.5 C50 36 47.5 39.5 43.2 41 C48.8 42.5 52 46.8 52 52.2 C52 59.5 45.8 63 36 63 H16 C14 63 12.5 61.5 12.5 59.5 V22.5 C12.5 20.5 14 19 16 19 Z M23 27.5 V37 H33.5 C37.8 37 40 35.2 40 32.2 C40 29.3 37.8 27.5 33.5 27.5 H23 Z M23 44.5 V54.5 H35 C39.5 54.5 42 52.6 42 49.5 C42 46.4 39.5 44.5 35 44.5 H23 Z"
          fill="url(#bk-grad)"
        />
      </svg>
      <span className={`font-display font-extrabold tracking-tight leading-none ${textSizes[size]} ${baseColor}`}>
        Book<span className="text-[#7C3AED]">ly</span>
      </span>
    </span>
  );
};
