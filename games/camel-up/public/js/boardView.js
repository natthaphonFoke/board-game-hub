'use strict';

/**
 * Interactive 16-space Camel Up 2nd Edition Board Renderer
 * Maps camels, spectator tiles, 3D pyramid, 5 dice tents,
 * 5 angled Leg Betting Ticket slots, and 2 Finish Card drop slots
 * precisely onto board_bg.webp (with automatic SVG/CSS fallback).
 */

const SPACE_COORDS = {
  1: { x: 56.5, y: 17.5 },
  2: { x: 67.0, y: 17.5 },
  3: { x: 77.8, y: 25.0 },
  4: { x: 84.3, y: 41.0 },
  5: { x: 84.3, y: 60.5 },
  6: { x: 78.0, y: 77.5 },
  7: { x: 67.0, y: 84.8 },
  8: { x: 55.8, y: 84.8 },
  9: { x: 44.2, y: 84.8 },
  10: { x: 33.0, y: 84.8 },
  11: { x: 22.2, y: 77.5 },
  12: { x: 15.5, y: 60.5 },
  13: { x: 15.5, y: 41.0 },
  14: { x: 22.2, y: 25.0 },
  15: { x: 33.0, y: 17.5 },
  16: { x: 43.5, y: 17.5 },
  // Crossed finish line (>= 17) & crazy backward (<= 0)
  17: { x: 50.0, y: 12.0 },
  0: { x: 50.0, y: 24.0 },
};

// Exact pixel-measured positions & rotation angles of the 5 colored slots on board_bg.webp
const TICKET_SLOT_COORDS = {
  blue: { x: 82.9, y: 10.3, angle: 39 },
  yellow: { x: 86.6, y: 16.0, angle: 47 },
  green: { x: 89.8, y: 22.6, angle: 55 },
  red: { x: 92.2, y: 30.1, angle: 64 },
  purple: { x: 93.8, y: 38.3, angle: 74 },
};

const DICE_TENT_COORDS = [
  { x: 29.8, y: 70.0 },
  { x: 35.5, y: 71.2 },
  { x: 41.2, y: 71.5 },
  { x: 46.8, y: 71.5 },
  { x: 52.4, y: 70.8 },
];

const CAMEL_META = {
  blue: { nameTh: 'น้ำเงิน', color: '#2563EB', border: '#1D4ED8', text: '#FFFFFF', symbol: '◆', crazy: false },
  yellow: { nameTh: 'เหลือง', color: '#EAB308', border: '#A16207', text: '#1E293B', symbol: '●', crazy: false },
  green: { nameTh: 'เขียว', color: '#16A34A', border: '#15803D', text: '#FFFFFF', symbol: '▲', crazy: false },
  red: { nameTh: 'แดง', color: '#DC2626', border: '#B91C1C', text: '#FFFFFF', symbol: '■', crazy: false },
  purple: { nameTh: 'ม่วง', color: '#9333EA', border: '#7E22CE', text: '#FFFFFF', symbol: '★', crazy: false },
  white: { nameTh: 'ขาว', color: '#F8FAFC', border: '#334155', text: '#0F172A', symbol: '○', crazy: true },
  black: { nameTh: 'ดำ', color: '#1E293B', border: '#94A3B8', text: '#F8FAFC', symbol: '✖', crazy: true },
};

const CHAR_META = {
  explorer: { nameTh: 'นักสำรวจหญิง', shortTh: 'นักสำรวจ', color: '#E11D48', icon: '🧭' },
  tycoon: { nameTh: 'เศรษฐีหมวกทรงสูง', shortTh: 'เศรษฐี', color: '#0284C7', icon: '🎩' },
  merchant: { nameTh: 'พ่อค้าเครื่องเทศ', shortTh: 'พ่อค้า', color: '#D97706', icon: '🏺' },
  lady: { nameTh: 'สุภาพสตรีทะเลทราย', shortTh: 'สุภาพสตรี', color: '#C026D3', icon: '👑' },
  photographer: { nameTh: 'ช่างภาพนักข่าว', shortTh: 'ช่างภาพ', color: '#059669', icon: '📷' },
  sultan: { nameTh: 'สุลต่านน้อย', shortTh: 'สุลต่าน', color: '#7C3AED', icon: '👳' },
  archaeologist: { nameTh: 'นักโบราณคดี', shortTh: 'โบราณคดี', color: '#B45309', icon: '⛏️' },
  fortuneteller: { nameTh: 'หมอดูแห่งไคโร', shortTh: 'หมอดู', color: '#0D9488', icon: '🔮' },
};

