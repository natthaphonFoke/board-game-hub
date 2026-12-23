import React from 'react';
import { CARD_TYPE_MAP } from '../constants/cards';

export function CarriageSvg({ colorId, className = 'w-7 h-5' }) {
  const isWild = colorId === 'wild';
  if (isWild) {
    return (
      <svg viewBox="0 0 40 24" className={className} aria-hidden="true">
        <defs>
          <linearGradient id="locoGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#ef4444" />
            <stop offset="25%" stopColor="#f59e0b" />
            <stop offset="50%" stopColor="#22c55e" />
            <stop offset="75%" stopColor="#3b82f6" />
            <stop offset="100%" stopColor="#d946ef" />
          </linearGradient>
        </defs>
        <rect x="7" y="9" width="23" height="9" rx="2" fill="url(#locoGrad)" stroke="#fef08a" strokeWidth="1.2" />
        <rect x="22" y="4" width="10" height="10" rx="1.5" fill="#fef08a" stroke="#78350f" strokeWidth="1" />
        <rect x="10" y="4" width="4" height="6" rx="1" fill="#fde68a" />
        <polygon points="7,12 2,18 7,18" fill="#fde68a" />
        <circle cx="13" cy="19.5" r="2.7" fill="#1c1917" stroke="#fef08a" strokeWidth="1.1" />
        <circle cx="21" cy="19.5" r="2.7" fill="#1c1917" stroke="#fef08a" strokeWidth="1.1" />
        <circle cx="29" cy="19" r="3.2" fill="#1c1917" stroke="#fef08a" strokeWidth="1.1" />
      </svg>
    );
  }

  const info = CARD_TYPE_MAP[colorId] || CARD_TYPE_MAP.red;
  const strokeColor = colorId === 'white' ? '#57534e' : 'rgba(255,255,255,0.75)';
  const wheelFill = '#1c1917';

  return (
    <svg viewBox="0 0 40 24" className={className} aria-hidden="true">
      <rect x="4" y="6" width="32" height="12" rx="2.5" fill={info.fill} stroke={strokeColor} strokeWidth="1.4" />
      {/* Subtle car silhouette accents */}
      {colorId === 'blue' && (
        <>
          <rect x="8" y="9" width="5" height="4" rx="0.8" fill="#dbeafe" />
          <rect x="17" y="9" width="5" height="4" rx="0.8" fill="#dbeafe" />
          <rect x="26" y="9" width="5" height="4" rx="0.8" fill="#dbeafe" />
        </>
      )}
      {colorId === 'orange' && (
        <rect x="6" y="8" width="28" height="8" rx="4" fill="#fb923c" fillOpacity="0.45" stroke="#fff7ed" strokeWidth="0.9" />
      )}
      {colorId === 'green' && (
        <rect x="14" y="3" width="12" height="4" rx="1" fill={info.fill} stroke={strokeColor} strokeWidth="1.1" />
      )}
      {colorId === 'red' && (
        <polygon points="8,6 13,3 27,3 32,6" fill="#450a0a" />
      )}
      {colorId === 'black' && (
        <polygon points="8,18 14,13 26,13 32,18" fill="#52525b" />
      )}
      {colorId === 'yellow' && (
        <rect x="16" y="8" width="8" height="8" rx="0.8" fill="#fef08a" fillOpacity="0.55" stroke="#713f12" strokeWidth="0.8" />
      )}
      {colorId === 'white' && (
        <line x1="20" y1="6.5" x2="20" y2="17.5" stroke="#9ca3af" strokeWidth="1.2" />
      )}
      {colorId === 'pink' && (
        <>
          <line x1="12" y1="7" x2="12" y2="17" stroke="#fbcfe8" strokeWidth="1" />
          <line x1="28" y1="7" x2="28" y2="17" stroke="#fbcfe8" strokeWidth="1" />
        </>
      )}
      <circle cx="11" cy="19.5" r="2.6" fill={wheelFill} stroke="#d6d3d1" strokeWidth="1" />
      <circle cx="29" cy="19.5" r="2.6" fill={wheelFill} stroke="#d6d3d1" strokeWidth="1" />
    </svg>
  );
}

export function TrainCardMini({ colorId, count, selected = false, disabled = false, onClick, compact = false }) {
  const info = CARD_TYPE_MAP[colorId];
  if (!info) return null;
  const isWild = colorId === 'wild';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={`${info.labelTh} (${info.carType})`}
      style={{
        background: isWild ? info.fill : `linear-gradient(160deg, ${info.fill} 0%, ${info.dark} 100%)`,
        borderColor: selected ? '#fde047' : info.border,
        color: info.text,
      }}
      className={[
        'relative flex flex-col items-center justify-between rounded-xl border-2 select-none transition-all duration-150',
        compact ? 'w-14 h-20 px-1 py-1.5' : 'w-[68px] h-[94px] px-1.5 py-2',
        selected ? 'ring-2 ring-amber-300 -translate-y-1.5 shadow-lg shadow-amber-500/30' : 'shadow-md shadow-black/40',
        disabled ? 'opacity-40 cursor-not-allowed grayscale-[30%]' : onClick ? 'hover:-translate-y-1 cursor-pointer' : '',
      ].join(' ')}
    >
      <div className="w-full flex items-center justify-between text-[11px] font-extrabold leading-none">
        <span className="drop-shadow-sm">{info.symbol}</span>
        {count !== undefined && (
          <span
            className={[
              'px-1.5 py-0.5 rounded-full text-[11px] font-black leading-none shadow',
              colorId === 'white' || colorId === 'yellow'
                ? 'bg-stone-900 text-amber-200'
                : 'bg-black/65 text-white',
            ].join(' ')}
          >
            x{count}
          </span>
        )}
      </div>

      <CarriageSvg colorId={colorId} className={compact ? 'w-9 h-6' : 'w-11 h-7'} />

      <div className="w-full text-center leading-tight">
        <div className="text-[10px] font-extrabold tracking-tight truncate drop-shadow-sm">
          {info.labelTh}
        </div>
        {!compact && (
          <div className="text-[8.5px] opacity-85 truncate font-medium">
            {info.carType}
          </div>
        )}
      </div>
    </button>
  );
}
