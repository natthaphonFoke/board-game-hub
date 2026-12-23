import {
  createCardElement,
  createCardBackElement,
  getBagImageUrl,
  getCardImageUrl,
  getColorLabelTh,
  getGoodEmoji,
  getGoodNameTh,
} from './cardRenderer.js';

const PLAYER_COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'black'];

const PHASE_LABELS = {
  LOBBY: 'ห้องรอ',
  PHASE_1_MARKET: '1. ตลาด',
  PHASE_2_LOAD_BAG: '2. ใส่ถุง',
  PHASE_3_DECLARATION: '3. แจ้งของ',
  PHASE_4_INSPECTION: '4. ตรวจค้น',
  INSPECTION_REVEAL: '🔍 กำลังเปิดถุง',
  DEBT_SETTLEMENT: 'ชดใช้หนี้',
  BOOTY_DISTRIBUTION: 'แบ่ง Booty',
  PHASE_5_END_ROUND: 'จบรอบ',
  GAME_OVER_SCORING: 'จบเกม',
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function showToast(msg, type = 'info') {
  const box = document.getElementById('toast-container');
  if (!box) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s';
    setTimeout(() => el.remove(), 260);
  }, 2800);
}

export function renderColorPicker(container, { selectedColor, takenColors = [], onSelect }) {
  container.innerHTML = '';
  for (const c of PLAYER_COLORS) {
    const taken = takenColors.includes(c) && c !== selectedColor;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `color-choice${c === selectedColor ? ' selected' : ''}`;
    btn.disabled = taken;
    btn.innerHTML = `
      <img src="${getBagImageUrl(c)}" alt="${c}" />
      <span>${getColorLabelTh(c)}</span>
    `;
    btn.addEventListener('click', () => onSelect(c));
    container.appendChild(btn);
  }
}

export function renderLobby(state, actions) {
  const entryCard = document.getElementById('lobby-entry-card');
  const roomCard = document.getElementById('lobby-room-card');
  if (!state) {
    entryCard.classList.remove('hidden');
    roomCard.classList.add('hidden');
    return;
  }

  entryCard.classList.add('hidden');
  roomCard.classList.remove('hidden');

  const realMe = state.players.find((p) => p.id === (state.realPlayerId || state.viewerId));
  const isHost = Boolean(realMe?.isHost);

  document.getElementById('lobby-room-code').textContent = state.code;
  document.getElementById('lobby-player-count').textContent = String(state.players.length);

  document.getElementById('btn-close-room').classList.toggle('hidden', !isHost);
  const btnAddBot = document.getElementById('btn-add-bot');
  btnAddBot.classList.toggle('hidden', !isHost || state.players.length >= 6);

  const listEl = document.getElementById('lobby-players-list');
  listEl.innerHTML = '';
  for (let i = 0; i < 6; i++) {
    const p = state.players[i];
    const seat = document.createElement('div');
    if (!p) {
      seat.className = 'lobby-seat empty';
      seat.textContent = `ว่าง`;
    } else {
      seat.className = `lobby-seat${p.ready ? ' ready' : ''}`;
      seat.innerHTML = `
        <img class="lobby-seat-bag" src="${getBagImageUrl(p.color)}" alt="${p.color}" />
        <div class="lobby-seat-info">
          <div class="lobby-seat-name">${esc(p.name)}</div>
          <div class="lobby-seat-tags">
            ${p.isHost ? '<span class="mini-tag host">โฮสต์</span>' : ''}
            ${p.isBot ? '<span class="mini-tag bot">บอท</span>' : ''}
            ${p.ready ? '<span class="mini-tag ready">✓</span>' : '<span class="mini-tag">รอ</span>'}
            ${!p.connected && !p.isBot ? '<span class="mini-tag offline">หลุด</span>' : ''}
          </div>
        </div>
        ${isHost && p.id !== realMe.id ? `<button class="btn btn-danger btn-xs" data-remove="${p.id}" type="button" title="ลบออก">✕</button>` : ''}
      `;
      const remBtn = seat.querySelector('[data-remove]');
      if (remBtn) remBtn.addEventListener('click', () => actions.removePlayer(p.id));
    }
    listEl.appendChild(seat);
  }

  const taken = state.players.filter((p) => p.id !== realMe?.id).map((p) => p.color);
  renderColorPicker(document.getElementById('lobby-color-picker'), {
    selectedColor: realMe?.color || 'red',
    takenColors: taken,
    onSelect: (c) => actions.selectColor(c),
  });

  // Compact mode chip
  const n = state.players.length;
  const banner = document.getElementById('lobby-mode-banner');
  if (n < 3) {
    banner.textContent = `${n}/3–6 คน`;
  } else if (n === 3) {
    banner.textContent = '3 คน • ไร้ขนมปัง • 9 รอบ';
  } else if (n === 4) {
    banner.textContent = '4 คน • 8 รอบ';
  } else if (n === 5) {
    banner.textContent = '5 คน • 10 รอบ';
  } else {
    banner.textContent = '6 คน • รองฯ 2 คน • 9 รอบ';
  }

  const s = state.settings;
  const setCtrl = (id, val, prop = 'checked') => {
    const el = document.getElementById(id);
    if (!el) return;
    el[prop] = val;
    el.disabled = !isHost;
  };
  setCtrl('opt-royal', Boolean(s.enableRoyalGoods));
  setCtrl('opt-black-market', Boolean(s.enableBlackMarket));
  setCtrl('opt-market-mode', s.marketMode, 'value');
  setCtrl('opt-hand-size', String(s.handSize), 'value');
  setCtrl('opt-timer', Boolean(s.enableInspectionTimer));
  setCtrl('opt-anti-count', Boolean(s.enableAntiCardCount));
  setCtrl('opt-sandbox', Boolean(s.sandboxMode));

  const btnReady = document.getElementById('btn-toggle-ready');
  const btnStart = document.getElementById('btn-start-game');
  const hint = document.getElementById('lobby-status-hint');

  if (isHost) {
    btnReady.classList.add('hidden');
    btnStart.classList.remove('hidden');
    const allReady = state.players.every((p) => p.isHost || p.isBot || p.ready);
    const canStart = n >= 3 && n <= 6 && allReady;
    btnStart.disabled = !canStart;
    hint.textContent = n < 3 ? 'ต้องมีอย่างน้อย 3 คน' : !allReady ? 'รอเพื่อนกดพร้อม' : 'พร้อมเริ่มแล้ว';
  } else {
    btnStart.classList.add('hidden');
    btnReady.classList.remove('hidden');
    btnReady.textContent = realMe?.ready ? 'ยกเลิกพร้อม' : '✅ พร้อม';
    btnReady.className = realMe?.ready ? 'btn btn-ghost btn-lg' : 'btn btn-gold btn-lg';
    hint.textContent = 'รอโฮสต์เริ่มเกม';
  }
}

// ============================================================================
// MAIN GAME TABLE RENDERER
// ============================================================================

export function renderGame(state, uiCtx, actions) {
  const me = state.players.find((p) => p.id === state.viewerId);
  const realMe = state.players.find((p) => p.id === (state.realPlayerId || state.viewerId));
  if (!me) return;

  const isHost = Boolean(realMe?.isHost);

  // --- ZONE 1: TOP BAR ---
  document.getElementById('top-code-text').textContent = state.code;
  document.getElementById('top-round-text').textContent = `รอบ ${state.round}/${state.totalRounds}`;
  document.getElementById('top-phase-badge').textContent = PHASE_LABELS[state.phase] || state.phase;
  document.getElementById('top-draw-count').textContent = String(state.drawPileCount);

  const discardThumb = document.getElementById('top-discard-thumb');
  const discardCount = document.getElementById('top-discard-count');
  if (state.settings.marketMode === '1st_ed_dual') {
    discardCount.textContent = `${state.discardPileA.length}/${state.discardPileB.length}`;
    const topA = state.discardPileA[state.discardPileA.length - 1];
    discardThumb.innerHTML = topA ? `<img src="${getCardImageUrl(topA.id)}" alt="${esc(topA.nameTh)}" />` : '📦';
  } else {
    discardCount.textContent = String(state.discardPileCount);
    discardThumb.innerHTML = state.discardPileTop
      ? `<img src="${getCardImageUrl(state.discardPileTop.id)}" alt="${esc(state.discardPileTop.nameTh)}" />`
      : '📦';
  }

  // Black Market Piles Strip (ultra-clean icon + value)
  const bmStrip = document.getElementById('top-bm-piles');
  if (state.settings.enableBlackMarket) {
    bmStrip.classList.remove('hidden');
    bmStrip.innerHTML = ['pepper', 'mead', 'silk']
      .map((gid) => {
        const pile = state.blackMarketPiles[gid];
        const empty = !pile || pile.remaining === 0;
        return `<span class="bm-mini-badge${empty ? ' empty' : ''}" title="ตลาดมืด ${getGoodNameTh(gid)}">
          ${getGoodEmoji(gid)} ${empty ? '—' : `${pile.topValue}G`}
        </span>`;
      })
      .join('');
  } else {
    bmStrip.classList.add('hidden');
  }

  // Sandbox View Switcher
  const sandboxBar = document.getElementById('sandbox-controls');
  if (state.settings.sandboxMode && isHost) {
    sandboxBar.classList.remove('hidden');
    const sel = document.getElementById('sandbox-view-select');
    sel.innerHTML = state.players
      .map((p) => `<option value="${p.id}"${p.id === state.viewerId ? ' selected' : ''}>🧪 ${esc(p.name)}</option>`)
      .join('');
  } else {
    sandboxBar.classList.add('hidden');
  }

  const hasBots = state.players.some((p) => p.isBot);
  const btnBotsPause = document.getElementById('btn-bots-pause');
  if (hasBots && isHost) {
    btnBotsPause.classList.remove('hidden');
    btnBotsPause.textContent = state.botsPaused ? '▶️ บอท' : '⏸️ บอท';
  } else {
    btnBotsPause.classList.add('hidden');
  }

  renderPlayersRing(state, isHost, uiCtx, actions);
  renderCheckpointStage(state, me, uiCtx, actions);
  renderBribeTray(state, me, uiCtx, actions);
  renderEventLog(state);
  renderBottomDock(state, me, uiCtx, actions);
  syncActiveInspectionOverlay(state, uiCtx, actions);
  renderDebtModal(state, me, uiCtx, actions);
  renderBootyModal(state, me, uiCtx, actions);
  renderFinaleModal(state, isHost, actions);
}

