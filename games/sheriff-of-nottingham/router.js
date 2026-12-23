'use strict';

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const {
  MASTER_DATA,
  PLAYER_COLORS,
  GameRuleError,
  createPlayerObj,
  createRoom,
  updateSettings,
  startGame,
  submitMarket2ndEd,
  setAsideMarket1stEd,
  drawMarket1stEd,
  placeMarket1stEd,
  loadBag,
  declareBag,
  claimBlackMarket,
  submitBribeOffer,
  cancelBribeOffer,
  resolveBagPass,
  resolveBagInspect,
  flipInspectionCard,
  finishInspectionReveal,
  castDeputyVote,
  submitDebtCards,
  submitBootyProposal,
  resolveBootyTimeout,
  resolveInspectionTimeout,
} = require('./server/gameEngine');
const { serializeStateForPlayer } = require('./server/stateSerializer');
const { runSingleActionForPlayer } = require('./server/botAI');

const PUBLIC_DIR = path.join(__dirname, 'public');
const ASSETS_DIR = path.join(PUBLIC_DIR, 'assets');

const BOT_NAMES = ['พ่อค้าโรบิน', 'เลดี้แมเรียน', 'ลิตเติลจอห์น', 'บาทหลวงทัก', 'วิล สการ์เล็ต', 'อัลลัน เอ เดล'];

