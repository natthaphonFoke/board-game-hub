'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MANIFEST_PATH = path.join(__dirname, 'manifest.json');
const RAW_MANIFEST = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

function prefixManifest(raw, basePath) {
  const pref = (p) => (typeof p === 'string' && p.startsWith('/assets/') ? `${basePath}${p}` : p);
  const copy = JSON.parse(JSON.stringify(raw));
  Object.values(copy.roles).forEach((r) => {
    r.image = pref(r.image);
  });
  Object.keys(copy.backs).forEach((k) => {
    copy.backs[k] = pref(copy.backs[k]);
  });
  Object.keys(copy.tokens).forEach((k) => {
    copy.tokens[k] = pref(copy.tokens[k]);
  });
  copy.tiles.cause.image = pref(copy.tiles.cause.image);
  copy.tiles.locations.forEach((t) => {
    t.image = pref(t.image);
  });
  copy.tiles.scenes.forEach((t) => {
    t.image = pref(t.image);
  });
  copy.tiles.events.forEach((t) => {
    t.image = pref(t.image);
  });
  copy.means.forEach((c) => {
    c.image = pref(c.image);
  });
  copy.clues.forEach((c) => {
    c.image = pref(c.image);
  });
  return copy;
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function makeUid(prefix = 'u') {
  return `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
}

function createDefaultSettings() {
  return {
    cardsPerPlayer: 4,
    enableAccomplice: false,
    enableWitness: false,
    enableEvents: false,
    speechSeconds: 30,
    modMode: 'random',
  };
}

function createCsFilesModule(options = {}) {
  const basePath = (options.basePath || '/games/cs-files').replace(/\/+$/, '');
  const ioServer = options.io;
  const MANIFEST = prefixManifest(RAW_MANIFEST, basePath);

  const LOCATIONS_BY_ID = new Map(MANIFEST.tiles.locations.map((t) => [t.id, t]));
  const EVENTS_BY_ID = new Map(MANIFEST.tiles.events.map((t) => [t.id, t]));

  const rooms = new Map();
  const socketMeta = new Map(); // socket.id -> { roomCode, playerId, viewingAsId }
  const nsp = ioServer.of('/cs-files');

  function generateRoomCode() {
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += chars[crypto.randomInt(0, chars.length)];
    }
    return rooms.has(code) ? generateRoomCode() : code;
  }

  function normalizeRoomCode(code) {
    return String(code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 12);
  }

  function createRoom(hostName, hostPlayerId, isDemo = false, preferredCode = null) {
    const cleanPreferred = preferredCode ? normalizeRoomCode(preferredCode) : '';
    const code = cleanPreferred && !rooms.has(cleanPreferred) ? cleanPreferred : generateRoomCode();
    const room = {
      code,
      isDemo,
      createdAt: Date.now(),
      lastActivity: Date.now(),
      phase: 'lobby',
      round: 0,
      countdownFinalRound: false,
      lastWinnerId: null,
      settings: createDefaultSettings(),
      players: [],
      forensicId: null,
      murdererId: null,
      accompliceId: null,
      witnessId: null,
      evilSuspectIds: [],
      draftSolution: { meansCardId: null, clueCardId: null },
      solution: null,
      board: { cause: null, location: null, scenes: [] },
      sceneDeck: [],
      usedTileIds: new Set(),
      modPending: null,
      activeEventBanner: null,
      unexpectedWitness: null,
      speech: {
        active: false,
        running: false,
        speakerOrder: [],
        speakerIndex: 0,
        remainingSeconds: 30,
        totalSeconds: 30,
        completedSpeakerIds: [],
      },
      speechInterval: null,
      pendingAccusation: null,
      accusationLog: [],
      witnessShotTargetId: null,
      winner: null,
      winReason: '',
    };

    if (hostName && hostPlayerId) {
      room.players.push({
        id: hostPlayerId,
        name: String(hostName).trim().slice(0, 20) || 'ผู้เล่น 1',
        socketId: null,
        connected: true,
        isHost: true,
        isBot: false,
        role: null,
        meansCards: [],
        clueCards: [],
        badgeStatus: 'ready',
        bonusGuesses: 0,
      });
    }

    rooms.set(code, room);
    return room;
  }

  function touchRoom(room) {
    room.lastActivity = Date.now();
  }

  function stopSpeechTimer(room) {
    if (room.speechInterval) {
      clearInterval(room.speechInterval);
      room.speechInterval = null;
    }
    room.speech.running = false;
  }

  function emitRoomSfx(room, sfx, payload = {}) {
    nsp.to(room.code).emit('sfx', { type: sfx, ...payload });
  }

  function emitRoomToast(room, message, tone = 'info') {
    nsp.to(room.code).emit('toast', { message, tone, id: makeUid('t') });
  }

  function buildStateForPlayer(room, viewerId) {
    const viewer = room.players.find((p) => p.id === viewerId) || null;
    const role = viewer ? viewer.role : null;
    const isGameOver = room.phase === 'game_over';
    const isWitnessReversal = room.phase === 'witness_reversal';

    const sanitizedPlayers = room.players.map((p) => {
      let visibleRole = null;
      if (isGameOver) {
        visibleRole = p.role;
      } else if (p.id === viewerId) {
        visibleRole = p.role;
      } else if (p.role === 'forensic') {
        visibleRole = 'forensic';
      } else if (isWitnessReversal && (p.role === 'murderer' || p.role === 'accomplice')) {
        visibleRole = p.role;
      } else if (role === 'forensic') {
        visibleRole = p.role;
      } else if (role === 'murderer' && p.role === 'accomplice') {
        visibleRole = 'accomplice';
      } else if (role === 'accomplice' && p.role === 'murderer') {
        visibleRole = 'murderer';
      }

      return {
        id: p.id,
        name: p.name,
        connected: p.connected,
        isHost: p.isHost,
        isBot: p.isBot,
        isMod: p.role === 'forensic',
        role: visibleRole,
        badgeStatus: p.badgeStatus,
        bonusGuesses: p.bonusGuesses,
        meansCards: p.meansCards,
        clueCards: p.clueCards,
      };
    });

    const secrets = {};
    if (role === 'forensic') {
      secrets.murdererId = room.murdererId;
      secrets.accompliceId = room.accompliceId;
      secrets.witnessId = room.witnessId;
      secrets.solution = room.solution;
      secrets.draftSolution = room.phase === 'crime' ? room.draftSolution : null;
      secrets.modPending = room.modPending;
      if (room.pendingAccusation && room.solution) {
        const meansMatch = room.pendingAccusation.meansCardId === room.solution.meansCardId;
        const clueMatch = room.pendingAccusation.clueCardId === room.solution.clueCardId;
        const ownerMatch = room.pendingAccusation.targetPlayerId === room.murdererId;
        secrets.accusationVerdict = {
          isCorrect: meansMatch && clueMatch && ownerMatch,
          meansMatch,
          clueMatch,
          ownerMatch,
        };
      }
    } else if (role === 'murderer') {
      secrets.accompliceId = room.accompliceId;
      secrets.solution = room.solution;
      secrets.draftSolution = room.phase === 'crime' ? room.draftSolution : null;
    } else if (role === 'accomplice') {
      secrets.murdererId = room.murdererId;
      secrets.solution = room.solution;
      secrets.draftSolution = room.phase === 'crime' ? room.draftSolution : null;
    } else if (role === 'witness') {
      secrets.evilSuspectIds = [...room.evilSuspectIds];
    }

    const revealedSolution =
      isGameOver || isWitnessReversal
        ? {
            murdererId: room.murdererId,
            accompliceId: room.accompliceId,
            meansCardId: room.solution?.meansCardId || null,
            clueCardId: room.solution?.clueCardId || null,
          }
        : null;

    const allTilesPlaced =
      Boolean(room.board.cause && room.board.cause.locked) &&
      Boolean(room.board.location && room.board.location.locked) &&
      room.board.scenes.length > 0 &&
      room.board.scenes.every((s) => s.locked) &&
      !room.modPending &&
      !(room.unexpectedWitness && room.unexpectedWitness.active);

    const currentSpeakerId =
      room.speech.speakerOrder.length > 0 && room.speech.speakerIndex < room.speech.speakerOrder.length
        ? room.speech.speakerOrder[room.speech.speakerIndex]
        : null;

    return {
      roomCode: room.code,
      isDemo: room.isDemo,
      viewerId,
      viewerRole: role,
      phase: room.phase,
      round: room.round,
      countdownFinalRound: room.countdownFinalRound,
      settings: room.settings,
      players: sanitizedPlayers,
      board: {
        cause: room.board.cause,
        location: room.board.location,
        scenes: room.board.scenes,
        remainingDeckCount: room.sceneDeck.length,
        allTilesPlaced,
        awaitingModAction: Boolean(room.modPending),
        modPendingType: room.modPending ? room.modPending.type : null,
      },
      activeEventBanner: room.activeEventBanner,
      unexpectedWitness: room.unexpectedWitness
        ? {
            active: room.unexpectedWitness.active,
            submittedPlayerIds: Array.from(room.unexpectedWitness.submissions.keys()),
            mySubmittedCardId: room.unexpectedWitness.submissions.get(viewerId) || null,
          }
        : null,
      speech: {
        active: room.speech.active,
        running: room.speech.running,
        speakerOrder: room.speech.speakerOrder,
        speakerIndex: room.speech.speakerIndex,
        currentSpeakerId,
        remainingSeconds: room.speech.remainingSeconds,
        totalSeconds: room.speech.totalSeconds,
        completedSpeakerIds: room.speech.completedSpeakerIds,
      },
      pendingAccusation: room.pendingAccusation,
      accusationLog: room.accusationLog,
      revealedSolution,
      witnessShotTargetId: room.witnessShotTargetId,
      winner: room.winner,
      winReason: room.winReason,
      secrets,
      demoRoster: room.isDemo
        ? room.players.map((p) => ({
            id: p.id,
            name: p.name,
            role: p.role,
            badgeStatus: p.badgeStatus,
            bonusGuesses: p.bonusGuesses,
          }))
        : null,
    };
  }

  function broadcastRoomState(room) {
    touchRoom(room);
    for (const [sid, meta] of socketMeta.entries()) {
      if (meta.roomCode !== room.code) continue;
      const sock = nsp.sockets.get(sid);
      if (!sock) continue;
      const effectiveViewer = room.isDemo && meta.viewingAsId ? meta.viewingAsId : meta.playerId;
      sock.emit('game_state', buildStateForPlayer(room, effectiveViewer));
    }
  }

  function startSpeechTimer(room) {
    stopSpeechTimer(room);
    if (room.phase !== 'discussion' || room.pendingAccusation) return;
    if (room.speech.remainingSeconds <= 0) {
      room.speech.remainingSeconds = room.speech.totalSeconds;
    }
    room.speech.running = true;
    room.speechInterval = setInterval(() => {
      if (room.phase !== 'discussion' || room.pendingAccusation || !room.speech.running) {
        stopSpeechTimer(room);
        return;
      }
      room.speech.remainingSeconds = Math.max(0, room.speech.remainingSeconds - 1);
      if (room.speech.remainingSeconds <= 5 && room.speech.remainingSeconds >= 1) {
        emitRoomSfx(room, 'countdown_tick', { seconds: room.speech.remainingSeconds });
      }
      if (room.speech.remainingSeconds === 0) {
        stopSpeechTimer(room);
        emitRoomSfx(room, 'time_up');
      }
      broadcastRoomState(room);
    }, 1000);
  }

  function normalizeSettings(room) {
    const n = room.players.length;
    if (![3, 4, 5].includes(room.settings.cardsPerPlayer)) {
      room.settings.cardsPerPlayer = 4;
    }
    if (n < 6) {
      room.settings.enableAccomplice = false;
      room.settings.enableWitness = false;
    }
    if (!room.settings.enableAccomplice) {
      room.settings.enableWitness = false;
    }
    if (![20, 30, 45, 60].includes(room.settings.speechSeconds)) {
      room.settings.speechSeconds = 30;
    }
    if (!['random', 'host'].includes(room.settings.modMode)) {
      room.settings.modMode = 'random';
    }
  }

  function startNewGame(room, fixedDemoRoles = false) {
    stopSpeechTimer(room);
    normalizeSettings(room);

    const n = room.players.length;
    if (n < 4 || n > 12) {
      throw new Error('ต้องมีผู้เล่น 4–12 คนเพื่อเริ่มเกม');
    }

    if (fixedDemoRoles && room.isDemo && n === 6) {
      const roleOrder = ['forensic', 'murderer', 'accomplice', 'witness', 'investigator', 'investigator'];
      room.players.forEach((p, idx) => {
        p.role = roleOrder[idx];
      });
    } else {
      const forensicIdx =
        room.settings.modMode === 'host'
          ? Math.max(0, room.players.findIndex((p) => p.isHost))
          : crypto.randomInt(0, n);

      const forensicPlayer = room.players[forensicIdx];
      const others = room.players.filter((_, idx) => idx !== forensicIdx);
      const shuffledOthers = shuffle(others);

      room.players = [forensicPlayer, ...others];
      forensicPlayer.role = 'forensic';
      shuffledOthers[0].role = 'murderer';
      let cursor = 1;
      if (room.settings.enableAccomplice && n >= 6) {
        shuffledOthers[cursor].role = 'accomplice';
        cursor++;
        if (room.settings.enableWitness) {
          shuffledOthers[cursor].role = 'witness';
          cursor++;
        }
      }
      for (; cursor < shuffledOthers.length; cursor++) {
        shuffledOthers[cursor].role = 'investigator';
      }
    }

    const fIdx = room.players.findIndex((p) => p.role === 'forensic');
    if (fIdx > 0) {
      const [f] = room.players.splice(fIdx, 1);
      room.players.unshift(f);
    }

    room.forensicId = room.players.find((p) => p.role === 'forensic').id;
    room.murdererId = room.players.find((p) => p.role === 'murderer').id;
    room.accompliceId = room.players.find((p) => p.role === 'accomplice')?.id || null;
    room.witnessId = room.players.find((p) => p.role === 'witness')?.id || null;
    room.evilSuspectIds =
      room.witnessId && room.accompliceId
        ? shuffle([room.murdererId, room.accompliceId])
        : [];

    const perPlayer = room.settings.cardsPerPlayer;
    const meansDeck = shuffle(MANIFEST.means.map((m) => m.id));
    const cluesDeck = shuffle(MANIFEST.clues.map((c) => c.id));

    let mPtr = 0;
    let cPtr = 0;
    for (const p of room.players) {
      p.bonusGuesses = 0;
      if (p.role === 'forensic') {
        p.meansCards = [];
        p.clueCards = [];
        p.badgeStatus = 'none';
      } else {
        p.meansCards = meansDeck.slice(mPtr, mPtr + perPlayer);
        p.clueCards = cluesDeck.slice(cPtr, cPtr + perPlayer);
        mPtr += perPlayer;
        cPtr += perPlayer;
        p.badgeStatus = 'ready';
      }
    }

    const shuffledScenes = shuffle(MANIFEST.tiles.scenes.map((t) => t.id));
    const initialFour = shuffledScenes.slice(0, 4);
    room.sceneDeck = shuffledScenes.slice(4).map((id) => ({ kind: 'scene', id }));
    room.usedTileIds = new Set(initialFour);

    room.board = {
      cause: { uid: 'cause', tileId: MANIFEST.tiles.cause.id, bulletSlot: null, locked: false },
      location: { uid: 'location', tileId: null, bulletSlot: null, locked: false },
      scenes: initialFour.map((tileId) => ({
        uid: makeUid('sc'),
        tileId,
        bulletSlot: null,
        locked: false,
      })),
    };

    room.phase = 'crime';
    room.round = 1;
    room.countdownFinalRound = false;
    room.draftSolution = { meansCardId: null, clueCardId: null };
    room.solution = null;
    room.modPending = null;
    room.activeEventBanner = null;
    room.unexpectedWitness = null;
    room.pendingAccusation = null;
    room.accusationLog = [];
    room.witnessShotTargetId = null;
    room.winner = null;
    room.winReason = '';

    const nonModIds = room.players.filter((p) => p.role !== 'forensic').map((p) => p.id);
    room.speech = {
      active: false,
      running: false,
      speakerOrder: nonModIds,
      speakerIndex: 0,
      remainingSeconds: room.settings.speechSeconds,
      totalSeconds: room.settings.speechSeconds,
      completedSpeakerIds: [],
    };
  }

  function checkAllGoodBadgesExhausted(room) {
    const goodPlayers = room.players.filter((p) => p.role === 'investigator' || p.role === 'witness');
    return goodPlayers.every((p) => p.badgeStatus !== 'ready' && p.bonusGuesses <= 0);
  }

  function finishGame(room, winner, reason) {
    stopSpeechTimer(room);
    room.phase = 'game_over';
    room.winner = winner;
    room.winReason = reason;
    room.pendingAccusation = null;
    room.modPending = null;
    room.unexpectedWitness = null;
    emitRoomSfx(room, winner === 'investigators' ? 'victory_good' : 'victory_evil');
    broadcastRoomState(room);
  }

  function drawNextDeckCard(room, sceneOnly = false) {
    if (sceneOnly) {
      const idx = room.sceneDeck.findIndex((item) => item.kind === 'scene');
      if (idx === -1) return null;
      const [picked] = room.sceneDeck.splice(idx, 1);
      return picked;
    }
    return room.sceneDeck.shift() || null;
  }

  function triggerEventTile(room, eventId) {
    const ev = EVENTS_BY_ID.get(eventId);
    if (!ev) return;

    room.activeEventBanner = {
      eventId: ev.id,
      titleTh: ev.nameTh,
      titleEn: ev.nameEn,
      descTh: ev.descriptionTh,
      detail: '',
      timestamp: Date.now(),
    };
    emitRoomSfx(room, 'event_trigger');

    if (eventId === 'useful_clue') {
      const choices = [];
      for (let i = 0; i < 5; i++) {
        const c = drawNextDeckCard(room, true);
        if (c) choices.push(c.id);
      }
      if (choices.length > 0) {
        room.modPending = { type: 'useful_clue', choices, selectedNewTileId: null };
        room.activeEventBanner.detail = `นิติเวชจั่วไทล์จุดเกิดเหตุ ${choices.length} แผ่นเพื่อคัดเลือก 1 แผ่นที่ดีที่สุด`;
      } else {
        room.activeEventBanner.detail = 'กองไทล์สีส้มหมดแล้ว ไม่มีไทล์ให้เลือกเพิ่ม';
      }
    } else if (eventId === 'a_good_twist') {
      let recipient = room.players.find((p) => p.id === room.lastWinnerId && p.role !== 'forensic');
      if (!recipient) {
        const candidates = room.players.filter((p) => p.role === 'investigator' || p.role === 'witness');
        recipient = candidates.length > 0 ? candidates[crypto.randomInt(0, candidates.length)] : null;
      }
      if (recipient) {
        recipient.bonusGuesses += 1;
        room.activeEventBanner.detail = `${recipient.name} ได้รับสิทธิ์ทายคดีเพิ่มฟรี 1 ครั้งโดยไม่เสียตราตำรวจ!`;
      }
      const nextScene = drawNextDeckCard(room, true);
      if (nextScene) {
        room.modPending = { type: 'swap_scene', drawnTileId: nextScene.id, remainingSwaps: 1, isSecret: false };
      }
    } else if (eventId === 'countdown') {
      room.countdownFinalRound = true;
      const first = drawNextDeckCard(room, true);
      if (first) {
        room.modPending = { type: 'swap_scene', drawnTileId: first.id, remainingSwaps: 2, isSecret: false };
        room.activeEventBanner.detail = 'รอบนี้คือรอบสุดท้าย! นิติเวชต้องเปลี่ยนไทล์สีส้ม 2 แผ่นทันที';
      } else {
        room.activeEventBanner.detail = 'รอบนี้คือรอบสุดท้ายของเกม!';
      }
    } else if (eventId === 'secret_investigation') {
      const first = drawNextDeckCard(room, true);
      if (first) {
        room.modPending = {
          type: 'swap_scene',
          drawnTileId: first.id,
          remainingSwaps: 1,
          isSecret: true,
          grantExtraRoundDraw: true,
        };
        room.activeEventBanner.detail = 'นิติเวชทำการเปลี่ยนไทล์พิเศษ 1 แผ่นโดยไม่เสียสิทธิ์เปลี่ยนไทล์ปกติของรอบนี้';
      }
    } else if (eventId === 'erase_evidence') {
      if (room.board.scenes.length > 1) {
        room.modPending = { type: 'erase_evidence' };
        room.activeEventBanner.detail = 'นิติเวชต้องเลือกนำแผ่นไทล์สีส้มออกถาวร 1 แผ่น';
      } else {
        room.activeEventBanner.detail = 'เหลือไทล์สีส้มน้อยเกินไป ไม่สามารถนำออกเพิ่มได้';
      }
    } else if (eventId === 'unexpected_witness') {
      room.unexpectedWitness = { active: true, submissions: new Map() };
      room.activeEventBanner.detail =
        'ผู้เล่นทุกคน (ยกเว้นนิติเวช) เลือกการ์ดหลักฐานสีแดง 1 ใบเพื่อส่งให้ผู้เล่นทางซ้ายมือ (ฆาตกรห้ามส่งการ์ดเฉลย)';
    }
  }

  function executeUnexpectedWitnessSwap(room) {
    if (!room.unexpectedWitness) return;
    const nonMods = room.players.filter((p) => p.role !== 'forensic');
    const chosenMap = room.unexpectedWitness.submissions;
    const received = new Map();
    for (let i = 0; i < nonMods.length; i++) {
      const giver = nonMods[i];
      const receiver = nonMods[(i + 1) % nonMods.length];
      const cardId = chosenMap.get(giver.id);
      giver.clueCards = giver.clueCards.filter((id) => id !== cardId);
      received.set(receiver.id, cardId);
    }
    for (const p of nonMods) {
      const incoming = received.get(p.id);
      if (incoming) p.clueCards.push(incoming);
    }
    room.unexpectedWitness = null;
    emitRoomToast(room, 'พยานปากเอกเสร็จสิ้น! ทุกคนสลับการ์ดหลักฐานไปทางซ้ายมือแล้ว', 'gold');
    emitRoomSfx(room, 'card_swap');
    const nextScene = drawNextDeckCard(room, true);
    if (nextScene && room.phase === 'round_setup') {
      room.modPending = { type: 'swap_scene', drawnTileId: nextScene.id, remainingSwaps: 1, isSecret: false };
    }
  }

  // ============================================================
  // Socket.io Namespace (/cs-files)
  // ============================================================
  nsp.on('connection', (socket) => {
    function getCtx() {
      const meta = socketMeta.get(socket.id);
      if (!meta) return null;
      const room = rooms.get(meta.roomCode);
      if (!room) return null;
      const effectiveId = room.isDemo && meta.viewingAsId ? meta.viewingAsId : meta.playerId;
      const player = room.players.find((p) => p.id === effectiveId);
      if (!player) return null;
      return { meta, room, player, effectiveId };
    }

    function attachSocketToRoom(room, player) {
      player.socketId = socket.id;
      player.connected = true;
      socket.join(room.code);
      socketMeta.set(socket.id, { roomCode: room.code, playerId: player.id, viewingAsId: player.id });
    }

    socket.on('create_room', ({ name, playerId, roomCode } = {}, cb) => {
      try {
        const pid = playerId || makeUid('p');
        const room = createRoom(name, pid, false, roomCode);
        attachSocketToRoom(room, room.players[0]);
        cb?.({ ok: true, roomCode: room.code, playerId: pid });
        broadcastRoomState(room);
      } catch (err) {
        cb?.({ ok: false, error: err.message });
      }
    });

    // Seamless Hub integration: join if room exists, or create with that exact code if new
    socket.on('join_or_create_room', ({ roomCode, name, playerId } = {}, cb) => {
      try {
        const code = normalizeRoomCode(roomCode);
        const pid = playerId || makeUid('p');
        const cleanName = String(name || '').trim().slice(0, 20) || 'นักสืบ';
        let room = code ? rooms.get(code) : null;

        if (!room) {
          room = createRoom(cleanName, pid, false, code || null);
          attachSocketToRoom(room, room.players[0]);
          cb?.({ ok: true, roomCode: room.code, playerId: pid, created: true });
          broadcastRoomState(room);
          return;
        }

        let existing = room.players.find((p) => p.id === pid);
        if (existing) {
          if (cleanName && room.phase === 'lobby') existing.name = cleanName;
          attachSocketToRoom(room, existing);
        } else {
          if (room.phase !== 'lobby') {
            return cb?.({ ok: false, error: 'เกมเริ่มไปแล้ว ไม่สามารถเข้ากลางคันได้' });
          }
          if (room.players.length >= 12) {
            return cb?.({ ok: false, error: 'ห้องเต็มแล้ว (สูงสุด 12 คน)' });
          }
          existing = {
            id: pid,
            name: cleanName || `นักสืบ ${room.players.length + 1}`,
            socketId: socket.id,
            connected: true,
            isHost: room.players.length === 0,
            isBot: false,
            role: null,
            meansCards: [],
            clueCards: [],
            badgeStatus: 'ready',
            bonusGuesses: 0,
          };
          room.players.push(existing);
          attachSocketToRoom(room, existing);
        }
        cb?.({ ok: true, roomCode: room.code, playerId: pid, created: false });
        broadcastRoomState(room);
      } catch (err) {
        cb?.({ ok: false, error: err.message });
      }
    });

    socket.on('create_demo_room', ({ playerId } = {}, cb) => {
      try {
        const pid = playerId || makeUid('demo_mod');
        const room = createRoom('มอด · นักนิติเวช', pid, true);
        room.settings.enableAccomplice = true;
        room.settings.enableWitness = true;
        room.settings.enableEvents = true;
        room.settings.cardsPerPlayer = 4;
        room.settings.speechSeconds = 30;
        room.settings.modMode = 'host';

        const demoBots = [
          { id: 'demo_murderer', name: 'เมฆ (ฆาตกร)' },
          { id: 'demo_accomplice', name: 'พายุ (ผู้สมรู้ร่วมคิด)' },
          { id: 'demo_witness', name: 'ฝ้าย (พยาน)' },
          { id: 'demo_inv1', name: 'ต้น (นักสืบ 1)' },
          { id: 'demo_inv2', name: 'แพร (นักสืบ 2)' },
        ];
        for (const b of demoBots) {
          room.players.push({
            id: b.id,
            name: b.name,
            socketId: null,
            connected: true,
            isHost: false,
            isBot: true,
            role: null,
            meansCards: [],
            clueCards: [],
            badgeStatus: 'ready',
            bonusGuesses: 0,
          });
        }

        attachSocketToRoom(room, room.players[0]);
        startNewGame(room, true);
        socketMeta.get(socket.id).viewingAsId = room.murdererId;

        cb?.({ ok: true, roomCode: room.code, playerId: pid });
        broadcastRoomState(room);
        emitRoomToast(
          room,
          'เปิดห้องทดสอบ 6 คนแล้ว! ใช้แถบ POV Switcher ด้านบนเพื่อสลับมุมมองทุกบทบาทได้ทันที',
          'gold'
        );
      } catch (err) {
        cb?.({ ok: false, error: err.message });
      }
    });

    socket.on('demo_switch_pov', ({ targetPlayerId }, cb) => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
      const room = rooms.get(meta.roomCode);
      if (!room || !room.isDemo) return cb?.({ ok: false, error: 'ใช้ได้เฉพาะโหมดทดสอบเท่านั้น' });
      const target = room.players.find((p) => p.id === targetPlayerId);
      if (!target) return cb?.({ ok: false, error: 'ไม่พบผู้เล่นนี้' });
      meta.viewingAsId = target.id;
      socket.emit('game_state', buildStateForPlayer(room, target.id));
      cb?.({ ok: true });
    });

    socket.on('join_room', ({ roomCode, name, playerId } = {}, cb) => {
      try {
        const code = normalizeRoomCode(roomCode);
        const room = rooms.get(code);
        if (!room) {
          return cb?.({ ok: false, error: `ไม่พบห้องรหัส "${code}"` });
        }
        const pid = playerId || makeUid('p');
        let existing = room.players.find((p) => p.id === pid);

        if (existing) {
          if (name && name.trim() && room.phase === 'lobby') {
            existing.name = name.trim().slice(0, 20);
          }
          attachSocketToRoom(room, existing);
        } else {
          if (room.phase !== 'lobby') {
            return cb?.({ ok: false, error: 'เกมเริ่มไปแล้ว ไม่สามารถเข้ากลางคันได้' });
          }
          if (room.players.length >= 12) {
            return cb?.({ ok: false, error: 'ห้องเต็มแล้ว (สูงสุด 12 คน)' });
          }
          const cleanName = String(name || '').trim().slice(0, 20) || `นักสืบ ${room.players.length + 1}`;
          existing = {
            id: pid,
            name: cleanName,
            socketId: socket.id,
            connected: true,
            isHost: room.players.length === 0,
            isBot: false,
            role: null,
            meansCards: [],
            clueCards: [],
            badgeStatus: 'ready',
            bonusGuesses: 0,
          };
          room.players.push(existing);
          attachSocketToRoom(room, existing);
        }

        cb?.({ ok: true, roomCode: room.code, playerId: pid });
        broadcastRoomState(room);
      } catch (err) {
        cb?.({ ok: false, error: err.message });
      }
    });

    socket.on('update_settings', (patch, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
      const { room, player } = ctx;
      if (!player.isHost && !room.isDemo) return cb?.({ ok: false, error: 'เฉพาะ Host เท่านั้น' });
      if (room.phase !== 'lobby') return cb?.({ ok: false, error: 'เปลี่ยนตั้งค่าได้เฉพาะในห้องรอ' });

      Object.assign(room.settings, {
        cardsPerPlayer: patch.cardsPerPlayer ?? room.settings.cardsPerPlayer,
        enableAccomplice: patch.enableAccomplice ?? room.settings.enableAccomplice,
        enableWitness: patch.enableWitness ?? room.settings.enableWitness,
        enableEvents: patch.enableEvents ?? room.settings.enableEvents,
        speechSeconds: patch.speechSeconds ?? room.settings.speechSeconds,
        modMode: patch.modMode ?? room.settings.modMode,
      });
      normalizeSettings(room);
      broadcastRoomState(room);
      cb?.({ ok: true });
    });

    socket.on('kick_player', ({ targetPlayerId }, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false });
      const { room, player } = ctx;
      if (!player.isHost || room.phase !== 'lobby') return cb?.({ ok: false });
      if (targetPlayerId === player.id) return cb?.({ ok: false });
      const idx = room.players.findIndex((p) => p.id === targetPlayerId);
      if (idx === -1) return cb?.({ ok: false });
      const removed = room.players.splice(idx, 1)[0];
      if (removed.socketId) {
        const targetSock = nsp.sockets.get(removed.socketId);
        if (targetSock) {
          targetSock.leave(room.code);
          targetSock.emit('kicked', { message: 'คุณถูกนำออกจากห้องโดย Host' });
          socketMeta.delete(removed.socketId);
        }
      }
      normalizeSettings(room);
      broadcastRoomState(room);
      cb?.({ ok: true });
    });

    socket.on('start_game', (_payload, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
      const { room, player } = ctx;
      if (!player.isHost && !room.isDemo) return cb?.({ ok: false, error: 'เฉพาะ Host เท่านั้นที่เริ่มเกมได้' });
      try {
        startNewGame(room, room.isDemo && room.players.length === 6);
        emitRoomSfx(room, 'game_start');
        broadcastRoomState(room);
        cb?.({ ok: true });
      } catch (err) {
        cb?.({ ok: false, error: err.message });
      }
    });

    socket.on('crime_select_draft', ({ meansCardId, clueCardId }, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false });
      const { room, player } = ctx;
      if (room.phase !== 'crime' || player.role !== 'murderer') {
        return cb?.({ ok: false, error: 'เฉพาะฆาตกรเท่านั้นที่เลือกการ์ดได้ในเฟสนี้' });
      }
      if (meansCardId && !player.meansCards.includes(meansCardId)) {
        return cb?.({ ok: false, error: 'ต้องเลือกการ์ดอาวุธจากหน้าตัวเองเท่านั้น' });
      }
      if (clueCardId && !player.clueCards.includes(clueCardId)) {
        return cb?.({ ok: false, error: 'ต้องเลือกการ์ดหลักฐานจากหน้าตัวเองเท่านั้น' });
      }
      if (meansCardId !== undefined) room.draftSolution.meansCardId = meansCardId;
      if (clueCardId !== undefined) room.draftSolution.clueCardId = clueCardId;
      broadcastRoomState(room);
      cb?.({ ok: true });
    });

    socket.on('crime_confirm', ({ meansCardId, clueCardId }, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false });
      const { room, player } = ctx;
      if (room.phase !== 'crime' || player.role !== 'murderer') {
        return cb?.({ ok: false, error: 'เฉพาะฆาตกรเท่านั้นที่ยืนยันได้' });
      }
      const mId = meansCardId || room.draftSolution.meansCardId;
      const cId = clueCardId || room.draftSolution.clueCardId;
      if (!mId || !cId || !player.meansCards.includes(mId) || !player.clueCards.includes(cId)) {
        return cb?.({ ok: false, error: 'กรุณาเลือกการ์ดเครื่องมือสังหาร 1 ใบ และหลักฐาน 1 ใบจากหน้าตัวเอง' });
      }

      room.solution = { meansCardId: mId, clueCardId: cId };
      room.draftSolution = { meansCardId: mId, clueCardId: cId };
      room.phase = 'round_setup';
      room.round = 1;
      room.modPending = {
        type: 'choose_location',
        choices: MANIFEST.tiles.locations.map((l) => l.id),
      };

      emitRoomSfx(room, 'crime_locked');
      emitRoomToast(room, 'ฆาตกรลงมือแล้ว! นักนิติเวชกำลังเลือกสถานที่เกิดเหตุและปักหมุดคำใบ้', 'gold');
      broadcastRoomState(room);
      cb?.({ ok: true });
    });

    socket.on('mod_choose_location', ({ locationTileId }, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false });
      const { room, player } = ctx;
      if (player.role !== 'forensic') return cb?.({ ok: false, error: 'เฉพาะมอดเท่านั้น' });
      if (!room.modPending || room.modPending.type !== 'choose_location') {
        return cb?.({ ok: false, error: 'ไม่ได้อยู่ในขั้นตอนเลือกสถานที่เกิดเหตุ' });
      }
      if (!LOCATIONS_BY_ID.has(locationTileId)) {
        return cb?.({ ok: false, error: 'ไม่พบแผ่นสถานที่เกิดเหตุนี้' });
      }

      room.board.location = { uid: 'location', tileId: locationTileId, bulletSlot: null, locked: false };
      room.modPending = null;
      emitRoomSfx(room, 'tile_place');
      broadcastRoomState(room);
      cb?.({ ok: true });
    });

    socket.on('mod_place_bullet', ({ tileUid, slot }, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false });
      const { room, player } = ctx;
      if (player.role !== 'forensic') return cb?.({ ok: false, error: 'เฉพาะมอดเท่านั้น' });
      if (room.phase !== 'round_setup' && room.phase !== 'discussion') {
        return cb?.({ ok: false, error: 'ไม่สามารถวางหมุดในเฟสนี้ได้' });
      }
      const slotNum = Number(slot);
      if (!Number.isInteger(slotNum) || slotNum < 0 || slotNum > 5) {
        return cb?.({ ok: false, error: 'ตำแหน่งหมุดไม่ถูกต้อง' });
      }

      let tileObj = null;
      if (tileUid === 'cause') tileObj = room.board.cause;
      else if (tileUid === 'location') tileObj = room.board.location;
      else tileObj = room.board.scenes.find((s) => s.uid === tileUid);

      if (!tileObj || !tileObj.tileId) return cb?.({ ok: false, error: 'ไม่พบแผ่นไทล์เป้าหมาย' });
      if (tileObj.locked) return cb?.({ ok: false, error: 'หมุดนี้ถูกล็อกถาวรแล้ว ไม่สามารถย้ายได้!' });

      tileObj.bulletSlot = slotNum;
      tileObj.locked = true;
      emitRoomSfx(room, 'bullet_place');
      broadcastRoomState(room);
      cb?.({ ok: true });
    });

    socket.on('mod_start_discussion', (_payload, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false });
      const { room, player } = ctx;
      if (player.role !== 'forensic') return cb?.({ ok: false, error: 'เฉพาะมอดเท่านั้น' });
      if (room.phase !== 'round_setup') return cb?.({ ok: false, error: 'ไม่ได้อยู่ในช่วงจัดกระดาน' });

      const allLocked =
        room.board.cause?.locked &&
        room.board.location?.locked &&
        room.board.scenes.every((s) => s.locked);
      if (!allLocked || room.modPending || room.unexpectedWitness?.active) {
        return cb?.({ ok: false, error: 'กรุณาจัดการไทล์และวางหมุดให้ครบทุกแผ่นก่อนเริ่มแถลงการณ์' });
      }

      const nonModIds = room.players.filter((p) => p.role !== 'forensic').map((p) => p.id);
      room.phase = 'discussion';
      room.speech = {
        active: true,
        running: false,
        speakerOrder: nonModIds,
        speakerIndex: 0,
        remainingSeconds: room.settings.speechSeconds,
        totalSeconds: room.settings.speechSeconds,
        completedSpeakerIds: [],
      };
      emitRoomSfx(room, 'phase_change');
      emitRoomToast(room, `เริ่มแถลงการณ์รอบที่ ${room.round}!`, 'info');
      broadcastRoomState(room);
      cb?.({ ok: true });
    });

    socket.on('mod_speech_control', ({ action }, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false });
      const { room, player } = ctx;
      if (player.role !== 'forensic') return cb?.({ ok: false, error: 'เฉพาะมอดเท่านั้น' });
      if (room.phase !== 'discussion') return cb?.({ ok: false, error: 'ไม่ได้อยู่ในช่วงแถลงการณ์' });
      if (room.pendingAccusation) return cb?.({ ok: false, error: 'กรุณาตัดสินคำขอไขคดีก่อน' });

      if (action === 'start') {
        startSpeechTimer(room);
      } else if (action === 'pause') {
        stopSpeechTimer(room);
      } else if (action === 'reset') {
        stopSpeechTimer(room);
        room.speech.remainingSeconds = room.speech.totalSeconds;
      } else if (action === 'next') {
        stopSpeechTimer(room);
        const currId = room.speech.speakerOrder[room.speech.speakerIndex];
        if (currId && !room.speech.completedSpeakerIds.includes(currId)) {
          room.speech.completedSpeakerIds.push(currId);
        }
        if (room.speech.speakerIndex + 1 < room.speech.speakerOrder.length) {
          room.speech.speakerIndex += 1;
          room.speech.remainingSeconds = room.speech.totalSeconds;
          emitRoomSfx(room, 'next_speaker');
        } else {
          if (room.round >= 3 || room.countdownFinalRound) {
            finishGame(
              room,
              'murderers',
              `หมดเวลาแถลงการณ์รอบสุดท้าย (รอบที่ ${room.round}) แล้วไม่มีนักสืบไขคดีสำเร็จ ฆาตกรหลบหนีลอยนวล!`
            );
            return cb?.({ ok: true });
          }
          const prevRound = room.round;
          room.round += 1;
          room.phase = 'round_setup';
          room.speech.active = false;
          room.activeEventBanner = null;

          if (prevRound === 1 && room.settings.enableEvents) {
            const eventCards = MANIFEST.tiles.events.map((e) => ({ kind: 'event', id: e.id }));
            room.sceneDeck = shuffle([...room.sceneDeck, ...eventCards]);
            emitRoomToast(room, 'เข้าสู่รอบที่ 2! สับแผ่นเหตุการณ์พิเศษ (Event Tiles) ลงกองแล้ว', 'gold');
          } else {
            emitRoomToast(room, `เข้าสู่รอบที่ ${room.round}! นิติเวชจั่วไทล์ใหม่เพื่อเปลี่ยนบนกระดาน`, 'info');
          }
          emitRoomSfx(room, 'phase_change');
        }
      }

      broadcastRoomState(room);
      cb?.({ ok: true });
    });

    socket.on('mod_draw_tile', (_payload, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false });
      const { room, player } = ctx;
      if (player.role !== 'forensic') return cb?.({ ok: false, error: 'เฉพาะมอดเท่านั้น' });
      if (room.phase !== 'round_setup' || room.round < 2) {
        return cb?.({ ok: false, error: 'จั่วเปลี่ยนไทล์ได้เฉพาะรอบที่ 2 และ 3' });
      }
      if (room.modPending || room.unexpectedWitness?.active) {
        return cb?.({ ok: false, error: 'กรุณาจัดการไทล์ที่จั่วอยู่ให้เสร็จก่อน' });
      }
      const card = drawNextDeckCard(room, false);
      if (!card) return cb?.({ ok: false, error: 'ไทล์ในกองหมดแล้ว' });

      if (card.kind === 'event') {
        triggerEventTile(room, card.id);
      } else {
        room.modPending = { type: 'swap_scene', drawnTileId: card.id, remainingSwaps: 1, isSecret: false };
        emitRoomSfx(room, 'tile_place');
      }

      broadcastRoomState(room);
      cb?.({ ok: true });
    });

    socket.on('mod_swap_scene_tile', ({ targetSceneUid, chosenNewTileId }, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false });
      const { room, player } = ctx;
      if (player.role !== 'forensic') return cb?.({ ok: false, error: 'เฉพาะมอดเท่านั้น' });
      if (!room.modPending) return cb?.({ ok: false, error: 'ไม่มีไทล์ที่รอเปลี่ยน' });

      if (targetSceneUid === 'cause' || targetSceneUid === 'location') {
        return cb?.({ ok: false, error: 'ห้ามเปลี่ยนแผ่นสาเหตุการตาย (ม่วง) และสถานที่เกิดเหตุ (เขียว)!' });
      }

      const idx = room.board.scenes.findIndex((s) => s.uid === targetSceneUid);
      if (idx === -1) return cb?.({ ok: false, error: 'ไม่พบแผ่นจุดเกิดเหตุสีส้มที่เลือก' });

      if (room.modPending.type === 'erase_evidence') {
        room.board.scenes.splice(idx, 1);
        room.modPending = null;
        emitRoomSfx(room, 'tile_place');
        emitRoomToast(room, 'ทำลายหลักฐาน! นำแผ่นจุดเกิดเหตุสีส้มออก 1 แผ่นแล้ว', 'danger');
        broadcastRoomState(room);
        return cb?.({ ok: true });
      }

      let newTileId = null;
      if (room.modPending.type === 'useful_clue') {
        if (!chosenNewTileId || !room.modPending.choices.includes(chosenNewTileId)) {
          return cb?.({ ok: false, error: 'กรุณาเลือกไทล์ใหม่ 1 แผ่นจาก 5 แผ่นที่จั่วได้' });
        }
        newTileId = chosenNewTileId;
        const leftovers = room.modPending.choices
          .filter((id) => id !== newTileId)
          .map((id) => ({ kind: 'scene', id }));
        room.sceneDeck = shuffle([...room.sceneDeck, ...leftovers]);
        room.modPending = null;
      } else if (room.modPending.type === 'swap_scene') {
        newTileId = room.modPending.drawnTileId;
        const rem = (room.modPending.remainingSwaps || 1) - 1;
        const grantExtra = Boolean(room.modPending.grantExtraRoundDraw);
        if (rem > 0) {
          const nextCard = drawNextDeckCard(room, true);
          room.modPending = nextCard
            ? { type: 'swap_scene', drawnTileId: nextCard.id, remainingSwaps: rem, isSecret: false }
            : null;
        } else if (grantExtra) {
          room.modPending = null;
          emitRoomToast(room, 'การสืบสวนลับสำเร็จ! นิติเวชสามารถจั่วไทล์ปกติของรอบนี้ต่อได้', 'gold');
        } else {
          room.modPending = null;
        }
      } else {
        return cb?.({ ok: false, error: 'สถานะการเปลี่ยนไทล์ไม่ถูกต้อง' });
      }

      room.board.scenes[idx] = { uid: makeUid('sc'), tileId: newTileId, bulletSlot: null, locked: false };
      emitRoomSfx(room, 'tile_place');
      broadcastRoomState(room);
      cb?.({ ok: true });
    });

    socket.on('unexpected_witness_pick', ({ clueCardId }, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false });
      const { room, player } = ctx;
      if (!room.unexpectedWitness || !room.unexpectedWitness.active) {
        return cb?.({ ok: false, error: 'ไม่ได้อยู่ในเหตุการณ์พยานปากเอก' });
      }
      if (player.role === 'forensic') return cb?.({ ok: false, error: 'นิติเวชไม่ต้องส่งการ์ด' });
      if (!player.clueCards.includes(clueCardId)) {
        return cb?.({ ok: false, error: 'ต้องเลือกการ์ดหลักฐานสีแดงจากหน้าตัวเองเท่านั้น' });
      }
      if (player.role === 'murderer' && room.solution && clueCardId === room.solution.clueCardId) {
        return cb?.({ ok: false, error: 'กติกาห้ามฆาตกรส่งการ์ดหลักฐานเฉลยของตัวเองออก!' });
      }

      room.unexpectedWitness.submissions.set(player.id, clueCardId);
      const nonModCount = room.players.filter((p) => p.role !== 'forensic').length;
      if (room.unexpectedWitness.submissions.size >= nonModCount) {
        executeUnexpectedWitnessSwap(room);
      }
      broadcastRoomState(room);
      cb?.({ ok: true });
    });

    socket.on('demo_autofill_witness_event', (_payload, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false });
      const { room } = ctx;
      if (!room.isDemo || !room.unexpectedWitness?.active) return cb?.({ ok: false });
      for (const p of room.players) {
        if (p.role === 'forensic') continue;
        if (room.unexpectedWitness.submissions.has(p.id)) continue;
        const valid = p.clueCards.filter(
          (cid) => !(p.role === 'murderer' && room.solution && cid === room.solution.clueCardId)
        );
        if (valid.length > 0) room.unexpectedWitness.submissions.set(p.id, valid[0]);
      }
      executeUnexpectedWitnessSwap(room);
      broadcastRoomState(room);
      cb?.({ ok: true });
    });

    socket.on('submit_accusation', ({ targetPlayerId, meansCardId, clueCardId }, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false });
      const { room, player } = ctx;
      if (room.phase !== 'round_setup' && room.phase !== 'discussion') {
        return cb?.({ ok: false, error: 'ขอไขคดีได้เฉพาะในรอบที่ 1–3 เท่านั้น' });
      }
      if (player.role === 'forensic') return cb?.({ ok: false, error: 'นักนิติเวชไม่สามารถขอไขคดีได้' });
      if (player.badgeStatus !== 'ready' && player.bonusGuesses <= 0) {
        return cb?.({ ok: false, error: 'คุณใช้สิทธิ์ตราตำรวจไปแล้ว!' });
      }
      if (room.pendingAccusation) {
        return cb?.({ ok: false, error: 'กำลังมีผู้เล่นอื่นขอไขคดีอยู่ กรุณารอสักครู่' });
      }
      if (room.unexpectedWitness?.active) {
        return cb?.({ ok: false, error: 'กรุณาส่งการ์ดเหตุการณ์พยานปากเอกให้เสร็จก่อน' });
      }
      const target = room.players.find((p) => p.id === targetPlayerId && p.role !== 'forensic');
      if (!target) return cb?.({ ok: false, error: 'ไม่พบผู้ต้องสงสัยที่เลือก' });
      if (!target.meansCards.includes(meansCardId) || !target.clueCards.includes(clueCardId)) {
        return cb?.({ ok: false, error: 'ต้องเลือกการ์ดอาวุธ 1 ใบ และหลักฐาน 1 ใบจากผู้ต้องสงสัยคนเดียวกัน' });
      }

      stopSpeechTimer(room);
      room.pendingAccusation = {
        accuserId: player.id,
        targetPlayerId: target.id,
        meansCardId,
        clueCardId,
      };
      emitRoomSfx(room, 'accusation_alarm');
      emitRoomToast(room, `🚨 ${player.name} กดขอไขคดี! กำลังรอนักนิติเวชประกาศผล...`, 'danger');
      broadcastRoomState(room);
      cb?.({ ok: true });
    });

    socket.on('mod_verdict', ({ verdict }, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false });
      const { room, player } = ctx;
      if (player.role !== 'forensic') return cb?.({ ok: false, error: 'เฉพาะมอดเท่านั้น' });
      if (!room.pendingAccusation || !room.solution) {
        return cb?.({ ok: false, error: 'ไม่มีคำขอไขคดีที่รอตัดสิน' });
      }

      const acc = room.pendingAccusation;
      const isActuallyCorrect =
        acc.targetPlayerId === room.murdererId &&
        acc.meansCardId === room.solution.meansCardId &&
        acc.clueCardId === room.solution.clueCardId;

      if ((verdict === 'correct') !== isActuallyCorrect) {
        return cb?.({ ok: false, error: 'คำประกาศไม่ตรงกับเฉลยจริง กรุณากดปุ่มที่ถูกต้อง' });
      }

      const accuser = room.players.find((p) => p.id === acc.accuserId);
      const target = room.players.find((p) => p.id === acc.targetPlayerId);

      room.accusationLog.unshift({
        round: room.round,
        accuserId: acc.accuserId,
        accuserName: accuser?.name || '?',
        targetPlayerId: acc.targetPlayerId,
        targetName: target?.name || '?',
        meansCardId: acc.meansCardId,
        clueCardId: acc.clueCardId,
        result: isActuallyCorrect ? 'correct' : 'wrong',
        timestamp: Date.now(),
      });
      room.pendingAccusation = null;

      if (isActuallyCorrect) {
        room.lastWinnerId = acc.accuserId;
        emitRoomSfx(room, 'verdict_correct');
        if (room.settings.enableWitness && room.witnessId) {
          room.phase = 'witness_reversal';
          emitRoomToast(
            room,
            `✅ ใช่! ${accuser?.name} ไขคดีสำเร็จ! เข้าสู่เฟสพลิกเกม — ฆาตกรมีสิทธิ์ชี้ตัวพยาน 1 คน!`,
            'gold'
          );
          broadcastRoomState(room);
        } else {
          finishGame(
            room,
            'investigators',
            `${accuser?.name} ไขคดีปริศนาได้สำเร็จ! จับกุมฆาตกรพร้อมอาวุธและหลักฐานมัดตัวครบถ้วน`
          );
        }
      } else {
        if (accuser) {
          if (accuser.bonusGuesses > 0) accuser.bonusGuesses -= 1;
          else accuser.badgeStatus = 'used';
        }
        emitRoomSfx(room, 'verdict_wrong');
        emitRoomToast(room, `❌ ไม่ใช่! คำทายของ ${accuser?.name} ไม่ถูกต้อง`, 'danger');
        if (checkAllGoodBadgesExhausted(room)) {
          finishGame(
            room,
            'murderers',
            'ฝั่งนักสืบใช้ตราตำรวจหมดทุกคนแล้วโดยยังไขคดีไม่สำเร็จ ฝั่งฆาตกรชนะทันที!'
          );
        } else {
          broadcastRoomState(room);
        }
      }
      cb?.({ ok: true });
    });

    socket.on('murderer_shoot_witness', ({ targetPlayerId }, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false });
      const { room, player } = ctx;
      if (room.phase !== 'witness_reversal') return cb?.({ ok: false, error: 'ไม่ได้อยู่ในเฟสพลิกเกม' });
      if (player.role !== 'murderer') return cb?.({ ok: false, error: 'เฉพาะฆาตกรเท่านั้นที่เลือกชี้ตัวพยานได้' });

      const target = room.players.find(
        (p) =>
          p.id === targetPlayerId &&
          p.role !== 'forensic' &&
          p.role !== 'murderer' &&
          p.role !== 'accomplice'
      );
      if (!target) return cb?.({ ok: false, error: 'เลือกเป้าหมายไม่ถูกต้อง (ต้องเลือกผู้เล่นฝั่งนักสืบ)' });

      room.witnessShotTargetId = target.id;
      if (target.id === room.witnessId) {
        finishGame(
          room,
          'murderers',
          `ฆาตกรชี้ตัวพยาน (${target.name}) ได้อย่างแม่นยำ! ปิดปากพยานสำเร็จ ฝั่งฆาตกรพลิกกลับมาชนะ!`
        );
      } else {
        const realWitness = room.players.find((p) => p.id === room.witnessId);
        finishGame(
          room,
          'investigators',
          `ฆาตกรชี้ตัวผิด (${target.name} ไม่ใช่พยาน · พยานตัวจริงคือ ${realWitness?.name || '?'}) ฝั่งนักสืบชนะ!`
        );
      }
      cb?.({ ok: true });
    });

    socket.on('play_again', ({ immediate = false } = {}, cb) => {
      const ctx = getCtx();
      if (!ctx) return cb?.({ ok: false });
      const { room, player } = ctx;
      if (!player.isHost && !room.isDemo) return cb?.({ ok: false, error: 'เฉพาะ Host เท่านั้นที่เริ่มตาใหม่ได้' });
      stopSpeechTimer(room);
      if (immediate || room.isDemo) {
        try {
          startNewGame(room, room.isDemo && room.players.length === 6);
          if (room.isDemo) {
            const meta = socketMeta.get(socket.id);
            if (meta) meta.viewingAsId = room.murdererId;
          }
          emitRoomSfx(room, 'game_start');
          broadcastRoomState(room);
          cb?.({ ok: true });
        } catch (err) {
          cb?.({ ok: false, error: err.message });
        }
      } else {
        room.phase = 'lobby';
        room.round = 0;
        room.winner = null;
        room.winReason = '';
        room.pendingAccusation = null;
        room.solution = null;
        room.modPending = null;
        room.activeEventBanner = null;
        room.players.forEach((p) => {
          p.role = null;
          p.meansCards = [];
          p.clueCards = [];
          p.badgeStatus = 'ready';
          p.bonusGuesses = 0;
        });
        broadcastRoomState(room);
        cb?.({ ok: true });
      }
    });

    socket.on('leave_room', (_payload, cb) => {
      const meta = socketMeta.get(socket.id);
      if (meta) {
        const room = rooms.get(meta.roomCode);
        if (room) {
          if (room.phase === 'lobby' && !room.isDemo) {
            room.players = room.players.filter((p) => p.id !== meta.playerId);
            if (room.players.length === 0) {
              stopSpeechTimer(room);
              rooms.delete(room.code);
            } else {
              if (!room.players.some((p) => p.isHost)) room.players[0].isHost = true;
              normalizeSettings(room);
              broadcastRoomState(room);
            }
          } else if (room.isDemo) {
            stopSpeechTimer(room);
            rooms.delete(room.code);
          } else {
            const p = room.players.find((pl) => pl.id === meta.playerId);
            if (p) p.connected = false;
            broadcastRoomState(room);
          }
        }
        socket.leave(meta.roomCode);
        socketMeta.delete(socket.id);
      }
      cb?.({ ok: true });
    });

    socket.on('disconnect', () => {
      const meta = socketMeta.get(socket.id);
      if (!meta) return;
      socketMeta.delete(socket.id);
      const room = rooms.get(meta.roomCode);
      if (!room) return;
      const p = room.players.find((pl) => pl.id === meta.playerId);
      if (p && p.socketId === socket.id) {
        p.connected = false;
        p.socketId = null;
        broadcastRoomState(room);
      }
    });
  });

  // Periodic cleanup of stale rooms
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - 4 * 60 * 60 * 1000;
    for (const [code, room] of rooms.entries()) {
      const anyConnected = room.players.some((p) => !p.isBot && p.connected);
      if (room.lastActivity < cutoff || (!anyConnected && Date.now() - room.lastActivity > 30 * 60 * 1000)) {
        stopSpeechTimer(room);
        rooms.delete(code);
      }
    }
  }, 5 * 60 * 1000);
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

  // ============================================================
  // Express Router mounted at /games/cs-files
  // ============================================================
  const router = express.Router();

  router.get('/api/health', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      game: 'cs-files',
      activeRooms: rooms.size,
      assets: {
        roles: Object.keys(MANIFEST.roles).length,
        means: MANIFEST.means.length,
        clues: MANIFEST.clues.length,
        scenes: MANIFEST.tiles.scenes.length,
        locations: MANIFEST.tiles.locations.length,
        events: MANIFEST.tiles.events.length,
      },
    });
  });

  router.get('/api/manifest', (_req, res) => {
    res.json(MANIFEST);
  });

  router.use('/assets', express.static(path.join(PUBLIC_DIR, 'assets'), { maxAge: '7d', immutable: true }));

  router.get('/room/:code', (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  router.use(
    express.static(PUBLIC_DIR, {
      setHeaders: (res, filePath) => {
        if (!/\.(jpg|jpeg|png|webp|svg|ico)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    })
  );

  function listHubRooms() {
    const list = [];
    for (const room of rooms.values()) {
      if (room.isDemo) continue;
      const connectedCount = room.players.filter((p) => p.connected).length;
      if (connectedCount === 0 && room.phase === 'lobby') continue;
      list.push({
        roomId: room.code,
        gameId: 'cs-files',
        gameTitle: 'CS-Files',
        status: room.phase === 'lobby' ? 'lobby' : 'playing',
        connectedCount: room.players.length,
        maxPlayers: 12,
        route: `${basePath}/?room=${encodeURIComponent(room.code)}`,
      });
    }
    return list;
  }

  function closeRoom(rawCode, reason = 'ห้องนี้ถูกปิดจากหน้า Board Game Hub แล้ว') {
    const code = normalizeRoomCode(rawCode);
    const room = rooms.get(code);
    if (!room) return false;
    stopSpeechTimer(room);
    for (const [sid, meta] of [...socketMeta.entries()]) {
      if (meta.roomCode !== code) continue;
      const sock = nsp.sockets.get(sid);
      if (sock) {
        sock.emit('kicked', { message: reason });
        sock.leave(code);
      }
      socketMeta.delete(sid);
    }
    rooms.delete(code);
    return true;
  }

  return {
    router,
    rooms,
    listHubRooms,
    closeRoom,
    getActiveRoomCount: () => {
      let count = 0;
      for (const r of rooms.values()) {
        if (!r.isDemo) count++;
      }
      return count;
    },
  };
}

module.exports = { createCsFilesModule };