function renderPlayersRing(state, isHost, uiCtx, actions) {
  const ring = document.getElementById('players-ring');
  ring.innerHTML = '';
  const is6P = state.mode === 'deputies_and_booty';
  const badgeSrc = is6P ? './assets/ui/deputy_badge.webp' : './assets/ui/sheriff_badge.webp';

  for (const p of state.players) {
    const isSelf = p.id === state.viewerId;
    const isTurn =
      (state.phase === 'PHASE_1_MARKET' && state.marketTurnPlayerId === p.id) ||
      (state.phase === 'PHASE_3_DECLARATION' && state.declarationTurnPlayerId === p.id) ||
      (state.phase === 'DEBT_SETTLEMENT' && state.activeDebt?.debtorId === p.id);

    const card = document.createElement('div');
    card.className = `player-stand-card${isSelf ? ' is-self' : ''}${p.isSheriff ? ' is-sheriff' : ''}${isTurn ? ' is-turn' : ''}`;

    // Compute gold delta floater for tactile motion
    const prevGold = uiCtx.prevGoldByPlayer?.[p.id];
    const goldDiff = typeof prevGold === 'number' ? p.gold - prevGold : 0;
    if (uiCtx.prevGoldByPlayer) uiCtx.prevGoldByPlayer[p.id] = p.gold;

    const legalChips = state.activeLegalGoods
      .map((gid) => {
        const cnt = p.stand.legalCounts[gid] || 0;
        return `<span class="good-chip${cnt === 0 ? ' zero' : ''}" title="${getGoodNameTh(gid)}">${getGoodEmoji(gid)}${cnt}</span>`;
      })
      .join('');

    const cbChip = `<span class="good-chip contraband-chip" title="ของเถื่อน (คว่ำหน้า)">🗡️${p.stand.hiddenContrabandCount}</span>`;
    const bmChip = state.settings.enableBlackMarket
      ? `<span class="good-chip bm-chip" title="ตลาดมืด">🕶️${p.stand.hiddenBlackMarketCount}</span>`
      : '';

    const offlineAssistBtn =
      isHost && !p.connected && !p.isBot && state.phase !== 'GAME_OVER_SCORING'
        ? `<button class="btn btn-outline-gold btn-xs" data-assist="${p.id}" type="button" title="ให้บอทช่วยเดิน">🤖</button>`
        : '';

    card.innerHTML = `
      ${goldDiff !== 0 ? `<span class="gold-delta-float ${goldDiff > 0 ? 'gain' : 'loss'}">${goldDiff > 0 ? '+' : ''}${goldDiff}G</span>` : ''}
      <div class="stand-head">
        <div class="stand-player-id">
          <div class="stand-avatar-wrap">
            <img class="stand-bag-img" src="${getBagImageUrl(p.color)}" alt="${p.color}" />
            ${p.isSheriff ? `<img class="stand-sheriff-badge" src="${badgeSrc}" alt="Sheriff" />` : ''}
          </div>
          <div style="min-width:0;">
            <div class="stand-name">${esc(p.name)}${isSelf ? ' • คุณ' : ''}</div>
            <div class="stand-sub">
              <span class="status-dot ${p.connected ? 'online' : 'offline'}"></span>
              <span>${p.isSheriff ? (is6P ? 'รองฯ' : 'นายอำเภอ') : 'พ่อค้า'}</span>
              <span>🃏${p.handCount}</span>
            </div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:4px;">
          ${offlineAssistBtn}
          <span class="stand-gold-pill">
            <img class="coin-icon-xs" src="./assets/ui/gold_coin.webp" alt="G" />
            ${p.gold}
          </span>
        </div>
      </div>
      <div class="stand-goods-row">
        ${legalChips}
        ${cbChip}
        ${bmChip}
      </div>
    `;

    const assistBtn = card.querySelector('[data-assist]');
    if (assistBtn) assistBtn.addEventListener('click', () => actions.assistOffline(p.id));
    ring.appendChild(card);
  }
}

