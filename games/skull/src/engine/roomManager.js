/**
 * Online Multiplayer Room Manager for Skull Board Game
 *
 * - Manages ephemeral rooms (3–6 players, mix of online humans + AI bots)
 * - Strictly sanitizes game state per viewer so no client ever receives
 *   another player's hidden hand, unflipped stack faces, or secret discards
 * - Runs server-side AI bot turns automatically and notifies listeners via callbacks
 */

import crypto from 'node:crypto';
import {
  CLANS,
  PHASES,
  createGame,
  getLegalActions,
  getPlayer,
  placeDisc,
  placeBid,
  passBid,
  revealDisc,
  discardOwnDisc,
  discardOpponentDisc,
  chooseNextStarter,
  startNextRound,
} from './skullEngine.js';
import { chooseBotAction } from './aiBot.js';

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BOT_NAMES = ['มาเตโอ (AI)', 'โซเฟีย (AI)', 'ดีเอโก้ (AI)', 'คาเมล่า (AI)', 'ลูคัส (AI)'];
const BOT_PERSONALITIES = ['balanced', 'bold', 'cautious'];

export function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
  }
  return code;
}

export function normalizeRoomCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-_]/g, '')
    .slice(0, 12);
}

/**
 * Produces a viewer-safe snapshot of the Skull game state.
 * NEVER leaks opponents' hidden hand types, unflipped stack types,
 * secret discarded types, or pendingDiscard.hiddenOrder.
 */
export function sanitizeGameState(state, viewerPlayerId) {
  if (!state) return null;

  const players = state.players.map((p) => {
    const isSelf = p.id === viewerPlayerId;
    return {
      id: p.id,
      name: p.name,
      isBot: p.isBot,
      personality: p.personality,
      clanId: p.clanId,
      points: p.points,
      eliminated: p.eliminated,
      hand: isSelf
        ? p.hand.map((d) => ({ uid: d.uid, type: d.type }))
        : p.hand.map((d) => ({ uid: d.uid, hidden: true })),
      stack: p.stack.map((d) =>
        d.revealed
          ? { uid: d.uid, type: d.type, revealed: true }
          : { uid: d.uid, revealed: false },
      ),
      discardedCount: p.discardedCount,
      discardedTypes: isSelf ? [...p.discardedTypes] : [],
      hasPlacedInitial: p.hasPlacedInitial,
      passedBidding: p.passedBidding,
    };
  });

  const pendingDiscard = state.pendingDiscard
    ? {
        victimId: state.pendingDiscard.victimId,
        chooserId: state.pendingDiscard.chooserId,
        hiddenCount: state.pendingDiscard.hiddenCount || 0,
      }
    : null;

  return {
    ...state,
    players,
    pendingDiscard,
  };
}

export class RoomManager {
  constructor(options = {}) {
    this.rooms = new Map();
    this.basePath = (options.basePath || '').replace(/\/+$/, '');
    this.botDelayMs = options.botDelayMs ?? 780;
    this.botRevealDelayMs = options.botRevealDelayMs ?? 980;
    this.roomTtlMs = options.roomTtlMs ?? 1000 * 60 * 60 * 3; // 3 hours idle cleanup
  }

  cleanupStaleRooms() {
    const now = Date.now();
    for (const [roomId, room] of this.rooms.entries()) {
      if (room.subscribers.size === 0 && now - room.updatedAt > this.roomTtlMs) {
        this.clearBotTimer(room);
        this.rooms.delete(roomId);
      }
    }
  }

  listPublicRooms() {
    this.cleanupStaleRooms();
    const list = [];
    for (const room of this.rooms.values()) {
      const humanCount = room.members.filter((m) => !m.isBot).length;
      if (humanCount === 0) continue;
      list.push({
        roomId: room.roomId,
        gameId: 'skull',
        gameTitle: 'SKULL',
        status: room.game ? 'playing' : 'lobby',
        connectedCount: room.members.length,
        maxPlayers: 6,
        route: `${this.basePath}/?room=${encodeURIComponent(room.roomId)}`,
      });
    }
    return list;
  }

  getRoom(roomId) {
    const code = normalizeRoomCode(roomId);
    return this.rooms.get(code) || null;
  }

  closeRoom(roomId) {
    const room = this.getRoom(roomId);
    if (!room) return false;
    this.clearBotTimer(room);
    room.subscribers.clear();
    this.rooms.delete(room.roomId);
    return true;
  }

