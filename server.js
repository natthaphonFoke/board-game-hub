'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const compression = require('compression');
const { Server } = require('socket.io');

// Lightweight .env loader (zero external dependencies)
(function loadDotEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch (err) {
    console.warn('Could not read .env file:', err.message);
  }
})();

const db = require('./db');
const engine = require('./gameEngine');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_UNDO = 6;

const app = express();
app.set('trust proxy', 1);
app.use(
  compression({
    filter: (req, res) => {
      if (req.path.endsWith('/events') || (req.originalUrl && req.originalUrl.includes('/events'))) {
        return false;
      }
      return compression.filter(req, res);
    },
  }),
);
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 15000,
  pingTimeout: 25000,
});

let skullModule = null;
let csFilesModule = null;
let ticketToRideModule = null;
let sheriffModule = null;
let camelUpModule = null;

app.use(express.json());
app.use('/assets', express.static(path.join(__dirname, 'public', 'assets'), { maxAge: '7d' }));
app.use('/css', express.static(path.join(__dirname, 'public', 'css')));
app.use('/js', express.static(path.join(__dirname, 'public', 'js')));

app.get('/', (req, res) => {
  if (req.query.room) {
    return res.redirect(`/games/im-the-boss?room=${encodeURIComponent(String(req.query.room))}`);
  }
  res.sendFile(path.join(__dirname, 'public', 'hub.html'));
});

app.get(['/games/im-the-boss', '/games/im-the-boss/'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Ensure sub-games always resolve with a trailing slash so relative assets/modules work cleanly
app.use((req, res, next) => {
  if (req.path === '/games/skull' && !req.originalUrl.startsWith('/games/skull/')) {
    const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    return res.redirect(302, `/games/skull/${qs}`);
  }
  if (req.path === '/games/cs-files' && !req.originalUrl.startsWith('/games/cs-files/')) {
    const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    return res.redirect(302, `/games/cs-files/${qs}`);
  }
  if (req.path === '/games/ticket-to-ride' && !req.originalUrl.startsWith('/games/ticket-to-ride/')) {
    const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    return res.redirect(302, `/games/ticket-to-ride/${qs}`);
  }
  if (req.path === '/games/sheriff-of-nottingham' && !req.originalUrl.startsWith('/games/sheriff-of-nottingham/')) {
    const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    return res.redirect(302, `/games/sheriff-of-nottingham/${qs}`);
  }
  if (req.path === '/games/camel-up' && !req.originalUrl.startsWith('/games/camel-up/')) {
    const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    return res.redirect(302, `/games/camel-up/${qs}`);
  }
  next();
});

app.get('/assets-preview', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'assets-preview.html'));
});

app.get('/api/health', (_req, res) => {
  const skullRooms = skullModule ? skullModule.roomManager.rooms.size : 0;
  const csFilesRooms = csFilesModule ? csFilesModule.getActiveRoomCount() : 0;
  const ttrRooms = ticketToRideModule ? ticketToRideModule.getActiveRoomCount() : 0;
  const sheriffRooms = sheriffModule ? sheriffModule.getActiveRoomCount() : 0;
  const camelUpRooms = camelUpModule ? camelUpModule.getActiveRoomCount() : 0;
  res.json({
    ok: true,
    uptimeSec: Math.round(process.uptime()),
    games: ['im-the-boss', 'skull', 'cs-files', 'ticket-to-ride', 'sheriff-of-nottingham', 'camel-up'],
    activeRooms: rooms.size + skullRooms + csFilesRooms + ttrRooms + sheriffRooms + camelUpRooms,
    activeRoomsByGame: {
      imTheBoss: rooms.size,
      skull: skullRooms,
      csFiles: csFilesRooms,
      ticketToRide: ttrRooms,
      sheriffOfNottingham: sheriffRooms,
      camelUp: camelUpRooms,
    },
  });
});

app.get('/api/games', (_req, res) => {
  try {
    const gamesPath = path.join(__dirname, 'games.json');
    res.json(JSON.parse(fs.readFileSync(gamesPath, 'utf8')));
  } catch (err) {
    res.status(500).json({ error: 'Failed to load games registry' });
  }
});

const EMPTY_ROOM_TTL_MS = Number(process.env.EMPTY_ROOM_TTL_MS) || 20000;

function listAllHubRooms() {
  const list = [];
  for (const [roomId, entry] of rooms.entries()) {
    const s = entry.state;
    const players = (s.playerOrder || []).map((pid) => s.players[pid]).filter(Boolean);
    const connectedCount = players.filter((p) => p.connected).length;
    if (players.length === 0 || connectedCount === 0) continue;
    list.push({
      roomId,
      gameId: 'im-the-boss',
      gameTitle: "I'm the Boss!",
      route: `/games/im-the-boss?room=${encodeURIComponent(roomId)}`,
      playerCount: players.length,
      connectedCount,
      maxPlayers: 6,
      hostName: players.find((p) => p.isHost)?.name || players[0].name,
      players: players.map((p) => ({ name: p.name, color: p.color, connected: p.connected })),
    });
  }
  if (skullModule) {
    list.push(...skullModule.listHubRooms());
  }
  if (csFilesModule) {
    list.push(...csFilesModule.listHubRooms());
  }
  if (ticketToRideModule) {
    list.push(...ticketToRideModule.listHubRooms());
  }
  if (sheriffModule) {
    list.push(...sheriffModule.listHubRooms());
  }
  if (camelUpModule) {
    list.push(...camelUpModule.listHubRooms());
  }
  return list;
}

function closeImTheBossRoom(roomId, closedBy = 'Board Game Hub', message = null) {
  const cleanId = sanitizeRoomId(roomId);
  const entry = rooms.get(cleanId);
  if (!entry) return false;
  io.to(cleanId).emit('room:closed', {
    roomId: cleanId,
    closedBy,
    message: message || `🚪 ห้อง #${cleanId} ถูกปิดจากหน้า Board Game Hub แล้ว กำลังกลับหน้าหลัก...`,
  });
  const roomSockets = io.sockets.adapter.rooms.get(cleanId);
  if (roomSockets) {
    for (const sid of Array.from(roomSockets)) {
      const s = io.sockets.sockets.get(sid);
      if (s) {
        s.leave(cleanId);
        s.data.roomId = null;
        s.data.playerId = null;
      }
    }
  }
  destroyRoom(cleanId);
  return true;
}

function closeHubRoom(gameId, roomId) {
  switch (String(gameId || '').trim().toLowerCase()) {
    case 'im-the-boss':
      return closeImTheBossRoom(roomId);
    case 'skull':
      return skullModule ? skullModule.closeRoom(roomId) : false;
    case 'cs-files':
      return csFilesModule ? csFilesModule.closeRoom(roomId) : false;
    case 'ticket-to-ride':
      return ticketToRideModule ? ticketToRideModule.closeRoom(roomId) : false;
    case 'sheriff-of-nottingham':
      return sheriffModule ? sheriffModule.closeRoom(roomId) : false;
    case 'camel-up':
      return camelUpModule ? camelUpModule.closeRoom(roomId) : false;
    default:
      return false;
  }
}

app.get('/api/rooms', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(listAllHubRooms());
});

function handleCloseSingleRoom(req, res) {
  const gameId = String(req.params.gameId || '').trim();
  const roomId = String(req.params.roomId || '').trim();
  const closed = closeHubRoom(gameId, roomId);
  if (!closed) {
    return res.status(404).json({ ok: false, error: 'ไม่พบห้องที่ต้องการปิด' });
  }
  res.json({ ok: true, closed: true, gameId, roomId });
}

function handleCloseAllRooms(_req, res) {
  const openRooms = listAllHubRooms();
  let closedCount = 0;
  for (const r of openRooms) {
    if (closeHubRoom(r.gameId, r.roomId)) {
      closedCount += 1;
    }
  }
  res.json({ ok: true, closedCount });
}

app.delete('/api/rooms/:gameId/:roomId', handleCloseSingleRoom);
app.post('/api/rooms/:gameId/:roomId/close', handleCloseSingleRoom);
app.delete('/api/rooms', handleCloseAllRooms);
app.post('/api/rooms/close-all', handleCloseAllRooms);

app.get('/api/manifest', (_req, res) => {
  try {
    res.json(engine.getManifest());
  } catch (err) {
    res.status(500).json({ error: 'Manifest not found.' });
  }
});

const rooms = new Map();

function sanitizeRoomId(raw) {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-_]/g, '')
    .slice(0, 12);
  return cleaned || crypto.randomBytes(3).toString('hex').toUpperCase();
}

function getConnectedCount(state) {
  if (!state || !state.players) return 0;
  return (state.playerOrder || []).filter((pid) => state.players[pid]?.connected).length;
}

function cancelEmptyRoomTimer(roomEntry) {
  if (roomEntry && roomEntry.emptyTimer) {
    clearTimeout(roomEntry.emptyTimer);
    roomEntry.emptyTimer = null;
  }
}

function destroyRoom(roomId) {
  const entry = rooms.get(roomId);
  if (entry) {
    cancelEmptyRoomTimer(entry);
    rooms.delete(roomId);
  }
  db.deleteRoom(roomId);
}

function scheduleEmptyRoomCleanup(roomId) {
  const entry = rooms.get(roomId);
  if (!entry) return;
  cancelEmptyRoomTimer(entry);
  if (getConnectedCount(entry.state) > 0) return;

  entry.emptyTimer = setTimeout(() => {
    const current = rooms.get(roomId);
    if (!current) return;
    if (getConnectedCount(current.state) === 0) {
      destroyRoom(roomId);
    }
  }, EMPTY_ROOM_TTL_MS);
  if (typeof entry.emptyTimer.unref === 'function') {
    entry.emptyTimer.unref();
  }
}

function removePlayerFromRoom(state, playerId) {
  const player = state.players[playerId];
  const removedName = player ? player.name : 'Player';

  for (const obj of Object.values(state.objects || {})) {
    if (obj.lockedBy === playerId) obj.lockedBy = null;
    if (
      obj.type === 'card' &&
      ((obj.zone === 'hand' && obj.ownerId === playerId) ||
        (obj.zone === 'table' && !obj.used && obj.stagedBy === playerId))
    ) {
      obj.zone = 'deck';
      obj.ownerId = null;
      obj.faceUp = false;
      engine.resetCardTransientState(obj);
      obj.x = engine.DECK_ZONE.x;
      obj.y = engine.DECK_ZONE.y;
      if (!state.deckOrder.includes(obj.id)) {
        state.deckOrder.push(obj.id);
      }
    }
    if (obj.type === 'investor' && obj.zone === 'table' && obj.ownerId === playerId) {
      delete state.objects[obj.id];
    }
  }

  if (state.investorOwners) {
    for (const [invId, ownerId] of Object.entries(state.investorOwners)) {
      if (ownerId === playerId) state.investorOwners[invId] = null;
    }
  }

  const removedIdx = state.playerOrder.indexOf(playerId);
  if (removedIdx !== -1) {
    state.playerOrder.splice(removedIdx, 1);
    if (Number.isInteger(state.currentTurnIndex) && state.playerOrder.length > 0) {
      if (removedIdx < state.currentTurnIndex) {
        state.currentTurnIndex -= 1;
      }
      state.currentTurnIndex =
        ((state.currentTurnIndex % state.playerOrder.length) + state.playerOrder.length) %
        state.playerOrder.length;
    } else if (state.playerOrder.length === 0) {
      state.currentTurnIndex = 0;
    }
  }
  delete state.players[playerId];

  state.playerOrder.forEach((pid, idx) => {
    if (state.players[pid]) state.players[pid].seatIndex = idx;
  });

  const hasHost = state.playerOrder.some((pid) => state.players[pid]?.isHost);
  if (!hasHost && state.playerOrder.length > 0) {
    const nextHostPid =
      state.playerOrder.find((pid) => state.players[pid]?.connected) || state.playerOrder[0];
    if (state.players[nextHostPid]) state.players[nextHostPid].isHost = true;
  }

  if (state.turnState && state.turnState.currentBossId === playerId) {
    state.turnState.currentBossId = getCurrentTurnPlayerId(state);
  }

  return removedName;
}