function createCamelSvgFallback(camelId) {
  const m = CAMEL_META[camelId] || CAMEL_META.blue;
  const flip = m.crazy ? 'transform="scale(-1,1) translate(-64,0)"' : '';
  return `<svg viewBox="0 0 64 46" class="camel-svg-fallback" aria-label="${m.nameTh}">
    <g ${flip}>
      <path d="M10 38 L10 24 Q10 17 18 16 Q23 7 30 14 Q36 8 42 15 L48 11 Q53 9 56 14 Q57 18 52 20 L48 21 L47 38 L42 38 L42 29 L21 29 L21 38 L16 38 L16 28 L14 38 Z"
            fill="${m.color}" stroke="${m.border}" stroke-width="2.5" stroke-linejoin="round"/>
      <circle cx="51" cy="14" r="2" fill="${m.text}"/>
    </g>
    <text x="32" y="25" text-anchor="middle" font-size="11" font-weight="900" fill="${m.text}">${m.symbol}</text>
  </svg>`;
}

function getSpaceCoord(space) {
  const n = Number(space);
  if (n >= 17) return SPACE_COORDS[17];
  if (n <= 0) return SPACE_COORDS[0];
  return SPACE_COORDS[n] || SPACE_COORDS[1];
}

function handleAssetImgError(img) {
  const retries = Number(img.dataset.retries || '0');
  if (retries < 2 && img.dataset.baseSrc) {
    img.dataset.retries = String(retries + 1);
    const delay = retries === 0 ? 350 : 900;
    setTimeout(() => {
      if (!img.isConnected) return;
      img.src = `${img.dataset.baseSrc}?r=${retries + 1}`;
    }, delay);
    return;
  }
  img.style.display = 'none';
  if (img.nextElementSibling) {
    img.nextElementSibling.style.display = img.dataset.fallbackDisplay || 'flex';
  }
}
window.handleAssetImgError = handleAssetImgError;

function preloadCamelUpAssets() {
  const urls = [];
  const colors = ['blue', 'yellow', 'green', 'red', 'purple'];
  for (const c of colors) {
    urls.push(`./assets/camels/camel_${c}.webp`);
    urls.push(`./assets/finish/finish_${c}.webp`);
    for (const v of [5, 3, 2]) {
      urls.push(`./assets/tickets/ticket_${c}_${v}.webp`);
    }
  }
  urls.push(
    './assets/camels/camel_white.webp',
    './assets/camels/camel_black.webp',
    './assets/ui/pyramid.webp',
    './assets/ui/start_marker.webp',
    './assets/ui/coin_1.webp',
    './assets/ui/coin_5.webp',
    './assets/ui/spectator_cheering.webp',
    './assets/ui/spectator_booing.webp'
  );

  // Load gently 3 at a time so proxies/tunnels never throttle a 30-image burst
  let idx = 0;
  const loadNext = () => {
    if (idx >= urls.length) return;
    const url = urls[idx++];
    const img = new Image();
    img.onload = () => setTimeout(loadNext, 30);
    img.onerror = () => setTimeout(loadNext, 120);
    img.src = url;
  };
  for (let i = 0; i < 3; i++) loadNext();
}
window.preloadCamelUpAssets = preloadCamelUpAssets;

class BoardView {
  constructor(rootEl, callbacks = {}) {
    this.root = rootEl;
    this.callbacks = callbacks;
    this.lastActionKey = null;
    this.ticketSlotNodes = {};
    this.initDOM();
  }

