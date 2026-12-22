'use strict';

(() => {
  const BASE_PATH = '/games/cs-files';
  const socket = io('/cs-files', { autoConnect: true });

  // ============================================================
  // Client State & Persistence
  // ============================================================
  let manifest = null;
  let maps = { means: {}, clues: {}, scenes: {}, locations: {}, events: {} };
  let gameState = null;

  // Stable session playerId stored in localStorage for seamless reconnect
  let myPlayerId = localStorage.getItem('csfiles_player_id');
  if (!myPlayerId) {
    myPlayerId = 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    localStorage.setItem('csfiles_player_id', myPlayerId);
  }
  let savedName = localStorage.getItem('itb_name') || localStorage.getItem('csfiles_player_name') || '';

  // Local UI-only state (never leaked)
  const ui = {
    antiPeek: false,
    markMode: false,
    privateMarks: {}, // cardId -> 1 (crossed) | 2 (star)
    lightbox: null, // { image, title, subtitle, options?, bulletSlot? }
    showRoleModal: false,
    roleFlipped: true,
    // Mod interactive confirmations
    pendingBullet: null, // { tileUid, slot, tileName, optionText }
    usefulClueSelectedId: null,
    // Accusation flow
    accuseModalOpen: false,
    accuseTargetId: null,
    accuseMeansId: null,
    accuseClueId: null,
    // Crime selection local fallback
    crimeMeansId: null,
    crimeClueId: null,
    // Witness reversal selection
    witnessShotId: null,
    // Initial room code from URL
    urlRoomCode: parseUrlRoomCode(),
    homeNameInput: savedName,
    homeCodeInput: parseUrlRoomCode() || '',
    busy: false,
  };

  function parseUrlRoomCode() {
    const m = window.location.pathname.match(/\/room\/([A-Za-z0-9_-]+)/);
    if (m) return m[1].toUpperCase();
    const qs = new URLSearchParams(window.location.search).get('room');
    return qs ? qs.toUpperCase() : '';
  }

  function marksStorageKey() {
    if (!gameState) return null;
    return `csfiles_marks_${gameState.roomCode}_${gameState.viewerId}`;
  }

  function loadPrivateMarks() {
    const key = marksStorageKey();
    if (!key) return;
    try {
      ui.privateMarks = JSON.parse(localStorage.getItem(key) || '{}');
    } catch {
      ui.privateMarks = {};
    }
  }

  function savePrivateMarks() {
    const key = marksStorageKey();
    if (!key) return;
    localStorage.setItem(key, JSON.stringify(ui.privateMarks));
  }

  function cyclePrivateMark(cardId) {
    const cur = ui.privateMarks[cardId] || 0;
    const next = (cur + 1) % 3;
    if (next === 0) delete ui.privateMarks[cardId];
    else ui.privateMarks[cardId] = next;
    savePrivateMarks();
    render();
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(message, tone = 'info') {
    const root = document.getElementById('toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = `toast ${tone}`;
    el.textContent = message;
    root.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 4200);
  }

  function copyRoomInvite(code) {
    const url = `${window.location.origin}${BASE_PATH}/?room=${encodeURIComponent(code)}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(
        () => showToast(`คัดลอกลิงก์ห้อง ${code} แล้ว! ส่งลง Discord ได้เลย`, 'gold'),
        () => showToast(`รหัสห้อง: ${code} (${url})`, 'gold')
      );
    } else {
      showToast(`รหัสห้อง: ${code}`, 'gold');
    }
  }

  function getTileMeta(tileId) {
    if (!tileId || !manifest) return null;
    if (tileId === manifest.tiles.cause.id) return manifest.tiles.cause;
    return maps.locations[tileId] || maps.scenes[tileId] || maps.events[tileId] || null;
  }

  function getRoleMeta(roleKey) {
    return manifest?.roles?.[roleKey] || null;
  }

  function getPlayerById(id) {
    return gameState?.players?.find((p) => p.id === id) || null;
  }

  // ============================================================
  // Socket Listeners & Auto-Reconnect
  // ============================================================
  socket.on('game_state', (state) => {
    const prevViewer = gameState?.viewerId;
    const prevPhase = gameState?.phase;
    const prevRoom = gameState?.roomCode;
    gameState = state;

    // Persist active room for automatic reconnect on refresh
    if (!state.isDemo) {
      localStorage.setItem('csfiles_last_room', state.roomCode);
      const targetUrl = `${BASE_PATH}/?room=${encodeURIComponent(state.roomCode)}`;
      if (`${window.location.pathname}${window.location.search}` !== targetUrl) {
        window.history.replaceState({}, '', targetUrl);
      }
    }

    // Reload per-POV private marks when switching room or POV
    if (prevViewer !== state.viewerId || prevRoom !== state.roomCode) {
      loadPrivateMarks();
      ui.pendingBullet = null;
      ui.accuseModalOpen = false;
      ui.showRoleModal = false;
      ui.usefulClueSelectedId = null;
      ui.witnessShotId = null;
    }

    // Clear old marks on new game start
    if (prevPhase === 'game_over' && state.phase === 'crime') {
      ui.privateMarks = {};
      savePrivateMarks();
    }

    // Sync murderer local crime selection
    if (state.phase === 'crime' && state.viewerRole === 'murderer' && state.secrets?.draftSolution) {
      ui.crimeMeansId = state.secrets.draftSolution.meansCardId;
      ui.crimeClueId = state.secrets.draftSolution.clueCardId;
    }

    // Update Murderer body aura
    const showMurdererAura =
      state.viewerRole === 'murderer' &&
      !ui.antiPeek &&
      state.phase !== 'lobby' &&
      state.phase !== 'game_over';
    document.body.classList.toggle('murderer-aura', showMurdererAura);

    render();
  });

  socket.on('sfx', ({ type }) => {
    window.SFX?.play(type);
  });

  socket.on('toast', ({ message, tone }) => {
    showToast(message, tone);
  });

  socket.on('kicked', ({ message }) => {
    showToast(message || 'คุณถูกนำออกจากห้อง', 'danger');
    localStorage.removeItem('csfiles_last_room');
    gameState = null;
    document.body.classList.remove('murderer-aura');
    render();
  });

  socket.on('connect', () => {
    // 1. If opened from Board Game Hub (?room=CODE) or direct invite link, join or create automatically
    if (!gameState && ui.urlRoomCode) {
      const code = ui.urlRoomCode;
      ui.urlRoomCode = '';
      socket.emit(
        'join_or_create_room',
        { roomCode: code, name: savedName || 'นักสืบ', playerId: myPlayerId },
        (res) => {
          if (!res?.ok) {
            showToast(res?.error || 'ไม่สามารถเข้าห้องได้', 'danger');
          }
        }
      );
      return;
    }

    // 2. Auto-reconnect if we already had a non-demo room session
    const roomToRejoin = gameState?.isDemo
      ? null
      : gameState?.roomCode || localStorage.getItem('csfiles_last_room');
    if (roomToRejoin && !gameState?.isDemo) {
      socket.emit(
        'join_room',
        { roomCode: roomToRejoin, name: savedName || 'ผู้เล่น', playerId: myPlayerId },
        (res) => {
          if (!res?.ok) {
            localStorage.removeItem('csfiles_last_room');
          }
        }
      );
    }
  });

  // ============================================================
  // Actions
  // ============================================================
  function doCreateRoom() {
    const name = ui.homeNameInput.trim() || 'นักสืบ';
    savedName = name;
    localStorage.setItem('csfiles_player_name', name);
    localStorage.setItem('itb_name', name);
    socket.emit('create_room', { name, playerId: myPlayerId }, (res) => {
      if (!res?.ok) showToast(res?.error || 'สร้างห้องไม่สำเร็จ', 'danger');
    });
  }

  function doJoinRoom() {
    const name = ui.homeNameInput.trim() || 'นักสืบ';
    const code = ui.homeCodeInput.trim().toUpperCase();
    if (!code) return showToast('กรุณากรอกรหัสห้อง', 'danger');
    savedName = name;
    localStorage.setItem('csfiles_player_name', name);
    localStorage.setItem('itb_name', name);
    socket.emit('join_room', { roomCode: code, name, playerId: myPlayerId }, (res) => {
      if (!res?.ok) showToast(res?.error || 'เข้าห้องไม่สำเร็จ', 'danger');
    });
  }

  function doCreateDemoRoom() {
    socket.emit('create_demo_room', { playerId: 'demo_mod_host' }, (res) => {
      if (!res?.ok) showToast(res?.error || 'เปิดห้องทดสอบไม่สำเร็จ', 'danger');
    });
  }

  function doLeaveRoom() {
    socket.emit('leave_room', {}, () => {
      localStorage.removeItem('csfiles_last_room');
      gameState = null;
      ui.antiPeek = false;
      ui.markMode = false;
      ui.accuseModalOpen = false;
      ui.showRoleModal = false;
      ui.lightbox = null;
      document.body.classList.remove('murderer-aura');
      window.history.replaceState({}, '', `${BASE_PATH}/`);
      render();
    });
  }

  function toggleAntiPeek() {
    ui.antiPeek = !ui.antiPeek;
    if (ui.antiPeek) {
      ui.showRoleModal = false;
    }
    const showMurdererAura =
      gameState &&
      gameState.viewerRole === 'murderer' &&
      !ui.antiPeek &&
      gameState.phase !== 'lobby' &&
      gameState.phase !== 'game_over';
    document.body.classList.toggle('murderer-aura', Boolean(showMurdererAura));
    render();
  }

  function formatTime(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  // ============================================================
  // Rendering — Home Screen
  // ============================================================
  function renderHome() {
    const roles = manifest.roles;
    return `
      <div class="home-shell">
        <div class="home-card">
          <div style="margin-bottom:10px; display:flex; justify-content:space-between; align-items:center;">
            <a class="btn btn-sm btn-ghost" href="/" style="text-decoration:none;">← กลับ Board Game Hub</a>
            <span style="font-size:0.75rem; color:var(--text-faint);">4–12 ผู้เล่น</span>
          </div>
          <div class="home-hero-fan">
            <img src="${roles.forensic.image}" alt="นักนิติเวช" />
            <img src="${roles.murderer.image}" alt="ฆาตกร" />
            <img src="${roles.investigator.image}" alt="นักสืบ" />
            <img src="${roles.witness.image}" alt="พยาน" />
          </div>
          <h1 class="home-title font-display">CS-FILES</h1>
          <p class="home-subtitle">แฟ้มคดีปริศนา · Deception: Murder in Hong Kong</p>

          <div class="field-group">
            <label class="field-label" for="home-name">ชื่อผู้เล่นในโต๊ะ (แนะนำให้ตั้งตรงกับชื่อใน Discord)</label>
            <input id="home-name" class="text-input" maxlength="20" placeholder="เช่น ต้น, เมฆ, แพร..." value="${esc(ui.homeNameInput)}" />
          </div>

          <button class="btn btn-gold btn-lg" style="width:100%" data-action="create-room">
            🕵️ สร้างห้องใหม่ (Create Room)
          </button>

          <div class="divider-line">หรือเข้าร่วมห้องเพื่อน</div>

          <div class="join-row">
            <input id="home-code" class="text-input" maxlength="12" placeholder="รหัสห้อง" value="${esc(ui.homeCodeInput)}" />
            <button class="btn btn-outline-gold" data-action="join-room">เข้าร่วม</button>
          </div>

          <div class="divider-line">โหมดทดลองเล่น &amp; ตรวจระบบ</div>

          <button class="btn btn-ghost btn-lg" style="width:100%; border-color: var(--gold);" data-action="create-demo">
            🧪 ทดสอบระบบคนเดียว (Demo Room 6 คน)
          </button>

          <div class="discord-note">
            🎧 ออกแบบมาสำหรับเล่นคู่กับ <strong>Discord Voice Chat</strong> · มีโหมดซ่อนความลับ (Anti-Peek) และเสียง SFX เตือนจังหวะสำคัญครบถ้วน
          </div>
        </div>
      </div>
    `;
  }

  // ============================================================
  // Rendering — Demo POV Bar & Top Header
  // ============================================================
  function renderDemoPovBar() {
    if (!gameState?.isDemo || !gameState.demoRoster) return '';
    const roleIcons = {
      forensic: '🔬',
      murderer: '🔪',
      accomplice: '🤝',
      witness: '👁️',
      investigator: '🕵️',
    };
    return `
      <div class="demo-pov-bar">
        <span class="demo-pov-label">🧪 POV SWITCHER (6 คน):</span>
        ${gameState.demoRoster
          .map((p) => {
            const active = p.id === gameState.viewerId ? 'active' : '';
            const icon = roleIcons[p.role] || '👤';
            return `<button class="pov-pill ${active}" data-action="switch-pov" data-player-id="${esc(p.id)}">${icon} ${esc(p.name)}</button>`;
          })
          .join('')}
      </div>
    `;
  }

  function getPhaseLabel(state) {
    if (state.phase === 'lobby') return { text: 'ห้องรอผู้เล่น (Lobby)', cls: '' };
    if (state.phase === 'crime') return { text: 'เฟส 1 · คืนก่อเหตุ', cls: 'crime' };
    if (state.phase === 'round_setup') return { text: `รอบที่ ${state.round}/3 · นิติเวชจัดเบาะแส`, cls: 'round' };
    if (state.phase === 'discussion') return { text: `รอบที่ ${state.round}/3 · ช่วงแถลงการณ์${state.countdownFinalRound ? ' (รอบสุดท้าย!)' : ''}`, cls: 'round' };
    if (state.phase === 'witness_reversal') return { text: 'เฟส 4 · พลิกเกมชี้ตัวพยาน!', cls: 'reversal' };
    return { text: 'ปิดคดี · Grand Reveal', cls: 'round' };
  }

  function renderTopHeader() {
    const phaseInfo = getPhaseLabel(gameState);
    const muted = window.SFX?.isMuted();
    return `
      <header class="top-header">
        <div class="header-left">
          <a class="btn btn-sm btn-ghost" href="/" style="text-decoration:none;" title="กลับหน้า Board Game Hub">🎲 Hub</a>
          <span class="brand-mini">CS-FILES</span>
          <button class="room-chip" data-action="copy-invite" title="คลิกเพื่อคัดลอกลิงก์ชวนเพื่อน">
            📋 ${esc(gameState.roomCode)}
          </button>
          <span class="phase-pill ${phaseInfo.cls}">${phaseInfo.text}</span>
        </div>
        <div class="header-right">
          ${gameState.phase !== 'lobby' ? `
            <button class="btn btn-sm ${ui.antiPeek ? 'btn-gold' : 'btn-ghost'}" data-action="toggle-antipeek">
              ${ui.antiPeek ? '🙈 ปิดโหมดซ่อนอยู่' : '👁️ ซ่อนความลับ'}
            </button>
          ` : ''}
          <button class="btn btn-sm btn-ghost" data-action="toggle-mute" title="เปิด/ปิดเสียง SFX">
            ${muted ? '🔇 ปิดเสียง' : '🔊 เสียง SFX'}
          </button>
          <button class="btn btn-sm btn-ghost" data-action="leave-room">ออกจากห้อง</button>
        </div>
      </header>
    `;
  }

  function renderModSecretBar() {
    if (gameState.viewerRole !== 'forensic' || gameState.phase === 'lobby' || gameState.phase === 'game_over') {
      return '';
    }
    if (ui.antiPeek) {
      return `
        <div class="mod-secret-bar">
          <span style="color:var(--text-muted); font-size:0.84rem;">🙈 แถบความลับมอดถูกซ่อนไว้ชั่วคราว (โหมด Anti-Peek)</span>
          <button class="btn btn-sm btn-outline-gold" data-action="toggle-antipeek">👁️ แสดงแถบความลับ</button>
        </div>
      `;
    }
    const sec = gameState.secrets || {};
    const murderer = getPlayerById(sec.murdererId);
    const accomplice = getPlayerById(sec.accompliceId);
    const witness = getPlayerById(sec.witnessId);
    const sol = sec.solution || sec.draftSolution;
    const meansObj = sol?.meansCardId ? maps.means[sol.meansCardId] : null;
    const clueObj = sol?.clueCardId ? maps.clues[sol.clueCardId] : null;

    return `
      <div class="mod-secret-bar">
        <div class="mod-secret-items">
          <strong style="color:var(--gold-bright); font-size:0.84rem;">🔬 แฟ้มลับนิติเวช:</strong>
          <span class="secret-tag evil">🔪 ฆาตกร: <strong>${esc(murderer?.name || '-')}</strong></span>
          ${accomplice ? `<span class="secret-tag evil">🤝 ผู้สมรู้ร่วมคิด: <strong>${esc(accomplice.name)}</strong></span>` : ''}
          ${witness ? `<span class="secret-tag witness">👁️ พยาน: <strong>${esc(witness.name)}</strong></span>` : ''}
          <div class="secret-mini-cards">
            ${meansObj ? `
              <div class="secret-mini-card means" data-action="zoom-card" data-kind="means" data-id="${esc(meansObj.id)}">
                <img src="${meansObj.image}" alt="" />
                <span>${esc(meansObj.nameTh)}</span>
              </div>
            ` : `<span style="color:var(--text-faint); font-size:0.8rem;">(รอฆาตกรเลือกอาวุธ...)</span>`}
            ${clueObj ? `
              <div class="secret-mini-card clue" data-action="zoom-card" data-kind="clue" data-id="${esc(clueObj.id)}">
                <img src="${clueObj.image}" alt="" />
                <span>${esc(clueObj.nameTh)}</span>
              </div>
            ` : ''}
          </div>
        </div>
        <button class="btn btn-sm btn-ghost" data-action="toggle-antipeek">👁️ ซ่อนแถบความลับ</button>
      </div>
    `;
  }

  // ============================================================
  // Rendering — Lobby
  // ============================================================
  function renderLobby() {
    const me = getPlayerById(gameState.viewerId);
    const isHost = Boolean(me?.isHost || gameState.isDemo);
    const n = gameState.players.length;
    const s = gameState.settings;
    const canStart = n >= 4 && n <= 12;

    return `
      ${renderDemoPovBar()}
      ${renderTopHeader()}
      <div class="lobby-wrap">
        <div class="panel">
          <div class="panel-title">
            <span>👥 ผู้เล่นในห้อง (${n}/12 คน)</span>
            <span style="font-size:0.78rem; color:var(--text-muted)">ต้องการ 4–12 คน</span>
          </div>

          <div class="lobby-code-box">
            <div>
              <div style="font-size:0.75rem; color:var(--text-muted);">รหัสห้อง (Room Code)</div>
              <div class="lobby-code-val">${esc(gameState.roomCode)}</div>
            </div>
            <button class="btn btn-outline-gold" data-action="copy-invite">📋 คัดลอกลิงก์ชวนเพื่อน</button>
          </div>

          <div class="roster-list">
            ${gameState.players
              .map(
                (p, idx) => `
              <div class="roster-item">
                <div class="roster-name">
                  <span class="status-dot ${p.connected ? '' : 'offline'}"></span>
                  <span>${idx + 1}. ${esc(p.name)}</span>
                  ${p.isHost ? `<span class="tag-badge tag-me">👑 Host</span>` : ''}
                  ${p.id === gameState.viewerId ? `<span class="tag-badge" style="background:rgba(255,255,255,0.08)">คุณ</span>` : ''}
                </div>
                ${isHost && !p.isHost ? `<button class="btn btn-sm btn-ghost" data-action="kick-player" data-player-id="${esc(p.id)}">นำออก</button>` : ''}
              </div>
            `
              )
              .join('')}
          </div>
        </div>

        <div class="panel">
          <div class="panel-title">
            <span>⚙️ ตั้งค่าห้องคดี</span>
            ${!isHost ? `<span style="font-size:0.76rem; color:var(--text-muted)">(เฉพาะ Host ปรับได้)</span>` : ''}
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <strong>ระดับความยาก (การ์ดต่อคน)</strong>
              <small>จำนวนการ์ดอาวุธสีน้ำเงิน + หลักฐานสีแดงคนละกี่ใบ</small>
            </div>
            <div class="seg-group">
              ${[3, 4, 5]
                .map(
                  (cnt) => `
                <button class="seg-btn ${s.cardsPerPlayer === cnt ? 'active' : ''}" ${!isHost ? 'disabled' : ''} data-action="set-setting" data-key="cardsPerPlayer" data-val="${cnt}">${cnt} ใบ</button>
              `
                )
                .join('')}
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <strong>ผู้สมรู้ร่วมคิด (Accomplice)</strong>
              <small>${n < 6 ? 'เปิดได้เมื่อมีผู้เล่น 6 คนขึ้นไป' : 'ช่วยฆาตกรปั่นกระแสและรู้เฉลย'}</small>
            </div>
            <button class="toggle-btn ${s.enableAccomplice ? 'on' : ''}" ${!isHost || n < 6 ? 'disabled' : ''} data-action="toggle-setting" data-key="enableAccomplice"></button>
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <strong>พยาน (Witness)</strong>
              <small>${!s.enableAccomplice ? 'ต้องเปิดผู้สมรู้ร่วมคิดก่อน' : 'เห็นฝั่งคนร้าย 2 คน + มีเฟสพลิกเกม'}</small>
            </div>
            <button class="toggle-btn ${s.enableWitness ? 'on' : ''}" ${!isHost || n < 6 || !s.enableAccomplice ? 'disabled' : ''} data-action="toggle-setting" data-key="enableWitness"></button>
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <strong>แผ่นเหตุการณ์พิเศษ (Event Tiles)</strong>
              <small>สับแผ่น Event 6 แผ่นลงกองหลังจบรอบที่ 1</small>
            </div>
            <button class="toggle-btn ${s.enableEvents ? 'on' : ''}" ${!isHost ? 'disabled' : ''} data-action="toggle-setting" data-key="enableEvents"></button>
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <strong>เวลาแถลงการณ์ต่อคน</strong>
              <small>แจ้งเตือน SFX ช่วง 5 วินาทีสุดท้าย</small>
            </div>
            <div class="seg-group">
              ${[20, 30, 45, 60]
                .map(
                  (sec) => `
                <button class="seg-btn ${s.speechSeconds === sec ? 'active' : ''}" ${!isHost ? 'disabled' : ''} data-action="set-setting" data-key="speechSeconds" data-val="${sec}">${sec}วิ</button>
              `
                )
                .join('')}
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <strong>วิธีเลือกนักนิติเวช (มอด)</strong>
              <small>สุ่มจากทุกคน หรือให้ Host อาสาเป็นมอดเอง</small>
            </div>
            <div class="seg-group">
              <button class="seg-btn ${s.modMode === 'random' ? 'active' : ''}" ${!isHost ? 'disabled' : ''} data-action="set-setting" data-key="modMode" data-val="random">สุ่มทุกคน</button>
              <button class="seg-btn ${s.modMode === 'host' ? 'active' : ''}" ${!isHost ? 'disabled' : ''} data-action="set-setting" data-key="modMode" data-val="host">Host อาสา</button>
            </div>
          </div>

          <div style="margin-top:20px;">
            ${isHost ? `
              <button class="btn btn-gold btn-lg" style="width:100%" ${!canStart ? 'disabled' : ''} data-action="start-game">
                ${canStart ? '🔎 เริ่มเปิดแฟ้มคดี (Start Game)' : `รอผู้เล่นอีก ${4 - n} คน (ขั้นต่ำ 4 คน)`}
              </button>
            ` : `
              <div style="text-align:center; padding:12px; color:var(--text-muted); font-size:0.88rem; border:1px dashed var(--border-subtle); border-radius:8px;">
                ⏳ รอ Host กดเริ่มเกม...
              </div>
            `}
          </div>
        </div>
      </div>
    `;
  }

  // ============================================================
  // Rendering — Phase 1: Crime Banner
  // ============================================================
  function renderCrimeBanner() {
    if (gameState.phase !== 'crime') return '';
    const role = gameState.viewerRole;

    if (role === 'murderer') {
      const mObj = ui.crimeMeansId ? maps.means[ui.crimeMeansId] : null;
      const cObj = ui.crimeClueId ? maps.clues[ui.crimeClueId] : null;
      const ready = Boolean(mObj && cObj);
      return `
        <div class="action-banner crimson">
          <div class="banner-text">
            <h3>🔪 คืนก่อเหตุ — เลือกอาวุธและหลักฐานของคดีนี้</h3>
            <p>คลิกเลือก <strong>เครื่องมือสังหาร (สีน้ำเงิน) 1 ใบ</strong> และ <strong>หลักฐาน (สีแดง) 1 ใบ</strong> จากการ์ดหน้าตัวเองด้านล่างเท่านั้น</p>
            <p style="margin-top:4px; color:var(--gold-bright);">
              เลือกแล้ว: อาวุธ [${mObj ? esc(mObj.nameTh) : 'ยังไม่เลือก'}] · หลักฐาน [${cObj ? esc(cObj.nameTh) : 'ยังไม่เลือก'}]
            </p>
          </div>
          <button class="btn btn-crimson btn-lg" ${!ready ? 'disabled' : ''} data-action="confirm-crime">
            🔒 ยืนยันอาวุธและหลักฐานก่อเหตุ
          </button>
        </div>
      `;
    }

    if (role === 'accomplice') {
      const d = gameState.secrets?.draftSolution;
      const mObj = d?.meansCardId ? maps.means[d.meansCardId] : null;
      const cObj = d?.clueCardId ? maps.clues[d.clueCardId] : null;
      return `
        <div class="action-banner crimson">
          <div class="banner-text">
            <h3>🤝 คืนก่อเหตุ — ฆาตกรกำลังเลือกเฉลย (เห็นแบบเรียลไทม์)</h3>
            <p>ฆาตกรกำลังเลือก: อาวุธ <strong>[${mObj ? esc(mObj.nameTh) : '...'}]</strong> · หลักฐาน <strong>[${cObj ? esc(cObj.nameTh) : '...'}]</strong></p>
          </div>
        </div>
      `;
    }

    if (role === 'forensic') {
      return `
        <div class="action-banner night">
          <div class="banner-text">
            <h3>🔬 คืนก่อเหตุ — รอฆาตกรเลือกอาวุธและหลักฐาน</h3>
            <p>เมื่อฆาตกรยืนยันแล้ว คุณจะได้เลือกแผ่นสถานที่เกิดเหตุ (สีเขียว) และปักหมุดกระสุน 6 จุด</p>
          </div>
        </div>
      `;
    }

    return `
      <div class="action-banner night">
        <div class="banner-text">
          <h3>🌙 คืนก่อเหตุ — ฆาตกรกำลังลงมือในความมืด...</h3>
          <p>ระหว่างรอสามารถกดดูการ์ดบทบาทตัวเองด้านล่าง หรือสำรวจการ์ดบนโต๊ะรอไว้ได้เลย</p>
        </div>
      </div>
    `;
  }

  // ============================================================
  // Rendering — Mod Control Deck & Trays
  // ============================================================
  function renderModTray() {
    if (gameState.viewerRole !== 'forensic') return '';
    const pending = gameState.secrets?.modPending;
    if (!pending) return '';

    if (pending.type === 'choose_location') {
      return `
        <div class="mod-tray">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <strong style="color:var(--emerald-bright);">📍 ขั้นตอนที่ 1: เลือกแผ่นสถานที่เกิดเหตุสีเขียว 1 แผ่น (จาก 4 แผ่น) ให้เข้ากับคดี</strong>
            <span style="font-size:0.8rem; color:var(--text-muted);">คลิกที่แผ่นที่ต้องการเพื่อวางลงบนกระดาน</span>
          </div>
          <div class="tray-choices-row">
            ${pending.choices
              .map((lid) => {
                const t = maps.locations[lid];
                return `
                  <div class="tray-tile-pick" data-action="mod-choose-location" data-tile-id="${esc(lid)}">
                    <img src="${t.image}" alt="${esc(t.nameTh)}" />
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      `;
    }

    if (pending.type === 'swap_scene') {
      const drawn = maps.scenes[pending.drawnTileId];
      return `
        <div class="mod-tray">
          <div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
            <img src="${drawn.image}" style="width:110px; border-radius:8px; border:2px solid var(--gold-bright);" alt="" />
            <div>
              <strong style="color:var(--gold-bright); font-size:0.98rem;">
                🃏 จั่วได้แผ่นจุดเกิดเหตุใหม่: ${esc(drawn.nameTh)} (${esc(drawn.nameEn)})
              </strong>
              <p style="margin:4px 0 0; font-size:0.85rem; color:var(--text-muted);">
                คลิกที่ <strong>แผ่นจุดเกิดเหตุสีส้มเดิมบนกระดาน 1 แผ่น</strong> เพื่อแทนที่ (ห้ามเปลี่ยนแผ่นสีม่วงและสีเขียว!)
                ${pending.remainingSwaps > 1 ? `<br/><span style="color:#ff99a0;">⚡ นับถอยหลัง: ต้องเปลี่ยนทั้งหมด ${pending.remainingSwaps} แผ่น</span>` : ''}
              </p>
            </div>
          </div>
        </div>
      `;
    }

    if (pending.type === 'useful_clue') {
      const sel = ui.usefulClueSelectedId;
      return `
        <div class="mod-tray">
          <div>
            <strong style="color:var(--gold-bright);">✨ เหตุการณ์: คำใบ้ที่เป็นประโยชน์ (Useful Clue)</strong>
            <p style="margin:3px 0 0; font-size:0.84rem; color:var(--text-muted);">
              ขั้นที่ 1: คลิกเลือกไทล์สีส้มที่ต้องการ 1 แผ่นด้านล่าง · ขั้นที่ 2: คลิกแผ่นสีส้มบนกระดานที่ต้องการแทนที่
            </p>
          </div>
          <div class="tray-choices-row">
            ${pending.choices
              .map((sid) => {
                const t = maps.scenes[sid];
                return `
                  <div class="tray-tile-pick ${sel === sid ? 'selected' : ''}" data-action="select-useful-clue" data-tile-id="${esc(sid)}">
                    <img src="${t.image}" alt="${esc(t.nameTh)}" />
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      `;
    }

    if (pending.type === 'erase_evidence') {
      return `
        <div class="mod-tray" style="border-color: var(--crimson-bright);">
          <strong style="color:#ff99a0;">🔥 เหตุการณ์: ทำลายหลักฐาน (Erase Evidence)</strong>
          <p style="margin:0; font-size:0.86rem; color:var(--text-muted);">
            คลิกเลือก <strong>แผ่นจุดเกิดเหตุสีส้มบนกระดาน 1 แผ่น</strong> เพื่อนำออกจากโต๊ะถาวร
          </p>
        </div>
      `;
    }

    return '';
  }

  function renderModControlDeck() {
    if (gameState.viewerRole !== 'forensic') return '';
    if (gameState.phase !== 'round_setup' && gameState.phase !== 'discussion') return '';

    const b = gameState.board;
    const pending = gameState.secrets?.modPending;

    if (gameState.phase === 'round_setup') {
      const needRoundDraw =
        gameState.round >= 2 &&
        b.allTilesPlaced &&
        !pending &&
        !(gameState.unexpectedWitness && gameState.unexpectedWitness.active);

      return `
        <div class="mod-deck">
          <div>
            <strong style="color:var(--gold-bright);">🎛️ แผงควบคุมนิติเวช · รอบที่ ${gameState.round}/3</strong>
            <div style="font-size:0.82rem; color:var(--text-muted); margin-top:2px;">
              ${!b.location?.tileId
                ? 'เลือกแผ่นสถานที่เกิดเหตุสีเขียว 1 แผ่นก่อน'
                : pending
                  ? 'จัดการไทล์ที่จั่วขึ้นมาก่อนดำเนินการต่อ'
                  : !b.allTilesPlaced
                    ? 'คลิกเลือกข้อ 1–6 บนแผ่นไทล์ที่ยังไม่มีหมุดกระสุน (วางแล้วล็อกถาวร)'
                    : gameState.round >= 2
                      ? 'สามารถจั่วเปลี่ยนแผ่นสีส้มเพิ่ม 1 แผ่น หรือเริ่มช่วงแถลงการณ์ได้เลย'
                      : 'วางหมุดครบทุกแผ่นแล้ว! พร้อมเริ่มช่วงแถลงการณ์'}
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            ${needRoundDraw ? `
              <button class="btn btn-outline-gold" data-action="mod-draw-tile">
                🃏 จั่วไทล์ใหม่ (เปลี่ยนแผ่นสีส้ม · เหลือ ${b.remainingDeckCount})
              </button>
            ` : ''}
            <button class="btn btn-gold" ${!b.allTilesPlaced ? 'disabled' : ''} data-action="mod-start-discussion">
              🎙️ เริ่มช่วงแถลงการณ์ รอบที่ ${gameState.round}
            </button>
          </div>
        </div>
      `;
    }

    // Discussion phase Mod controls
    const sp = gameState.speech;
    const curSpeaker = getPlayerById(sp.currentSpeakerId);
    const isLastSpeaker = sp.speakerIndex >= sp.speakerOrder.length - 1;
    const urgent = sp.remainingSeconds <= 5 && sp.running;

    return `
      <div class="mod-deck">
        <div class="timer-box">
          <div class="timer-clock ${urgent ? 'urgent' : ''}">${formatTime(sp.remainingSeconds)}</div>
          <div class="speaker-pill">
            <div>🎙️ คิวแถลงการณ์ใน Discord (${sp.speakerIndex + 1}/${sp.speakerOrder.length})</div>
            <strong>${esc(curSpeaker?.name || '-')}</strong>
          </div>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          ${sp.running
            ? `<button class="btn btn-ghost" data-action="speech-ctrl" data-ctrl="pause">⏸️ หยุดเวลา</button>`
            : `<button class="btn btn-emerald" data-action="speech-ctrl" data-ctrl="start">▶️ เริ่มจับเวลา</button>`}
          <button class="btn btn-ghost" data-action="speech-ctrl" data-ctrl="reset">🔄 รีเซ็ต</button>
          <button class="btn btn-gold" data-action="speech-ctrl" data-ctrl="next">
            ${isLastSpeaker
              ? (gameState.round >= 3 || gameState.countdownFinalRound ? '🏁 จบรอบสุดท้าย' : `⏭️ จบรอบ ${gameState.round} → รอบ ${gameState.round + 1}`)
              : '⏭️ คนถัดไป'}
          </button>
        </div>
      </div>
    `;
  }

  function renderPlayerSpeechBar() {
    if (gameState.viewerRole === 'forensic' || gameState.phase !== 'discussion') return '';
    const sp = gameState.speech;
    const curSpeaker = getPlayerById(sp.currentSpeakerId);
    const isMyTurn = sp.currentSpeakerId === gameState.viewerId;
    const urgent = sp.remainingSeconds <= 5 && sp.running;

    return `
      <div class="player-speech-bar" style="${isMyTurn ? 'border-color:var(--gold-bright); box-shadow:0 0 18px rgba(201,164,98,0.22);' : ''}">
        <div class="timer-box">
          <div class="timer-clock ${urgent ? 'urgent' : ''}" style="font-size:1.35rem; min-width:78px;">${formatTime(sp.remainingSeconds)}</div>
          <div class="speaker-pill">
            <span>🎙️ กำลังแถลงการณ์ใน Discord (${sp.speakerIndex + 1}/${sp.speakerOrder.length}): </span>
            <strong>${esc(curSpeaker?.name || '-')}${isMyTurn ? ' (ตาคุณพูด!)' : ''}</strong>
          </div>
        </div>
        <span style="font-size:0.8rem; color:var(--text-muted);">
          ${sp.running ? '⏱️ กำลังนับเวลา...' : '⏸️ รอนิติเวชกดจับเวลา / เปลี่ยนคิว'}
        </span>
      </div>
    `;
  }

  // ============================================================
  // Rendering — Event Banner & Unexpected Witness Panel
  // ============================================================
  function renderEventSection() {
    let html = '';
    const ev = gameState.activeEventBanner;
    if (ev) {
      const meta = maps.events[ev.eventId];
      html += `
        <div class="event-banner">
          ${meta ? `<img src="${meta.image}" alt="${esc(ev.titleTh)}" data-action="zoom-tile" data-tile-id="${esc(ev.eventId)}" />` : ''}
          <div>
            <div style="font-size:0.75rem; color:#d7b4ff; font-weight:700;">⚡ แผ่นเหตุการณ์พิเศษ (EVENT TILE)</div>
            <strong style="font-size:1rem; color:#fff;">${esc(ev.titleTh)} · ${esc(ev.titleEn)}</strong>
            <p style="margin:3px 0 0; font-size:0.84rem; color:#d9d0e8;">${esc(ev.detail || ev.descTh)}</p>
          </div>
        </div>
      `;
    }

    const uw = gameState.unexpectedWitness;
    if (uw && uw.active) {
      const nonMods = gameState.players.filter((p) => !p.isMod);
      const doneCount = uw.submittedPlayerIds.length;
      const isMod = gameState.viewerRole === 'forensic';
      const alreadySent = Boolean(uw.mySubmittedCardId);
      html += `
        <div class="action-banner crimson">
          <div class="banner-text">
            <h3>🔄 พยานปากเอก: ส่งการ์ดหลักฐานสีแดง 1 ใบให้คนซ้ายมือ (${doneCount}/${nonMods.length} คนส่งแล้ว)</h3>
            <p>
              ${isMod
                ? 'รอผู้เล่นทุกคนเลือกการ์ดหลักฐานสีแดงเพื่อส่งให้ผู้เล่นทางซ้ายมือ...'
                : alreadySent
                  ? '✅ คุณเลือกการ์ดที่จะส่งแล้ว กำลังรอผู้เล่นคนอื่น...'
                  : 'คลิกที่การ์ดหลักฐานสีแดง 1 ใบในช่องของคุณด้านล่างเพื่อส่งให้เพื่อนทางซ้ายมือ (ฆาตกรห้ามส่งการ์ดเฉลย!)'}
            </p>
          </div>
          ${gameState.isDemo ? `
            <button class="btn btn-outline-gold btn-sm" data-action="demo-autofill-uw">
              🤖 จำลองผู้เล่นที่เหลือส่งการ์ด (Demo)
            </button>
          ` : ''}
        </div>
      `;
    }
    return html;
  }

  // ============================================================
  // Rendering — Central Evidence Board (6 Tiles)
  // ============================================================
  function renderSingleTile(tileState, kind) {
    const isMod = gameState.viewerRole === 'forensic';
    const pending = gameState.secrets?.modPending;

    // Unpicked Location tile placeholder
    if (!tileState || !tileState.tileId) {
      return `
        <div class="tile-card location">
          <div class="tile-placeholder">
            <span style="font-size:1.8rem;">📍</span>
            <strong>สถานที่เกิดเหตุ</strong>
            <span style="font-size:0.75rem; color:var(--text-muted);">รอนิติเวชเลือก 1 จาก 4 แผ่น</span>
          </div>
        </div>
      `;
    }

    const meta = getTileMeta(tileState.tileId);
    const lay = meta.slotLayout || { startY: 41, stepY: 9.8, bulletX: 18 };
    const canPlaceBullet =
      isMod &&
      !tileState.locked &&
      (gameState.phase === 'round_setup' || gameState.phase === 'discussion') &&
      (!pending || pending.type === 'choose_location');

    const isSwapTarget =
      isMod &&
      kind === 'scene' &&
      pending &&
      (pending.type === 'swap_scene' ||
        pending.type === 'erase_evidence' ||
        (pending.type === 'useful_clue' && Boolean(ui.usefulClueSelectedId)));

    const showSwapLock =
      isMod &&
      kind !== 'scene' &&
      pending &&
      (pending.type === 'swap_scene' || pending.type === 'erase_evidence' || pending.type === 'useful_clue');

    const bulletTopPct =
      tileState.bulletSlot !== null && tileState.bulletSlot !== undefined
        ? lay.startY + tileState.bulletSlot * lay.stepY
        : null;

    const chosenLabel =
      tileState.bulletSlot !== null && tileState.bulletSlot !== undefined
        ? `${tileState.bulletSlot + 1}. ${meta.options[tileState.bulletSlot]?.split('·')[0]?.trim() || ''}`
        : isMod
          ? 'คลิกแถว 1–6 เพื่อวางหมุด'
          : 'รอวางหมุด...';

    return `
      <div class="tile-card ${kind} ${canPlaceBullet ? 'needs-bullet' : ''} ${isSwapTarget ? 'swap-target' : ''}"
           ${isSwapTarget ? `data-action="mod-swap-target" data-uid="${esc(tileState.uid)}"` : ''}>
        ${showSwapLock ? `<div class="tile-lock-badge">🔒 ห้ามเปลี่ยน</div>` : ''}
        ${tileState.locked && !isSwapTarget ? `<div class="tile-lock-badge">📌 ล็อกแล้ว</div>` : ''}
        ${isSwapTarget ? `<div class="tile-lock-badge" style="background:var(--gold); color:#100e09; font-weight:700;">คลิกเพื่อ${pending.type === 'erase_evidence' ? 'นำออก' : 'แทนที่'}</div>` : ''}

        <div class="tile-img-wrap" ${!canPlaceBullet && !isSwapTarget ? `data-action="zoom-tile" data-tile-id="${esc(tileState.tileId)}" data-bullet-slot="${tileState.bulletSlot ?? ''}" style="cursor:zoom-in;"` : ''}>
          <img class="tile-art" src="${meta.image}" alt="${esc(meta.nameTh)}" loading="eager" />

          ${canPlaceBullet ? `
            <div class="tile-slots-overlay">
              ${[0, 1, 2, 3, 4, 5]
                .map((s) => {
                  const top = lay.startY + s * lay.stepY;
                  const isPending = ui.pendingBullet?.tileUid === tileState.uid && ui.pendingBullet?.slot === s;
                  return `
                    <div class="tile-slot-zone ${isPending ? 'pending-confirm' : ''}"
                         style="top:${top}%; height:${lay.stepY * 0.86}%;"
                         title="วางหมุดข้อ ${s + 1}: ${esc(meta.options[s])}"
                         data-action="mod-click-slot"
                         data-uid="${esc(tileState.uid)}"
                         data-slot="${s}"
                         data-tile-id="${esc(tileState.tileId)}">
                    </div>
                  `;
                })
                .join('')}
            </div>
          ` : ''}

          ${bulletTopPct !== null ? `
            <img class="bullet-marker"
                 src="${manifest.tokens.bullet}"
                 style="top:${bulletTopPct}%; left:${lay.bulletX}%;"
                 alt="หมุดกระสุน" />
          ` : ''}
        </div>

        <div class="tile-footer-bar">
          <span class="tile-footer-choice" title="${esc(chosenLabel)}">${esc(chosenLabel)}</span>
          <button class="tile-zoom-btn" data-action="zoom-tile" data-tile-id="${esc(tileState.tileId)}" data-bullet-slot="${tileState.bulletSlot ?? ''}" title="ขยายดูเต็มจอ">🔍</button>
        </div>
      </div>
    `;
  }

  function renderEvidenceBoard() {
    if (gameState.phase === 'crime') return '';
    const b = gameState.board;
    return `
      <section>
        <div class="section-head">
          <h2 class="section-title">📌 กระดานเบาะแสจากนักนิติเวช (${1 + (b.location?.tileId ? 1 : 0) + b.scenes.length} แผ่น)</h2>
          <span style="font-size:0.78rem; color:var(--text-muted);">
            ${gameState.viewerRole === 'forensic' ? 'คลิกแถว 1–6 บนไทล์เพื่อวางหมุดกระสุน (ล็อกถาวร)' : 'คลิกที่แผ่นไทล์เพื่อขยายดูตัวเลือกทั้ง 6 ข้อ'}
          </span>
        </div>
        <div class="board-tiles-grid">
          ${renderSingleTile(b.cause, 'cause')}
          ${renderSingleTile(b.location, 'location')}
          ${b.scenes.map((sc) => renderSingleTile(sc, 'scene')).join('')}
        </div>
      </section>
    `;
  }

  // ============================================================
  // Rendering — Players Grid (Cards Table)
  // ============================================================
  function renderPlayersGrid() {
    const nonMods = gameState.players.filter((p) => !p.isMod);
    const role = gameState.viewerRole;
    const sec = gameState.secrets || {};
    const hideSecrets = ui.antiPeek;
    const perRow = gameState.settings.cardsPerPlayer || 4;

    const sol =
      gameState.revealedSolution ||
      (!hideSecrets ? sec.solution || sec.draftSolution : null);

    const isUwPicking =
      Boolean(gameState.unexpectedWitness?.active) &&
      role !== 'forensic' &&
      !gameState.unexpectedWitness.mySubmittedCardId;

    return `
      <section>
        <div class="section-head">
          <h2 class="section-title">🃏 โต๊ะผู้ต้องสงสัยและหลักฐาน (${nonMods.length} คน)</h2>
          <span style="font-size:0.78rem; color:var(--text-muted);">
            คลิกซ้าย = ขยายการ์ด · คลิกขวา${ui.markMode ? ' (หรือซ้ายในโหมดตัดช้อยส์)' : ''} = ตัดออก ✕ / ติดดาว ★ ส่วนตัว
          </span>
        </div>
        <div class="players-grid">
          ${nonMods
            .map((p) => {
              const isMe = p.id === gameState.viewerId;
              const isSpeaker =
                gameState.phase === 'discussion' && gameState.speech.currentSpeakerId === p.id;
              const isWitnessSuspect =
                !hideSecrets &&
                role === 'witness' &&
                Array.isArray(sec.evilSuspectIds) &&
                sec.evilSuspectIds.includes(p.id);

              // Secret role pills (respecting Anti-Peek!)
              let secretBadgeHtml = '';
              if (!hideSecrets) {
                if (role === 'murderer' && p.id === sec.accompliceId) {
                  secretBadgeHtml += `<span class="tag-badge tag-evil">🤝 คู่หู</span>`;
                } else if (role === 'accomplice' && p.id === sec.murdererId) {
                  secretBadgeHtml += `<span class="tag-badge tag-evil">🔪 ฆาตกร</span>`;
                } else if (role === 'forensic') {
                  if (p.id === sec.murdererId) secretBadgeHtml += `<span class="tag-badge tag-evil">🔪 ฆาตกร</span>`;
                  else if (p.id === sec.accompliceId) secretBadgeHtml += `<span class="tag-badge tag-evil">🤝 ผู้สมรู้ร่วมคิด</span>`;
                  else if (p.id === sec.witnessId) secretBadgeHtml += `<span class="tag-badge tag-witness-mark">👁️ พยาน</span>`;
                } else if (isWitnessSuspect) {
                  secretBadgeHtml += `<span class="tag-badge tag-witness-mark">⚠️ ฝั่งคนร้าย</span>`;
                }
              }

              // Public reveal badges in Witness Reversal
              if (gameState.phase === 'witness_reversal') {
                if (p.role === 'murderer') secretBadgeHtml = `<span class="tag-badge tag-evil">🔪 ฆาตกร (เปิดเผยแล้ว)</span>`;
                else if (p.role === 'accomplice') secretBadgeHtml = `<span class="tag-badge tag-evil">🤝 ผู้สมรู้ร่วมคิด</span>`;
              }

              const canCrimePick = gameState.phase === 'crime' && role === 'murderer' && isMe;

              const renderCard = (cardId, kind) => {
                const cObj = kind === 'means' ? maps.means[cardId] : maps.clues[cardId];
                if (!cObj) return '';
                const mark = ui.privateMarks[cardId] || 0;
                const markCls = mark === 1 ? 'mark-crossed' : mark === 2 ? 'mark-star' : '';

                const isSolMeans = kind === 'means' && sol?.meansCardId === cardId;
                const isSolClue = kind === 'clue' && sol?.clueCardId === cardId;
                const isSol = isSolMeans || isSolClue;

                const isCrimePicked =
                  canCrimePick &&
                  ((kind === 'means' && ui.crimeMeansId === cardId) ||
                    (kind === 'clue' && ui.crimeClueId === cardId));

                const isLockedMurdererClue =
                  isUwPicking &&
                  isMe &&
                  kind === 'clue' &&
                  role === 'murderer' &&
                  sec.solution?.clueCardId === cardId;

                let overlayHtml = '';
                if (isSol) {
                  overlayHtml = `<div class="card-pill-overlay">🎯 ${kind === 'means' ? 'เฉลยอาวุธ' : 'เฉลยหลักฐาน'}</div>`;
                } else if (isLockedMurdererClue) {
                  overlayHtml = `<div class="card-pill-overlay locked-clue">🔒 ห้ามส่งเฉลย</div>`;
                } else if (isUwPicking && isMe && kind === 'clue') {
                  overlayHtml = `<div class="card-pill-overlay" style="background:rgba(201,164,98,0.92); color:#100e09;">คลิกส่งซ้าย</div>`;
                }

                return `
                  <div class="game-card ${kind === 'means' ? 'means' : 'clues'} ${isSol ? 'is-solution' : ''} ${isCrimePicked ? 'pick-selected' : ''} ${markCls}"
                       data-action="card-click"
                       data-card-id="${esc(cardId)}"
                       data-card-kind="${kind}"
                       data-owner-id="${esc(p.id)}"
                       title="${esc(cObj.nameTh)} (คลิกซ้ายขยาย · คลิกขวาตัดช้อยส์)">
                    <img src="${cObj.image}" alt="${esc(cObj.nameTh)}" loading="eager" />
                    ${overlayHtml}
                  </div>
                `;
              };

              return `
                <div class="player-zone ${isMe ? 'is-me' : ''} ${isSpeaker ? 'active-speaker' : ''} ${isWitnessSuspect ? 'witness-suspect' : ''}">
                  <div class="player-header">
                    <div class="player-identity">
                      <span class="status-dot ${p.connected ? '' : 'offline'}"></span>
                      <span class="player-name">${esc(p.name)}</span>
                      ${isMe ? `<span class="tag-badge tag-me">คุณ</span>` : ''}
                      ${isSpeaker ? `<span class="tag-badge tag-speaking">🎙️ กำลังพูด</span>` : ''}
                      ${secretBadgeHtml}
                    </div>
                    <div class="badge-wrap">
                      ${p.bonusGuesses > 0 ? `<span class="tag-badge tag-bonus">+${p.bonusGuesses} ฟรี</span>` : ''}
                      <img class="police-badge-img ${p.badgeStatus === 'used' ? 'used' : ''}"
                           src="${p.badgeStatus === 'ready' ? manifest.tokens.badge_ready : manifest.tokens.badge_used}"
                           title="${p.badgeStatus === 'ready' ? 'ตราตำรวจพร้อมใช้งาน (ทายได้)' : 'ใช้สิทธิ์ตราตำรวจแล้ว'}"
                           alt="ตราตำรวจ" />
                    </div>
                  </div>

                  <div class="cards-row-label means">🔵 เครื่องมือสังหาร (Means)</div>
                  <div class="cards-strip" style="--cards-per-row:${perRow};">
                    ${p.meansCards.map((cid) => renderCard(cid, 'means')).join('')}
                  </div>

                  <div class="cards-row-label clues">🔴 หลักฐาน (Key Evidence)</div>
                  <div class="cards-strip" style="--cards-per-row:${perRow};">
                    ${p.clueCards.map((cid) => renderCard(cid, 'clue')).join('')}
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </section>
    `;
  }

  // ============================================================
  // Rendering — Phase 4: Witness Reversal
  // ============================================================
  function renderWitnessReversalBanner() {
    if (gameState.phase !== 'witness_reversal') return '';
    const isMurderer = gameState.viewerRole === 'murderer';
    const sol = gameState.revealedSolution;
    const murderer = getPlayerById(sol?.murdererId);
    const targets = gameState.players.filter(
      (p) => !p.isMod && p.id !== sol?.murdererId && p.id !== sol?.accompliceId
    );

    return `
      <div class="panel" style="border-color: var(--crimson-bright); background: linear-gradient(180deg, rgba(48,14,20,0.95) 0%, rgba(16,14,20,0.98) 100%);">
        <div class="panel-title" style="color:#ff8f97; border-color: rgba(224,74,83,0.35);">
          <span>🔫 เฟสพลิกเกม (WITNESS REVERSAL) — ฝั่งนักสืบทายเฉลยถูกแล้ว!</span>
        </div>
        <p style="margin:0 0 12px; font-size:0.92rem;">
          เปิดเผยตัวฆาตกรแล้ว: <strong style="color:#ff8f97;">${esc(murderer?.name || '-')}</strong>!
          แต่เกมยังไม่จบ — ฆาตกรมีโอกาสสุดท้ายในการชี้ตัว <strong>"พยาน (Witness)"</strong> 1 คน หากชี้ถูกฝั่งฆาตกรจะพลิกกลับมาชนะทันที!
        </p>

        ${isMurderer ? `
          <div style="margin-top:12px;">
            <strong style="color:var(--gold-bright);">เลือกผู้เล่น 1 คนที่คุณมั่นใจว่าเป็นพยาน:</strong>
            <div class="witness-targets-grid">
              ${targets
                .map(
                  (t) => `
                <button class="witness-target-btn ${ui.witnessShotId === t.id ? 'selected' : ''}" data-action="select-witness-target" data-player-id="${esc(t.id)}">
                  🎯 ${esc(t.name)}
                </button>
              `
                )
                .join('')}
            </div>
            <button class="btn btn-crimson btn-lg" ${!ui.witnessShotId ? 'disabled' : ''} data-action="confirm-witness-shot">
              🔫 ยืนยันชี้ตัวปิดปากพยาน!
            </button>
          </div>
        ` : `
          <div style="padding:12px; border-radius:8px; background:rgba(0,0,0,0.35); color:var(--gold-bright); font-size:0.9rem;">
            ⏳ กำลังรอฆาตกร (${esc(murderer?.name || '-')}) ตัดสินใจชี้ตัวพยาน...
          </div>
        `}
      </div>
    `;
  }

  // ============================================================
  // Rendering — End Game: Grand Reveal
  // ============================================================
  function renderGameOver() {
    const isGoodWin = gameState.winner === 'investigators';
    const sol = gameState.revealedSolution;
    const mObj = sol?.meansCardId ? maps.means[sol.meansCardId] : null;
    const cObj = sol?.clueCardId ? maps.clues[sol.clueCardId] : null;
    const me = getPlayerById(gameState.viewerId);
    const canRestart = Boolean(me?.isHost || gameState.isDemo);

    return `
      <div class="reveal-hero ${isGoodWin ? '' : 'evil-win'}">
        <div style="font-size:0.86rem; letter-spacing:0.14em; color:var(--text-muted); margin-bottom:6px;">CASE CLOSED · ปิดแฟ้มคดี</div>
        <h1 class="font-display">${isGoodWin ? '🏆 ฝั่งนักสืบชนะ! (INVESTIGATORS WIN)' : '🩸 ฝั่งฆาตกรชนะ! (MURDERER WINS)'}</h1>
        <p style="margin:0 auto; max-width:680px; font-size:0.98rem; color:var(--text-main);">${esc(gameState.winReason)}</p>

        ${mObj && cObj ? `
          <div class="solution-showcase">
            <div class="solution-showcase-item">
              <img src="${mObj.image}" alt="${esc(mObj.nameTh)}" data-action="zoom-card" data-kind="means" data-id="${esc(mObj.id)}" style="cursor:zoom-in;" />
              <span>🔵 อาวุธเฉลย: ${esc(mObj.nameTh)}</span>
            </div>
            <div class="solution-showcase-item">
              <img src="${cObj.image}" alt="${esc(cObj.nameTh)}" data-action="zoom-card" data-kind="clue" data-id="${esc(cObj.id)}" style="cursor:zoom-in;" />
              <span>🔴 หลักฐานเฉลย: ${esc(cObj.nameTh)}</span>
            </div>
          </div>
        ` : ''}

        <div style="display:flex; justify-content:center; gap:12px; flex-wrap:wrap; margin-top:16px;">
          ${canRestart ? `
            <button class="btn btn-gold btn-lg" data-action="play-again-now">🔄 เริ่มตาใหม่ทันที (Play Again)</button>
            ${!gameState.isDemo ? `<button class="btn btn-ghost btn-lg" data-action="play-again-lobby">⚙️ กลับห้องรอเพื่อปรับตั้งค่า</button>` : ''}
          ` : `<span style="color:var(--text-muted); font-size:0.9rem;">รอ Host กดเริ่มตาใหม่...</span>`}
        </div>
      </div>

      <div class="panel">
        <div class="panel-title"><span>🃏 เปิดเผยบทบาทผู้เล่นทุกคน (Grand Reveal)</span></div>
        <div class="cast-grid">
          ${gameState.players
            .map((p) => {
              const rm = getRoleMeta(p.role);
              const evil = p.role === 'murderer' || p.role === 'accomplice';
              return `
                <div class="cast-card ${evil ? 'evil' : ''}">
                  ${rm ? `<img src="${rm.image}" alt="${esc(rm.nameTh)}" />` : ''}
                  <strong>${esc(p.name)}</strong>
                  <small>${rm ? `${esc(rm.nameTh)} (${esc(rm.nameEn)})` : ''}</small>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>

      ${renderAccusationLogPanel()}
    `;
  }

  function renderAccusationLogPanel() {
    if (!gameState.accusationLog || gameState.accusationLog.length === 0) return '';
    return `
      <div class="panel">
        <div class="panel-title"><span>📜 ประวัติการขอไขคดี (${gameState.accusationLog.length} ครั้ง)</span></div>
        <div class="log-list">
          ${gameState.accusationLog
            .map((item) => {
              const m = maps.means[item.meansCardId];
              const c = maps.clues[item.clueCardId];
              return `
                <div class="log-item">
                  <span>
                    <strong>รอบ ${item.round}:</strong> ${esc(item.accuserName)} ทาย <strong>${esc(item.targetName)}</strong>
                    [🔵 ${esc(m?.nameTh || '?')} + 🔴 ${esc(c?.nameTh || '?')}]
                  </span>
                  <span class="verdict-check-pill ${item.result === 'correct' ? 'ok' : 'bad'}">
                    ${item.result === 'correct' ? '✅ ใช่!' : '❌ ไม่ใช่'}
                  </span>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;
  }

  // ============================================================
  // Rendering — Floating Action Dock (Bottom)
  // ============================================================
  function renderFloatingDock() {
    if (gameState.phase === 'lobby' || gameState.phase === 'game_over') return '';
    const me = getPlayerById(gameState.viewerId);
    const isMod = gameState.viewerRole === 'forensic';
    const canAccuse =
      !isMod &&
      (gameState.phase === 'round_setup' || gameState.phase === 'discussion') &&
      !gameState.pendingAccusation &&
      !gameState.unexpectedWitness?.active &&
      (me?.badgeStatus === 'ready' || (me?.bonusGuesses || 0) > 0);

    const markCount = Object.keys(ui.privateMarks).length;

    return `
      <div class="floating-dock">
        <button class="dock-btn" data-action="open-role-modal">
          🃏 การ์ดบทบาทฉัน
        </button>
        <button class="dock-btn ${ui.antiPeek ? 'active-mode' : ''}" data-action="toggle-antipeek">
          ${ui.antiPeek ? '🙈 ซ่อนความลับอยู่' : '👁️ ซ่อนความลับ'}
        </button>
        <button class="dock-btn ${ui.markMode ? 'active-mode' : ''}" data-action="toggle-mark-mode">
          ✏️ ตัดช้อยส์${ui.markMode ? ' (เปิด)' : ''}
        </button>
        ${markCount > 0 ? `
          <button class="dock-btn" data-action="clear-marks" title="ล้างเครื่องหมายตัดช้อยส์ทั้งหมด">
            🧹 ล้าง (${markCount})
          </button>
        ` : ''}
        ${!isMod ? `
          <button class="dock-btn accuse-btn" ${!canAccuse ? 'disabled' : ''} data-action="open-accuse-modal">
            🚨 ขอไขคดี!${me?.bonusGuesses > 0 ? ` (+${me.bonusGuesses})` : me?.badgeStatus === 'used' ? ' (ใช้แล้ว)' : ''}
          </button>
        ` : ''}
      </div>
    `;
  }

  // ============================================================
  // Rendering — Modals (Lightbox, Role, Bullet Confirm, Accuse, Verdict)
  // ============================================================
  function renderModals() {
    const root = document.getElementById('modal-root');
    if (!root || !manifest) return;

    // Priority 1: Pending Accusation Verdict Modal (Everyone sees it!)
    if (gameState?.pendingAccusation) {
      const acc = gameState.pendingAccusation;
      const accuser = getPlayerById(acc.accuserId);
      const target = getPlayerById(acc.targetPlayerId);
      const mObj = maps.means[acc.meansCardId];
      const cObj = maps.clues[acc.clueCardId];
      const isMod = gameState.viewerRole === 'forensic';
      const verdict = gameState.secrets?.accusationVerdict;

      root.innerHTML = `
        <div class="modal-backdrop">
          <div class="modal-box">
            <div class="modal-header">
              <h2>🚨 มีผู้ขอไขคดี! (ACCUSATION)</h2>
            </div>
            <p style="margin:0 0 8px; font-size:0.95rem;">
              <strong style="color:var(--gold-bright);">${esc(accuser?.name || '?')}</strong> กล่าวหาว่าฆาตกรคือ
              <strong style="color:#ff8f97;">${esc(target?.name || '?')}</strong> โดยใช้การ์ดคู่นี้:
            </p>
            <div class="verdict-cards">
              <div class="verdict-card-box">
                <img src="${mObj?.image || ''}" alt="" />
                <div style="font-weight:700; color:#9dc5f8;">🔵 ${esc(mObj?.nameTh || '')}</div>
              </div>
              <div class="verdict-card-box">
                <img src="${cObj?.image || ''}" alt="" />
                <div style="font-weight:700; color:#ff9da3;">🔴 ${esc(cObj?.nameTh || '')}</div>
              </div>
            </div>

            ${isMod && verdict ? `
              <div style="padding:12px; border-radius:9px; background:rgba(0,0,0,0.4); border:1px solid var(--border-subtle); margin-bottom:14px;">
                <div style="font-size:0.8rem; color:var(--text-muted); margin-bottom:6px;">🔬 ตัวช่วยตรวจเฉลยอัตโนมัติ (เห็นเฉพาะมอด):</div>
                <div style="display:flex; gap:8px; flex-wrap:wrap;">
                  <span class="verdict-check-pill ${verdict.ownerMatch ? 'ok' : 'bad'}">คนร้าย: ${verdict.ownerMatch ? 'ตรง' : 'ไม่ตรง'}</span>
                  <span class="verdict-check-pill ${verdict.meansMatch ? 'ok' : 'bad'}">อาวุธ: ${verdict.meansMatch ? 'ตรง' : 'ไม่ตรง'}</span>
                  <span class="verdict-check-pill ${verdict.clueMatch ? 'ok' : 'bad'}">หลักฐาน: ${verdict.clueMatch ? 'ตรง' : 'ไม่ตรง'}</span>
                </div>
              </div>
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
                <button class="btn btn-emerald btn-lg" ${!verdict.isCorrect ? 'disabled' : ''} data-action="mod-verdict" data-verdict="correct">
                  ✅ ใช่ (ไขคดีสำเร็จ!)
                </button>
                <button class="btn btn-crimson btn-lg" ${verdict.isCorrect ? 'disabled' : ''} data-action="mod-verdict" data-verdict="wrong">
                  ❌ ไม่ใช่ (ผิด)
                </button>
              </div>
              <p style="margin:8px 0 0; font-size:0.76rem; color:var(--text-faint); text-align:center;">
                * ระบบล็อกให้กดได้เฉพาะคำตอบที่ตรงกับความจริงเพื่อป้องกันมอดกดพลาด
              </p>
            ` : `
              <div style="text-align:center; padding:12px; color:var(--gold-bright); font-weight:600; background:rgba(201,164,98,0.08); border-radius:8px;">
                ⏳ รอนักนิติเวชประกาศผล ("ใช่" หรือ "ไม่ใช่")...
              </div>
            `}
          </div>
        </div>
      `;
      return;
    }

    // Priority 2: Bullet Placement Confirmation Modal (for Mod precision)
    if (ui.pendingBullet && gameState?.viewerRole === 'forensic') {
      const pb = ui.pendingBullet;
      root.innerHTML = `
        <div class="modal-backdrop" data-action="close-bullet-confirm">
          <div class="modal-box" style="max-width:430px;">
            <div class="modal-header">
              <h2>📌 ยืนยันการวางหมุดกระสุน</h2>
              <button class="modal-close" data-action="close-bullet-confirm">✕</button>
            </div>
            <p style="margin:0 0 8px; font-size:0.94rem;">
              แผ่นไทล์: <strong style="color:var(--gold-bright);">${esc(pb.tileName)}</strong>
            </p>
            <div style="padding:12px 14px; border-radius:9px; background:rgba(201,164,98,0.12); border:1px solid var(--gold); font-size:1rem; font-weight:700; color:#fff; margin-bottom:12px;">
              ข้อ ${pb.slot + 1}. ${esc(pb.optionText)}
            </div>
            <p style="margin:0 0 16px; font-size:0.8rem; color:#ff99a0;">
              ⚠️ ตามกติกา หมุดกระสุนที่วางแล้วจะ <strong>ล็อกถาวรไม่สามารถย้ายได้</strong>
            </p>
            <div style="display:flex; gap:10px; justify-content:flex-end;">
              <button class="btn btn-ghost" data-action="close-bullet-confirm">ยกเลิก</button>
              <button class="btn btn-gold" data-action="confirm-place-bullet">📌 ยืนยันวางหมุด</button>
            </div>
          </div>
        </div>
      `;
      return;
    }

    // Priority 3: Accusation Picker Modal
    if (ui.accuseModalOpen && gameState) {
      const suspects = gameState.players.filter((p) => !p.isMod && p.id !== gameState.viewerId);
      const selectedTarget = suspects.find((p) => p.id === ui.accuseTargetId) || null;
      const canSubmit = Boolean(ui.accuseTargetId && ui.accuseMeansId && ui.accuseClueId);

      root.innerHTML = `
        <div class="modal-backdrop" data-action="close-accuse-modal">
          <div class="modal-box wide">
            <div class="modal-header">
              <h2>🚨 ขอไขคดี! (เลือกผู้ต้องสงสัย + อาวุธ 1 ใบ + หลักฐาน 1 ใบ)</h2>
              <button class="modal-close" data-action="close-accuse-modal">✕</button>
            </div>

            <div style="margin-bottom:14px;">
              <div class="field-label">ขั้นตอนที่ 1: เลือกผู้ต้องสงสัย (เจ้าของชุดการ์ด)</div>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                ${suspects
                  .map(
                    (s) => `
                  <button class="btn btn-sm ${ui.accuseTargetId === s.id ? 'btn-crimson' : 'btn-ghost'}"
                          data-action="accuse-pick-target" data-player-id="${esc(s.id)}">
                    ${esc(s.name)}
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>

            ${selectedTarget ? `
              <div style="margin-bottom:12px;">
                <div class="field-label" style="color:#7bb2f5;">ขั้นตอนที่ 2: เลือกเครื่องมือสังหาร (สีน้ำเงิน) 1 ใบของ ${esc(selectedTarget.name)}</div>
                <div class="cards-strip" style="--cards-per-row:${selectedTarget.meansCards.length};">
                  ${selectedTarget.meansCards
                    .map((cid) => {
                      const c = maps.means[cid];
                      return `
                        <div class="game-card means ${ui.accuseMeansId === cid ? 'pick-selected' : ''}"
                             data-action="accuse-pick-means" data-card-id="${esc(cid)}">
                          <img src="${c.image}" alt="${esc(c.nameTh)}" />
                        </div>
                      `;
                    })
                    .join('')}
                </div>
              </div>

              <div style="margin-bottom:16px;">
                <div class="field-label" style="color:#f0888f;">ขั้นตอนที่ 3: เลือกหลักฐาน (สีแดง) 1 ใบของ ${esc(selectedTarget.name)}</div>
                <div class="cards-strip" style="--cards-per-row:${selectedTarget.clueCards.length};">
                  ${selectedTarget.clueCards
                    .map((cid) => {
                      const c = maps.clues[cid];
                      return `
                        <div class="game-card clues ${ui.accuseClueId === cid ? 'pick-selected' : ''}"
                             data-action="accuse-pick-clue" data-card-id="${esc(cid)}">
                          <img src="${c.image}" alt="${esc(c.nameTh)}" />
                        </div>
                      `;
                    })
                    .join('')}
                </div>
              </div>
            ` : `<p style="color:var(--text-muted); font-size:0.88rem;">👆 กรุณาเลือกชื่อผู้ต้องสงสัยด้านบนก่อน</p>`}

            <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; border-top:1px solid var(--border-subtle); padding-top:12px;">
              <span style="font-size:0.8rem; color:#ff99a0;">⚠️ หากทายผิดจะเสียสิทธิ์ตราตำรวจทันที!</span>
              <div style="display:flex; gap:8px;">
                <button class="btn btn-ghost" data-action="close-accuse-modal">ยกเลิก</button>
                <button class="btn btn-crimson" ${!canSubmit ? 'disabled' : ''} data-action="confirm-accusation">
                  🚨 ยืนยันส่งคำขอไขคดี!
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
      return;
    }

    // Priority 4: Role Card Modal
    if (ui.showRoleModal && gameState) {
      const rm = getRoleMeta(gameState.viewerRole);
      const roleNotes = {
        forensic: 'คุณคือผู้กุมความลับทั้งหมด! ห้ามพูดใบ้บน Discord เด็ดขาด ใช้หมุดกระสุนบนไทล์ 6 แผ่นเพื่อชี้นำนักสืบเท่านั้น',
        murderer: 'เลือกอาวุธ 1 ใบ + หลักฐาน 1 ใบจากหน้าตัวเองในคืนก่อเหตุ จากนั้นเนียนให้รอดจนจบ 3 รอบ (หรือชี้ตัวพยานให้ถูกในเฟสพลิกเกม)',
        accomplice: 'คุณรู้ว่าใครคือฆาตกรและเห็นการ์ดเฉลย ช่วยเบี่ยงเบนประเด็นใน Discord เพื่อปกป้องฆาตกร!',
        witness: 'คุณเห็นรายชื่อฝั่งคนร้าย 2 คน (แต่ไม่รู้ว่าใครเป็นฆาตกรหรือผู้สมรู้ร่วมคิด) ช่วยชี้เป้าให้นักสืบโดยอย่าให้ฆาตกรจับได้ว่าคุณคือพยาน!',
        investigator: 'วิเคราะห์คำใบ้จากหมุดกระสุนของนักนิติเวชและจับพิรุธเพื่อนใน Discord คุณมีสิทธิ์ขอไขคดีได้ 1 ครั้ง!',
      };
      root.innerHTML = `
        <div class="modal-backdrop" data-action="close-role-modal">
          <div class="modal-box" style="max-width:420px; text-align:center;">
            <div class="modal-header">
              <h2>🃏 การ์ดบทบาทของคุณ</h2>
              <button class="modal-close" data-action="close-role-modal">✕</button>
            </div>
            <img class="role-modal-img"
                 src="${ui.roleFlipped && rm ? rm.image : manifest.backs.role_back}"
                 alt="Role Card"
                 data-action="flip-role-card"
                 style="cursor:pointer;" />
            <div style="margin-bottom:10px;">
              <strong style="font-size:1.1rem; color:var(--gold-bright);">
                ${ui.roleFlipped && rm ? `${esc(rm.nameTh)} · ${esc(rm.nameEn)}` : 'แตะที่การ์ดเพื่อพลิกเปิดดู'}
              </strong>
            </div>
            <p style="margin:0 0 14px; font-size:0.86rem; color:var(--text-muted);">
              ${ui.roleFlipped ? esc(roleNotes[gameState.viewerRole] || '') : 'ซ่อนหน้าการ์ดไว้เพื่อป้องกันคนแอบดู'}
            </p>
            <div style="display:flex; justify-content:center; gap:8px;">
              <button class="btn btn-outline-gold btn-sm" data-action="flip-role-card">
                ${ui.roleFlipped ? '🙈 คว่ำการ์ด' : '👁️ พลิกเปิดดู'}
              </button>
              <button class="btn btn-ghost btn-sm" data-action="close-role-modal">ปิดหน้าต่าง</button>
            </div>
          </div>
        </div>
      `;
      return;
    }

    // Priority 5: Interactive Lightbox Zoom Modal
    if (ui.lightbox) {
      const lb = ui.lightbox;
      root.innerHTML = `
        <div class="modal-backdrop" data-action="close-lightbox">
          <div class="modal-box" style="max-width:520px;">
            <div class="modal-header">
              <h2>${esc(lb.title)}</h2>
              <button class="modal-close" data-action="close-lightbox">✕</button>
            </div>
            <div class="lightbox-content">
              <img class="lightbox-img" src="${lb.image}" alt="${esc(lb.title)}" />
              ${lb.subtitle ? `<div style="font-size:0.88rem; color:var(--text-muted); text-align:center;">${esc(lb.subtitle)}</div>` : ''}
              ${lb.options ? `
                <div style="width:100%; display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-top:4px;">
                  ${lb.options
                    .map(
                      (opt, idx) => `
                    <div style="padding:6px 10px; border-radius:6px; font-size:0.8rem; background:${lb.bulletSlot === idx ? 'rgba(201,164,98,0.22)' : 'rgba(255,255,255,0.04)'}; border:1px solid ${lb.bulletSlot === idx ? 'var(--gold-bright)' : 'rgba(255,255,255,0.08)'}; color:${lb.bulletSlot === idx ? 'var(--gold-bright)' : 'var(--text-main)'};">
                      ${lb.bulletSlot === idx ? '🎯 ' : ''}${idx + 1}. ${esc(opt)}
                    </div>
                  `
                    )
                    .join('')}
                </div>
              ` : ''}
            </div>
          </div>
        </div>
      `;
      return;
    }

    root.innerHTML = '';
  }

  // ============================================================
  // Master Render
  // ============================================================
  function render() {
    const appEl = document.getElementById('app');
    if (!appEl) return;

    if (!manifest) {
      appEl.innerHTML = `<div class="home-shell"><p style="color:var(--gold-bright);">กำลังโหลดแฟ้มคดี...</p></div>`;
      return;
    }

    if (!gameState) {
      appEl.innerHTML = renderHome();
      renderModals();
      return;
    }

    if (gameState.phase === 'lobby') {
      appEl.innerHTML = renderLobby();
      renderModals();
      return;
    }

    appEl.innerHTML = `
      ${renderDemoPovBar()}
      ${renderTopHeader()}
      ${renderModSecretBar()}
      <main class="game-container">
        ${gameState.phase === 'game_over'
          ? renderGameOver()
          : `
            ${renderCrimeBanner()}
            ${renderWitnessReversalBanner()}
            ${renderEventSection()}
            ${renderModTray()}
            ${renderModControlDeck()}
            ${renderPlayerSpeechBar()}
            ${renderEvidenceBoard()}
            ${renderPlayersGrid()}
            ${renderAccusationLogPanel()}
          `}
      </main>
      ${renderFloatingDock()}
    `;

    renderModals();
  }

  // ============================================================
  // Global Event Delegation (Click, Contextmenu, Input, Escape)
  // ============================================================
  document.addEventListener('input', (e) => {
    if (e.target.id === 'home-name') ui.homeNameInput = e.target.value;
    if (e.target.id === 'home-code') ui.homeCodeInput = e.target.value.toUpperCase();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (ui.lightbox) { ui.lightbox = null; renderModals(); }
      else if (ui.pendingBullet) { ui.pendingBullet = null; renderModals(); }
      else if (ui.showRoleModal) { ui.showRoleModal = false; renderModals(); }
      else if (ui.accuseModalOpen) { ui.accuseModalOpen = false; renderModals(); }
    }
    if (e.key === 'Enter' && !gameState) {
      if (document.activeElement?.id === 'home-code') doJoinRoom();
    }
  });

  // Right-click on any card -> Private Client-Side Mark (Crossed / Star / Normal)
  document.addEventListener('contextmenu', (e) => {
    const cardEl = e.target.closest('[data-action="card-click"]');
    if (!cardEl || !gameState) return;
    e.preventDefault();
    const cardId = cardEl.dataset.cardId;
    if (cardId) cyclePrivateMark(cardId);
  });

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    if (el.classList.contains('modal-backdrop') && e.target !== el) return;
    const action = el.dataset.action;

    switch (action) {
      case 'create-room':
        return doCreateRoom();
      case 'join-room':
        return doJoinRoom();
      case 'create-demo':
        return doCreateDemoRoom();
      case 'leave-room':
        return doLeaveRoom();
      case 'copy-invite':
        return copyRoomInvite(gameState.roomCode);
      case 'toggle-mute':
        window.SFX?.toggleMute();
        return render();
      case 'toggle-antipeek':
        return toggleAntiPeek();
      case 'toggle-mark-mode':
        ui.markMode = !ui.markMode;
        return render();
      case 'clear-marks':
        ui.privateMarks = {};
        savePrivateMarks();
        return render();

      // Demo POV switcher
      case 'switch-pov': {
        const targetPlayerId = el.dataset.playerId;
        socket.emit('demo_switch_pov', { targetPlayerId }, (res) => {
          if (!res?.ok) showToast(res?.error || 'สลับมุมมองไม่ได้', 'danger');
        });
        return;
      }

      // Lobby Settings
      case 'set-setting': {
        const key = el.dataset.key;
        let val = el.dataset.val;
        if (key === 'cardsPerPlayer' || key === 'speechSeconds') val = Number(val);
        socket.emit('update_settings', { [key]: val });
        return;
      }
      case 'toggle-setting': {
        const key = el.dataset.key;
        socket.emit('update_settings', { [key]: !gameState.settings[key] });
        return;
      }
      case 'kick-player':
        socket.emit('kick_player', { targetPlayerId: el.dataset.playerId });
        return;
      case 'start-game':
        socket.emit('start_game', {}, (res) => {
          if (!res?.ok) showToast(res?.error || 'เริ่มเกมไม่ได้', 'danger');
        });
        return;

      // Phase 1: Crime confirmation
      case 'confirm-crime':
        socket.emit(
          'crime_confirm',
          { meansCardId: ui.crimeMeansId, clueCardId: ui.crimeClueId },
          (res) => {
            if (!res?.ok) showToast(res?.error || 'ยืนยันไม่สำเร็จ', 'danger');
          }
        );
        return;

      // Mod Actions
      case 'mod-choose-location':
        socket.emit('mod_choose_location', { locationTileId: el.dataset.tileId }, (res) => {
          if (!res?.ok) showToast(res?.error || 'เลือกสถานที่ไม่สำเร็จ', 'danger');
        });
        return;

      case 'mod-click-slot': {
        const uid = el.dataset.uid;
        const slot = Number(el.dataset.slot);
        const tileMeta = getTileMeta(el.dataset.tileId);
        ui.pendingBullet = {
          tileUid: uid,
          slot,
          tileName: tileMeta?.nameTh || 'ไทล์คำใบ้',
          optionText: tileMeta?.options?.[slot] || `ข้อ ${slot + 1}`,
        };
        return renderModals();
      }
      case 'close-bullet-confirm':
        ui.pendingBullet = null;
        return renderModals();
      case 'confirm-place-bullet': {
        if (!ui.pendingBullet) return;
        const { tileUid, slot } = ui.pendingBullet;
        ui.pendingBullet = null;
        socket.emit('mod_place_bullet', { tileUid, slot }, (res) => {
          if (!res?.ok) showToast(res?.error || 'วางหมุดไม่สำเร็จ', 'danger');
        });
        return renderModals();
      }

      case 'mod-start-discussion':
        socket.emit('mod_start_discussion', {}, (res) => {
          if (!res?.ok) showToast(res?.error || 'เริ่มแถลงการณ์ไม่ได้', 'danger');
        });
        return;

      case 'speech-ctrl':
        socket.emit('mod_speech_control', { action: el.dataset.ctrl }, (res) => {
          if (!res?.ok) showToast(res?.error || 'สั่งการเวลาไม่สำเร็จ', 'danger');
        });
        return;

      case 'mod-draw-tile':
        socket.emit('mod_draw_tile', {}, (res) => {
          if (!res?.ok) showToast(res?.error || 'จั่วไทล์ไม่สำเร็จ', 'danger');
        });
        return;

      case 'select-useful-clue':
        ui.usefulClueSelectedId = el.dataset.tileId;
        return render();

      case 'mod-swap-target': {
        const targetSceneUid = el.dataset.uid;
        const pending = gameState.secrets?.modPending;
        if (!pending) return;
        const chosenNewTileId = pending.type === 'useful_clue' ? ui.usefulClueSelectedId : null;
        socket.emit('mod_swap_scene_tile', { targetSceneUid, chosenNewTileId }, (res) => {
          if (!res?.ok) showToast(res?.error || 'เปลี่ยนไทล์ไม่สำเร็จ', 'danger');
          else ui.usefulClueSelectedId = null;
        });
        return;
      }

      case 'demo-autofill-uw':
        socket.emit('demo_autofill_witness_event', {}, (res) => {
          if (!res?.ok) showToast(res?.error || 'ไม่สำเร็จ', 'danger');
        });
        return;

      // Card clicks (Crime pick / Unexpected Witness pick / Mark mode / Lightbox Zoom)
      case 'card-click': {
        const cardId = el.dataset.cardId;
        const cardKind = el.dataset.cardKind;
        const ownerId = el.dataset.ownerId;

        // 1. Murderer picking cards in Phase 1 Crime
        if (
          gameState.phase === 'crime' &&
          gameState.viewerRole === 'murderer' &&
          ownerId === gameState.viewerId
        ) {
          if (cardKind === 'means') ui.crimeMeansId = cardId;
          else ui.crimeClueId = cardId;
          socket.emit('crime_select_draft', {
            meansCardId: ui.crimeMeansId,
            clueCardId: ui.crimeClueId,
          });
          return render();
        }

        // 2. Unexpected Witness clue card passing
        if (
          gameState.unexpectedWitness?.active &&
          !gameState.unexpectedWitness.mySubmittedCardId &&
          gameState.viewerRole !== 'forensic' &&
          ownerId === gameState.viewerId &&
          cardKind === 'clue'
        ) {
          socket.emit('unexpected_witness_pick', { clueCardId: cardId }, (res) => {
            if (!res?.ok) showToast(res?.error || 'ส่งการ์ดไม่ได้', 'danger');
            else showToast('เลือกการ์ดส่งให้เพื่อนซ้ายมือแล้ว!', 'gold');
          });
          return;
        }

        // 3. Private Mark Mode
        if (ui.markMode) {
          return cyclePrivateMark(cardId);
        }

        // 4. Default: Open Interactive Lightbox
        const cObj = cardKind === 'means' ? maps.means[cardId] : maps.clues[cardId];
        if (cObj) {
          ui.lightbox = {
            image: cObj.image,
            title: `${cardKind === 'means' ? '🔵 เครื่องมือสังหาร' : '🔴 หลักฐาน'}: ${cObj.nameTh}`,
            subtitle: 'คลิกขวาที่การ์ดบนโต๊ะเพื่อตัดช้อยส์ ✕ หรือติดดาว ★ ส่วนตัว',
          };
          renderModals();
        }
        return;
      }

      case 'zoom-card': {
        const kind = el.dataset.kind;
        const id = el.dataset.id;
        const cObj = kind === 'means' ? maps.means[id] : maps.clues[id];
        if (cObj) {
          ui.lightbox = {
            image: cObj.image,
            title: `${kind === 'means' ? '🔵 อาวุธ' : '🔴 หลักฐาน'}: ${cObj.nameTh}`,
          };
          renderModals();
        }
        return;
      }

      case 'zoom-tile': {
        const tileId = el.dataset.tileId;
        const bs = el.dataset.bulletSlot !== '' && el.dataset.bulletSlot !== undefined ? Number(el.dataset.bulletSlot) : null;
        const meta = getTileMeta(tileId);
        if (meta) {
          ui.lightbox = {
            image: meta.image,
            title: `${meta.nameTh} (${meta.nameEn})`,
            subtitle: meta.descriptionTh || null,
            options: meta.options || null,
            bulletSlot: Number.isInteger(bs) ? bs : null,
          };
          renderModals();
        }
        return;
      }

      case 'close-lightbox':
        ui.lightbox = null;
        return renderModals();

      // Role Card Modal
      case 'open-role-modal':
        ui.showRoleModal = true;
        ui.roleFlipped = !ui.antiPeek;
        return renderModals();
      case 'close-role-modal':
        ui.showRoleModal = false;
        return renderModals();
      case 'flip-role-card':
        ui.roleFlipped = !ui.roleFlipped;
        return renderModals();

      // Accusation Modal
      case 'open-accuse-modal':
        ui.accuseModalOpen = true;
        ui.accuseTargetId = null;
        ui.accuseMeansId = null;
        ui.accuseClueId = null;
        return renderModals();
      case 'close-accuse-modal':
        ui.accuseModalOpen = false;
        return renderModals();
      case 'accuse-pick-target':
        ui.accuseTargetId = el.dataset.playerId;
        ui.accuseMeansId = null;
        ui.accuseClueId = null;
        return renderModals();
      case 'accuse-pick-means':
        ui.accuseMeansId = el.dataset.cardId;
        return renderModals();
      case 'accuse-pick-clue':
        ui.accuseClueId = el.dataset.cardId;
        return renderModals();
      case 'confirm-accusation':
        socket.emit(
          'submit_accusation',
          {
            targetPlayerId: ui.accuseTargetId,
            meansCardId: ui.accuseMeansId,
            clueCardId: ui.accuseClueId,
          },
          (res) => {
            if (!res?.ok) showToast(res?.error || 'ขอไขคดีไม่สำเร็จ', 'danger');
            else {
              ui.accuseModalOpen = false;
              renderModals();
            }
          }
        );
        return;

      case 'mod-verdict':
        socket.emit('mod_verdict', { verdict: el.dataset.verdict }, (res) => {
          if (!res?.ok) showToast(res?.error || 'ประกาศผลไม่สำเร็จ', 'danger');
        });
        return;

      // Witness Reversal
      case 'select-witness-target':
        ui.witnessShotId = el.dataset.playerId;
        return render();
      case 'confirm-witness-shot':
        socket.emit('murderer_shoot_witness', { targetPlayerId: ui.witnessShotId }, (res) => {
          if (!res?.ok) showToast(res?.error || 'ชี้ตัวไม่สำเร็จ', 'danger');
        });
        return;

      // Play Again
      case 'play-again-now':
        socket.emit('play_again', { immediate: true }, (res) => {
          if (!res?.ok) showToast(res?.error || 'เริ่มตาใหม่ไม่ได้', 'danger');
        });
        return;
      case 'play-again-lobby':
        socket.emit('play_again', { immediate: false }, (res) => {
          if (!res?.ok) showToast(res?.error || 'กลับห้องรอไม่ได้', 'danger');
        });
        return;
    }
  });

  // ============================================================
  // Bootstrap: Load Assets Manifest
  // ============================================================
  fetch(`${BASE_PATH}/api/manifest`)
    .then((r) => r.json())
    .then((data) => {
      manifest = data;
      data.means.forEach((m) => (maps.means[m.id] = m));
      data.clues.forEach((c) => (maps.clues[c.id] = c));
      data.tiles.scenes.forEach((s) => (maps.scenes[s.id] = s));
      data.tiles.locations.forEach((l) => (maps.locations[l.id] = l));
      data.tiles.events.forEach((ev) => (maps.events[ev.id] = ev));
      render();
    })
    .catch((err) => {
      console.error('Failed to load manifest', err);
      showToast('โหลดข้อมูลการ์ดไม่สำเร็จ กรุณารีเฟรชหน้าเว็บ', 'danger');
    });
})();