function renderCheckpointStage(state, me, uiCtx, actions) {
  const banner = document.getElementById('stage-banner');
  const content = document.getElementById('stage-content');
  content.innerHTML = '';

  const sheriffs = state.players.filter((p) => p.isSheriff);
  const merchants = state.players.filter((p) => !p.isSheriff);

  // ---------------- PHASE 1: MARKET ----------------
  if (state.phase === 'PHASE_1_MARKET') {
    if (state.settings.marketMode === '2nd_ed_single') {
      banner.innerHTML = `
        <strong>📦 ตลาด — ทิ้ง 0–5 ใบ แล้วจั่วคืน</strong>
        <span>${merchants.filter((m) => m.marketDone).length}/${merchants.length}</span>
      `;
      const grid = document.createElement('div');
      grid.className = 'market-staged-grid';
      for (const m of merchants) {
        const box = document.createElement('div');
        box.className = `staged-box${m.marketDone ? ' done' : ''}`;
        box.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.82rem;">
            <strong>${esc(m.name)}</strong>
            <span class="mini-tag ${m.marketDone ? 'ready' : ''}">${m.marketDone ? '✓ เสร็จ' : '…'}</span>
          </div>
          <div class="staged-cards-row"></div>
        `;
        const row = box.querySelector('.staged-cards-row');
        if (m.stagedDiscard.length === 0) {
          row.innerHTML = `<span style="font-size:0.75rem;color:var(--text-muted);">${m.marketDone ? 'ข้าม' : '—'}</span>`;
        } else {
          for (const c of m.stagedDiscard) {
            row.appendChild(createCardElement(c, { size: 'sm' }));
          }
        }
        grid.appendChild(box);
      }
      content.appendChild(grid);
    } else {
      const activeP = state.players.find((p) => p.id === state.marketTurnPlayerId);
      const isMyTurn = state.marketTurnPlayerId === me.id;
      const stepText =
        state.market1stEdStep === 'SET_ASIDE'
          ? 'เลือกทิ้ง 0–5 ใบ'
          : state.market1stEdStep === 'DRAW'
            ? `จั่วคืนอีก ${state.marketDrawsRemaining} ใบ`
            : 'เลือกวางลงกอง A หรือ B';

      banner.innerHTML = `
        <strong>📦 ตลาด (2 กอง) — ${esc(activeP?.name || '-')}</strong>
        <span>${stepText}</span>
      `;

      const row = document.createElement('div');
      row.className = 'dual-market-row';

      const drawBox = document.createElement('div');
      drawBox.className = `dual-pile-box${isMyTurn && state.market1stEdStep === 'DRAW' ? ' actionable' : ''}`;
      drawBox.innerHTML = `<strong style="font-size:0.84rem;">กองจั่ว (${state.drawPileCount})</strong>`;
      drawBox.appendChild(createCardBackElement('md'));
      if (isMyTurn && state.market1stEdStep === 'DRAW') {
        const b = document.createElement('button');
        b.className = 'btn btn-gold btn-sm';
        b.textContent = 'จั่ว';
        b.addEventListener('click', () => actions.draw1stEd('DRAW'));
        drawBox.appendChild(b);
      }
      row.appendChild(drawBox);

      for (const [key, label, pile] of [
        ['DISCARD_A', 'กอง A', state.discardPileA],
        ['DISCARD_B', 'กอง B', state.discardPileB],
      ]) {
        const pBox = document.createElement('div');
        const actionable = isMyTurn && (state.market1stEdStep === 'DRAW' || state.market1stEdStep === 'PLACE');
        pBox.className = `dual-pile-box${actionable ? ' actionable' : ''}`;
        pBox.innerHTML = `<strong style="font-size:0.84rem;">${label} (${pile.length})</strong>`;
        const topCard = pile[pile.length - 1];
        if (topCard) {
          pBox.appendChild(createCardElement(topCard, { size: 'md' }));
        } else {
          pBox.innerHTML += `<div style="height:144px;display:flex;align-items:center;color:var(--text-muted);font-size:0.8rem;">ว่าง</div>`;
        }
        if (isMyTurn && state.market1stEdStep === 'DRAW' && pile.length > 0) {
          const b = document.createElement('button');
          b.className = 'btn btn-gold btn-sm';
          b.textContent = `หยิบ`;
          b.addEventListener('click', () => actions.draw1stEd(key));
          pBox.appendChild(b);
        }
        if (isMyTurn && state.market1stEdStep === 'PLACE') {
          const b = document.createElement('button');
          b.className = 'btn btn-wax btn-sm';
          b.textContent = `วางลง${label}`;
          b.addEventListener('click', () => actions.place1stEd(key));
          pBox.appendChild(b);
        }
        row.appendChild(pBox);
      }
      content.appendChild(row);
    }
    return;
  }

  // ---------------- PHASE 2: LOAD BAG ----------------
  if (state.phase === 'PHASE_2_LOAD_BAG') {
    banner.innerHTML = `
      <strong>🎒 จัดของใส่ถุง (1–5 ใบ)</strong>
      <span>${merchants.filter((m) => m.bag?.locked).length}/${merchants.length}</span>
    `;
    const grid = document.createElement('div');
    grid.className = 'checkpoint-bags-grid';
    for (const m of merchants) {
      const locked = Boolean(m.bag?.locked);
      const slot = document.createElement('div');
      slot.className = `bag-slot-card${locked ? ' status-passed' : ''}`;
      slot.innerHTML = `
        <img class="bag-slot-img" src="${getBagImageUrl(m.color)}" alt="${m.color}" />
        <div class="bag-owner-name">${esc(m.name)}</div>
        <span class="bag-status-pill ${locked ? 'passed' : 'waiting'}">
          ${locked ? `🔒 ${m.bag.count} ใบ` : '⏳ รอจัดถุง'}
        </span>
      `;
      grid.appendChild(slot);
    }
    content.appendChild(grid);
    return;
  }

  // ---------------- PHASE 3: DECLARATION ----------------
  if (state.phase === 'PHASE_3_DECLARATION') {
    const activeP = state.players.find((p) => p.id === state.declarationTurnPlayerId);
    const isMyTurn = state.declarationTurnPlayerId === me.id;
    banner.innerHTML = `
      <strong>📣 แจ้งรายการสินค้า</strong>
      <span>คิว: ${esc(activeP?.name || '-')}</span>
    `;

    if (isMyTurn && me.bag) {
      const panel = document.createElement('div');
      panel.className = 'declare-panel';
      panel.innerHTML = `
        <h3 class="font-display" style="color:#4a1c12;">ประกาศสินค้า (${me.bag.count} ใบ)</h3>
        <div class="declare-goods-grid"></div>
      `;
      const grid = panel.querySelector('.declare-goods-grid');
      for (const gid of state.activeLegalGoods) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'declare-good-btn';
        btn.innerHTML = `
          <img src="${getCardImageUrl(gid)}" alt="${getGoodNameTh(gid)}" />
          <span>${getGoodNameTh(gid)} ×${me.bag.count}</span>
        `;
        btn.addEventListener('click', () => actions.declareBag(gid));
        grid.appendChild(btn);
      }
      content.appendChild(panel);
    }

    const grid = document.createElement('div');
    grid.className = 'checkpoint-bags-grid';
    for (const m of merchants) {
      const decl = m.bag?.declaration;
      const slot = document.createElement('div');
      slot.className = `bag-slot-card${m.id === state.declarationTurnPlayerId ? ' selected' : ''}`;
      slot.innerHTML = `
        <img class="bag-slot-img" src="${getBagImageUrl(m.color)}" alt="${m.color}" />
        <div class="bag-owner-name">${esc(m.name)}</div>
        ${
          decl
            ? `<div class="declaration-seal">${getGoodEmoji(decl.goodId)} ${getGoodNameTh(decl.goodId)} ×${decl.count}</div>`
            : `<span class="bag-status-pill waiting">${m.id === state.declarationTurnPlayerId ? '🗣️ กำลังแจ้ง' : `🔒 ${m.bag?.count || 0} ใบ`}</span>`
        }
      `;
      grid.appendChild(slot);
    }
    content.appendChild(grid);
    return;
  }

  // ---------------- PHASE 4: INSPECTION ----------------
  const sheriffNames = sheriffs.map((s) => s.name).join(' & ');
  banner.innerHTML = `
    <strong>🏰 ด่านตรวจ — ${esc(sheriffNames)}</strong>
    <span>คลิกถุงเพื่อยื่นสินบน / ตรวจ</span>
  `;

  if (state.mode === 'deputies_and_booty') {
    const bootyBar = document.createElement('div');
    bootyBar.className = 'booty-tile-bar';
    bootyBar.innerHTML = `
      <strong style="color:var(--gold-bright);">🪙 กองกลาง Booty</strong>
      <div style="display:flex;align-items:center;gap:10px;font-weight:700;color:var(--gold-bright);">
        <span><img src="./assets/ui/gold_coin.webp" class="coin-icon-xs" alt="G" /> ${state.bootyTile.gold}G</span>
        <span>🃏 ${state.bootyTile.cards.length}</span>
      </div>
    `;
    content.appendChild(bootyBar);
  }

  const currentSelected = merchants.find((m) => m.id === uiCtx.selectedMerchantId);
  if (!currentSelected || (currentSelected.bag?.status !== 'DECLARED' && merchants.some((m) => m.bag?.status === 'DECLARED'))) {
    const firstOpen = merchants.find((m) => m.bag?.status === 'DECLARED') || merchants[0];
    uiCtx.selectedMerchantId = firstOpen?.id || null;
  }

  const grid = document.createElement('div');
  grid.className = 'checkpoint-bags-grid';

  for (const m of merchants) {
    const bag = m.bag;
    const status = bag?.status || 'DECLARED';
    const decl = bag?.declaration;
    const offerCount = state.bribeOffers.filter((o) => o.targetMerchantId === m.id).length;

    let statusClass = '';
    let statusLabel = '⏳ รอตรวจ';
    let pillClass = 'waiting';
    if (status === 'PASSED') {
      statusClass = 'status-passed';
      statusLabel = '✅ ผ่าน';
      pillClass = 'passed';
    } else if (status === 'INSPECTED_BUSTED') {
      statusClass = 'status-busted';
      statusLabel = '🔨 จับได้';
      pillClass = 'busted';
    } else if (status === 'INSPECTED_TRUTH') {
      statusClass = 'status-truth';
      statusLabel = '🎺 บริสุทธิ์';
      pillClass = 'truth';
    }

    const isSheriffFocused = status === 'DECLARED' && uiCtx.sheriffFocus?.merchantId === m.id;
    const slot = document.createElement('div');
    slot.dataset.merchantId = m.id;
    slot.dataset.bagStatus = status;
    slot.className = `bag-slot-card ${statusClass}${uiCtx.selectedMerchantId === m.id ? ' selected' : ''}${isSheriffFocused ? ' sheriff-focused' : ''}`;

    let votesHtml = '';
    if (state.mode === 'deputies_and_booty' && status === 'DECLARED') {
      votesHtml = `<div class="deputy-votes-row">${sheriffs
        .map((d) => {
          const v = bag?.deputyVotes?.[d.id];
          if (!v) return `<span class="vote-pill">${esc(d.name)}: …</span>`;
          return `<span class="vote-pill ${v.vote === 'PASS' ? 'pass' : 'inspect'}">${esc(d.name)}: ${v.vote === 'PASS' ? 'ผ่าน' : 'ตรวจ'}</span>`;
        })
        .join('')}</div>`;
    }

    slot.innerHTML = `
      ${isSheriffFocused ? `<span class="sheriff-eye-badge">👁️ ${esc(uiCtx.sheriffFocus.sheriffName || 'นายอำเภอ')} กำลังเล็ง!</span>` : ''}
      ${offerCount > 0 ? `<span class="bag-offer-badge">💰${offerCount}</span>` : ''}
      <img class="bag-slot-img" src="${getBagImageUrl(m.color)}" alt="${m.color}" />
      <div class="bag-owner-name">${esc(m.name)}</div>
      ${decl ? `<div class="declaration-seal">${getGoodEmoji(decl.goodId)} ${getGoodNameTh(decl.goodId)} ×${decl.count}</div>` : ''}
      <span class="bag-status-pill ${pillClass}">${statusLabel}</span>
      ${votesHtml}
    `;

    slot.addEventListener('click', () => {
      uiCtx.selectedMerchantId = m.id;
      if (me.isSheriff && status === 'DECLARED' && actions.focusBag) {
        actions.focusBag(m.id);
      }
      renderCheckpointStage(state, me, uiCtx, actions);
      renderBribeTray(state, me, uiCtx, actions);
    });
    grid.appendChild(slot);
  }
  content.appendChild(grid);
}

// ============================================================================
// ZONE 3: BRIBE TRAY & EVENT LOG
// ============================================================================

function formatOfferSummary(offer, state) {
  const parts = [];
  if (offer.gold > 0) parts.push(`🪙${offer.gold}G`);
  if (offer.standLegalCards?.length > 0) {
    const grouped = {};
    for (const c of offer.standLegalCards) grouped[c.nameTh] = (grouped[c.nameTh] || 0) + 1;
    parts.push(Object.entries(grouped).map(([k, v]) => `${k}×${v}`).join(', '));
  }
  if (offer.standContrabandCount > 0) {
    parts.push(`🗡️ลับ×${offer.standContrabandCount}`);
  }
  const bagEntries = Object.entries(offer.bagPromisedGoods || {}).filter(([, v]) => v > 0);
  if (bagEntries.length > 0) {
    parts.push(`🎒${bagEntries.map(([g, v]) => `${getGoodNameTh(g)}×${v}`).join(',')}`);
  }
  if (state.mode === 'deputies_and_booty') {
    const tgtName =
      offer.targetSheriff === 'ALL'
        ? 'Booty'
        : state.players.find((p) => p.id === offer.targetSheriff)?.name || 'รองฯ';
    parts.push(`→${tgtName}`);
  }
  return parts.join(' • ') || 'คำสัญญา';
}

function renderBribeTray(state, me, uiCtx, actions) {
  const panel = document.getElementById('bribe-tray-panel');
  const container = document.getElementById('bribe-tray-content');
  const pill = document.getElementById('bribe-target-pill');

  if (state.phase !== 'PHASE_4_INSPECTION') {
    panel.classList.add('is-idle');
    pill.textContent = PHASE_LABELS[state.phase] || '';
    container.innerHTML = `<div style="color:var(--text-muted);font-size:0.78rem;text-align:center;">เปิดใช้งานในเฟส 4</div>`;
    return;
  }

  panel.classList.remove('is-idle');
  const target = state.players.find((p) => p.id === uiCtx.selectedMerchantId && !p.isSheriff);
  if (!target) {
    pill.textContent = 'เลือกถุง';
    container.innerHTML = `<div style="color:var(--text-muted);font-size:0.8rem;">คลิกเลือกถุงกลางโต๊ะ</div>`;
    return;
  }

  const bag = target.bag;
  const isResolved = !bag || bag.status !== 'DECLARED';
  pill.textContent = target.name;
  container.innerHTML = '';

  const is6P = state.mode === 'deputies_and_booty';
  const offersForBag = state.bribeOffers.filter((o) => o.targetMerchantId === target.id);

  // 1. Sheriff / Deputy Decision Box
  if (me.isSheriff && !isResolved) {
    const decBox = document.createElement('div');
    decBox.className = 'sheriff-decision-box';
    const myVote = is6P ? bag.deputyVotes?.[me.id] : null;
    decBox.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.82rem;">
        <strong>${esc(target.name)}</strong>
        <span style="color:var(--gold-bright);">${getGoodEmoji(bag.declaration.goodId)} ${getGoodNameTh(bag.declaration.goodId)} ×${bag.declaration.count}</span>
      </div>
      ${myVote ? `<div style="color:#86efac;font-size:0.76rem;">โหวตแล้ว: ${myVote.vote === 'PASS' ? 'ผ่าน' : 'ตรวจ'} (รออีกรองฯ)</div>` : ''}
      <div class="decision-btn-row">
        <button id="btn-dec-pass" class="btn btn-emerald btn-sm" type="button">✅ ${is6P ? 'โหวตผ่าน' : 'ปล่อยผ่าน'}</button>
        <button id="btn-dec-inspect" class="btn btn-wax btn-sm" type="button">🔍 ${is6P ? 'โหวตตรวจ' : 'เปิดตรวจ!'}</button>
      </div>
    `;
    decBox.querySelector('#btn-dec-pass').addEventListener('click', () => {
      if (is6P) actions.deputyVote(target.id, 'PASS', null);
      else actions.sheriffPass(target.id, null);
    });
    decBox.querySelector('#btn-dec-inspect').addEventListener('click', () => {
      if (is6P) actions.deputyVote(target.id, 'INSPECT', null);
      else actions.sheriffInspect(target.id, null);
    });
    container.appendChild(decBox);
  }

  // 2. Active Offers
  if (offersForBag.length > 0) {
    for (const offer of offersForBag) {
      const offeror = state.players.find((p) => p.id === offer.offerorId);
      const isInspectOffer = offer.intent === 'INSPECT';
      const card = document.createElement('div');
      card.className = `offer-card${isInspectOffer ? ' intent-inspect' : ''}`;
      card.innerHTML = `
        <div class="offer-head">
          <strong>${esc(offeror?.name || '-')}</strong>
          <span class="offer-intent-tag ${isInspectOffer ? 'inspect' : 'pass'}">
            ${isInspectOffer ? '🔍 จ้างตรวจ' : '✅ ขอผ่าน'}
          </span>
        </div>
        <div class="offer-items">${esc(formatOfferSummary(offer, state))}</div>
        ${offer.promiseText ? `<div class="offer-promise">"${esc(offer.promiseText)}"</div>` : ''}
        <div class="offer-actions" style="display:flex;gap:6px;margin-top:3px;"></div>
      `;
      const actRow = card.querySelector('.offer-actions');

      if (!isResolved && me.isSheriff) {
        const canAccept = offer.targetSheriff === 'ALL' || offer.targetSheriff === me.id;
        if (canAccept) {
          const accBtn = document.createElement('button');
          accBtn.type = 'button';
          accBtn.className = isInspectOffer ? 'btn btn-wax btn-xs' : 'btn btn-gold btn-xs';
          accBtn.textContent = isInspectOffer ? '🤝 รับ & ตรวจ' : '🤝 รับ & ผ่าน';
          accBtn.addEventListener('click', () => {
            if (is6P) actions.deputyVote(target.id, offer.intent, offer.id);
            else if (isInspectOffer) actions.sheriffInspect(target.id, offer.id);
            else actions.sheriffPass(target.id, offer.id);
          });
          actRow.appendChild(accBtn);
        }
      }

      if (!isResolved && offer.offerorId === me.id) {
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-ghost btn-xs';
        cancelBtn.textContent = '✕ ยกเลิก';
        cancelBtn.addEventListener('click', () => actions.cancelBribe(offer.id));
        actRow.appendChild(cancelBtn);
      }

      container.appendChild(card);
    }
  }

  // 3. Clean Bribe Builder
  if (!isResolved && !me.isSheriff) {
    const isOwnBag = target.id === me.id;
    const draft = uiCtx.bribeDraft;
    if (draft.targetMerchantId !== target.id) {
      draft.targetMerchantId = target.id;
      draft.intent = isOwnBag ? 'PASS' : 'INSPECT';
      draft.targetSheriff = 'ALL';
      draft.gold = Math.min(me.gold, 5);
      draft.standLegalIds = [];
      draft.standContrabandIds = [];
      draft.bagPromisedGoods = {};
      draft.promiseText = '';
    }
    draft.gold = Math.min(draft.gold, me.gold);
    draft.standLegalIds = draft.standLegalIds.filter((uid) => me.stand.legal.some((c) => c.uid === uid));
    draft.standContrabandIds = draft.standContrabandIds.filter((uid) => (me.stand.contraband || []).some((c) => c.uid === uid));

    const builder = document.createElement('div');
    builder.className = 'bribe-builder';
    const sheriffs = state.players.filter((p) => p.isSheriff);

    builder.innerHTML = `
      <div class="builder-row">
        <strong style="color:var(--gold-bright);">💰 ยื่นสินบน</strong>
        <div style="display:flex;gap:4px;">
          <button type="button" class="chip-toggle${draft.intent === 'PASS' ? ' active' : ''}" data-intent="PASS">ขอผ่าน</button>
          <button type="button" class="chip-toggle${draft.intent === 'INSPECT' ? ' active' : ''}" data-intent="INSPECT">จ้างตรวจ</button>
        </div>
      </div>
      ${
        is6P
          ? `<div class="builder-row">
              <span>ให้:</span>
              <select id="bribe-target-sheriff" class="medieval-select compact-select">
                <option value="ALL"${draft.targetSheriff === 'ALL' ? ' selected' : ''}>ทั้งคู่ (Booty)</option>
                ${sheriffs.map((s) => `<option value="${s.id}"${draft.targetSheriff === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}
              </select>
            </div>`
          : ''
      }
      <div class="builder-row">
        <span>🪙 ทอง (${me.gold}G)</span>
        <div style="display:flex;align-items:center;gap:4px;">
          <input id="bribe-gold-input" type="number" min="0" max="${me.gold}" value="${draft.gold}" class="medieval-input" style="width:68px;padding:4px 7px;font-size:0.82rem;" />
          <button type="button" class="chip-toggle" data-addgold="5">+5</button>
          <button type="button" class="chip-toggle" data-addgold="10">+10</button>
        </div>
      </div>
      <div id="bribe-stand-legal-section"></div>
      <div id="bribe-stand-cb-section"></div>
      <div id="bribe-bag-promise-section"></div>
      <input id="bribe-promise-text" type="text" maxlength="140" class="medieval-input" style="padding:5px 8px;font-size:0.78rem;" placeholder="คำสัญญา (ไม่บังคับ)..." value="${esc(draft.promiseText)}" />
      <button id="btn-submit-bribe" class="btn btn-gold btn-sm btn-block" type="button">💰 ยื่นข้อเสนอ</button>
    `;

    builder.querySelectorAll('[data-intent]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.intent = btn.dataset.intent;
        renderBribeTray(state, me, uiCtx, actions);
      });
    });

    const sheriffSel = builder.querySelector('#bribe-target-sheriff');
    if (sheriffSel) sheriffSel.addEventListener('change', () => (draft.targetSheriff = sheriffSel.value));

    const goldInput = builder.querySelector('#bribe-gold-input');
    goldInput.addEventListener('input', () => {
      draft.gold = Math.max(0, Math.min(me.gold, Math.floor(Number(goldInput.value || 0))));
    });
    builder.querySelectorAll('[data-addgold]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.gold = Math.min(me.gold, draft.gold + Number(btn.dataset.addgold));
        goldInput.value = String(draft.gold);
      });
    });

    const legalSec = builder.querySelector('#bribe-stand-legal-section');
    if (me.stand.legal.length > 0) {
      legalSec.innerHTML = `<div style="margin-bottom:3px;color:var(--text-muted);font-size:0.72rem;">ของบนแผง:</div><div class="builder-chips"></div>`;
      const chips = legalSec.querySelector('.builder-chips');
      for (const c of me.stand.legal) {
        const active = draft.standLegalIds.includes(c.uid);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `chip-toggle${active ? ' active' : ''}`;
        btn.textContent = `${getGoodEmoji(c.id)}${c.nameTh}`;
        btn.addEventListener('click', () => {
          if (active) draft.standLegalIds = draft.standLegalIds.filter((x) => x !== c.uid);
          else draft.standLegalIds.push(c.uid);
          renderBribeTray(state, me, uiCtx, actions);
        });
        chips.appendChild(btn);
      }
    }

    const cbSec = builder.querySelector('#bribe-stand-cb-section');
    if ((me.stand.contraband || []).length > 0) {
      cbSec.innerHTML = `<div style="margin-bottom:3px;color:#fca5a5;font-size:0.72rem;">ของเถื่อนบนแผง:</div><div class="builder-chips"></div>`;
      const chips = cbSec.querySelector('.builder-chips');
      for (const c of me.stand.contraband) {
        const active = draft.standContrabandIds.includes(c.uid);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `chip-toggle${active ? ' active' : ''}`;
        btn.textContent = `🗡️${c.nameTh}`;
        btn.addEventListener('click', () => {
          if (active) draft.standContrabandIds = draft.standContrabandIds.filter((x) => x !== c.uid);
          else draft.standContrabandIds.push(c.uid);
          renderBribeTray(state, me, uiCtx, actions);
        });
        chips.appendChild(btn);
      }
    }

    const bagSec = builder.querySelector('#bribe-bag-promise-section');
    if (isOwnBag) {
      const promiseGoods = [...state.activeLegalGoods, 'pepper', 'mead', 'silk', 'crossbow'];
      bagSec.innerHTML = `<div style="margin-bottom:3px;color:var(--gold-bright);font-size:0.72rem;">สัญญาของในถุง (บลัฟได้):</div><div class="builder-chips"></div>`;
      const chips = bagSec.querySelector('.builder-chips');
      for (const gid of promiseGoods) {
        const cnt = draft.bagPromisedGoods[gid] || 0;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `chip-toggle${cnt > 0 ? ' active' : ''}`;
        btn.textContent = `${getGoodEmoji(gid)}${cnt > 0 ? `×${cnt}` : ''}`;
        btn.title = getGoodNameTh(gid);
        btn.addEventListener('click', () => {
          draft.bagPromisedGoods[gid] = cnt >= 3 ? 0 : cnt + 1;
          renderBribeTray(state, me, uiCtx, actions);
        });
        chips.appendChild(btn);
      }
    }

    const textInput = builder.querySelector('#bribe-promise-text');
    textInput.addEventListener('input', () => (draft.promiseText = textInput.value));

    builder.querySelector('#btn-submit-bribe').addEventListener('click', () => {
      const cleanedBagPromises = {};
      for (const [k, v] of Object.entries(draft.bagPromisedGoods)) {
        if (v > 0) cleanedBagPromises[k] = v;
      }
      actions.submitBribe({
        targetMerchantId: target.id,
        intent: draft.intent,
        targetSheriff: is6P ? draft.targetSheriff : 'ALL',
        gold: draft.gold,
        standLegalIds: [...draft.standLegalIds],
        standContrabandIds: [...draft.standContrabandIds],
        bagPromisedGoods: isOwnBag ? cleanedBagPromises : {},
        promiseText: draft.promiseText,
      });
    });

    container.appendChild(builder);
  }
}

function renderEventLog(state) {
  const list = document.getElementById('event-log-list');
  const wasAtBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  list.innerHTML = '';
  for (const entry of state.actionLog) {
    const div = document.createElement('div');
    div.className = `log-entry ${entry.type || 'info'}`;
    div.textContent = entry.text;
    list.appendChild(div);
  }
  if (wasAtBottom) list.scrollTop = list.scrollHeight;
}

// ============================================================================
// ZONE 4: BOTTOM PERSONAL DOCK & FAN HAND
// ============================================================================

function renderBottomDock(state, me, uiCtx, actions) {
  const is6P = state.mode === 'deputies_and_booty';
  document.getElementById('self-bag-icon').src = getBagImageUrl(me.color);
  document.getElementById('self-name').textContent = me.name;
  const roleBadge = document.getElementById('self-role-badge');
  roleBadge.textContent = me.isSheriff ? (is6P ? '🛡️ รองฯ' : '⭐ นายอำเภอ') : 'พ่อค้า';
  roleBadge.className = `role-badge${me.isSheriff ? ' sheriff' : ''}`;
  document.getElementById('self-gold').textContent = String(me.gold);
  document.getElementById('self-cb-count').textContent = String(
    me.stand.hiddenContrabandCount + me.stand.hiddenBlackMarketCount,
  );

  const summaryEl = document.getElementById('self-stand-summary');
  summaryEl.innerHTML = state.activeLegalGoods
    .map((gid) => {
      const cnt = me.stand.legalCounts[gid] || 0;
      return `<span class="good-chip${cnt === 0 ? ' zero' : ''}" title="${getGoodNameTh(gid)}">${getGoodEmoji(gid)} ${cnt}</span>`;
    })
    .join('');

  const bmBtns = document.getElementById('self-bm-claim-btns');
  bmBtns.innerHTML = '';
  for (const gid of me.claimableBlackMarket || []) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-gold btn-xs';
    btn.textContent = `🕶️ แลก${getGoodNameTh(gid)}`;
    btn.addEventListener('click', () => actions.claimBlackMarket(gid));
    bmBtns.appendChild(btn);
  }

  const instr = document.getElementById('hand-instruction');
  const controls = document.getElementById('hand-action-controls');
  const fan = document.getElementById('hand-fan');
  controls.innerHTML = '';
  fan.innerHTML = '';

  const hand = me.hand || [];
  uiCtx.selectedHandUids = new Set([...uiCtx.selectedHandUids].filter((uid) => hand.some((c) => c.uid === uid)));

  const canSelectForMarket2nd =
    state.phase === 'PHASE_1_MARKET' && state.settings.marketMode === '2nd_ed_single' && !me.isSheriff && !me.marketDone;
  const canSelectForMarket1st =
    state.phase === 'PHASE_1_MARKET' &&
    state.settings.marketMode === '1st_ed_dual' &&
    state.marketTurnPlayerId === me.id &&
    state.market1stEdStep === 'SET_ASIDE';
  const canSelectForBag = state.phase === 'PHASE_2_LOAD_BAG' && !me.isSheriff && !(me.bag && me.bag.locked);
  const canSelect = canSelectForMarket2nd || canSelectForMarket1st || canSelectForBag;

  const selCount = uiCtx.selectedHandUids.size;

  if (canSelectForMarket2nd) {
    instr.textContent = `เลือกทิ้ง 0–5 ใบ (${selCount}/5)`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-gold btn-sm';
    btn.textContent = selCount === 0 ? '✅ ข้าม' : `✅ ทิ้ง ${selCount} ใบ`;
    btn.addEventListener('click', () => actions.submitMarket2nd([...uiCtx.selectedHandUids]));
    controls.appendChild(btn);
  } else if (canSelectForMarket1st) {
    instr.textContent = `พักทิ้ง 0–5 ใบ (${selCount}/5)`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-gold btn-sm';
    btn.textContent = selCount === 0 ? '✅ ข้าม' : `📦 พัก ${selCount} ใบ`;
    btn.addEventListener('click', () => actions.setAside1stEd([...uiCtx.selectedHandUids]));
    controls.appendChild(btn);
  } else if (canSelectForBag) {
    instr.textContent = `เลือกใส่ถุง 1–5 ใบ (${selCount}/5)`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-wax btn-sm';
    btn.disabled = selCount < 1 || selCount > 5;
    btn.textContent = `🔒 ปิดถุง (${selCount})`;
    btn.addEventListener('click', () => actions.loadBag([...uiCtx.selectedHandUids]));
    controls.appendChild(btn);
  } else if (me.isSheriff) {
    instr.textContent = `⭐ รอบนี้คุณเป็น${is6P ? 'รองนายอำเภอ' : 'นายอำเภอ'}`;
  } else if (me.bag?.cards && state.phase !== 'PHASE_1_MARKET' && state.phase !== 'PHASE_2_LOAD_BAG') {
    const bagSummary = me.bag.cards.map((c) => c.nameTh).join(', ');
    instr.textContent = `🎒 ในถุง: ${bagSummary}`;
  } else {
    instr.textContent = `มือ (${hand.length})`;
  }

  // Drag-and-Drop onto center stage
  const stageEl = document.getElementById('checkpoint-stage');
  if (stageEl && !stageEl.dataset.dndBound) {
    stageEl.dataset.dndBound = '1';
    stageEl.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types?.includes('text/sheriff-card')) {
        e.preventDefault();
        stageEl.style.borderColor = '#4ade80';
      }
    });
    stageEl.addEventListener('dragleave', () => {
      stageEl.style.borderColor = '';
    });
    stageEl.addEventListener('drop', (e) => {
      stageEl.style.borderColor = '';
      const uid = e.dataTransfer?.getData('text/sheriff-card');
      if (!uid || !stageEl._onCardDrop) return;
      e.preventDefault();
      stageEl._onCardDrop(uid);
    });
  }
  if (stageEl) {
    stageEl._onCardDrop = canSelect
      ? (uid) => {
          if (!hand.some((c) => c.uid === uid)) return;
          if (!uiCtx.selectedHandUids.has(uid)) {
            if (uiCtx.selectedHandUids.size >= 5) {
              showToast('เลือกได้สูงสุด 5 ใบ', 'error');
              return;
            }
            uiCtx.selectedHandUids.add(uid);
            actions.onCardSelectSound();
            renderBottomDock(state, me, uiCtx, actions);
          }
        }
      : null;
  }

  const mid = (hand.length - 1) / 2;
  hand.forEach((card, idx) => {
    const isSelected = uiCtx.selectedHandUids.has(card.uid);
    const isNewCard = uiCtx.seenHandUids && !uiCtx.seenHandUids.has(card.uid);
    if (uiCtx.seenHandUids) uiCtx.seenHandUids.add(card.uid);

    const el = createCardElement(card, {
      size: 'md',
      selectable: canSelect,
      selected: isSelected,
      draggable: canSelect,
      extraClass: isNewCard ? 'deal-in' : '',
      onClick: canSelect
        ? () => {
            if (uiCtx.selectedHandUids.has(card.uid)) {
              uiCtx.selectedHandUids.delete(card.uid);
            } else {
              if (uiCtx.selectedHandUids.size >= 5) {
                showToast('เลือกได้สูงสุด 5 ใบ', 'error');
                return;
              }
              uiCtx.selectedHandUids.add(card.uid);
            }
            actions.onCardSelectSound();
            renderBottomDock(state, me, uiCtx, actions);
          }
        : null,
    });
    const angle = (idx - mid) * 2.1;
    const drop = Math.abs(idx - mid) * 2.4;
    el.style.setProperty('--fan-angle', `${angle.toFixed(2)}deg`);
    el.style.setProperty('--fan-drop', `${drop.toFixed(1)}px`);
    if (isNewCard) el.style.animationDelay = `${idx * 45}ms`;

    if (canSelect) {
      el.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('text/sheriff-card', card.uid);
      });
    }
    fan.appendChild(el);
  });
}

// ============================================================================
// SYNCHRONIZED INTERACTIVE CLICK-TO-FLIP 3D BAG-OPENING CINEMA
// ============================================================================

let mountedRevealSeq = 0;
let mountedFlippedSet = new Set();
let verdictSlammedSeq = 0;

function spawnConfetti(container) {
  const wrap = document.createElement('div');
  wrap.className = 'cinema-confetti';
  const colors = ['#facc15', '#fbbf24', '#fef08a', '#4ade80', '#f97316'];
  for (let i = 0; i < 28; i++) {
    const piece = document.createElement('span');
    piece.className = 'confetti-piece';
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = colors[i % colors.length];
    piece.style.animationDelay = `${Math.random() * 0.4}s`;
    wrap.appendChild(piece);
  }
  container.appendChild(wrap);
}

export function syncActiveInspectionOverlay(state, uiCtx, actions) {
  const overlay = document.getElementById('reveal-overlay');
  if (!overlay) return;

  const ai = state.phase === 'INSPECTION_REVEAL' ? state.activeInspection : null;
  if (!ai) {
    if (mountedRevealSeq !== 0) {
      mountedRevealSeq = 0;
      mountedFlippedSet = new Set();
      verdictSlammedSeq = 0;
      overlay.classList.add('hidden');
      overlay.innerHTML = '';
    }
    return;
  }

  const realMe = state.players.find((p) => p.id === (state.realPlayerId || state.viewerId));
  const isInspector = ai.inspectorIds.includes(state.viewerId);
  const allInspectorsBotsOrOffline = ai.inspectorIds.every((id) => {
    const p = state.players.find((pl) => pl.id === id);
    return !p || p.isBot || !p.connected;
  });
  const canFlip = isInspector || (Boolean(realMe?.isHost) && allInspectorsBotsOrOffline);
  const canFinish = isInspector || Boolean(realMe?.isHost) || ai.merchantId === state.viewerId;

  // 1. Mount fresh overlay once per inspection seq (preserves smooth 3D flip transitions!)
  if (mountedRevealSeq !== ai.seq) {
    mountedRevealSeq = ai.seq;
    mountedFlippedSet = new Set();
    verdictSlammedSeq = 0;

    const bagImgUrl = getBagImageUrl(ai.merchantColor || 'red');
    overlay.classList.remove('hidden');
    overlay.innerHTML = `
      <div class="reveal-box" id="cinema-reveal-box" style="position:relative;overflow:hidden;">
        <div style="font-size:0.86rem;color:var(--text-muted);margin-bottom:4px;">
          <strong>${esc(ai.merchantName)}</strong> • แจ้ง ${getGoodEmoji(ai.declaredGoodId)} ${getGoodNameTh(ai.declaredGoodId)} ×${ai.declaredCount}
        </div>

        <div class="cinema-bag-stage">
          <img id="cinema-bag-img" class="cinema-bag-img" src="${bagImgUrl}" alt="Opening Bag" />
          <div id="cinema-status-line" class="cinema-status-line"></div>
        </div>

        <div class="reveal-cards-row" id="cinema-cards-row"></div>

        <div class="cinema-verdict-wrap">
          <div id="cinema-verdict-stamp" class="reveal-stamp pending-hidden"></div>
        </div>

        <div class="cinema-actions-row" id="cinema-actions-row"></div>
      </div>
    `;

    const row = overlay.querySelector('#cinema-cards-row');
    ai.slots.forEach((slot) => {
      const scene = document.createElement('div');
      scene.className = `flip-card-scene${canFlip ? ' can-flip' : ''}`;
      scene.dataset.slotIndex = String(slot.index);

      const inner = document.createElement('div');
      inner.className = 'flip-card-inner';

      const backFace = document.createElement('div');
      backFace.className = 'flip-card-face';
      backFace.appendChild(createCardBackElement('md'));

      const frontFace = document.createElement('div');
      frontFace.className = 'flip-card-face flip-card-front';

      inner.appendChild(backFace);
      inner.appendChild(frontFace);
      scene.appendChild(inner);

      if (canFlip) {
        scene.addEventListener('click', () => {
          if (mountedFlippedSet.has(slot.index)) return;
          actions.flipRevealCard(slot.index, false);
        });
        scene.addEventListener('mouseenter', () => {
          if (!mountedFlippedSet.has(slot.index)) actions.hoverRevealCard(slot.index);
        });
        scene.addEventListener('mouseleave', () => {
          actions.hoverRevealCard(null);
        });
      }

      row.appendChild(scene);
    });

    if (actions.playSound) {
      actions.playSound('bag_unclasp');
      actions.playSound('drumroll_open');
    }
  }

  // 2. Incrementally flip any newly revealed cards in smooth 3D!
  const bagImg = overlay.querySelector('#cinema-bag-img');
  const statusLine = overlay.querySelector('#cinema-status-line');
  const stampEl = overlay.querySelector('#cinema-verdict-stamp');
  const boxEl = overlay.querySelector('#cinema-reveal-box');
  const actionsRow = overlay.querySelector('#cinema-actions-row');

  let flippedNowCount = 0;
  for (const slot of ai.slots) {
    if (slot.flipped && slot.card && !mountedFlippedSet.has(slot.index)) {
      mountedFlippedSet.add(slot.index);
      flippedNowCount += 1;

      const scene = overlay.querySelector(`.flip-card-scene[data-slot-index="${slot.index}"]`);
      if (scene) {
        scene.classList.remove('can-flip', 'inspector-hovering');
        const frontFace = scene.querySelector('.flip-card-front');
        const inner = scene.querySelector('.flip-card-inner');
        frontFace.innerHTML = '';
        frontFace.appendChild(
          createCardElement(slot.card, {
            size: 'md',
            extraClass: slot.card.matched ? 'matched' : 'confiscated',
          }),
        );
        // Next frame triggers crisp 3D rotateY(0 -> 180deg) transition!
        requestAnimationFrame(() => {
          inner.classList.add('is-flipped');
          scene.classList.add(slot.card.matched ? 'pop-matched' : 'pop-busted');
        });
      }
    }
  }

  if (flippedNowCount > 0 && actions.playSound) {
    actions.playSound('card_flip');
  }

  if (ai.flippedIndices.length > 0 && bagImg) {
    bagImg.classList.add('opened');
  }

  // 3. Status line & verdict slam once all cards flipped
  const inspectorLabel = (ai.inspectorNames || []).join(' & ') || 'นายอำเภอ';
  if (!ai.allFlipped) {
    statusLine.textContent = canFlip
      ? `👆 คลิกเปิดการ์ดทีละใบ! (${ai.flippedIndices.length}/${ai.declaredCount})`
      : `👀 ${inspectorLabel} กำลังเปิดถุง… (${ai.flippedIndices.length}/${ai.declaredCount})`;
  } else {
    statusLine.textContent = ai.isTruthful ? 'เปิดครบทุกใบ — พูดความจริง 100%!' : 'เปิดเจอของไม่ตรงคำประกาศ!';
    if (verdictSlammedSeq !== ai.seq) {
      verdictSlammedSeq = ai.seq;
      stampEl.className = `reveal-stamp ${ai.isTruthful ? 'innocent' : 'busted'}`;
      stampEl.textContent = ai.isTruthful ? `🎺 บริสุทธิ์! +${ai.totalPenalty}G` : `🔨 จับได้! -${ai.totalPenalty}G`;
      if (ai.isTruthful) {
        if (actions.playSound) actions.playSound('trumpet_innocent');
        spawnConfetti(boxEl);
      } else {
        if (actions.playSound) actions.playSound('gavel_busted');
        boxEl.classList.add('cinema-shake');
      }
    }
  }

  // 4. Action buttons (Flip All vs Continue)
  actionsRow.innerHTML = '';
  if (!ai.allFlipped && canFlip) {
    const btnAll = document.createElement('button');
    btnAll.type = 'button';
    btnAll.className = 'btn btn-outline-gold btn-sm';
    btnAll.textContent = '⚡ เปิดทั้งหมด';
    btnAll.addEventListener('click', () => actions.flipRevealCard(null, true));
    actionsRow.appendChild(btnAll);
  } else if (ai.allFlipped && canFinish) {
    const btnNext = document.createElement('button');
    btnNext.type = 'button';
    btnNext.className = 'btn btn-gold btn-sm';
    btnNext.textContent = 'ต่อ →';
    btnNext.addEventListener('click', () => actions.finishReveal());
    actionsRow.appendChild(btnNext);
  }
}

export function updateRevealHover(hover) {
  const overlay = document.getElementById('reveal-overlay');
  if (!overlay || overlay.classList.contains('hidden')) return;
  if (hover && hover.seq !== mountedRevealSeq) return;
  overlay.querySelectorAll('.flip-card-scene[data-slot-index]').forEach((scene) => {
    const idx = Number(scene.dataset.slotIndex);
    const isHovered =
      hover && hover.index === idx && !mountedFlippedSet.has(idx) && !scene.classList.contains('can-flip');
    scene.classList.toggle('inspector-hovering', Boolean(isHovered));
  });
}

// ============================================================================
// MODALS: SECRET STAND, DISCARD PILE, DEBT, BOOTY, RULES, GRAND FINALE
// ============================================================================

export function openMyStandModal(state) {
  const me = state.players.find((p) => p.id === state.viewerId);
  if (!me) return;
  const body = document.getElementById('modal-my-stand-body');
  body.innerHTML = '';

  const cbSec = document.createElement('div');
  cbSec.innerHTML = `<h3 class="sub-title" style="color:var(--gold-bright);">🗡️ ของเถื่อน &amp; Royal (${(me.stand.contraband || []).length})</h3><div class="finale-cards-wrap"></div>`;
  const cbWrap = cbSec.querySelector('.finale-cards-wrap');
  if ((me.stand.contraband || []).length === 0) {
    cbWrap.innerHTML = `<span style="color:var(--text-muted);font-size:0.84rem;">ยังไม่มี</span>`;
  } else {
    for (const c of me.stand.contraband) cbWrap.appendChild(createCardElement(c, { size: 'md' }));
  }
  body.appendChild(cbSec);

  if (state.settings.enableBlackMarket) {
    const bmSec = document.createElement('div');
    bmSec.innerHTML = `<h3 class="sub-title" style="color:var(--gold-bright);">🕶️ ตลาดมืด (${(me.stand.blackMarket || []).length})</h3><div class="finale-cards-wrap"></div>`;
    const bmWrap = bmSec.querySelector('.finale-cards-wrap');
    if ((me.stand.blackMarket || []).length === 0) {
      bmWrap.innerHTML = `<span style="color:var(--text-muted);font-size:0.84rem;">ยังไม่มี</span>`;
    } else {
      for (const c of me.stand.blackMarket) bmWrap.appendChild(createCardElement(c, { size: 'md' }));
    }
    body.appendChild(bmSec);
  }

  openModal('modal-my-stand');
}

export function openDiscardModal(state) {
  const body = document.getElementById('modal-discard-body');
  body.innerHTML = '';
  if (state.settings.marketMode === '1st_ed_dual') {
    for (const [label, pile] of [
      ['กอง A', state.discardPileA],
      ['กอง B', state.discardPileB],
    ]) {
      const sec = document.createElement('div');
      sec.innerHTML = `<h3 class="sub-title" style="color:var(--gold-bright);">${label} (${pile.length})</h3><div class="finale-cards-wrap"></div>`;
      const wrap = sec.querySelector('.finale-cards-wrap');
      if (pile.length === 0) {
        wrap.innerHTML = `<span style="color:var(--text-muted);font-size:0.82rem;">ว่าง</span>`;
      } else {
        for (const c of pile) wrap.appendChild(createCardElement(c, { size: 'sm' }));
      }
      body.appendChild(sec);
    }
  } else {
    body.innerHTML = `<div style="font-size:0.84rem;color:var(--text-muted);">ใบบนสุด (${state.discardPileCount} ใบ)</div><div class="finale-cards-wrap"></div>`;
    const wrap = body.querySelector('.finale-cards-wrap');
    if (state.discardPileTop) {
      wrap.appendChild(createCardElement(state.discardPileTop, { size: 'lg' }));
    } else {
      wrap.innerHTML = `<span style="color:var(--text-muted);">ว่าง</span>`;
    }
  }
  openModal('modal-discard');
}

function renderDebtModal(state, me, uiCtx, actions) {
  const modal = document.getElementById('modal-debt');
  if (state.phase !== 'DEBT_SETTLEMENT' || !state.activeDebt || uiCtx.revealPlaying) {
    modal.classList.add('hidden');
    if (state.phase !== 'DEBT_SETTLEMENT') uiCtx.selectedDebtUids.clear();
    updateBackdrop();
    return;
  }

  const debt = state.activeDebt;
  const debtor = state.players.find((p) => p.id === debt.debtorId);
  const creditorLabel =
    debt.creditor.type === 'BOOTY'
      ? 'Booty'
      : state.players.find((p) => p.id === debt.creditor.id)?.name || 'เจ้าหนี้';

  const body = document.getElementById('modal-debt-body');
  body.innerHTML = '';

  if (debt.debtorId !== me.id) {
    body.innerHTML = `
      <p style="font-size:0.9rem;">
        รอ <strong>${esc(debtor?.name)}</strong> ส่งสินค้าชดใช้ <strong style="color:#fb923c;">${debt.remainingDebt}G</strong> ให้ ${esc(creditorLabel)}
      </p>
    `;
    modal.classList.remove('hidden');
    updateBackdrop();
    return;
  }

  const pool = debt.stage === 'LEGAL' ? me.stand.legal : me.stand.contraband || [];
  uiCtx.selectedDebtUids = new Set([...uiCtx.selectedDebtUids].filter((uid) => pool.some((c) => c.uid === uid)));
  const pickedCards = pool.filter((c) => uiCtx.selectedDebtUids.has(c.uid));
  const pickedSum = pickedCards.reduce((s, c) => s + c.value, 0);
  const allSelected = pickedCards.length === pool.length;
  const canSubmit = pickedCards.length > 0 && (allSelected || pickedSum >= debt.remainingDebt);

  body.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.9rem;">
      <span>เลือก${debt.stage === 'LEGAL' ? 'สินค้าถูกกฎหมาย' : 'ของเถื่อน'}ให้ ${esc(creditorLabel)}</span>
      <strong style="color:var(--gold-bright);">${pickedSum}G / ${debt.remainingDebt}G</strong>
    </div>
    <div class="finale-cards-wrap" id="debt-cards-wrap"></div>
    <div style="display:flex;justify-content:flex-end;margin-top:8px;">
      <button id="btn-debt-submit" class="btn btn-wax" type="button"${canSubmit ? '' : ' disabled'}>ส่งมอบ (${pickedSum}G)</button>
    </div>
  `;

  const wrap = body.querySelector('#debt-cards-wrap');
  for (const c of pool) {
    const selected = uiCtx.selectedDebtUids.has(c.uid);
    wrap.appendChild(
      createCardElement(c, {
        size: 'md',
        selectable: true,
        selected,
        onClick: () => {
          if (selected) uiCtx.selectedDebtUids.delete(c.uid);
          else uiCtx.selectedDebtUids.add(c.uid);
          renderDebtModal(state, me, uiCtx, actions);
        },
      }),
    );
  }

  body.querySelector('#btn-debt-submit').addEventListener('click', () => {
    actions.submitDebt([...uiCtx.selectedDebtUids]);
  });

  modal.classList.remove('hidden');
  updateBackdrop();
}

function renderBootyModal(state, me, uiCtx, actions) {
  const modal = document.getElementById('modal-booty');
  if (state.phase !== 'BOOTY_DISTRIBUTION' || !state.bootyDistribution) {
    modal.classList.add('hidden');
    updateBackdrop();
    return;
  }

  const bd = state.bootyDistribution;
  const [d1Id, d2Id] = state.sheriffIds;
  const d1 = state.players.find((p) => p.id === d1Id);
  const d2 = state.players.find((p) => p.id === d2Id);
  const isDeputy = state.sheriffIds.includes(me.id);
  const body = document.getElementById('modal-booty-body');

  if (!isDeputy) {
    body.innerHTML = `<p style="font-size:0.9rem;">รอ <strong>${esc(d1?.name)}</strong> &amp; <strong>${esc(d2?.name)}</strong> ตกลงแบ่งเศษ Booty…</p>`;
    modal.classList.remove('hidden');
    updateBackdrop();
    return;
  }

  const draft = uiCtx.bootyDraft;
  if (bd.remainderGold > 0 && !draft.goldTo) draft.goldTo = d1Id;
  for (const c of bd.remainderCards) {
    if (!draft.cardsTo[c.uid]) draft.cardsTo[c.uid] = d1Id;
  }

  const partnerId = state.sheriffIds.find((id) => id !== me.id);
  const partnerProp = bd.proposals[partnerId];
  const myProp = bd.proposals[me.id];

  body.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.86rem;">
      <span>ตกลงแบ่งเศษให้ตรงกัน</span>
      <strong style="color:#fbbf24;">⏱️ <span id="booty-countdown">30</span> วิ</strong>
    </div>
    <div id="booty-items-form" style="display:flex;flex-direction:column;gap:8px;"></div>
    ${partnerProp ? `<button id="btn-match-partner" class="btn btn-emerald btn-sm btn-block" type="button">🤝 ตกลงตามข้อเสนอเพื่อน</button>` : ''}
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;">
      <span style="font-size:0.78rem;color:var(--text-muted);">${myProp ? '✓ ส่งแล้ว' : ''}</span>
      <button id="btn-booty-submit" class="btn btn-gold btn-sm" type="button">ยืนยัน</button>
    </div>
  `;

  const form = body.querySelector('#booty-items-form');
  const makeTargetSelect = (current, onChange) => {
    const sel = document.createElement('select');
    sel.className = 'medieval-select compact-select';
    sel.innerHTML = `
      <option value="${d1Id}"${current === d1Id ? ' selected' : ''}>${esc(d1?.name)}</option>
      <option value="${d2Id}"${current === d2Id ? ' selected' : ''}>${esc(d2?.name)}</option>
      <option value="DISCARD"${current === 'DISCARD' ? ' selected' : ''}>ทิ้ง</option>
    `;
    sel.addEventListener('change', () => onChange(sel.value));
    return sel;
  };

  if (bd.remainderGold > 0) {
    const row = document.createElement('div');
    row.className = 'builder-row';
    row.innerHTML = `<strong>🪙 ${bd.remainderGold}G</strong>`;
    row.appendChild(makeTargetSelect(draft.goldTo, (v) => (draft.goldTo = v)));
    form.appendChild(row);
  }
  for (const c of bd.remainderCards) {
    const row = document.createElement('div');
    row.className = 'builder-row';
    row.innerHTML = `<strong>${getGoodEmoji(c.id)} ${esc(c.nameTh)}</strong>`;
    row.appendChild(makeTargetSelect(draft.cardsTo[c.uid], (v) => (draft.cardsTo[c.uid] = v)));
    form.appendChild(row);
  }

  const matchBtn = body.querySelector('#btn-match-partner');
  if (matchBtn) matchBtn.addEventListener('click', () => actions.submitBootyProposal(partnerProp));
  body.querySelector('#btn-booty-submit').addEventListener('click', () => {
    actions.submitBootyProposal({ goldTo: draft.goldTo, cardsTo: { ...draft.cardsTo } });
  });

  modal.classList.remove('hidden');
  updateBackdrop();
}

function renderFinaleModal(state, isHost, actions) {
  const modal = document.getElementById('modal-finale');
  if (state.phase !== 'GAME_OVER_SCORING' || !state.finalScoring) {
    modal.classList.add('hidden');
    updateBackdrop();
    return;
  }

  const fs = state.finalScoring;
  const winnerNames = fs.winners.map((w) => w.name).join(' & ');
  const body = document.getElementById('modal-finale-body');

  const kqHtml = Object.values(fs.kingQueenAwards)
    .map((aw) => {
      const kingsText = aw.kings.length
        ? `👑 ${aw.kings.map((k) => `${esc(k.name)}(${k.count})`).join(', ')} +${aw.kingPayout}`
        : '👑 —';
      const queensText = aw.queenCancelled
        ? '<span style="color:var(--text-muted);">👸 เสมอที่ 1</span>'
        : aw.queens.length
          ? `👸 ${aw.queens.map((q) => `${esc(q.name)}(${q.count})`).join(', ')} +${aw.queenPayout}`
          : '<span style="color:var(--text-muted);">👸 —</span>';
      return `
        <div class="kq-card">
          <div style="font-weight:700;color:var(--gold-bright);margin-bottom:3px;">${getGoodEmoji(aw.goodId)} ${esc(aw.nameTh)}</div>
          <div>${kingsText}</div>
          <div>${queensText}</div>
        </div>
      `;
    })
    .join('');

  const rowsHtml = fs.standings
    .map(
      (s) => `
      <tr class="${s.isWinner ? 'winner-row' : ''}">
        <td>#${s.rank}</td>
        <td>${s.isWinner ? '🏆 ' : ''}${esc(s.name)}</td>
        <td>${s.gold}</td>
        <td>${s.legalValue} <small>(${s.legalGoodsCardCount})</small></td>
        <td>${s.contrabandValue + s.royalValue} <small>(${s.contrabandGoodsCardCount})</small></td>
        <td>${s.blackMarketValue}</td>
        <td>+${s.totalBonus}</td>
        <td style="color:var(--gold-bright);font-size:1rem;"><strong>${s.totalScore}</strong></td>
      </tr>
    `,
    )
    .join('');

  body.innerHTML = `
    <div class="finale-winner-banner">
      <h3 class="font-display">🏆 ${esc(winnerNames)} — ${fs.winners[0]?.totalScore || 0} คะแนน</h3>
    </div>

    <div class="kq-awards-grid">${kqHtml}</div>

    <div style="overflow-x:auto;">
      <table class="score-table">
        <thead>
          <tr>
            <th>#</th>
            <th>ผู้เล่น</th>
            <th>🪙</th>
            <th>ถูกกม.</th>
            <th>เถื่อน/Royal</th>
            <th>🕶️</th>
            <th>👑</th>
            <th>รวม</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>

    <div id="finale-reveals-grid" class="finale-reveals-grid"></div>

    <div style="display:flex;justify-content:flex-end;gap:10px;">
      ${
        isHost
          ? `
        <button id="btn-finale-lobby" class="btn btn-ghost" type="button">🏠 ห้องรอ</button>
        <button id="btn-finale-rematch" class="btn btn-wax" type="button">🔄 เล่นใหม่</button>
      `
          : `<span style="font-size:0.82rem;color:var(--text-muted);">รอโฮสต์…</span>`
      }
    </div>
  `;

  const revealsGrid = body.querySelector('#finale-reveals-grid');
  for (const s of fs.standings) {
    const box = document.createElement('div');
    box.className = 'finale-stand-box';
    box.innerHTML = `<strong>${esc(s.name)}</strong><div class="finale-cards-wrap"></div>`;
    const wrap = box.querySelector('.finale-cards-wrap');
    const secretCards = [...(s.stand.contraband || []), ...(s.stand.blackMarket || [])];
    if (secretCards.length === 0) {
      wrap.innerHTML = `<span style="font-size:0.78rem;color:var(--text-muted);">สายขาว 100%</span>`;
    } else {
      for (const c of secretCards) wrap.appendChild(createCardElement(c, { size: 'sm' }));
    }
    revealsGrid.appendChild(box);
  }

  const btnRematch = body.querySelector('#btn-finale-rematch');
  if (btnRematch) btnRematch.addEventListener('click', () => actions.rematch(false));
  const btnLobby = body.querySelector('#btn-finale-lobby');
  if (btnLobby) btnLobby.addEventListener('click', () => actions.rematch(true));

  modal.classList.remove('hidden');
  updateBackdrop();
}

export function openRulesModal(masterData, currentState) {
  const body = document.getElementById('modal-rules-body');
  const is3P = currentState && currentState.players.length === 3;

  const legalRows = (masterData?.cards?.legal || [])
    .map((c) => {
      const cnt = is3P ? c.countIn3P : c.countTotal;
      return `<tr><td>${getGoodEmoji(c.id)} ${esc(c.nameTh)}</td><td>${cnt}</td><td>${c.value}G</td><td>-${c.penalty}G</td><td>${c.kingBonus}/${c.queenBonus}G</td></tr>`;
    })
    .join('');

  const cbRows = (masterData?.cards?.contraband || [])
    .map((c) => {
      const cnt = is3P ? c.countIn3P : c.countTotal;
      return `<tr><td>${getGoodEmoji(c.id)} ${esc(c.nameTh)}</td><td>${cnt}</td><td>${c.value}G</td><td>-${c.penalty}G</td><td>${c.blackMarketEligible ? '🕶️ แลกได้' : '—'}</td></tr>`;
    })
    .join('');

  const royalRows = (masterData?.cards?.royal || [])
    .map((c) => {
      const cnt = is3P ? c.countIn3P : c.countTotal;
      return `<tr><td>👑 ${esc(c.nameTh)}</td><td>${cnt}</td><td>${c.value}G</td><td>-${c.penalty}G</td><td>=${getGoodNameTh(c.legalEquivalentType)} ×${c.legalEquivalentCount}</td></tr>`;
    })
    .join('');

  body.innerHTML = `
    <div class="rules-grid">
      <div class="rules-card-box">
        <h4>5 เฟสต่อรอบ</h4>
        <ul>
          <li><strong>1. ตลาด:</strong> ทิ้ง 0–5 ใบ แล้วจั่วคืน</li>
          <li><strong>2. ใส่ถุง:</strong> ใส่ 1–5 ใบ แล้วปิดกระดุม</li>
          <li><strong>3. แจ้งของ:</strong> ประกาศสินค้าถูกกฎหมาย 1 ชนิด</li>
          <li><strong>4. ตรวจค้น:</strong> ติดสินบน / ปล่อยผ่าน / เปิดตรวจ</li>
          <li><strong>5. จบรอบ:</strong> จั่วครบมือ เปลี่ยนนายอำเภอ</li>
        </ul>
      </div>
      <div class="rules-card-box">
        <h4>กฎสำคัญ</h4>
        <ul>
          <li><strong>เงินไม่พอ:</strong> ถูกกฎหมาย → ของเถื่อน → ยกหนี้ (ห้ามตลาดมืด)</li>
          <li><strong>ตลาดมืด:</strong> 3 ใบเหมือนกัน แลกการ์ดแต้มสูงในเฟส 4</li>
          <li><strong>6 คน:</strong> รองฯ 2 คนโหวต ตรงกันใช้ Booty • แตกเสียงคนตรวจรับคนเดียว</li>
          <li><strong>เสมอ:</strong> คะแนน → ใบถูกกม. → ใบของเถื่อน+Royal</li>
        </ul>
      </div>
    </div>

    <div style="overflow-x:auto;">
      <table class="score-table">
        <thead><tr><th>สินค้า (${is3P ? '3 คน' : '4–6 คน'})</th><th>ใบ</th><th>ค่า</th><th>ปรับ</th><th>โบนัส / พิเศษ</th></tr></thead>
        <tbody>${legalRows}${cbRows}${royalRows}</tbody>
      </table>
    </div>
  `;

  openModal('modal-rules');
}

export function openModal(id) {
  document.getElementById(id)?.classList.remove('hidden');
  updateBackdrop();
}

export function closeModal(id) {
  document.getElementById(id)?.classList.add('hidden');
  updateBackdrop();
}

function updateBackdrop() {
  const anyOpen = ['modal-my-stand', 'modal-discard', 'modal-debt', 'modal-booty', 'modal-rules', 'modal-finale'].some(
    (id) => !document.getElementById(id)?.classList.contains('hidden'),
  );
  document.getElementById('modal-backdrop')?.classList.toggle('hidden', !anyOpen);
}

/**
 * Update the live Sheriff spotlight ring/badge in place without touching the Bribe Builder inputs.
 */
export function updateSheriffSpotlight(uiCtx) {
  const slots = document.querySelectorAll('#checkpoint-stage .bag-slot-card[data-merchant-id]');
  slots.forEach((slot) => {
    const mid = slot.dataset.merchantId;
    const isOpen = slot.dataset.bagStatus === 'DECLARED';
    const focused = isOpen && uiCtx.sheriffFocus?.merchantId === mid;
    slot.classList.toggle('sheriff-focused', focused);
    const existing = slot.querySelector('.sheriff-eye-badge');
    if (focused) {
      const label = `👁️ ${uiCtx.sheriffFocus.sheriffName || 'นายอำเภอ'} กำลังเล็ง!`;
      if (existing) {
        existing.textContent = label;
      } else {
        const badge = document.createElement('span');
        badge.className = 'sheriff-eye-badge';
        badge.textContent = label;
        slot.prepend(badge);
      }
    } else if (existing) {
      existing.remove();
    }
  });
}