  initDOM() {
    this.root.innerHTML = `
      <div class="board-canvas" id="board-canvas">
        <img class="board-bg-img" src="./assets/board_bg.webp" alt="Camel Up Board"
             onerror="this.style.display='none'; this.parentElement.classList.add('board-fallback-mode');" />
        <div class="board-fallback-track" aria-hidden="true"></div>
        <div class="board-spaces-layer" id="board-spaces-layer"></div>
        <div class="board-spectators-layer" id="board-spectators-layer"></div>
        <div class="board-camels-layer" id="board-camels-layer"></div>

        <!-- 5 Interactive Leg Betting Ticket Stacks directly on the 5 colored board slots -->
        <div class="board-tickets-layer" id="board-tickets-layer"></div>

        <!-- Interactive 3D Pyramid on stone pedestal -->
        <button type="button" class="board-pyramid-btn" id="board-pyramid-btn" title="กดพีระมิดทอยเต๋า (+1 EP)">
          <img src="./assets/ui/pyramid.webp" alt="Pyramid" class="pyramid-img"
               data-base-src="./assets/ui/pyramid.webp"
               onerror="window.handleAssetImgError(this)" />
          <div class="pyramid-svg-fallback" style="display:none;">▲</div>
          <span class="pyramid-pill" id="board-pyramid-pill">5/5</span>
        </button>

        <!-- 5 Dice Tents -->
        <div class="board-tents-layer" id="board-tents-layer"></div>

        <!-- 2 Finish Card Piles (also drop zones for dragged Finish Cards!) -->
        <button type="button" class="board-finish-slot slot-winner" id="board-finish-winner"
                data-pile="OVERALL_WINNER" title="ผู้ชนะรวม (Overall Winner)">
          <span class="finish-slot-icon">🏆</span>
          <span class="finish-slot-count" id="board-winner-count">0</span>
        </button>
        <button type="button" class="board-finish-slot slot-loser" id="board-finish-loser"
                data-pile="OVERALL_LOSER" title="ผู้แพ้รวม (Overall Loser)">
          <span class="finish-slot-icon">💀</span>
          <span class="finish-slot-count" id="board-loser-count">0</span>
        </button>

        <!-- Floating Event Banner (Die Roll / Coin Pop) -->
        <div class="board-fx-layer" id="board-fx-layer"></div>
      </div>
    `;

    this.canvas = this.root.querySelector('#board-canvas');
    this.spacesLayer = this.root.querySelector('#board-spaces-layer');
    this.spectatorsLayer = this.root.querySelector('#board-spectators-layer');
    this.camelsLayer = this.root.querySelector('#board-camels-layer');
    this.ticketsLayer = this.root.querySelector('#board-tickets-layer');
    this.tentsLayer = this.root.querySelector('#board-tents-layer');
    this.pyramidBtn = this.root.querySelector('#board-pyramid-btn');
    this.pyramidPill = this.root.querySelector('#board-pyramid-pill');
    this.winnerSlotEl = this.root.querySelector('#board-finish-winner');
    this.loserSlotEl = this.root.querySelector('#board-finish-loser');
    this.winnerCountEl = this.root.querySelector('#board-winner-count');
    this.loserCountEl = this.root.querySelector('#board-loser-count');
    this.fxLayer = this.root.querySelector('#board-fx-layer');

    this.pyramidBtn.addEventListener('click', () => {
      if (typeof this.callbacks.onRollPyramid === 'function') {
        this.callbacks.onRollPyramid();
      }
    });

    this.winnerSlotEl.addEventListener('click', () => {
      if (typeof this.callbacks.onFinishSlotClick === 'function') {
        this.callbacks.onFinishSlotClick('OVERALL_WINNER');
      }
    });
    this.loserSlotEl.addEventListener('click', () => {
      if (typeof this.callbacks.onFinishSlotClick === 'function') {
        this.callbacks.onFinishSlotClick('OVERALL_LOSER');
      }
    });

    // Build persistent 5 ticket slot nodes once (prevents image reload/flicker on every state update)
    for (const [camelId, slot] of Object.entries(TICKET_SLOT_COORDS)) {
      const m = CAMEL_META[camelId];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'board-ticket-slot';
      btn.style.left = `${slot.x}%`;
      btn.style.top = `${slot.y}%`;
      btn.style.setProperty('--slot-angle', `${slot.angle}deg`);
      btn.innerHTML = `
        <div class="board-ticket-card">
          <img class="board-ticket-img" alt="${m.nameTh}" draggable="false" />
          <div class="board-ticket-fallback" style="display:none;background:${m.color};color:${m.text};">
            <span>${m.symbol}</span><strong class="btf-val">5</strong>
          </div>
        </div>
        <span class="board-ticket-badge" style="--inv-angle:${-slot.angle}deg;">
          <span class="btb-val">5</span><span class="btb-cnt">×4</span>
        </span>
        <span class="board-ticket-empty hidden" style="--inv-angle:${-slot.angle}deg;">หมด</span>
      `;
      const img = btn.querySelector('.board-ticket-img');
      img.addEventListener('error', () => handleAssetImgError(img));
      img.addEventListener('load', () => {
        img.style.display = 'block';
        img.nextElementSibling.style.display = 'none';
      });
      btn.addEventListener('click', () => {
        if (!btn.disabled && typeof this.callbacks.onTakeTicket === 'function') {
          this.callbacks.onTakeTicket(camelId);
        }
      });
      this.ticketsLayer.appendChild(btn);
      this.ticketSlotNodes[camelId] = {
        btn,
        card: btn.querySelector('.board-ticket-card'),
        img,
        fallback: btn.querySelector('.board-ticket-fallback'),
        fallbackVal: btn.querySelector('.btf-val'),
        badge: btn.querySelector('.board-ticket-badge'),
        badgeVal: btn.querySelector('.btb-val'),
        badgeCnt: btn.querySelector('.btb-cnt'),
        emptyLabel: btn.querySelector('.board-ticket-empty'),
        lastSrc: null,
      };
    }

    // Build clickable/droppable space targets 1..16 once
    for (let s = 1; s <= 16; s++) {
      const c = SPACE_COORDS[s];
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'track-space-hotspot';
      el.dataset.space = String(s);
      el.style.left = `${c.x}%`;
      el.style.top = `${c.y}%`;
      el.innerHTML = `<span class="space-fallback-num">${s}</span>`;
      el.addEventListener('click', () => {
        if (typeof this.callbacks.onSpaceClick === 'function') {
          this.callbacks.onSpaceClick(s);
        }
      });
      this.spacesLayer.appendChild(el);
    }
  }

