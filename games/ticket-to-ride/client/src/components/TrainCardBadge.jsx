import React from 'react';
import { CARD_TYPE_MAP } from '../constants/cards';

export function TrainCardThumb({ colorId, count, selected = false, disabled = false, onClick, size = 'md' }) {
  const info = CARD_TYPE_MAP[colorId];
  if (!info) return null;

  const sizeClass =
    size === 'sm'
      ? 'w-[76px] h-[56px]'
      : size === 'lg'
      ? 'w-[116px] h-[86px]'
      : 'w-[96px] h-[72px]';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={`${info.labelTh} (${info.carType})`}
      className={[
        'group relative rounded-lg select-none transition-all duration-150 shrink-0',
        sizeClass,
        selected
          ? 'ring-2 ring-amber-300 -translate-y-1 shadow-xl shadow-amber-500/30'
          : 'shadow-md shadow-black/55',
        disabled
          ? 'opacity-40 cursor-not-allowed grayscale-[40%]'
          : onClick
          ? 'hover:-translate-y-1.5 hover:ring-2 hover:ring-amber-300/90 cursor-pointer'
          : 'hover:-translate-y-1',
      ].join(' ')}
    >
      {/* Subtle stacked card edge effect when holding > 1 */}
      {count > 1 && (
        <span className="pointer-events-none absolute -bottom-1 left-1 right-1 h-2 rounded-b-lg bg-[#d9c7a3]/80 border border-stone-800/70 -z-10" />
      )}
      {count > 2 && (
        <span className="pointer-events-none absolute -bottom-2 left-2 right-2 h-2 rounded-b-lg bg-[#bda984]/75 border border-stone-800/70 -z-20" />
      )}

      <img
        src={info.image}
        alt={info.labelTh}
        draggable={false}
        className="w-full h-full object-cover rounded-lg block"
      />

      {count !== undefined && (
        <span className="absolute -top-2 -right-2 min-w-[24px] h-[22px] px-1.5 rounded-full bg-[#1a120b] border-2 border-amber-300 text-amber-100 text-[11px] font-black leading-none flex items-center justify-center shadow-lg">
          ×{count}
        </span>
      )}
    </button>
  );
}