function getOrCreateRoom(roomId) {
  if (rooms.has(roomId)) return rooms.get(roomId);
  let state = db.loadRoom(roomId);
  if (!state || state.schemaVersion !== 5) {
    state = engine.createInitialRoomState(roomId);
    db.saveRoomImmediate(roomId, state);
  } else {
    for (const p of Object.values(state.players || {})) p.connected = false;
    for (const obj of Object.values(state.objects || {})) obj.lockedBy = null;
  }
  const entry = { state, undoStack: [], dragSnapshots: new Map(), emptyTimer: null };
  rooms.set(roomId, entry);
  return entry;
}

function pushUndo(roomEntry, preSnapshot = null) {
  const snap = preSnapshot || engine.createUndoSnapshot(roomEntry.state);
  roomEntry.undoStack.push(snap);
  if (roomEntry.undoStack.length > MAX_UNDO) roomEntry.undoStack.shift();
}

function broadcastRoomState(roomId, soundEvent = null) {
  const roomEntry = rooms.get(roomId);
  if (!roomEntry) return;
  const { state } = roomEntry;
  state.stateVersion = (state.stateVersion || 0) + 1;

  const roomSockets = io.sockets.adapter.rooms.get(roomId);
  if (!roomSockets) return;

  for (const socketId of roomSockets) {
    const sock = io.sockets.sockets.get(socketId);
    if (!sock || !sock.data.playerId) continue;
    const filtered = engine.filterStateForPlayer(state, sock.data.playerId);
    filtered.stateVersion = state.stateVersion;
    filtered.undoAvailable = roomEntry.undoStack.length;
    if (soundEvent) filtered.soundEvent = soundEvent;
    sock.emit('room:state', filtered);
  }
}

function isInsideZone(x, y, zone) {
  const halfW = zone.w / 2;
  const halfH = zone.h / 2;
  return x >= zone.x - halfW && x <= zone.x + halfW && y >= zone.y - halfH && y <= zone.y + halfH;
}

function getCurrentTurnPlayerId(state) {
  if (!state.playerOrder || state.playerOrder.length === 0) return null;
  const idx =
    ((Number.isInteger(state.currentTurnIndex) ? state.currentTurnIndex : 0) % state.playerOrder.length +
      state.playerOrder.length) %
    state.playerOrder.length;
  return state.playerOrder[idx] || null;
}

function ensureTurnState(state) {
  if (!state.turnState || !state.turnState.phase) {
    state.turnState = engine.createDefaultTurnState();
  }
  if (!Array.isArray(state.turnState.bossHistory)) state.turnState.bossHistory = [];
  if (!Array.isArray(state.turnState.travelingClans)) state.turnState.travelingClans = [];
  if (!Array.isArray(state.turnState.manualTravelingClans)) state.turnState.manualTravelingClans = [];
  if (!Array.isArray(state.turnState.actionStack)) state.turnState.actionStack = [];
  if (!Number.isInteger(state.turnState.actionSeq)) state.turnState.actionSeq = state.turnState.actionStack.length;
  if (!state.turnState.hostOwnerOverrides || typeof state.turnState.hostOwnerOverrides !== 'object') {
    state.turnState.hostOwnerOverrides = {};
  }
  return state.turnState;
}

/**
 * Sweep ALL ACTIVATED Influence cards on the tabletop into Discard,
 * return any UNACTIVATED staged cards safely back to their owners' hands,
 * clear all Travel statuses & recall placed Investors.
 * Rule 6 & Edge Case #6: Activated cards ALWAYS go to Discard, NEVER return to hand!
 */
function sweepDealTableAndClearTravel(state) {
  let discardedCount = 0;
  let returnedStagedCount = 0;
  for (const obj of Object.values(state.objects)) {
    if (obj.type === 'card' && obj.zone === 'table') {
      if (!obj.used && obj.stagedBy && state.players[obj.stagedBy]) {
        const returnOwner = obj.stagedBy;
        obj.zone = 'hand';
        obj.ownerId = returnOwner;
        obj.lastOwnerId = returnOwner;
        obj.faceUp = false;
        obj.lockedBy = null;
        engine.resetCardTransientState(obj);
        returnedStagedCount++;
        continue;
      }
      obj.zone = 'discard';
      obj.ownerId = null;
      obj.faceUp = true;
      engine.resetCardTransientState(obj);
      obj.used = true;
      obj.lockedBy = null;
      obj.x = engine.DISCARD_ZONE.x;
      obj.y = engine.DISCARD_ZONE.y;
      state.maxZIndex += 1;
      obj.zIndex = state.maxZIndex;
      if (!state.discardOrder.includes(obj.id)) {
        state.discardOrder.push(obj.id);
      }
      discardedCount++;
    }
  }
  for (const inv of Object.values(state.objects).filter((o) => o.type === 'investor' && o.zone === 'table')) {
    delete state.objects[inv.id];
  }
  const ts = ensureTurnState(state);
  ts.travelingClans = [];
  ts.manualTravelingClans = [];
  ts.actionStack = [];
  ts.actionSeq = 0;
  ts.initialBossId = null;
  ts.initialInvestorOwners = null;
  ts.hostOwnerOverrides = {};
  ts.hadDeclaredFail = false;
  ts.lastRecruitment = null;
  ts.bossHistory = [];
  return { discardedCount, returnedStagedCount };
}

/**
 * Check ORIGINAL Active Player's Hand Limit (<= 12) before advancing turn clockwise!
 * Critical Edge Case #1: Stealing Boss NEVER changes turn order!
 */
function checkHandLimitOrAdvanceTurn(roomId, state, reasonPrefix = '') {
  if (!state.playerOrder || state.playerOrder.length === 0) return { advanced: false };
  const activePid = getCurrentTurnPlayerId(state);
  const ts = ensureTurnState(state);

  if (activePid && state.players[activePid]) {
    const handCount = engine.getPlayerHandCount(state, activePid);
    if (handCount > engine.MAX_HAND_SIZE) {
      const excess = handCount - engine.MAX_HAND_SIZE;
      ts.phase = 'discard_excess';
      ts.discardRequired = excess;
      ts.currentBossId = null;
      ts.endgameCheckPending = false;
      engine.addLog(
        state,
        `✋ ${state.players[activePid].name} ถือการ์ด ${handCount} ใบ (เกินลิมิต ${engine.MAX_HAND_SIZE} ใบ) — ลากหรือคลิกทิ้ง ${excess} ใบลงกองทิ้งก่อนจบเทิร์น`,
        'turn'
      );
      return { advanced: false, mustDiscard: excess };
    }
  }

  const prevIdx = Number.isInteger(state.currentTurnIndex) ? state.currentTurnIndex : 0;
  const nextIdx = (prevIdx + 1) % state.playerOrder.length;
  state.currentTurnIndex = nextIdx;
  state.turnState = engine.createDefaultTurnState();

  const nextPlayer = state.players[state.playerOrder[nextIdx]];
  if (nextPlayer) {
    const prefix = reasonPrefix ? `${reasonPrefix} → ` : '';
    engine.addLog(state, `🎯 ${prefix}ถึงตาของ ${nextPlayer.name}! เลือกทางเลือก A (จั่ว 3 ใบ) หรือ ทางเลือก B (ทอยเต๋าเปิดดีล)`, 'turn');
    io.to(roomId).emit('room:alert', {
      kind: 'turn_change',
      nextPlayerId: nextPlayer.id,
      message: `🎯 ${prefix}ถึงตาของ ${nextPlayer.name} แล้ว!`,
      personalMessage: `🔔 ถึงตาของคุณแล้ว (${nextPlayer.name})! เลือก 🃏 จั่ว 3 ใบ หรือ 🎲 ทอยเต๋าเปิดดีล`,
    });
  }
  return { advanced: true, nextPlayer };
}

