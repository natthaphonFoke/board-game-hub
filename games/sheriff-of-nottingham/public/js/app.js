import { soundEngine } from './audio.js';
import {
  showToast,
  renderColorPicker,
  renderLobby,
  renderGame,
  openMyStandModal,
  openDiscardModal,
  openRulesModal,
  closeModal,
  updateSheriffSpotlight,
  updateRevealHover,
} from './ui.js';

const socket = window.io('/sheriff-of-nottingham', {
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
});

let masterData = null;
let gameState = null;
let selectedEntryColor = 'red';
let lastPlayedRevealSeq = 0;
let lastPhase = null;
let lastBribeCount = 0;

const uiCtx = {
  selectedMerchantId: null,
  selectedHandUids: new Set(),
  selectedDebtUids: new Set(),
  seenHandUids: new Set(),
  prevGoldByPlayer: {},
  sheriffFocus: null, // { sheriffId, sheriffName, merchantId }
  revealPlaying: false,
  bribeDraft: {
    targetMerchantId: null,
    intent: 'PASS',
    targetSheriff: 'ALL',
    gold: 5,
    standLegalIds: [],
    standContrabandIds: [],
    bagPromisedGoods: {},
    promiseText: '',
  },
  bootyDraft: {
    goldTo: null,
    cardsTo: {},
  },
};

function getSessionKey(code) {
  return `sheriff_session_${String(code || '').toUpperCase()}`;
}

function saveSession(code, token) {
  if (!code || !token) return;
  localStorage.setItem(getSessionKey(code), token);
  localStorage.setItem('sheriff_last_room', code);
}

function loadSession(code) {
  if (!code) return null;
  return localStorage.getItem(getSessionKey(code));
}

function clearSession(code) {
  if (code) localStorage.removeItem(getSessionKey(code));
}

function updateUrlRoom(code) {
  const url = new URL(window.location.href);
  if (code) url.searchParams.set('room', code);
  else url.searchParams.delete('room');
  window.history.replaceState({}, '', url.toString());
}

function copyInviteLink(code) {
  const url = new URL(window.location.href);
  url.searchParams.set('room', code);
  navigator.clipboard
    ?.writeText(url.toString())
    .then(() => showToast(`คัดลอกลิงก์ห้อง ${code} แล้ว!`, 'success'))
    .catch(() => showToast(`รหัสห้อง: ${code}`, 'info'));
}

function updateSoundButtons() {
  const muted = soundEngine.isMuted();
  const lobbyBtn = document.getElementById('lobby-btn-sound');
  const gameBtn = document.getElementById('btn-game-sound');
  if (lobbyBtn) lobbyBtn.textContent = muted ? '🔇 ปิด' : '🔊 เสียง';
  if (gameBtn) gameBtn.textContent = muted ? '🔇' : '🔊';
}

function switchScreen(name) {
  document.getElementById('screen-lobby').classList.toggle('active', name === 'lobby');
  document.getElementById('screen-game').classList.toggle('active', name === 'game');
}

function emitAck(event, payload = {}) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res) => {
      if (!res || res.ok === false) {
        showToast(res?.error || 'ไม่สามารถดำเนินการได้', 'error');
      }
      resolve(res || { ok: false });
    });
  });
}

// ============================================================================
// ACTIONS PASSED INTO UI
// ============================================================================