  /**
   * Returns space number (2..16) if (clientX, clientY) is over a selectable track hotspot.
   */
  hitTestSelectableSpace(clientX, clientY) {
    const hotspots = this.spacesLayer.querySelectorAll('.track-space-hotspot.selectable');
    for (const el of hotspots) {
      const rect = el.getBoundingClientRect();
      if (
        clientX >= rect.left - 6 &&
        clientX <= rect.right + 6 &&
        clientY >= rect.top - 6 &&
        clientY <= rect.bottom + 6
      ) {
        return Number(el.dataset.space);
      }
    }
    return null;
  }

  /**
   * Returns 'OVERALL_WINNER' | 'OVERALL_LOSER' | null if pointer is over a finish drop slot.
   */
  hitTestFinishSlot(clientX, clientY) {
    for (const el of [this.winnerSlotEl, this.loserSlotEl]) {
      const rect = el.getBoundingClientRect();
      if (
        clientX >= rect.left - 8 &&
        clientX <= rect.right + 8 &&
        clientY >= rect.top - 8 &&
        clientY <= rect.bottom + 8
      ) {
        return el.dataset.pile;
      }
    }
    return null;
  }

  /**
   * Highlights the currently hovered drop target during drag.
   */
  setDragHover({ space = null, finishPile = null } = {}) {
    this.spacesLayer.querySelectorAll('.track-space-hotspot').forEach((el) => {
      el.classList.toggle('drop-hover', space !== null && Number(el.dataset.space) === space);
    });
    this.winnerSlotEl.classList.toggle('drop-hover', finishPile === 'OVERALL_WINNER');
    this.loserSlotEl.classList.toggle('drop-hover', finishPile === 'OVERALL_LOSER');
  }