io.on('connection', (socket) => {
  // ==================== JOIN / RECONNECT / SYNC ====================
  socket.on('room:join', (payload = {}, ack) => {
    try {
      const roomId = sanitizeRoomId(payload.roomId);
      const rawName = String(payload.name || '').trim().slice(0, 20);
      const playerName = rawName || `Player ${Math.floor(10 + Math.random() * 89)}`;
      let playerId = String(payload.playerId || '').trim().slice(0, 40);
      if (!playerId) playerId = crypto.randomUUID();

      const roomEntry = getOrCreateRoom(roomId);
      cancelEmptyRoomTimer(roomEntry);
      const { state } = roomEntry;

      if (socket.data.roomId && socket.data.roomId !== roomId) {
        socket.leave(socket.data.roomId);
      }

      let player = state.players[playerId];
      if (player) {
        player.connected = true;
        if (rawName) player.name = playerName;
        engine.addLog(state, `${player.name} กลับเข้าสู่โต๊ะ`, 'join');
      } else {
        if (state.playerOrder.length >= 6) {
          if (typeof ack === 'function') ack({ ok: false, error: 'ห้องเต็มแล้ว (สูงสุด 6 คน)' });
          return;
        }
        const seatIndex = state.playerOrder.length;
        const isHost = state.playerOrder.length === 0;
        player = {
          id: playerId,
          name: playerName,
          color: engine.PLAYER_COLORS[seatIndex % engine.PLAYER_COLORS.length],
          seatIndex,
          connected: true,
          isHost,
          cash: { 1: 0, 2: 0, 5: 0, 10: 0 },
        };
        state.players[playerId] = player;
        state.playerOrder.push(playerId);
        engine.addLog(state, `${player.name} เข้าร่วมห้อง${isHost ? ' (Host)' : ''}`, 'join');
      }

      const hasHost = state.playerOrder.some((pid) => state.players[pid]?.isHost);
      if (!hasHost && state.playerOrder.length > 0) {
        state.players[state.playerOrder[0]].isHost = true;
      }

      socket.data.roomId = roomId;
      socket.data.playerId = playerId;
      socket.join(roomId);

      db.saveRoomDebounced(roomId, state);
      broadcastRoomState(roomId);

      if (typeof ack === 'function') {
        ack({ ok: true, roomId, playerId, isHost: player.isHost });
      }
    } catch (err) {
      console.error('room:join error:', err);
      if (typeof ack === 'function') ack({ ok: false, error: 'ไม่สามารถเข้าห้องได้' });
    }
  });

  socket.on('room:sync', () => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const filtered = engine.filterStateForPlayer(roomEntry.state, playerId);
    filtered.stateVersion = roomEntry.state.stateVersion || 1;
    filtered.undoAvailable = roomEntry.undoStack.length;
    socket.emit('room:state', filtered);
  });

  socket.on('room:syncIfStale', ({ version } = {}) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const serverVer = roomEntry.state.stateVersion || 1;
    if (Number(version) !== serverVer) {
      const filtered = engine.filterStateForPlayer(roomEntry.state, playerId);
      filtered.stateVersion = serverVer;
      filtered.undoAvailable = roomEntry.undoStack.length;
      socket.emit('room:state', filtered);
    }
  });

  socket.on('cursor:move', (pos) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId || !pos) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const player = roomEntry.state.players[playerId];
    if (!player) return;
    socket.to(roomId).volatile.emit('cursor:update', {
      playerId,
      name: player.name,
      color: player.color,
      x: Math.max(0, Math.min(100, Number(pos.x) || 0)),
      y: Math.max(0, Math.min(100, Number(pos.y) || 0)),
    });
  });

  // ==================== AUTO SETUP (SECTION 2) ====================
  socket.on('game:autoSetup', (_payload, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    const player = state.players[playerId];
    if (!player || !player.isHost) {
      if (typeof ack === 'function') ack({ ok: false, error: 'เฉพาะหัวห้อง (Host) เท่านั้นที่กด Auto Setup ได้' });
      return;
    }
    const seatedCount = state.playerOrder.filter((pid) => state.players[pid]).length;
    if (seatedCount < 3 || seatedCount > 6) {
      if (typeof ack === 'function') ack({ ok: false, error: `เกมนี้เล่น 3–6 คน (ตอนนี้มี ${seatedCount} คน)` });
      return;
    }

    pushUndo(roomEntry);
    const setupRes = engine.runAutoSetup(state, player.name);

    const firstPlayer = setupRes.firstPlayerId ? state.players[setupRes.firstPlayerId] : null;
    if (firstPlayer) {
      io.to(roomId).emit('room:alert', {
        kind: 'turn_change',
        nextPlayerId: firstPlayer.id,
        message: `⚡ เริ่มเกมแล้ว! สุ่มผู้เล่นคนแรกได้แก่ ${firstPlayer.name}`,
        personalMessage: `⚡ เริ่มเกมแล้ว! คุณได้เล่นเป็นคนแรก — เลือก 🃏 จั่ว 3 ใบ หรือ 🎲 ทอยเต๋าเปิดดีล`,
      });
    }

    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, 'shuffle');
    if (typeof ack === 'function') ack({ ok: true, ...setupRes });
  });

  // ==================== TURN OPTION A: DRAW 3 CARDS (SECTION 3) ====================
  socket.on('turn:drawOptionA', (_payload, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    if (state.gameEnded) return;

    const currentTurnPid = getCurrentTurnPlayerId(state);
    if (currentTurnPid && currentTurnPid !== playerId) {
      const turnOwner = state.players[currentTurnPid];
      if (typeof ack === 'function') ack({ ok: false, error: `ยังไม่ถึงตาของคุณ! ตอนนี้เป็นตาของ ${turnOwner ? turnOwner.name : 'เพื่อน'}` });
      return;
    }

    const ts = ensureTurnState(state);
    if (ts.phase !== 'choose_turn') {
      if (typeof ack === 'function') {
        ack({ ok: false, error: 'เลือกทางเลือก A (จั่ว 3 ใบ) ได้เฉพาะตอนเริ่มเทิร์นเท่านั้น! (ห้ามจั่วการ์ดและทอยเต๋าเปิดดีลในเทิร์นเดียวกัน)' });
      }
      return;
    }

    pushUndo(roomEntry);
    const drawRes = engine.drawCardsForPlayer(state, playerId, engine.DRAW_PER_OPTION_A);
    const newCount = engine.getPlayerHandCount(state, playerId);
    const player = state.players[playerId];

    engine.addLog(
      state,
      `🃏 ${player.name} เลือกทางเลือก A: จั่วการ์ด ${drawRes.drawn} ใบ (ในมือ ${newCount} ใบ • ไม่ทอยเต๋า/ไม่เปิดดีล)`,
      'draw'
    );

    const turnRes = checkHandLimitOrAdvanceTurn(roomId, state, `${player.name} จั่ว 3 ใบแล้ว`);
    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, 'card_draw');
    if (typeof ack === 'function') {
      ack({ ok: true, drawn: drawRes.drawn, reshuffled: drawRes.reshuffled, mustDiscard: turnRes.mustDiscard || 0 });
    }
  });

  // ==================== TURN OPTION B: ROLL 1d6 & OPEN DEAL (SECTION 3 & 4) ====================
  socket.on('dice:roll', (_payload, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    if (state.gameEnded) return;

    const currentTurnPid = getCurrentTurnPlayerId(state);
    if (currentTurnPid && currentTurnPid !== playerId) {
      const turnOwner = state.players[currentTurnPid];
      if (typeof ack === 'function') ack({ ok: false, error: `ยังไม่ถึงตาของคุณ! ตอนนี้เป็นตาของ ${turnOwner ? turnOwner.name : 'เพื่อน'}` });
      return;
    }

    const ts = ensureTurnState(state);
    if (ts.phase !== 'choose_turn') {
      if (typeof ack === 'function') ack({ ok: false, error: 'ทอยเต๋าเปิดดีลได้เฉพาะตอนเริ่มเทิร์น (เลือกทางเลือก B) เท่านั้น!' });
      return;
    }

    const nextDeal = engine.getNextOpenDeal(state);
    if (!nextDeal) {
      if (typeof ack === 'function') ack({ ok: false, error: 'ปิดดีลครบทั้ง 15 ใบแล้ว!' });
      return;
    }

    pushUndo(roomEntry);
    const value = crypto.randomInt(1, 7);
    const player = state.players[playerId];
    const sp = engine.moveBossPawnSkippingClosed(state, value);

    state.dice = {
      value,
      rolledBy: player.name,
      rolledAt: Date.now(),
      rollSeq: (state.dice.rollSeq || 0) + 1,
    };

    ts.phase = 'negotiation';
    ts.initialBossId = playerId;
    ts.currentBossId = playerId; // Active Player automatically becomes initial Current Boss!
    ts.bossHistory = [];
    ts.travelingClans = [];
    ts.manualTravelingClans = [];
    ts.initialInvestorOwners = { ...(state.investorOwners || {}) };
    ts.hostOwnerOverrides = {};
    ts.actionStack = [];
    ts.actionSeq = 0;
    ts.hadDeclaredFail = false;
    ts.lastRecruitment = null;

    const totalPotM = sp.shares * nextDeal.shareValue;
    engine.addLog(
      state,
      `🎲 ${player.name} เลือกทางเลือก B: ทอยได้ ${value} → เดินข้ามช่องปิดไปตกที่ ${sp.label} (${sp.shares} หุ้น × ${engine.formatBahtM(nextDeal.shareValue)} = ${engine.formatBahtM(totalPotM)} / ${engine.formatBahtFull(totalPotM)}) — 👑 ${player.name} เป็นบอสเปิดเจรจา!`,
      'dice'
    );

    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, 'dice');
    if (typeof ack === 'function') {
      ack({ ok: true, value, spaceNumber: sp.spaceNumber, spaceLabel: sp.label });
    }
  });

  // ==================== TABLETOP OBJECT DRAG & DROP (PRESERVED VTT EXPERIENCE!) ====================
  socket.on('object:lock', ({ objectId } = {}, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId || !objectId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    const obj = state.objects[objectId];
    if (!obj || (obj.zone !== 'table' && obj.zone !== 'discard')) {
      if (typeof ack === 'function') ack({ ok: false });
      return;
    }
    if (obj.lockedBy && obj.lockedBy !== playerId) {
      if (typeof ack === 'function') ack({ ok: false, lockedBy: obj.lockedBy });
      return;
    }

    const player = state.players[playerId];
    if (obj.type === 'boss_pawn' && !(player && player.isHost)) {
      if (typeof ack === 'function') ack({ ok: false, error: 'หมากบอสเดินอัตโนมัติตามลูกเต๋า (ข้ามช่องที่ปิดแล้ว) — เฉพาะ Host ขยับแก้ไขได้' });
      return;
    }
    if (obj.type === 'deal' && !obj.faceUp) {
      if (typeof ack === 'function') ack({ ok: false, error: '🔒 ช่องนี้ปิดดีลถาวรแล้ว ห้ามขยับป้ายดีลที่ปิดแล้ว!' });
      return;
    }

    roomEntry.dragSnapshots.set(objectId, engine.createUndoSnapshot(state));

    if (obj.zone === 'discard') {
      const idx = state.discardOrder.lastIndexOf(objectId);
      if (idx !== -1) state.discardOrder.splice(idx, 1);
      obj.zone = 'table';
      obj.used = true;
    }

    obj.lockedBy = playerId;
    state.maxZIndex += 1;
    obj.zIndex = state.maxZIndex;

    io.to(roomId).emit('object:locked', {
      objectId,
      lockedBy: playerId,
      color: player ? player.color : '#ffffff',
      zIndex: obj.zIndex,
      discardCount: state.discardOrder.length,
    });
    if (typeof ack === 'function') ack({ ok: true, zIndex: obj.zIndex });
  });

  socket.on('object:move', ({ objectId, x, y } = {}) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId || !objectId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const obj = roomEntry.state.objects[objectId];
    if (!obj || (obj.lockedBy && obj.lockedBy !== playerId)) return;

    const nx = Math.max(1, Math.min(99, Number(x)));
    const ny = Math.max(1, Math.min(99, Number(y)));
    if (Number.isNaN(nx) || Number.isNaN(ny)) return;

    obj.x = nx;
    obj.y = ny;
    socket.to(roomId).volatile.emit('object:moved', { objectId, x: nx, y: ny, zIndex: obj.zIndex });
  });

  socket.on('object:drop', ({ objectId, x, y, toZone } = {}, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId || !objectId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    const obj = state.objects[objectId];
    if (!obj || (obj.lockedBy && obj.lockedBy !== playerId)) return;

    const player = state.players[playerId];
    const actorName = player ? player.name : 'Player';
    const preSnap = roomEntry.dragSnapshots.get(objectId);
    roomEntry.dragSnapshots.delete(objectId);

    const nx = Math.max(1, Math.min(99, Number(x) || obj.x));
    const ny = Math.max(1, Math.min(99, Number(y) || obj.y));
    obj.lockedBy = null;

    // Investor card on table dragged back down to bottom bar -> recall to owner's dock
    if (obj.type === 'investor' && toZone === 'hand') {
      const invOwner = (state.investorOwners && state.investorOwners[obj.id]) || obj.ownerId;
      if (invOwner === playerId || (player && player.isHost)) {
        pushUndo(roomEntry, preSnap);
        delete state.objects[obj.id];
        engine.addLog(state, `${actorName} เก็บป้ายตระกูล ${obj.title} กลับเข้าที่นั่ง`, 'card');
        db.saveRoomDebounced(roomId, state);
        broadcastRoomState(roomId, 'card_draw');
        if (typeof ack === 'function') ack({ ok: true });
        return;
      }
      broadcastRoomState(roomId);
      if (typeof ack === 'function') ack({ ok: false, error: 'เก็บกลับได้เฉพาะป้ายตระกูลของตัวเองเท่านั้น' });
      return;
    }

    // Staged (not yet activated) cards CAN return to owner's hand; ACTIVATED cards NEVER return to hand!
    if (obj.type === 'card' && toZone === 'hand') {
      if (!obj.used && (obj.stagedBy === playerId || (player && player.isHost))) {
        const returnOwnerId = obj.stagedBy || playerId;
        if (state.players[returnOwnerId]) {
          pushUndo(roomEntry, preSnap);
          obj.zone = 'hand';
          obj.ownerId = returnOwnerId;
          obj.lastOwnerId = returnOwnerId;
          obj.faceUp = false;
          obj.lockedBy = null;
          engine.resetCardTransientState(obj);
          engine.addLog(state, `↩ ${actorName} เก็บการ์ด ${obj.title} (ยังไม่กดใช้) กลับขึ้นมือ`, 'card');
          db.saveRoomDebounced(roomId, state);
          broadcastRoomState(roomId, 'card_draw');
          if (typeof ack === 'function') ack({ ok: true, returnedToHand: true });
          return;
        }
      }
      broadcastRoomState(roomId);
      if (typeof ack === 'function') {
        ack({ ok: false, error: '🔒 กฎเหล็ก: การ์ดอิทธิพลที่กดใช้แล้วห้ามเก็บกลับเข้ามือเด็ดขาด! (ทิ้งลงกองทิ้งเมื่อจบดีล)' });
      }
      return;
    }

    pushUndo(roomEntry, preSnap);
    let sound = 'card_place';
    if (obj.type === 'card' && (toZone === 'discard' || isInsideZone(nx, ny, engine.DISCARD_ZONE))) {
      obj.zone = 'discard';
      obj.ownerId = null;
      obj.faceUp = true;
      engine.resetCardTransientState(obj);
      obj.used = true;
      obj.x = engine.DISCARD_ZONE.x;
      obj.y = engine.DISCARD_ZONE.y;
      state.maxZIndex += 1;
      obj.zIndex = state.maxZIndex;
      if (!state.discardOrder.includes(obj.id)) state.discardOrder.push(obj.id);
      engine.addLog(state, `${actorName} ทิ้งการ์ด ${obj.title} ลงกองทิ้ง`, 'discard');
    } else {
      obj.x = nx;
      obj.y = ny;
      if (obj.type === 'boss_pawn') {
        state.bossSpaceIndex = engine.findNearestBoardSpace(nx, ny);
        engine.addLog(state, `[Host] ${actorName} ขยับหมากบอสไป ${engine.BOARD_SPACES[state.bossSpaceIndex].label}`, 'move');
      }
    }

    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, sound);
    if (typeof ack === 'function') ack({ ok: true });
  });

  // ==================== SHARED CARD ACTIVATION ENGINE (REAL STOP!, TRAVEL WILD, REC×3) ====================
  function activateTableCard(roomId, roomEntry, state, playerId, card, options = {}) {
    const player = state.players[playerId];
    const actorName = player ? player.name : 'Player';
    const ts = ensureTurnState(state);
    const manifest = engine.getManifest();

    if (ts.phase === 'fail_pending') {
      if (card.cardType !== 'IM_THE_BOSS' && card.cardType !== 'STOP') {
        return { ok: false, error: "ช่วงดีลกำลังล่ม กดใช้ได้เฉพาะการ์ด I'm the Boss! (ชิงบอสทำต่อ) หรือ STOP! ซ้อนเท่านั้น" };
      }
    } else if (ts.phase !== 'negotiation') {
      return { ok: false, error: '🔒 กดใช้การ์ดอิทธิพลได้เฉพาะในช่วงเจรจาดีลเท่านั้น!' };
    }

    if (card.cardType === 'IM_THE_BOSS') {
      if (ts.currentBossId === playerId) {
        return { ok: false, error: 'คุณเป็นบอสคนปัจจุบันของดีลนี้อยู่แล้ว!' };
      }
      const wasFailPending = ts.phase === 'fail_pending';
      pushUndo(roomEntry);
      card.zone = 'table';
      card.ownerId = null;
      card.lastOwnerId = playerId;
      card.stagedBy = null;
      card.used = true;
      card.faceUp = true;
      card.lockedBy = null;
      state.maxZIndex += 1;
      card.zIndex = state.maxZIndex;

      const act = {
        id: `act_${++ts.actionSeq}`,
        seq: ts.actionSeq,
        type: 'IM_THE_BOSS',
        cardIds: [card.id],
        actorId: playerId,
        actorName,
        label: `👑 I'm the BOSS!`,
        wasFailPending,
      };
      ts.actionStack.push(act);
      engine.recomputeDealEffects(state);

      const logMsg = wasFailPending
        ? `👑 ${actorName} กดใช้ I'm the BOSS! ชิงตำแหน่งบอสก่อนดีลล่มสำเร็จ! เปิดเจรจาต่อได้เลย`
        : `👑 ${actorName} กดใช้ I'm the BOSS! แย่งตำแหน่งบอสทันที! (ลง STOP! ขัดได้ • เทิร์นถัดไปยังคงตามเจ้าของเทิร์นเดิม)`;
      engine.addLog(state, logMsg, 'play');
      io.to(roomId).emit('room:alert', {
        kind: 'boss_steal',
        message: `👑 ${actorName} ใช้ I'm the BOSS! แย่งตำแหน่งบอสแล้ว!`,
      });
      return { ok: true, action: act, sound: 'boss_steal' };
    }

    if (card.cardType === 'TRAVEL_SPECIFIC') {
      const inv = manifest.investors.find((i) => i.id === card.investorId);
      pushUndo(roomEntry);
      card.zone = 'table';
      card.ownerId = null;
      card.lastOwnerId = playerId;
      card.stagedBy = null;
      card.used = true;
      card.faceUp = true;
      card.lockedBy = null;
      state.maxZIndex += 1;
      card.zIndex = state.maxZIndex;

      const code = inv ? inv.code : card.investorCode || '?';
      const act = {
        id: `act_${++ts.actionSeq}`,
        seq: ts.actionSeq,
        type: 'TRAVEL_SPECIFIC',
        cardIds: [card.id],
        actorId: playerId,
        actorName,
        label: `✈️ เครื่องบินตระกูล ${code}`,
        targetInvestorId: card.investorId,
        targetInvestorCode: code,
      };
      ts.actionStack.push(act);
      engine.recomputeDealEffects(state);

      engine.addLog(
        state,
        `✈️ ${actorName} กดใช้ ${card.title} — ส่งป้ายตระกูล ${code} ไปเที่ยวแล้ว! (ใช้ STOP! ยกเลิกให้กลับมาใช้งานได้ทันที)`,
        'play'
      );
      io.to(roomId).emit('room:alert', {
        kind: 'travel',
        message: `✈️ ${actorName} ส่งป้ายตระกูล ${code} ไปเที่ยว! (ลง STOP! ยกเลิกได้)`,
      });
      return { ok: true, action: act, sound: 'travel' };
    }

    if (card.cardType === 'TRAVEL_WILD') {
      const targetInv = manifest.investors.find((i) => i.id === options.targetInvestorId);
      if (!targetInv) {
        return { ok: false, needTarget: 'travel_wild', error: 'กรุณาเลือกตัวละครเป้าหมาย (C/G/W/L/S/D) ที่จะส่งไปเที่ยว' };
      }
      pushUndo(roomEntry);
      card.zone = 'table';
      card.ownerId = null;
      card.lastOwnerId = playerId;
      card.stagedBy = null;
      card.used = true;
      card.faceUp = true;
      card.lockedBy = null;
      state.maxZIndex += 1;
      card.zIndex = state.maxZIndex;

      const act = {
        id: `act_${++ts.actionSeq}`,
        seq: ts.actionSeq,
        type: 'TRAVEL_WILD',
        cardIds: [card.id],
        actorId: playerId,
        actorName,
        label: `✈️ เครื่องบิน Wild → ${targetInv.code}`,
        targetInvestorId: targetInv.id,
        targetInvestorCode: targetInv.code,
      };
      ts.actionStack.push(act);
      engine.recomputeDealEffects(state);

      engine.addLog(
        state,
        `✈️ ${actorName} กดใช้ Travel Wild (?) ส่งป้ายตระกูล ${targetInv.code} (${targetInv.name}) ไปเที่ยวแล้ว! (ใช้ STOP! ยกเลิกได้)`,
        'play'
      );
      io.to(roomId).emit('room:alert', {
        kind: 'travel',
        message: `✈️ ${actorName} ใช้ Travel Wild ส่งตระกูล ${targetInv.code} ไปเที่ยว!`,
      });
      return { ok: true, action: act, sound: 'travel' };
    }

    if (card.cardType === 'CLAN') {
      pushUndo(roomEntry);
      card.zone = 'table';
      card.ownerId = null;
      card.lastOwnerId = playerId;
      card.stagedBy = null;
      card.used = true;
      card.faceUp = true;
      card.lockedBy = null;
      state.maxZIndex += 1;
      card.zIndex = state.maxZIndex;

      const code = card.investorCode || '?';
      const act = {
        id: `act_${++ts.actionSeq}`,
        seq: ts.actionSeq,
        type: 'CLAN',
        cardIds: [card.id],
        actorId: playerId,
        actorName,
        label: `🃏 ญาติตระกูล ${code}`,
        targetInvestorId: card.investorId || null,
        targetInvestorCode: code,
      };
      ts.actionStack.push(act);
      engine.recomputeDealEffects(state);

      engine.addLog(state, `🃏 ${actorName} กดใช้การ์ดญาติตระกูล ${code} เข้าร่วมดีลนี้แล้ว! (ใช้ STOP! ขัดได้)`, 'play');
      return { ok: true, action: act, sound: 'activate' };
    }

    if (card.cardType === 'RECRUITMENT') {
      const targetInv = manifest.investors.find((i) => i.id === options.targetInvestorId);
      if (!targetInv) {
        return { ok: false, needTarget: 'recruit', error: 'กรุณาเลือกตัวละคร (C/G/W/L/S/D) ที่ต้องการดึงด้วย Recruitment ×3' };
      }
      if (state.investorOwners[targetInv.id] === playerId) {
        return { ok: false, error: 'คุณถือครองป้ายตระกูลนี้อยู่แล้ว' };
      }

      // Gather 3 Recruitment cards (prefer this card + other staged Rec cards + hand Rec cards)
      const candidates = [];
      const seen = new Set();
      const addIfValid = (c) => {
        if (!c || c.type !== 'card' || c.cardType !== 'RECRUITMENT' || c.used || seen.has(c.id)) return;
        const ownedByPlayer = (c.zone === 'hand' && c.ownerId === playerId) || (c.zone === 'table' && c.stagedBy === playerId);
        if (ownedByPlayer) {
          seen.add(c.id);
          candidates.push(c);
        }
      };
      addIfValid(card);
      for (const o of Object.values(state.objects)) {
        if (o.zone === 'table' && o.stagedBy === playerId) addIfValid(o);
      }
      for (const o of Object.values(state.objects)) {
        if (o.zone === 'hand' && o.ownerId === playerId) addIfValid(o);
      }

      if (candidates.length < engine.RECRUITMENT_SET_SIZE) {
        return {
          ok: false,
          error: `ต้องมีการ์ด Recruitment ครบ 3 ใบจึงจะดึงตัวได้ (ตอนนี้มี ${candidates.length} ใบ)`,
        };
      }

      const chosen3 = candidates.slice(0, engine.RECRUITMENT_SET_SIZE);
      const prevOwnerId = state.investorOwners[targetInv.id] || null;
      const slot = engine.findOpenArenaSlot(state, 'active', chosen3.map((c) => c.id));
      const baseX = Math.min(73.5, Math.max(48.5, slot.x));
      const baseY = slot.y;

      pushUndo(roomEntry);
      chosen3.forEach((c, idx) => {
        c.zone = 'table';
        c.ownerId = null;
        c.lastOwnerId = playerId;
        c.stagedBy = null;
        c.faceUp = true;
        c.used = true;
        c.lockedBy = null;
        c.x = Number(Math.min(79.5, baseX + idx * 2.1).toFixed(2));
        c.y = baseY;
        state.maxZIndex += 1;
        c.zIndex = state.maxZIndex;
      });

      const act = {
        id: `act_${++ts.actionSeq}`,
        seq: ts.actionSeq,
        type: 'RECRUITMENT',
        cardIds: chosen3.map((c) => c.id),
        actorId: playerId,
        actorName,
        label: `🤝 Recruitment ×3 → ${targetInv.code}`,
        targetInvestorId: targetInv.id,
        targetInvestorCode: targetInv.code,
        prevOwnerId,
      };
      ts.actionStack.push(act);
      engine.recomputeDealEffects(state);

      const stillTraveling = ts.travelingClans.includes(targetInv.id);
      const prevOwner = prevOwnerId ? state.players[prevOwnerId] : null;
      const fromText = prevOwner ? `จาก ${prevOwner.name}` : 'จากป้ายว่างกลางโต๊ะ';
      const travelWarn = stillTraveling ? ' (⚠️ ป้ายนี้ยังติดสถานะ Travel อยู่จนจบดีลนี้!)' : '';

      engine.addLog(state, `🤝 ${actorName} ลงชุด Recruitment 3 ใบ ดึงป้าย ${targetInv.code} (${targetInv.name}) ${fromText} ถาวร!${travelWarn}`, 'play');
      io.to(roomId).emit('room:alert', {
        kind: prevOwner ? 'steal' : 'buy',
        buyerId: playerId,
        victimId: prevOwner ? prevOwner.id : null,
        message: `🤝 ${actorName} ใช้ Recruitment ×3 ดึงป้าย ${targetInv.code} ${fromText}!${travelWarn}`,
        victimMessage: prevOwner ? `⚠️ ${actorName} ใช้ Recruitment ×3 ดึงป้าย ${targetInv.code} ของคุณไป! (ลง STOP! ขัดได้)` : null,
      });
      return { ok: true, action: act, sound: 'activate' };
    }

    if (card.cardType === 'STOP') {
      const eligibleTargets = (ts.actionStack || []).filter((a) => {
        if (!a.isActive) return false;
        if (ts.phase === 'fail_pending') return a.type === 'STOP';
        return true;
      });
      if (eligibleTargets.length === 0) {
        return { ok: false, error: 'ไม่มีการ์ดอิทธิพลที่กำลังทำงานอยู่บนโต๊ะให้ STOP!' };
      }

      let targetAct = null;
      if (options.targetActionId) {
        targetAct = eligibleTargets.find((a) => a.id === options.targetActionId) || null;
        if (!targetAct) {
          return { ok: false, error: 'การ์ดเป้าหมายไม่ได้กำลังทำงานอยู่แล้ว (อาจถูก STOP ไปก่อนหน้า)' };
        }
      } else {
        targetAct = eligibleTargets[eligibleTargets.length - 1];
      }

      pushUndo(roomEntry);
      card.zone = 'table';
      card.ownerId = null;
      card.lastOwnerId = playerId;
      card.stagedBy = null;
      card.used = true;
      card.faceUp = true;
      card.lockedBy = null;
      state.maxZIndex += 1;
      card.zIndex = state.maxZIndex;

      const stopAct = {
        id: `act_${++ts.actionSeq}`,
        seq: ts.actionSeq,
        type: 'STOP',
        cardIds: [card.id],
        actorId: playerId,
        actorName,
        label: `🛑 STOP! (${targetAct.label})`,
        targetActionId: targetAct.id,
        targetSummary: `${targetAct.label} โดย ${targetAct.actorName}`,
      };
      ts.actionStack.push(stopAct);
      engine.recomputeDealEffects(state);

      let outcomeMsg = '';
      if (targetAct.type === 'TRAVEL_SPECIFIC' || targetAct.type === 'TRAVEL_WILD') {
        const stillTrav = ts.travelingClans.includes(targetAct.targetInvestorId);
        outcomeMsg = stillTrav
          ? `🛑 ${actorName} ใช้ STOP! ยกเลิกเครื่องบิน ${targetAct.targetInvestorCode} ของ ${targetAct.actorName} (ยังมีเครื่องบินใบอื่นค้างอยู่)`
          : `🛑 ${actorName} ใช้ STOP! ยกเลิกเครื่องบินตระกูล ${targetAct.targetInvestorCode} สำเร็จ! ตระกูล ${targetAct.targetInvestorCode} กลับมาใช้งานได้ทันที!`;
      } else if (targetAct.type === 'IM_THE_BOSS') {
        const curBoss = ts.currentBossId && state.players[ts.currentBossId] ? state.players[ts.currentBossId].name : 'บอสเดิม';
        outcomeMsg = `🛑 ${actorName} ใช้ STOP! ยกเลิก I'm the BOSS! ของ ${targetAct.actorName} — ตำแหน่งบอสกลับไปที่ 👑 ${curBoss}!`;
      } else if (targetAct.type === 'RECRUITMENT') {
        const restoredOwnerId = state.investorOwners[targetAct.targetInvestorId];
        const restoredName = restoredOwnerId && state.players[restoredOwnerId] ? state.players[restoredOwnerId].name : 'ป้ายว่างกลางโต๊ะ';
        outcomeMsg = `🛑 ${actorName} ใช้ STOP! ยกเลิก Recruitment ×3 ของ ${targetAct.actorName} — คืนป้ายตระกูล ${targetAct.targetInvestorCode} ให้ ${restoredName}!`;
      } else if (targetAct.type === 'CLAN') {
        outcomeMsg = `🛑 ${actorName} ใช้ STOP! ยกเลิกการ์ดญาติตระกูล ${targetAct.targetInvestorCode} ของ ${targetAct.actorName} แล้ว!`;
      } else if (targetAct.type === 'STOP') {
        outcomeMsg = `🛑 ${actorName} ซ้อน STOP! ยกเลิก STOP! ของ ${targetAct.actorName} — เอฟเฟกต์ก่อนหน้ากลับมาทำงานอีกครั้ง!`;
      } else {
        outcomeMsg = `🛑 ${actorName} ใช้ STOP! ยกเลิก ${targetAct.label} ของ ${targetAct.actorName} แล้ว!`;
      }

      engine.addLog(state, outcomeMsg, 'play');
      io.to(roomId).emit('room:alert', {
        kind: 'stop',
        message: outcomeMsg,
      });
      return { ok: true, action: stopAct, sound: 'stop' };
    }

    return { ok: false, error: 'ไม่รู้จักชนิดการ์ดนี้' };
  }

  // ==================== STAGE / PLAY INFLUENCE CARD FROM HAND (SECTION 6) ====================
  socket.on('hand:playCard', ({ cardId, x, y, toDiscard, activate = false, targetInvestorId, targetActionId } = {}, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId || !cardId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    const card = state.objects[cardId];
    if (!card || card.type !== 'card' || card.zone !== 'hand' || card.ownerId !== playerId) return;

    const player = state.players[playerId];
    const actorName = player ? player.name : 'Player';
    const ts = ensureTurnState(state);
    const hasCoords = Number.isFinite(Number(x)) && Number.isFinite(Number(y)) && x !== null && y !== null;
    const autoSlot = !hasCoords ? engine.findOpenArenaSlot(state, activate ? 'active' : 'staged') : null;
    const nx = Math.max(2, Math.min(98, hasCoords ? Number(x) : autoSlot.x));
    const ny = Math.max(2, Math.min(98, hasCoords ? Number(y) : autoSlot.y));
    const dropOnDiscard = Boolean(toDiscard) || (hasCoords && isInsideZone(nx, ny, engine.DISCARD_ZONE));

    // Case 1: Discarding excess cards (Hand Cycling > 12)
    if (ts.phase === 'discard_excess') {
      const activePid = getCurrentTurnPlayerId(state);
      if (activePid !== playerId) {
        if (typeof ack === 'function') ack({ ok: false, error: 'รอเจ้าของเทิร์นทิ้งการ์ดเกิน 12 ใบให้เสร็จก่อน' });
        return;
      }
      if (!dropOnDiscard) {
        if (typeof ack === 'function') ack({ ok: false, error: 'กรุณาลากการ์ดลงกองทิ้ง (หรือคลิกการ์ดเพื่อทิ้ง) ให้เหลือ 12 ใบ' });
        return;
      }
      pushUndo(roomEntry);
      card.zone = 'discard';
      card.ownerId = null;
      engine.resetCardTransientState(card);
      card.used = true;
      card.faceUp = true;
      card.x = engine.DISCARD_ZONE.x;
      card.y = engine.DISCARD_ZONE.y;
      state.maxZIndex += 1;
      card.zIndex = state.maxZIndex;
      state.discardOrder.push(card.id);

      const remaining = engine.getPlayerHandCount(state, playerId);
      engine.addLog(state, `🗑️ ${actorName} ทิ้งการ์ดเกินลิมิต (${card.title}) — เหลือ ${remaining}/${engine.MAX_HAND_SIZE} ใบ`, 'discard');

      if (remaining <= engine.MAX_HAND_SIZE) {
        checkHandLimitOrAdvanceTurn(roomId, state, `${actorName} ทิ้งครบ 12 ใบแล้ว`);
      } else {
        ts.discardRequired = remaining - engine.MAX_HAND_SIZE;
      }
      db.saveRoomDebounced(roomId, state);
      broadcastRoomState(roomId, 'card_place');
      if (typeof ack === 'function') ack({ ok: true });
      return;
    }

    // Case 2: Discard drop during negotiation
    if (dropOnDiscard) {
      if (ts.phase !== 'negotiation') {
        if (typeof ack === 'function') ack({ ok: false, error: 'ทิ้งการ์ดได้เฉพาะตอนทิ้งการ์ดเกินลิมิตหรือช่วงเจรจาเท่านั้น' });
        return;
      }
      pushUndo(roomEntry);
      card.zone = 'discard';
      card.ownerId = null;
      card.lastOwnerId = playerId;
      engine.resetCardTransientState(card);
      card.used = true;
      card.faceUp = true;
      card.x = engine.DISCARD_ZONE.x;
      card.y = engine.DISCARD_ZONE.y;
      state.maxZIndex += 1;
      card.zIndex = state.maxZIndex;
      state.discardOrder.push(card.id);
      engine.addLog(state, `${actorName} ทิ้งการ์ด ${card.title} ลงกองทิ้ง`, 'discard');
      db.saveRoomDebounced(roomId, state);
      broadcastRoomState(roomId, 'card_place');
      if (typeof ack === 'function') ack({ ok: true });
      return;
    }

    // Case 3: Play Window Check
    if (ts.phase === 'fail_pending') {
      if (card.cardType !== 'IM_THE_BOSS' && card.cardType !== 'STOP') {
        if (typeof ack === 'function') {
          ack({ ok: false, error: "ช่วงดีลกำลังล่ม วางได้เฉพาะการ์ด I'm the Boss! (ชิงบอสทำต่อ) หรือ STOP! ซ้อนเท่านั้น" });
        }
        return;
      }
    } else if (ts.phase !== 'negotiation') {
      if (typeof ack === 'function') {
        ack({ ok: false, error: '🔒 กฎเกม: ลงการ์ดอิทธิพลได้เฉพาะในช่วงเจรจาดีล (หลังทอยเต๋าเปิดดีล) เท่านั้น!' });
      }
      return;
    }

    // Option A: Immediate activation (when player explicitly clicks "ลงและใช้ทันที")
    if (activate === true) {
      card.x = nx;
      card.y = ny;
      const res = activateTableCard(roomId, roomEntry, state, playerId, card, { targetInvestorId, targetActionId });
      if (!res.ok) {
        if (typeof ack === 'function') ack(res);
        return;
      }
      db.saveRoomDebounced(roomId, state);
      broadcastRoomState(roomId, res.sound || 'card_place');
      if (typeof ack === 'function') ack({ ok: true, activated: true, actionId: res.action?.id });
      return;
    }

    // Option B (DEFAULT): Stage card on table face-up so player manually presses "ใช้การ์ด" or takes it back to hand!
    pushUndo(roomEntry);
    state.maxZIndex += 1;
    card.zone = 'table';
    card.ownerId = null;
    card.lastOwnerId = playerId;
    card.lockedBy = null;
    card.faceUp = true;
    engine.resetCardTransientState(card);
    card.used = false;
    card.stagedBy = playerId;
    card.x = nx;
    card.y = ny;
    card.zIndex = state.maxZIndex;

    engine.addLog(state, `📋 ${actorName} วางการ์ด ${card.title} โชว์บนโต๊ะ (รอกด "ใช้การ์ด" หรือเก็บขึ้นมือได้)`, 'card');
    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, 'card_place');
    if (typeof ack === 'function') ack({ ok: true, staged: true });
  });

  // ==================== MANUAL CARD ACTIVATION, RETURN TO HAND & AUTO-TIDY ====================
  socket.on('card:activate', ({ cardId, targetInvestorId, targetActionId } = {}, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId || !cardId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    const card = state.objects[cardId];
    if (!card || card.type !== 'card' || card.zone !== 'table') {
      if (typeof ack === 'function') ack({ ok: false, error: 'ไม่พบการ์ดบนโต๊ะ' });
      return;
    }
    if (card.used) {
      if (typeof ack === 'function') ack({ ok: false, error: 'การ์ดใบนี้ถูกกดใช้ไปแล้ว' });
      return;
    }
    const player = state.players[playerId];
    if (card.stagedBy !== playerId && !(player && player.isHost)) {
      if (typeof ack === 'function') ack({ ok: false, error: 'กดใช้ได้เฉพาะการ์ดที่ตัวเองวางไว้เท่านั้น' });
      return;
    }

    const ownerPid = card.stagedBy || playerId;
    const res = activateTableCard(roomId, roomEntry, state, ownerPid, card, { targetInvestorId, targetActionId });
    if (!res.ok) {
      if (typeof ack === 'function') ack(res);
      return;
    }
    // If the activated non-Recruitment card was sitting in the top staging area, move it cleanly to the Active Arena row!
    if (card.cardType !== 'RECRUITMENT' && card.y < 53 && card.x >= 44 && card.x <= 83) {
      const slot = engine.findOpenArenaSlot(state, 'active', [card.id]);
      card.x = slot.x;
      card.y = slot.y;
    }
    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, res.sound || 'activate');
    if (typeof ack === 'function') ack({ ok: true, actionId: res.action?.id });
  });

  socket.on('card:returnToHand', ({ cardId } = {}, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId || !cardId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    const card = state.objects[cardId];
    if (!card || card.type !== 'card' || card.zone !== 'table') {
      if (typeof ack === 'function') ack({ ok: false, error: 'ไม่พบการ์ดบนโต๊ะ' });
      return;
    }
    if (card.used) {
      if (typeof ack === 'function') ack({ ok: false, error: '🔒 การ์ดที่กดใช้แล้วห้ามเก็บขึ้นมือเด็ดขาด!' });
      return;
    }
    const player = state.players[playerId];
    if (card.stagedBy !== playerId && !(player && player.isHost)) {
      if (typeof ack === 'function') ack({ ok: false, error: 'เก็บขึ้นมือได้เฉพาะการ์ดที่ตัวเองวางไว้เท่านั้น' });
      return;
    }
    const returnOwnerId = card.stagedBy || playerId;
    if (!state.players[returnOwnerId]) {
      if (typeof ack === 'function') ack({ ok: false, error: 'ไม่พบเจ้าของการ์ด' });
      return;
    }

    pushUndo(roomEntry);
    card.zone = 'hand';
    card.ownerId = returnOwnerId;
    card.lastOwnerId = returnOwnerId;
    card.faceUp = false;
    card.lockedBy = null;
    engine.resetCardTransientState(card);

    engine.addLog(state, `↩ ${player ? player.name : 'Player'} เก็บการ์ด ${card.title} กลับขึ้นมือ`, 'card');
    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, 'card_draw');
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('table:tidy', (_payload, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    pushUndo(roomEntry);
    const count = engine.tidyArenaObjects(state);
    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, 'card_flip');
    if (typeof ack === 'function') ack({ ok: true, count });
  });

  // ==================== MANUAL TRAVEL TOGGLE (HOST / EMERGENCY OVERRIDE) ====================
  socket.on('investor:toggleTravel', ({ investorId } = {}, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId || !investorId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    const ts = ensureTurnState(state);
    if (ts.phase !== 'negotiation') {
      if (typeof ack === 'function') ack({ ok: false, error: 'ปรับสถานะ Travel ได้เฉพาะช่วงเจรจาดีลเท่านั้น' });
      return;
    }
    const inv = engine.getManifest().investors.find((i) => i.id === investorId);
    if (!inv) return;

    const isFromAction = (ts.actionStack || []).some(
      (a) => (a.type === 'TRAVEL_SPECIFIC' || a.type === 'TRAVEL_WILD') && a.isActive && a.targetInvestorId === investorId
    );
    const player = state.players[playerId];
    if (isFromAction) {
      if (typeof ack === 'function') {
        ack({ ok: false, error: `ป้ายตระกูล ${inv.code} ติด Travel จากการ์ดเครื่องบิน — ใช้การ์ด 🛑 STOP! เพื่อยกเลิกได้เลย!` });
      }
      return;
    }

    pushUndo(roomEntry);
    const idx = ts.manualTravelingClans.indexOf(investorId);
    const actor = player;
    if (idx === -1) {
      ts.manualTravelingClans.push(investorId);
      engine.addLog(state, `✈️ ${actor?.name || 'Player'} ติดสถานะ Travel ให้ป้ายตระกูล ${inv.code} (ไปเที่ยวในดีลนี้)`, 'play');
    } else {
      ts.manualTravelingClans.splice(idx, 1);
      engine.addLog(state, `✅ ${actor?.name || 'Player'} ปลดสถานะ Travel ป้ายตระกูล ${inv.code}`, 'play');
    }
    engine.recomputeDealEffects(state);
    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, 'card_flip');
    if (typeof ack === 'function') ack({ ok: true });
  });

  // ==================== INVESTOR PLACE / RECALL / RECRUITMENT ×3 ====================
  socket.on('investor:placeOnTable', ({ investorId, x, y } = {}, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId || !investorId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    if (!state.investorOwners || state.investorOwners[investorId] !== playerId) {
      if (typeof ack === 'function') ack({ ok: false, error: 'วางโชว์บนโต๊ะได้เฉพาะป้ายตระกูลที่คุณถือครองอยู่เท่านั้น' });
      return;
    }
    const ts = ensureTurnState(state);
    if (ts.travelingClans.includes(investorId)) {
      if (typeof ack === 'function') ack({ ok: false, error: '✈️ ป้ายตระกูลนี้ติดสถานะ Travel (ไปเที่ยว) ร่วมดีลปัจจุบันไม่ได้! (ใช้ STOP! ยกเลิกเครื่องบินก่อน)' });
      return;
    }
    const inv = engine.getManifest().investors.find((i) => i.id === investorId);
    if (!inv) return;

    const hasCoords = Number.isFinite(Number(x)) && Number.isFinite(Number(y)) && x !== null && y !== null;
    const slot = !hasCoords ? engine.findOpenArenaSlot(state, 'investor', [inv.id]) : null;
    pushUndo(roomEntry);
    state.maxZIndex += 1;
    state.objects[inv.id] = {
      id: inv.id,
      type: 'investor',
      code: inv.code,
      title: inv.label,
      frontImage: inv.path,
      backImage: inv.path,
      ownerId: playerId,
      zone: 'table',
      faceUp: true,
      x: Math.max(4, Math.min(96, hasCoords ? Number(x) : slot.x)),
      y: Math.max(6, Math.min(94, hasCoords ? Number(y) : slot.y)),
      zIndex: state.maxZIndex,
      lockedBy: null,
    };
    const player = state.players[playerId];
    engine.addLog(state, `👤 ${player ? player.name : 'Player'} วางป้ายตระกูล ${inv.code} (${inv.name}) โชว์ร่วมดีล`, 'play');
    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, 'card_place');
    if (typeof ack === 'function') ack({ ok: true });
  });

  // Recruitment ×3 (STRICT: Play Window = negotiation only; preserves Travel status on the tile; STOPpable!)
  socket.on('investor:claim', ({ investorId, payRecruitment = true } = {}, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId || !investorId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    const inv = engine.getManifest().investors.find((i) => i.id === investorId);
    if (!inv) return;

    const player = state.players[playerId];
    const actorName = player ? player.name : 'Player';
    const prevOwnerId = state.investorOwners[investorId] || null;
    if (prevOwnerId === playerId) {
      if (typeof ack === 'function') ack({ ok: false, error: 'คุณถือครองป้ายตระกูลนี้อยู่แล้ว' });
      return;
    }

    const ts = ensureTurnState(state);
    const mustPay = payRecruitment !== false || !(player && player.isHost);
    if (mustPay) {
      if (ts.phase !== 'negotiation') {
        if (typeof ack === 'function') ack({ ok: false, error: '🔒 ใช้การ์ด Recruitment ×3 ดึงตัวได้เฉพาะในช่วงเจรจาดีลเท่านั้น!' });
        return;
      }
      const anyRec = Object.values(state.objects).find(
        (o) =>
          o.type === 'card' &&
          o.cardType === 'RECRUITMENT' &&
          !o.used &&
          ((o.zone === 'table' && o.stagedBy === playerId) || (o.zone === 'hand' && o.ownerId === playerId))
      );
      if (!anyRec) {
        if (typeof ack === 'function') ack({ ok: false, error: 'ต้องมีการ์ด Recruitment ครบ 3 ใบจึงจะดึงตัวได้ (ตอนนี้มี 0 ใบ)' });
        return;
      }
      const res = activateTableCard(roomId, roomEntry, state, playerId, anyRec, { targetInvestorId: investorId });
      if (!res.ok) {
        if (typeof ack === 'function') ack(res);
        return;
      }
      db.saveRoomDebounced(roomId, state);
      broadcastRoomState(roomId, res.sound || 'activate');
      if (typeof ack === 'function') ack({ ok: true, actionId: res.action?.id });
      return;
    }

    // Host manual table override
    pushUndo(roomEntry);
    state.investorOwners[investorId] = playerId;
    if (ts.initialInvestorOwners) {
      ts.hostOwnerOverrides[investorId] = playerId;
    }
    delete state.objects[investorId];
    engine.addLog(state, `👑 [Host] ${actorName} จัดสรรป้าย ${inv.code} (${inv.name})`, 'play');
    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, 'card_place');
    if (typeof ack === 'function') ack({ ok: true });
  });

  // ==================== CLOSE DEAL WITH MILLION-BAHT PAYOUT (SECTION 5 & 7) ====================
  socket.on('deal:closeCurrent', ({ amountsM, shares } = {}, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    const player = state.players[playerId];
    const ts = ensureTurnState(state);

    const canClose = ts.currentBossId === playerId || (player && player.isHost);
    if (!canClose) {
      const boss = ts.currentBossId ? state.players[ts.currentBossId] : null;
      if (typeof ack === 'function') {
        ack({ ok: false, error: `เฉพาะบอสคนปัจจุบัน (${boss ? boss.name : 'Boss'}) หรือหัวห้องเท่านั้นที่กดปิดดีลได้` });
      }
      return;
    }
    if (ts.phase !== 'negotiation') {
      if (typeof ack === 'function') ack({ ok: false, error: 'ปิดดีลได้เฉพาะตอนกำลังเจรจาดีลอยู่เท่านั้น' });
      return;
    }
    if (state.bossSpaceIndex < 0 || engine.isSpaceClosed(state, state.bossSpaceIndex)) {
      if (typeof ack === 'function') ack({ ok: false, error: 'ช่องนี้ปิดดีลไปแล้ว ไม่สามารถปิดซ้ำได้' });
      return;
    }

    const deal = engine.getNextOpenDeal(state);
    if (!deal) {
      if (typeof ack === 'function') ack({ ok: false, error: 'ปิดดีลครบทั้ง 15 ใบแล้ว!' });
      return;
    }
    const sp = engine.BOARD_SPACES[state.bossSpaceIndex];
    const totalPotM = sp.shares * deal.shareValue;

    // Validate payout split: accepts either direct `amountsM` (millions of Baht) OR legacy integer `shares`!
    const payoutPlan = [];
    let totalAllocatedM = 0;

    if (amountsM && typeof amountsM === 'object') {
      for (const pid of state.playerOrder) {
        const valM = Number(amountsM[pid] || 0);
        if (!Number.isInteger(valM) || valM < 0) {
          if (typeof ack === 'function') {
            ack({ ok: false, error: 'จำนวนเงินต้องเป็นจำนวนเต็มล้านบาท (0, 1, 2, ... ล้านบาท)' });
          }
          return;
        }
        totalAllocatedM += valM;
        if (valM > 0 && state.players[pid]) {
          payoutPlan.push({ player: state.players[pid], amountM: valM });
        }
      }
      if (totalAllocatedM !== totalPotM) {
        if (typeof ack === 'function') {
          ack({
            ok: false,
            error: `ต้องแบ่งเงินให้ครบ ${engine.formatBahtM(totalPotM)} พอดี (ตอนนี้รวมได้ ${engine.formatBahtM(totalAllocatedM)})`,
          });
        }
        return;
      }
    } else {
      const rawShares = shares || {};
      let totalShares = 0;
      for (const pid of state.playerOrder) {
        const val = Number(rawShares[pid] || 0);
        if (!Number.isInteger(val) || val < 0) {
          if (typeof ack === 'function') ack({ ok: false, error: 'จำนวนหุ้นต้องเป็นจำนวนเต็มบวกหรือ 0 เท่านั้น' });
          return;
        }
        totalShares += val;
        if (val > 0 && state.players[pid]) {
          const amountM = val * deal.shareValue;
          totalAllocatedM += amountM;
          payoutPlan.push({ player: state.players[pid], amountM });
        }
      }
      if (totalShares !== sp.shares) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: `ต้องแบ่งให้ครบ ${engine.formatBahtM(totalPotM)} (${sp.shares} หุ้น)` });
        }
        return;
      }
    }

    pushUndo(roomEntry);

    // Step 1 & 2: Distribute Secret Money Cards automatically!
    const payoutLogParts = [];
    for (const item of payoutPlan) {
      engine.addCashOptimal(item.player, item.amountM);
      payoutLogParts.push(`${item.player.name} ${engine.formatBahtM(item.amountM)}`);
    }

    // Step 3: Permanently lock board space with Deal Tile
    state.closedSpaces[sp.idx] = deal.dealNumber;
    deal.x = sp.x;
    deal.y = sp.y;
    deal.faceUp = false;
    deal.lockedBy = null;
    state.maxZIndex += 1;
    deal.zIndex = state.maxZIndex;
    if (state.objects['boss_pawn']) {
      state.maxZIndex += 1;
      state.objects['boss_pawn'].zIndex = state.maxZIndex;
    }

    // Step 4: Discard ALL activated table cards, return unactivated staged cards to owners, clear Travel
    const bossName = ts.currentBossId && state.players[ts.currentBossId] ? state.players[ts.currentBossId].name : player.name;
    const { discardedCount, returnedStagedCount } = sweepDealTableAndClearTravel(state);
    ts.closedDealNumber = deal.dealNumber;

    engine.addLog(
      state,
      `🤝 ปิดดีล #${deal.dealNumber} สำเร็จที่ ${sp.label} (บอส: ${bossName} • รวม ${engine.formatBahtM(totalPotM)}) — จ่ายลับ: ${payoutLogParts.join(', ')}${discardedCount ? ` • ทิ้งการ์ดใช้แล้ว ${discardedCount} ใบ` : ''}${returnedStagedCount ? ` • คืนการ์ดยังไม่กดใช้ ${returnedStagedCount} ใบ` : ''}`,
      'deal'
    );

    // Step 5: Endgame Check (Deals #10–#15)
    if (deal.dealNumber === 15) {
      engine.finalizeGameAndComputeWinners(state);
      io.to(roomId).emit('room:alert', { kind: 'reveal', message: '🏆 ปิดดีล #15 สำเร็จ — เกมจบแล้ว! เปิดยอดเงินตัดสินผู้ชนะ!' });
      db.saveRoomDebounced(roomId, state);
      broadcastRoomState(roomId, 'reveal');
      if (typeof ack === 'function') ack({ ok: true, dealNumber: 15, gameEnded: true });
      return;
    }

    if (deal.dealNumber >= 10) {
      ts.phase = 'endgame_check';
      ts.endgameCheckPending = true;
      const maxFace = deal.dealNumber - 9;
      engine.addLog(
        state,
        `🎲 ดีล #${deal.dealNumber} ปิดแล้ว! กด "🎲 ทอยเช็คจบเกม" (ออก 1${maxFace > 1 ? `–${maxFace}` : ''} จบเกมทันที!)`,
        'dice'
      );
      db.saveRoomDebounced(roomId, state);
      broadcastRoomState(roomId, 'cash');
      if (typeof ack === 'function') ack({ ok: true, dealNumber: deal.dealNumber, isEndgameCheck: true });
      return;
    }

    // Step 6: Deals #1–#9 -> Check Hand Limit & advance turn from ORIGINAL Active Player!
    checkHandLimitOrAdvanceTurn(roomId, state, `ปิดดีล #${deal.dealNumber} สำเร็จ`);
    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, 'cash');
    if (typeof ack === 'function') ack({ ok: true, dealNumber: deal.dealNumber, autoEnded: true });
  });

  // ==================== DEAL FAILED + LAST-CHANCE BOSS STEAL (SECTION 7 & EDGE CASE #3) ====================
  socket.on('deal:declareFail', (_payload, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    const player = state.players[playerId];
    const ts = ensureTurnState(state);

    if (ts.phase !== 'negotiation') {
      if (typeof ack === 'function') ack({ ok: false, error: 'ประกาศดีลล่มได้เฉพาะช่วงเจรจาเท่านั้น' });
      return;
    }
    if (ts.currentBossId !== playerId && !(player && player.isHost)) {
      if (typeof ack === 'function') ack({ ok: false, error: 'เฉพาะบอสคนปัจจุบันหรือหัวห้องเท่านั้นที่ประกาศล้มดีลได้' });
      return;
    }

    pushUndo(roomEntry);
    ts.hadDeclaredFail = true;
    ts.phase = 'fail_pending';
    const bossName = ts.currentBossId && state.players[ts.currentBossId] ? state.players[ts.currentBossId].name : player.name;
    engine.addLog(
      state,
      `⚠️ บอส ${bossName} ประกาศล้มดีล! (จังหวะสุดท้าย: ใครมีการ์ด I'm the Boss! ลงโต๊ะแล้วกดใช้ชิงบอสทำต่อได้เลย หรือกด "ยืนยันดีลล่ม")`,
      'dice'
    );
    io.to(roomId).emit('room:alert', {
      kind: 'deal_failed',
      message: `⚠️ บอส ${bossName} ประกาศล้มดีล! มีใครจะลง 👑 I'm the Boss! ชิงทำต่อไหม?`,
    });

    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, 'shuffle');
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('deal:confirmFail', (_payload, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    const player = state.players[playerId];
    const ts = ensureTurnState(state);

    if (ts.phase !== 'fail_pending') {
      if (typeof ack === 'function') ack({ ok: false, error: 'กรุณากดประกาศล้มดีลก่อนเพื่อให้เพื่อนมีจังหวะชิงบอส' });
      return;
    }
    if (ts.currentBossId !== playerId && !(player && player.isHost)) {
      if (typeof ack === 'function') ack({ ok: false, error: 'เฉพาะบอสคนปัจจุบันหรือหัวห้องเท่านั้นที่กดยืนยันดีลล่มได้' });
      return;
    }

    pushUndo(roomEntry);
    // CRITICAL RULE 7 Case 2 & Edge Case #6: Discard ALL activated Influence cards (NONE returned!), return unactivated staged cards, keep space OPEN!
    const { discardedCount, returnedStagedCount } = sweepDealTableAndClearTravel(state);
    const sp = state.bossSpaceIndex >= 0 ? engine.BOARD_SPACES[state.bossSpaceIndex] : null;

    engine.addLog(
      state,
      `💥 ดีลล่มที่ ${sp ? sp.label : 'กระดาน'} — ไม่มีใครได้เงิน, ทิ้งการ์ดใช้แล้ว ${discardedCount} ใบ${returnedStagedCount ? ` (คืนการ์ดยังไม่กดใช้ ${returnedStagedCount} ใบ)` : ''}, ช่องยังเปิดอยู่และดีลเดิมยังคงอยู่ (ไม่ทอยเช็คจบเกม)`,
      'dice'
    );

    checkHandLimitOrAdvanceTurn(roomId, state, '💥 ดีลล่ม');
    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, 'shuffle');
    if (typeof ack === 'function') ack({ ok: true, discardedCount, returnedStagedCount });
  });

  // ==================== END GAME DICE CHECK (SECTION 8: DEALS #10–#14) ====================
  socket.on('dice:endgameCheck', (_payload, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    const player = state.players[playerId];
    const ts = ensureTurnState(state);
    const activePid = getCurrentTurnPlayerId(state);

    if (!ts.endgameCheckPending || !ts.closedDealNumber) {
      if (typeof ack === 'function') ack({ ok: false, error: 'ไม่มีเงื่อนไขทอยเช็คจบเกมในขณะนี้' });
      return;
    }
    const allowed = playerId === ts.currentBossId || playerId === activePid || (player && player.isHost);
    if (!allowed) {
      if (typeof ack === 'function') ack({ ok: false, error: 'เฉพาะบอสที่ปิดดีล เจ้าของเทิร์น หรือหัวห้องเท่านั้นที่ทอยเช็คจบเกมได้' });
      return;
    }

    pushUndo(roomEntry);
    const dealNum = ts.closedDealNumber;
    const maxEndVal = Math.min(5, Math.max(1, dealNum - 9)); // #10->1 .. #14->5
    const value = crypto.randomInt(1, 7);
    const actorName = player ? player.name : 'Player';

    state.dice = { value, rolledBy: actorName, rolledAt: Date.now(), rollSeq: (state.dice.rollSeq || 0) + 1 };
    ts.endgameCheckPending = false;

    const ended = value <= maxEndVal;
    const rangeText = maxEndVal === 1 ? '1' : `1–${maxEndVal}`;
    if (ended) {
      engine.addLog(state, `🎲 ${actorName} ทอยเช็คจบเกม (ดีล #${dealNum}) ได้ ${value} (เงื่อนไข ${rangeText}) → จบเกมทันที!`, 'reveal');
      engine.finalizeGameAndComputeWinners(state);
    } else {
      engine.addLog(state, `🎲 ${actorName} ทอยเช็คจบเกม (ดีล #${dealNum}) ได้ ${value} (เงื่อนไข ${rangeText}) → รอด! เล่นต่อ`, 'dice');
      checkHandLimitOrAdvanceTurn(roomId, state, `รอดจบเกม (ทอยได้ ${value})`);
    }

    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, ended ? 'reveal' : 'dice');
    if (typeof ack === 'function') ack({ ok: true, value, ended, rangeText });
  });

  // ==================== OBJECT FLIP, UNDO, BANK 1:1 CHANGE ONLY (NO SIDE PAYMENTS!) ====================
  socket.on('object:flip', ({ objectId } = {}) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId || !objectId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    const obj = state.objects[objectId];
    if (!obj || obj.zone !== 'table' || obj.type !== 'card') return; // Locked deal tiles cannot be unflipped!
    if (obj.lockedBy && obj.lockedBy !== playerId) return;

    pushUndo(roomEntry);
    obj.faceUp = !obj.faceUp;
    state.maxZIndex += 1;
    obj.zIndex = state.maxZIndex;
    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, 'card_flip');
  });

  socket.on('game:undo', () => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry || roomEntry.undoStack.length === 0) return;
    const { state } = roomEntry;
    const player = state.players[playerId];
    const snap = roomEntry.undoStack.pop();
    engine.applyUndoSnapshot(state, snap);
    engine.addLog(state, `${player ? player.name : 'Player'} กด Undo ย้อนกลับ 1 สเต็ป`, 'undo');
    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId, 'card_flip');
  });

  // Secret Wallet 1:1 bank change ONLY (No player-to-player side payments!)
  socket.on('bank:action', (payload = {}, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    const player = state.players[playerId];
    if (!player) return;

    if (payload.action === 'exchange') {
      const presets = {
        break_10_to_5s: { take: { 10: 1 }, give: { 5: 2 } },
        break_5_to_221: { take: { 5: 1 }, give: { 2: 2, 1: 1 } },
        break_2_to_1s: { take: { 2: 1 }, give: { 1: 2 } },
        combine_5s_to_10: { take: { 5: 2 }, give: { 10: 1 } },
        combine_1s_to_5: { take: { 1: 5 }, give: { 5: 1 } },
      };
      const rule = presets[payload.preset];
      if (!rule) return;
      for (const [d, need] of Object.entries(rule.take)) {
        if ((player.cash[d] || 0) < need) {
          if (typeof ack === 'function') ack({ ok: false, error: 'แบงก์ไม่พอสำหรับแลกทอน' });
          return;
        }
      }
      pushUndo(roomEntry);
      for (const [d, need] of Object.entries(rule.take)) player.cash[d] -= need;
      for (const [d, add] of Object.entries(rule.give)) player.cash[d] = (player.cash[d] || 0) + add;
      db.saveRoomDebounced(roomId, state);
      broadcastRoomState(roomId, 'cash');
      if (typeof ack === 'function') ack({ ok: true });
      return;
    }

    if (typeof ack === 'function') {
      ack({ ok: false, error: '🚫 กฎห้ามจ่ายเงินนอกรอบ: ไม่สามารถโอนหรือเบิกเงินเองได้ เงินเข้าอัตโนมัติจากการปิดดีลเท่านั้น' });
    }
  });

  // ==================== ROOM LEAVE & HOST CLOSE ====================
  socket.on('room:leave', (_payload, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId) {
      if (typeof ack === 'function') ack({ ok: true, roomClosed: false });
      return;
    }
    const roomEntry = rooms.get(roomId);
    socket.leave(roomId);
    socket.data.roomId = null;
    socket.data.playerId = null;

    if (!roomEntry) {
      if (typeof ack === 'function') ack({ ok: true, roomClosed: true });
      return;
    }

    const { state } = roomEntry;
    const removedName = removePlayerFromRoom(state, playerId);
    socket.to(roomId).emit('cursor:remove', { playerId });

    const remainingConnected = getConnectedCount(state);
    if (remainingConnected === 0 || state.playerOrder.length === 0) {
      destroyRoom(roomId);
      if (typeof ack === 'function') ack({ ok: true, roomClosed: true });
      return;
    }

    engine.addLog(state, `🚪 ${removedName} ออกจากห้องแล้ว`, 'system');
    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId);
    if (typeof ack === 'function') ack({ ok: true, roomClosed: false });
  });

  socket.on('room:close', (_payload, ack) => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId) {
      if (typeof ack === 'function') ack({ ok: false, error: 'ไม่พบห้องปัจจุบัน' });
      return;
    }
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) {
      if (typeof ack === 'function') ack({ ok: true });
      return;
    }
    const { state } = roomEntry;
    const player = state.players[playerId];
    if (!player || !player.isHost) {
      if (typeof ack === 'function') ack({ ok: false, error: 'เฉพาะหัวห้อง (Host) เท่านั้นที่ปิดห้องได้' });
      return;
    }

    const hostName = player.name;
    io.to(roomId).emit('room:closed', {
      roomId,
      closedBy: hostName,
      message: `🚪 ${hostName} (Host) ปิดห้องนี้แล้ว กำลังกลับหน้า Board Game Hub...`,
    });

    const roomSockets = io.sockets.adapter.rooms.get(roomId);
    if (roomSockets) {
      for (const sid of Array.from(roomSockets)) {
        const s = io.sockets.sockets.get(sid);
        if (s) {
          s.leave(roomId);
          s.data.roomId = null;
          s.data.playerId = null;
        }
      }
    }

    destroyRoom(roomId);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('disconnect', () => {
    const { roomId, playerId } = socket.data;
    if (!roomId || !playerId) return;
    const roomEntry = rooms.get(roomId);
    if (!roomEntry) return;
    const { state } = roomEntry;
    const player = state.players[playerId];
    if (player) {
      player.connected = false;
      engine.addLog(state, `${player.name} ออกจากโต๊ะชั่วคราว`, 'system');
    }
    for (const obj of Object.values(state.objects)) {
      if (obj.lockedBy === playerId) obj.lockedBy = null;
    }
    socket.to(roomId).emit('cursor:remove', { playerId });

    if (getConnectedCount(state) === 0) {
      db.saveRoomDebounced(roomId, state);
      scheduleEmptyRoomCleanup(roomId);
      return;
    }

    db.saveRoomDebounced(roomId, state);
    broadcastRoomState(roomId);
  });
});