  createOrJoinRoom(rawRoomId, rawName, existingToken = null) {
    this.cleanupStaleRooms();
    const code = normalizeRoomCode(rawRoomId) || generateRoomCode();
    const name = String(rawName || '').trim().slice(0, 18) || 'Player';

    let room = this.rooms.get(code);
    if (!room) {
      room = {
        roomId: code,
        hostId: null,
        members: [], // [{ id, name, token, isBot, personality, clanId, connected }]
        game: null,
        subscribers: new Map(), // playerId -> Set<(payload) => void>
        botTimer: null,
        version: 1,
        updatedAt: Date.now(),
      };
      this.rooms.set(code, room);
    }

    // Reconnect by token if player already belongs to this room
    if (existingToken) {
      const existing = room.members.find((m) => !m.isBot && m.token === existingToken);
      if (existing) {
        if (rawName && rawName.trim()) {
          existing.name = name;
          if (room.game) {
            const gp = getPlayer(room.game, existing.id);
            if (gp) gp.name = name;
          }
        }
        existing.connected = true;
        room.updatedAt = Date.now();
        this.broadcast(room);
        return { room, member: existing, reconnected: true };
      }
    }

    if (room.game) {
      throw new Error('GAME_ALREADY_STARTED');
    }
    if (room.members.length >= 6) {
      throw new Error('ROOM_FULL');
    }

    const usedClans = new Set(room.members.map((m) => m.clanId));
    const clan = CLANS.find((c) => !usedClans.has(c.id)) || CLANS[room.members.length % CLANS.length];

    const id = `p_${crypto.randomBytes(4).toString('hex')}`;
    const token = crypto.randomBytes(16).toString('hex');
    const member = {
      id,
      name,
      token,
      isBot: false,
      personality: 'balanced',
      clanId: clan.id,
      connected: true,
    };

    room.members.push(member);
    if (!room.hostId) {
      room.hostId = id;
    }
    room.updatedAt = Date.now();
    this.broadcast(room);

    return { room, member, reconnected: false };
  }

  authenticate(roomId, token) {
    const room = this.getRoom(roomId);
    if (!room) throw new Error('ROOM_NOT_FOUND');
    const member = room.members.find((m) => !m.isBot && m.token === token);
    if (!member) throw new Error('UNAUTHORIZED');
    return { room, member };
  }

  addBot(roomId, token, personality = null) {
    const { room, member } = this.authenticate(roomId, token);
    if (room.hostId !== member.id) throw new Error('HOST_ONLY');
    if (room.game) throw new Error('GAME_ALREADY_STARTED');
    if (room.members.length >= 6) throw new Error('ROOM_FULL');

    const usedClans = new Set(room.members.map((m) => m.clanId));
    const clan = CLANS.find((c) => !usedClans.has(c.id)) || CLANS[room.members.length % CLANS.length];
    const botIndex = room.members.filter((m) => m.isBot).length;

    const bot = {
      id: `bot_${crypto.randomBytes(3).toString('hex')}`,
      name: BOT_NAMES[botIndex % BOT_NAMES.length],
      token: null,
      isBot: true,
      personality: personality || BOT_PERSONALITIES[botIndex % BOT_PERSONALITIES.length],
      clanId: clan.id,
      connected: true,
    };

    room.members.push(bot);
    room.updatedAt = Date.now();
    this.broadcast(room);
    return bot;
  }

  removeMember(roomId, token, targetMemberId) {
    const { room, member } = this.authenticate(roomId, token);
    if (room.hostId !== member.id && member.id !== targetMemberId) {
      throw new Error('HOST_ONLY');
    }
    if (room.game) throw new Error('GAME_ALREADY_STARTED');

    const idx = room.members.findIndex((m) => m.id === targetMemberId);
    if (idx === -1) return;
    room.members.splice(idx, 1);

    if (room.hostId === targetMemberId) {
      const nextHuman = room.members.find((m) => !m.isBot);
      room.hostId = nextHuman ? nextHuman.id : null;
    }

    room.updatedAt = Date.now();
    this.broadcast(room);
  }

  startGame(roomId, token) {
    const { room, member } = this.authenticate(roomId, token);
    if (room.hostId !== member.id) throw new Error('HOST_ONLY');
    if (room.members.length < 3 || room.members.length > 6) {
      throw new Error('NEED_3_TO_6_PLAYERS');
    }

    this.clearBotTimer(room);
    room.game = createGame(
      room.members.map((m) => ({
        id: m.id,
        name: m.name,
        isBot: m.isBot,
        personality: m.personality,
        clanId: m.clanId,
      })),
    );
    room.updatedAt = Date.now();
    this.broadcast(room);
    this.scheduleBotTurn(room);
  }

