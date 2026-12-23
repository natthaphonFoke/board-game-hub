'use strict';

const { PHASES } = require('./gameData');
const { GameRuleError } = require('./gameEngine');
const { runBotStep } = require('./botAI');

/**
 * Attaches Socket.IO handlers to the /camel-up namespace with per-room Action Lock & Bot Runner.
 */
function attachSocketHandlers(nsp, roomManager) {
  const socketMeta = new Map(); // socket.id -> { roomCode, playerId }
  const roomLocks = new Set(); // roomCode -> prevents concurrent action execution (double-click guard)
  const botTimers = new Map(); // roomCode -> Timeout

  function clearBotTimer(roomCode) {
    const t = botTimers.get(roomCode);
    if (t) {
      clearTimeout(t);
      botTimers.delete(roomCode);
    }
  }

  function broadcastRoom(room) {
    if (!room) return;
    for (const [sockId, meta] of socketMeta.entries()) {
      if (meta.roomCode !== room.roomCode) continue;
      const sock = nsp.sockets.get(sockId);
      if (!sock) continue;
      sock.emit('room:state', roomManager.getSanitizedPayload(room, meta.playerId));
    }
  }

  function scheduleBotIfNeeded(room) {
    if (!room || !room.game) return;
    clearBotTimer(room.roomCode);

    const game = room.game;
    let botToAct = null;
    let delayMs = 850;

    if (game.phase === PHASES.PLAYING) {
      const current = game.players[game.currentTurnIndex];
      if (current && current.isBot) {
        botToAct = current.id;
        delayMs = 850;
      }
    } else if (game.phase === PHASES.PARTNERSHIP_PICK) {
      const pendingBot = game.players.find(
        (p) => p.isBot && p.partnerId && !p.partnershipPickDone
      );
      if (pendingBot) {
        botToAct = pendingBot.id;
        delayMs = 500;
      }
    }

    if (!botToAct) return;

    const code = room.roomCode;
    const timer = setTimeout(() => {
      botTimers.delete(code);
      const liveRoom = roomManager.getRoom(code);
      if (!liveRoom || !liveRoom.game) return;
      if (roomLocks.has(code)) {
        scheduleBotIfNeeded(liveRoom);
        return;
      }
      roomLocks.add(code);
      try {
        const res = runBotStep(liveRoom.game, botToAct);
        if (res.acted) {
          roomManager.touch(liveRoom);
          broadcastRoom(liveRoom);
        }
      } catch (err) {
        console.error('[camel-up bot error]', err.message);
      } finally {
        roomLocks.delete(code);
      }
      scheduleBotIfNeeded(liveRoom);
    }, delayMs);

    botTimers.set(code, timer);
  }

  function safeAck(ack, data) {
    if (typeof ack === 'function') ack(data);
  }

  function handleError(ack, err) {
    const code = err instanceof GameRuleError ? err.code : 'SERVER_ERROR';
    const message = err?.message || 'เกิดข้อผิดพลาด';
    safeAck(ack, { ok: false, code, error: message });
  }

  function withRoomLock(roomCode, fn) {
    if (roomLocks.has(roomCode)) {
      throw new GameRuleError('ACTION_LOCKED', 'กำลังประมวลผลคำสั่งก่อนหน้า กรุณารอสักครู่');
    }
    roomLocks.add(roomCode);
    try {
      return fn();
    } finally {
      roomLocks.delete(roomCode);
    }
  }

  // Detach previous room membership if socket switches rooms
  function detachSocket(socket) {
    const prev = socketMeta.get(socket.id);
    if (!prev) return;
    socketMeta.delete(socket.id);
    socket.leave(prev.roomCode);

    // Check if another socket still holds this playerId in same room
    let stillConnected = false;
    for (const meta of socketMeta.values()) {
      if (meta.roomCode === prev.roomCode && meta.playerId === prev.playerId) {
        stillConnected = true;
        break;
      }
    }
    if (!stillConnected) {
      const room = roomManager.markDisconnected(prev.roomCode, prev.playerId);
      if (room) broadcastRoom(room);
    }
  }

  nsp.on('connection', (socket) => {
    socket.on('room:preview', ({ roomCode } = {}, ack) => {
      try {
        safeAck(ack, { ok: true, preview: roomManager.buildRoomPreview(roomCode) });
      } catch (err) {
        handleError(ack, err);
      }
    });

    socket.on('room:create', (payload = {}, ack) => {
      try {
        detachSocket(socket);
        const { room, player, sessionToken } = roomManager.createRoom(payload);
        socketMeta.set(socket.id, { roomCode: room.roomCode, playerId: player.id });
        socket.join(room.roomCode);
        const state = roomManager.getSanitizedPayload(room, player.id);
        safeAck(ack, {
          ok: true,
          roomCode: room.roomCode,
          playerId: player.id,
          sessionToken,
          state,
        });
        broadcastRoom(room);
      } catch (err) {
        handleError(ack, err);
      }
    });

    socket.on('room:join', (payload = {}, ack) => {
      try {
        detachSocket(socket);
        const { room, player, sessionToken } = roomManager.joinRoom(payload);
        socketMeta.set(socket.id, { roomCode: room.roomCode, playerId: player.id });
        socket.join(room.roomCode);
        const state = roomManager.getSanitizedPayload(room, player.id);
        safeAck(ack, {
          ok: true,
          roomCode: room.roomCode,
          playerId: player.id,
          sessionToken,
          state,
        });
        broadcastRoom(room);
      } catch (err) {
        handleError(ack, err);
      }
    });

    socket.on('room:reconnect', (payload = {}, ack) => {
      try {
        detachSocket(socket);
        const { room, player } = roomManager.reconnectPlayer(payload);
        socketMeta.set(socket.id, { roomCode: room.roomCode, playerId: player.id });
        socket.join(room.roomCode);
        const state = roomManager.getSanitizedPayload(room, player.id);
        safeAck(ack, {
          ok: true,
          roomCode: room.roomCode,
          playerId: player.id,
          sessionToken: player.sessionToken,
          state,
        });
        broadcastRoom(room);
        scheduleBotIfNeeded(room);
      } catch (err) {
        handleError(ack, err);
      }
    });

    socket.on('room:leave', (_payload = {}, ack) => {
      try {
        const meta = socketMeta.get(socket.id);
        if (!meta) return safeAck(ack, { ok: true });
        socketMeta.delete(socket.id);
        socket.leave(meta.roomCode);
        const room = roomManager.leaveRoom(meta.roomCode, meta.playerId);
        if (!room) {
          clearBotTimer(meta.roomCode);
        } else {
          broadcastRoom(room);
        }
        safeAck(ack, { ok: true });
      } catch (err) {
        handleError(ack, err);
      }
    });

    socket.on('room:select_character', ({ characterId } = {}, ack) => {
      try {
        const meta = socketMeta.get(socket.id);
        if (!meta) throw new GameRuleError('NOT_IN_ROOM', 'คุณยังไม่ได้อยู่ในห้อง');
        const room = roomManager.selectCharacter(meta.roomCode, meta.playerId, characterId);
        broadcastRoom(room);
        safeAck(ack, { ok: true });
      } catch (err) {
        handleError(ack, err);
      }
    });

    socket.on('room:update_config', (partial = {}, ack) => {
      try {
        const meta = socketMeta.get(socket.id);
        if (!meta) throw new GameRuleError('NOT_IN_ROOM', 'คุณยังไม่ได้อยู่ในห้อง');
        const room = roomManager.updateConfig(meta.roomCode, meta.playerId, partial);
        broadcastRoom(room);
        safeAck(ack, { ok: true });
      } catch (err) {
        handleError(ack, err);
      }
    });

    socket.on('room:add_bot', (_payload = {}, ack) => {
      try {
        const meta = socketMeta.get(socket.id);
        if (!meta) throw new GameRuleError('NOT_IN_ROOM', 'คุณยังไม่ได้อยู่ในห้อง');
        const { room } = roomManager.addBot(meta.roomCode, meta.playerId);
        broadcastRoom(room);
        safeAck(ack, { ok: true });
      } catch (err) {
        handleError(ack, err);
      }
    });

    socket.on('room:remove_player', ({ targetId } = {}, ack) => {
      try {
        const meta = socketMeta.get(socket.id);
        if (!meta) throw new GameRuleError('NOT_IN_ROOM', 'คุณยังไม่ได้อยู่ในห้อง');
        const room = roomManager.removePlayer(meta.roomCode, meta.playerId, targetId);
        // Notify kicked socket if connected
        for (const [sid, sMeta] of socketMeta.entries()) {
          if (sMeta.roomCode === meta.roomCode && sMeta.playerId === targetId) {
            const kickedSock = nsp.sockets.get(sid);
            if (kickedSock) {
              kickedSock.emit('room:kicked', { reason: 'โฮสต์นำคุณออกจากห้อง' });
              kickedSock.leave(meta.roomCode);
            }
            socketMeta.delete(sid);
          }
        }
        broadcastRoom(room);
        safeAck(ack, { ok: true });
      } catch (err) {
        handleError(ack, err);
      }
    });

    socket.on('room:start', (_payload = {}, ack) => {
      try {
        const meta = socketMeta.get(socket.id);
        if (!meta) throw new GameRuleError('NOT_IN_ROOM', 'คุณยังไม่ได้อยู่ในห้อง');
        const room = withRoomLock(meta.roomCode, () =>
          roomManager.startGame(meta.roomCode, meta.playerId)
        );
        broadcastRoom(room);
        scheduleBotIfNeeded(room);
        safeAck(ack, { ok: true });
      } catch (err) {
        handleError(ack, err);
      }
    });

    socket.on('room:rematch', (_payload = {}, ack) => {
      try {
        const meta = socketMeta.get(socket.id);
        if (!meta) throw new GameRuleError('NOT_IN_ROOM', 'คุณยังไม่ได้อยู่ในห้อง');
        clearBotTimer(meta.roomCode);
        const room = withRoomLock(meta.roomCode, () =>
          roomManager.returnToLobby(meta.roomCode, meta.playerId)
        );
        broadcastRoom(room);
        safeAck(ack, { ok: true });
      } catch (err) {
        handleError(ack, err);
      }
    });

    socket.on('game:action', ({ actionType, payload } = {}, ack) => {
      try {
        const meta = socketMeta.get(socket.id);
        if (!meta) throw new GameRuleError('NOT_IN_ROOM', 'คุณยังไม่ได้อยู่ในห้อง');
        const { room, result } = withRoomLock(meta.roomCode, () =>
          roomManager.performAction(meta.roomCode, meta.playerId, actionType, payload || {})
        );
        broadcastRoom(room);
        scheduleBotIfNeeded(room);
        safeAck(ack, { ok: true, result });
      } catch (err) {
        handleError(ack, err);
      }
    });

    socket.on('disconnect', () => {
      detachSocket(socket);
    });
  });

  // Periodic stale room cleanup every 15 minutes
  const cleanupInterval = setInterval(() => {
    roomManager.cleanupStaleRooms();
  }, 15 * 60 * 1000);
  if (cleanupInterval.unref) cleanupInterval.unref();

  function closeRoom(rawCode, reason = 'ห้องนี้ถูกปิดจากหน้า Board Game Hub แล้ว') {
    const room = roomManager.getRoom(rawCode);
    if (!room) return false;
    const code = room.roomCode;
    clearBotTimer(code);
    roomLocks.delete(code);
    for (const [sid, sMeta] of [...socketMeta.entries()]) {
      if (sMeta.roomCode !== code) continue;
      const sock = nsp.sockets.get(sid);
      if (sock) {
        sock.emit('room:kicked', { reason });
        sock.leave(code);
      }
      socketMeta.delete(sid);
    }
    return roomManager.deleteRoom(code);
  }

  return {
    broadcastRoom,
    closeRoom,
    clearAllTimers() {
      for (const code of botTimers.keys()) clearBotTimer(code);
      clearInterval(cleanupInterval);
    },
  };
}

module.exports = {
  attachSocketHandlers,
};