const actions = {
  selectColor: (color) => emitAck('room:select_color', { color }),
  removePlayer: (targetPlayerId) => emitAck('room:remove_player', { targetPlayerId }),
  assistOffline: (targetPlayerId) => emitAck('game:assist_offline', { targetPlayerId }),
  focusBag: (merchantId) => socket.emit('game:sheriff_focus', { merchantId }),
  hoverRevealCard: (index) => socket.emit('game:reveal_hover', { index }),
  flipRevealCard: (index, flipAll = false) => emitAck('game:reveal_flip', { index, flipAll }),
  finishReveal: () => emitAck('game:reveal_finish', {}),
  playSound: (name) => soundEngine.play(name),
  onCardSelectSound: () => soundEngine.play('card_select'),

  submitMarket2nd: async (cardUids) => {
    const res = await emitAck('game:market_2nd_submit', { cardUids });
    if (res.ok) {
      uiCtx.selectedHandUids.clear();
      soundEngine.play('card_select');
    }
  },
  setAside1stEd: async (cardUids) => {
    const res = await emitAck('game:market_1st_set_aside', { cardUids });
    if (res.ok) {
      uiCtx.selectedHandUids.clear();
      soundEngine.play('card_select');
    }
  },
  draw1stEd: async (source) => {
    const res = await emitAck('game:market_1st_draw', { source });
    if (res.ok) soundEngine.play('card_select');
  },
  place1stEd: async (targetPile) => {
    const res = await emitAck('game:market_1st_place', { targetPile });
    if (res.ok) soundEngine.play('card_select');
  },
  loadBag: async (cardUids) => {
    const res = await emitAck('game:load_bag', { cardUids });
    if (res.ok) {
      uiCtx.selectedHandUids.clear();
      soundEngine.play('bag_snap');
    }
  },
  declareBag: async (goodId) => {
    const res = await emitAck('game:declare_bag', { goodId });
    if (res.ok) soundEngine.play('phase_chime');
  },
  claimBlackMarket: async (goodId) => {
    const res = await emitAck('game:claim_black_market', { goodId });
    if (res.ok) {
      soundEngine.play('coin_clink');
      showToast('แลกการ์ดตลาดมืดแล้ว!', 'success');
    }
  },
  submitBribe: async (offer) => {
    const res = await emitAck('game:bribe_submit', offer);
    if (res.ok) {
      soundEngine.play('coin_clink');
      showToast('ยื่นสินบนแล้ว!', 'success');
    }
  },
  cancelBribe: async (offerId) => {
    await emitAck('game:bribe_cancel', { offerId });
  },
  sheriffPass: async (merchantId, acceptedOfferId) => {
    const res = await emitAck('game:sheriff_pass', { merchantId, acceptedOfferId });
    if (res.ok) soundEngine.play(acceptedOfferId ? 'coin_clink' : 'phase_chime');
  },
  sheriffInspect: async (merchantId, acceptedOfferId) => {
    await emitAck('game:sheriff_inspect', { merchantId, acceptedOfferId });
  },
  deputyVote: async (merchantId, vote, acceptedOfferId) => {
    const res = await emitAck('game:deputy_vote', { merchantId, vote, acceptedOfferId });
    if (res.ok) soundEngine.play('card_select');
  },
  submitDebt: async (cardUids) => {
    const res = await emitAck('game:debt_submit', { cardUids });
    if (res.ok) {
      uiCtx.selectedDebtUids.clear();
      soundEngine.play('coin_clink');
    }
  },
  submitBootyProposal: async (proposal) => {
    const res = await emitAck('game:booty_propose', proposal);
    if (res.ok) soundEngine.play('coin_clink');
  },
  rematch: async (returnToLobby) => {
    await emitAck('room:rematch', { returnToLobby });
  },
};

// ============================================================================
// STATE APPLICATION & AUDIO CUES
// ============================================================================

