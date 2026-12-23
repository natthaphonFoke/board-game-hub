'use strict';

(() => {
  const STORAGE_KEY = 'camel_up_2nd_session_v1';
  const RACING_ORDER = ['blue', 'yellow', 'green', 'red', 'purple'];
  const CHARACTER_ORDER = [
    'explorer',
    'tycoon',
    'merchant',
    'lady',
    'photographer',
    'sultan',
    'archaeologist',
    'fortuneteller',
  ];

  const audio = new window.CamelAudio();
  const socket = window.io('/camel-up', { transports: ['websocket', 'polling'] });

  const ui = {
    state: null,
    selectedChar: 'explorer',
    spectatorModeSide: null, // 'CHEERING' | 'BOOING' | null
    selectedFinishCamel: null,
    drag: null, // { kind: 'SPECTATOR' | 'FINISH', side?, camelId?, ghostEl, started, startX, startY }
    lastShownLegReport: 0,
    lastPlayedSeq: 0,
    finaleRendered: false,
    finaleTimer: null,
    actionPending: false,
  };

  // DOM Refs
  const $ = (id) => document.getElementById(id);
  const screenLobby = $('screen-lobby');
  const screenGame = $('screen-game');
  const toastRoot = $('toast-root');

  const boardView = new window.BoardView($('board-root'), {
    onRollPyramid: () => sendGameAction('ROLL_PYRAMID', {}),
    onTakeTicket: (camelId) => {
      ui.spectatorModeSide = null;
      ui.selectedFinishCamel = null;
      sendGameAction('TAKE_BETTING_TICKET', { camelId });
    },
    onSpaceClick: (space) => {
      if (!ui.spectatorModeSide) return;
      const side = ui.spectatorModeSide;
      ui.spectatorModeSide = null;
      sendGameAction('PLACE_SPECTATOR_TILE', { space, side });
    },
    onFinishSlotClick: (pile) => {
      if (!ui.selectedFinishCamel) return;
      const cid = ui.selectedFinishCamel;
      ui.selectedFinishCamel = null;
      sendGameAction('PLACE_FINISH_BET', { camelId: cid, pile });
    },
    onBoardSpectatorPointerDown: (ev, side) => {
      beginCardDrag(ev, {
        kind: 'SPECTATOR',
        side,
        imgSrc: `./assets/ui/${side === 'CHEERING' ? 'spectator_cheering' : 'spectator_booing'}.webp`,
        fromBoard: true,
      });
    },
  });

  function isMyPlayingTurn() {
    const st = ui.state;
    const game = st?.game;
    if (!game || game.phase !== 'PLAYING') return false;
    const cur = game.players[game.currentTurnIndex];
    return Boolean(cur && cur.id === st.meId);
  }

  /**
   * Unified Pointer Drag & Drop for Spectator Cards (+1 / -1), on-board Spectator Tile, and Finish Cards.
   * Short tap/click (< 7px movement) triggers onClickFallback so BOTH drag-and-drop AND click work effortlessly!
   */
  function beginCardDrag(ev, opts) {
    if (ev.button !== undefined && ev.button !== 0) return;
    if (!isMyPlayingTurn()) return;
    ev.preventDefault();

    const startX = ev.clientX;
    const startY = ev.clientY;
    let started = false;
    let ghostEl = null;

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (ghostEl && ghostEl.parentElement) ghostEl.remove();
      boardView.setDragHover({});
      ui.drag = null;
    };

    const startVisualDrag = (x, y) => {
      started = true;
      ghostEl = document.createElement('div');
      ghostEl.className = 'drag-ghost';
      ghostEl.style.left = `${x}px`;
      ghostEl.style.top = `${y}px`;
      ghostEl.innerHTML = `<img src="${opts.imgSrc}" alt="" draggable="false" />`;
      document.body.appendChild(ghostEl);

      ui.drag = { ...opts, ghostEl, started: true };
      if (opts.kind === 'SPECTATOR') {
        ui.selectedFinishCamel = null;
        ui.spectatorModeSide = opts.side;
      } else if (opts.kind === 'FINISH') {
        ui.spectatorModeSide = null;
      }
      renderGame();
    };

    const onMove = (moveEv) => {
      const dx = moveEv.clientX - startX;
      const dy = moveEv.clientY - startY;
      if (!started && Math.hypot(dx, dy) >= 7) {
        startVisualDrag(moveEv.clientX, moveEv.clientY);
      }
      if (!started || !ghostEl) return;

      ghostEl.style.left = `${moveEv.clientX}px`;
      ghostEl.style.top = `${moveEv.clientY}px`;

      if (opts.kind === 'SPECTATOR') {
        const hitSpace = boardView.hitTestSelectableSpace(moveEv.clientX, moveEv.clientY);
        boardView.setDragHover({ space: hitSpace });
        ghostEl.classList.toggle('is-valid-hover', hitSpace !== null);
      } else if (opts.kind === 'FINISH') {
        const hitPile = boardView.hitTestFinishSlot(moveEv.clientX, moveEv.clientY);
        boardView.setDragHover({ finishPile: hitPile });
        ghostEl.classList.toggle('is-valid-hover', hitPile !== null);
      }
    };

    const onUp = (upEv) => {
      const wasDragging = started;
      let droppedSpace = null;
      let droppedPile = null;

      if (wasDragging) {
        if (opts.kind === 'SPECTATOR') {
          droppedSpace = boardView.hitTestSelectableSpace(upEv.clientX, upEv.clientY);
        } else if (opts.kind === 'FINISH') {
          droppedPile = boardView.hitTestFinishSlot(upEv.clientX, upEv.clientY);
        }
      }

      cleanup();

      if (!wasDragging) {
        if (typeof opts.onClick === 'function') opts.onClick();
        return;
      }

      if (opts.kind === 'SPECTATOR') {
        ui.spectatorModeSide = null;
        if (droppedSpace !== null) {
          sendGameAction('PLACE_SPECTATOR_TILE', { space: droppedSpace, side: opts.side });
        } else {
          renderGame();
        }
      } else if (opts.kind === 'FINISH') {
        if (droppedPile) {
          ui.selectedFinishCamel = null;
          sendGameAction('PLACE_FINISH_BET', { camelId: opts.camelId, pile: droppedPile });
        } else {
          renderGame();
        }
      }
    };

    const onCancel = () => {
      cleanup();
      if (opts.kind === 'SPECTATOR') ui.spectatorModeSide = null;
      renderGame();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  // =========================================================================
  // HELPERS
  // =========================================================================
  function showToast(msg, isError = false) {
    const el = document.createElement('div');
    el.className = `toast ${isError ? 'err' : ''}`;
    el.textContent = msg;
    toastRoot.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function saveSession(roomCode, sessionToken, name) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ roomCode, sessionToken, name }));
    } catch {}
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function clearSession() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }

  function emitAck(event, payload = {}) {
    return new Promise((resolve) => {
      socket.emit(event, payload, (res) => resolve(res || { ok: false, error: 'ไม่ตอบสนอง' }));
    });
  }

  function copyInviteLink(code) {
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(code)}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => showToast(`คัดลอกลิงก์ห้อง ${code} แล้ว`));
    } else {
      showToast(`รหัสห้อง: ${code}`);
    }
  }

  function updateMuteIcons() {
    const icon = audio.muted ? '🔇' : '🔊';
    $('lobby-mute-btn').textContent = icon;
    $('game-mute-btn').textContent = icon;
  }

  function getValidSpectatorSpacesClient(game, myId, side) {
    if (!game || !side) return [];
    const occupied = new Set(
      Object.entries(game.track || {})
        .filter(([, stack]) => Array.isArray(stack) && stack.length > 0)
        .map(([k]) => Number(k))
    );
    const otherTiles = Object.entries(game.spectatorTiles || {})
      .filter(([, t]) => t.playerId !== myId)
      .map(([k]) => Number(k));
    const myTileEntry = Object.entries(game.spectatorTiles || {}).find(([, t]) => t.playerId === myId);
    const mySpace = myTileEntry ? Number(myTileEntry[0]) : null;
    const mySide = myTileEntry ? myTileEntry[1].side : null;

    const valid = [];
    for (let s = 2; s <= 16; s++) {
      if (occupied.has(s)) continue;
      if (otherTiles.includes(s)) continue;
      if (otherTiles.some((os) => Math.abs(os - s) === 1)) continue;
      if (mySpace === s && mySide === side) continue;
      valid.push(s);
    }
    return valid;
  }

  // =========================================================================
  // ACTIONS
  // =========================================================================
  async function sendGameAction(actionType, payload) {
    if (ui.actionPending) return;
    ui.actionPending = true;
    try {
      const res = await emitAck('game:action', { actionType, payload });
      if (!res.ok) {
        showToast(res.error || 'ทำรายการไม่ได้', true);
      }
    } finally {
      ui.actionPending = false;
    }
  }

  // =========================================================================
  // CHARACTER GRIDS
  // =========================================================================
  function renderCharGrid(container, { selectedId, takenSet = new Set(), onPick }) {
    container.innerHTML = '';
    for (const cid of CHARACTER_ORDER) {
      const meta = window.CHAR_META[cid];
      const isTaken = takenSet.has(cid) && cid !== selectedId;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `char-btn ${cid === selectedId ? 'selected' : ''} ${isTaken ? 'taken' : ''}`;
      btn.disabled = isTaken;
      btn.title = meta.nameTh;
      btn.innerHTML = `
        <img src="./assets/chars/char_${cid}.webp" alt="${meta.shortTh}" onerror="this.style.display='none';" />
        <span>${meta.shortTh}</span>
      `;
      btn.addEventListener('click', () => {
        if (!isTaken) onPick(cid);
      });
      container.appendChild(btn);
    }
  }

  // =========================================================================
  // RENDER LOBBY
  // =========================================================================
  function renderLobby() {
    const st = ui.state;
    const inRoom = Boolean(st && st.roomCode);

    $('lobby-entry-panel').classList.toggle('hidden', inRoom);
    $('lobby-room-panel').classList.toggle('hidden', !inRoom);

    if (!inRoom) {
      renderCharGrid($('entry-char-grid'), {
        selectedId: ui.selectedChar,
        onPick: (cid) => {
          ui.selectedChar = cid;
          renderLobby();
        },
      });
      return;
    }

    $('btn-copy-code').textContent = st.roomCode;
    const count = st.lobbyPlayers.length;
    $('badge-partnership-mode').classList.toggle('hidden', count < 6);

    const grid = $('lobby-players-grid');
    grid.innerHTML = '';
    const me = st.lobbyPlayers.find((p) => p.id === st.meId);
    const takenSet = new Set(st.lobbyPlayers.map((p) => p.characterId));

    for (const p of st.lobbyPlayers) {
      const ch = window.CHAR_META[p.characterId] || window.CHAR_META.explorer;
      const isHostBadge = p.id === st.hostId ? '👑 ' : '';
      const isBotTag = p.isBot ? ' 🤖' : '';
      const el = document.createElement('div');
      el.className = `lobby-player-chip ${p.id === st.meId ? 'is-me' : ''}`;
      el.innerHTML = `
        <img src="./assets/chars/char_${p.characterId}.webp" alt="" onerror="this.style.display='none';" />
        <div class="lp-info">
          <div class="lp-name">${isHostBadge}${escapeHtml(p.name)}${isBotTag}</div>
          <div class="lp-sub">${ch.shortTh}</div>
        </div>
        ${st.isHost && p.id !== st.hostId ? `<button type="button" class="lp-kick" data-kick="${p.id}" title="นำออก">✕</button>` : ''}
      `;
      grid.appendChild(el);
    }

    grid.querySelectorAll('[data-kick]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await emitAck('room:remove_player', { targetId: btn.dataset.kick });
        if (!res.ok) showToast(res.error, true);
      });
    });

    renderCharGrid($('room-char-grid'), {
      selectedId: me ? me.characterId : ui.selectedChar,
      takenSet,
      onPick: async (cid) => {
        const res = await emitAck('room:select_character', { characterId: cid });
        if (!res.ok) showToast(res.error, true);
      },
    });

    // Host controls
    $('host-controls').classList.toggle('hidden', !st.isHost);
    $('guest-wait-bar').classList.toggle('hidden', st.isHost);

    if (st.isHost) {
      $('opt-public-coins').checked = Boolean(st.config.publicCoinTotals);
      $('opt-crazy-end').checked = Boolean(st.config.crazyCamelCrossStartEndsGame);
      $('opt-starter-mode').value = st.config.startingPlayerMode || 'random';

      const starterSel = $('opt-starter-player');
      starterSel.classList.toggle('hidden', st.config.startingPlayerMode !== 'host_pick');
      starterSel.innerHTML = st.lobbyPlayers
        .map(
          (p) =>
            `<option value="${p.id}" ${st.config.startingPlayerId === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
        )
        .join('');

      $('btn-add-bot').disabled = count >= 8;
      const startBtn = $('btn-start-game');
      startBtn.disabled = count < 3;
      startBtn.textContent = count < 3 ? `เริ่มแข่ง (${count}/3+)` : `เริ่มแข่ง (${count} คน)`;
    }
  }

  // =========================================================================
  // RENDER GAME
  // =========================================================================
  function renderGame() {
    const st = ui.state;
    const game = st?.game;
    if (!game) return;

    const me = game.players.find((p) => p.id === st.meId);
    const currentP = game.players[game.currentTurnIndex];
    const isMyTurn = Boolean(game.phase === 'PLAYING' && currentP && currentP.id === st.meId);

    // Top bar
    $('game-code-pill').textContent = st.roomCode;
    $('game-leg-pill').textContent = `เลก ${game.leg}`;
    $('game-bank-pill').textContent = `🏦 ${game.bank.bankRemaining}`;

    const turnPill = $('game-turn-pill');
    turnPill.classList.toggle('my-turn', isMyTurn);
    if (game.phase === 'GAME_OVER') {
      $('turn-avatar').src = './assets/ui/start_marker.webp';
      $('turn-text').textContent = '🏁 จบการแข่งขัน';
    } else if (game.phase === 'PARTNERSHIP_PICK') {
      $('turn-avatar').src = './assets/ui/start_marker.webp';
      $('turn-text').textContent = '🤝 เลือกตั๋วหุ้นส่วน';
    } else if (currentP) {
      $('turn-avatar').src = `./assets/chars/char_${currentP.characterId}.webp`;
      $('turn-text').textContent = isMyTurn ? 'ตาคุณ!' : `ตาของ ${currentP.name}`;
    }

    // Cancel spectator mode if no longer my turn
    if (!isMyTurn) {
      ui.spectatorModeSide = null;
      ui.selectedFinishCamel = null;
    }

    // Board View
    const validSpaces = ui.spectatorModeSide
      ? getValidSpectatorSpacesClient(game, st.meId, ui.spectatorModeSide)
      : [];

    boardView.render(game, {
      meId: st.meId,
      isMyTurn,
      spectatorModeSide: ui.spectatorModeSide,
      validSpectatorSpaces: validSpaces,
      draggingFinish: Boolean(ui.drag && ui.drag.kind === 'FINISH'),
      selectedFinishCamel: ui.selectedFinishCamel,
    });

    // Ranking Mini Strip
    const rankStrip = $('ranking-strip');
    rankStrip.innerHTML = (game.ranking || [])
      .map((r, i) => {
        const m = window.CAMEL_META[r.camelId];
        const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : `${i + 1}`;
        return `<span class="rank-chip">
          <span>${medal}</span>
          <span class="rank-dot" style="background:${m.color};color:${m.text};">${m.symbol}</span>
          <span>${m.nameTh}</span>
        </span>`;
      })
      .join('');

    // Dock 1: Illustrated Spectator Cards & Partnership
    const specStatus = $('dock-spec-status');
    if (me && me.spectatorTileSpace !== null) {
      specStatus.textContent = `ช่อง ${me.spectatorTileSpace} (${me.spectatorTileSide === 'CHEERING' ? '+1' : '-1'})`;
    } else {
      specStatus.textContent = 'ลากวางบนสนาม';
    }
    const btnCheer = $('btn-spec-cheer');
    const btnBoo = $('btn-spec-boo');
    btnCheer.disabled = !isMyTurn;
    btnBoo.disabled = !isMyTurn;
    btnCheer.classList.toggle('active', ui.spectatorModeSide === 'CHEERING');
    btnBoo.classList.toggle('active', ui.spectatorModeSide === 'BOOING');
    $('spec-hint-pill').classList.toggle('hidden', !ui.spectatorModeSide);

    const partnerBlock = $('dock-partner-block');
    partnerBlock.classList.toggle('hidden', !game.partnershipEnabled);
    if (game.partnershipEnabled && me) {
      const partnerObj = me.partnerId ? game.players.find((p) => p.id === me.partnerId) : null;
      $('dock-partner-status').textContent = partnerObj ? `คู่กับ ${partnerObj.name}` : 'ว่าง';
      const hasOtherAvail = game.players.some(
        (p) => p.id !== me.id && p.partnershipStatus === 'AVAILABLE'
      );
      const partnerBtn = $('btn-open-partner');
      partnerBtn.disabled = !isMyTurn || me.partnershipStatus !== 'AVAILABLE' || !hasOtherAvail;
      partnerBtn.textContent = partnerObj ? `🤝 คู่หู: ${partnerObj.name}` : '🤝 จับคู่หุ้นส่วน';
    }

    // Dock 2: Secret Finish Cards (Draggable onto 🏆 / 💀 OR Click)
    const wCount = (game.finishPiles?.OVERALL_WINNER || []).length;
    const lCount = (game.finishPiles?.OVERALL_LOSER || []).length;
    $('dock-finish-counts').textContent = `🏆${wCount} • 💀${lCount}`;
    const myHandSet = new Set(me?.finishHand || []);
    if (ui.selectedFinishCamel && !myHandSet.has(ui.selectedFinishCamel)) {
      ui.selectedFinishCamel = null;
    }
    $('finish-confirm-bar').classList.toggle('hidden', !isMyTurn || !ui.selectedFinishCamel);

    const handRow = $('dock-finish-hand');
    handRow.innerHTML = '';
    for (const cid of RACING_ORDER) {
      const m = window.CAMEL_META[cid];
      const hasCard = myHandSet.has(cid);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `finish-card-btn ${!hasCard ? 'used' : ''} ${ui.selectedFinishCamel === cid ? 'selected' : ''}`;
      btn.disabled = !isMyTurn || !hasCard;
      btn.title = hasCard ? `ลากวางที่ 🏆/💀 หรือคลิก: อูฐ${m.nameTh}` : 'ลงเดิมพันไปแล้ว';
      btn.innerHTML = `
        <img src="./assets/finish/finish_${cid}.webp" alt="${m.nameTh}" draggable="false"
             onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" />
        <div class="finish-fallback" style="display:none;background:${m.color};color:${m.text};">
          <span class="finish-fb-sym">${m.symbol}</span>
          <span class="finish-fb-name">${m.nameTh}</span>
        </div>
        <span class="finish-card-sym" style="background:${m.color};color:${m.text};">${m.symbol}</span>
      `;
      if (isMyTurn && hasCard) {
        btn.addEventListener('pointerdown', (ev) => {
          beginCardDrag(ev, {
            kind: 'FINISH',
            camelId: cid,
            imgSrc: `./assets/finish/finish_${cid}.webp`,
            onClick: () => {
              ui.spectatorModeSide = null;
              ui.selectedFinishCamel = ui.selectedFinishCamel === cid ? null : cid;
              renderGame();
            },
          });
        });
      }
      handRow.appendChild(btn);
    }

    // Bottom Players Strip
    const strip = $('players-strip');
    strip.innerHTML = '';
    const playersById = Object.fromEntries(game.players.map((p) => [p.id, p]));

    game.players.forEach((p, idx) => {
      const isTurn = game.phase === 'PLAYING' && idx === game.currentTurnIndex;
      const isStarter = idx === game.startingPlayerIndex;
      const coinDisplay =
        p.coins !== null
          ? `<img src="./assets/ui/${p.coins >= 5 ? 'coin_5' : 'coin_1'}.webp" class="pc-coin-img" alt="" onerror="this.style.display='none';" /><span>${p.coins}</span>`
          : `<img src="./assets/ui/coin_5.webp" class="pc-coin-img" alt="" onerror="this.style.display='none';" /><span>${'●'.repeat(Math.max(1, p.coinPileLevel || 1))}</span>`;

      const ticketsHtml = (p.bettingTickets || [])
        .map((t) => {
          const m = window.CAMEL_META[t.camelId];
          return `<span class="mini-ticket" style="background:${m.color};color:${m.text};">${m.symbol}${t.value}</span>`;
        })
        .join('');
      const pyrHtml = p.pyramidTickets > 0 ? `<span class="mini-pyr">▲×${p.pyramidTickets}</span>` : '';
      const partnerHtml =
        p.partnerId && playersById[p.partnerId]
          ? `<span class="mini-partner">🤝${escapeHtml(playersById[p.partnerId].name.slice(0, 6))}</span>`
          : '';

      const card = document.createElement('div');
      card.className = `player-card ${isTurn ? 'active-turn' : ''} ${!p.connected && !p.isBot ? 'offline' : ''}`;
      card.innerHTML = `
        <div class="pc-top">
          <div class="pc-avatar-wrap">
            <img class="pc-avatar" src="./assets/chars/char_${p.characterId}.webp" alt="" onerror="this.style.display='none';" />
            <span class="pc-online-dot ${p.connected || p.isBot ? '' : 'off'}"></span>
          </div>
          <div class="pc-name-wrap">
            <div class="pc-name">
              ${isStarter ? `<img src="./assets/ui/start_marker.webp" class="pc-starter-icon" title="ผู้เล่นคนแรก" alt="★" onerror="this.style.display='none';" />` : ''}
              <span>${escapeHtml(p.name)}${p.id === st.meId ? ' (คุณ)' : ''}</span>
            </div>
          </div>
          <div class="pc-coins">${coinDisplay}</div>
        </div>
        <div class="pc-items">
          ${ticketsHtml}${pyrHtml}${partnerHtml}
        </div>
      `;
      strip.appendChild(card);
    });

    // Event Log
    const logList = $('log-list');
    logList.innerHTML = (game.eventLog || [])
      .slice()
      .reverse()
      .map(
        (e) =>
          `<div class="log-row"><span class="log-leg">[L${e.leg}]</span>${escapeHtml(e.text)}</div>`
      )
      .join('');

    // Sub-phase Modals & Audio Triggers
    handleAudioAndModals(st, game, me);
  }

  function handleAudioAndModals(st, game, me) {
    // Play SFX on new log seq
    const lastLog = game.eventLog?.[game.eventLog.length - 1];
    if (lastLog && lastLog.seq > ui.lastPlayedSeq) {
      ui.lastPlayedSeq = lastLog.seq;
      if (lastLog.type === 'ROLL_PYRAMID') {
        audio.playPyramidShake();
        setTimeout(() => audio.playCamelStep(0), 280);
        if (game.lastAction?.move?.spectatorTriggered) {
          setTimeout(
            () => audio.playSpectator(game.lastAction.move.spectatorTriggered.side === 'CHEERING'),
            450
          );
          setTimeout(() => audio.playCoin(), 560);
        }
      } else if (lastLog.type === 'TAKE_BETTING_TICKET') {
        audio.playTicket();
      } else if (lastLog.type === 'PLACE_SPECTATOR_TILE') {
        audio.playSpectator(game.lastAction?.side === 'CHEERING');
      } else if (lastLog.type === 'PLACE_FINISH_BET') {
        audio.playFinishBet();
      } else if (lastLog.type === 'ENTER_PARTNERSHIP') {
        audio.playPartner();
      } else if (lastLog.type === 'LEG_SCORED') {
        audio.playLegEnd();
      } else if (lastLog.type === 'GAME_OVER') {
        audio.playVictory();
      }
    }

    // 1) Partnership Pick Sub-phase Modal
    const pickModal = $('modal-partner-pick');
    if (game.phase === 'PARTNERSHIP_PICK') {
      pickModal.classList.remove('hidden');
      renderPartnershipPickModal(st, game, me);
    } else {
      pickModal.classList.add('hidden');
    }

    // 2) Leg Summary Modal (show once per completed non-final leg)
    if (
      game.lastLegReport &&
      !game.lastLegReport.isFinalLeg &&
      game.phase === 'PLAYING' &&
      game.lastLegReport.leg > ui.lastShownLegReport
    ) {
      ui.lastShownLegReport = game.lastLegReport.leg;
      renderLegSummaryModal(game.lastLegReport);
      $('modal-leg-summary').classList.remove('hidden');
    }

    // 3) Grand Finale Modal (GAME_OVER)
    const finaleModal = $('modal-finale');
    if (game.phase === 'GAME_OVER' && game.finalReport) {
      $('modal-leg-summary').classList.add('hidden');
      finaleModal.classList.remove('hidden');
      if (!ui.finaleRendered) {
        ui.finaleRendered = true;
        renderGrandFinale(st, game.finalReport);
      }
    } else {
      finaleModal.classList.add('hidden');
      ui.finaleRendered = false;
      if (ui.finaleTimer) {
        clearTimeout(ui.finaleTimer);
        ui.finaleTimer = null;
      }
    }
  }

  function renderPartnershipPickModal(st, game, me) {
    const body = $('partner-pick-body');
    const pendingPlayers = game.players.filter((p) => p.partnerId && !p.partnershipPickDone);

    if (me && me.partnerId && !me.partnershipPickDone) {
      const partner = game.players.find((p) => p.id === me.partnerId);
      const opts = me.partnershipPickOptions || [];
      const maxDelta = opts.reduce((m, o) => Math.max(m, o.delta), -99);

      body.innerHTML = `
        <div class="dock-sub" style="margin-bottom:10px;">ตั๋วของคู่หู: <strong>${escapeHtml(partner?.name || '')}</strong></div>
        <div class="partner-list" id="pick-options-list"></div>
      `;
      const list = body.querySelector('#pick-options-list');
      for (const opt of opts) {
        const isBest = opt.delta > 0 && opt.delta === maxDelta;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `partner-option ${isBest ? 'best' : ''}`;
        const label =
          opt.kind === 'PYRAMID'
            ? '▲ ตั๋วพีระมิด'
            : `${window.CAMEL_META[opt.camelId].symbol} ตั๋ว${window.CAMEL_META[opt.camelId].nameTh} (หน้า ${opt.value})`;
        btn.innerHTML = `
          <span>${label}</span>
          <span class="${opt.delta >= 0 ? 'delta-pos' : 'delta-neg'}">${opt.delta >= 0 ? '+' : ''}${opt.delta} EP</span>
        `;
        btn.addEventListener('click', () => {
          sendGameAction('PARTNERSHIP_PICK', { selection: opt });
        });
        list.appendChild(btn);
      }

      const skipBtn = document.createElement('button');
      skipBtn.type = 'button';
      skipBtn.className = 'btn btn-ghost btn-block';
      skipBtn.style.marginTop = '8px';
      skipBtn.textContent = 'ข้าม (ไม่รับ)';
      skipBtn.addEventListener('click', () => {
        sendGameAction('PARTNERSHIP_PICK', { selection: null });
      });
      body.appendChild(skipBtn);
    } else {
      body.innerHTML = `
        <div class="guest-wait-bar">รอคู่หูเลือกตั๋ว: ${pendingPlayers.map((p) => escapeHtml(p.name)).join(', ')}</div>
        ${
          st.isHost
            ? `<div class="partner-list">${pendingPlayers
                .map(
                  (p) =>
                    `<button type="button" class="btn btn-ghost" data-host-skip="${p.id}">ข้ามแทน ${escapeHtml(p.name)}</button>`
                )
                .join('')}</div>`
            : ''
        }
      `;
      body.querySelectorAll('[data-host-skip]').forEach((b) => {
        b.addEventListener('click', () => {
          sendGameAction('HOST_SKIP_PARTNERSHIP', { targetPlayerId: b.dataset.hostSkip });
        });
      });
    }
  }

  function renderLegSummaryModal(report) {
    $('leg-summary-title').textContent = `สรุปผลเลก ${report.leg}`;
    const c1 = window.CAMEL_META[report.firstCamel];
    const c2 = window.CAMEL_META[report.secondCamel];

    const rows = report.playerBreakdowns
      .map((b) => {
        const sign = b.netDelta >= 0 ? '+' : '';
        const cls = b.netDelta >= 0 ? 'delta-pos' : 'delta-neg';
        const totalTxt = b.coinsAfter !== null ? ` → ${b.coinsAfter} EP` : '';
        return `<div class="score-row">
          <div class="score-left">
            <img src="./assets/chars/char_${b.characterId}.webp" alt="" onerror="this.style.display='none';" />
            <span>${escapeHtml(b.name)}</span>
          </div>
          <div><span class="${cls}">${sign}${b.netDelta} EP</span><span class="dock-sub">${totalTxt}</span></div>
        </div>`;
      })
      .join('');

    $('leg-summary-body').innerHTML = `
      <div class="summary-podium">
        <div class="podium-camel">
          <span>🥇</span>
          <img src="./assets/camels/camel_${report.firstCamel}.webp" alt="" onerror="this.style.display='none';" />
          <span>${c1.symbol} ${c1.nameTh}</span>
        </div>
        <div class="podium-camel">
          <span>🥈</span>
          <img src="./assets/camels/camel_${report.secondCamel}.webp" alt="" onerror="this.style.display='none';" />
          <span>${c2.symbol} ${c2.nameTh}</span>
        </div>
      </div>
      <div class="score-table">${rows}</div>
    `;
  }

  function renderGrandFinale(st, report) {
    const body = $('finale-body');
    const foot = $('finale-foot');
    const winMeta = window.CAMEL_META[report.overallWinner];
    const loseMeta = window.CAMEL_META[report.overallLoser];
    const winnerIds = new Set(report.winners.map((w) => w.playerId));

    body.innerHTML = `
      <div class="summary-podium">
        <div class="podium-camel">
          <span>🏆 ชนะรวม</span>
          <img src="./assets/camels/camel_${report.overallWinner}.webp" alt="" onerror="this.style.display='none';" />
          <span>${winMeta.symbol} ${winMeta.nameTh}</span>
        </div>
        <div class="podium-camel">
          <span>💀 แพ้รวม</span>
          <img src="./assets/camels/camel_${report.overallLoser}.webp" alt="" onerror="this.style.display='none';" />
          <span>${loseMeta.symbol} ${loseMeta.nameTh}</span>
        </div>
      </div>

      <div class="finale-section-title">เปิดกองผู้ชนะรวม (FIFO)</div>
      <div class="reveal-track" id="finale-win-track"></div>

      <div class="finale-section-title">เปิดกองผู้แพ้รวม (FIFO)</div>
      <div class="reveal-track" id="finale-lose-track"></div>

      <div id="finale-standings-wrap" class="hidden" style="margin-top:12px;">
        <div class="finale-section-title">${report.isSharedVictory ? '👑 ชนะร่วมกัน!' : '👑 อันดับสรุป'}</div>
        <div class="score-table">
          ${report.standings
            .map(
              (s, i) => `
            <div class="score-row ${winnerIds.has(s.playerId) ? 'winner-row' : ''}">
              <div class="score-left">
                <span>${winnerIds.has(s.playerId) ? '🏆' : `#${i + 1}`}</span>
                <img src="./assets/chars/char_${s.characterId}.webp" alt="" onerror="this.style.display='none';" />
                <span>${escapeHtml(s.name)}</span>
              </div>
              <strong>${s.coins} EP</strong>
            </div>`
            )
            .join('')}
        </div>
      </div>
    `;

    foot.innerHTML = `
      <a href="/" class="btn btn-ghost">กลับ Hub</a>
      ${st.isHost ? `<button type="button" id="btn-rematch" class="btn btn-primary">เล่นรอบใหม่</button>` : ''}
    `;

    const rematchBtn = $('btn-rematch');
    if (rematchBtn) {
      rematchBtn.addEventListener('click', async () => {
        const res = await emitAck('room:rematch', {});
        if (!res.ok) showToast(res.error, true);
      });
    }

    const winTrack = $('finale-win-track');
    const loseTrack = $('finale-lose-track');
    const standingsWrap = $('finale-standings-wrap');
    const skipBtn = $('btn-skip-reveal');

    const queue = [
      ...report.winnerReveals.map((r) => ({ ...r, track: winTrack })),
      ...report.loserReveals.map((r) => ({ ...r, track: loseTrack })),
    ];

    const appendCard = (item, playSfx) => {
      const cm = window.CAMEL_META[item.camelId];
      const card = document.createElement('div');
      card.className = `reveal-card ${item.isCorrect ? 'ok' : 'bad'}`;
      card.innerHTML = `
        <span class="rank-dot" style="background:${cm.color};color:${cm.text};">${cm.symbol}</span>
        <span>${escapeHtml(item.playerName)}</span>
        <span class="${item.payout >= 0 ? 'delta-pos' : 'delta-neg'}">${item.payout >= 0 ? '+' : ''}${item.payout}</span>
      `;
      item.track.appendChild(card);
      if (playSfx) audio.playReveal(item.isCorrect);
    };

    const finishAll = () => {
      if (ui.finaleTimer) {
        clearTimeout(ui.finaleTimer);
        ui.finaleTimer = null;
      }
      winTrack.innerHTML = '';
      loseTrack.innerHTML = '';
      if (report.winnerReveals.length === 0) winTrack.innerHTML = '<span class="dock-sub">ไม่มีใบเดิมพัน</span>';
      if (report.loserReveals.length === 0) loseTrack.innerHTML = '<span class="dock-sub">ไม่มีใบเดิมพัน</span>';
      queue.forEach((item) => appendCard(item, false));
      standingsWrap.classList.remove('hidden');
      skipBtn.classList.add('hidden');
    };

    skipBtn.classList.remove('hidden');
    skipBtn.onclick = finishAll;

    if (queue.length === 0) {
      finishAll();
      return;
    }

    let idx = 0;
    const step = () => {
      if (idx >= queue.length) {
        if (report.winnerReveals.length === 0) winTrack.innerHTML = '<span class="dock-sub">ไม่มีใบเดิมพัน</span>';
        if (report.loserReveals.length === 0) loseTrack.innerHTML = '<span class="dock-sub">ไม่มีใบเดิมพัน</span>';
        standingsWrap.classList.remove('hidden');
        skipBtn.classList.add('hidden');
        return;
      }
      appendCard(queue[idx], true);
      idx += 1;
      ui.finaleTimer = setTimeout(step, 520);
    };
    ui.finaleTimer = setTimeout(step, 350);
  }

  function renderAll() {
    const inGame = Boolean(ui.state && ui.state.game);
    screenLobby.classList.toggle('active', !inGame);
    screenGame.classList.toggle('active', inGame);
    if (inGame) {
      renderGame();
    } else {
      renderLobby();
    }
  }

  // =========================================================================
  // UI EVENT WIRING
  // =========================================================================
  $('btn-create-room').addEventListener('click', async () => {
    const name = $('input-player-name').value.trim();
    if (!name) return showToast('กรุณาใส่ชื่อเล่น', true);
    const res = await emitAck('room:create', { name, characterId: ui.selectedChar });
    if (!res.ok) return showToast(res.error, true);
    saveSession(res.roomCode, res.sessionToken, name);
    ui.state = res.state;
    ui.lastShownLegReport = 0;
    renderAll();
  });

  $('btn-join-room').addEventListener('click', async () => {
    const name = $('input-player-name').value.trim();
    const roomCode = $('input-room-code').value.trim().toUpperCase();
    if (!name) return showToast('กรุณาใส่ชื่อเล่น', true);
    if (!roomCode) return showToast('กรุณาใส่รหัสห้อง', true);
    const res = await emitAck('room:join', { roomCode, name, characterId: ui.selectedChar });
    if (!res.ok) return showToast(res.error, true);
    saveSession(res.roomCode, res.sessionToken, name);
    ui.state = res.state;
    ui.lastShownLegReport = 0;
    renderAll();
  });

  $('btn-leave-room').addEventListener('click', async () => {
    await emitAck('room:leave', {});
    clearSession();
    ui.state = null;
    renderAll();
  });

  $('btn-copy-code').addEventListener('click', () => {
    if (ui.state?.roomCode) copyInviteLink(ui.state.roomCode);
  });
  $('game-code-pill').addEventListener('click', () => {
    if (ui.state?.roomCode) copyInviteLink(ui.state.roomCode);
  });

  $('btn-add-bot').addEventListener('click', async () => {
    const res = await emitAck('room:add_bot', {});
    if (!res.ok) showToast(res.error, true);
  });

  $('btn-start-game').addEventListener('click', async () => {
    const res = await emitAck('room:start', {});
    if (!res.ok) showToast(res.error, true);
  });

  $('opt-public-coins').addEventListener('change', (e) => {
    emitAck('room:update_config', { publicCoinTotals: e.target.checked });
  });
  $('opt-crazy-end').addEventListener('change', (e) => {
    emitAck('room:update_config', { crazyCamelCrossStartEndsGame: e.target.checked });
  });
  $('opt-starter-mode').addEventListener('change', (e) => {
    const mode = e.target.value;
    const firstId = ui.state?.lobbyPlayers?.[0]?.id || null;
    emitAck('room:update_config', {
      startingPlayerMode: mode,
      startingPlayerId: mode === 'host_pick' ? firstId : null,
    });
  });
  $('opt-starter-player').addEventListener('change', (e) => {
    emitAck('room:update_config', { startingPlayerId: e.target.value });
  });

  // Spectator cards: drag-and-drop onto board OR click-to-place
  $('btn-spec-cheer').addEventListener('pointerdown', (ev) => {
    beginCardDrag(ev, {
      kind: 'SPECTATOR',
      side: 'CHEERING',
      imgSrc: './assets/ui/spectator_cheering.webp',
      onClick: () => {
        ui.selectedFinishCamel = null;
        ui.spectatorModeSide = ui.spectatorModeSide === 'CHEERING' ? null : 'CHEERING';
        renderGame();
      },
    });
  });
  $('btn-spec-boo').addEventListener('pointerdown', (ev) => {
    beginCardDrag(ev, {
      kind: 'SPECTATOR',
      side: 'BOOING',
      imgSrc: './assets/ui/spectator_booing.webp',
      onClick: () => {
        ui.selectedFinishCamel = null;
        ui.spectatorModeSide = ui.spectatorModeSide === 'BOOING' ? null : 'BOOING';
        renderGame();
      },
    });
  });
  $('btn-spec-cancel').addEventListener('click', () => {
    ui.spectatorModeSide = null;
    renderGame();
  });

  // Finish Bet confirm
  $('btn-bet-winner').addEventListener('click', () => {
    if (!ui.selectedFinishCamel) return;
    const cid = ui.selectedFinishCamel;
    ui.selectedFinishCamel = null;
    sendGameAction('PLACE_FINISH_BET', { camelId: cid, pile: 'OVERALL_WINNER' });
  });
  $('btn-bet-loser').addEventListener('click', () => {
    if (!ui.selectedFinishCamel) return;
    const cid = ui.selectedFinishCamel;
    ui.selectedFinishCamel = null;
    sendGameAction('PLACE_FINISH_BET', { camelId: cid, pile: 'OVERALL_LOSER' });
  });
  $('btn-bet-cancel').addEventListener('click', () => {
    ui.selectedFinishCamel = null;
    renderGame();
  });

  // Partnership modal
  $('btn-open-partner').addEventListener('click', () => {
    const game = ui.state?.game;
    if (!game) return;
    const list = $('partner-target-list');
    const avail = game.players.filter(
      (p) => p.id !== ui.state.meId && p.partnershipStatus === 'AVAILABLE'
    );
    list.innerHTML = '';
    for (const p of avail) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'partner-option';
      btn.innerHTML = `
        <span class="score-left">
          <img src="./assets/chars/char_${p.characterId}.webp" alt="" onerror="this.style.display='none';" />
          <span>${escapeHtml(p.name)}</span>
        </span>
        <span class="pill pill-purple">เลือก</span>
      `;
      btn.addEventListener('click', () => {
        $('modal-partner-select').classList.add('hidden');
        sendGameAction('ENTER_PARTNERSHIP', { targetPlayerId: p.id });
      });
      list.appendChild(btn);
    }
    $('modal-partner-select').classList.remove('hidden');
  });

  // Drawer & Modals & Mute
  $('btn-toggle-log').addEventListener('click', () => {
    $('log-drawer').classList.toggle('hidden');
  });
  $('btn-close-log').addEventListener('click', () => {
    $('log-drawer').classList.add('hidden');
  });
  $('lobby-rules-btn').addEventListener('click', () => $('modal-rules').classList.remove('hidden'));
  $('game-rules-btn').addEventListener('click', () => $('modal-rules').classList.remove('hidden'));
  $('lobby-mute-btn').addEventListener('click', () => {
    audio.toggleMute();
    updateMuteIcons();
  });
  $('game-mute-btn').addEventListener('click', () => {
    audio.toggleMute();
    updateMuteIcons();
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $(btn.dataset.closeModal).classList.add('hidden');
    });
  });

  // =========================================================================
  // SOCKET EVENTS & AUTO RECONNECT
  // =========================================================================
  socket.on('room:state', (state) => {
    ui.state = state;
    renderAll();
  });

  socket.on('room:kicked', ({ reason } = {}) => {
    clearSession();
    ui.state = null;
    showToast(reason || 'ถูกนำออกจากห้อง', true);
    renderAll();
  });

  socket.on('connect', async () => {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = (params.get('room') || '').trim().toUpperCase();
    const saved = loadSession();

    if (saved?.name && !$('input-player-name').value) {
      $('input-player-name').value = saved.name;
    }
    if (urlRoom) {
      $('input-room-code').value = urlRoom;
    }

    // Attempt automatic reconnect if session matches URL room (or no URL room specified)
    if (saved && saved.roomCode && saved.sessionToken) {
      if (!urlRoom || urlRoom === saved.roomCode) {
        const res = await emitAck('room:reconnect', {
          roomCode: saved.roomCode,
          sessionToken: saved.sessionToken,
        });
        if (res.ok) {
          ui.state = res.state;
          renderAll();
          return;
        }
        clearSession();
      }
    }
    renderAll();
  });

  updateMuteIcons();
  if (typeof window.preloadCamelUpAssets === 'function') {
    window.preloadCamelUpAssets();
  }
  renderAll();
})();