function makeId(prefix = 'p') {
  return `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
}

function makeToken() {
  return crypto.randomUUID();
}

function normalizeRoomCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}

function sanitizeName(raw) {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 20);
}

function createSheriffModule(options = {}) {
  const basePath = (options.basePath || '/games/sheriff-of-nottingham').replace(/\/+$/, '');
  const ioServer = options.io;
  const nsp = ioServer.of('/sheriff-of-nottingham');

  const rooms = new Map();
  const socketMeta = new Map(); // socket.id -> { roomCode, playerId, viewingAsId }
  const botTimers = new Map(); // roomCode -> timeoutId

  function generateRoomCode() {
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[crypto.randomInt(0, chars.length)];
    }
    return rooms.has(code) ? generateRoomCode() : code;
  }

  function touchRoom(room) {
    room.lastActivity = Date.now();
  }

  function getAvailableColors(room) {
    const taken = new Set(room.players.map((p) => p.color));
    return PLAYER_COLORS.filter((c) => !taken.has(c));
  }

  function buildRoomPreview(code) {
    const cleanCode = normalizeRoomCode(code);
    const room = cleanCode ? rooms.get(cleanCode) : null;
    if (!room) {
      return {
        exists: false,
        roomCode: cleanCode,
        phase: null,
        playerCount: 0,
        maxPlayers: 6,
        players: [],
        takenColors: [],
        availableColors: [...PLAYER_COLORS],
      };
    }
    const takenColors = room.players.map((p) => p.color);
    return {
      exists: true,
      roomCode: room.code,
      phase: room.phase,
      playerCount: room.players.length,
      maxPlayers: 6,
      players: room.players.map((p) => ({
        name: p.name,
        color: p.color,
        isHost: p.isHost,
        isBot: p.isBot,
        connected: p.connected,
      })),
      takenColors,
      availableColors: PLAYER_COLORS.filter((c) => !takenColors.includes(c)),
    };
  }

  function cancelBotTimer(code) {
    const t = botTimers.get(code);
    if (t) {
      clearTimeout(t);
      botTimers.delete(code);
    }
  }

  function scheduleBots(room) {
    cancelBotTimer(room.code);
    if (room.phase === 'LOBBY' || room.phase === 'GAME_OVER_SCORING') return;
    if (room._botsPaused) return;
    const hasBots = room.players.some((p) => p.isBot);
    if (!hasBots) return;

    const timer = setTimeout(() => {
      botTimers.delete(room.code);
      const current = rooms.get(room.code);
      if (!current || current.phase === 'LOBBY' || current.phase === 'GAME_OVER_SCORING' || current._botsPaused) {
        return;
      }

      // Let bots act one step at a time so humans can see animations and react!
      let acted = false;
      for (const p of current.players) {
        if (!p.isBot) continue;
        try {
          if (runSingleActionForPlayer(current, p.id, { interactiveReveal: true })) {
            acted = true;
            break;
          }
        } catch (err) {
          console.error('Sheriff bot action error:', err);
        }
      }
      if (acted) {
        broadcastRoomState(current);
      }
    }, 750);
    if (typeof timer.unref === 'function') timer.unref();
    botTimers.set(room.code, timer);
  }

  function getEffectivePlayerId(meta, room) {
    if (room.settings.sandboxMode && meta.viewingAsId && room.players.some((p) => p.id === meta.viewingAsId)) {
      const realPlayer = room.players.find((p) => p.id === meta.playerId);
      if (realPlayer && realPlayer.isHost) {
        return meta.viewingAsId;
      }
    }
    return meta.playerId;
  }

  function broadcastRoomState(room) {
    touchRoom(room);
    for (const [sid, meta] of socketMeta.entries()) {
      if (meta.roomCode !== room.code) continue;
      const sock = nsp.sockets.get(sid);
      if (!sock) continue;
      const effectiveId = getEffectivePlayerId(meta, room);
      const payload = serializeStateForPlayer(room, effectiveId);
      payload.realPlayerId = meta.playerId;
      payload.botsPaused = Boolean(room._botsPaused);
      sock.emit('game:state', payload);
    }
    scheduleBots(room);
  }

  function closeRoom(room, reason = 'โฮสต์ได้ปิดห้องนี้แล้ว') {
    cancelBotTimer(room.code);
    const code = room.code;
    for (const [sid, meta] of [...socketMeta.entries()]) {
      if (meta.roomCode !== code) continue;
      const sock = nsp.sockets.get(sid);
      if (sock) {
        sock.emit('room:closed', { roomCode: code, message: reason });
        sock.leave(code);
      }
      socketMeta.delete(sid);
    }
    rooms.delete(code);
  }

  function detachSocketFromPreviousRoom(socket) {
    const prev = socketMeta.get(socket.id);
    if (!prev) return;
    socket.leave(prev.roomCode);
    socketMeta.delete(socket.id);
    const prevRoom = rooms.get(prev.roomCode);
    if (prevRoom) {
      const p = prevRoom.players.find((pl) => pl.id === prev.playerId);
      if (p && p.socketId === socket.id) {
        p.connected = false;
        p.socketId = null;
        broadcastRoomState(prevRoom);
      }
    }
  }

  function attachSocket(socket, room, player) {
    if (player.socketId && player.socketId !== socket.id) {
      const oldSock = nsp.sockets.get(player.socketId);
      if (oldSock) oldSock.leave(room.code);
      socketMeta.delete(player.socketId);
    }
    player.socketId = socket.id;
    player.connected = true;
    socket.join(room.code);
    socketMeta.set(socket.id, { roomCode: room.code, playerId: player.id, viewingAsId: null });
  }

  function formatError(err) {
    if (err instanceof GameRuleError) {
      return { ok: false, code: err.code, error: err.message };
    }
    return { ok: false, code: 'ERROR', error: err?.message || 'เกิดข้อผิดพลาด' };
  }

  nsp.on('connection', (socket) => {
    function getCtx() {
      const meta = socketMeta.get(socket.id);
      if (!meta) return null;
      const room = rooms.get(meta.roomCode);
      if (!room) return null;
      const realPlayer = room.players.find((p) => p.id === meta.playerId);
      if (!realPlayer) return null;
      const effectiveId = getEffectivePlayerId(meta, room);
      const activePlayer = room.players.find((p) => p.id === effectiveId) || realPlayer;
      return { meta, room, realPlayer, player: activePlayer };
    }

    socket.on('room:info', ({ roomCode } = {}, cb) => {
      cb?.({ ok: true, ...buildRoomPreview(roomCode) });
    });

    socket.on('room:create', ({ name, color, roomCode, settings } = {}, cb) => {
      try {
        const cleanName = sanitizeName(name);
        if (!cleanName) {
          return cb?.({ ok: false, code: 'NAME_REQUIRED', error: 'กรุณากรอกชื่อเล่นก่อนสร้างห้อง' });
        }
        const preferred = normalizeRoomCode(roomCode);
        if (preferred && rooms.has(preferred)) {
          return cb?.({ ok: false, code: 'ROOM_EXISTS', error: `ห้องรหัส ${preferred} มีอยู่แล้ว` });
        }

        detachSocketFromPreviousRoom(socket);

        const code = preferred || generateRoomCode();
        const chosenColor = PLAYER_COLORS.includes(color) ? color : PLAYER_COLORS[0];
        const hostId = makeId('p');
        const hostToken = makeToken();

        const room = createRoom({
          code,
          hostPlayer: {
            id: hostId,
            token: hostToken,
            name: cleanName,
            color: chosenColor,
            socketId: socket.id,
          },
          settings: settings || {},
        });
        room._botsPaused = false;

        rooms.set(code, room);
        attachSocket(socket, room, room.players[0]);

        const state = serializeStateForPlayer(room, hostId);
        state.realPlayerId = hostId;
        state.botsPaused = false;
        cb?.({ ok: true, roomCode: code, playerId: hostId, playerToken: hostToken, state });
        broadcastRoomState(room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('room:join', ({ roomCode, name, color } = {}, cb) => {
      try {
        const code = normalizeRoomCode(roomCode);
        const room = rooms.get(code);
        if (!room) {
          return cb?.({ ok: false, code: 'ROOM_NOT_FOUND', error: `ไม่พบห้องรหัส "${code}"` });
        }
        const cleanName = sanitizeName(name);
        if (!cleanName) {
          return cb?.({ ok: false, code: 'NAME_REQUIRED', error: 'กรุณากรอกชื่อเล่นก่อนเข้าร่วมห้อง' });
        }
        if (room.phase !== 'LOBBY') {
          return cb?.({ ok: false, code: 'GAME_ALREADY_STARTED', error: 'เกมเริ่มไปแล้ว ไม่สามารถเข้ากลางคันได้' });
        }
        if (room.players.length >= 6) {
          return cb?.({ ok: false, code: 'ROOM_FULL', error: 'ห้องเต็มแล้ว (สูงสุด 6 คน)' });
        }

        const available = getAvailableColors(room);
        let chosenColor = available[0];
        if (color) {
          if (!PLAYER_COLORS.includes(color)) {
            return cb?.({ ok: false, code: 'INVALID_COLOR', error: 'สีถุงสินค้าไม่ถูกต้อง' });
          }
          if (!available.includes(color)) {
            return cb?.({ ok: false, code: 'COLOR_TAKEN', error: 'สีนี้มีคนเลือกแล้ว กรุณาเลือกสีอื่น' });
          }
          chosenColor = color;
        }

        detachSocketFromPreviousRoom(socket);

        const playerId = makeId('p');
        const playerToken = makeToken();
        const newPlayer = createPlayerObj({
          id: playerId,
          token: playerToken,
          name: cleanName,
          color: chosenColor,
          seatIndex: room.players.length,
          isHost: room.players.length === 0,
          isBot: false,
          socketId: socket.id,
        });

        room.players.push(newPlayer);
        room.version += 1;
        attachSocket(socket, room, newPlayer);

        const state = serializeStateForPlayer(room, playerId);
        state.realPlayerId = playerId;
        state.botsPaused = Boolean(room._botsPaused);
        cb?.({ ok: true, roomCode: room.code, playerId, playerToken, state });
        broadcastRoomState(room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('room:reconnect', ({ roomCode, playerToken } = {}, cb) => {
      try {
        const code = normalizeRoomCode(roomCode);
        const room = rooms.get(code);
        if (!room) {
          return cb?.({ ok: false, code: 'ROOM_NOT_FOUND', error: 'ห้องนี้ถูกปิดไปแล้วหรือไม่พบห้อง' });
        }
        const player = room.players.find((p) => !p.isBot && p.token && p.token === playerToken);
        if (!player) {
          return cb?.({ ok: false, code: 'SESSION_NOT_FOUND', error: 'ไม่พบสิทธิ์ผู้เล่นเดิมในห้องนี้' });
        }

        detachSocketFromPreviousRoom(socket);
        attachSocket(socket, room, player);
        room.version += 1;

        const state = serializeStateForPlayer(room, player.id);
        state.realPlayerId = player.id;
        state.botsPaused = Boolean(room._botsPaused);
        cb?.({ ok: true, roomCode: room.code, playerId: player.id, playerToken: player.token, state });
        broadcastRoomState(room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('room:select_color', ({ color } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        const { room, realPlayer } = ctx;
        if (room.phase !== 'LOBBY') return cb?.({ ok: false, error: 'เปลี่ยนสีได้เฉพาะในห้องรอเท่านั้น' });
        if (!PLAYER_COLORS.includes(color)) return cb?.({ ok: false, error: 'สีไม่ถูกต้อง' });
        if (room.players.some((p) => p.id !== realPlayer.id && p.color === color)) {
          return cb?.({ ok: false, error: 'สีนี้มีคนเลือกแล้ว' });
        }
        realPlayer.color = color;
        room.version += 1;
        cb?.({ ok: true });
        broadcastRoomState(room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('room:ready', ({ ready } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        const { room, realPlayer } = ctx;
        if (room.phase !== 'LOBBY') return cb?.({ ok: false, error: 'เกมเริ่มไปแล้ว' });
        realPlayer.ready = typeof ready === 'boolean' ? ready : !realPlayer.ready;
        room.version += 1;
        cb?.({ ok: true, ready: realPlayer.ready });
        broadcastRoomState(room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('room:update_settings', (patch = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        updateSettings(ctx.room, ctx.realPlayer.id, patch);
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('room:add_bot', ({ name } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        const { room, realPlayer } = ctx;
        if (!realPlayer.isHost) return cb?.({ ok: false, error: 'เฉพาะโฮสต์เท่านั้นที่เพิ่มบอททดสอบได้' });
        if (room.phase !== 'LOBBY') return cb?.({ ok: false, error: 'เพิ่มบอทได้เฉพาะในหน้าห้องรอเท่านั้น' });
        if (room.players.length >= 6) return cb?.({ ok: false, error: 'ห้องเต็มแล้ว (สูงสุด 6 คน)' });

        const available = getAvailableColors(room);
        const existingNames = new Set(room.players.map((p) => p.name));
        const nextUnused = BOT_NAMES.find((n) => !existingNames.has(`🤖 ${n}`));
        const defaultName = nextUnused ? `🤖 ${nextUnused}` : `🤖 บอท ${room.players.length + 1}`;
        const botName = sanitizeName(name) || defaultName;

        const bot = createPlayerObj({
          id: makeId('bot'),
          token: makeToken(),
          name: botName,
          color: available[0],
          seatIndex: room.players.length,
          isHost: false,
          isBot: true,
        });
        room.players.push(bot);
        room.version += 1;
        cb?.({ ok: true, botId: bot.id });
        broadcastRoomState(room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('room:remove_player', ({ targetPlayerId } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        const { room, realPlayer } = ctx;
        if (!realPlayer.isHost) return cb?.({ ok: false, error: 'เฉพาะโฮสต์เท่านั้นที่นำผู้เล่นออกได้' });
        if (room.phase !== 'LOBBY') return cb?.({ ok: false, error: 'นำผู้เล่นออกได้เฉพาะก่อนเริ่มเกมเท่านั้น' });
        if (targetPlayerId === realPlayer.id) return cb?.({ ok: false, error: 'ไม่สามารถลบตัวเองได้' });
        const idx = room.players.findIndex((p) => p.id === targetPlayerId);
        if (idx === -1) return cb?.({ ok: false, error: 'ไม่พบผู้เล่นที่ต้องการนำออก' });

        const [removed] = room.players.splice(idx, 1);
        if (removed.socketId) {
          const targetSock = nsp.sockets.get(removed.socketId);
          if (targetSock) {
            targetSock.emit('room:kicked', { roomCode: room.code, message: 'คุณถูกเชิญออกจากห้องโดยโฮสต์' });
            targetSock.leave(room.code);
          }
          socketMeta.delete(removed.socketId);
        }
        room.players.forEach((p, i) => {
          p.seatIndex = i;
        });
        room.version += 1;
        cb?.({ ok: true });
        broadcastRoomState(room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('room:start', (_payload, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        const { room, realPlayer } = ctx;
        if (!realPlayer.isHost) return cb?.({ ok: false, error: 'เฉพาะโฮสต์เท่านั้นที่เริ่มเกมได้' });
        if (room.phase !== 'LOBBY') return cb?.({ ok: false, error: 'เกมกำลังดำเนินอยู่แล้ว' });
        if (room.players.length < 3 || room.players.length > 6) {
          return cb?.({ ok: false, error: 'ต้องมีผู้เล่น 3–6 คนเพื่อเริ่มเกม' });
        }
        const allReady = room.players.every((p) => p.isHost || p.isBot || p.ready);
        if (!allReady) {
          return cb?.({ ok: false, error: 'รอให้เพื่อนทุกคนกด "พร้อม" ก่อนเริ่มเกม' });
        }
        room._botsPaused = false;
        startGame(room);
        cb?.({ ok: true });
        broadcastRoomState(room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('room:rematch', ({ returnToLobby = false } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        const { room, realPlayer } = ctx;
        if (!realPlayer.isHost) return cb?.({ ok: false, error: 'เฉพาะโฮสต์เท่านั้นที่เริ่มเกมใหม่ได้' });
        if (room.phase !== 'GAME_OVER_SCORING') return cb?.({ ok: false, error: 'เกมยังไม่จบ' });

        if (returnToLobby) {
          cancelBotTimer(room.code);
          room.phase = 'LOBBY';
          room.round = 0;
          room.finalScoring = null;
          room.lastInspectionReveal = null;
          room.actionLog = [];
          for (const p of room.players) {
            p.gold = MASTER_DATA.gameRules.startingGold;
            p.hand = [];
            p.bag = null;
            p.stagedDiscard = [];
            p.pendingDiscard = [];
            p.stand = { legal: [], contraband: [], blackMarket: [] };
            p.ready = p.isHost || p.isBot;
          }
          room.version += 1;
        } else {
          room._botsPaused = false;
          startGame(room);
        }
        cb?.({ ok: true });
        broadcastRoomState(room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('room:close', (_payload, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        if (!ctx.realPlayer.isHost) return cb?.({ ok: false, error: 'เฉพาะโฮสต์เท่านั้นที่ปิดห้องได้' });
        closeRoom(ctx.room, `โฮสต์ (${ctx.realPlayer.name}) ได้ปิดห้องนี้แล้ว`);
        cb?.({ ok: true });
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('room:leave', (_payload, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: true });
        const { room, realPlayer } = ctx;

        socket.leave(room.code);
        socketMeta.delete(socket.id);

        if (room.phase === 'LOBBY') {
          room.players = room.players.filter((p) => p.id !== realPlayer.id);
          const humansLeft = room.players.filter((p) => !p.isBot);
          if (humansLeft.length === 0) {
            cancelBotTimer(room.code);
            rooms.delete(room.code);
          } else {
            if (!room.players.some((p) => p.isHost)) {
              humansLeft[0].isHost = true;
              humansLeft[0].ready = true;
            }
            room.players.forEach((p, i) => {
              p.seatIndex = i;
            });
            room.version += 1;
            broadcastRoomState(room);
          }
        } else {
          realPlayer.connected = false;
          realPlayer.socketId = null;
          room.version += 1;
          broadcastRoomState(room);
        }
        cb?.({ ok: true });
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    // --- Sandbox Dev View Switch (Strictly disabled unless sandboxMode is enabled in Lobby) ---
    socket.on('room:sandbox_switch_view', ({ targetPlayerId } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        const { meta, room, realPlayer } = ctx;
        if (!room.settings.sandboxMode) {
          return cb?.({ ok: false, code: 'SANDBOX_DISABLED', error: 'ห้องนี้ไม่ได้เปิดโหมดทดสอบ (Sandbox)' });
        }
        if (!realPlayer.isHost) {
          return cb?.({ ok: false, code: 'HOST_ONLY', error: 'เฉพาะโฮสต์เท่านั้นที่สลับมุมมองทดสอบได้' });
        }
        if (!targetPlayerId || targetPlayerId === realPlayer.id) {
          meta.viewingAsId = null;
        } else {
          const exists = room.players.some((p) => p.id === targetPlayerId);
          if (!exists) return cb?.({ ok: false, error: 'ไม่พบผู้เล่นที่เลือก' });
          meta.viewingAsId = targetPlayerId;
        }
        cb?.({ ok: true, viewingAsId: meta.viewingAsId || realPlayer.id });
        broadcastRoomState(room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('room:toggle_bots_pause', ({ paused } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        if (!ctx.realPlayer.isHost) return cb?.({ ok: false, error: 'เฉพาะโฮสต์เท่านั้น' });
        ctx.room._botsPaused = typeof paused === 'boolean' ? paused : !ctx.room._botsPaused;
        cb?.({ ok: true, botsPaused: ctx.room._botsPaused });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:assist_offline', ({ targetPlayerId } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        if (!ctx.realPlayer.isHost) return cb?.({ ok: false, error: 'เฉพาะโฮสต์เท่านั้นที่ช่วยเดินตาแทนได้' });
        const target = ctx.room.players.find((p) => p.id === targetPlayerId);
        if (!target) return cb?.({ ok: false, error: 'ไม่พบผู้เล่น' });
        if (target.connected && !target.isBot && !ctx.room.settings.sandboxMode) {
          return cb?.({ ok: false, error: 'ผู้เล่นยังออนไลน์อยู่ ใช้ได้เฉพาะผู้เล่นที่หลุดการเชื่อมต่อหรือบอท' });
        }
        const ok = runSingleActionForPlayer(ctx.room, target.id);
        if (!ok) return cb?.({ ok: false, error: 'ผู้เล่นนี้ยังไม่มีการกระทำที่ต้องเดินในเฟสนี้' });
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    // =========================================================================
    // Strict Server-Authoritative Gameplay Events
    // =========================================================================

    socket.on('game:market_2nd_submit', ({ cardUids } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        submitMarket2ndEd(ctx.room, ctx.player.id, cardUids || []);
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:market_1st_set_aside', ({ cardUids } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        setAsideMarket1stEd(ctx.room, ctx.player.id, cardUids || []);
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:market_1st_draw', ({ source } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        const card = drawMarket1stEd(ctx.room, ctx.player.id, source);
        cb?.({ ok: true, card });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:market_1st_place', ({ targetPile, topCardUid } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        placeMarket1stEd(ctx.room, ctx.player.id, targetPile, topCardUid || null);
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:load_bag', ({ cardUids } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        loadBag(ctx.room, ctx.player.id, cardUids || []);
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:declare_bag', ({ goodId } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        declareBag(ctx.room, ctx.player.id, goodId);
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:claim_black_market', ({ goodId } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        const card = claimBlackMarket(ctx.room, ctx.player.id, goodId);
        cb?.({ ok: true, card });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:bribe_submit', (payload = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        const offer = submitBribeOffer(ctx.room, ctx.player.id, payload);
        cb?.({ ok: true, offerId: offer.id });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:bribe_cancel', ({ offerId } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        cancelBribeOffer(ctx.room, ctx.player.id, offerId);
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:sheriff_focus', ({ merchantId } = {}) => {
      const ctx = getCtx();
      if (!ctx) return;
      const { room, player } = ctx;
      if (room.phase !== 'PHASE_4_INSPECTION') return;
      if (!room.sheriffIds.includes(player.id)) return;
      nsp.to(room.code).emit('sheriff:focus', {
        sheriffId: player.id,
        sheriffName: player.name,
        merchantId: merchantId || null,
      });
    });

    socket.on('game:sheriff_pass', ({ merchantId, acceptedOfferId } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        resolveBagPass(ctx.room, ctx.player.id, merchantId, acceptedOfferId || null);
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:sheriff_inspect', ({ merchantId, acceptedOfferId } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        resolveBagInspect(ctx.room, ctx.player.id, merchantId, acceptedOfferId || null, null, {
          interactiveReveal: true,
        });
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:reveal_flip', ({ index, flipAll } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        flipInspectionCard(ctx.room, ctx.player.id, { index, flipAll: Boolean(flipAll) });
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:reveal_finish', (_payload, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        finishInspectionReveal(ctx.room, ctx.player.id);
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:reveal_hover', ({ index } = {}) => {
      const ctx = getCtx();
      if (!ctx) return;
      const { room, player } = ctx;
      if (room.phase !== 'INSPECTION_REVEAL' || !room.activeInspection) return;
      if (!room.activeInspection.inspectorIds.includes(player.id)) return;
      nsp.to(room.code).emit('sheriff:reveal_hover', {
        seq: room.activeInspection.seq,
        inspectorName: player.name,
        index: Number.isInteger(index) ? index : null,
      });
    });

    socket.on('game:deputy_vote', ({ merchantId, vote, acceptedOfferId } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        castDeputyVote(ctx.room, ctx.player.id, merchantId, vote, acceptedOfferId || null, null, {
          interactiveReveal: true,
        });
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:debt_submit', ({ cardUids } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        submitDebtCards(ctx.room, ctx.player.id, cardUids || []);
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:booty_propose', ({ goldTo, cardsTo } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        submitBootyProposal(ctx.room, ctx.player.id, { goldTo, cardsTo });
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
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

  // Server-authoritative countdown watcher (inspection timer, 30s booty split & settled reveal auto-continue)
  const tickTimer = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (
        room.phase === 'INSPECTION_REVEAL' &&
        room.activeInspection &&
        room.activeInspection.settled &&
        room.activeInspection.settledAt &&
        now - room.activeInspection.settledAt >= 6500
      ) {
        if (finishInspectionReveal(room, null)) {
          broadcastRoomState(room);
        }
      } else if (
        room.phase === 'PHASE_4_INSPECTION' &&
        room.settings.enableInspectionTimer &&
        !room.inspectionTimerPaused &&
        room.inspectionTimerEndsAt &&
        now >= room.inspectionTimerEndsAt
      ) {
        if (resolveInspectionTimeout(room)) {
          broadcastRoomState(room);
        }
      } else if (
        room.phase === 'BOOTY_DISTRIBUTION' &&
        room.bootyDistribution &&
        room.bootyDistribution.deadlineAt &&
        now >= room.bootyDistribution.deadlineAt
      ) {
        if (resolveBootyTimeout(room)) {
          broadcastRoomState(room);
        }
      }
    }
  }, 1000);
  if (typeof tickTimer.unref === 'function') tickTimer.unref();

  // Periodic cleanup of stale/abandoned rooms
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    const maxIdleMs = 4 * 60 * 60 * 1000;
    const emptyIdleMs = 30 * 60 * 1000;
    for (const [code, room] of rooms.entries()) {
      const anyConnectedHuman = room.players.some((p) => !p.isBot && p.connected);
      if (now - room.lastActivity > maxIdleMs || (!anyConnectedHuman && now - room.lastActivity > emptyIdleMs)) {
        cancelBotTimer(code);
        rooms.delete(code);
      }
    }
  }, 5 * 60 * 1000);
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

  // =========================================================================
  // Express Router mounted at /games/sheriff-of-nottingham
  // =========================================================================
  const router = express.Router();

  router.get('/api/health', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      game: 'sheriff-of-nottingham',
      edition: '2nd Edition (CMON)',
      activeRooms: rooms.size,
    });
  });

  router.get('/api/data', (_req, res) => {
    res.json(MASTER_DATA);
  });

  router.get('/api/rooms/:code', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(buildRoomPreview(req.params.code));
  });

  router.use('/assets', express.static(ASSETS_DIR, { maxAge: '7d' }));

  router.use(
    express.static(PUBLIC_DIR, {
      setHeaders: (res, filePath) => {
        if (!/\.(jpg|jpeg|png|webp|svg|ico|woff2?)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }),
  );

  function listHubRooms() {
    const list = [];
    for (const room of rooms.values()) {
      const connectedCount = room.players.filter((p) => !p.isBot && p.connected).length;
      if (connectedCount === 0 && room.phase === 'LOBBY') continue;
      list.push({
        roomId: room.code,
        gameId: 'sheriff-of-nottingham',
        gameTitle: 'Sheriff of Nottingham',
        status: room.phase === 'LOBBY' ? 'lobby' : 'playing',
        playerCount: room.players.length,
        connectedCount: room.players.filter((p) => p.connected).length,
        maxPlayers: 6,
        hostName: room.players.find((p) => p.isHost)?.name || room.players[0]?.name || '',
        route: `${basePath}/?room=${encodeURIComponent(room.code)}`,
      });
    }
    return list;
  }

  function closeRoomByCode(rawCode, reason = 'ห้องนี้ถูกปิดจากหน้า Board Game Hub แล้ว') {
    const code = normalizeRoomCode(rawCode);
    const room = rooms.get(code);
    if (!room) return false;
    closeRoom(room, reason);
    return true;
  }

  return {
    router,
    rooms,
    listHubRooms,
    closeRoom: closeRoomByCode,
    getActiveRoomCount: () => rooms.size,
  };
}

module.exports = { createSheriffModule };