const { spawn, spawnSync } = require('child_process');

function getLanUrls(port) {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    for (const net of entries || []) {
      if (net.family === 'IPv4' && !net.internal) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  return urls;
}

function isLocalRequest(req) {
  if (req.headers['cf-connecting-ip'] || req.headers['cf-ray'] || req.headers['x-forwarded-for']) {
    return false;
  }
  const addr = req.socket?.remoteAddress || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function requireLocalHost(req, res, next) {
  if (!isLocalRequest(req)) {
    res.status(403).json({ error: 'Host Control Panel is only accessible from localhost' });
    return;
  }
  next();
}

function resolveCloudflaredBin() {
  const candidates = [
    process.env.CLOUDFLARED_PATH,
    path.join(__dirname, 'runtime', process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  // Check system PATH
  const probe = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['cloudflared'], {
    stdio: 'ignore',
  });
  return probe.status === 0 ? 'cloudflared' : null;
}

const tunnelState = {
  proc: null,
  status: 'stopped', // stopped | starting | running
  url: null,
  error: null,
  logs: [],
};

function appendTunnelLog(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines) {
    tunnelState.logs.push(line);
    if (tunnelState.logs.length > 20) {
      tunnelState.logs.shift();
    }
    console.log(`[cloudflared] ${line}`);
  }
}

function stopTunnel() {
  const proc = tunnelState.proc;
  tunnelState.proc = null;
  tunnelState.status = 'stopped';
  tunnelState.url = null;
  if (!proc) return;
  try {
    proc.kill();
    if (process.platform === 'win32' && proc.pid) {
      spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    }
  } catch {}
}

function startTunnel() {
  if (tunnelState.proc) return;
  const bin = resolveCloudflaredBin();
  if (!bin) {
    tunnelState.status = 'stopped';
    tunnelState.url = null;
    tunnelState.error = 'ไม่พบ cloudflared ในเครื่อง (ติดตั้งผ่าน winget install Cloudflare.cloudflared หรือใช้ตัวติดตั้ง .exe)';
    return;
  }

  // Guard against corrupted or 0-byte downloaded binary in runtime/
  if (bin !== 'cloudflared') {
    try {
      const stat = fs.statSync(bin);
      if (stat.size < 1024 * 1024) {
        tunnelState.status = 'stopped';
        tunnelState.url = null;
        tunnelState.error = `ไฟล์ ${path.basename(bin)} ไม่สมบูรณ์ (ขนาด ${stat.size} bytes) กรุณาดาวน์โหลด cloudflared-windows-amd64.exe ใหม่แล้ววางทับที่ ${bin}`;
        return;
      }
    } catch (err) {
      tunnelState.status = 'stopped';
      tunnelState.url = null;
      tunnelState.error = `อ่านไฟล์ cloudflared ไม่ได้: ${err.message}`;
      return;
    }
  }

  tunnelState.status = 'starting';
  tunnelState.url = null;
  tunnelState.error = null;
  tunnelState.logs = [];
  appendTunnelLog(`Starting tunnel via ${bin} (HTTP/2)...`);

  const child = spawn(
    bin,
    ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', `http://127.0.0.1:${PORT}`],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  tunnelState.proc = child;

  const onChunk = (buf) => {
    const text = buf.toString('utf8');
    appendTunnelLog(text);
    const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
    if (match && tunnelState.proc === child) {
      tunnelState.url = match[0];
      tunnelState.status = 'running';
      tunnelState.error = null;
    }
  };

  child.stdout.on('data', onChunk);
  child.stderr.on('data', onChunk);
  child.on('error', (err) => {
    if (tunnelState.proc === child) {
      tunnelState.proc = null;
      tunnelState.status = 'stopped';
      tunnelState.url = null;
      tunnelState.error = `เปิด Cloudflare Tunnel ไม่สำเร็จ: ${err.message}`;
      appendTunnelLog(`ERROR: ${err.message}`);
    }
  });
  child.on('exit', (code, signal) => {
    if (tunnelState.proc === child) {
      tunnelState.proc = null;
      const hadUrl = Boolean(tunnelState.url);
      tunnelState.status = 'stopped';
      tunnelState.url = null;
      if (!hadUrl) {
        const lastLog = tunnelState.logs[tunnelState.logs.length - 1] || '';
        tunnelState.error = `Cloudflare Tunnel หยุดทำงานก่อนได้ลิงก์ (exit=${code ?? 'null'}${signal ? `, signal=${signal}` : ''})${lastLog ? ` — ${lastLog}` : ''}`;
      }
    }
  });
}

app.get('/host', requireLocalHost, (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'host.html'));
});

app.get('/api/host/status', requireLocalHost, (_req, res) => {
  const skullRooms = skullModule ? skullModule.roomManager.rooms.size : 0;
  const csFilesRooms = csFilesModule ? csFilesModule.getActiveRoomCount() : 0;
  const ttrRooms = ticketToRideModule ? ticketToRideModule.getActiveRoomCount() : 0;
  const sheriffRooms = sheriffModule ? sheriffModule.getActiveRoomCount() : 0;
  const camelUpRooms = camelUpModule ? camelUpModule.getActiveRoomCount() : 0;
  res.json({
    ok: true,
    port: PORT,
    localUrl: `http://localhost:${PORT}`,
    lanUrls: getLanUrls(PORT),
    dbPath: db.DB_PATH,
    uptimeSec: Math.round(process.uptime()),
    activeRooms: rooms.size + skullRooms + csFilesRooms + ttrRooms + sheriffRooms + camelUpRooms,
    tunnel: {
      status: tunnelState.status,
      url: tunnelState.url,
      error: tunnelState.error,
      logs: tunnelState.logs,
      available: Boolean(resolveCloudflaredBin()),
    },
  });
});

app.post('/api/host/tunnel/start', requireLocalHost, (_req, res) => {
  startTunnel();
  res.json({ ok: true, status: tunnelState.status, error: tunnelState.error });
});

app.post('/api/host/tunnel/stop', requireLocalHost, (_req, res) => {
  stopTunnel();
  res.json({ ok: true, status: tunnelState.status });
});

app.post('/api/host/shutdown', requireLocalHost, (_req, res) => {
  res.json({ ok: true });
  setTimeout(() => gracefulShutdown(), 250);
});

function gracefulShutdown() {
  stopTunnel();
  db.flushAllPending();
  process.exit(0);
}
process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);