  render(game, uiState = {}) {
    if (!game) return;
    const {
      meId,
      isMyTurn,
      spectatorModeSide,
      validSpectatorSpaces = [],
      draggingFinish = false,
      selectedFinishCamel = null,
    } = uiState;
    const validSet = new Set(validSpectatorSpaces);

    // 1) Update space hotspots (interactive & glowing when spectator click OR drag active)
    const hotspots = this.spacesLayer.querySelectorAll('.track-space-hotspot');
    hotspots.forEach((btn) => {
      const sp = Number(btn.dataset.space);
      const isValid = Boolean(isMyTurn && spectatorModeSide && validSet.has(sp));
      btn.classList.toggle('selectable', isValid);
      btn.classList.toggle('selectable-cheer', isValid && spectatorModeSide === 'CHEERING');
      btn.classList.toggle('selectable-boo', isValid && spectatorModeSide === 'BOOING');
      btn.disabled = !isValid;
    });

    // 2) Update persistent 5 Leg Betting Ticket stacks in-place (zero redundant image fetches!)
    for (const [camelId, node] of Object.entries(this.ticketSlotNodes)) {
      const m = CAMEL_META[camelId];
      const stack = game.bettingTickets?.[camelId] || [];
      const topVal = stack[0];
      const canTake = Boolean(isMyTurn && game.phase === 'PLAYING' && stack.length > 0);

      node.btn.disabled = !canTake;
      node.btn.classList.toggle('can-take', canTake);
      node.btn.classList.toggle('empty', stack.length === 0);
      node.btn.title = topVal
        ? `หยิบตั๋วเลก ${m.nameTh} (${topVal} EP • เหลือ ${stack.length} ใบ)`
        : `ตั๋ว ${m.nameTh} หมดแล้ว`;

      if (topVal) {
        const src = `./assets/tickets/ticket_${camelId}_${topVal}.webp`;
        node.card.classList.remove('hidden');
        node.badge.classList.remove('hidden');
        node.emptyLabel.classList.add('hidden');
        node.fallbackVal.textContent = String(topVal);
        node.badgeVal.textContent = String(topVal);
        node.badgeCnt.textContent = `×${stack.length}`;
        if (node.lastSrc !== src) {
          node.lastSrc = src;
          node.img.dataset.baseSrc = src;
          node.img.dataset.retries = '0';
          node.img.style.display = 'block';
          node.fallback.style.display = 'none';
          node.img.src = src;
        }
      } else {
        node.card.classList.add('hidden');
        node.badge.classList.add('hidden');
        node.emptyLabel.classList.remove('hidden');
      }
    }

    // 3) Render Pyramid state
    const canRoll = Boolean(isMyTurn && game.phase === 'PLAYING' && game.pyramidTicketsRemaining > 0);
    this.pyramidBtn.disabled = !canRoll;
    this.pyramidBtn.classList.toggle('can-roll', canRoll);
    this.pyramidPill.textContent = `🎲 ${game.pyramidTicketsRemaining}/5`;

    // 4) Render Spectator Tiles (your own tile is also draggable to move!)
    this.spectatorsLayer.innerHTML = '';
    const playersById = Object.fromEntries(game.players.map((p) => [p.id, p]));
    for (const [spKey, tile] of Object.entries(game.spectatorTiles || {})) {
      const coord = getSpaceCoord(Number(spKey));
      const owner = playersById[tile.playerId];
      const ch = CHAR_META[tile.characterId] || CHAR_META.explorer;
      const isCheer = tile.side === 'CHEERING';
      const isMineDraggable = Boolean(isMyTurn && game.phase === 'PLAYING' && tile.playerId === meId);

      const el = document.createElement('div');
      el.className = `board-spectator-tile ${isCheer ? 'is-cheer' : 'is-boo'} ${isMineDraggable ? 'own-draggable' : ''}`;
      el.style.left = `${coord.x}%`;
      el.style.top = `${coord.y}%`;
      el.title = isMineDraggable
        ? `แผ่นของคุณ (${isCheer ? '+1' : '-1'}) • ลากเพื่อย้ายช่อง`
        : `${owner ? owner.name : ''} (${isCheer ? 'กองเชียร์ +1' : 'กองโห่ -1'})`;
      el.innerHTML = `
        <img src="./assets/ui/${isCheer ? 'spectator_cheering' : 'spectator_booing'}.webp"
             alt="${isCheer ? '+1' : '-1'}"
             class="spec-tile-img"
             draggable="false"
             onerror="this.style.display='none';" />
        <span class="spec-badge ${isCheer ? 'cheer' : 'boo'}">${isCheer ? '+1' : '-1'}</span>
        <span class="spec-owner-dot" style="background:${ch.color};" title="${owner ? owner.name : ''}">
          <img src="./assets/chars/char_${tile.characterId}.webp" alt="" draggable="false"
               onerror="this.style.display='none';" />
        </span>
      `;
      if (isMineDraggable && typeof this.callbacks.onBoardSpectatorPointerDown === 'function') {
        el.addEventListener('pointerdown', (ev) => {
          this.callbacks.onBoardSpectatorPointerDown(ev, tile.side);
        });
      }
      this.spectatorsLayer.appendChild(el);
    }

    // 5) Render Camel Stacks (bottom index 0 -> top last index)
    this.camelsLayer.innerHTML = '';
    const movedUnitSet = new Set(
      game.lastAction?.type === 'ROLL_PYRAMID' ? game.lastAction.move?.unit || [] : []
    );
    const shouldAnimateMove =
      game.lastAction?.type === 'ROLL_PYRAMID' &&
      this.lastActionKey !== `${game.turnCount}_${game.diceTents.length}_${game.lastAction.move?.finalSpace}`;

    for (const [spKey, stack] of Object.entries(game.track || {})) {
      if (!Array.isArray(stack) || stack.length === 0) continue;
      const sp = Number(spKey);
      const coord = getSpaceCoord(sp);

      const stackWrap = document.createElement('div');
      stackWrap.className = 'camel-stack';
      if (sp >= 17) stackWrap.classList.add('stack-finished');
      if (sp <= 0) stackWrap.classList.add('stack-backward');
      stackWrap.style.left = `${coord.x}%`;
      stackWrap.style.top = `${coord.y}%`;

      stack.forEach((camelId, idx) => {
        const meta = CAMEL_META[camelId] || CAMEL_META.blue;
        const token = document.createElement('div');
        token.className = `camel-token ${meta.crazy ? 'is-crazy' : 'is-racing'}`;
        if (shouldAnimateMove && movedUnitSet.has(camelId)) {
          token.classList.add('just-moved');
        }
        token.style.transform = `translate(-50%, calc(-50% - ${idx * 16}px))`;
        token.style.zIndex = String(10 + idx);
        token.title = `${meta.symbol} อูฐ${meta.nameTh} (ชั้น ${idx + 1}/${stack.length}${meta.crazy ? ' • ทวนเข็ม ↺' : ' • ตามเข็ม ↻'})`;

        token.innerHTML = `
          <img src="./assets/camels/camel_${camelId}.webp" alt="${meta.nameTh}" class="camel-sprite" draggable="false"
               data-base-src="./assets/camels/camel_${camelId}.webp" data-fallback-display="block"
               onerror="window.handleAssetImgError(this)" />
          <div class="camel-fallback-wrap" style="display:none;">${createCamelSvgFallback(camelId)}</div>
          <span class="camel-tag" style="background:${meta.color};color:${meta.text};border-color:${meta.border};">
            ${meta.symbol}${meta.crazy ? '↺' : ''}
          </span>
        `;
        stackWrap.appendChild(token);
      });

      this.camelsLayer.appendChild(stackWrap);
    }

    // 6) Render 5 Dice Tents
    this.tentsLayer.innerHTML = '';
    for (let i = 0; i < 5; i++) {
      const coord = DICE_TENT_COORDS[i];
      const die = (game.diceTents || [])[i];
      const slot = document.createElement('div');
      slot.className = `dice-tent-slot ${die ? 'has-die' : 'empty'}`;
      slot.style.left = `${coord.x}%`;
      slot.style.top = `${coord.y}%`;

      if (die) {
        const isGrey = die.dieId === 'grey';
        const meta = CAMEL_META[die.rolledColor] || CAMEL_META.blue;
        const bg = isGrey ? '#64748B' : meta.color;
        const fg = isGrey
          ? die.rolledColor === 'white'
            ? '#FFFFFF'
            : '#0F172A'
          : meta.text;
        const ring = isGrey
          ? die.rolledColor === 'white'
            ? '#F8FAFC'
            : '#0F172A'
          : 'rgba(255,255,255,0.65)';
        slot.innerHTML = `
          <div class="rolled-die ${shouldAnimateMove && i === game.diceTents.length - 1 ? 'die-pop' : ''}"
               style="background:${bg};color:${fg};border-color:${ring};"
               title="${isGrey ? `เต๋าเทา (${meta.nameTh}) ${die.steps}` : `เต๋า${meta.nameTh} ${die.steps}`}">
            <span class="die-num">${die.steps}</span>
            <span class="die-sym">${meta.symbol}</span>
          </div>
        `;
      }
      this.tentsLayer.appendChild(slot);
    }

    // 7) Finish pile counts + drop-zone highlight when dragging/selecting a finish card
    const wCount = (game.finishPiles?.OVERALL_WINNER || []).length;
    const lCount = (game.finishPiles?.OVERALL_LOSER || []).length;
    this.winnerCountEl.textContent = String(wCount);
    this.loserCountEl.textContent = String(lCount);
    const finishDropActive = Boolean(isMyTurn && (draggingFinish || selectedFinishCamel));
    this.winnerSlotEl.classList.toggle('drop-ready', finishDropActive);
    this.loserSlotEl.classList.toggle('drop-ready', finishDropActive);

    // 8) FX animations on new roll
    if (shouldAnimateMove && game.lastAction?.type === 'ROLL_PYRAMID') {
      this.lastActionKey = `${game.turnCount}_${game.diceTents.length}_${game.lastAction.move?.finalSpace}`;
      this.triggerRollFx(game.lastAction);
    }
  }

