/**
 * Card & Asset Renderer with Auto-Asset Fallback:
 * Loads real optimized `.webp` artwork from `./assets/cards/{assetId}.webp`
 * (falling back to `.png` and then a rich inline SVG illustration if absent).
 */

const CARD_META_FALLBACK = {
  apple: { emoji: '🍎', bg: '#26466d', accent: '#c0392b', nameTh: 'แอปเปิล', name: 'Apples' },
  cheese: { emoji: '🧀', bg: '#26466d', accent: '#f1c40f', nameTh: 'ชีส', name: 'Cheese' },
  bread: { emoji: '🍞', bg: '#26466d', accent: '#d35400', nameTh: 'ขนมปัง', name: 'Bread' },
  chicken: { emoji: '🐔', bg: '#26466d', accent: '#2980b9', nameTh: 'ไก่', name: 'Chickens' },
  pepper: { emoji: '🌶️', bg: '#5a1616', accent: '#b91c1c', nameTh: 'พริกไทย', name: 'Pepper' },
  mead: { emoji: '🍺', bg: '#5a1616', accent: '#d97706', nameTh: 'เหล้าน้ำผึ้ง', name: 'Mead' },
  silk: { emoji: '🧣', bg: '#5a1616', accent: '#9333ea', nameTh: 'ผ้าไหม', name: 'Silk' },
  crossbow: { emoji: '🏹', bg: '#5a1616', accent: '#64748b', nameTh: 'หน้าไม้', name: 'Crossbows' },
  green_apple: { emoji: '🍏', bg: '#5c1818', accent: '#22c55e', nameTh: 'แอปเปิลเขียว', name: 'Green Apples' },
  golden_apple: { emoji: '✨', bg: '#5c1818', accent: '#facc15', nameTh: 'แอปเปิลทอง', name: 'Golden Apples' },
  gouda_cheese: { emoji: '🧀', bg: '#5c1818', accent: '#ef4444', nameTh: 'เกาดาชีส', name: 'Gouda Cheese' },
  bleu_cheese: { emoji: '🧀', bg: '#5c1818', accent: '#60a5fa', nameTh: 'บลูชีส', name: 'Bleu Cheese' },
  rye_bread: { emoji: '🥖', bg: '#5c1818', accent: '#b45309', nameTh: 'ขนมปังไรย์', name: 'Rye Bread' },
  pumpernickel_bread: { emoji: '🍞', bg: '#5c1818', accent: '#78350f', nameTh: 'ขนมปังพัมเพอร์นิคเคล', name: 'Pumpernickel' },
  royal_rooster: { emoji: '👑', bg: '#5c1818', accent: '#f59e0b', nameTh: 'ไก่หลวง', name: 'Royal Rooster' },
  bm_pepper_high: { emoji: '🕶️', bg: '#111116', accent: '#d4af37', nameTh: 'ตลาดมืด: พริกไทย', name: 'Black Market' },
  bm_pepper_low: { emoji: '🕶️', bg: '#111116', accent: '#d4af37', nameTh: 'ตลาดมืด: พริกไทย', name: 'Black Market' },
  bm_mead_high: { emoji: '🕶️', bg: '#111116', accent: '#d4af37', nameTh: 'ตลาดมืด: เหล้าน้ำผึ้ง', name: 'Black Market' },
  bm_mead_low: { emoji: '🕶️', bg: '#111116', accent: '#d4af37', nameTh: 'ตลาดมืด: เหล้าน้ำผึ้ง', name: 'Black Market' },
  bm_silk_high: { emoji: '🕶️', bg: '#111116', accent: '#d4af37', nameTh: 'ตลาดมืด: ผ้าไหม', name: 'Black Market' },
  bm_silk_low: { emoji: '🕶️', bg: '#111116', accent: '#d4af37', nameTh: 'ตลาดมืด: ผ้าไหม', name: 'Black Market' },
};

export function getCardAssetBase(cardId) {
  if (cardId.startsWith('bm_pepper')) return 'bm_pepper';
  if (cardId.startsWith('bm_mead')) return 'bm_mead';
  if (cardId.startsWith('bm_silk')) return 'bm_silk';
  return cardId;
}

export function getCardImageUrl(cardId) {
  return `./assets/cards/${getCardAssetBase(cardId)}.webp`;
}

export function getBagImageUrl(color) {
  const safe = ['red', 'blue', 'green', 'yellow', 'purple', 'black'].includes(color) ? color : 'red';
  return `./assets/ui/bag_${safe}.webp`;
}

