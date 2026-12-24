import React from 'react';
import { resolveCountryGuide } from '../../utils/countryGuide';

interface Props {
  country: string;
  city?: string;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Windows(Chrome/Electron)에서 이모지 국기가 영문 2글자(JP, KR)로 깨지는 문제를
 * 완전히 해결하는 100% 오프라인 인라인 SVG 컬러 국기 컴포넌트
 */
export const CountryFlag: React.FC<Props> = ({ country, city, size = 'md' }) => {
  const guide = resolveCountryGuide(country, city);
  const dim =
    size === 'sm'
      ? 'w-5 h-3.5'
      : size === 'lg'
        ? 'w-9 h-6'
        : 'w-6 h-4';

  const renderSvg = () => {
    switch (guide.iso2) {
      case 'JP':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="20" fill="#ffffff" />
            <circle cx="15" cy="10" r="6" fill="#bc002d" />
          </svg>
        );
      case 'KR':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="20" fill="#ffffff" />
            <circle cx="15" cy="10" r="5" fill="#cd2e3a" />
            <path d="M10 10a5 5 0 0 0 10 0a2.5 2.5 0 0 1-5 0a2.5 2.5 0 0 0-5 0z" fill="#0047a0" />
            <g stroke="#111827" strokeWidth="1.1">
              <line x1="4.5" y1="4.5" x2="7.5" y2="2.5" />
              <line x1="5.5" y1="6" x2="8.5" y2="4" />
              <line x1="22.5" y1="2.5" x2="25.5" y2="4.5" />
              <line x1="21.5" y1="4" x2="24.5" y2="6" />
              <line x1="4.5" y1="15.5" x2="7.5" y2="17.5" />
              <line x1="22.5" y1="17.5" x2="25.5" y2="15.5" />
            </g>
          </svg>
        );
      case 'US':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="20" fill="#b22234" />
            <g fill="#ffffff">
              <rect y="2.8" width="30" height="2.2" />
              <rect y="7.2" width="30" height="2.2" />
              <rect y="11.6" width="30" height="2.2" />
              <rect y="16" width="30" height="2.2" />
            </g>
            <rect width="13" height="10.8" fill="#3c3b6e" />
            <g fill="#ffffff">
              <circle cx="3" cy="3" r="0.8" />
              <circle cx="6.5" cy="3" r="0.8" />
              <circle cx="10" cy="3" r="0.8" />
              <circle cx="4.8" cy="5.5" r="0.8" />
              <circle cx="8.3" cy="5.5" r="0.8" />
              <circle cx="3" cy="8" r="0.8" />
              <circle cx="6.5" cy="8" r="0.8" />
              <circle cx="10" cy="8" r="0.8" />
            </g>
          </svg>
        );
      case 'CN':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="20" fill="#de2910" />
            <circle cx="6.5" cy="6" r="2.6" fill="#ffde00" />
            <circle cx="11.5" cy="3" r="0.8" fill="#ffde00" />
            <circle cx="13" cy="5.5" r="0.8" fill="#ffde00" />
            <circle cx="12.5" cy="8.5" r="0.8" fill="#ffde00" />
            <circle cx="10.5" cy="10.5" r="0.8" fill="#ffde00" />
          </svg>
        );
      case 'DE':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="6.67" fill="#111827" />
            <rect y="6.67" width="30" height="6.67" fill="#dd0000" />
            <rect y="13.34" width="30" height="6.67" fill="#ffce00" />
          </svg>
        );
      case 'FR':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="10" height="20" fill="#002395" />
            <rect x="10" width="10" height="20" fill="#ffffff" />
            <rect x="20" width="10" height="20" fill="#ed2939" />
          </svg>
        );
      case 'GB':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="20" fill="#012169" />
            <path d="M0 0 L30 20 M30 0 L0 20" stroke="#ffffff" strokeWidth="4" />
            <path d="M0 0 L30 20 M30 0 L0 20" stroke="#c8102e" strokeWidth="1.8" />
            <path d="M15 0 V20 M0 10 H30" stroke="#ffffff" strokeWidth="5.5" />
            <path d="M15 0 V20 M0 10 H30" stroke="#c8102e" strokeWidth="3.2" />
          </svg>
        );
      case 'SG':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="10" fill="#ef3340" />
            <rect y="10" width="30" height="10" fill="#ffffff" />
            <circle cx="8" cy="5" r="3.2" fill="#ffffff" />
            <circle cx="9.2" cy="5" r="2.7" fill="#ef3340" />
          </svg>
        );
      case 'VN':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="20" fill="#da251d" />
            <polygon points="15,4.2 16.5,8.8 21.3,8.8 17.4,11.6 18.9,16.2 15,13.4 11.1,16.2 12.6,11.6 8.7,8.8 13.5,8.8" fill="#ffff00" />
          </svg>
        );
      case 'TH':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="3.3" fill="#a51931" />
            <rect y="3.3" width="30" height="3.3" fill="#ffffff" />
            <rect y="6.6" width="30" height="6.8" fill="#2d2a4a" />
            <rect y="13.4" width="30" height="3.3" fill="#ffffff" />
            <rect y="16.7" width="30" height="3.3" fill="#a51931" />
          </svg>
        );
      case 'TW':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="20" fill="#fe0000" />
            <rect width="15" height="10" fill="#000095" />
            <circle cx="7.5" cy="5" r="2.8" fill="#ffffff" />
          </svg>
        );
      case 'HK':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="20" fill="#de2910" />
            <circle cx="15" cy="10" r="4.2" fill="#ffffff" />
          </svg>
        );
      case 'AU':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="20" fill="#012169" />
            <rect width="13" height="9" fill="#012169" />
            <path d="M6.5 0 V9 M0 4.5 H13" stroke="#ffffff" strokeWidth="2.4" />
            <path d="M6.5 0 V9 M0 4.5 H13" stroke="#c8102e" strokeWidth="1.2" />
            <circle cx="22" cy="6" r="1.2" fill="#ffffff" />
            <circle cx="25" cy="10" r="1.1" fill="#ffffff" />
            <circle cx="20" cy="12" r="1.1" fill="#ffffff" />
            <circle cx="22.5" cy="15.5" r="1.2" fill="#ffffff" />
          </svg>
        );
      case 'AE':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect x="7" width="23" height="6.67" fill="#00732f" />
            <rect x="7" y="6.67" width="23" height="6.67" fill="#ffffff" />
            <rect x="7" y="13.34" width="23" height="6.67" fill="#111827" />
            <rect width="7" height="20" fill="#ff0000" />
          </svg>
        );
      case 'IN':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="6.67" fill="#ff9933" />
            <rect y="6.67" width="30" height="6.67" fill="#ffffff" />
            <rect y="13.34" width="30" height="6.67" fill="#138808" />
            <circle cx="15" cy="10" r="2.2" fill="none" stroke="#000080" strokeWidth="0.9" />
          </svg>
        );
      case 'NL':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="6.67" fill="#ae1c28" />
            <rect y="6.67" width="30" height="6.67" fill="#ffffff" />
            <rect y="13.34" width="30" height="6.67" fill="#21468b" />
          </svg>
        );
      case 'NO':
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="20" fill="#ba0c2f" />
            <rect x="8" width="5" height="20" fill="#ffffff" />
            <rect y="7.5" width="30" height="5" fill="#ffffff" />
            <rect x="9.25" width="2.5" height="20" fill="#00205b" />
            <rect y="8.75" width="30" height="2.5" fill="#00205b" />
          </svg>
        );
      default:
        return (
          <svg viewBox="0 0 30 20" className="w-full h-full">
            <rect width="30" height="20" fill="#1d4ed8" />
            <circle cx="15" cy="10" r="6" fill="none" stroke="#ffffff" strokeWidth="1.4" />
            <path d="M9 10 H21 M15 4 V16" stroke="#ffffff" strokeWidth="1.1" />
          </svg>
        );
    }
  };

  return (
    <span
      className={`inline-flex shrink-0 overflow-hidden rounded-[3px] border border-slate-300/90 shadow-2xs align-middle ${dim}`}
      title={guide.nameKr}
    >
      {renderSvg()}
    </span>
  );
};