function applyState(state) {
  const prevPhase = lastPhase;
  gameState = state;
  lastPhase = state.phase;

  if (state.phase === 'LOBBY') {
    uiCtx.prevGoldByPlayer = {};
    uiCtx.seenHandUids.clear();
    uiCtx.sheriffFocus = null;
    uiCtx.revealPlaying = false;
    switchScreen('lobby');
    renderLobby(state, actions);
    return;
  }

  switchScreen('game');

  if (prevPhase && prevPhase !== state.phase) {
    uiCtx.selectedHandUids.clear();
    if (state.phase !== 'PHASE_4_INSPECTION') {
      uiCtx.sheriffFocus = null;
    }
    if (state.phase === 'GAME_OVER_SCORING') {
      soundEngine.play('victory_fanfare');
    } else if (state.phase === 'PHASE_4_INSPECTION') {
      soundEngine.play('phase_chime');
      const me = state.players.find((p) => p.id === state.viewerId);
      const firstOpen = state.players.find((p) => !p.isSheriff && p.bag?.status === 'DECLARED');
      if (me?.isSheriff && firstOpen) {
        actions.focusBag(firstOpen.id);
      }
    }
  }

  // Play coin chime for everyone when a new bribe drops onto the tray
  const bribeCount = (state.bribeOffers || []).length;
  if (state.phase === 'PHASE_4_INSPECTION' && bribeCount > lastBribeCount) {
    soundEngine.play('coin_clink');
  }
  lastBribeCount = bribeCount;

  uiCtx.revealPlaying = state.phase === 'INSPECTION_REVEAL';
  renderGame(state, uiCtx, actions);
}

// Live 500ms timer updater for Inspection Timer & 30s Booty Split
setInterval(() => {
  if (!gameState) return;
  const timerBadge = document.getElementById('top-timer-badge');
  if (
    gameState.inspectionTimer?.enabled &&
    (gameState.phase === 'PHASE_4_INSPECTION' ||
      gameState.phase === 'INSPECTION_REVEAL' ||
      gameState.phase === 'DEBT_SETTLEMENT')
  ) {
    timerBadge.classList.remove('hidden');
    if (gameState.inspectionTimer.paused) {
      const sec = Math.ceil((gameState.inspectionTimer.remainingMs || 0) / 1000);
      timerBadge.textContent = `⏸️ ${formatSec(sec)}`;
      timerBadge.classList.remove('urgent');
    } else if (gameState.inspectionTimer.endsAt) {
      const sec = Math.max(0, Math.ceil((gameState.inspectionTimer.endsAt - Date.now()) / 1000));
      timerBadge.textContent = `⏱️ ${formatSec(sec)}`;
      timerBadge.classList.toggle('urgent', sec <= 30);
    }
  } else {
    timerBadge.classList.add('hidden');
  }

  const bootyCd = document.getElementById('booty-countdown');
  if (bootyCd && gameState.bootyDistribution?.deadlineAt) {
    const sec = Math.max(0, Math.ceil((gameState.bootyDistribution.deadlineAt - Date.now()) / 1000));
    bootyCd.textContent = String(sec);
  }
}, 500);

