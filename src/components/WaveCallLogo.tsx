interface WaveCallLogoProps {
  size?: number;
}

export function WaveCallLogo({ size = 34 }: WaveCallLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id="wavecall-mark" x1="4" y1="4" x2="60" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0095F6" />
          <stop offset="55%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#EC4899" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="56" height="56" rx="18" fill="url(#wavecall-mark)" />
      <rect x="14" y="21" width="24" height="22" rx="6" fill="#FFFFFF" />
      <path
        d="M40 27.5L49.5 22.2C50.8 21.5 52.5 22.4 52.5 24V40C52.5 41.6 50.8 42.5 49.5 41.8L40 36.5V27.5Z"
        fill="#FFFFFF"
      />
      <circle cx="26" cy="32" r="4" fill="#0095F6" />
    </svg>
  );
}
