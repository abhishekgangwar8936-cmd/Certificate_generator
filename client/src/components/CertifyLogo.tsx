import React from 'react';

interface CertifyLogoProps {
  size?: 'sm' | 'md';
  dark?: boolean;
}

export const CertifyLogo: React.FC<CertifyLogoProps> = ({ size = 'sm', dark = false }) => {
  const iconBox = size === 'md' ? 'h-9 w-9 rounded-xl' : 'h-8 w-8 rounded-xl';
  const svgSize = size === 'md' ? 'h-5 w-5' : 'h-4 w-4';

  return (
    <span className="inline-flex items-center gap-2.5">
      <span
        className={`inline-flex items-center justify-center ${iconBox} bg-gradient-to-br from-[#1A73E8] via-[#4F46E5] to-[#9333EA] text-white shadow-sm`}
      >
        <svg viewBox="0 0 24 24" fill="currentColor" className={svgSize} aria-hidden="true">
          <path d="M12 2L14.3 8.2L20.5 10.5L14.3 12.8L12 19L9.7 12.8L3.5 10.5L9.7 8.2L12 2Z" />
          <circle cx="19" cy="19" r="1.75" opacity="0.85" />
        </svg>
      </span>
      <span
        className={`font-semibold tracking-tight ${
          size === 'md' ? 'text-lg' : 'text-base'
        } ${dark ? 'text-white' : 'text-[#1F1F1F]'}`}
      >
        Certify
      </span>
    </span>
  );
};