  triggerRollFx(action) {
    this.pyramidBtn.classList.remove('shaking');
    void this.pyramidBtn.offsetWidth;
    this.pyramidBtn.classList.add('shaking');

    const { die, move } = action;
    if (!die || !move) return;

    const meta = CAMEL_META[move.movingCamelId] || CAMEL_META.blue;
    const fx = document.createElement('div');
    fx.className = 'board-roll-banner';
    const specTxt = move.spectatorTriggered
      ? ` • ${move.spectatorTriggered.side === 'CHEERING' ? '👍+1' : '👎-1'} (+1 EP)`
      : '';
    fx.innerHTML = `
      <span class="fx-dot" style="background:${meta.color};color:${meta.text};">${meta.symbol}</span>
      <strong>${meta.nameTh} ${die.steps}</strong>
      <span class="fx-arrow">${move.fromSpace}→${move.finalSpace > 16 ? '🏁' : move.finalSpace <= 0 ? '🏁↺' : move.finalSpace}</span>
      ${specTxt ? `<span class="fx-spec">${specTxt}</span>` : ''}
    `;
    this.fxLayer.innerHTML = '';
    this.fxLayer.appendChild(fx);
    setTimeout(() => {
      if (fx.parentElement === this.fxLayer) fx.remove();
    }, 2600);

    if (move.spectatorTriggered) {
      const coord = getSpaceCoord(move.spectatorTriggered.space);
      const pop = document.createElement('div');
      pop.className = 'coin-float-pop';
      pop.style.left = `${coord.x}%`;
      pop.style.top = `${coord.y}%`;
      pop.textContent = `+1 EP`;
      this.fxLayer.appendChild(pop);
      setTimeout(() => pop.remove(), 1500);
    }
  }
}

window.CAMEL_META = CAMEL_META;
window.CHAR_META = CHAR_META;
window.BoardView = BoardView;
