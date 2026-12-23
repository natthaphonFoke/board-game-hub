'use strict';

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const {
  DEFAULT_MAP_DATA,
  PLAYER_COLORS,
  INITIAL_TRAINS,
  GameRuleError,
  createRoomState,
  startGame,
  keepInitialTickets,
  drawFaceUpCard,
  drawBlindCard,
  claimRoute,
  drawTickets,
  keepDrawnTickets,
  passForced,
  getSanitizedStateForPlayer,
} = require('./engine/rules');

const PUBLIC_DIR = path.join(__dirname, 'public');
const ASSETS_DIR = path.join(__dirname, 'assets');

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
    .slice(0, 8);
}

function sanitizeName(raw) {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 20);
}

function createTicketToRideModule(options = {}) {
  const basePath = (options.basePath || '/games/ticket-to-ride').replace(/\/+$/, '');
  const ioServer = options.io;
  const nsp = ioServer.of('/ticket-to-ride');

  const rooms = new Map();
  const socketMeta = new Map(); // socket.id -> { roomCode, playerId }

  function generateRoomCode() {
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += chars[crypto.randomInt(0, chars.length)];
    }
    return rooms.has(code) ? generateRoomCode() : code;
  }

  function touchRoom(room) {
    room.lastActivity = Date.now();
  }

  function getTakenColors(room) {
    return room.players.map((p) => p.color);
  }

  function getAvailableColors(room) {
    const taken = new Set(getTakenColors(room));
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
        maxPlayers: 5,
        players: [],
        takenColors: [],
        availableColors: [...PLAYER_COLORS],
      };
    }
    const takenColors = getTakenColors(room);
    return {
      exists: true,
      roomCode: room.code,
      phase: room.phase,
      playerCount: room.players.length,
      maxPlayers: 5,
      players: room.players.map((p) => ({
        name: p.name,
        color: p.color,
        isHost: p.isHost,
        connected: p.connected,
      })),
      takenColors,
      availableColors: PLAYER_COLORS.filter((c) => !takenColors.includes(c)),
    };
  }

  function broadcastRoomState(room) {
    touchRoom(room);
    for (const [sid, meta] of socketMeta.entries()) {
      if (meta.roomCode !== room.code) continue;
      const sock = nsp.sockets.get(sid);
      if (!sock) continue;
      sock.emit('game:state', getSanitizedStateForPlayer(room, meta.playerId));
    }
  }

  function closeRoom(room, reason = 'โฮสต์ได้ปิดห้องนี้แล้ว') {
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
      if (oldSock) {
        oldSock.leave(room.code);
      }
      socketMeta.delete(player.socketId);
    }
    player.socketId = socket.id;
    player.connected = true;
    socket.join(room.code);
    socketMeta.set(socket.id, { roomCode: room.code, playerId: player.id });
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
      const player = room.players.find((p) => p.id === meta.playerId);
      if (!player) return null;
      return { meta, room, player };
    }

    socket.on('room:info', ({ roomCode } = {}, cb) => {
      cb?.({ ok: true, ...buildRoomPreview(roomCode) });
    });

    socket.on('room:create', ({ name, color, roomCode } = {}, cb) => {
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

        const room = createRoomState({
          code,
          hostPlayer: {
            id: hostId,
            token: hostToken,
            name: cleanName,
            color: chosenColor,
            socketId: socket.id,
          },
          mapData: DEFAULT_MAP_DATA,
        });

        rooms.set(code, room);
        attachSocket(socket, room, room.players[0]);

        const state = getSanitizedStateForPlayer(room, hostId);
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
        if (room.players.length >= 5) {
          return cb?.({ ok: false, code: 'ROOM_FULL', error: 'ห้องเต็มแล้ว (สูงสุด 5 คน)' });
        }

        const available = getAvailableColors(room);
        if (available.length === 0) {
          return cb?.({ ok: false, code: 'ROOM_FULL', error: 'ไม่มีสีหมากว่างเหลือแล้ว' });
        }
        let chosenColor = available[0];
        if (color) {
          if (!PLAYER_COLORS.includes(color)) {
            return cb?.({ ok: false, code: 'INVALID_COLOR', error: 'สีหมากไม่ถูกต้อง' });
          }
          if (!available.includes(color)) {
            return cb?.({ ok: false, code: 'COLOR_TAKEN', error: 'สีหมากนี้มีคนเลือกแล้ว กรุณาเลือกสีอื่น' });
          }
          chosenColor = color;
        }

        detachSocketFromPreviousRoom(socket);

        const playerId = makeId('p');
        const playerToken = makeToken();
        const newPlayer = {
          id: playerId,
          token: playerToken,
          name: cleanName,
          color: chosenColor,
          isHost: room.players.length === 0,
          ready: false,
          connected: true,
          socketId: socket.id,
          trainsLeft: INITIAL_TRAINS,
          score: 0,
          routeScore: 0,
          hand: [],
          tickets: [],
          pendingTickets: [],
          hasKeptInitialTickets: false,
        };
        if (newPlayer.isHost) newPlayer.ready = true;

        room.players.push(newPlayer);
        room.version += 1;
        attachSocket(socket, room, newPlayer);

        const state = getSanitizedStateForPlayer(room, playerId);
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
        const player = room.players.find((p) => p.token && p.token === playerToken);
        if (!player) {
          return cb?.({ ok: false, code: 'SESSION_NOT_FOUND', error: 'ไม่พบสิทธิ์ผู้เล่นเดิมในห้องนี้' });
        }

        detachSocketFromPreviousRoom(socket);
        attachSocket(socket, room, player);
        room.version += 1;

        const state = getSanitizedStateForPlayer(room, player.id);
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
        const { room, player } = ctx;
        if (room.phase !== 'LOBBY') {
          return cb?.({ ok: false, error: 'เปลี่ยนสีได้เฉพาะในหน้าห้องรอเท่านั้น' });
        }
        if (!PLAYER_COLORS.includes(color)) {
          return cb?.({ ok: false, error: 'สีหมากไม่ถูกต้อง' });
        }
        if (room.players.some((p) => p.id !== player.id && p.color === color)) {
          return cb?.({ ok: false, error: 'สีนี้ถูกจองแล้ว' });
        }
        player.color = color;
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
        const { room, player } = ctx;
        if (room.phase !== 'LOBBY') {
          return cb?.({ ok: false, error: 'เกมเริ่มไปแล้ว' });
        }
        player.ready = typeof ready === 'boolean' ? ready : !player.ready;
        room.version += 1;
        cb?.({ ok: true, ready: player.ready });
        broadcastRoomState(room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('room:kick', ({ targetPlayerId } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        const { room, player } = ctx;
        if (!player.isHost) return cb?.({ ok: false, error: 'เฉพาะโฮสต์เท่านั้นที่เตะผู้เล่นได้' });
        if (room.phase !== 'LOBBY') {
          return cb?.({ ok: false, error: 'เตะผู้เล่นได้เฉพาะก่อนเริ่มเกมเท่านั้น' });
        }
        if (targetPlayerId === player.id) {
          return cb?.({ ok: false, error: 'ไม่สามารถเตะตัวเองได้' });
        }
        const idx = room.players.findIndex((p) => p.id === targetPlayerId);
        if (idx === -1) return cb?.({ ok: false, error: 'ไม่พบผู้เล่นที่ต้องการเตะ' });
        const [removed] = room.players.splice(idx, 1);
        if (removed.socketId) {
          const targetSock = nsp.sockets.get(removed.socketId);
          if (targetSock) {
            targetSock.emit('room:kicked', { roomCode: room.code, message: 'คุณถูกเชิญออกจากห้องโดยโฮสต์' });
            targetSock.leave(room.code);
          }
          socketMeta.delete(removed.socketId);
        }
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
        const { room, player } = ctx;
        if (!player.isHost) return cb?.({ ok: false, error: 'เฉพาะโฮสต์เท่านั้นที่เริ่มเกมได้' });
        if (room.phase !== 'LOBBY') return cb?.({ ok: false, error: 'เกมกำลังดำเนินอยู่แล้ว' });
        if (room.players.length < 2 || room.players.length > 5) {
          return cb?.({ ok: false, error: 'ต้องมีผู้เล่น 2–5 คนเพื่อเริ่มเกม' });
        }
        const allReady = room.players.every((p) => p.isHost || p.ready);
        if (!allReady) {
          return cb?.({ ok: false, error: 'รอให้เพื่อนทุกคนกด "พร้อม" ก่อนเริ่มเกม' });
        }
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
        const { room, player } = ctx;
        if (!player.isHost) return cb?.({ ok: false, error: 'เฉพาะโฮสต์เท่านั้นที่เริ่มรอบใหม่ได้' });
        if (room.phase !== 'FINISHED') {
          return cb?.({ ok: false, error: 'เกมยังไม่จบ' });
        }
        if (returnToLobby) {
          room.phase = 'LOBBY';
          room.finalScoring = null;
          room.claimedRoutes = {};
          room.lastClaimedRoute = null;
          room.isFinalRound = false;
          room.triggerPlayerId = null;
          room.finalRoundTurnsRemaining = null;
          room.actionLog = [];
          for (const p of room.players) {
            p.trainsLeft = INITIAL_TRAINS;
            p.score = 0;
            p.routeScore = 0;
            p.hand = [];
            p.tickets = [];
            p.pendingTickets = [];
            p.hasKeptInitialTickets = false;
            p.ready = p.isHost;
          }
          room.version += 1;
        } else {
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
        const { room, player } = ctx;
        if (!player.isHost) {
          return cb?.({ ok: false, error: 'เฉพาะโฮสต์เท่านั้นที่ปิดห้องได้' });
        }
        closeRoom(room, `โฮสต์ (${player.name}) ได้ปิดห้องนี้แล้ว`);
        cb?.({ ok: true });
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('room:leave', (_payload, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: true });
        const { room, player } = ctx;

        socket.leave(room.code);
        socketMeta.delete(socket.id);

        if (room.phase === 'LOBBY') {
          room.players = room.players.filter((p) => p.id !== player.id);
          if (room.players.length === 0) {
            rooms.delete(room.code);
          } else {
            if (!room.players.some((p) => p.isHost)) {
              room.players[0].isHost = true;
              room.players[0].ready = true;
            }
            room.version += 1;
            broadcastRoomState(room);
          }
        } else {
          player.connected = false;
          player.socketId = null;
          room.version += 1;
          broadcastRoomState(room);
        }
        cb?.({ ok: true });
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    // =========================================================================
    // Strict Server-Authoritative Gameplay Events
    // =========================================================================

    socket.on('game:keep_initial_tickets', ({ ticketIds } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        keepInitialTickets(ctx.room, ctx.player.id, ticketIds);
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:draw_faceup_card', ({ slotIndex } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        const result = drawFaceUpCard(ctx.room, ctx.player.id, Number(slotIndex));
        cb?.({ ok: true, card: result.card, flushed: result.flushResult.flushed });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:draw_blind_card', (_payload, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        const result = drawBlindCard(ctx.room, ctx.player.id);
        cb?.({ ok: true, card: result.card });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:claim_route', ({ routeId, colorUsed, wildCount } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        const result = claimRoute(ctx.room, ctx.player.id, {
          routeId,
          colorUsed,
          wildCount: Number(wildCount || 0),
        });
        cb?.({ ok: true, points: result.points });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:draw_tickets', (_payload, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        drawTickets(ctx.room, ctx.player.id);
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:keep_drawn_tickets', ({ ticketIds } = {}, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        keepDrawnTickets(ctx.room, ctx.player.id, ticketIds);
        cb?.({ ok: true });
        broadcastRoomState(ctx.room);
      } catch (err) {
        cb?.(formatError(err));
      }
    });

    socket.on('game:pass_forced', (_payload, cb) => {
      try {
        const ctx = getCtx();
        if (!ctx) return cb?.({ ok: false, error: 'ไม่อยู่ในห้อง' });
        passForced(ctx.room, ctx.player.id);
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

  // Periodic cleanup of stale/abandoned rooms
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    const maxIdleMs = 4 * 60 * 60 * 1000;
    const emptyIdleMs = 30 * 60 * 1000;
    for (const [code, room] of rooms.entries()) {
      const anyConnected = room.players.some((p) => p.connected);
      if (now - room.lastActivity > maxIdleMs || (!anyConnected && now - room.lastActivity > emptyIdleMs)) {
        rooms.delete(code);
      }
    }
  }, 5 * 60 * 1000);
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

  // =========================================================================
  // Express Router mounted at /games/ticket-to-ride
  // =========================================================================
  const router = express.Router();

  router.get('/api/health', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      game: 'ticket-to-ride',
      edition: 'USA Classic 2004',
      activeRooms: rooms.size,
    });
  });

  router.get('/api/map', (_req, res) => {
    res.json(DEFAULT_MAP_DATA);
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
      const connectedCount = room.players.filter((p) => p.connected).length;
      if (connectedCount === 0 && room.phase === 'LOBBY') continue;
      list.push({
        roomId: room.code,
        gameId: 'ticket-to-ride',
        gameTitle: 'Ticket to Ride',
        status: room.phase === 'LOBBY' ? 'lobby' : 'playing',
        playerCount: room.players.length,
        connectedCount,
        maxPlayers: 5,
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

module.exports = { createTicketToRideModule };