async function startServer() {
  const { createSkullModule } = await import('./games/skull/router.js');
  skullModule = createSkullModule({ basePath: '/games/skull' });
  app.use('/games/skull', skullModule.router);

  const { createCsFilesModule } = require('./games/cs-files/router.js');
  csFilesModule = createCsFilesModule({ basePath: '/games/cs-files', io });
  app.use('/games/cs-files', csFilesModule.router);

  const { createTicketToRideModule } = require('./games/ticket-to-ride/router.js');
  ticketToRideModule = createTicketToRideModule({ basePath: '/games/ticket-to-ride', io });
  app.use('/games/ticket-to-ride', ticketToRideModule.router);

  const { createSheriffModule } = require('./games/sheriff-of-nottingham/router.js');
  sheriffModule = createSheriffModule({ basePath: '/games/sheriff-of-nottingham', io });
  app.use('/games/sheriff-of-nottingham', sheriffModule.router);

  const { createCamelUpModule } = require('./games/camel-up/router.js');
  camelUpModule = createCamelUpModule({ basePath: '/games/camel-up', io });
  app.use('/games/camel-up', camelUpModule.router);

  // Real-time WebSocket push channel for Skull (prevents SSE buffering on Cloudflare Tunnel / proxies)
  const skullIo = io.of('/skull');
  skullIo.on('connection', (socket) => {
    let unsubscribe = null;
    const cleanup = () => {
      if (typeof unsubscribe === 'function') {
        try {
          unsubscribe();
        } catch {}
        unsubscribe = null;
      }
    };

    socket.on('skull:subscribe', ({ roomId, token } = {}) => {
      cleanup();
      if (!roomId || !token || !skullModule) return;
      try {
        unsubscribe = skullModule.roomManager.subscribe(roomId, String(token), (payload) => {
          socket.emit('skull:state', payload);
        });
      } catch (err) {
        socket.emit('skull:error', { error: err?.message || 'SUBSCRIBE_FAILED' });
      }
    });

    socket.on('disconnect', cleanup);
  });

  server.listen(PORT, HOST, () => {
    const lanUrls = getLanUrls(PORT);
    console.log('==============================================================');
    console.log(`Board Game Hub (VTT Strict Rules Server running) on port ${PORT}`);
    console.log(`  Local Hub:       http://localhost:${PORT}`);
    console.log(`  Host Control:    http://localhost:${PORT}/host`);
    console.log(`  I'm the Boss!:   http://localhost:${PORT}/games/im-the-boss`);
    console.log(`  SKULL:           http://localhost:${PORT}/games/skull/`);
    console.log(`  CS-Files:        http://localhost:${PORT}/games/cs-files/`);
    console.log(`  Ticket to Ride:  http://localhost:${PORT}/games/ticket-to-ride/`);
    console.log(`  Sheriff:         http://localhost:${PORT}/games/sheriff-of-nottingham/`);
    console.log(`  Camel Up:        http://localhost:${PORT}/games/camel-up/`);
    if (lanUrls.length > 0) {
      for (const lanUrl of lanUrls) {
        console.log(`  LAN (Wi-Fi):     ${lanUrl}`);
      }
    }
    console.log(`  SQLite DB:       ${db.DB_PATH}`);
    console.log('==============================================================');
  });
}

startServer().catch((err) => {
  console.error('Failed to start Board Game Hub server:', err);
  process.exit(1);
});
