'use strict';

const crypto = require('crypto');
const {
  MIN_PLAYERS,
  MAX_PLAYERS,
  CHARACTERS,
  CHARACTER_BY_ID,
  DEFAULT_CONFIG,
  PHASES,
} = require('./gameData');

const {
  GameRuleError,
  createGameState,
  actionTakeBettingTicket,
  actionPlaceSpectatorTile,
  actionRollPyramid,
  actionPlaceFinishBet,
  actionEnterPartnership,
  submitPartnershipPick,
  sanitizeStateForPlayer,
} = require('./gameEngine');

const BOT_NAMES = [
  'บอทคลีโอ',
  'บอทอานูบิส',
  'บอทราเมเสส',
  'บอทไนล์',
  'บอทซาฮารา',
  'บอทสฟิงซ์',
  'บอทกิซ่า',
  'บอทลักซอร์',
];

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

class RoomManager {
  constructor() {
    this.rooms = new Map(); // roomCode -> room
  }

  generateRoomCode() {
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += chars[crypto.randomInt(0, chars.length)];
    }
    return this.rooms.has(code) ? this.generateRoomCode() : code;
  }

  getRoom(rawCode) {
    const code = normalizeRoomCode(rawCode);
    return code ? this.rooms.get(code) || null : null;
  }

  getActiveRoomCount() {
    return this.rooms.size;
  }

  deleteRoom(rawCode) {
    const code = normalizeRoomCode(rawCode);
    if (!code || !this.rooms.has(code)) return false;
    this.rooms.delete(code);
    return true;
  }

  listHubRooms() {
    const list = [];
    for (const room of this.rooms.values()) {
      const players = room.game ? room.game.players : room.lobbyPlayers;
      const connectedCount = players.filter((p) => p.connected || p.isBot).length;
      if (connectedCount === 0 && Date.now() - room.lastActivity > 30 * 60 * 1000) continue;
      list.push({
        gameId: 'camel-up',
        gameTitle: 'Camel Up (2nd Ed)',
        roomId: room.roomCode,
        playerCount: players.length,
        connectedCount,
        maxPlayers: MAX_PLAYERS,
        phase: room.game ? room.game.phase : PHASES.LOBBY,
        route: `/games/camel-up/?room=${encodeURIComponent(room.roomCode)}`,
      });
    }
    return list;
  }

  getAvailableCharacters(room) {
    const taken = new Set(room.lobbyPlayers.map((p) => p.characterId));
    return CHARACTERS.filter((c) => !taken.has(c.id));
  }

  pickCharacter(room, requestedCharId) {
    const avail = this.getAvailableCharacters(room);
    if (avail.length === 0) {
      throw new GameRuleError('ROOM_FULL', `ห้องเต็มแล้ว (สูงสุด ${MAX_PLAYERS} คน)`);
    }
    if (requestedCharId && CHARACTER_BY_ID[requestedCharId]) {
      const match = avail.find((c) => c.id === requestedCharId);
      if (match) return match.id;
    }
    return avail[0].id;
  }

  touch(room) {
    room.lastActivity = Date.now();
    room.version += 1;
  }

  createRoom({ name, characterId, roomCode } = {}) {
    const cleanName = sanitizeName(name);
    if (!cleanName) {
      throw new GameRuleError('INVALID_NAME', 'กรุณาใส่ชื่อผู้เล่น');
    }

    let code = normalizeRoomCode(roomCode);
    if (code) {
      if (this.rooms.has(code)) {
        throw new GameRuleError('ROOM_EXISTS', `รหัสห้อง ${code} ถูกใช้งานแล้ว`);
      }
    } else {
      code = this.generateRoomCode();
    }

    const room = {
      roomCode: code,
      hostId: null,
      lobbyPlayers: [],
      config: { ...DEFAULT_CONFIG },
      game: null,
      version: 1,
      createdAt: Date.now(),
      lastActivity: Date.now(),
      actionLocked: false,
    };

    const chosenChar = this.pickCharacter(room, characterId);
    const player = {
      id: makeId('p'),
      sessionToken: makeToken(),
      name: cleanName,
      characterId: chosenChar,
      isBot: false,
      connected: true,
    };

    room.lobbyPlayers.push(player);
    room.hostId = player.id;
    this.rooms.set(code, room);

    return { room, player, sessionToken: player.sessionToken };
  }

  joinRoom({ roomCode, name, characterId } = {}) {
    const room = this.getRoom(roomCode);
    if (!room) {
      throw new GameRuleError('ROOM_NOT_FOUND', 'ไม่พบห้องที่ระบุ');
    }
    if (room.game) {
      throw new GameRuleError('GAME_ALREADY_STARTED', 'เกมเริ่มไปแล้ว ไม่สามารถเข้ากลางเกมได้');
    }
    if (room.lobbyPlayers.length >= MAX_PLAYERS) {
      throw new GameRuleError('ROOM_FULL', `ห้องเต็มแล้ว (สูงสุด ${MAX_PLAYERS} คน)`);
    }
    const cleanName = sanitizeName(name);
    if (!cleanName) {
      throw new GameRuleError('INVALID_NAME', 'กรุณาใส่ชื่อผู้เล่น');
    }

    const chosenChar = this.pickCharacter(room, characterId);
    const player = {
      id: makeId('p'),
      sessionToken: makeToken(),
      name: cleanName,
      characterId: chosenChar,
      isBot: false,
      connected: true,
    };
    room.lobbyPlayers.push(player);
    this.touch(room);
    return { room, player, sessionToken: player.sessionToken };
  }

  reconnectPlayer({ roomCode, sessionToken } = {}) {
    const room = this.getRoom(roomCode);
    if (!room) {
      throw new GameRuleError('ROOM_NOT_FOUND', 'ไม่พบห้องที่ระบุ');
    }
    const lp = room.lobbyPlayers.find((p) => p.sessionToken === sessionToken);
    if (!lp) {
      throw new GameRuleError('INVALID_SESSION', 'เซสชันหมดอายุหรือไม่พบผู้เล่นเดิมในห้องนี้');
    }
    lp.connected = true;
    if (room.game) {
      const gp = room.game.players.find((p) => p.id === lp.id);
      if (gp) gp.connected = true;
    }
    this.touch(room);
    return { room, player: lp };
  }

  markDisconnected(roomCode, playerId) {
    const room = this.getRoom(roomCode);
    if (!room) return null;
    const lp = room.lobbyPlayers.find((p) => p.id === playerId);
    if (lp) lp.connected = false;
    if (room.game) {
      const gp = room.game.players.find((p) => p.id === playerId);
      if (gp) gp.connected = false;
    }
    this.touch(room);
    return room;
  }

  leaveRoom(roomCode, playerId) {
    const room = this.getRoom(roomCode);
    if (!room) return null;

    if (room.game) {
      // During active game, leaving just marks offline so player can reconnect
      return this.markDisconnected(roomCode, playerId);
    }

    room.lobbyPlayers = room.lobbyPlayers.filter((p) => p.id !== playerId);
    const remainingHumans = room.lobbyPlayers.filter((p) => !p.isBot);
    if (remainingHumans.length === 0) {
      this.rooms.delete(room.roomCode);
      return null;
    }
    if (room.hostId === playerId) {
      room.hostId = remainingHumans[0].id;
    }
    this.touch(room);
    return room;
  }

  selectCharacter(roomCode, playerId, characterId) {
    const room = this.getRoom(roomCode);
    if (!room) throw new GameRuleError('ROOM_NOT_FOUND', 'ไม่พบห้อง');
    if (room.game) throw new GameRuleError('GAME_ALREADY_STARTED', 'เปลี่ยนตัวละครหลังเริ่มเกมไม่ได้');
    if (!CHARACTER_BY_ID[characterId]) throw new GameRuleError('INVALID_CHARACTER', 'ตัวละครไม่ถูกต้อง');

    const takenByOther = room.lobbyPlayers.some(
      (p) => p.id !== playerId && p.characterId === characterId
    );
    if (takenByOther) {
      throw new GameRuleError('CHARACTER_TAKEN', 'ตัวละครนี้มีคนเลือกแล้ว');
    }
    const lp = room.lobbyPlayers.find((p) => p.id === playerId);
    if (!lp) throw new GameRuleError('PLAYER_NOT_FOUND', 'ไม่พบผู้เล่นในห้อง');

    lp.characterId = characterId;
    this.touch(room);
    return room;
  }

  updateConfig(roomCode, playerId, partial = {}) {
    const room = this.getRoom(roomCode);
    if (!room) throw new GameRuleError('ROOM_NOT_FOUND', 'ไม่พบห้อง');
    if (room.hostId !== playerId) throw new GameRuleError('HOST_ONLY', 'เฉพาะโฮสต์เท่านั้นที่ตั้งค่าห้องได้');
    if (room.game) throw new GameRuleError('GAME_ALREADY_STARTED', 'ไม่สามารถแก้ตั้งค่าขณะเกมกำลังเล่น');

    if (typeof partial.publicCoinTotals === 'boolean') {
      room.config.publicCoinTotals = partial.publicCoinTotals;
    }
    if (typeof partial.crazyCamelCrossStartEndsGame === 'boolean') {
      room.config.crazyCamelCrossStartEndsGame = partial.crazyCamelCrossStartEndsGame;
    }
    if (partial.startingPlayerMode === 'random' || partial.startingPlayerMode === 'host_pick') {
      room.config.startingPlayerMode = partial.startingPlayerMode;
    }
    if (typeof partial.startingPlayerId === 'string' || partial.startingPlayerId === null) {
      room.config.startingPlayerId = partial.startingPlayerId;
    }

    this.touch(room);
    return room;
  }

  addBot(roomCode, playerId) {
    const room = this.getRoom(roomCode);
    if (!room) throw new GameRuleError('ROOM_NOT_FOUND', 'ไม่พบห้อง');
    if (room.hostId !== playerId) throw new GameRuleError('HOST_ONLY', 'เฉพาะโฮสต์เท่านั้นที่เพิ่มบอทได้');
    if (room.game) throw new GameRuleError('GAME_ALREADY_STARTED', 'เกมเริ่มไปแล้ว');
    if (room.lobbyPlayers.length >= MAX_PLAYERS) {
      throw new GameRuleError('ROOM_FULL', `ห้องเต็มแล้ว (${MAX_PLAYERS} คน)`);
    }

    const usedNames = new Set(room.lobbyPlayers.map((p) => p.name));
    const botName = BOT_NAMES.find((n) => !usedNames.has(n)) || `บอท ${room.lobbyPlayers.length + 1}`;
    const chosenChar = this.pickCharacter(room, null);

    const bot = {
      id: makeId('bot'),
      sessionToken: makeToken(),
      name: botName,
      characterId: chosenChar,
      isBot: true,
      connected: true,
    };
    room.lobbyPlayers.push(bot);
    this.touch(room);
    return { room, bot };
  }

  removePlayer(roomCode, hostId, targetId) {
    const room = this.getRoom(roomCode);
    if (!room) throw new GameRuleError('ROOM_NOT_FOUND', 'ไม่พบห้อง');
    if (room.hostId !== hostId) throw new GameRuleError('HOST_ONLY', 'เฉพาะโฮสต์เท่านั้นที่ลบผู้เล่นได้');
    if (room.game) throw new GameRuleError('GAME_ALREADY_STARTED', 'ไม่สามารถลบผู้เล่นระหว่างเกม');
    if (targetId === hostId) throw new GameRuleError('CANNOT_REMOVE_HOST', 'ไม่สามารถลบโฮสต์ได้');

    room.lobbyPlayers = room.lobbyPlayers.filter((p) => p.id !== targetId);
    if (room.config.startingPlayerId === targetId) {
      room.config.startingPlayerId = null;
    }
    this.touch(room);
    return room;
  }

  startGame(roomCode, hostId) {
    const room = this.getRoom(roomCode);
    if (!room) throw new GameRuleError('ROOM_NOT_FOUND', 'ไม่พบห้อง');
    if (room.hostId !== hostId) throw new GameRuleError('HOST_ONLY', 'เฉพาะโฮสต์เท่านั้นที่เริ่มเกมได้');
    if (room.lobbyPlayers.length < MIN_PLAYERS) {
      throw new GameRuleError('NOT_ENOUGH_PLAYERS', `ต้องมีผู้เล่นอย่างน้อย ${MIN_PLAYERS} คน`);
    }

    room.game = createGameState(room.lobbyPlayers, room.config);
    this.touch(room);
    return room;
  }

  returnToLobby(roomCode, hostId) {
    const room = this.getRoom(roomCode);
    if (!room) throw new GameRuleError('ROOM_NOT_FOUND', 'ไม่พบห้อง');
    if (room.hostId !== hostId) throw new GameRuleError('HOST_ONLY', 'เฉพาะโฮสต์เท่านั้นที่เริ่มรอบใหม่ได้');

    room.game = null;
    this.touch(room);
    return room;
  }

  performAction(roomCode, playerId, actionType, payload = {}) {
    const room = this.getRoom(roomCode);
    if (!room || !room.game) {
      throw new GameRuleError('GAME_NOT_STARTED', 'เกมยังไม่เริ่ม');
    }

    let result;
    switch (actionType) {
      case 'TAKE_BETTING_TICKET':
        result = actionTakeBettingTicket(room.game, playerId, payload.camelId);
        break;
      case 'PLACE_SPECTATOR_TILE':
        result = actionPlaceSpectatorTile(room.game, playerId, payload.space, payload.side);
        break;
      case 'ROLL_PYRAMID':
        result = actionRollPyramid(room.game, playerId);
        break;
      case 'PLACE_FINISH_BET':
        result = actionPlaceFinishBet(room.game, playerId, payload.camelId, payload.pile);
        break;
      case 'ENTER_PARTNERSHIP':
        result = actionEnterPartnership(room.game, playerId, payload.targetPlayerId);
        break;
      case 'PARTNERSHIP_PICK':
        result = submitPartnershipPick(room.game, playerId, payload.selection ?? null);
        break;
      case 'HOST_SKIP_PARTNERSHIP': {
        if (room.hostId !== playerId) {
          throw new GameRuleError('HOST_ONLY', 'เฉพาะโฮสต์เท่านั้นที่กดข้ามแทนได้');
        }
        result = submitPartnershipPick(room.game, payload.targetPlayerId, null);
        break;
      }
      default:
        throw new GameRuleError('UNKNOWN_ACTION', `ไม่รู้จักแอ็กชัน ${actionType}`);
    }

    this.touch(room);
    return { room, result };
  }

  getSanitizedPayload(room, viewerPlayerId) {
    return {
      roomCode: room.roomCode,
      version: room.version,
      hostId: room.hostId,
      isHost: room.hostId === viewerPlayerId,
      meId: viewerPlayerId,
      phase: room.game ? room.game.phase : PHASES.LOBBY,
      config: { ...room.config },
      lobbyPlayers: room.lobbyPlayers.map((p) => ({
        id: p.id,
        name: p.name,
        characterId: p.characterId,
        isBot: p.isBot,
        connected: p.connected,
      })),
      game: room.game ? sanitizeStateForPlayer(room.game, viewerPlayerId) : null,
    };
  }

  buildRoomPreview(rawCode) {
    const room = this.getRoom(rawCode);
    if (!room) {
      return {
        exists: false,
        roomCode: normalizeRoomCode(rawCode),
        phase: null,
        playerCount: 0,
        maxPlayers: MAX_PLAYERS,
        takenCharacters: [],
      };
    }
    return {
      exists: true,
      roomCode: room.roomCode,
      phase: room.game ? room.game.phase : PHASES.LOBBY,
      playerCount: room.lobbyPlayers.length,
      maxPlayers: MAX_PLAYERS,
      takenCharacters: room.lobbyPlayers.map((p) => p.characterId),
    };
  }

  cleanupStaleRooms(maxIdleMs = 4 * 60 * 60 * 1000) {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      const anyConnectedHuman = room.lobbyPlayers.some((p) => !p.isBot && p.connected);
      if (!anyConnectedHuman && now - room.lastActivity > maxIdleMs) {
        this.rooms.delete(code);
      }
    }
  }
}

module.exports = {
  RoomManager,
  normalizeRoomCode,
  sanitizeName,
};
