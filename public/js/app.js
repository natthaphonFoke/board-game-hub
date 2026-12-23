'use strict';

(function () {
  const socket = io({
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 600,
    reconnectionDelayMax: 3000,
    timeout: 15000,
  });

  // ==================== STATE ====================
  let gameState = null;
  let lastStateVersion = 0;
  let hasJoinedOnce = false;
  let isLeavingRoom = false;
  let myPlayerId = localStorage.getItem('itb_playerId') || '';
  let myName = localStorage.getItem('itb_name') || '';
  let currentRoomId = '';
  let lastDiceSeq = 0;
  let lastPhase = null;
  let didAutoOpenGameOver = false;

  // Map zoom state (auto-zooms to rolled space, toggleable to full board)
  let mapZoomed = false;
  let rollZoomTimer = null;

  // Close Deal Million-Baht Draft (pure integer millions!)
  let closeDealAmountsM = {};
  let pendingPicker = null;

  // Hover-to-zoom & Drag state
  let spaceDown = false;
  let rightMouseDown = false;
  let hoveredItem = null;
  let activeDrag = null;
  let hoveredStopSlot = null;

  // Fallback space geometry matching board.webp (if older state lacks boardSpaces)
  const FALLBACK_SPACES = [
    { idx: 0,  spaceNumber: 1,  cx: 0.160, cy: 0.841, w: 0.231, h: 0.231, rot: 0,   corner: true,  shares: 6 },
    { idx: 1,  spaceNumber: 2,  cx: 0.160, cy: 0.649, w: 0.231, h: 0.140, rot: -90, corner: false, shares: 4 },
    { idx: 2,  spaceNumber: 3,  cx: 0.160, cy: 0.501, w: 0.231, h: 0.140, rot: -90, corner: false, shares: 3 },
    { idx: 3,  spaceNumber: 4,  cx: 0.160, cy: 0.353, w: 0.231, h: 0.140, rot: -90, corner: false, shares: 4 },
    { idx: 4,  spaceNumber: 5,  cx: 0.160, cy: 0.160, w: 0.231, h: 0.231, rot: -90, corner: true,  shares: 6 },
    { idx: 5,  spaceNumber: 6,  cx: 0.353, cy: 0.160, w: 0.140, h: 0.231, rot: 180, corner: false, shares: 5 },
    { idx: 6,  spaceNumber: 7,  cx: 0.501, cy: 0.160, w: 0.140, h: 0.231, rot: 180, corner: false, shares: 4 },
    { idx: 7,  spaceNumber: 8,  cx: 0.649, cy: 0.160, w: 0.140, h: 0.231, rot: 180, corner: false, shares: 5 },
    { idx: 8,  spaceNumber: 9,  cx: 0.841, cy: 0.160, w: 0.231, h: 0.231, rot: 180, corner: true,  shares: 6 },
    { idx: 9,  spaceNumber: 10, cx: 0.841, cy: 0.353, w: 0.231, h: 0.140, rot: 90,  corner: false, shares: 4 },
    { idx: 10, spaceNumber: 11, cx: 0.841, cy: 0.501, w: 0.231, h: 0.140, rot: 90,  corner: false, shares: 4 },
    { idx: 11, spaceNumber: 12, cx: 0.841, cy: 0.649, w: 0.231, h: 0.140, rot: 90,  corner: false, shares: 3 },
    { idx: 12, spaceNumber: 13, cx: 0.841, cy: 0.841, w: 0.231, h: 0.231, rot: 90,  corner: true,  shares: 6 },
    { idx: 13, spaceNumber: 14, cx: 0.649, cy: 0.841, w: 0.140, h: 0.231, rot: 0,   corner: false, shares: 3 },
    { idx: 14, spaceNumber: 15, cx: 0.501, cy: 0.841, w: 0.140, h: 0.231, rot: 0,   corner: false, shares: 5 },
    { idx: 15, spaceNumber: 16, cx: 0.353, cy: 0.841, w: 0.140, h: 0.231, rot: 0,   corner: false, shares: 4 },
  ];

  // ==================== DOM REFS ====================
  const oppBar = document.getElementById('opponents-bar');
  const mapStageWrap = document.getElementById('map-stage-wrap');
  const mapLens = document.getElementById('map-lens');
  const boardCanvas = document.getElementById('board-canvas');
  const boardImg = document.getElementById('board-img');
  const boardSpacesLayer = document.getElementById('board-spaces-layer');
  const boardPawn = document.getElementById('board-pawn');
  const btnToggleZoom = document.getElementById('btn-toggle-zoom');
  const mapPotBadge = document.getElementById('map-pot-badge');
  const turnTextEl = document.getElementById('turn-text');
  const playSurface = document.getElementById('play-surface');
  const myInvListEl = document.getElementById('my-investors-list');
  const handCardsEl = document.getElementById('hand-cards');
  const handBar = document.getElementById('hand-bar');
  const discardBanner = document.getElementById('discard-banner');
  const dragGhost = document.getElementById('drag-ghost');
  const zoomOverlay = document.getElementById('zoom-overlay');
  const zoomImg = document.getElementById('zoom-img');
  const zoomTitle = document.getElementById('zoom-title');
  const eventFlashEl = document.getElementById('event-flash');
  const toastEl = document.getElementById('toast');

  const joinModal = document.getElementById('join-modal');
  const joinForm = document.getElementById('join-form');
  const inputName = document.getElementById('input-name');
  const inputRoom = document.getElementById('input-room');
  const charPickerModal = document.getElementById('char-picker-modal');
  const charPickerTitle = document.getElementById('char-picker-title');
  const charPickerGrid = document.getElementById('char-picker-grid');
  const closeDealModal = document.getElementById('close-deal-modal');
  const walletModal = document.getElementById('wallet-modal');
  const rulesModal = document.getElementById('rules-modal');
  const actionLogEl = document.getElementById('action-log');

  // ==================== UTILITIES ====================
  function formatBahtM(amountM) {
    const n = Math.max(0, Math.round(Number(amountM) || 0));
    return `${n.toLocaleString('en-US')} ล้านบาท`;
  }

  function formatBahtFull(amountM) {
    const n = Math.max(0, Math.round(Number(amountM) || 0));
    return `฿${(n * 1_000_000).toLocaleString('en-US')}`;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function stableAngle(id) {
    let h = 0;
    const s = String(id || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return (((h % 9) + 9) % 9 - 4) * 0.65; // -2.6deg .. +2.6deg subtle organic felt tilt
  }

  let toastTimer = null;
  function showToast(msg, durationMs = 2600, isAlert = false) {
    toastEl.textContent = msg;
    toastEl.classList.toggle('is-alert', Boolean(isAlert));
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), durationMs);
  }

  let flashTimer = null;
  function showEventFlash(msg, kind = 'boss') {
    if (!eventFlashEl || !msg) return;
    eventFlashEl.textContent = msg;
    eventFlashEl.className = `event-flash kind-${kind} show`;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => eventFlashEl.classList.remove('show'), 2200);
  }

  function updateZoomOverlay() {
    const shouldShow = (spaceDown || rightMouseDown) && hoveredItem && !activeDrag;
    if (shouldShow && hoveredItem.imageUrl) {
      zoomImg.src = hoveredItem.imageUrl;
      zoomTitle.textContent = hoveredItem.title || '';
      zoomTitle.style.display = hoveredItem.title ? 'block' : 'none';
      zoomOverlay.classList.add('visible');
    } else {
      zoomOverlay.classList.remove('visible');
    }
  }

  function bindHoverZoom(el, getItem) {
    el.addEventListener('pointerenter', () => {
      hoveredItem = getItem();
      updateZoomOverlay();
    });
    el.addEventListener('pointerleave', () => {
      const it = getItem();
      if (hoveredItem && it && hoveredItem.id === it.id) {
        hoveredItem = null;
        updateZoomOverlay();
      }
    });
  }

  // ==================== JOIN / RECONNECT ====================
  function initJoinFlow() {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9-_]/g, '');
    const savedRoom = localStorage.getItem('itb_roomId') || '';

    inputName.value = myName;
    inputRoom.value = urlRoom || savedRoom;

    if (myName && (urlRoom || savedRoom)) {
      performJoin(urlRoom || savedRoom, myName);
    }
  }

  function performJoin(roomId, name) {
    socket.emit('room:join', { roomId, playerId: myPlayerId || undefined, name }, (res) => {
      if (!res || !res.ok) {
        showToast(res?.error || 'ไม่สามารถเข้าห้องได้', 3400, true);
        joinModal.classList.add('open');
        return;
      }
      myPlayerId = res.playerId;
      myName = name;
      currentRoomId = res.roomId;
      hasJoinedOnce = true;
      localStorage.setItem('itb_playerId', myPlayerId);
      localStorage.setItem('itb_name', myName);
      localStorage.setItem('itb_roomId', currentRoomId);

      const newUrl = `${window.location.pathname}?room=${encodeURIComponent(currentRoomId)}`;
      window.history.replaceState({}, '', newUrl);

      joinModal.classList.remove('open');
      document.getElementById('room-code-text').textContent = currentRoomId;
    });
  }

  joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = inputName.value.trim();
    const room = inputRoom.value.trim().toUpperCase();
    if (!name) return;
    performJoin(room, name);
  });

  // ==================== RENDERING ====================
  function renderState(state) {
    gameState = state;
    if (typeof state.stateVersion === 'number') lastStateVersion = state.stateVersion;
    if (state.soundEvent && window.SoundFX) window.SoundFX.play(state.soundEvent);

    if (state.boardImage && boardImg.getAttribute('src') !== state.boardImage) {
      boardImg.setAttribute('src', state.boardImage);
    }

    document.getElementById('room-code-text').textContent = state.roomId;
    document.getElementById('btn-auto-setup').style.display = state.isHost ? 'inline-flex' : 'none';
    document.getElementById('btn-close-room').style.display = state.isHost ? 'inline-flex' : 'none';

    const hdrDealNum = document.getElementById('hdr-deal-num');
    const hdrDealVal = document.getElementById('hdr-deal-val');
    if (state.nextDeal) {
      hdrDealNum.textContent = `#${state.nextDeal.dealNumber}/15`;
      hdrDealVal.textContent = `${state.nextDeal.shareValue}ล./หุ้น`;
    } else {
      hdrDealNum.textContent = '15/15';
      hdrDealVal.textContent = 'จบแล้ว';
    }

    const undoBtn = document.getElementById('btn-undo');
    const undoAvail = state.undoAvailable || 0;
    document.getElementById('undo-count').textContent = String(undoAvail);
    undoBtn.disabled = undoAvail === 0;

    // Dice roll detection -> show pawn hop on full board, then auto-zoom smoothly to landed space!
    const ts = state.turnState || { phase: 'choose_turn' };
    const phase = ts.phase || 'choose_turn';
    const diceNumEl = document.getElementById('dice-num');
    diceNumEl.textContent = state.dice?.value || 6;

    const isNewRoll = Boolean(state.dice && state.dice.rollSeq && state.dice.rollSeq !== lastDiceSeq);
    if (isNewRoll) {
      lastDiceSeq = state.dice.rollSeq;
      diceNumEl.classList.remove('rolling');
      void diceNumEl.offsetWidth;
      diceNumEl.classList.add('rolling');

      if ((phase === 'negotiation' || phase === 'fail_pending') && state.bossSpaceIndex >= 0) {
        clearTimeout(rollZoomTimer);
        mapZoomed = false;
        rollZoomTimer = setTimeout(() => {
          if (gameState && gameState.bossSpaceIndex >= 0) {
            mapZoomed = true;
            renderMap(gameState);
          }
        }, 620);
      }
    } else if (phase !== lastPhase) {
      if ((phase === 'negotiation' || phase === 'fail_pending') && state.bossSpaceIndex >= 0) {
        mapZoomed = true;
      } else if (phase === 'choose_turn' || state.bossSpaceIndex < 0) {
        clearTimeout(rollZoomTimer);
        mapZoomed = false;
      }
    }
    lastPhase = phase;

    // Turn status & contextual action buttons
    const isMyTurn = Boolean(state.currentTurnPlayerId && state.currentTurnPlayerId === state.viewerId);
    const isBoss = Boolean(state.currentBossId && state.currentBossId === state.viewerId);

    if (state.gameEnded) {
      const winNames = (state.winners || []).map((w) => w.name).join(' & ');
      const topCash = state.winners?.[0]?.cashTotal || 0;
      turnTextEl.textContent = `🏆 ชนะ: ${winNames} (${formatBahtM(topCash)})`;
      if (!didAutoOpenGameOver) {
        didAutoOpenGameOver = true;
        walletModal.classList.add('open');
      }
    } else {
      didAutoOpenGameOver = false;
      if (state.bossSpaceIndex < 0 && state.players.length > 0 && state.deckCount === 100) {
        turnTextEl.textContent = state.isHost ? 'กด ⚡ เริ่มเกม เมื่อเพื่อนครบ' : 'รอหัวห้องเริ่มเกม...';
      } else if (phase === 'choose_turn') {
        turnTextEl.textContent = isMyTurn ? '🎯 เทิร์นคุณ' : `⏳ เทิร์น ${state.currentTurnPlayerName || '...'}`;
      } else if (phase === 'discard_excess') {
        turnTextEl.textContent = isMyTurn
          ? `🗑️ ทิ้งการ์ดอีก ${ts.discardRequired} ใบ`
          : `⏳ ${state.currentTurnPlayerName} กำลังทิ้งการ์ด`;
      } else if (phase === 'negotiation') {
        turnTextEl.textContent = `👑 บอส: ${state.currentBossName || state.currentTurnPlayerName || '-'}`;
      } else if (phase === 'fail_pending') {
        turnTextEl.textContent = `⚠️ ดีลกำลังล่ม — ลง I'm the Boss! ชิงได้`;
      } else if (phase === 'endgame_check') {
        const maxFace = Math.max(1, (ts.closedDealNumber || 10) - 9);
        turnTextEl.textContent = `🎲 ทอยเช็คจบเกม (ออก 1${maxFace > 1 ? `–${maxFace}` : ''} จบ)`;
      }
    }

    document.getElementById('deck-count-pill').textContent = String(state.deckCount);
    const canDraw = isMyTurn && phase === 'choose_turn' && !state.gameEnded && (state.deckCount > 0 || state.discardCount > 0);
    const canRoll = isMyTurn && phase === 'choose_turn' && !state.gameEnded;

    const btnRoll = document.getElementById('btn-opt-roll');
    const btnDraw = document.getElementById('btn-opt-draw');
    btnRoll.style.display = canRoll ? 'inline-flex' : 'none';
    btnDraw.style.display = canDraw ? 'inline-flex' : 'none';
    document.getElementById('btn-close-deal').style.display = (isBoss || state.isHost) && phase === 'negotiation' ? 'inline-flex' : 'none';
    document.getElementById('btn-declare-fail').style.display = (isBoss || state.isHost) && phase === 'negotiation' ? 'inline-flex' : 'none';
    document.getElementById('btn-confirm-fail').style.display = (isBoss || state.isHost) && phase === 'fail_pending' ? 'inline-flex' : 'none';
    document.getElementById('btn-endgame-check').style.display =
      (isBoss || isMyTurn || state.isHost) && ts.endgameCheckPending ? 'inline-flex' : 'none';

    renderOpponents(state);
    renderMap(state);
    renderPlaySurface(state);
    renderMyInvestors(state);
    renderHand(state);
    renderLogs(state.logs || []);
    renderWallet(state);
  }

  // ==================== TOP BAR: COMPACT OPPONENTS (MINI CHARACTER CARDS + NAMES) ====================
  function renderOpponents(state) {
    oppBar.innerHTML = '';
    const opponents = (state.players || []).filter((p) => p.id !== state.viewerId);

    for (const p of opponents) {
      const item = document.createElement('div');
      item.className = `opp-item${p.connected ? '' : ' offline'}${p.isCurrentBoss ? ' is-boss' : ''}${p.isActiveTurn ? ' active-turn' : ''}`;

      const owned = p.ownedInvs || [];
      const cardsHtml = owned.length
        ? owned
            .map(
              (inv) => `
              <div class="opp-mini-card${inv.isTraveling ? ' traveling' : ''}" data-inv-path="${escapeHtml(inv.path || '')}" data-inv-label="${escapeHtml(inv.code + ' — ' + (inv.name || ''))}" title="${escapeHtml(inv.code + (inv.isTraveling ? ' (ไปเที่ยว)' : ''))}">
                <img src="${escapeHtml(inv.path || '')}" alt="${escapeHtml(inv.code)}" draggable="false" />
                <span class="opp-color-dot" style="background:${inv.hex || '#64748b'}"></span>
              </div>`
            )
            .join('')
        : '<div class="opp-no-card">—</div>';

      const cashHtml =
        state.cashRevealed && typeof p.cashTotal === 'number'
          ? `<span class="revealed-cash">💰 ${formatBahtM(p.cashTotal)}</span>`
          : `<span>💵 ${p.cashCount}</span>`;

      item.innerHTML = `
        <div class="opp-cards">${cardsHtml}</div>
        <div class="opp-meta">
          <div class="opp-name">${p.isCurrentBoss ? '👑' : ''}${escapeHtml(p.name)}</div>
          <div class="opp-sub"><span>🃏 ${p.handCount}</span>${cashHtml}</div>
        </div>
      `;

      for (const mc of item.querySelectorAll('.opp-mini-card')) {
        bindHoverZoom(mc, () => ({
          id: `opp_${p.id}_${mc.dataset.invLabel}`,
          imageUrl: mc.dataset.invPath,
          title: `${mc.dataset.invLabel} (${p.name})`,
        }));
      }
      oppBar.appendChild(item);
    }

    // Quietly show unassigned characters so everyone knows which colors are free
    const freeInvs = (state.investors || []).filter((i) => !i.ownerId);
    if (freeInvs.length > 0 && (state.players || []).length > 0) {
      const freeWrap = document.createElement('div');
      freeWrap.className = 'opp-item';
      freeWrap.style.opacity = '0.78';
      freeWrap.innerHTML = `
        <div class="opp-cards">
          ${freeInvs
            .map(
              (inv) => `
            <div class="opp-mini-card${inv.isTraveling ? ' traveling' : ''}" data-inv-path="${escapeHtml(inv.path)}" data-inv-label="${escapeHtml(inv.label)}" title="ว่าง: ${escapeHtml(inv.code)}">
              <img src="${escapeHtml(inv.path)}" alt="${escapeHtml(inv.code)}" draggable="false" />
              <span class="opp-color-dot" style="background:${inv.hex}"></span>
            </div>`
            )
            .join('')}
        </div>
        <div class="opp-meta">
          <div class="opp-name" style="color:#6ee7b7">ว่าง</div>
        </div>
      `;
      for (const mc of freeWrap.querySelectorAll('.opp-mini-card')) {
        bindHoverZoom(mc, () => ({
          id: `free_${mc.dataset.invLabel}`,
          imageUrl: mc.dataset.invPath,
          title: `${mc.dataset.invLabel} (ว่าง)`,
        }));
      }
      oppBar.appendChild(freeWrap);
    }
  }

  // ==================== LEFT: INTERACTIVE AUTO-ZOOM MAP ====================
  function getSpaces(state) {
    return (state && state.boardSpaces && state.boardSpaces.length === 16) ? state.boardSpaces : FALLBACK_SPACES;
  }

  function renderMap(state) {
    const spaces = getSpaces(state);
    const hasSpace = Number.isInteger(state.bossSpaceIndex) && state.bossSpaceIndex >= 0 && state.bossSpaceIndex < spaces.length;
    const sp = hasSpace ? spaces[state.bossSpaceIndex] : null;
    const closed = state.closedSpaces || {};

    if (sp && state.nextDeal) {
      const pot = sp.shares * state.nextDeal.shareValue;
      mapPotBadge.style.display = 'inline';
      mapPotBadge.textContent = `ช่อง ${sp.spaceNumber} · ${sp.shares} หุ้น = ${formatBahtM(pot)}`;
    } else {
      mapPotBadge.style.display = 'none';
    }

    btnToggleZoom.style.display = hasSpace ? 'inline-flex' : 'none';
    btnToggleZoom.textContent = mapZoomed ? '🗺️ ทั้งกระดาน' : '🔍 ซูมช่องนี้';

    // Render closed-space locks & current highlight on board
    boardSpacesLayer.innerHTML = '';
    for (const s of spaces) {
      const isClosed = Boolean(closed[s.idx]);
      const isCurrent = hasSpace && s.idx === state.bossSpaceIndex;
      if (!isClosed && !isCurrent) continue;
      const el = document.createElement('div');
      el.className = `board-space-hit${isClosed ? ' is-closed' : ''}${isCurrent ? ' is-current' : ''}`;
      el.style.left = `${s.cx * 100}%`;
      el.style.top = `${s.cy * 100}%`;
      el.style.width = `${s.w * 100}%`;
      el.style.height = `${s.h * 100}%`;
      boardSpacesLayer.appendChild(el);
    }

    // Position Boss Pawn
    if (sp) {
      boardPawn.style.left = `${sp.cx * 100}%`;
      boardPawn.style.top = `${sp.cy * 100}%`;
    } else {
      // Start position just outside Space 1
      boardPawn.style.left = '6%';
      boardPawn.style.top = '95%';
    }

    const shouldZoom = Boolean(mapZoomed && sp);
    mapLens.classList.toggle('is-zoomed', shouldZoom);
    applyMapLayout(sp, shouldZoom);
  }

  function applyMapLayout(sp, shouldZoom) {
    const wrapW = Math.max(240, (mapStageWrap?.clientWidth || 440) - 10);
    const wrapH = Math.max(240, (mapStageWrap?.clientHeight || 440) - 10);
    const fullSize = Math.floor(Math.min(wrapW, wrapH, 460));

    boardCanvas.style.width = `${fullSize}px`;
    boardCanvas.style.height = `${fullSize}px`;

    if (!shouldZoom || !sp) {
      mapLens.style.width = `${fullSize}px`;
      mapLens.style.height = `${fullSize}px`;
      boardCanvas.style.transform = 'translate(0px, 0px) rotate(0deg) scale(1)';
      return;
    }

    // Exact upright rotated tile framing (shows ONLY that space, zero neighbor bleed!)
    const rotW = Math.abs(sp.rot) === 90 ? sp.h : sp.w;
    const rotH = Math.abs(sp.rot) === 90 ? sp.w : sp.h;
    const aspect = rotW / rotH;

    const maxH = Math.min(wrapH, 460);
    const maxW = Math.min(wrapW, 430);
    const lensH = Math.floor(Math.min(maxH, maxW / aspect));
    const lensW = Math.floor(lensH * aspect);

    mapLens.style.width = `${lensW}px`;
    mapLens.style.height = `${lensH}px`;

    const scale = (lensW / (rotW * fullSize)) * 1.012;
    const ox = sp.cx * fullSize;
    const oy = sp.cy * fullSize;
    boardCanvas.style.transform =
      `translate(${lensW / 2}px, ${lensH / 2}px) rotate(${sp.rot}deg) scale(${scale.toFixed(4)}) translate(${-ox}px, ${-oy}px)`;
  }

  window.addEventListener('resize', () => {
    if (!gameState) return;
    const spaces = getSpaces(gameState);
    const sp = gameState.bossSpaceIndex >= 0 ? spaces[gameState.bossSpaceIndex] : null;
    applyMapLayout(sp, Boolean(mapZoomed && sp));
  });

  // ==================== RIGHT: OPEN FRAMELESS PLAY SURFACE + AUTO-STOP CHAINS ====================
  function renderPlaySurface(state) {
    playSurface.innerHTML = '';
    const objs = Object.values(state.objects || {});
    const tableInvestors = objs.filter((o) => o.type === 'investor' && o.zone === 'table');
    const stagedCards = objs.filter((o) => o.type === 'card' && o.zone === 'table' && !o.used);
    const actionStack = state.turnState?.actionStack || [];
    const phase = state.turnState?.phase || 'choose_turn';

    // Map STOP actions onto the action they target so STOP cards snap directly on top of their target!
    const stopsByTarget = new Map();
    for (const act of actionStack) {
      if (act.type === 'STOP' && act.targetActionId) {
        if (!stopsByTarget.has(act.targetActionId)) stopsByTarget.set(act.targetActionId, []);
        stopsByTarget.get(act.targetActionId).push(act);
      }
    }

    const rootActions = actionStack.filter((a) => a.type !== 'STOP');

    // Also include any orphaned used cards (defensive fallback)
    const actionCardIds = new Set();
    for (const a of actionStack) {
      for (const cid of a.cardIds || []) actionCardIds.add(cid);
    }
    const orphanUsed = objs.filter((o) => o.type === 'card' && o.zone === 'table' && o.used && !actionCardIds.has(o.id));

    const totalItems = tableInvestors.length + rootActions.length + stagedCards.length + orphanUsed.length;
    if (totalItems === 0) {
      const hint =
        phase === 'negotiation'
          ? 'ลากการ์ดจากมือมาลงที่นี่'
          : phase === 'fail_pending'
          ? "ลง I'm the Boss! เพื่อชิงบอสทำต่อ"
          : 'พื้นที่ลงการ์ด';
      playSurface.innerHTML = `<div class="play-empty-hint">${hint}</div>`;
      return;
    }

    // 1. Shown Investor Tiles
    for (const inv of tableInvestors) {
      const isMine = inv.ownerId === state.viewerId;
      const slot = document.createElement('div');
      slot.className = 'table-card-slot';
      slot.style.transform = `rotate(${stableAngle(inv.id)}deg)`;
      slot.innerHTML = `
        <img class="table-card-img" src="${escapeHtml(inv.imageUrl)}" alt="${escapeHtml(inv.title)}" draggable="false" />
        ${isMine ? '<div class="slot-mini-actions"><button type="button" class="slot-mini-btn" data-recall-inv="1">↩ เก็บ</button></div>' : ''}
        <div class="table-card-owner">${escapeHtml(inv.ownerName || '')}</div>
      `;
      if (isMine) {
        slot.querySelector('[data-recall-inv]').addEventListener('click', (e) => {
          e.stopPropagation();
          socket.emit('object:drop', { objectId: inv.id, x: 50, y: 95, toZone: 'hand' });
        });
      }
      bindHoverZoom(slot, () => ({ id: inv.id, imageUrl: inv.imageUrl, title: inv.title }));
      playSurface.appendChild(slot);
    }

    // 2. Activated Actions (with snapped STOP & Counter-STOP chains!)
    for (const rootAct of rootActions) {
      const firstCard = (rootAct.cardIds || []).map((id) => state.objects[id]).find(Boolean);
      const cardImg = firstCard?.frontImage || '';

      // Follow STOP chain recursively: rootAct -> stop1 -> stop2 -> ...
      const stopChain = [];
      let cursorId = rootAct.id;
      const visited = new Set([cursorId]);
      while (true) {
        const nextStops = (stopsByTarget.get(cursorId) || []).filter((s) => !visited.has(s.id));
        if (nextStops.length === 0) break;
        // Take the latest stop targeting cursorId
        const latestStop = nextStops[nextStops.length - 1];
        visited.add(latestStop.id);
        stopChain.push(latestStop);
        cursorId = latestStop.id;
      }

      // Determine which action in this slot's chain is currently active & stoppable!
      const topmostActiveStop = [...stopChain].reverse().find((s) => s.isActive);
      let stoppableActionId = null;
      let isCounterStopTarget = false;
      if (topmostActiveStop) {
        stoppableActionId = topmostActiveStop.id;
        isCounterStopTarget = true;
      } else if (rootAct.isActive && phase !== 'fail_pending') {
        stoppableActionId = rootAct.id;
      }

      const isRootStopped = !rootAct.isActive;
      const slot = document.createElement('div');
      slot.className = `table-card-slot${isRootStopped ? ' is-stopped' : ''}`;
      slot.style.transform = `rotate(${stableAngle(rootAct.id)}deg)`;
      if (stoppableActionId) {
        slot.dataset.stoppableActionId = stoppableActionId;
        slot.dataset.isCounterStop = isCounterStopTarget ? '1' : '0';
      }

      let stackHtml = '';
      if (rootAct.type === 'RECRUITMENT' && cardImg) {
        stackHtml = `
          <img class="rec-stack-under" src="${escapeHtml(cardImg)}" style="transform:translate(-9px,4px) rotate(-7deg)" draggable="false" />
          <img class="rec-stack-under" src="${escapeHtml(cardImg)}" style="transform:translate(9px,4px) rotate(7deg)" draggable="false" />
        `;
      }

      const stopCardImg = '/assets/cards/effect_STOP.webp?v=af6';
      const stopsHtml = stopChain
        .map((st, idx) => {
          const stCard = (st.cardIds || []).map((id) => state.objects[id]).find(Boolean);
          const imgSrc = stCard?.frontImage || stopCardImg;
          return `
            <div class="snapped-stop-card${st.isActive ? '' : ' counter-stopped'}${idx >= 1 ? ' counter-stop-2' : ''}">
              <img src="${escapeHtml(imgSrc)}" alt="STOP" draggable="false" />
            </div>
          `;
        })
        .join('');

      const targetTag =
        rootAct.targetInvestorCode && (rootAct.type === 'RECRUITMENT' || rootAct.type === 'TRAVEL_WILD')
          ? ` → ${rootAct.targetInvestorCode}`
          : '';

      slot.innerHTML = `
        ${stackHtml}
        <img class="table-card-img" src="${escapeHtml(cardImg)}" alt="${escapeHtml(rootAct.label)}" draggable="false" />
        ${stopsHtml}
        <div class="stop-drop-cue">${isCounterStopTarget ? '🛑 ซ้อน STOP!' : '🛑 STOP ใบนี้'}</div>
        <div class="table-card-owner">${escapeHtml(rootAct.actorName)}${escapeHtml(targetTag)}</div>
      `;

      bindHoverZoom(slot, () => ({
        id: rootAct.id,
        imageUrl: cardImg,
        title: `${rootAct.label} (${rootAct.actorName})`,
      }));
      playSurface.appendChild(slot);
    }

    // 3. Staged (unactivated) cards (if any)
    for (const card of stagedCards) {
      const canCtrl = card.stagedBy === state.viewerId || state.isHost;
      const slot = document.createElement('div');
      slot.className = 'table-card-slot';
      slot.style.transform = `rotate(${stableAngle(card.id)}deg)`;
      slot.innerHTML = `
        <img class="table-card-img" src="${escapeHtml(card.frontImage)}" alt="${escapeHtml(card.title)}" draggable="false" />
        ${
          canCtrl
            ? `<div class="slot-mini-actions">
                 <button type="button" class="slot-mini-btn act" data-act="1">⚡ ใช้</button>
                 <button type="button" class="slot-mini-btn" data-ret="1">↩</button>
               </div>`
            : ''
        }
        <div class="table-card-owner">${escapeHtml(card.lastOwnerName || '')}</div>
      `;
      if (canCtrl) {
        slot.querySelector('[data-act]').addEventListener('click', (e) => {
          e.stopPropagation();
          activateCardSmart(card, 'table');
        });
        slot.querySelector('[data-ret]').addEventListener('click', (e) => {
          e.stopPropagation();
          socket.emit('card:returnToHand', { cardId: card.id }, (res) => {
            if (res && !res.ok && res.error) showToast(res.error, 3000, true);
          });
        });
      }
      bindHoverZoom(slot, () => ({ id: card.id, imageUrl: card.frontImage, title: card.title }));
      playSurface.appendChild(slot);
    }

    // 4. Orphan used fallback
    for (const card of orphanUsed) {
      const slot = document.createElement('div');
      slot.className = 'table-card-slot';
      slot.innerHTML = `
        <img class="table-card-img" src="${escapeHtml(card.frontImage)}" alt="${escapeHtml(card.title)}" draggable="false" />
        <div class="table-card-owner">${escapeHtml(card.lastOwnerName || '')}</div>
      `;
      playSurface.appendChild(slot);
    }
  }

  // ==================== BOTTOM-LEFT: MY OWNED CHARACTER CARDS ====================
  function renderMyInvestors(state) {
    myInvListEl.innerHTML = '';
    const myInvs = (state.investors || []).filter((i) => i.ownerId === state.viewerId);
    if (myInvs.length === 0) {
      myInvListEl.innerHTML = '<div style="font-size:0.76rem;color:rgba(255,255,255,0.3);padding:6px 4px;">—</div>';
      return;
    }
    for (const inv of myInvs) {
      const isOnTable = Boolean(state.objects && state.objects[inv.id] && state.objects[inv.id].zone === 'table');
      const el = document.createElement('div');
      el.className = `my-char-card${isOnTable ? ' on-table' : ''}${inv.isTraveling ? ' traveling' : ''}`;
      el.innerHTML = `<img src="${escapeHtml(inv.path)}" alt="${escapeHtml(inv.label)}" draggable="false" />`;
      bindHoverZoom(el, () => ({ id: `my_${inv.id}`, imageUrl: inv.path, title: inv.label }));

      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || inv.isTraveling) return;
        e.stopPropagation();
        activeDrag = {
          kind: 'investor',
          investorId: inv.id,
          isOnTable,
          img: inv.path,
          sourceEl: el,
          startX: e.clientX,
          startY: e.clientY,
          started: false,
        };
      });
      myInvListEl.appendChild(el);
    }
  }

  // ==================== BOTTOM-CENTER: REALISTIC FANNED HAND ====================
  function renderHand(state) {
    const hand = state.myHand || [];
    const maxHand = state.maxHandSize || 12;
    const isMyTurn = state.currentTurnPlayerId === state.viewerId;
    const isDiscardMode = isMyTurn && state.turnState?.phase === 'discard_excess';

    const limitPill = document.getElementById('hand-limit-pill');
    limitPill.textContent = `🃏 ${hand.length}/${maxHand}`;
    limitPill.className = `hand-count-pill${hand.length > maxHand ? ' full' : ''}`;

    if (isDiscardMode) {
      discardBanner.style.display = 'block';
      discardBanner.textContent = `🗑️ คลิกการ์ดเพื่อทิ้งให้เหลือ 12 ใบ (อีก ${state.turnState.discardRequired} ใบ)`;
    } else {
      discardBanner.style.display = 'none';
    }

    handCardsEl.innerHTML = '';
    if (hand.length === 0) {
      handCardsEl.innerHTML = '<div class="hand-empty">ไม่มีการ์ดในมือ</div>';
      return;
    }

    const typeOrder = { CLAN: 1, IM_THE_BOSS: 2, TRAVEL_SPECIFIC: 3, TRAVEL_WILD: 4, RECRUITMENT: 5, STOP: 6 };
    const sorted = [...hand].sort((a, b) => {
      const ta = typeOrder[a.cardType] || 99;
      const tb = typeOrder[b.cardType] || 99;
      if (ta !== tb) return ta - tb;
      return String(a.title || '').localeCompare(String(b.title || ''));
    });

    const stagedRec = Object.values(state.objects || {}).filter(
      (o) => o.type === 'card' && o.zone === 'table' && !o.used && o.stagedBy === state.viewerId && o.cardType === 'RECRUITMENT'
    ).length;
    const totalRec = sorted.filter((c) => c.cardType === 'RECRUITMENT').length + stagedRec;

    const n = sorted.length;
    const maxAngle = Math.min(20, Math.max(5, n * 2.2));
    // Tighten card overlap smoothly when holding many cards (e.g. 10-15 cards)
    const overlapPx = n <= 6 ? -24 : n <= 9 ? -32 : n <= 12 ? -42 : -52;

    sorted.forEach((card, i) => {
      const t = n <= 1 ? 0 : (i / (n - 1)) * 2 - 1;
      const angle = t * maxAngle;
      const arcY = t * t * 22;

      const el = document.createElement('div');
      el.className = `fan-card${isDiscardMode ? ' discard-mode' : ''}${card.cardType === 'RECRUITMENT' && totalRec >= 3 ? ' rec-ready' : ''}`;
      el.dataset.cardId = card.id;
      el.style.setProperty('--arc-rot', `${angle.toFixed(1)}deg`);
      el.style.setProperty('--arc-y', `${arcY.toFixed(1)}px`);
      el.style.setProperty('--overlap', `${overlapPx}px`);
      el.style.setProperty('--z', String(i + 1));
      el.innerHTML = `<img src="${escapeHtml(card.frontImage)}" alt="${escapeHtml(card.title)}" draggable="false" />`;

      bindHoverZoom(el, () => ({ id: card.id, imageUrl: card.frontImage, title: card.title }));

      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        activeDrag = {
          kind: 'hand',
          card,
          img: card.frontImage,
          isDiscardMode,
          sourceEl: el,
          startX: e.clientX,
          startY: e.clientY,
          started: false,
        };
      });

      handCardsEl.appendChild(el);
    });
  }

  // ==================== CHARACTER PICKER (RECRUITMENT x3 HIDES OWNED | TRAVEL WILD) ====================
  function closeCharPicker() {
    pendingPicker = null;
    charPickerModal.classList.remove('open');
  }

  function openCharPicker(mode, card, source) {
    if (!gameState) return;
    const isRec = mode === 'recruit';
    const allInvs = gameState.investors || [];
    // Recruitment hides characters you already own ("ใบไหนที่มีอยู่ก็ไม่ต้องขึ้น")!
    const candidates = isRec ? allInvs.filter((inv) => inv.ownerId !== gameState.viewerId) : allInvs;

    if (candidates.length === 0) {
      showToast('คุณมีตัวละครครบทุกใบแล้ว!', 2600);
      return;
    }

    pendingPicker = { mode, card, source };
    charPickerTitle.textContent = isRec ? 'เลือกตัวละครที่ต้องการดึง (1 ใบ)' : 'เลือกตัวละครที่จะส่งไปเที่ยว';
    charPickerGrid.innerHTML = '';

    for (const inv of candidates) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'picker-choice';
      const ownerLabel = inv.ownerName ? (inv.ownerId === gameState.viewerId ? 'ของฉัน' : inv.ownerName) : 'ว่าง';
      const isFree = !inv.ownerId;
      btn.innerHTML = `
        <img src="${escapeHtml(inv.path)}" alt="${escapeHtml(inv.label)}" draggable="false" />
        <span class="picker-owner-tag${isFree ? ' free' : ''}">${escapeHtml(ownerLabel)}${inv.isTraveling ? ' ✈️' : ''}</span>
      `;
      btn.addEventListener('click', () => {
        const ctx = pendingPicker;
        closeCharPicker();
        if (!ctx) return;
        emitActivateCard(ctx.card, ctx.source, { targetInvestorId: inv.id });
      });
      charPickerGrid.appendChild(btn);
    }

    charPickerModal.classList.add('open');
  }

  function emitActivateCard(card, source, extra = {}) {
    if (source === 'table') {
      socket.emit('card:activate', { cardId: card.id, ...extra }, (res) => {
        if (res && !res.ok && res.error) showToast(res.error, 3400, true);
      });
    } else {
      socket.emit('hand:playCard', { cardId: card.id, activate: true, ...extra }, (res) => {
        if (res && !res.ok && res.error) showToast(res.error, 3400, true);
      });
    }
  }

  function activateCardSmart(card, source, targetActionId = null) {
    if (!card || !gameState) return;
    const phase = gameState.turnState?.phase || 'choose_turn';

    if (card.cardType === 'STOP') {
      if (targetActionId) {
        emitActivateCard(card, source, { targetActionId });
        return;
      }
      // Fallback: if only 1 eligible active target exists, auto-stop it; otherwise prompt to drop directly on target card!
      const stack = gameState.turnState?.actionStack || [];
      const eligible = stack.filter((a) => a.isActive && (phase !== 'fail_pending' || a.type === 'STOP'));
      if (eligible.length === 0) {
        showToast('ยังไม่มีการ์ดบนโต๊ะให้ STOP!', 2600, true);
      } else if (eligible.length === 1) {
        emitActivateCard(card, source, { targetActionId: eligible[0].id });
      } else {
        showToast('ลาก STOP ไปวางทับการ์ดที่ต้องการยกเลิกได้เลย', 2800);
      }
      return;
    }

    if (card.cardType === 'TRAVEL_WILD') {
      if (phase !== 'negotiation') {
        showToast('ลงการ์ดได้เฉพาะช่วงเจรจาดีลเท่านั้น', 2800, true);
        return;
      }
      openCharPicker('travel_wild', card, source);
      return;
    }

    if (card.cardType === 'RECRUITMENT') {
      if (phase !== 'negotiation') {
        showToast('ใช้ Recruitment ได้เฉพาะช่วงเจรจาดีลเท่านั้น', 2800, true);
        return;
      }
      const handRec = (gameState.myHand || []).filter((c) => c.cardType === 'RECRUITMENT').length;
      const stagedRec = Object.values(gameState.objects || {}).filter(
        (o) => o.type === 'card' && o.zone === 'table' && !o.used && o.stagedBy === gameState.viewerId && o.cardType === 'RECRUITMENT'
      ).length;
      if (handRec + stagedRec < 3) {
        showToast(`ต้องมี Recruitment ครบ 3 ใบ (ตอนนี้มี ${handRec + stagedRec}/3)`, 3000, true);
        return;
      }
      openCharPicker('recruit', card, source);
      return;
    }

    emitActivateCard(card, source);
  }

  document.getElementById('btn-cancel-char-picker').addEventListener('click', closeCharPicker);
  charPickerModal.addEventListener('click', (e) => {
    if (e.target === charPickerModal) closeCharPicker();
  });

  // ==================== DRAG & DROP ENGINE (DIRECT AUTO-STOP + PLAY SURFACE) ====================
  function clearDragHighlights() {
    playSurface.classList.remove('drag-ready', 'drag-over');
    if (hoveredStopSlot) {
      hoveredStopSlot.classList.remove('stop-target-hover');
      hoveredStopSlot = null;
    }
  }

  function findStoppableSlotUnderPoint(clientX, clientY) {
    const slots = playSurface.querySelectorAll('.table-card-slot[data-stoppable-action-id]');
    for (const s of slots) {
      const r = s.getBoundingClientRect();
      if (clientX >= r.left - 14 && clientX <= r.right + 14 && clientY >= r.top - 14 && clientY <= r.bottom + 14) {
        return s;
      }
    }
    return null;
  }

  function isOverPlaySurface(clientX, clientY) {
    const r = playSurface.getBoundingClientRect();
    return clientX >= r.left - 24 && clientX <= r.right + 24 && clientY >= r.top - 24 && clientY <= r.bottom + 24;
  }

  function isOverHandDock(clientY) {
    const r = handBar.getBoundingClientRect();
    return clientY >= r.top - 8;
  }

  window.addEventListener('pointermove', (e) => {
    if (!activeDrag) return;
    const dist = Math.hypot(e.clientX - activeDrag.startX, e.clientY - activeDrag.startY);
    if (!activeDrag.started && dist > 8) {
      activeDrag.started = true;
      if (activeDrag.sourceEl) activeDrag.sourceEl.classList.add('is-dragging');
      dragGhost.querySelector('img').src = activeDrag.img;
      dragGhost.style.display = 'block';
      playSurface.classList.add('drag-ready');
      updateZoomOverlay();
    }
    if (!activeDrag.started) return;

    dragGhost.style.left = `${e.clientX}px`;
    dragGhost.style.top = `${e.clientY}px`;

    const overPlay = !isOverHandDock(e.clientY) && isOverPlaySurface(e.clientX, e.clientY);
    playSurface.classList.toggle('drag-over', overPlay);

    // Direct STOP card targeting -> highlights whichever card you hover over!
    if (activeDrag.kind === 'hand' && activeDrag.card.cardType === 'STOP') {
      const targetEl = findStoppableSlotUnderPoint(e.clientX, e.clientY);
      if (hoveredStopSlot && hoveredStopSlot !== targetEl) {
        hoveredStopSlot.classList.remove('stop-target-hover');
      }
      hoveredStopSlot = targetEl;
      if (hoveredStopSlot) hoveredStopSlot.classList.add('stop-target-hover');
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (e.button === 2) {
      rightMouseDown = false;
      updateZoomOverlay();
    }
    if (!activeDrag) return;

    const drag = activeDrag;
    activeDrag = null;
    if (drag.sourceEl) drag.sourceEl.classList.remove('is-dragging');
    dragGhost.style.display = 'none';
    const stopSlot = hoveredStopSlot;
    clearDragHighlights();

    // 1. Owned character card (click or drag onto right play surface)
    if (drag.kind === 'investor') {
      if (!drag.started) {
        if (drag.isOnTable) {
          socket.emit('object:drop', { objectId: drag.investorId, x: 50, y: 95, toZone: 'hand' });
        } else {
          socket.emit('investor:placeOnTable', { investorId: drag.investorId }, (res) => {
            if (res && !res.ok && res.error) showToast(res.error, 3000, true);
          });
        }
      } else if (!isOverHandDock(e.clientY) && isOverPlaySurface(e.clientX, e.clientY)) {
        socket.emit('investor:placeOnTable', { investorId: drag.investorId }, (res) => {
          if (res && !res.ok && res.error) showToast(res.error, 3000, true);
        });
      }
      return;
    }

    // 2. Hand Card
    if (drag.kind === 'hand') {
      const { card, isDiscardMode, started } = drag;

      // Single click during discard_excess -> discard immediately
      if (!started) {
        if (isDiscardMode) {
          socket.emit('hand:playCard', { cardId: card.id, toDiscard: true }, (res) => {
            if (res && !res.ok && res.error) showToast(res.error, 3000, true);
          });
        }
        return;
      }

      if (isOverHandDock(e.clientY)) return; // Dropped back into hand -> cancel cleanly

      if (isDiscardMode) {
        socket.emit('hand:playCard', { cardId: card.id, toDiscard: true }, (res) => {
          if (res && !res.ok && res.error) showToast(res.error, 3000, true);
        });
        return;
      }

      // Direct STOP dropped onto a specific played card -> AUTO-STOP with ZERO modal!
      if (card.cardType === 'STOP') {
        if (stopSlot && stopSlot.dataset.stoppableActionId) {
          activateCardSmart(card, 'hand', stopSlot.dataset.stoppableActionId);
        } else if (isOverPlaySurface(e.clientX, e.clientY)) {
          activateCardSmart(card, 'hand', null);
        }
        return;
      }

      if (isOverPlaySurface(e.clientX, e.clientY)) {
        activateCardSmart(card, 'hand');
      }
    }
  });

  // ==================== CLOSE DEAL MILLION-BAHT PAYOUT MODAL ====================
  function openCloseDealModal() {
    if (!gameState || !gameState.currentSpace || !gameState.nextDeal) return;
    closeDealAmountsM = {};
    for (const p of gameState.players) closeDealAmountsM[p.id] = 0;
    renderCloseDealModal();
    closeDealModal.classList.add('open');
  }

  function renderCloseDealModal() {
    if (!gameState || !gameState.currentSpace || !gameState.nextDeal) return;
    const sp = gameState.currentSpace;
    const d = gameState.nextDeal;
    const totalPotM = sp.shares * d.shareValue;
    const currentSumM = gameState.players.reduce((s, p) => s + (closeDealAmountsM[p.id] || 0), 0);
    const remainingM = Math.max(0, totalPotM - currentSumM);

    document.getElementById('close-deal-title').textContent = `🤝 ปิดดีล #${d.dealNumber} · ช่อง ${sp.spaceNumber}`;
    document.getElementById('close-deal-meta').textContent = `${sp.shares} หุ้น × ${formatBahtM(d.shareValue)} — แบ่งเป็นเงินล้านบาท`;
    document.getElementById('close-deal-pot-big').textContent = formatBahtM(totalPotM);
    document.getElementById('close-deal-pot-sub').textContent =
      remainingM > 0 ? `คงเหลือให้แบ่ง ${formatBahtM(remainingM)}` : 'แบ่งครบยอดแล้ว!';
    document.getElementById('close-deal-progress').style.width =
      `${Math.min(100, totalPotM > 0 ? (currentSumM / totalPotM) * 100 : 0)}%`;

    const listEl = document.getElementById('close-deal-shares-list');
    listEl.innerHTML = '';
    for (const p of gameState.players) {
      const amt = closeDealAmountsM[p.id] || 0;
      const invChips = (p.ownedInvs || [])
        .map(
          (i) =>
            `<span class="p-clan-chip${i.code === 'W' ? ' dark' : ''}" style="background:${i.hex}">${escapeHtml(i.code)}</span>`
        )
        .join('');
      const row = document.createElement('div');
      row.className = 'payout-row';
      row.innerHTML = `
        <div class="payout-player">
          <span class="p-dot-mini" style="background:${p.color}"></span>
          <span>${p.isCurrentBoss ? '👑 ' : ''}${escapeHtml(p.name)}</span>
          ${invChips}
        </div>
        <div class="payout-controls">
          <button type="button" class="stepper-btn" data-cd-delta="${p.id}" data-step="-1" ${amt <= 0 ? 'disabled' : ''}>−</button>
          <span class="payout-amt-val">${amt} ล.</span>
          <button type="button" class="stepper-btn" data-cd-delta="${p.id}" data-step="1" ${remainingM < 1 ? 'disabled' : ''}>+</button>
          <button type="button" class="quick-step-btn" data-cd-delta="${p.id}" data-step="2" ${remainingM < 2 ? 'disabled' : ''}>+2ล.</button>
          <button type="button" class="quick-step-btn" data-cd-delta="${p.id}" data-step="5" ${remainingM < 5 ? 'disabled' : ''}>+5ล.</button>
          <button type="button" class="quick-step-btn" data-cd-fill="${p.id}" ${remainingM <= 0 ? 'disabled' : ''}>ที่เหลือ</button>
        </div>
      `;
      listEl.appendChild(row);
    }

    const sumEl = document.getElementById('close-deal-share-sum');
    sumEl.textContent = `${formatBahtM(currentSumM)} / ${formatBahtM(totalPotM)}`;
    sumEl.style.color = currentSumM === totalPotM ? '#4ade80' : '#fde68a';
    document.getElementById('btn-submit-close-deal').disabled = currentSumM !== totalPotM;
  }

  document.getElementById('close-deal-shares-list').addEventListener('click', (e) => {
    if (!gameState || !gameState.currentSpace || !gameState.nextDeal) return;
    const totalPotM = gameState.currentSpace.shares * gameState.nextDeal.shareValue;
    const currentSumM = gameState.players.reduce((s, p) => s + (closeDealAmountsM[p.id] || 0), 0);
    const remainingM = Math.max(0, totalPotM - currentSumM);

    const fillBtn = e.target.closest('[data-cd-fill]');
    if (fillBtn) {
      const pid = fillBtn.dataset.cdFill;
      closeDealAmountsM[pid] = (closeDealAmountsM[pid] || 0) + remainingM;
      renderCloseDealModal();
      return;
    }
    const deltaBtn = e.target.closest('[data-cd-delta]');
    if (deltaBtn) {
      const pid = deltaBtn.dataset.cdDelta;
      const step = Number(deltaBtn.dataset.step) || 0;
      const cur = closeDealAmountsM[pid] || 0;
      closeDealAmountsM[pid] = step > 0 ? Math.min(cur + step, cur + remainingM) : Math.max(0, cur + step);
      renderCloseDealModal();
    }
  });

  document.getElementById('btn-close-deal-reset').addEventListener('click', () => {
    for (const pid of Object.keys(closeDealAmountsM)) closeDealAmountsM[pid] = 0;
    renderCloseDealModal();
  });
  document.getElementById('btn-cancel-close-deal').addEventListener('click', () => closeDealModal.classList.remove('open'));
  closeDealModal.addEventListener('click', (e) => {
    if (e.target === closeDealModal) closeDealModal.classList.remove('open');
  });
  document.getElementById('btn-submit-close-deal').addEventListener('click', () => {
    socket.emit('deal:closeCurrent', { amountsM: closeDealAmountsM }, (res) => {
      if (res && !res.ok && res.error) {
        showToast(res.error, 3400, true);
      } else if (res && res.ok) {
        closeDealModal.classList.remove('open');
        const extra = res.isEndgameCheck ? ' — กดทอยเช็คจบเกม!' : res.gameEnded ? ' — 🏆 จบเกมแล้ว!' : '';
        showToast(`🤝 ปิดดีล #${res.dealNumber} & จ่ายเงินลับแล้ว!${extra}`);
      }
    });
  });

  // ==================== LOGS & WALLET ====================
  function renderLogs(logs) {
    const list = document.getElementById('log-list');
    document.getElementById('log-count-badge').textContent = String(logs.length);
    const wasAtBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 30;
    list.innerHTML = '';
    for (const entry of logs) {
      const div = document.createElement('div');
      div.innerHTML = `<span class="log-time">[${entry.time}]</span>${escapeHtml(entry.message)}`;
      list.appendChild(div);
    }
    if (wasAtBottom) list.scrollTop = list.scrollHeight;
  }

  function renderWallet(state) {
    const me = (state.players || []).find((p) => p.id === state.viewerId);
    const total = me?.cashTotal || 0;
    const count = me?.cashCount || 0;

    document.getElementById('my-cash-total').textContent = formatBahtM(total);
    document.getElementById('my-cash-bills').textContent = `💼 ${count} ใบ`;
    document.getElementById('modal-cash-total').textContent = formatBahtM(total);
    document.getElementById('modal-cash-full').textContent = formatBahtFull(total);

    const grid = document.getElementById('bills-grid');
    grid.innerHTML = '';
    const myCash = me?.cash || { 1: 0, 2: 0, 5: 0, 10: 0 };
    for (const asset of state.cashAssets || []) {
      const qty = myCash[asset.value] || 0;
      const card = document.createElement('div');
      card.className = 'bill-card';
      card.innerHTML = `
        <img src="${escapeHtml(asset.path)}" alt="${escapeHtml(asset.label)}" />
        <span class="bill-qty">${formatBahtM(asset.value)} × ${qty} ใบ</span>
      `;
      grid.appendChild(card);
    }

    const lb = document.getElementById('cash-leaderboard');
    if (state.cashRevealed) {
      lb.style.display = 'block';
      const winners = state.winners || [];
      const winnerIds = new Set(winners.map((w) => w.id));
      const heading = document.getElementById('leaderboard-heading');
      heading.textContent =
        winners.length > 1
          ? `🏆 แชมป์ร่วม: ${winners.map((w) => w.name).join(' & ')} (${formatBahtM(winners[0].cashTotal)})`
          : winners.length === 1
          ? `🏆 ผู้ชนะ: 👑 ${winners[0].name} (${formatBahtM(winners[0].cashTotal)})`
          : '🏆 สรุปยอดเงินจบเกม';

      const sorted = [...state.players].sort((a, b) => (b.cashTotal || 0) - (a.cashTotal || 0));
      document.getElementById('leaderboard-rows').innerHTML = sorted
        .map(
          (p, i) => `
          <div class="lb-row">
            <span>${winnerIds.has(p.id) ? '👑 ' : `#${i + 1} `}<strong style="color:${p.color}">${escapeHtml(p.name)}</strong></span>
            <strong style="color:#4ade80">${formatBahtM(p.cashTotal || 0)}</strong>
          </div>`
        )
        .join('');
    } else {
      lb.style.display = 'none';
    }
  }

  // ==================== BUTTON & KEYBOARD BINDINGS ====================
  btnToggleZoom.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!gameState || gameState.bossSpaceIndex < 0) return;
    mapZoomed = !mapZoomed;
    renderMap(gameState);
  });
  mapLens.addEventListener('click', () => {
    if (!gameState || gameState.bossSpaceIndex < 0) return;
    mapZoomed = !mapZoomed;
    renderMap(gameState);
  });

  document.getElementById('btn-opt-roll').addEventListener('click', () => {
    socket.emit('dice:roll', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 3200, true);
    });
  });

  document.getElementById('btn-opt-draw').addEventListener('click', () => {
    socket.emit('turn:drawOptionA', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 3200, true);
    });
  });

  document.getElementById('btn-close-deal').addEventListener('click', openCloseDealModal);

  document.getElementById('btn-declare-fail').addEventListener('click', () => {
    socket.emit('deal:declareFail', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 3200, true);
    });
  });

  document.getElementById('btn-confirm-fail').addEventListener('click', () => {
    socket.emit('deal:confirmFail', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 3200, true);
    });
  });

  document.getElementById('btn-endgame-check').addEventListener('click', () => {
    socket.emit('dice:endgameCheck', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 3200, true);
    });
  });

  document.getElementById('btn-auto-setup').addEventListener('click', () => {
    if (!confirm('เริ่มเกมใหม่ / Auto Setup (แจกตัวละครและไพ่คนละ 5 ใบ)?')) return;
    socket.emit('game:autoSetup', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 3200, true);
    });
  });

  document.getElementById('btn-undo').addEventListener('click', () => socket.emit('game:undo'));

  document.getElementById('btn-copy-room').addEventListener('click', async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(currentRoomId)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast(`📋 คัดลอกลิงก์ห้อง ${currentRoomId} แล้ว`);
    } catch {
      showToast(`รหัสห้อง: ${currentRoomId}`);
    }
  });

  document.getElementById('btn-leave-room').addEventListener('click', () => {
    if (!confirm('ออกจากห้องกลับหน้า Hub?')) return;
    isLeavingRoom = true;
    localStorage.removeItem('itb_roomId');
    socket.emit('room:leave', {}, () => {
      window.location.href = '/';
    });
    setTimeout(() => { window.location.href = '/'; }, 600);
  });

  document.getElementById('btn-close-room').addEventListener('click', () => {
    if (!confirm('ปิดห้องนี้ทันทีและพาทุกคนกลับหน้า Hub?')) return;
    isLeavingRoom = true;
    localStorage.removeItem('itb_roomId');
    socket.emit('room:close', {}, (res) => {
      if (res && !res.ok && res.error) {
        isLeavingRoom = false;
        showToast(res.error, 3200, true);
      } else {
        window.location.href = '/';
      }
    });
  });

  document.getElementById('btn-toggle-log').addEventListener('click', () => {
    actionLogEl.style.display = actionLogEl.style.display === 'none' ? 'flex' : 'none';
  });
  document.getElementById('log-toggle').addEventListener('click', () => {
    actionLogEl.style.display = 'none';
  });

  document.getElementById('btn-rules').addEventListener('click', () => rulesModal.classList.add('open'));
  document.getElementById('btn-close-rules').addEventListener('click', () => rulesModal.classList.remove('open'));
  rulesModal.addEventListener('click', (e) => { if (e.target === rulesModal) rulesModal.classList.remove('open'); });

  document.getElementById('btn-open-wallet').addEventListener('click', () => walletModal.classList.add('open'));
  document.getElementById('btn-close-wallet').addEventListener('click', () => walletModal.classList.remove('open'));
  walletModal.addEventListener('click', (e) => { if (e.target === walletModal) walletModal.classList.remove('open'); });

  document.querySelectorAll('[data-exchange]').forEach((btn) => {
    btn.addEventListener('click', () => {
      socket.emit('bank:action', { action: btn.dataset.exchange }, (res) => {
        if (res && !res.ok && res.error) showToast(res.error, 2800, true);
        else showToast('🔄 แลกธนบัตรแล้ว');
      });
    });
  });

  const muteBtn = document.getElementById('btn-mute');
  muteBtn.addEventListener('click', () => {
    if (!window.SoundFX) return;
    const muted = window.SoundFX.toggleMute();
    muteBtn.textContent = muted ? '🔇' : '🔊';
  });

  document.getElementById('btn-sync').addEventListener('click', () => {
    socket.emit('room:sync');
    showToast('🔄 ซิงค์สถานะแล้ว', 1400);
  });

  window.addEventListener('pointerdown', (e) => {
    if (e.button === 2) {
      rightMouseDown = true;
      updateZoomOverlay();
    }
  });
  window.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.table-main') || e.target.closest('.bottom-dock') || e.target.closest('.opponents-bar')) {
      e.preventDefault();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.code === 'Escape') {
      closeCharPicker();
      closeDealModal.classList.remove('open');
      walletModal.classList.remove('open');
      rulesModal.classList.remove('open');
      actionLogEl.style.display = 'none';
    } else if (e.code === 'Space') {
      e.preventDefault();
      if (!spaceDown) {
        spaceDown = true;
        updateZoomOverlay();
      }
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      spaceDown = false;
      updateZoomOverlay();
    }
  });

  // ==================== SOCKET SYNC & ALERTS ====================
  const syncBtnEl = document.getElementById('btn-sync');
  socket.on('connect', () => {
    syncBtnEl.textContent = '🟢';
    if (!isLeavingRoom && hasJoinedOnce && currentRoomId && myName) {
      socket.emit('room:join', { roomId: currentRoomId, playerId: myPlayerId, name: myName });
    }
  });
  socket.on('disconnect', () => { syncBtnEl.textContent = '🟡'; });
  socket.on('room:state', (state) => {
    if (isLeavingRoom) return;
    syncBtnEl.textContent = '🟢';
    renderState(state);
  });
  socket.on('room:closed', (payload) => {
    isLeavingRoom = true;
    hasJoinedOnce = false;
    showToast((payload && payload.message) || '🚪 ห้องถูกปิดแล้ว', 2400, true);
    setTimeout(() => { window.location.href = '/'; }, 800);
  });
  socket.on('room:alert', (alert) => {
    if (!alert) return;
    if (alert.kind === 'turn_change') {
      const isMeNext = Boolean(alert.nextPlayerId && alert.nextPlayerId === myPlayerId);
      const text = isMeNext && alert.personalMessage ? alert.personalMessage : alert.message;
      if (text) showToast(text, isMeNext ? 3200 : 2400, false);
      if (isMeNext && window.SoundFX) window.SoundFX.play('cash');
      return;
    }
    const isVictim = Boolean(alert.victimId && alert.victimId === myPlayerId);
    const text = isVictim && alert.victimMessage ? alert.victimMessage : alert.message;
    const isUrgent = isVictim || ['steal', 'deal_failed', 'boss_steal', 'stop', 'travel'].includes(alert.kind);
    if (text) showToast(text, isUrgent ? 3600 : 2600, isUrgent);
    if (alert.kind === 'stop') showEventFlash(text, 'stop');
    else if (alert.kind === 'boss_steal') showEventFlash(text, 'boss');
    else if (alert.kind === 'travel') showEventFlash(text, 'travel');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && hasJoinedOnce && !isLeavingRoom) {
      if (socket.connected) socket.emit('room:sync');
      else socket.connect();
    }
  });
  setInterval(() => {
    if (document.visibilityState === 'visible' && hasJoinedOnce && !isLeavingRoom && currentRoomId && socket.connected) {
      socket.emit('room:syncIfStale', { version: lastStateVersion });
    }
  }, 3000);

  initJoinFlow();
})();
