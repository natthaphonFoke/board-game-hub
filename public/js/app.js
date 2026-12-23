'use strict';

(function () {
  const STAGE_W = 1760;
  const STAGE_H = 680;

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

  // Close Deal Million-Baht Draft
  let closeDealAmountsM = {};
  let selectedHandCardId = null;
  let pendingTargetPicker = null;
  let manualZoomOpen = false;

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
  const handActionBar = document.getElementById('hand-action-bar');
  const discardZoneEl = document.getElementById('discard-zone');
  const playArenaEl = document.getElementById('play-arena');
  const dragGhost = document.getElementById('drag-ghost');
  const dragGhostTip = document.getElementById('drag-ghost-tip');
  const zoomOverlay = document.getElementById('zoom-overlay');
  const zoomImg = document.getElementById('zoom-img');
  const zoomTitle = document.getElementById('zoom-title');
  const eventFlashEl = document.getElementById('event-flash');

  const joinModal = document.getElementById('join-modal');
  const joinForm = document.getElementById('join-form');
  const inputName = document.getElementById('input-name');
  const inputRoom = document.getElementById('input-room');
  const targetPickerModal = document.getElementById('target-picker-modal');
  const closeDealModal = document.getElementById('close-deal-modal');
  const walletModal = document.getElementById('wallet-modal');
  const rulesModal = document.getElementById('rules-modal');
  const toastEl = document.getElementById('toast');

  const CLAN_COLORS = {
    A: { hex: '#eab308', dark: true },
    B: { hex: '#0284c7', dark: false },
    C: { hex: '#dc2626', dark: false },
    D: { hex: '#db2777', dark: false },
    E: { hex: '#16a34a', dark: false },
    F: { hex: '#ea580c', dark: false },
  };

  // ==================== UTILITIES ====================
  function formatBahtM(amountM) {
    const n = Math.max(0, Math.round(Number(amountM) || 0));
    return `${n.toLocaleString('en-US')} ล้านบาท`;
  }

  function formatBahtFull(amountM) {
    const n = Math.max(0, Math.round(Number(amountM) || 0));
    return `฿${(n * 1_000_000).toLocaleString('en-US')}`;
  }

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

  let flashTimer = null;
  function showEventFlash(msg, kind = 'boss') {
    if (!eventFlashEl || !msg) return;
    eventFlashEl.textContent = msg;
    eventFlashEl.className = `event-flash kind-${kind} show`;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      eventFlashEl.classList.remove('show');
    }, 2300);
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

  function focusRegionInViewport(rx, ry, rw, rh) {
    const rect = viewport.getBoundingClientRect();
    const turnStackEl = document.querySelector('.turn-stack');
    const topClearance = Math.min(110, Math.max(54, (turnStackEl ? turnStackEl.offsetHeight : 52) + 8));
    const padX = 14;
    const padBottom = 14;
    const availW = Math.max(280, rect.width - padX * 2);
    const availH = Math.max(220, rect.height - topClearance - padBottom);
    const scaleX = availW / rw;
    const scaleY = availH / rh;
    view.scale = Math.max(0.32, Math.min(1.6, Math.min(scaleX, scaleY)));
    view.tx = padX + (availW - rw * view.scale) / 2 - rx * view.scale;
    view.ty = topClearance + (availH - rh * view.scale) / 2 - ry * view.scale;
    applyTransform();
  }

  function fitStageToViewport() {
    focusRegionInViewport(0, 0, STAGE_W, STAGE_H);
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

  function isPointOverArena(xPct, yPct) {
    if (!gameState || !gameState.zones || !gameState.zones.arena) return false;
    const z = gameState.zones.arena;
    return xPct >= z.x - z.w / 2 && xPct <= z.x + z.w / 2 && yPct >= z.y - z.h / 2 && yPct <= z.y + z.h / 2;
  }

  function isClientOverHandBar(clientY) {
    const rect = handBar.getBoundingClientRect();
    return clientY >= rect.top - 10;
  }

  // ==================== HOVER-TO-ZOOM ====================
  function updateZoomOverlay() {
    if (manualZoomOpen) return;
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
  function renderRequirementChecklist(sp, state) {
    if (!sp || !sp.req) return escapeHtml(sp?.reqSummary || '');
    const activeClans = new Set(state.turnState?.activeTableClans || []);
    const travByCode = new Set(
      (state.investors || []).filter((i) => i.isTraveling).map((i) => i.code)
    );
    const chipHtml = (code) => {
      const cfg = CLAN_COLORS[code] || { hex: '#475569', dark: false };
      const onTable = activeClans.has(code);
      const isTrav = travByCode.has(code) && !onTable;
      const cls = `req-chip${cfg.dark ? ' dark' : ''}${onTable ? ' on-table' : ''}${isTrav ? ' traveling' : ''}`;
      const icon = onTable ? '✓' : isTrav ? '✈️' : '';
      const tip = onTable ? `ตระกูล ${code} อยู่บนโต๊ะแล้ว` : isTrav ? `ป้ายตระกูล ${code} ติดเครื่องบิน (ใช้ญาติ ${code} แทนได้)` : `ตระกูล ${code}`;
      return `<span class="${cls}" style="background:${cfg.hex}" title="${tip}">${code}${icon}</span>`;
    };

    const parts = [];
    if (sp.req.mandatory && sp.req.mandatory.length > 0) {
      parts.push(`บังคับ ${sp.req.mandatory.map(chipHtml).join('')}`);
    }
    for (const grp of sp.req.choices || []) {
      parts.push(`เลือก ${grp.count} จาก [${grp.pool.map(chipHtml).join('')}]`);
    }
    return `<span class="req-checklist">${parts.join('<span class="req-group-sep">+</span>')}</span>`;
  }

  function renderActionChain(state) {
    const pill = document.getElementById('action-chain-pill');
    if (!pill) return;
    const phase = state.turnState?.phase || 'choose_turn';
    const stack = state.turnState?.actionStack || [];
    if ((phase !== 'negotiation' && phase !== 'fail_pending') || stack.length === 0) {
      pill.style.display = 'none';
      return;
    }
    pill.style.display = 'flex';
    const html = stack
      .map((a) => {
        const cls = `chain-item${a.type === 'STOP' ? ' is-stop' : ''}${a.isActive ? '' : ' stopped'}`;
        const statusTag = a.isActive ? '' : ' (ถูก STOP)';
        return `<span class="${cls}" title="${escapeHtml(a.label)} โดย ${escapeHtml(a.actorName)}${statusTag}">${escapeHtml(a.label)} <small style="opacity:0.8">${escapeHtml(a.actorName)}</small></span>`;
      })
      .join('<span class="chain-arrow">→</span>');
    pill.innerHTML = `<span style="color:#94a3b8;font-size:0.68rem;">⚡ เอฟเฟกต์บนโต๊ะ:</span> ${html}`;
  }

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
        hdrDealVal.textContent = `${formatBahtM(state.nextDeal.shareValue)}/หุ้น`;
      } else {
        hdrDealNum.textContent = '15/15';
        hdrDealVal.textContent = 'ครบแล้ว';
      }
    }

    // Highlight active space on the 580x580 Main Board using normalized (u, v) board coordinates
    const activeRing = document.getElementById('board-active-ring');
    if (activeRing) {
      if (state.currentSpace && state.bossSpaceIndex >= 0 && typeof state.currentSpace.u === 'number') {
        activeRing.style.display = 'block';
        activeRing.style.left = `${state.currentSpace.u * 100}%`;
        activeRing.style.top = `${state.currentSpace.v * 100}%`;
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
          ? `🏆 จบเกม! ครองแชมป์ร่วมกัน: ${winNames} (${formatBahtM(topCash)})`
          : `🏆 จบเกม! ผู้ชนะคือ 👑 ${winNames || '-'} (${formatBahtM(topCash)})`;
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
        turnText.textContent = `⚠️ บอส ${state.currentBossName} ประกาศล้มดีล! จังหวะสุดท้าย: ลง I'm the Boss! แล้วกดใช้เพื่อชิงทำต่อได้เลย`;
      } else if (phase === 'endgame_check') {
        const maxFace = Math.max(1, (ts.closedDealNumber || 10) - 9);
        turnText.textContent = `🎲 ปิดดีล #${ts.closedDealNumber} แล้ว — ทอยเช็คจบเกม! (ออก 1${maxFace > 1 ? `–${maxFace}` : ''} จบเกม)`;
      }
    }

    // Space Requirement Pill during negotiation / fail_pending
    if ((phase === 'negotiation' || phase === 'fail_pending') && state.currentSpace && state.nextDeal) {
      const sp = state.currentSpace;
      const d = state.nextDeal;
      const potM = sp.shares * d.shareValue;
      spacePill.style.display = 'block';
      spacePill.innerHTML = `📍 <strong>${escapeHtml(sp.label)}</strong> • ${renderRequirementChecklist(sp, state)} • <strong style="color:#4ade80">${sp.shares} หุ้น × ${formatBahtM(d.shareValue)} = ${formatBahtM(potM)}</strong> <span style="color:#a7f3d0;font-size:0.68rem;">(${formatBahtFull(potM)})</span>`;
    } else {
      spacePill.style.display = 'none';
    }

    renderActionChain(state);

    btnOptDraw.style.display = isMyTurn && phase === 'choose_turn' && !state.gameEnded ? 'inline-flex' : 'none';
    btnOptRoll.style.display = isMyTurn && phase === 'choose_turn' && !state.gameEnded ? 'inline-flex' : 'none';
    btnCloseDeal.style.display = (isBoss || state.isHost) && phase === 'negotiation' ? 'inline-flex' : 'none';
    btnDeclareFail.style.display = (isBoss || state.isHost) && phase === 'negotiation' ? 'inline-flex' : 'none';
    btnConfirmFail.style.display = (isBoss || state.isHost) && phase === 'fail_pending' ? 'inline-flex' : 'none';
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
          ? `<span class="player-stat revealed">💰 ${formatBahtM(p.cashTotal)}</span>`
          : `<span class="player-stat" title="จำนวนใบธนบัตรคว่ำหน้า">💵 ${p.cashCount} ใบ</span>`;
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

  // ==================== CARD ACTIVATION & TARGET PICKER (STOP! / TRAVEL WILD / REC×3) ====================
  function closeHandActionBar() {
    selectedHandCardId = null;
    if (handActionBar) handActionBar.style.display = 'none';
    for (const el of handCardsEl.querySelectorAll('.hand-card.selected')) {
      el.classList.remove('selected');
    }
  }

  function selectHandCard(card) {
    if (!card || !gameState) return;
    if (selectedHandCardId === card.id) {
      closeHandActionBar();
      return;
    }
    selectedHandCardId = card.id;
    for (const el of handCardsEl.querySelectorAll('.hand-card')) {
      el.classList.toggle('selected', el.dataset.cardId === card.id);
    }
    const phase = gameState.turnState?.phase || 'choose_turn';
    const canPlayNow =
      phase === 'negotiation' ||
      (phase === 'fail_pending' && (card.cardType === 'IM_THE_BOSS' || card.cardType === 'STOP'));

    document.getElementById('hab-title').textContent = card.title;
    const btnStage = document.getElementById('hab-stage');
    const btnAct = document.getElementById('hab-activate');
    btnStage.disabled = !canPlayNow;
    btnAct.disabled = !canPlayNow;
    handActionBar.style.display = 'flex';
  }

  function emitActivate(card, source, extra = {}) {
    if (source === 'table') {
      socket.emit('card:activate', { cardId: card.id, ...extra }, (res) => {
        if (res && !res.ok && res.error) showToast(res.error, 3800, true);
      });
    } else {
      socket.emit('hand:playCard', { cardId: card.id, activate: true, ...extra }, (res) => {
        if (res && !res.ok && res.error) showToast(res.error, 3800, true);
        else closeHandActionBar();
      });
    }
  }

  function closeTargetPicker() {
    pendingTargetPicker = null;
    targetPickerModal.classList.remove('open');
  }

  function openTargetPicker(mode, card, source) {
    if (!gameState) return;
    pendingTargetPicker = { mode, card, source };
    const titleEl = document.getElementById('target-picker-title');
    const subEl = document.getElementById('target-picker-subtitle');
    const bodyEl = document.getElementById('target-picker-body');
    bodyEl.innerHTML = '';

    if (mode === 'stop') {
      const phase = gameState.turnState?.phase || 'negotiation';
      const stack = gameState.turnState?.actionStack || [];
      const eligible = stack.filter((a) => a.isActive && (phase !== 'fail_pending' || a.type === 'STOP'));
      if (eligible.length === 0) {
        pendingTargetPicker = null;
        showToast('ไม่มีการ์ดอิทธิพลที่กำลังทำงานอยู่บนโต๊ะให้ STOP!', 3400, true);
        return;
      }
      titleEl.textContent = '🛑 เลือกการ์ดที่จะ STOP! (ยกเลิกผลทันที)';
      subEl.textContent = 'คลิกการ์ดอิทธิพลที่ต้องการยกเลิก — การ์ดเครื่องบินที่โดน STOP จะปลดล็อกให้ตระกูลกลับมาใช้ได้ทันที และสามารถซ้อน STOP! บน STOP! ได้';

      const reversed = [...eligible].reverse();
      reversed.forEach((act, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `target-action-btn${idx === 0 ? ' is-latest' : ''}`;
        btn.innerHTML = `
          <div>
            <div>${escapeHtml(act.label)}</div>
            <div style="font-size:0.74rem;color:#94a3b8;font-weight:600;margin-top:2px;">เล่นโดย: ${escapeHtml(act.actorName)}</div>
          </div>
          ${idx === 0 ? '<span class="target-latest-tag">ล่าสุด</span>' : '<span style="color:#fca5a5;font-size:0.78rem;">🛑 STOP ใบนี้</span>'}
        `;
        btn.addEventListener('click', () => {
          const ctx = pendingTargetPicker;
          closeTargetPicker();
          if (ctx) emitActivate(ctx.card, ctx.source, { targetActionId: act.id });
        });
        bodyEl.appendChild(btn);
      });
    } else if (mode === 'travel_wild' || mode === 'recruit') {
      const isRec = mode === 'recruit';
      titleEl.textContent = isRec ? '🤝 เลือกป้ายตระกูลที่จะดึงด้วย Recruitment ×3' : '✈️ เลือกตระกูลที่จะส่งไปเที่ยว (Travel Wild)';
      subEl.textContent = isRec
        ? 'ใช้การ์ด Recruitment รวม 3 ใบ ดึงป้ายตระกูลนี้มาเป็นของคุณถาวร (หากป้ายติด Travel อยู่ สถานะจะติดไปด้วยจนจบดีล)'
        : 'ป้ายตระกูลที่ถูกส่งไปเที่ยวจะร่วมดีลนี้ไม่ได้ (ยกเว้นโดน STOP! หรือมีเพื่อนใช้การ์ดญาติแทน)';

      const grid = document.createElement('div');
      grid.className = 'target-clan-grid';
      for (const inv of gameState.investors || []) {
        const disabled = isRec && inv.ownerId === gameState.viewerId;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'target-clan-btn';
        btn.disabled = disabled;
        btn.innerHTML = `
          <img src="${inv.path}" alt="${escapeHtml(inv.label)}" />
          <span class="target-clan-name">${escapeHtml(inv.code)} — ${escapeHtml(inv.name.split(' ')[0])}</span>
          <span class="target-clan-owner">${inv.ownerName ? (inv.ownerId === gameState.viewerId ? 'ของฉัน' : escapeHtml(inv.ownerName)) : 'ว่างกลางโต๊ะ'}${inv.isTraveling ? ' • ✈️' : ''}</span>
        `;
        btn.addEventListener('click', () => {
          const ctx = pendingTargetPicker;
          closeTargetPicker();
          if (ctx) emitActivate(ctx.card, ctx.source, { targetInvestorId: inv.id });
        });
        grid.appendChild(btn);
      }
      bodyEl.appendChild(grid);
    }

    targetPickerModal.classList.add('open');
  }

  function triggerActivateCard(card, source) {
    if (!card || !gameState) return;
    if (card.cardType === 'STOP') {
      openTargetPicker('stop', card, source);
      return;
    }
    if (card.cardType === 'TRAVEL_WILD') {
      openTargetPicker('travel_wild', card, source);
      return;
    }
    if (card.cardType === 'RECRUITMENT') {
      const handRec = (gameState.myHand || []).filter((c) => c.cardType === 'RECRUITMENT').length;
      const stagedRec = Object.values(gameState.objects || []).filter(
        (o) => o.type === 'card' && o.zone === 'table' && !o.used && o.stagedBy === gameState.viewerId && o.cardType === 'RECRUITMENT'
      ).length;
      if (handRec + stagedRec < 3) {
        showToast(`ต้องมีการ์ด Recruitment ครบ 3 ใบจึงจะดึงตัวได้ (ตอนนี้มี ${handRec + stagedRec} ใบ)`, 3500, true);
        return;
      }
      openTargetPicker('recruit', card, source);
      return;
    }
    emitActivate(card, source);
  }

  document.getElementById('btn-cancel-target-picker').addEventListener('click', closeTargetPicker);
  targetPickerModal.addEventListener('click', (e) => {
    if (e.target === targetPickerModal) closeTargetPicker();
  });

  // Hand Action Bar Buttons (auto-placed cleanly into spacious Play Arena slots!)
  document.getElementById('hab-stage').addEventListener('click', () => {
    if (!gameState || !selectedHandCardId) return;
    socket.emit('hand:playCard', { cardId: selectedHandCardId, activate: false }, (res) => {
      if (res && !res.ok && res.error) showToast(res.error, 3500, true);
      else closeHandActionBar();
    });
  });
  document.getElementById('hab-activate').addEventListener('click', () => {
    if (!gameState || !selectedHandCardId) return;
    const card = (gameState.myHand || []).find((c) => c.id === selectedHandCardId);
    if (card) triggerActivateCard(card, 'hand');
  });
  document.getElementById('hab-zoom').addEventListener('click', () => {
    if (!gameState || !selectedHandCardId) return;
    const card = (gameState.myHand || []).find((c) => c.id === selectedHandCardId);
    if (!card) return;
    manualZoomOpen = true;
    zoomImg.src = card.frontImage;
    zoomTitle.textContent = card.title || '';
    zoomTitle.style.display = card.title ? 'block' : 'none';
    zoomOverlay.classList.add('visible');
  });
  document.getElementById('hab-close').addEventListener('click', closeHandActionBar);
  handActionBar.addEventListener('pointerdown', (e) => e.stopPropagation());

  function activeBadgeLabelForCard(obj) {
    const who = obj.lastOwnerName ? ` (${obj.lastOwnerName})` : '';
    if (obj.cardType === 'IM_THE_BOSS') return `👑 บอส${who}`;
    if (obj.cardType === 'TRAVEL_SPECIFIC' || obj.cardType === 'TRAVEL_WILD') {
      return `✈️ เที่ยว ${obj.targetInvestorCode || obj.investorCode || ''}${who}`;
    }
    if (obj.cardType === 'CLAN') return `🃏 ญาติ ${obj.investorCode || ''}${who}`;
    if (obj.cardType === 'RECRUITMENT') return `🤝 Rec → ${obj.targetInvestorCode || ''}${who}`;
    if (obj.cardType === 'STOP') return `🛑 STOP!${who}`;
    return `✅ ใช้แล้ว${who}`;
  }

  function renderTableObjects(state) {
    const existingEls = new Map();
    for (const child of objectsLayer.children) existingEls.set(child.dataset.id, child);

    const activeIds = new Set();
    const playerColorMap = Object.fromEntries(state.players.map((p) => [p.id, p.color]));

    const arenaCountPill = document.getElementById('arena-count-pill');
    if (arenaCountPill) {
      const count = Object.values(state.objects || []).filter(
        (o) => o.zone === 'table' && (o.type === 'card' || o.type === 'investor')
      ).length;
      arenaCountPill.textContent = `${count} ใบ`;
    }

    for (const obj of Object.values(state.objects)) {
      activeIds.add(obj.id);
      let el = existingEls.get(obj.id);
      const isLocallyDragging = activeDrag && activeDrag.mode === 'table' && activeDrag.objectId === obj.id;

      if (!el) {
        el = document.createElement('div');
        el.className = `table-obj type-${obj.type}`;
        el.dataset.id = obj.id;
        el.dataset.type = obj.type;
        el.innerHTML = `<img draggable="false" alt="" /><div class="lock-ring"></div><div class="obj-stage-bar"></div><div class="obj-stamp"></div><div class="obj-meta"></div>`;
        bindTableObjectEvents(el, obj.id);
        objectsLayer.appendChild(el);
      }

      const imgUrl = obj.type === 'card' ? (obj.faceUp ? obj.frontImage : obj.backImage) : obj.imageUrl;
      const img = el.querySelector('img');
      if (img.getAttribute('src') !== imgUrl) img.setAttribute('src', imgUrl);

      const isTableCard = obj.type === 'card' && obj.zone === 'table';
      const isStaged = isTableCard && !obj.used;
      const isStopped = isTableCard && obj.used && obj.actionActive === false;
      const isActiveCard = isTableCard && obj.used && obj.actionActive !== false;

      el.classList.toggle('card-staged', isStaged);
      el.classList.toggle('card-stopped', isStopped);
      el.classList.toggle('card-active', isActiveCard);

      // Staged Card Controls (⚡ ใช้ / ↩ ขึ้นมือ) visible for owner or host
      const stageBarEl = el.querySelector('.obj-stage-bar');
      if (stageBarEl) {
        const canControlStaged = isStaged && (obj.stagedBy === state.viewerId || state.isHost);
        const stageKey = canControlStaged ? `staged:${obj.id}:${obj.cardType}` : '';
        if (stageBarEl.dataset.key !== stageKey) {
          stageBarEl.dataset.key = stageKey;
          if (canControlStaged) {
            stageBarEl.innerHTML = `
              <div class="card-stage-actions">
                <button type="button" class="card-stage-btn activate" data-act-card="${obj.id}" title="ยืนยันกดใช้การ์ดใบนี้ (เริ่มทำงานทันที)">⚡ ใช้</button>
                <button type="button" class="card-stage-btn return" data-ret-card="${obj.id}" title="เก็บการ์ดใบนี้กลับขึ้นมือ">↩ ขึ้นมือ</button>
              </div>
            `;
            stageBarEl.querySelector('.card-stage-actions').addEventListener('pointerdown', (e) => e.stopPropagation());
            stageBarEl.querySelector('[data-act-card]').addEventListener('click', (e) => {
              e.stopPropagation();
              const latest = gameState?.objects?.[obj.id];
              if (latest) triggerActivateCard(latest, 'table');
            });
            stageBarEl.querySelector('[data-ret-card]').addEventListener('click', (e) => {
              e.stopPropagation();
              socket.emit('card:returnToHand', { cardId: obj.id }, (res) => {
                if (res && !res.ok && res.error) showToast(res.error, 3400, true);
              });
            });
          } else {
            stageBarEl.innerHTML = '';
          }
        }
      }

      // Stopped Stamp Overlay
      const stampEl = el.querySelector('.obj-stamp');
      if (stampEl) {
        const stampKey = isStopped ? 'stopped' : '';
        if (stampEl.dataset.key !== stampKey) {
          stampEl.dataset.key = stampKey;
          stampEl.innerHTML = isStopped ? `<div class="stopped-stamp">🛑 ถูก STOP!</div>` : '';
        }
      }

      // Bottom Status Badge
      const metaEl = el.querySelector('.obj-meta');
      if (metaEl) {
        if (obj.type === 'investor' && obj.ownerName) {
          const badgeKey = `inv:${obj.ownerName}:${obj.ownerColor}:${obj.isTraveling}`;
          if (metaEl.dataset.key !== badgeKey) {
            metaEl.dataset.key = badgeKey;
            metaEl.innerHTML = `<span class="obj-badge investor-owner" style="background:${obj.isTraveling ? '#dc2626' : obj.ownerColor || '#334155'}">${obj.isTraveling ? '✈️ เที่ยว • ' : ''}${escapeHtml(obj.ownerName)}</span>`;
          }
        } else if (isStaged) {
          const who = obj.lastOwnerName ? ` (${obj.lastOwnerName})` : '';
          const badgeKey = `card:staged:${who}`;
          if (metaEl.dataset.key !== badgeKey) {
            metaEl.dataset.key = badgeKey;
            metaEl.innerHTML = `<span class="obj-badge card-staged-badge" title="ยังไม่กดใช้ — กด ⚡ ใช้ เพื่อเริ่มทำงาน หรือเก็บขึ้นมือได้">⏳ รอกดใช้${escapeHtml(who)}</span>`;
          }
        } else if (isStopped) {
          const who = obj.lastOwnerName ? ` (${obj.lastOwnerName})` : '';
          const badgeKey = `card:stopped:${who}`;
          if (metaEl.dataset.key !== badgeKey) {
            metaEl.dataset.key = badgeKey;
            metaEl.innerHTML = `<span class="obj-badge card-stopped-badge" title="ถูก STOP ยกเลิกผลแล้ว — ทิ้งลงกองทิ้งเมื่อจบดีล">🛑 ถูก STOP${escapeHtml(who)}</span>`;
          }
        } else if (isActiveCard) {
          const label = activeBadgeLabelForCard(obj);
          const badgeKey = `card:active:${label}`;
          if (metaEl.dataset.key !== badgeKey) {
            metaEl.dataset.key = badgeKey;
            metaEl.innerHTML = `<span class="obj-badge card-active-badge" title="กดใช้แล้ว — ทิ้งลงกองทิ้งเมื่อจบดีล ห้ามเก็บคืนมือ">${escapeHtml(label)}</span>`;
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
      if (e.target.closest('.card-stage-actions')) return;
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
    const stagedRecCount = Object.values(state.objects || []).filter(
      (o) => o.type === 'card' && o.zone === 'table' && !o.used && o.stagedBy === state.viewerId && o.cardType === 'RECRUITMENT'
    ).length;
    const recCount = hand.filter((c) => c.cardType === 'RECRUITMENT').length + stagedRecCount;
    const isMyTurn = state.currentTurnPlayerId === state.viewerId;
    const isDiscardMode = isMyTurn && state.turnState?.phase === 'discard_excess';

    if (selectedHandCardId && !hand.some((c) => c.id === selectedHandCardId)) {
      closeHandActionBar();
    }

    const limitPill = document.getElementById('hand-limit-pill');
    limitPill.textContent = `${hand.length} / ${maxHand} ใบ`;
    limitPill.className = 'hand-limit-pill' + (hand.length > maxHand ? ' full' : hand.length >= maxHand ? ' warn' : '');

    document.getElementById('rec-count-pill').textContent = `Rec: ${recCount}/3`;
    const hintInline = document.getElementById('hand-hint-inline');
    if (isDiscardMode) {
      hintInline.textContent = `🗑️ คลิกการ์ดเพื่อทิ้งให้เหลือ 12 ใบ (ต้องทิ้งอีก ${state.turnState.discardRequired} ใบ)`;
      hintInline.style.color = '#fca5a5';
    } else if (state.turnState?.phase === 'negotiation') {
      hintInline.textContent = '✨ คลิกหรือลากการ์ดวางบนโต๊ะ แล้วกด "⚡ ใช้" เอง (ยังไม่กดใช้เก็บขึ้นมือได้!)';
      hintInline.style.color = '#fde68a';
    } else if (state.turnState?.phase === 'fail_pending') {
      hintInline.textContent = "👑 จังหวะสุดท้าย! คลิกหรือลาก I'm the Boss! ลงโต๊ะแล้วกดใช้ชิงบอส";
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
      cardEl.className = `hand-card${isDiscardMode ? ' discard-mode' : inNeg ? ' in-negotiation' : ''}${selectedHandCardId === card.id ? ' selected' : ''}`;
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

      cardEl.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        activeDrag = {
          mode: 'hand',
          cardId: card.id,
          card,
          cardTitle: card.title,
          isDiscardMode,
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

    document.getElementById('my-cash-total').textContent = formatBahtM(total);
    document.getElementById('my-cash-bills').textContent = `${formatBahtFull(total)} • ${count} ใบ`;
    document.getElementById('modal-cash-total').textContent = formatBahtM(total);
    const fullEl = document.getElementById('modal-cash-full');
    if (fullEl) fullEl.textContent = formatBahtFull(total);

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
          <span class="bill-qty">${formatBahtM(asset.value)} × ${qty} ใบ</span>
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
          ? `🏆 จบเกม! ครองแชมป์ร่วมกัน: ${winners.map((w) => w.name).join(' และ ')} (${formatBahtM(winners[0].cashTotal)})`
          : winners.length === 1
          ? `🏆 จบเกม! ผู้ชนะคือ 👑 ${winners[0].name} (${formatBahtM(winners[0].cashTotal)})`
          : '🏆 สรุปยอดเงินจบเกม (เปิดเผยแล้ว)';

      const sorted = [...state.players].sort((a, b) => (b.cashTotal || 0) - (a.cashTotal || 0));
      document.getElementById('leaderboard-rows').innerHTML = sorted
        .map(
          (p, i) => `
          <div class="lb-row">
            <span>${winnerIds.has(p.id) ? '👑 ' : `#${i + 1} `}<strong style="color:${p.color}">${escapeHtml(p.name)}</strong> (${p.cashCount} ใบ)</span>
            <strong style="color:#4ade80">${formatBahtM(p.cashTotal || 0)} <small style="color:#94a3b8;font-weight:600;">(${formatBahtFull(p.cashTotal || 0)})</small></strong>
          </div>`
        )
        .join('');
    } else {
      lb.style.display = 'none';
    }
  }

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

    document.getElementById('close-deal-title').textContent = `🤝 ปิดดีล #${d.dealNumber} (${sp.label})`;
    document.getElementById('close-deal-meta').textContent =
      `มูลค่าดีลรวม (${sp.shares} หุ้น × ${formatBahtM(d.shareValue)}/หุ้น) — แบ่งเป็นจำนวนเต็มล้านบาทตามที่ตกลง`;
    document.getElementById('close-deal-pot-big').textContent = formatBahtM(totalPotM);
    document.getElementById('close-deal-pot-sub').textContent =
      `${formatBahtFull(totalPotM)} • คงเหลือให้แบ่ง ${formatBahtM(remainingM)}`;
    document.getElementById('close-deal-progress').style.width =
      `${Math.min(100, totalPotM > 0 ? (currentSumM / totalPotM) * 100 : 0)}%`;

    const listEl = document.getElementById('close-deal-shares-list');
    listEl.innerHTML = '';
    for (const p of gameState.players) {
      const amt = closeDealAmountsM[p.id] || 0;
      const invBadges = (p.ownedInvs || [])
        .map(
          (i) =>
            `<span class="p-clan-dot${i.code === 'A' ? ' dark' : ''}${i.isTraveling ? ' traveling' : ''}" style="background:${i.hex}">${i.code}</span>`
        )
        .join('');
      const row = document.createElement('div');
      row.className = 'payout-row';
      row.innerHTML = `
        <div class="payout-player">
          <span class="player-dot" style="background:${p.color}"></span>
          <span>${p.isCurrentBoss ? '👑 ' : ''}${escapeHtml(p.name)}</span>
          ${invBadges}
        </div>
        <div class="payout-controls">
          <button type="button" class="stepper-btn" data-cd-delta="${p.id}" data-step="-1" ${amt <= 0 ? 'disabled' : ''}>−</button>
          <div class="payout-amount-box">
            <span class="payout-amount-main">${formatBahtM(amt)}</span>
            <span class="payout-amount-sub">${formatBahtFull(amt)}</span>
          </div>
          <button type="button" class="stepper-btn" data-cd-delta="${p.id}" data-step="1" ${remainingM < 1 ? 'disabled' : ''}>+</button>
          <button type="button" class="quick-step-btn" data-cd-delta="${p.id}" data-step="${d.shareValue}" ${remainingM < d.shareValue ? 'disabled' : ''} title="เพิ่มทีละ 1 หุ้น (+${d.shareValue} ล้านบาท)">+${d.shareValue}ล.</button>
          <button type="button" class="quick-step-btn" data-cd-fill="${p.id}" ${remainingM <= 0 ? 'disabled' : ''} title="ใส่เงินที่เหลือทั้งหมดให้คนนี้">ที่เหลือ</button>
        </div>
      `;
      listEl.appendChild(row);
    }

    const sumEl = document.getElementById('close-deal-share-sum');
    sumEl.textContent = `${formatBahtM(currentSumM)} / ${formatBahtM(totalPotM)} (${formatBahtFull(currentSumM)})`;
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
      const clamped = step > 0 ? Math.min(cur + step, cur + remainingM) : Math.max(0, cur + step);
      closeDealAmountsM[pid] = clamped;
      renderCloseDealModal();
    }
  });

  document.getElementById('btn-close-deal-reset').addEventListener('click', () => {
    for (const pid of Object.keys(closeDealAmountsM)) closeDealAmountsM[pid] = 0;
    renderCloseDealModal();
  });

  document.getElementById('btn-cancel-close-deal').addEventListener('click', () => closeDealModal.classList.remove('open'));
  closeDealModal.addEventListener('click', (e) => { if (e.target === closeDealModal) closeDealModal.classList.remove('open'); });

  document.getElementById('btn-submit-close-deal').addEventListener('click', () => {
    socket.emit('deal:closeCurrent', { amountsM: closeDealAmountsM }, (res) => {
      if (res && !res.ok && res.error) {
        showToast(res.error, 3600, true);
      } else if (res && res.ok) {
        closeDealModal.classList.remove('open');
        const extra = res.isEndgameCheck ? ` — กด 🎲 ทอยเช็คจบเกม!` : res.gameEnded ? ` — 🏆 จบเกมแล้ว!` : '';
        showToast(`🤝 ปิดดีล #${res.dealNumber} & จ่ายเงินล้านลับเรียบร้อย!${extra}`);
      }
    });
  });

  // ==================== GLOBAL POINTER HANDLERS (VTT PAN/DRAG) ====================
  viewport.addEventListener('pointerdown', (e) => {
    if (selectedHandCardId) closeHandActionBar();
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
        const obj = gameState?.objects?.[activeDrag.objectId];
        if (obj && !obj.used) {
          handBar.classList.toggle('drop-target', isClientOverHandBar(e.clientY));
        }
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
        closeHandActionBar();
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
        const overArena = !overHand && !overDiscard && isPointOverArena(pct.x, pct.y);
        discardZoneEl.classList.toggle('drag-over', overDiscard);
        if (playArenaEl) playArenaEl.classList.toggle('drag-over', overArena);
        dragGhostTip.textContent = overHand
          ? 'ยกเลิก (เก็บไว้ในมือ)'
          : overDiscard
          ? 'ปล่อยเพื่อทิ้งลงกองทิ้ง'
          : overArena
          ? 'ปล่อยลงโซนเจรจา (กด "⚡ ใช้" เอง หรือเก็บขึ้นมือได้)'
          : 'ปล่อยบนโต๊ะเพื่อวางโชว์ (กด "⚡ ใช้" เอง หรือเก็บขึ้นมือได้)';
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
      if (playArenaEl) playArenaEl.classList.remove('drag-over');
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
      if (playArenaEl) playArenaEl.classList.remove('drag-over');
      activeDrag = null;
      if (!started) {
        // 1-click on owned Clan Tile -> place directly into open Play Arena slot!
        socket.emit('investor:placeOnTable', { investorId }, (res) => {
          if (res && !res.ok && res.error) showToast(res.error, 3200, true);
        });
      } else if (!isClientOverHandBar(e.clientY)) {
        const pct = clientToStagePct(e.clientX, e.clientY);
        socket.emit('investor:placeOnTable', { investorId, x: pct.x, y: pct.y }, (res) => {
          if (res && !res.ok && res.error) showToast(res.error, 3200, true);
        });
      }
      return;
    }

    if (activeDrag.mode === 'hand') {
      const { cardId, card, isDiscardMode, started } = activeDrag;
      dragGhost.style.display = 'none';
      discardZoneEl.classList.remove('drag-over');
      if (playArenaEl) playArenaEl.classList.remove('drag-over');
      activeDrag = null;

      if (!started) {
        if (isDiscardMode) {
          socket.emit('hand:playCard', { cardId, toDiscard: true }, (res) => {
            if (res && !res.ok && res.error) showToast(res.error, 3000, true);
          });
        } else if (card) {
          selectHandCard(card);
        }
        return;
      }

      if (!isClientOverHandBar(e.clientY)) {
        const pct = clientToStagePct(e.clientX, e.clientY);
        const toDiscard = isPointOverDiscard(pct.x, pct.y);
        socket.emit('hand:playCard', { cardId, x: pct.x, y: pct.y, toDiscard, activate: false }, (res) => {
          if (res && !res.ok && res.error) showToast(res.error, 3800, true);
        });
      }
    }
  });

  window.addEventListener('pointerdown', (e) => {
    if (manualZoomOpen) {
      manualZoomOpen = false;
      zoomOverlay.classList.remove('visible');
    }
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
    if (e.code === 'Escape') {
      closeHandActionBar();
      closeTargetPicker();
      if (manualZoomOpen) {
        manualZoomOpen = false;
        zoomOverlay.classList.remove('visible');
      }
    } else if (e.code === 'Space') {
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

  const tidyBtn = document.getElementById('btn-tidy-arena');
  if (tidyBtn) {
    tidyBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    tidyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      socket.emit('table:tidy', {}, (res) => {
        if (res && res.ok) showToast(res.count > 0 ? `✨ จัดเรียงการ์ด ${res.count} ใบให้เป็นระเบียบแล้ว!` : 'ยังไม่มีการ์ดบนโซนเจรจา');
      });
    });
  }

  document.getElementById('btn-zoom-in').addEventListener('click', () => { view.scale = Math.min(2.4, view.scale * 1.15); applyTransform(); });
  document.getElementById('btn-zoom-out').addEventListener('click', () => { view.scale = Math.max(0.32, view.scale * 0.87); applyTransform(); });
  document.getElementById('btn-zoom-reset').addEventListener('click', fitStageToViewport);
  const focusBoardBtn = document.getElementById('btn-focus-board');
  if (focusBoardBtn) {
    focusBoardBtn.addEventListener('click', () => focusRegionInViewport(175, 10, 620, 660));
  }
  const focusArenaBtn = document.getElementById('btn-focus-arena');
  if (focusArenaBtn) {
    focusArenaBtn.addEventListener('click', () => focusRegionInViewport(785, 10, 965, 660));
  }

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
      if (res && !res.ok) showToast(res.error || 'ธนบัตรไม่พอสำหรับแลกทอน', 3000, true);
    });
  });

  fitStageToViewport();
  initJoinFlow();
})();