function formatSec(totalSec) {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ============================================================================
// SOCKET EVENTS
// ============================================================================

socket.on('game:state', (state) => {
  applyState(state);
});

socket.on('sheriff:focus', (focus) => {
  uiCtx.sheriffFocus = focus;
  if (gameState && gameState.phase === 'PHASE_4_INSPECTION') {
    updateSheriffSpotlight(uiCtx);
  }
});

socket.on('sheriff:reveal_hover', (hover) => {
  updateRevealHover(hover);
});

socket.on('room:closed', ({ roomCode, message }) => {
  clearSession(roomCode);
  gameState = null;
  lastPhase = null;
  updateUrlRoom(null);
  switchScreen('lobby');
  renderLobby(null, actions);
  showToast(message || 'ห้องถูกปิดแล้ว', 'error');
});

socket.on('room:kicked', ({ roomCode, message }) => {
  clearSession(roomCode);
  gameState = null;
  lastPhase = null;
  updateUrlRoom(null);
  switchScreen('lobby');
  renderLobby(null, actions);
  showToast(message || 'คุณถูกเชิญออกจากห้อง', 'error');
});

socket.on('connect', () => {
  // Attempt seamless auto-reconnect if we already had an active room session
  const urlRoom = new URL(window.location.href).searchParams.get('room');
  const code = (gameState?.code || urlRoom || '').trim().toUpperCase();
  if (!code) return;
  const token = loadSession(code);
  if (!token) return;
  socket.emit('room:reconnect', { roomCode: code, playerToken: token }, (res) => {
    if (res?.ok && res.state) {
      applyState(res.state);
      showToast(`เชื่อมต่อกลับเข้าห้อง ${res.roomCode} สำเร็จ!`, 'success');
    }
  });
});

// ============================================================================
// DOM INITIALIZATION & EVENT BINDINGS
// ============================================================================

async function refreshRoomPreview(code) {
  const clean = String(code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const box = document.getElementById('room-preview-box');
  if (clean.length < 3) {
    box.classList.add('hidden');
    renderEntryColors([]);
    return;
  }
  try {
    const res = await fetch(`./api/rooms/${encodeURIComponent(clean)}`);
    const data = await res.json();
    if (data.exists) {
      box.classList.remove('hidden');
      box.innerHTML = `พบห้อง <strong>${data.roomCode}</strong> (${data.playerCount}/${data.maxPlayers} คน • ${
        data.phase === 'LOBBY' ? 'เปิดรับผู้เล่น' : 'กำลังเล่นอยู่'
      })`;
      if (data.takenColors.includes(selectedEntryColor) && data.availableColors.length > 0) {
        selectedEntryColor = data.availableColors[0];
      }
      renderEntryColors(data.takenColors);
    } else {
      box.classList.remove('hidden');
      box.innerHTML = `ยังไม่มีห้อง <strong>${clean}</strong> — กด <strong>"สร้างห้องใหม่"</strong> เพื่อเปิดห้องรหัสนี้ได้ทันที`;
      renderEntryColors([]);
    }
  } catch {
    box.classList.add('hidden');
  }
}

function renderEntryColors(takenColors) {
  renderColorPicker(document.getElementById('entry-color-picker'), {
    selectedColor: selectedEntryColor,
    takenColors,
    onSelect: (c) => {
      selectedEntryColor = c;
      renderEntryColors(takenColors);
    },
  });
}

async function init() {
  updateSoundButtons();
  renderEntryColors([]);

  // Fetch master data from server for Quick Rules & Card Reference
  try {
    const res = await fetch('./api/data');
    masterData = await res.json();
  } catch {}

  // Pre-fill player name from Board Game Hub (`itb_name`) or Sheriff saved name
  const nameInput = document.getElementById('input-player-name');
  nameInput.value = localStorage.getItem('sheriff_name') || localStorage.getItem('itb_name') || '';
  nameInput.addEventListener('input', () => {
    const v = nameInput.value.trim();
    if (v) {
      localStorage.setItem('sheriff_name', v);
      localStorage.setItem('itb_name', v);
    }
  });

  // Check ?room= query param (from Hub or Invite Link)
  const roomInput = document.getElementById('input-room-code');
  const urlRoom = new URL(window.location.href).searchParams.get('room');
  if (urlRoom) {
    roomInput.value = urlRoom.toUpperCase();
    refreshRoomPreview(urlRoom);
  }
  roomInput.addEventListener('input', () => refreshRoomPreview(roomInput.value));

  // Entry buttons
  document.getElementById('btn-create-room').addEventListener('click', async () => {
    const name = nameInput.value.trim() || 'พ่อค้า';
    localStorage.setItem('sheriff_name', name);
    localStorage.setItem('itb_name', name);
    const preferredCode = roomInput.value.trim().toUpperCase();
    const res = await emitAck('room:create', {
      name,
      color: selectedEntryColor,
      roomCode: preferredCode || undefined,
    });
    if (res.ok) {
      saveSession(res.roomCode, res.playerToken);
      updateUrlRoom(res.roomCode);
      applyState(res.state);
      soundEngine.play('phase_chime');
    }
  });

  document.getElementById('btn-join-room').addEventListener('click', async () => {
    const name = nameInput.value.trim() || 'พ่อค้า';
    const roomCode = roomInput.value.trim().toUpperCase();
    if (!roomCode) {
      showToast('กรุณากรอกรหัสห้อง', 'error');
      roomInput.focus();
      return;
    }
    localStorage.setItem('sheriff_name', name);
    localStorage.setItem('itb_name', name);
    const res = await emitAck('room:join', { roomCode, name, color: selectedEntryColor });
    if (res.ok) {
      saveSession(res.roomCode, res.playerToken);
      updateUrlRoom(res.roomCode);
      applyState(res.state);
      soundEngine.play('phase_chime');
    }
  });

  // Lobby buttons
  document.getElementById('btn-copy-invite').addEventListener('click', () => {
    if (gameState?.code) copyInviteLink(gameState.code);
  });
  document.getElementById('top-room-code').addEventListener('click', () => {
    if (gameState?.code) copyInviteLink(gameState.code);
  });

  document.getElementById('btn-add-bot').addEventListener('click', () => emitAck('room:add_bot', {}));
  document.getElementById('btn-toggle-ready').addEventListener('click', () => emitAck('room:ready', {}));
  document.getElementById('btn-start-game').addEventListener('click', async () => {
    const res = await emitAck('room:start', {});
    if (res.ok) soundEngine.play('phase_chime');
  });

  const handleLeave = async () => {
    const code = gameState?.code;
    await emitAck('room:leave', {});
    clearSession(code);
    gameState = null;
    lastPhase = null;
    updateUrlRoom(null);
    switchScreen('lobby');
    renderLobby(null, actions);
  };
  document.getElementById('btn-leave-room').addEventListener('click', handleLeave);
  document.getElementById('btn-game-leave').addEventListener('click', handleLeave);
  document.getElementById('btn-close-room').addEventListener('click', () => emitAck('room:close', {}));

  // Room settings toggles
  const bindSetting = (id, key, transform = (el) => el.checked) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', () => {
      emitAck('room:update_settings', { [key]: transform(el) });
    });
  };
  bindSetting('opt-royal', 'enableRoyalGoods');
  bindSetting('opt-black-market', 'enableBlackMarket');
  bindSetting('opt-market-mode', 'marketMode', (el) => el.value);
  bindSetting('opt-hand-size', 'handSize', (el) => Number(el.value));
  bindSetting('opt-timer', 'enableInspectionTimer');
  bindSetting('opt-anti-count', 'enableAntiCardCount');
  bindSetting('opt-sandbox', 'sandboxMode');

  // Sandbox view switch & bots pause
  document.getElementById('sandbox-view-select').addEventListener('change', (e) => {
    emitAck('room:sandbox_switch_view', { targetPlayerId: e.target.value });
  });
  document.getElementById('btn-bots-pause').addEventListener('click', () => {
    emitAck('room:toggle_bots_pause', {});
  });

  // Sound & Rules & Secret Stand & Discard modals
  const toggleSound = () => {
    soundEngine.toggleMute();
    updateSoundButtons();
    if (!soundEngine.isMuted()) soundEngine.play('coin_clink');
  };
  document.getElementById('lobby-btn-sound').addEventListener('click', toggleSound);
  document.getElementById('btn-game-sound').addEventListener('click', toggleSound);

  const showRules = () => openRulesModal(masterData, gameState);
  document.getElementById('lobby-btn-rules').addEventListener('click', showRules);
  document.getElementById('btn-game-rules').addEventListener('click', showRules);

  document.getElementById('btn-view-my-contraband').addEventListener('click', () => {
    if (gameState) openMyStandModal(gameState);
  });
  document.getElementById('btn-inspect-discard').addEventListener('click', () => {
    if (gameState) openDiscardModal(gameState);
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  document.getElementById('modal-backdrop').addEventListener('click', () => {
    // Only dismiss non-urgent modals on backdrop click
    closeModal('modal-my-stand');
    closeModal('modal-discard');
    closeModal('modal-rules');
  });
}

init();
