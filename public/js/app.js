'use strict';

(function () {
  const STAGE_W = 1280;
  const STAGE_H = 700;

  const socket = io({
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 600,
    reconnectionDelayMax: 3000,
    timeout: 15000,
  });

  // State
  let gameState = null;
  let lastStateVersion = 0;
  let hasJoinedOnce = false;
  let isLeavingRoom = false;
  let myPlayerId = localStorage.getItem('itb_playerId') || '';
  let myName = localStorage.getItem('itb_name') || '';
  let currentRoomId = '';
  let lastDiceSeq = 0;
  let didAutoOpenGameOver = false;

  // Close Deal Share Draft
  let closeDealShares = {};

  // Viewport transform
  const view = { scale: 1, tx: 0, ty: 0 };

  // Interaction state
  let spaceDown = false;
  let rightMouseDown = false;
  let hoveredItem = null;
  let activeDrag = null;
  let lastCursorEmit = 0;
  let lastMoveEmit = 0;

  // DOM refs
  const viewport = document.getElementById('viewport');
  const stage = document.getElementById('table-stage');
  const objectsLayer = document.getElementById('objects-layer');
  const cursorsLayer = document.getElementById('cursors-layer');
  const handBar = document.getElementById('hand-bar');
  const handCardsEl = document.getElementById('hand-cards');
  const discardZoneEl = document.getElementById('discard-zone');
  const dragGhost = document.getElementById('drag-ghost');
  const dragGhostTip = document.getElementById('drag-ghost-tip');
  const zoomOverlay = document.getElementById('zoom-overlay');
  const zoomImg = document.getElementById('zoom-img');
  const zoomTitle = document.getElementById('zoom-title');

  const joinModal = document.getElementById('join-modal');
  const joinForm = document.getElementById('join-form');
  const inputName = document.getElementById('input-name');
  const inputRoom = document.getElementById('input-room');
  const closeDealModal = document.getElementById('close-deal-modal');
  const walletModal = document.getElementById('wallet-modal');
  const rulesModal = document.getElementById('rules-modal');
  const toastEl = document.getElementById('toast');

  // ==================== UTILITIES ====================
  let toastTimer = null;
  function showToast(msg, durationMs = 2800, isAlert = false) {
    toastEl.textContent = msg;
    toastEl.style.borderColor = isAlert ? '#ef4444' : 'var(--accent)';
    toastEl.style.background = isAlert ? 'rgba(69, 10, 10, 0.96)' : 'rgba(15, 23, 36, 0.96)';
    toastEl.style.color = isAlert ? '#fecaca' : '#fde68a';
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), durationMs);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function applyTransform() {
    stage.style.transform = `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})`;
    document.getElementById('btn-zoom-reset').textContent = `${Math.round(view.scale * 100)}%`;
  }

  function fitStageToViewport() {
    const rect = viewport.getBoundingClientRect();
    const topClearance = 56;
    const padX = 16;
    const padBottom = 14;
    const availW = Math.max(300, rect.width - padX * 2);
    const availH = Math.max(240, rect.height - topClearance - padBottom);
    const scaleX = availW / STAGE_W;
    const scaleY = availH / STAGE_H;
    view.scale = Math.max(0.35, Math.min(1.4, Math.min(scaleX, scaleY)));
    view.tx = (rect.width - STAGE_W * view.scale) / 2;
    view.ty = topClearance + (availH - STAGE_H * view.scale) / 2;
    applyTransform();
  }

  function clientToStagePct(clientX, clientY) {
    const rect = viewport.getBoundingClientRect();
    const sx = (clientX - rect.left - view.tx) / view.scale;
    const sy = (clientY - rect.top - view.ty) / view.scale;
    return { x: (sx / STAGE_W) * 100, y: (sy / STAGE_H) * 100 };
  }

  function isPointOverDiscard(xPct, yPct) {
    if (!gameState || !gameState.zones) return false;
    const z = gameState.zones.discard;
    return xPct >= z.x - z.w / 2 && xPct <= z.x + z.w / 2 && yPct >= z.y - z.h / 2 && yPct <= z.y + z.h / 2;
  }

  function isClientOverHandBar(clientY) {
    const rect = handBar.getBoundingClientRect();
    return clientY >= rect.top - 10;
  }

  // ==================== HOVER-TO-ZOOM ====================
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
    socket.emit(
      'room:join',
      { roomId, playerId: myPlayerId || undefined, name },
      (res) => {
        if (!res || !res.ok) {
          showToast(res?.error || 'ไม่สามารถเข้าห้องได้', 3500, true);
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
        fitStageToViewport();
      }
    );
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

    document.getElementById('room-code-text').textContent = state.roomId;
    document.getElementById('btn-auto-setup').style.display = state.isHost ? 'inline-flex' : 'none';
    const closeRoomBtn = document.getElementById('btn-close-room');
    if (closeRoomBtn) closeRoomBtn.style.display = state.isHost ? 'inline-flex' : 'none';

    const hdrDealNum = document.getElementById('hdr-deal-num');
    const hdrDealVal = document.getElementById('hdr-deal-val');
    if (hdrDealNum && hdrDealVal) {
      if (state.nextDeal) {
        hdrDealNum.textContent = `#${state.nextDeal.dealNumber}/15`;
        hdrDealVal.textContent = `$${state.nextDeal.shareValue}M/หุ้น`;
      } else {
        hdrDealNum.textContent = '15/15';
        hdrDealVal.textContent = 'ครบแล้ว';
      }
    }

    // Highlight active space on the 600x600 board (board covers x: 26.5625%..73.4375%, y: 5.6428%..91.3571%)
    const activeRing = document.getElementById('board-active-ring');
    if (activeRing) {
      if (state.currentSpace && state.bossSpaceIndex >= 0) {
        const bx = ((state.currentSpace.x - 26.5625) / 46.875) * 100;
        const by = ((state.currentSpace.y - 5.6428) / 85.7143) * 100;
        activeRing.style.display = 'block';
        activeRing.style.left = `${bx}%`;
        activeRing.style.top = `${by}%`;
      } else {
        activeRing.style.display = 'none';
      }
    }

    const undoBtn = document.getElementById('btn-undo');
    const undoAvail = state.undoAvailable || 0;
    document.getElementById('undo-count').textContent = `(${undoAvail})`;
    undoBtn.disabled = undoAvail === 0;

    // Dice display
    const diceBadge = document.getElementById('btn-roll-dice');
    const diceNumEl = document.getElementById('dice-num');
    diceNumEl.textContent = state.dice?.value || 6;
    if (state.dice && state.dice.rollSeq !== lastDiceSeq) {
      lastDiceSeq = state.dice.rollSeq;
      diceBadge.classList.remove('rolling');
      void diceBadge.offsetWidth;
      diceBadge.classList.add('rolling');
    }

    // Turn Banner & Phase Controls
    const turnBanner = document.getElementById('turn-banner');
    const turnDot = document.getElementById('turn-dot');
    const turnText = document.getElementById('turn-text');
    const spacePill = document.getElementById('space-info-pill');

    const btnOptDraw = document.getElementById('btn-opt-draw');
    const btnOptRoll = document.getElementById('btn-opt-roll');
    const btnCloseDeal = document.getElementById('btn-close-deal');
    const btnDeclareFail = document.getElementById('btn-declare-fail');
    const btnConfirmFail = document.getElementById('btn-confirm-fail');
    const btnStopBoss = document.getElementById('btn-stop-boss');
    const btnStopRec = document.getElementById('btn-stop-rec');
    const btnEndgame = document.getElementById('btn-endgame-check');

    const isMyTurn = Boolean(state.currentTurnPlayerId && state.currentTurnPlayerId === state.viewerId);
    const isBoss = Boolean(state.currentBossId && state.currentBossId === state.viewerId);
    const ts = state.turnState || { phase: 'choose_turn' };
    const phase = ts.phase || 'choose_turn';
    const canRollOptionB = isMyTurn && phase === 'choose_turn' && !state.gameEnded;

    diceBadge.disabled = !canRollOptionB;
    diceBadge.style.opacity = canRollOptionB ? '1' : '0.45';
    diceBadge.classList.toggle('your-turn-pulse', canRollOptionB);

    turnBanner.classList.toggle('my-turn', isMyTurn || isBoss);
    if (state.gameEnded) {
      turnDot.style.background = '#4ade80';
      const winNames = (state.winners || []).map((w) => w.name).join(' & ');
      const topCash = state.winners?.[0]?.cashTotal || 0;
      turnText.textContent =
        (state.winners || []).length > 1
          ? `🏆 จบเกม! ครองแชมป์ร่วมกัน: ${winNames} ($${topCash}M)`
          : `🏆 จบเกม! ผู้ชนะคือ 👑 ${winNames || '-'} ($${topCash}M)`;
      if (!didAutoOpenGameOver) {
        didAutoOpenGameOver = true;
        walletModal.classList.add('open');
      }
    } else {
      didAutoOpenGameOver = false;
      turnDot.style.background = state.currentTurnPlayerColor || '#f59e0b';
      if (phase === 'choose_turn') {
        turnText.textContent = isMyTurn
          ? `🎯 เทิร์นของคุณ! เลือก 1 อย่าง: จั่ว 3 ใบ หรือ ทอยเต๋าเปิดดีล`
          : `⏳ เทิร์นของ ${state.currentTurnPlayerName || '...'} — กำลังเลือกจั่ว 3 ใบ หรือ ทอยเปิดดีล`;
      } else if (phase === 'discard_excess') {
        turnText.textContent = isMyTurn
          ? `✋ การ์ดเกิน 12 ใบ! ลากลงกองทิ้ง หรือคลิกการ์ดในมือเพื่อทิ้งให้ครบ ${ts.discardRequired} ใบ`
          : `✋ ${state.currentTurnPlayerName} กำลังทิ้งการ์ดเกิน 12 ใบ (${ts.discardRequired} ใบ)`;
      } else if (phase === 'negotiation') {
        const stolenNote =
          state.currentBossId && state.currentBossId !== state.currentTurnPlayerId
            ? ` (เจ้าของเทิร์น: ${state.currentTurnPlayerName})`
            : '';
        turnText.textContent = `🤝 ช่วงเจรจาดีล — 👑 บอส: ${state.currentBossName || state.currentTurnPlayerName}${stolenNote}`;
      } else if (phase === 'fail_pending') {
        turnText.textContent = `⚠️ บอส ${state.currentBossName} ประกาศล้มดีล! จังหวะสุดท้าย: ลาก I'm the Boss! ลงโต๊ะชิงทำต่อได้เลย`;
      } else if (phase === 'endgame_check') {
        const maxFace = Math.max(1, (ts.closedDealNumber || 10) - 9);
        turnText.textContent = `🎲 ปิดดีล #${ts.closedDealNumber} แล้ว — ทอยเช็คจบเกม! (ออก 1${maxFace > 1 ? `–${maxFace}` : ''} จบเกม)`;
      }
    }

    // Space Requirement Pill during negotiation / fail_pending
    if ((phase === 'negotiation' || phase === 'fail_pending') && state.currentSpace && state.nextDeal) {
      const sp = state.currentSpace;
      const d = state.nextDeal;
      spacePill.style.display = 'block';
      spacePill.innerHTML = `📍 <strong>${escapeHtml(sp.label)}</strong> • ${escapeHtml(sp.reqSummary)} • <strong style="color:#4ade80">${sp.shares} หุ้น × $${d.shareValue}M = $${sp.shares * d.shareValue}M</strong> (ดีล #${d.dealNumber})`;
    } else {
      spacePill.style.display = 'none';
    }

    btnOptDraw.style.display = isMyTurn && phase === 'choose_turn' && !state.gameEnded ? 'inline-flex' : 'none';
    btnOptRoll.style.display = isMyTurn && phase === 'choose_turn' && !state.gameEnded ? 'inline-flex' : 'none';
    btnCloseDeal.style.display = (isBoss || state.isHost) && phase === 'negotiation' ? 'inline-flex' : 'none';
    btnDeclareFail.style.display = (isBoss || state.isHost) && phase === 'negotiation' ? 'inline-flex' : 'none';
    btnConfirmFail.style.display = (isBoss || state.isHost) && phase === 'fail_pending' ? 'inline-flex' : 'none';
    btnStopBoss.style.display = phase === 'negotiation' && (ts.bossHistoryCount || 0) > 0 ? 'inline-flex' : 'none';
    btnStopRec.style.display = phase === 'negotiation' && Boolean(ts.lastRecruitment) ? 'inline-flex' : 'none';
    btnEndgame.style.display =
      (isBoss || isMyTurn || state.isHost) && ts.endgameCheckPending ? 'inline-flex' : 'none';

    // Deck & Discard counts + Deck draw button enablement
    document.getElementById('deck-count-pill').textContent = state.deckCount;
    document.getElementById('discard-count-text').textContent = state.discardCount;
    const canDrawOptionA = isMyTurn && phase === 'choose_turn' && !state.gameEnded && (state.deckCount > 0 || state.discardCount > 0);
    document.getElementById('btn-draw-deck').style.opacity = canDrawOptionA ? '1' : '0.6';
    document.getElementById('btn-draw-3').disabled = !canDrawOptionA;
    document.getElementById('btn-hand-draw-3').disabled = !canDrawOptionA;

    renderPlayers(state);
    renderTableObjects(state);
    renderInvestorPanels(state);
    renderHand(state);
    renderLogs(state.logs || []);
    renderWallet(state);
  }

  function renderPlayers(state) {
    const strip = document.getElementById('players-strip');
    strip.innerHTML = '';
    const maxHand = state.maxHandSize || 12;
    for (const p of state.players) {
      const chip = document.createElement('div');
      chip.className = `player-chip${p.connected ? '' : ' offline'}${p.id === state.viewerId ? ' is-me' : ''}${p.isActiveTurn ? ' active-turn' : ''}${p.isCurrentBoss ? ' is-boss' : ''}`;
      const cashText =
        state.cashRevealed && typeof p.cashTotal === 'number'
          ? `<span class="player-stat revealed">💰 $${p.cashTotal}M</span>`
          : `<span class="player-stat" title="จำนวนใบแบงก์คว่ำหน้า">💵 ${p.cashCount} ใบ</span>`;
      const invBadges =
        p.ownedInvs && p.ownedInvs.length > 0
          ? p.ownedInvs
              .map(
                (i) =>
                  `<span class="p-clan-dot${i.code === 'A' ? ' dark' : ''}${i.isTraveling ? ' traveling' : ''}" style="background:${i.hex}" title="ป้ายตระกูล ${i.code}${i.isTraveling ? ' (กำลังไปเที่ยว)' : ''}">${i.code}${i.isTraveling ? '✈️' : ''}</span>`
              )
              .join('')
          : '';
      const rolePrefix = `${p.isActiveTurn ? '🎯 ' : ''}${p.isCurrentBoss ? '👑 ' : ''}`;
      chip.innerHTML = `
        <span class="player-dot" style="background:${p.color}"></span>
        <span style="font-weight:700">${rolePrefix}${escapeHtml(p.name)}</span>
        ${invBadges}
        <span class="player-stat" title="การ์ดในมือ (ลิมิตจบเทิร์น ${maxHand} ใบ)">🃏 ${p.handCount}/${maxHand}</span>
        ${cashText}
      `;
      strip.appendChild(chip);
    }
  }

  function renderInvestorPanels(state) {
    const investors = state.investors || [];
    const marketGrid = document.getElementById('market-grid');
    const myList = document.getElementById('my-investors-list');
    const availCountEl = document.getElementById('market-avail-count');
    const myCountEl = document.getElementById('my-inv-count');

    const availableCount = investors.filter((i) => !i.ownerId).length;
    availCountEl.textContent = `ว่าง ${availableCount}/${investors.length}`;

    const myInvs = investors.filter((i) => i.ownerId === state.viewerId);
    myCountEl.textContent = `${myInvs.length} ป้าย`;

    const inNegotiation = state.turnState?.phase === 'negotiation';

    marketGrid.innerHTML = '';
    for (const inv of investors) {
      const isMine = inv.ownerId === state.viewerId;
      const isFree = !inv.ownerId;
      const card = document.createElement('div');
      card.className = `market-card${isFree ? ' available' : ''}${isMine ? ' owned-me' : ''}${inv.isTraveling ? ' traveling' : ''}`;

      const ownerHtml = isFree
        ? `<div class="market-owner free">ว่าง • ดึงตัวได้</div>`
        : `<div class="market-owner" style="background:${inv.ownerColor}33;color:#f8fafc;border:1px solid ${inv.ownerColor}">${isMine ? 'ของฉัน' : escapeHtml(inv.ownerName)}</div>`;

      const travelBtn = inNegotiation
        ? `<button data-toggle-travel="${inv.id}" title="${inv.isTraveling ? 'ปลดสถานะ Travel (กรณีโดน STOP!)' : 'ติดสถานะ Travel (สำหรับ Travel Wild ?)'}" style="flex:0 0 24px;${inv.isTraveling ? 'background:#dc2626;border-color:#fca5a5;' : ''}">✈️</button>`
        : '';
      const hostBtn = state.isHost
        ? `<button data-claim-inv="${inv.id}" title="เฉพาะ Host: จัดสรรป้ายฉุกเฉิน" style="flex:0 0 22px;">👑</button>`
        : '';

      const btnsHtml = isMine
        ? `<div class="market-btns">${travelBtn}</div>`
        : `<div class="market-btns">
             <button class="buy-rec" data-buy-inv="${inv.id}" ${inNegotiation ? '' : 'disabled'} title="ใช้ชุด Recruitment 3 ใบดึงป้ายตระกูลนี้ถาวร (เฉพาะช่วงเจรจา)">ดึง Rec×3</button>
             ${travelBtn}
             ${hostBtn}
           </div>`;

      card.innerHTML = `
        ${inv.isTraveling ? '<span class="market-travel-tag">✈️ ไปเที่ยว</span>' : ''}
        <img src="${inv.path}" alt="${escapeHtml(inv.label)}" draggable="false" />
        ${ownerHtml}
        ${btnsHtml}
      `;

      const imgEl = card.querySelector('img');
      imgEl.addEventListener('pointerenter', () => {
        hoveredItem = {
          type: 'investor',
          id: inv.id,
          title: `${inv.label} (${inv.ownerName ? 'ของ ' + inv.ownerName : 'ป้ายว่างกลางโต๊ะ'}${inv.isTraveling ? ' • ✈️ ติด Travel' : ''})`,
          imageUrl: inv.path,
          canFlip: false,
        };
        updateZoomOverlay();
      });
      imgEl.addEventListener('pointerleave', () => {
        if (hoveredItem && hoveredItem.id === inv.id) {
          hoveredItem = null;
          updateZoomOverlay();
        }
      });

      marketGrid.appendChild(card);
    }

    // My Owned Clan Tiles (Bottom Left — draggable onto table to show in negotiation!)
    myList.innerHTML = '';
    if (myInvs.length === 0) {
      myList.innerHTML = '<div class="my-inv-empty">ยังไม่มีป้าย (ดึงด้วย Rec×3 ได้)</div>';
    } else {
      for (const inv of myInvs) {
        const isOnTable = Boolean(state.objects && state.objects[inv.id] && state.objects[inv.id].zone === 'table');
        const el = document.createElement('div');
        el.className = `my-inv-card${isOnTable ? ' on-table' : ''}${inv.isTraveling ? ' traveling' : ''}`;
        el.title = inv.isTraveling
          ? '✈️ ป้ายนี้กำลังติด Travel (ร่วมดีลนี้ไม่ได้)'
          : isOnTable
          ? 'วางโชว์อยู่บนโต๊ะแล้ว (ลากกลับลงมาเพื่อเก็บ)'
          : 'ลากขึ้นโต๊ะเพื่อโชว์ร่วมดีลได้';
        el.innerHTML = `
          <img src="${inv.path}" alt="${escapeHtml(inv.label)}" draggable="false" />
          ${inv.isTraveling ? '<span class="market-travel-tag">✈️ เที่ยว</span>' : isOnTable ? '<span class="my-inv-ontable-tag">📍 บนโต๊ะ</span>' : ''}
        `;
        el.addEventListener('pointerenter', () => {
          hoveredItem = {
            type: 'investor',
            id: `my_${inv.id}`,
            title: `${inv.label} (ป้ายตระกูลของคุณ${inv.isTraveling ? ' • ✈️ ติด Travel' : ''})`,
            imageUrl: inv.path,
            canFlip: false,
          };
          updateZoomOverlay();
        });
        el.addEventListener('pointerleave', () => {
          if (hoveredItem && hoveredItem.id === `my_${inv.id}`) {
            hoveredItem = null;
            updateZoomOverlay();
          }
        });
        el.addEventListener('pointerdown', (e) => {
          if (e.button !== 0 || inv.isTraveling) return;
          e.stopPropagation();
          activeDrag = {
            mode: 'investor_dock',
            investorId: inv.id,
            imageUrl: inv.path,
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            started: false,
          };
        });
        myList.appendChild(el);
      }
    }
  }

  function renderTableObjects(state) {
    const existingEls = new Map();
    for (const child of objectsLayer.children) existingEls.set(child.dataset.id, child);

    const activeIds = new Set();
    const playerColorMap = Object.fromEntries(state.players.map((p) => [p.id, p.color]));

    for (const obj of Object.values(state.objects)) {
      activeIds.add(obj.id);
      let el = existingEls.get(obj.id);
      const isLocallyDragging = activeDrag && activeDrag.mode === 'table' && activeDrag.objectId === obj.id;

      if (!el) {
        el = document.createElement('div');
        el.className = `table-obj type-${obj.type}`;
        el.dataset.id = obj.id;
        el.dataset.type = obj.type;
        el.innerHTML = `<img draggable="false" alt="" /><div class="lock-ring"></div><div class="obj-meta"></div>`;
        bindTableObjectEvents(el, obj.id);
        objectsLayer.appendChild(el);
      }

      const imgUrl = obj.type === 'card' ? (obj.faceUp ? obj.frontImage : obj.backImage) : obj.imageUrl;
      const img = el.querySelector('img');
      if (img.getAttribute('src') !== imgUrl) img.setAttribute('src', imgUrl);

      const metaEl = el.querySelector('.obj-meta');
      if (metaEl) {
        if (obj.type === 'investor' && obj.ownerName) {
          const badgeKey = `inv:${obj.ownerName}:${obj.ownerColor}:${obj.isTraveling}`;
          if (metaEl.dataset.key !== badgeKey) {
            metaEl.dataset.key = badgeKey;
            metaEl.innerHTML = `<span class="obj-badge investor-owner" style="background:${obj.isTraveling ? '#dc2626' : obj.ownerColor || '#334155'}">${obj.isTraveling ? '✈️ เที่ยว • ' : ''}${escapeHtml(obj.ownerName)}</span>`;
          }
        } else if (obj.type === 'card' && obj.zone === 'table') {
          const who = obj.lastOwnerName ? ` (${obj.lastOwnerName})` : '';
          const badgeKey = `card:committed:${who}`;
          if (metaEl.dataset.key !== badgeKey) {
            metaEl.dataset.key = badgeKey;
            metaEl.innerHTML = `<span class="obj-badge card-used" title="เล่นแล้ว — ทิ้งลงกองทิ้งเมื่อจบดีล ห้ามเก็บคืนมือ">🔒 ใช้แล้ว${escapeHtml(who)}</span>`;
          }
        } else if (metaEl.dataset.key) {
          metaEl.dataset.key = '';
          metaEl.innerHTML = '';
        }
      }

      if (!isLocallyDragging) {
        el.style.left = `${obj.x}%`;
        el.style.top = `${obj.y}%`;
      }
      el.style.zIndex = obj.zIndex || 10;

      const ring = el.querySelector('.lock-ring');
      if (obj.lockedBy) {
        ring.style.borderColor = playerColorMap[obj.lockedBy] || '#f59e0b';
        el.classList.toggle('locked-other', obj.lockedBy !== myPlayerId);
      } else {
        ring.style.borderColor = 'transparent';
        el.classList.remove('locked-other');
      }
    }

    for (const [id, el] of existingEls.entries()) {
      if (!activeIds.has(id)) el.remove();
    }
  }

  function bindTableObjectEvents(el, objectId) {
    el.addEventListener('pointerenter', () => {
      if (!gameState) return;
      const obj = gameState.objects[objectId];
      if (!obj) return;
      const imgUrl = obj.type === 'card' ? (obj.faceUp ? obj.frontImage : obj.backImage) : obj.imageUrl;
      hoveredItem = {
        type: obj.type,
        id: obj.id,
        title: obj.title,
        imageUrl: imgUrl,
        canFlip: obj.type === 'card',
      };
      updateZoomOverlay();
    });

    el.addEventListener('pointerleave', () => {
      if (hoveredItem && hoveredItem.id === objectId) {
        hoveredItem = null;
        updateZoomOverlay();
      }
    });

    el.addEventListener('pointerdown', (e) => {
      if (e.button === 2 || e.button === 1 || spaceDown) return;
      e.stopPropagation();
      if (!gameState) return;
      const obj = gameState.objects[objectId];
      if (!obj) return;
      if (obj.lockedBy && obj.lockedBy !== myPlayerId) {
        showToast('เพื่อนกำลังหยิบชิ้นนี้อยู่');
        return;
      }

      const startPct = clientToStagePct(e.clientX, e.clientY);
      const offsetX = obj.x - startPct.x;
      const offsetY = obj.y - startPct.y;

      socket.emit('object:lock', { objectId }, (res) => {
        if (!res || !res.ok) {
          el.classList.remove('dragging');
          if (activeDrag && activeDrag.objectId === objectId) activeDrag = null;
          if (res && res.error) showToast(res.error, 3200, true);
          return;
        }
        el.style.zIndex = res.zIndex;
      });

      el.classList.add('dragging');
      el.setPointerCapture(e.pointerId);

      activeDrag = {
        mode: 'table',
        objectId,
        objType: obj.type,
        el,
        pointerId: e.pointerId,
        offsetX,
        offsetY,
        curX: obj.x,
        curY: obj.y,
      };
      updateZoomOverlay();
    });
  }

  function renderHand(state) {
    const hand = state.myHand || [];
    const maxHand = state.maxHandSize || 12;
    const recCount = hand.filter((c) => c.cardType === 'RECRUITMENT').length;
    const isMyTurn = state.currentTurnPlayerId === state.viewerId;
    const isDiscardMode = isMyTurn && state.turnState?.phase === 'discard_excess';

    const limitPill = document.getElementById('hand-limit-pill');
    limitPill.textContent = `${hand.length} / ${maxHand} ใบ`;
    limitPill.className = 'hand-limit-pill' + (hand.length > maxHand ? ' full' : hand.length >= maxHand ? ' warn' : '');

    document.getElementById('rec-count-pill').textContent = `Rec: ${recCount}/3`;
    const hintInline = document.getElementById('hand-hint-inline');
    if (isDiscardMode) {
      hintInline.textContent = `🗑️ คลิกการ์ดเพื่อทิ้งให้เหลือ 12 ใบ (ต้องทิ้งอีก ${state.turnState.discardRequired} ใบ)`;
      hintInline.style.color = '#fca5a5';
    } else if (state.turnState?.phase === 'negotiation') {
      hintInline.textContent = '✨ ลากการ์ดขึ้นโต๊ะเพื่อเล่น (ลงแล้วทิ้งกองทิ้งเสมอ)';
      hintInline.style.color = '#fde68a';
    } else if (state.turnState?.phase === 'fail_pending') {
      hintInline.textContent = "👑 จังหวะสุดท้าย! ลาก I'm the Boss! ลงโต๊ะเพื่อชิงบอสทำต่อ";
      hintInline.style.color = '#fde68a';
    } else {
      hintInline.textContent = 'เล่นการ์ดได้เฉพาะช่วงเจรจาดีลเท่านั้น';
      hintInline.style.color = '#94a3b8';
    }

    handCardsEl.innerHTML = '';
    if (hand.length === 0) {
      handCardsEl.innerHTML = '<div class="hand-empty">ไม่มีการ์ดในมือ (จั่วเพิ่มได้เมื่อถึงเทิร์นตัวเองแล้วเลือกทางเลือก A: จั่ว 3 ใบ)</div>';
      return;
    }

    const typeOrder = { CLAN: 1, IM_THE_BOSS: 2, TRAVEL_SPECIFIC: 3, TRAVEL_WILD: 4, RECRUITMENT: 5, STOP: 6 };
    const sortedHand = [...hand].sort((a, b) => {
      const ta = typeOrder[a.cardType] || 99;
      const tb = typeOrder[b.cardType] || 99;
      if (ta !== tb) return ta - tb;
      return String(a.title || '').localeCompare(String(b.title || ''));
    });

    const inNeg = state.turnState?.phase === 'negotiation';
    const ribbonFor = (c) => {
      if (c.cardType === 'CLAN') return { text: `ญาติ ${c.investorCode || ''}`, bg: 'rgba(16, 185, 129, 0.92)' };
      if (c.cardType === 'IM_THE_BOSS') return { text: '👑 BOSS!', bg: 'rgba(217, 119, 6, 0.94)' };
      if (c.cardType === 'TRAVEL_SPECIFIC') return { text: `✈️ ${c.investorCode || ''}`, bg: 'rgba(3, 105, 161, 0.92)' };
      if (c.cardType === 'TRAVEL_WILD') return { text: '✈️ Wild', bg: 'rgba(3, 105, 161, 0.92)' };
      if (c.cardType === 'RECRUITMENT') return { text: 'Rec ×3', bg: 'rgba(133, 77, 14, 0.92)' };
      if (c.cardType === 'STOP') return { text: '🛑 STOP!', bg: 'rgba(185, 28, 28, 0.94)' };
      return { text: c.title || '', bg: 'rgba(9, 14, 22, 0.9)' };
    };

    for (const card of sortedHand) {
      const cardEl = document.createElement('div');
      cardEl.className = `hand-card${isDiscardMode ? ' discard-mode' : inNeg ? ' in-negotiation' : ''}`;
      cardEl.dataset.cardId = card.id;
      const rib = ribbonFor(card);
      cardEl.innerHTML = `
        <img src="${card.frontImage}" alt="${escapeHtml(card.title)}" draggable="false" />
        <span class="hand-card-ribbon" style="background:${isDiscardMode ? '#dc2626' : rib.bg}">${escapeHtml(isDiscardMode ? '🗑️ คลิกทิ้ง' : rib.text)}</span>
      `;

      cardEl.addEventListener('pointerenter', () => {
        hoveredItem = {
          type: 'hand_card',
          id: card.id,
          title: `${card.title} (ในมือคุณ)`,
          imageUrl: card.frontImage,
          canFlip: false,
        };
        updateZoomOverlay();
      });
      cardEl.addEventListener('pointerleave', () => {
        if (hoveredItem && hoveredItem.id === card.id) {
          hoveredItem = null;
          updateZoomOverlay();
        }
      });

      if (isDiscardMode) {
        cardEl.addEventListener('click', () => {
          socket.emit('hand:playCard', { cardId: card.id, toDiscard: true }, (res) => {
            if (res && !res.ok && res.error) showToast(res.error, 3000, true);
          });
        });
      }

      cardEl.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        activeDrag = {
          mode: 'hand',
          cardId: card.id,
          cardTitle: card.title,
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          started: false,
        };
      });

      handCardsEl.appendChild(cardEl);
    }
  }

  function renderLogs(logs) {
    const list = document.getElementById('log-list');
    const badge = document.getElementById('log-count-badge');
    if (badge) badge.textContent = String(logs.length);
    const wasAtBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 30;
    list.innerHTML = '';
    for (const entry of logs) {
      const div = document.createElement('div');
      div.className = `log-item type-${entry.type || 'info'}`;
      div.innerHTML = `<span class="log-time">[${entry.time}]</span>${escapeHtml(entry.message)}`;
      list.appendChild(div);
    }
    if (wasAtBottom) list.scrollTop = list.scrollHeight;
  }

  function renderWallet(state) {
    const me = state.players.find((p) => p.id === state.viewerId);
    const total = me?.cashTotal || 0;
    const count = me?.cashCount || 0;

    document.getElementById('my-cash-total').textContent = `$${total}M`;
    document.getElementById('my-cash-bills').textContent = `${count} ใบ (เห็นคนเดียว)`;
    document.getElementById('modal-cash-total').textContent = `$${total}M`;

    const grid = document.getElementById('bills-grid');
    grid.innerHTML = '';
    const myCash = me?.cash || { 1: 0, 2: 0, 5: 0, 10: 0 };
    for (const asset of state.cashAssets || []) {
      const qty = myCash[asset.value] || 0;
      const card = document.createElement('div');
      card.className = 'bill-card';
      card.innerHTML = `
        <img src="${asset.path}" alt="${escapeHtml(asset.label)}" />
        <div class="bill-row" style="justify-content:center;">
          <span class="bill-qty">$${asset.value}M × ${qty} ใบ</span>
        </div>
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
          ? `🏆 จบเกม! ครองแชมป์ร่วมกัน: ${winners.map((w) => w.name).join(' และ ')} ($${winners[0].cashTotal}M)`
          : winners.length === 1
          ? `🏆 จบเกม! ผู้ชนะคือ 👑 ${winners[0].name} ($${winners[0].cashTotal}M)`
          : '🏆 สรุปยอดเงินจบเกม (เปิดเผยแล้ว)';

      const sorted = [...state.players].sort((a, b) => (b.cashTotal || 0) - (a.cashTotal || 0));
      document.getElementById('leaderboard-rows').innerHTML = sorted
        .map(
          (p, i) => `
          <div class="lb-row">
            <span>${winnerIds.has(p.id) ? '👑 ' : `#${i + 1} `}<strong style="color:${p.color}">${escapeHtml(p.name)}</strong> (${p.cashCount} ใบ)</span>
            <strong style="color:#4ade80">$${p.cashTotal || 0}M</strong>
          </div>`
        )
        .join('');
    } else {
      lb.style.display = 'none';
    }
  }

  // ==================== CLOSE DEAL SHARE PAYOUT MODAL ====================
  function openCloseDealModal() {
    if (!gameState || !gameState.currentSpace || !gameState.nextDeal) return;
    closeDealShares = {};
    for (const p of gameState.players) closeDealShares[p.id] = 0;
    renderCloseDealModal();
    closeDealModal.classList.add('open');
  }

  function renderCloseDealModal() {
    if (!gameState || !gameState.currentSpace || !gameState.nextDeal) return;
    const sp = gameState.currentSpace;
    const d = gameState.nextDeal;
    const totalNeeded = sp.shares;
    const currentSum = gameState.players.reduce((s, p) => s + (closeDealShares[p.id] || 0), 0);

    document.getElementById('close-deal-title').textContent = `🤝 ปิดดีล #${d.dealNumber} (${sp.label})`;
    document.getElementById('close-deal-meta').innerHTML =
      `มูลค่า <strong>$${d.shareValue}M / หุ้น</strong> • ต้องแบ่งให้ครบ <strong>${totalNeeded} หุ้น</strong> (รวม <strong>$${totalNeeded * d.shareValue}M</strong>) — ใส่จำนวนเต็มตามที่ตกลงกันใน Discord (รับ 0 หุ้นได้)`;

    const listEl = document.getElementById('close-deal-shares-list');
    listEl.innerHTML = '';
    for (const p of gameState.players) {
      const sh = closeDealShares[p.id] || 0;
      const row = document.createElement('div');
      row.className = 'payout-row';
      row.innerHTML = `
        <div class="payout-player">
          <span class="player-dot" style="background:${p.color}"></span>
          <span>${p.isCurrentBoss ? '👑 ' : ''}${escapeHtml(p.name)}</span>
        </div>
        <div class="payout-controls">
          <button type="button" class="stepper-btn" data-cd-dec="${p.id}" ${sh <= 0 ? 'disabled' : ''}>−</button>
          <span style="min-width:104px;text-align:center;font-weight:900;color:#4ade80;font-size:0.86rem;">${sh} หุ้น ($${sh * d.shareValue}M)</span>
          <button type="button" class="stepper-btn" data-cd-inc="${p.id}" ${currentSum >= totalNeeded ? 'disabled' : ''}>+</button>
        </div>
      `;
      listEl.appendChild(row);
    }

    const sumEl = document.getElementById('close-deal-share-sum');
    sumEl.textContent = `${currentSum} / ${totalNeeded} หุ้น ($${currentSum * d.shareValue}M)`;
    sumEl.style.color = currentSum === totalNeeded ? '#4ade80' : '#fde68a';
    document.getElementById('btn-submit-close-deal').disabled = currentSum !== totalNeeded;
  }

  document.getElementById('close-deal-shares-list').addEventListener('click', (e) => {
    const dec = e.target.closest('[data-cd-dec]');
    if (dec) {
      const pid = dec.dataset.cdDec;
      closeDealShares[pid] = Math.max(0, (closeDealShares[pid] || 0) - 1);
      renderCloseDealModal();
      return;
    }
    const inc = e.target.closest('[data-cd-inc]');
    if (inc) {
      const pid = inc.dataset.cdInc;
      closeDealShares[pid] = (closeDealShares[pid] || 0) + 1;
      renderCloseDealModal();
    }
  });

  document.getElementById('btn-close-deal-reset').addEventListener('click', () => {
    for (const pid of Object.keys(closeDealShares)) closeDealShares[pid] = 0;
    renderCloseDealModal();
  });

  document.getElementById('btn-cancel-close-deal').addEventListener('click', () => closeDealModal.classList.remove('open'));
  closeDealModal.addEventListener('click', (e) => { if (e.target === closeDealModal) closeDealModal.classList.remove('open'); });

  document.getElementById('btn-submit-close-deal').addEventListener('click', () => {
    socket.emit('deal:closeCurrent', { shares: closeDealShares }, (res) => {
      if (res && !res.ok && res.error) {
        showToast(res.error, 3600, true);
      } else if (res && res.ok) {
        closeDealModal.classList.remove('open');
        const extra = res.isEndgameCheck ? ` — กด 🎲 ทอยเช็คจบเกม!` : res.gameEnded ? ` — 🏆 จบเกมแล้ว!` : '';
        showToast(`🤝 ปิดดีล #${res.dealNumber} & แจกเงินลับเรียบร้อย!${extra}`);
      }
    });
  });

  // ==================== GLOBAL POINTER HANDLERS (VTT PAN/DRAG) ====================
  viewport.addEventListener('pointerdown', (e) => {
    if (e.button === 1 || (e.button === 0 && (spaceDown || e.target === viewport || e.target === stage))) {
      e.preventDefault();
      viewport.classList.add('panning');
      activeDrag = { mode: 'pan', startX: e.clientX, startY: e.clientY, origTx: view.tx, origTy: view.ty };
    }
  });

  window.addEventListener('pointermove', (e) => {
    const now = performance.now();
    if (currentRoomId && now - lastCursorEmit >= 60) {
      const rect = viewport.getBoundingClientRect();
      if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
        socket.emit('cursor:move', clientToStagePct(e.clientX, e.clientY));
        lastCursorEmit = now;
      }
    }

    if (!activeDrag) return;
    if (activeDrag.mode === 'pan') {
      view.tx = activeDrag.origTx + (e.clientX - activeDrag.startX);
      view.ty = activeDrag.origTy + (e.clientY - activeDrag.startY);
      applyTransform();
      return;
    }

    if (activeDrag.mode === 'table') {
      const pct = clientToStagePct(e.clientX, e.clientY);
      const nx = Math.max(1, Math.min(99, pct.x + activeDrag.offsetX));
      const ny = Math.max(1, Math.min(99, pct.y + activeDrag.offsetY));
      activeDrag.curX = nx;
      activeDrag.curY = ny;
      activeDrag.el.style.left = `${nx}%`;
      activeDrag.el.style.top = `${ny}%`;

      if (activeDrag.objType === 'card') {
        discardZoneEl.classList.toggle('drag-over', isPointOverDiscard(nx, ny));
      } else if (activeDrag.objType === 'investor') {
        handBar.classList.toggle('drop-target', isClientOverHandBar(e.clientY));
      }

      if (now - lastMoveEmit >= 35) {
        socket.emit('object:move', { objectId: activeDrag.objectId, x: nx, y: ny });
        lastMoveEmit = now;
      }
      return;
    }

    if (activeDrag.mode === 'investor_dock') {
      const dx = e.clientX - activeDrag.startX;
      const dy = e.clientY - activeDrag.startY;
      if (!activeDrag.started && Math.hypot(dx, dy) > 8) {
        activeDrag.started = true;
        dragGhost.querySelector('img').src = activeDrag.imageUrl;
        dragGhost.style.display = 'block';
        updateZoomOverlay();
      }
      if (activeDrag.started) {
        dragGhost.style.left = `${e.clientX}px`;
        dragGhost.style.top = `${e.clientY}px`;
        dragGhostTip.textContent = isClientOverHandBar(e.clientY) ? 'ยกเลิก' : 'ปล่อยบนโต๊ะเพื่อโชว์ป้ายตระกูล';
      }
      return;
    }

    if (activeDrag.mode === 'hand') {
      const dx = e.clientX - activeDrag.startX;
      const dy = e.clientY - activeDrag.startY;
      if (!activeDrag.started && Math.hypot(dx, dy) > 8) {
        activeDrag.started = true;
        dragGhost.querySelector('img').src = gameState?.cardBackImage || '/assets/cards/card_back.webp?v=af4';
        dragGhost.style.display = 'block';
        updateZoomOverlay();
      }
      if (activeDrag.started) {
        dragGhost.style.left = `${e.clientX}px`;
        dragGhost.style.top = `${e.clientY}px`;
        const overHand = isClientOverHandBar(e.clientY);
        const pct = clientToStagePct(e.clientX, e.clientY);
        const overDiscard = !overHand && isPointOverDiscard(pct.x, pct.y);
        discardZoneEl.classList.toggle('drag-over', overDiscard);
        dragGhostTip.textContent = overHand
          ? 'ยกเลิก (เก็บไว้ในมือ)'
          : overDiscard
          ? 'ปล่อยเพื่อทิ้งลงกองทิ้ง'
          : 'ปล่อยบนโต๊ะเพื่อเล่นการ์ด (ทิ้งเสมอเมื่อจบดีล)';
      }
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (e.button === 2) {
      rightMouseDown = false;
      updateZoomOverlay();
    }
    if (!activeDrag) return;

    if (activeDrag.mode === 'pan') {
      viewport.classList.remove('panning');
      activeDrag = null;
      return;
    }

    if (activeDrag.mode === 'table') {
      const { objectId, objType, el, curX, curY } = activeDrag;
      el.classList.remove('dragging');
      discardZoneEl.classList.remove('drag-over');
      handBar.classList.remove('drop-target');

      let toZone = 'table';
      if ((objType === 'card' || objType === 'investor') && isClientOverHandBar(e.clientY)) {
        toZone = 'hand';
      } else if (objType === 'card' && isPointOverDiscard(curX, curY)) {
        toZone = 'discard';
      }
      socket.emit('object:drop', { objectId, x: curX, y: curY, toZone }, (res) => {
        if (res && !res.ok && res.error) showToast(res.error, 3600, true);
      });
      activeDrag = null;
      return;
    }

    if (activeDrag.mode === 'investor_dock') {
      const { investorId, started } = activeDrag;
      dragGhost.style.display = 'none';
      activeDrag = null;
      if (started && !isClientOverHandBar(e.clientY)) {
        const pct = clientToStagePct(e.clientX, e.clientY);
        socket.emit('investor:placeOnTable', { investorId, x: pct.x, y: pct.y }, (res) => {
          if (res && !res.ok && res.error) showToast(res.error, 3200, true);
        });
      }
      return;
    }

    if (activeDrag.mode === 'hand') {
      const { cardId, started } = activeDrag;
      dragGhost.style.display = 'none';
      discardZoneEl.classList.remove('drag-over');
      activeDrag = null;

      if (started && !isClientOverHandBar(e.clientY)) {
        const pct = clientToStagePct(e.clientX, e.clientY);
        const toDiscard = isPointOverDiscard(pct.x, pct.y);
        socket.emit('hand:playCard', { cardId, x: pct.x, y: pct.y, toDiscard }, (res) => {
          if (res && !res.ok && res.error) showToast(res.error, 3800, true);
        });
      }
    }
  });

  window.addEventListener('pointerdown', (e) => {
    if (e.button === 2) {
      rightMouseDown = true;
      updateZoomOverlay();
    }
  });
  window.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.viewport') || e.target.closest('.hand-bar')) e.preventDefault();
  });

  viewport.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      const nextScale = Math.max(0.4, Math.min(2.4, view.scale * factor));
      const ratio = nextScale / view.scale;
      view.tx = mx - (mx - view.tx) * ratio;
      view.ty = my - (my - view.ty) * ratio;
      view.scale = nextScale;
      applyTransform();
    },
    { passive: false }
  );

  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!spaceDown) {
        spaceDown = true;
        updateZoomOverlay();
      }
    } else if (e.key === 'f' || e.key === 'F' || e.key === 'ด') {
      if (hoveredItem && hoveredItem.canFlip) socket.emit('object:flip', { objectId: hoveredItem.id });
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      spaceDown = false;
      updateZoomOverlay();
    }
  });
  window.addEventListener('resize', fitStageToViewport);

  // ==================== SOCKET SYNC & REAL-TIME ALERTS ====================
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
    showToast((payload && payload.message) || '🚪 ห้องถูกปิดแล้ว กำลังกลับหน้า Hub...', 2500, true);
    setTimeout(() => { window.location.href = '/'; }, 850);
  });

  socket.on('room:alert', (alert) => {
    if (!alert) return;
    if (alert.kind === 'turn_change') {
      const isMeNext = Boolean(alert.nextPlayerId && alert.nextPlayerId === myPlayerId);
      const text = isMeNext && alert.personalMessage ? alert.personalMessage : alert.message;
      if (text) showToast(text, isMeNext ? 3800 : 2800, false);
      if (isMeNext && window.SoundFX) window.SoundFX.play('cash');
      return;
    }
    const isVictim = Boolean(alert.victimId && alert.victimId === myPlayerId);
    const text = isVictim && alert.victimMessage ? alert.victimMessage : alert.message;
    const isUrgent = isVictim || ['steal', 'deal_failed', 'boss_steal', 'stop', 'travel'].includes(alert.kind);
    if (text) showToast(text, isUrgent ? 4200 : 3000, isUrgent);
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

  socket.on('object:locked', ({ objectId, lockedBy, color, zIndex, discardCount }) => {
    if (!gameState) return;
    const obj = gameState.objects[objectId];
    if (obj) { obj.lockedBy = lockedBy; obj.zIndex = zIndex; }
    if (typeof discardCount === 'number') document.getElementById('discard-count-text').textContent = discardCount;
    const el = objectsLayer.querySelector(`[data-id="${CSS.escape(objectId)}"]`);
    if (el) {
      el.style.zIndex = zIndex;
      const ring = el.querySelector('.lock-ring');
      if (ring) ring.style.borderColor = color || '#f59e0b';
      el.classList.toggle('locked-other', lockedBy !== myPlayerId);
    }
  });

  socket.on('object:moved', ({ objectId, x, y, zIndex }) => {
    if (!gameState) return;
    if (activeDrag && activeDrag.mode === 'table' && activeDrag.objectId === objectId) return;
    const obj = gameState.objects[objectId];
    if (obj) { obj.x = x; obj.y = y; obj.zIndex = zIndex; }
    const el = objectsLayer.querySelector(`[data-id="${CSS.escape(objectId)}"]`);
    if (el) {
      el.style.left = `${x}%`;
      el.style.top = `${y}%`;
      if (zIndex) el.style.zIndex = zIndex;
    }
  });

  const cursorEls = new Map();
  socket.on('cursor:update', ({ playerId, name, color, x, y }) => {
    let el = cursorEls.get(playerId);
    if (!el) {
      el = document.createElement('div');
      el.className = 'remote-cursor';
      el.innerHTML = `
        <svg width="18" height="22" viewBox="0 0 18 22" fill="none">
          <path d="M1 1L16 11L9 12.5L6 20L1 1Z" fill="${color}" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>
        </svg>
        <span class="cursor-tag" style="background:${color}">${escapeHtml(name)}</span>
      `;
      cursorsLayer.appendChild(el);
      cursorEls.set(playerId, el);
    }
    el.style.left = `${x}%`;
    el.style.top = `${y}%`;
  });
  socket.on('cursor:remove', ({ playerId }) => {
    const el = cursorEls.get(playerId);
    if (el) { el.remove(); cursorEls.delete(playerId); }
  });

  // ==================== BUTTON HANDLERS ====================
  const leaveRoomBtn = document.getElementById('btn-leave-room');
  if (leaveRoomBtn) {
    leaveRoomBtn.addEventListener('click', () => {
      if (isLeavingRoom) return;
      isLeavingRoom = true;
      hasJoinedOnce = false;
      let redirected = false;
      const goHub = () => {
        if (redirected) return;
        redirected = true;
        window.location.href = '/';
      };
      if (socket.connected) {
        socket.emit('room:leave', {}, goHub);
        setTimeout(goHub, 400);
      } else {
        goHub();
      }
    });
  }

  const closeRoomBtnEl = document.getElementById('btn-close-room');
  if (closeRoomBtnEl) {
    closeRoomBtnEl.addEventListener('click', () => {
      if (!window.confirm('ต้องการปิดห้องนี้ทันทีและพาผู้เล่นทุกคนกลับหน้า Board Game Hub หรือไม่?')) return;
      isLeavingRoom = true;
      hasJoinedOnce = false;
      socket.emit('room:close', {}, (res) => {
        if (res && !res.ok) {
          isLeavingRoom = false;
          hasJoinedOnce = true;
          showToast(res.error || 'ไม่สามารถปิดห้องได้', 3200, true);
          return;
        }
        window.location.href = '/';
      });
    });
  }

  document.getElementById('btn-copy-room').addEventListener('click', async () => {
    if (!currentRoomId) return;
    const url = `${window.location.origin}/games/im-the-boss?room=${currentRoomId}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast(`คัดลอกลิงก์ห้อง ${currentRoomId} แล้ว! ส่งให้เพื่อนใน Discord ได้เลย`);
    } catch {
      showToast(`รหัสห้อง: ${currentRoomId}`);
    }
  });

  document.getElementById('btn-auto-setup').addEventListener('click', () => {
    socket.emit('game:autoSetup', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 3800, true);
    });
  });

  function triggerOptionADraw() {
    socket.emit('turn:drawOptionA', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 3600, true);
      else if (res && res.mustDiscard > 0) showToast(`✋ การ์ดเกิน 12 ใบ! คลิกการ์ดในมือเพื่อทิ้ง ${res.mustDiscard} ใบ`, 4000, true);
    });
  }
  function triggerOptionBRoll() {
    socket.emit('dice:roll', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 3600, true);
    });
  }

  document.getElementById('btn-roll-dice').addEventListener('click', triggerOptionBRoll);
  document.getElementById('btn-opt-roll').addEventListener('click', triggerOptionBRoll);
  document.getElementById('btn-opt-draw').addEventListener('click', triggerOptionADraw);
  document.getElementById('btn-draw-deck').addEventListener('click', triggerOptionADraw);
  document.getElementById('btn-draw-3').addEventListener('click', triggerOptionADraw);
  document.getElementById('btn-hand-draw-3').addEventListener('click', triggerOptionADraw);

  document.getElementById('btn-close-deal').addEventListener('click', openCloseDealModal);
  document.getElementById('btn-declare-fail').addEventListener('click', () => {
    socket.emit('deal:declareFail', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 3500, true);
    });
  });
  document.getElementById('btn-confirm-fail').addEventListener('click', () => {
    socket.emit('deal:confirmFail', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 3500, true);
    });
  });
  document.getElementById('btn-stop-boss').addEventListener('click', () => {
    socket.emit('boss:revertStop', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 3200, true);
    });
  });
  document.getElementById('btn-stop-rec').addEventListener('click', () => {
    socket.emit('investor:revertStopRecruitment', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 3200, true);
    });
  });
  document.getElementById('btn-endgame-check').addEventListener('click', () => {
    socket.emit('dice:endgameCheck', {}, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 3500, true);
      else if (res && res.ok) {
        showToast(
          res.ended
            ? `🏆 ทอยได้ ${res.value} (เงื่อนไข ${res.rangeText}) → จบเกมแล้ว!`
            : `🎲 ทอยได้ ${res.value} (เงื่อนไข ${res.rangeText}) → รอด! เกมดำเนินต่อ`,
          3800
        );
      }
    });
  });

  document.getElementById('btn-undo').addEventListener('click', () => socket.emit('game:undo'));
  document.getElementById('btn-sync').addEventListener('click', () => {
    socket.emit('room:sync');
    showToast('ซิงค์สถานะโต๊ะล่าสุดเรียบร้อย');
  });

  const muteBtn = document.getElementById('btn-mute');
  function syncMuteIcon() { muteBtn.textContent = window.SoundFX && window.SoundFX.isMuted() ? '🔇' : '🔊'; }
  syncMuteIcon();
  muteBtn.addEventListener('click', () => { if (window.SoundFX) window.SoundFX.toggleMute(); syncMuteIcon(); });

  document.getElementById('turn-banner').addEventListener('pointerdown', (e) => e.stopPropagation());

  document.getElementById('investor-market').addEventListener('pointerdown', (e) => e.stopPropagation());
  document.getElementById('investor-market').addEventListener('click', (e) => {
    const buyBtn = e.target.closest('[data-buy-inv]');
    if (buyBtn) {
      socket.emit('investor:claim', { investorId: buyBtn.dataset.buyInv, payRecruitment: true }, (res) => {
        if (res && !res.ok && res.error) showToast(res.error, 3600, true);
      });
      return;
    }
    const trBtn = e.target.closest('[data-toggle-travel]');
    if (trBtn) {
      socket.emit('investor:toggleTravel', { investorId: trBtn.dataset.toggleTravel }, (res) => {
        if (res && !res.ok && res.error) showToast(res.error, 3200, true);
      });
      return;
    }
    const claimBtn = e.target.closest('[data-claim-inv]');
    if (claimBtn) {
      socket.emit('investor:claim', { investorId: claimBtn.dataset.claimInv, payRecruitment: false }, (res) => {
        if (res && !res.ok && res.error) showToast(res.error, 3200, true);
      });
    }
  });

  document.getElementById('btn-zoom-in').addEventListener('click', () => { view.scale = Math.min(2.4, view.scale * 1.15); applyTransform(); });
  document.getElementById('btn-zoom-out').addEventListener('click', () => { view.scale = Math.max(0.4, view.scale * 0.87); applyTransform(); });
  document.getElementById('btn-zoom-reset').addEventListener('click', fitStageToViewport);

  function toggleActionLog() {
    const el = document.getElementById('action-log');
    if (!el) return;
    el.style.display = el.style.display === 'none' ? 'flex' : 'none';
  }
  document.getElementById('log-toggle').addEventListener('click', toggleActionLog);
  document.getElementById('btn-toggle-log').addEventListener('click', toggleActionLog);

  document.getElementById('btn-rules').addEventListener('click', () => rulesModal.classList.add('open'));
  document.getElementById('btn-close-rules').addEventListener('click', () => rulesModal.classList.remove('open'));
  rulesModal.addEventListener('click', (e) => { if (e.target === rulesModal) rulesModal.classList.remove('open'); });

  document.getElementById('btn-open-wallet').addEventListener('click', () => walletModal.classList.add('open'));
  document.getElementById('btn-close-wallet').addEventListener('click', () => walletModal.classList.remove('open'));
  walletModal.addEventListener('click', (e) => { if (e.target === walletModal) walletModal.classList.remove('open'); });
  walletModal.addEventListener('click', (e) => {
    const exBtn = e.target.closest('[data-exchange]');
    if (!exBtn) return;
    socket.emit('bank:action', { action: 'exchange', preset: exBtn.dataset.exchange }, (res) => {
      if (res && !res.ok) showToast(res.error || 'แบงก์ไม่พอสำหรับแลกทอน', 3000, true);
    });
  });

  fitStageToViewport();
  initJoinFlow();
})();