export function getColorLabelTh(color) {
  const map = {
    red: 'แดง',
    blue: 'น้ำเงิน',
    green: 'เขียว',
    yellow: 'เหลือง',
    purple: 'ม่วง',
    black: 'ดำ',
  };
  return map[color] || color;
}

export function getGoodEmoji(goodId) {
  return CARD_META_FALLBACK[goodId]?.emoji || '📦';
}

export function getGoodNameTh(goodId) {
  return CARD_META_FALLBACK[goodId]?.nameTh || goodId;
}

function buildInlineSvgFallback(card) {
  const meta = CARD_META_FALLBACK[card.id] || { emoji: '📦', bg: '#2b2016', accent: '#d4af37' };
  const isRoyal = Boolean(card.isRoyal);
  const isBM = card.id.startsWith('bm_');
  return `
    <div class="card-svg-fallback" style="background: radial-gradient(circle at 50% 35%, ${meta.accent}55, ${meta.bg});">
      <svg viewBox="0 0 100 130" width="100%" height="100%">
        <rect x="6" y="6" width="88" height="118" rx="8" fill="none" stroke="${isRoyal || isBM ? '#f4d26a' : '#e2d2b0'}" stroke-width="2" stroke-opacity="0.7" />
        ${isRoyal ? '<text x="50" y="24" text-anchor="middle" font-size="16">👑</text>' : ''}
        <text x="50" y="72" text-anchor="middle" font-size="40">${meta.emoji}</text>
      </svg>
    </div>
  `;
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Create a DOM element representing a Sheriff of Nottingham card.
 * @param {object} card - Card object from server state
 * @param {object} opts - { size: 'sm'|'md'|'lg', selectable, selected, draggable, extraClass, onClick }
 */
export function createCardElement(card, opts = {}) {
  const {
    size = 'md',
    selectable = false,
    selected = false,
    draggable = false,
    extraClass = '',
    onClick = null,
  } = opts;

  const isBM = card.id && card.id.startsWith('bm_');
  const category = isBM ? 'black_market' : card.isRoyal ? 'royal' : card.isContraband ? 'contraband' : 'legal';
  const meta = CARD_META_FALLBACK[card.id] || {};
  const nameTh = card.nameTh || meta.nameTh || card.id;
  const nameEn = card.name || meta.name || '';

  const el = document.createElement('div');
  el.className = `game-card cat-${category} size-${size}${selectable ? ' selectable' : ''}${selected ? ' selected' : ''}${extraClass ? ` ${extraClass}` : ''}`;
  if (card.uid) el.dataset.uid = card.uid;
  el.dataset.cardId = card.id;
  if (draggable) el.draggable = true;

  // Value coin & penalty shield top-left
  const badgesHtml = `
    <div class="card-badges-tl">
      <span class="badge-coin" title="มูลค่า ${card.value} Gold">${card.value}</span>
      ${card.penalty !== undefined ? `<span class="badge-penalty" title="ค่าปรับ ${card.penalty} Gold">-${card.penalty}</span>` : ''}
    </div>
    ${card.isRoyal && card.legalEquivalentCount ? `<span class="badge-royal-mult" title="นับเท่ากับ ${getGoodNameTh(card.legalEquivalentType)} ×${card.legalEquivalentCount}">👑×${card.legalEquivalentCount}</span>` : ''}
    ${selected ? '<span class="badge-selected-check">✓</span>' : ''}
  `;

  const assetBase = getCardAssetBase(card.id);
  const webpSrc = `./assets/cards/${assetBase}.webp`;
  const pngSrc = `./assets/cards/${assetBase}.png`;

  el.innerHTML = `
    <img class="card-art-img" src="${webpSrc}" alt="${escapeHtml(nameTh)}" loading="lazy" />
    ${badgesHtml}
    <div class="card-label-bottom">
      <span class="card-name-th">${escapeHtml(nameTh)}</span>
      ${nameEn ? `<span class="card-name-en">${escapeHtml(nameEn)}</span>` : ''}
    </div>
  `;

  // Auto-Asset Fallback: .webp -> .png -> Inline SVG (never shows broken image!)
  const img = el.querySelector('.card-art-img');
  img.addEventListener('error', () => {
    if (!img.dataset.triedPng) {
      img.dataset.triedPng = '1';
      img.src = pngSrc;
    } else {
      img.outerHTML = buildInlineSvgFallback(card);
    }
  });

  if (onClick) {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick(card, el);
    });
  }

  return el;
}

export function createCardBackElement(size = 'sm') {
  const el = document.createElement('div');
  el.className = `game-card size-${size}`;
  el.innerHTML = `<img class="card-art-img" src="./assets/cards/card_back.webp" alt="Card Back" />`;
  return el;
}