  rematch(roomId, token) {
    const { room, member } = this.authenticate(roomId, token);
    if (room.hostId !== member.id) throw new Error('HOST_ONLY');
    this.startGame(roomId, token);
  }

  returnToLobby(roomId, token) {
    const { room, member } = this.authenticate(roomId, token);
    if (room.hostId !== member.id) throw new Error('HOST_ONLY');
    this.clearBotTimer(room);
    room.game = null;
    room.updatedAt = Date.now();
    this.broadcast(room);
  }

  performAction(roomId, token, move) {
    const { room, member } = this.authenticate(roomId, token);
    if (!room.game) throw new Error('GAME_NOT_STARTED');

    this.applyMove(room, member.id, move);
  }

  applyMove(room, actorId, move) {
    const g = room.game;
    if (!g) return;

    if (move.action === 'startNextRound') {
      if (g.phase !== PHASES.ROUND_END) throw new Error('NOT_ROUND_END');
      room.game = startNextRound(g);
    } else {
      const legal = getLegalActions(g);
      if (legal.actorId !== actorId) {
        throw new Error('NOT_YOUR_TURN');
      }

      switch (move.action) {
        case 'placeDisc':
          room.game = placeDisc(g, actorId, Number(move.discIndex));
          break;
        case 'placeBid':
          room.game = placeBid(g, actorId, Number(move.bidAmount));
          break;
        case 'passBid':
          room.game = passBid(g, actorId);
          break;
        case 'revealDisc':
          room.game = revealDisc(g, actorId, String(move.targetPlayerId));
          break;
        case 'discardOwnDisc':
          room.game = discardOwnDisc(g, actorId, Number(move.discIndex));
          break;
        case 'discardOpponentDisc':
          room.game = discardOpponentDisc(g, actorId, Number(move.hiddenSlotIndex));
          break;
        case 'chooseNextStarter':
          room.game = chooseNextStarter(g, actorId, String(move.chosenStarterId));
          break;
        default:
          throw new Error(`UNKNOWN_ACTION:${move.action}`);
      }
    }

    room.updatedAt = Date.now();
    this.broadcast(room);
    this.scheduleBotTurn(room);
  }

  clearBotTimer(room) {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
  }

  scheduleBotTurn(room) {
    this.clearBotTimer(room);
    const g = room.game;
    if (!g || g.phase === PHASES.ROUND_END || g.phase === PHASES.GAME_OVER) return;

    const legal = getLegalActions(g);
    const actor = legal.actorId ? getPlayer(g, legal.actorId) : null;
    if (!actor || !actor.isBot) return;

    const delay = g.phase === PHASES.REVEALING ? this.botRevealDelayMs : this.botDelayMs;
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      if (!room.game) return;
      const move = chooseBotAction(room.game);
      if (!move) return;
      try {
        this.applyMove(room, actor.id, move);
      } catch (err) {
        console.error('Server bot move error:', err);
      }
    }, delay);
  }

  buildPayloadForViewer(room, viewerPlayerId) {
    return {
      roomId: room.roomId,
      version: room.version || 1,
      hostId: room.hostId,
      youId: viewerPlayerId,
      members: room.members.map((m) => ({
        id: m.id,
        name: m.name,
        isBot: m.isBot,
        personality: m.personality,
        clanId: m.clanId,
        connected: m.isBot || m.connected,
      })),
      game: sanitizeGameState(room.game, viewerPlayerId),
    };
  }

  subscribe(roomId, token, onUpdate) {
    const { room, member } = this.authenticate(roomId, token);
    member.connected = true;

    let set = room.subscribers.get(member.id);
    if (!set) {
      set = new Set();
      room.subscribers.set(member.id, set);
    }
    set.add(onUpdate);

    // Push immediate snapshot & notify others of online status
    this.broadcast(room);

    return () => {
      const currentSet = room.subscribers.get(member.id);
      if (currentSet) {
        currentSet.delete(onUpdate);
        if (currentSet.size === 0) {
          room.subscribers.delete(member.id);
          member.connected = false;
          this.broadcast(room);
        }
      }
    };
  }

  broadcast(room) {
    room.version = (room.version || 0) + 1;
    for (const [playerId, listeners] of room.subscribers.entries()) {
      const payload = this.buildPayloadForViewer(room, playerId);
      for (const fn of listeners) {
        try {
          fn(payload);
        } catch {
          // Ignore broken subscriber stream
        }
      }
    }
  }
}
