'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAP_PATH = path.join(__dirname, '..', 'data', 'ttr_usa_map.json');
const DEFAULT_MAP_DATA = JSON.parse(fs.readFileSync(MAP_PATH, 'utf8'));

const PLAYER_COLORS = ['blue', 'red', 'green', 'yellow', 'black'];
const TRAIN_CARD_COLORS = ['pink', 'white', 'blue', 'yellow', 'orange', 'black', 'red', 'green'];
const WILD_COLOR = 'wild';
const ALL_CARD_TYPES = [...TRAIN_CARD_COLORS, WILD_COLOR];

const CARDS_PER_COLOR = 12;
const WILD_CARDS_COUNT = 14;
const INITIAL_TRAINS = 45;
const INITIAL_HAND_SIZE = 4;
const FACE_UP_SLOTS = 5;
const INITIAL_TICKET_DEAL = 3;
const INITIAL_TICKET_MIN_KEEP = 2;
const DRAW_TICKET_COUNT = 3;
const DRAW_TICKET_MIN_KEEP = 1;
const END_GAME_TRAINS_THRESHOLD = 2;
const LONGEST_PATH_BONUS = 10;

const ROUTE_SCORES = {
  1: 1,
  2: 2,
  3: 4,
  4: 7,
  5: 10,
  6: 15,
};

const COLOR_LABELS_TH = {
  pink: 'ชมพู (Freight)',
  white: 'ขาว (Reefer)',
  blue: 'น้ำเงิน (Passenger)',
  yellow: 'เหลือง (Boxcar)',
  orange: 'ส้ม (Tanker)',
  black: 'ดำ (Hopper)',
  red: 'แดง (Coal)',
  green: 'เขียว (Caboose)',
  wild: 'หัวรถจักรสีรุ้ง',
};

class GameRuleError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'GameRuleError';
    this.code = code;
  }
}

function defaultRandomInt(maxExclusive) {
  return crypto.randomInt(0, maxExclusive);
}

function shuffleArray(arr, randInt = defaultRandomInt) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function validateMapData(mapData = DEFAULT_MAP_DATA) {
  const errors = [];
  const cityIds = new Set();
  for (const c of mapData.cities || []) {
    if (cityIds.has(c.id)) errors.push(`Duplicate city id: ${c.id}`);
    cityIds.add(c.id);
  }
  if (cityIds.size !== 36) errors.push(`Expected 36 cities, got ${cityIds.size}`);

  let totalSpaces = 0;
  const colorStats = {};
  const pairMap = new Map();
  let singleCount = 0;
  let doubleSegCount = 0;

  for (const r of mapData.routes || []) {
    totalSpaces += r.length;
    if (!colorStats[r.color]) colorStats[r.color] = { count: 0, spaces: 0 };
    colorStats[r.color].count += 1;
    colorStats[r.color].spaces += r.length;

    if (!cityIds.has(r.cityA)) errors.push(`Unknown cityA ${r.cityA} in ${r.id}`);
    if (!cityIds.has(r.cityB)) errors.push(`Unknown cityB ${r.cityB} in ${r.id}`);
    if (!ROUTE_SCORES[r.length]) errors.push(`Invalid route length ${r.length} in ${r.id}`);

    const pairKey = [r.cityA, r.cityB].sort().join('--');
    if (!pairMap.has(pairKey)) pairMap.set(pairKey, []);
    pairMap.get(pairKey).push(r);
    if (r.isDouble) doubleSegCount += 1;
    else singleCount += 1;
  }

  for (const [pairKey, list] of pairMap.entries()) {
    if (list.length === 1 && list[0].isDouble) {
      errors.push(`Single route marked double: ${pairKey}`);
    } else if (list.length === 2) {
      const [a, b] = list;
      if (!a.isDouble || !b.isDouble) errors.push(`Double pair not marked isDouble: ${pairKey}`);
      if (a.pairId !== b.id || b.pairId !== a.id) errors.push(`Invalid pairId on ${pairKey}`);
      if (a.length !== b.length) errors.push(`Double route length mismatch on ${pairKey}`);
      if (a.offset !== -b.offset || a.offset === 0) errors.push(`Invalid offsets on ${pairKey}`);
    } else if (list.length > 2) {
      errors.push(`More than 2 routes between ${pairKey}`);
    }
  }

  if ((mapData.routes || []).length !== 100) errors.push(`Expected 100 routes, got ${(mapData.routes || []).length}`);
  if (pairMap.size !== 78) errors.push(`Expected 78 city pairs, got ${pairMap.size}`);
  if (singleCount !== 56) errors.push(`Expected 56 single routes, got ${singleCount}`);
  if (doubleSegCount !== 44) errors.push(`Expected 44 double route segments, got ${doubleSegCount}`);
  if (totalSpaces !== 309) errors.push(`Expected 309 spaces, got ${totalSpaces}`);

  for (const color of TRAIN_CARD_COLORS) {
    const stat = colorStats[color] || { count: 0, spaces: 0 };
    if (stat.count !== 7 || stat.spaces !== 27) {
      errors.push(`Color ${color} expected 7 routes / 27 spaces, got ${stat.count} / ${stat.spaces}`);
    }
  }
  const grayStat = colorStats.gray || { count: 0, spaces: 0 };
  if (grayStat.count !== 44 || grayStat.spaces !== 93) {
    errors.push(`Gray expected 44 routes / 93 spaces, got ${grayStat.count} / ${grayStat.spaces}`);
  }

  if ((mapData.tickets || []).length !== 30) errors.push(`Expected 30 tickets, got ${(mapData.tickets || []).length}`);
  for (const t of mapData.tickets || []) {
    if (!cityIds.has(t.cityA)) errors.push(`Unknown ticket cityA ${t.cityA} in ${t.id}`);
    if (!cityIds.has(t.cityB)) errors.push(`Unknown ticket cityB ${t.cityB} in ${t.id}`);
  }

  return {
    ok: errors.length === 0,
    errors,
    stats: {
      cities: cityIds.size,
      cityPairs: pairMap.size,
      singleRoutes: singleCount,
      doubleRoutePairs: doubleSegCount / 2,
      totalRouteSegments: (mapData.routes || []).length,
      totalSpaces,
      colorStats,
      tickets: (mapData.tickets || []).length,
    },
  };
}

function buildMapIndex(mapData = DEFAULT_MAP_DATA) {
  const citiesById = new Map();
  for (const c of mapData.cities) citiesById.set(c.id, c);

  const routesById = new Map();
  for (const r of mapData.routes) routesById.set(r.id, r);

  const ticketsById = new Map();
  for (const t of mapData.tickets) ticketsById.set(t.id, t);

  return { mapData, citiesById, routesById, ticketsById };
}

const DEFAULT_MAP_INDEX = buildMapIndex(DEFAULT_MAP_DATA);

function createTrainDeck(randInt = defaultRandomInt) {
  const deck = [];
  for (const color of TRAIN_CARD_COLORS) {
    for (let i = 0; i < CARDS_PER_COLOR; i++) deck.push(color);
  }
  for (let i = 0; i < WILD_CARDS_COUNT; i++) deck.push(WILD_COLOR);
  return shuffleArray(deck, randInt);
}

function createTicketDeck(mapData = DEFAULT_MAP_DATA, randInt = defaultRandomInt) {
  return shuffleArray(
    mapData.tickets.map((t) => t.id),
    randInt,
  );
}

function addActionLog(game, text, type = 'info', meta = null) {
  if (!Array.isArray(game.actionLog)) game.actionLog = [];
  game.logSeq = (game.logSeq || 0) + 1;
  game.actionLog.push({
    id: game.logSeq,
    ts: Date.now(),
    type,
    text,
    meta,
  });
  if (game.actionLog.length > 80) {
    game.actionLog.splice(0, game.actionLog.length - 80);
  }
}

function createRoomState({ code, hostPlayer, mapData = DEFAULT_MAP_DATA }) {
  const room = {
    code,
    createdAt: Date.now(),
    lastActivity: Date.now(),
    version: 1,
    phase: 'LOBBY', // LOBBY | INITIAL_TICKETS | PLAYING | FINISHED
    mapData,
    players: [],
    turnOrder: [],
    currentTurnIndex: 0,
    turnNumber: 0,
    turnSubState: 'IDLE', // IDLE | DRAWING_SECOND_CARD | CHOOSING_TICKETS
    turnFirstDraw: null,
    trainDeck: [],
    discardPile: [],
    faceUpCards: [null, null, null, null, null],
    flushSuspended: false,
    lastFlushEvent: null,
    ticketDeck: [],
    claimedRoutes: {}, // routeId -> playerId
    lastClaimedRoute: null, // { routeId, playerId, points, ts }
    isFinalRound: false,
    triggerPlayerId: null,
    finalRoundTurnsRemaining: null,
    actionLog: [],
    logSeq: 0,
    finalScoring: null,
  };

  if (hostPlayer) {
    room.players.push({
      id: hostPlayer.id,
      token: hostPlayer.token,
      name: hostPlayer.name,
      color: hostPlayer.color || PLAYER_COLORS[0],
      isHost: true,
      ready: true,
      connected: true,
      socketId: hostPlayer.socketId || null,
      trainsLeft: INITIAL_TRAINS,
      score: 0,
      routeScore: 0,
      hand: [],
      tickets: [],
      pendingTickets: [],
      hasKeptInitialTickets: false,
    });
  }

  return room;
}

function countNonWildOutsideHands(game) {
  let count = 0;
  for (const c of game.trainDeck) if (c && c !== WILD_COLOR) count++;
  for (const c of game.discardPile) if (c && c !== WILD_COLOR) count++;
  for (const c of game.faceUpCards) if (c && c !== WILD_COLOR) count++;
  return count;
}

function drawOneFromTrainDeck(game, randInt = defaultRandomInt) {
  if (game.trainDeck.length === 0) {
    if (game.discardPile.length === 0) return null;
    game.trainDeck = shuffleArray(game.discardPile, randInt);
    game.discardPile = [];
    addActionLog(game, 'กองจั่วหมด — สับกองทิ้งกลับมาเป็นกองจั่วใหม่', 'deck');
  }
  return game.trainDeck.pop() || null;
}

function dealFiveFaceUp(game, randInt = defaultRandomInt) {
  const slots = [null, null, null, null, null];
  for (let i = 0; i < FACE_UP_SLOTS; i++) {
    slots[i] = drawOneFromTrainDeck(game, randInt);
  }
  game.faceUpCards = slots;
}

function checkAndFlushLocomotives(game, randInt = defaultRandomInt) {
  let flushCount = 0;
  game.flushSuspended = false;

  const MAX_RANDOM_ATTEMPTS = 40;

  while (true) {
    const wildCount = game.faceUpCards.filter((c) => c === WILD_COLOR).length;
    if (wildCount < 3) break;

    const nonWildPool = countNonWildOutsideHands(game);
    if (nonWildPool < 3) {
      game.flushSuspended = true;
      break;
    }

    // Discard all currently visible face-up cards
    for (const c of game.faceUpCards) {
      if (c) game.discardPile.push(c);
    }
    game.faceUpCards = [null, null, null, null, null];
    flushCount += 1;

    // Deal 5 fresh face-up cards (reshuffling discardPile mid-deal if trainDeck empties)
    dealFiveFaceUp(game, randInt);
    addActionLog(game, 'ล้างแผงกลาง (หัวรถจักรสีรุ้งครบ 3 ใบ)', 'flush');

    // Safety guard against extremely unlucky repeated shuffles when exactly 3 non-wilds remain in a small pool
    if (flushCount >= MAX_RANDOM_ATTEMPTS) {
      const stillWild = game.faceUpCards.filter((c) => c === WILD_COLOR).length;
      if (stillWild >= 3 && countNonWildOutsideHands(game) >= 3) {
        // Combine all outside-hand cards, guarantee at least 3 non-wilds in the 5 face-up slots
        const pool = [
          ...game.faceUpCards.filter(Boolean),
          ...game.trainDeck,
          ...game.discardPile,
        ];
        game.discardPile = [];
        const nonWilds = shuffleArray(
          pool.filter((c) => c !== WILD_COLOR),
          randInt,
        );
        const wilds = pool.filter((c) => c === WILD_COLOR);
        const picked = nonWilds.splice(0, 3);
        const rest = shuffleArray([...nonWilds, ...wilds], randInt);
        while (picked.length < FACE_UP_SLOTS && rest.length > 0) {
          const next = rest.pop();
          if (next === WILD_COLOR && picked.filter((c) => c === WILD_COLOR).length >= 2) {
            rest.unshift(next);
            // If only wilds left in rest, stop pushing more than 2 wilds
            if (rest.every((c) => c === WILD_COLOR)) {
              picked.push(rest.pop());
              break;
            }
            continue;
          }
          picked.push(next);
        }
        const finalFive = shuffleArray(picked, randInt);
        game.faceUpCards = [0, 1, 2, 3, 4].map((idx) => finalFive[idx] || null);
        game.trainDeck = rest;
      }
      break;
    }
  }

  if (flushCount > 0) {
    game.lastFlushEvent = { ts: Date.now(), count: flushCount, seq: (game.lastFlushEvent?.seq || 0) + 1 };
  }

  return { flushed: flushCount > 0, flushCount, suspended: game.flushSuspended };
}

function refillEmptyFaceUpSlots(game, randInt = defaultRandomInt) {
  let refilled = false;
  for (let i = 0; i < FACE_UP_SLOTS; i++) {
    if (!game.faceUpCards[i]) {
      const card = drawOneFromTrainDeck(game, randInt);
      if (!card) break;
      game.faceUpCards[i] = card;
      refilled = true;
    }
  }
  if (refilled) {
    checkAndFlushLocomotives(game, randInt);
  }
  return refilled;
}

function startGame(game, options = {}) {
  const randInt = options.randInt || defaultRandomInt;
  if (game.phase !== 'LOBBY' && game.phase !== 'FINISHED') {
    throw new GameRuleError('INVALID_PHASE', 'ไม่สามารถเริ่มเกมในสถานะนี้ได้');
  }
  if (game.players.length < 2 || game.players.length > 5) {
    throw new GameRuleError('INVALID_PLAYER_COUNT', 'ต้องมีผู้เล่น 2–5 คนจึงจะเริ่มเกมได้');
  }
  const usedColors = new Set();
  for (const p of game.players) {
    if (!PLAYER_COLORS.includes(p.color)) {
      throw new GameRuleError('INVALID_COLOR', `สีหมากไม่ถูกต้อง: ${p.color}`);
    }
    if (usedColors.has(p.color)) {
      throw new GameRuleError('DUPLICATE_COLOR', 'ผู้เล่นแต่ละคนต้องเลือกสีรถไฟไม่ซ้ำกัน');
    }
    usedColors.add(p.color);
  }

  game.trainDeck = createTrainDeck(randInt);
  game.discardPile = [];
  game.faceUpCards = [null, null, null, null, null];
  game.flushSuspended = false;
  game.lastFlushEvent = null;
  game.ticketDeck = createTicketDeck(game.mapData, randInt);
  game.claimedRoutes = {};
  game.lastClaimedRoute = null;
  game.isFinalRound = false;
  game.triggerPlayerId = null;
  game.finalRoundTurnsRemaining = null;
  game.finalScoring = null;
  game.actionLog = [];
  game.logSeq = 0;
  game.turnSubState = 'IDLE';
  game.turnFirstDraw = null;
  game.turnNumber = 0;

  // Determine first player (explicit or random), preserve clockwise order
  let firstIdx = 0;
  if (options.firstPlayerId) {
    const found = game.players.findIndex((p) => p.id === options.firstPlayerId);
    firstIdx = found >= 0 ? found : 0;
  } else if (!options.keepOrder) {
    firstIdx = randInt(game.players.length);
  }
  if (firstIdx > 0) {
    game.players = [...game.players.slice(firstIdx), ...game.players.slice(0, firstIdx)];
  }
  game.turnOrder = game.players.map((p) => p.id);
  game.currentTurnIndex = 0;

  for (const p of game.players) {
    p.trainsLeft = INITIAL_TRAINS;
    p.score = 0;
    p.routeScore = 0;
    p.hand = [];
    for (let i = 0; i < INITIAL_HAND_SIZE; i++) {
      p.hand.push(drawOneFromTrainDeck(game, randInt));
    }
    p.tickets = [];
    p.pendingTickets = game.ticketDeck.splice(0, INITIAL_TICKET_DEAL);
    p.hasKeptInitialTickets = false;
  }

  dealFiveFaceUp(game, randInt);
  checkAndFlushLocomotives(game, randInt);

  game.phase = 'INITIAL_TICKETS';
  game.version += 1;
  addActionLog(
    game,
    `เริ่มเกมใหม่! ผู้เล่น ${game.players.length} คน — กำลังเลือกตั๋วภารกิจเริ่มต้น (เก็บอย่างน้อย 2 ใบ)`,
    'system',
  );
  return game;
}

function keepInitialTickets(game, playerId, ticketIds) {
  if (game.phase !== 'INITIAL_TICKETS') {
    throw new GameRuleError('INVALID_PHASE', 'ไม่ได้อยู่ในช่วงเลือกตั๋วเริ่มต้น');
  }
  const player = game.players.find((p) => p.id === playerId);
  if (!player) throw new GameRuleError('PLAYER_NOT_FOUND', 'ไม่พบผู้เล่น');
  if (player.hasKeptInitialTickets) {
    throw new GameRuleError('ALREADY_KEPT', 'คุณยืนยันตั๋วเริ่มต้นไปแล้ว');
  }
  if (!Array.isArray(ticketIds)) {
    throw new GameRuleError('INVALID_TICKETS', 'รายการตั๋วไม่ถูกต้อง');
  }

  const uniqueIds = [...new Set(ticketIds)];
  if (uniqueIds.length < INITIAL_TICKET_MIN_KEEP || uniqueIds.length > player.pendingTickets.length) {
    throw new GameRuleError('MIN_TICKETS_REQUIRED', 'ต้องเลือกเก็บตั๋วเริ่มต้นอย่างน้อย 2 ใบ');
  }
  for (const id of uniqueIds) {
    if (!player.pendingTickets.includes(id)) {
      throw new GameRuleError('TICKET_NOT_IN_PENDING', 'พบตั๋วที่ไม่ได้อยู่ในชุดที่แจก');
    }
  }

  const returned = player.pendingTickets.filter((id) => !uniqueIds.includes(id));
  player.tickets.push(...uniqueIds);
  player.pendingTickets = [];
  player.hasKeptInitialTickets = true;

  // Put unkept tickets at bottom of ticketDeck
  for (const id of returned) {
    game.ticketDeck.push(id);
  }

  addActionLog(game, `${player.name} เลือกเก็บตั๋วเริ่มต้น ${uniqueIds.length} ใบ`, 'ticket');

  if (game.players.every((p) => p.hasKeptInitialTickets)) {
    game.phase = 'PLAYING';
    game.turnNumber = 1;
    game.currentTurnIndex = 0;
    game.turnSubState = 'IDLE';
    addActionLog(game, `ทุกคนพร้อมแล้ว! เริ่มเทิร์นที่ 1 — ตาของ ${game.players[0].name}`, 'turn');
  }

  game.version += 1;
  return game;
}

function getCurrentPlayer(game) {
  return game.players[game.currentTurnIndex] || null;
}

function assertPlayerTurn(game, playerId) {
  if (game.phase !== 'PLAYING') {
    throw new GameRuleError('GAME_NOT_PLAYING', 'เกมไม่ได้อยู่ในช่วงการเล่น');
  }
  const current = getCurrentPlayer(game);
  if (!current || current.id !== playerId) {
    throw new GameRuleError('NOT_YOUR_TURN', 'ยังไม่ถึงตาของคุณ');
  }
  return current;
}

function hasLegalSecondDraw(game) {
  if (game.trainDeck.length > 0 || game.discardPile.length > 0) return true;
  return game.faceUpCards.some((c) => Boolean(c) && c !== WILD_COLOR);
}

function isRouteBlockedByDoubleRule(game, route, playerId) {
  if (!route.isDouble || !route.pairId) return { blocked: false, reason: null };
  const pairOwner = game.claimedRoutes[route.pairId];
  if (!pairOwner) return { blocked: false, reason: null };
  if (game.players.length <= 3) {
    return { blocked: true, reason: 'DOUBLE_ROUTE_LOCKED_2_3P' };
  }
  if (pairOwner === playerId) {
    return { blocked: true, reason: 'DOUBLE_ROUTE_SAME_PLAYER' };
  }
  return { blocked: false, reason: null };
}

function countHandByColor(hand) {
  const counts = {};
  for (const t of ALL_CARD_TYPES) counts[t] = 0;
  for (const c of hand) {
    if (counts[c] !== undefined) counts[c] += 1;
  }
  return counts;
}

function canPlayerClaimRoute(game, player, route) {
  if (!route) return false;
  if (game.claimedRoutes[route.id]) return false;
  if (player.trainsLeft < route.length) return false;
  const dbl = isRouteBlockedByDoubleRule(game, route, player.id);
  if (dbl.blocked) return false;

  const counts = countHandByColor(player.hand);
  const wilds = counts[WILD_COLOR];

  if (route.color !== 'gray') {
    return counts[route.color] + wilds >= route.length;
  }
  if (wilds >= route.length) return true;
  for (const color of TRAIN_CARD_COLORS) {
    if (counts[color] + wilds >= route.length) return true;
  }
  return false;
}

function canPlayerTakeAnyAction(game, playerId) {
  const player = game.players.find((p) => p.id === playerId);
  if (!player) return false;

  // Action 1: Draw Train Car Cards
  const canDrawCard =
    game.trainDeck.length > 0 ||
    game.discardPile.length > 0 ||
    game.faceUpCards.some(Boolean);
  if (canDrawCard) return true;

  // Action 3: Draw Destination Tickets
  if (game.ticketDeck.length > 0) return true;

  // Action 2: Claim any route
  for (const route of game.mapData.routes) {
    if (canPlayerClaimRoute(game, player, route)) return true;
  }

  return false;
}

function drawFaceUpCard(game, playerId, slotIndex, options = {}) {
  const randInt = options.randInt || defaultRandomInt;
  const player = assertPlayerTurn(game, playerId);

  if (game.turnSubState !== 'IDLE' && game.turnSubState !== 'DRAWING_SECOND_CARD') {
    throw new GameRuleError('INVALID_SUBSTATE', 'ไม่สามารถจั่วการ์ดรถไฟในขณะนี้ได้');
  }
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= FACE_UP_SLOTS) {
    throw new GameRuleError('INVALID_SLOT', 'ช่องการ์ดไม่ถูกต้อง');
  }
  const card = game.faceUpCards[slotIndex];
  if (!card) {
    throw new GameRuleError('SLOT_EMPTY', 'ช่องนี้ไม่มีการ์ดเหลืออยู่');
  }

  const isSecondDraw = game.turnSubState === 'DRAWING_SECOND_CARD';
  if (isSecondDraw && card === WILD_COLOR) {
    throw new GameRuleError(
      'CANNOT_DRAW_FACEUP_WILD_SECOND',
      'ห้ามเลือกหยิบหัวรถจักรสีรุ้งจากแถวหงายเป็นใบที่ 2',
    );
  }

  player.hand.push(card);
  game.faceUpCards[slotIndex] = drawOneFromTrainDeck(game, randInt);
  const flushResult = checkAndFlushLocomotives(game, randInt);

  if (!isSecondDraw) {
    if (card === WILD_COLOR) {
      addActionLog(game, `${player.name} หยิบหัวรถจักรสีรุ้งจากแถวหงาย (จบเทิร์น)`, 'draw');
      advanceTurn(game);
    } else {
      game.turnSubState = 'DRAWING_SECOND_CARD';
      game.turnFirstDraw = { source: 'faceup', color: card };
      if (!hasLegalSecondDraw(game)) {
        addActionLog(
          game,
          `${player.name} หยิบการ์ดสี${COLOR_LABELS_TH[card]} (ไม่มีการ์ดใบที่ 2 ให้จั่วได้ — จบเทิร์นอัตโนมัติ)`,
          'draw',
        );
        advanceTurn(game);
      } else {
        game.version += 1;
      }
    }
  } else {
    const firstDesc =
      game.turnFirstDraw?.source === 'faceup'
        ? `สี${COLOR_LABELS_TH[game.turnFirstDraw.color]}`
        : 'จั่วสุ่ม 1 ใบ';
    addActionLog(
      game,
      `${player.name} จั่วการ์ด: ${firstDesc} และหยิบสี${COLOR_LABELS_TH[card]}`,
      'draw',
    );
    advanceTurn(game);
  }

  return { card, flushResult };
}

function drawBlindCard(game, playerId, options = {}) {
  const randInt = options.randInt || defaultRandomInt;
  const player = assertPlayerTurn(game, playerId);

  if (game.turnSubState !== 'IDLE' && game.turnSubState !== 'DRAWING_SECOND_CARD') {
    throw new GameRuleError('INVALID_SUBSTATE', 'ไม่สามารถจั่วการ์ดจากกองได้ในขณะนี้');
  }

  const card = drawOneFromTrainDeck(game, randInt);
  if (!card) {
    throw new GameRuleError('DECK_EMPTY', 'ไม่มีการ์ดเหลือในกองจั่วและกองทิ้งแล้ว');
  }

  player.hand.push(card);
  const isSecondDraw = game.turnSubState === 'DRAWING_SECOND_CARD';

  if (!isSecondDraw) {
    game.turnSubState = 'DRAWING_SECOND_CARD';
    game.turnFirstDraw = { source: 'blind' };
    if (!hasLegalSecondDraw(game)) {
      addActionLog(
        game,
        `${player.name} จั่วสุ่มจากกอง 1 ใบ (ไม่มีการ์ดใบที่ 2 ให้จั่วได้ — จบเทิร์นอัตโนมัติ)`,
        'draw',
      );
      advanceTurn(game);
    } else {
      game.version += 1;
    }
  } else {
    const firstDesc =
      game.turnFirstDraw?.source === 'faceup'
        ? `หยิบสี${COLOR_LABELS_TH[game.turnFirstDraw.color]}`
        : 'จั่วสุ่ม 1 ใบ';
    addActionLog(game, `${player.name} จั่วการ์ด: ${firstDesc} และจั่วสุ่ม 1 ใบ`, 'draw');
    advanceTurn(game);
  }

  return { card };
}

function claimRoute(game, playerId, { routeId, colorUsed, wildCount = 0 }, options = {}) {
  const randInt = options.randInt || defaultRandomInt;
  const player = assertPlayerTurn(game, playerId);

  if (game.turnSubState !== 'IDLE') {
    throw new GameRuleError('INVALID_SUBSTATE', 'ไม่สามารถยึดเส้นทางระหว่างจั่วการ์ดหรือเลือกตั๋วได้');
  }

  const route = game.mapData.routes.find((r) => r.id === routeId);
  if (!route) {
    throw new GameRuleError('ROUTE_NOT_FOUND', 'ไม่พบเส้นทางที่เลือก');
  }
  if (game.claimedRoutes[route.id]) {
    throw new GameRuleError('ROUTE_ALREADY_CLAIMED', 'เส้นทางนี้ถูกยึดไปแล้ว');
  }

  const dbl = isRouteBlockedByDoubleRule(game, route, player.id);
  if (dbl.blocked) {
    throw new GameRuleError(
      dbl.reason,
      dbl.reason === 'DOUBLE_ROUTE_LOCKED_2_3P'
        ? 'โหมด 2–3 คน: เส้นทางคู่ขนานนี้ถูกล็อกปิดตายแล้ว'
        : 'ห้ามผู้เล่นคนเดียวกันยึดเส้นทางคู่ขนานทั้ง 2 ราง',
    );
  }

  if (player.trainsLeft < route.length) {
    throw new GameRuleError(
      'NOT_ENOUGH_TRAINS',
      `รถไฟในสต็อกไม่พอ (ต้องการ ${route.length} เหลือ ${player.trainsLeft})`,
    );
  }

  const wildsNeeded = Number(wildCount);
  if (!Number.isInteger(wildsNeeded) || wildsNeeded < 0 || wildsNeeded > route.length) {
    throw new GameRuleError('INVALID_WILD_COUNT', 'จำนวนการ์ดหัวรถจักรสีรุ้งไม่ถูกต้อง');
  }

  const coloredNeeded = route.length - wildsNeeded;
  let effectiveColor = colorUsed || null;

  if (route.color !== 'gray') {
    if (coloredNeeded > 0 && effectiveColor && effectiveColor !== route.color) {
      throw new GameRuleError('WRONG_ROUTE_COLOR', `เส้นทางนี้ต้องใช้การ์ดสี ${route.color}`);
    }
    effectiveColor = route.color;
  } else {
    if (coloredNeeded > 0) {
      if (!TRAIN_CARD_COLORS.includes(effectiveColor)) {
        throw new GameRuleError('INVALID_GRAY_COLOR', 'เส้นทางสีเทาต้องเลือกใช้การ์ดสีปกติ 1 สีเท่านั้น');
      }
    } else {
      effectiveColor = WILD_COLOR;
    }
  }

  const counts = countHandByColor(player.hand);
  if (counts[WILD_COLOR] < wildsNeeded) {
    throw new GameRuleError('NOT_ENOUGH_WILD_CARDS', 'การ์ดหัวรถจักรสีรุ้งในมือไม่พอ');
  }
  if (coloredNeeded > 0 && counts[effectiveColor] < coloredNeeded) {
    throw new GameRuleError('NOT_ENOUGH_COLOR_CARDS', 'การ์ดสีในมือไม่เพียงพอ');
  }

  // Remove cards from hand and put into discardPile
  let removeColorLeft = coloredNeeded;
  let removeWildLeft = wildsNeeded;
  const remainingHand = [];
  for (const c of player.hand) {
    if (removeColorLeft > 0 && c === effectiveColor && effectiveColor !== WILD_COLOR) {
      game.discardPile.push(c);
      removeColorLeft -= 1;
    } else if (removeWildLeft > 0 && c === WILD_COLOR) {
      game.discardPile.push(c);
      removeWildLeft -= 1;
    } else {
      remainingHand.push(c);
    }
  }
  player.hand = remainingHand;

  // Claim route & update trains/score
  game.claimedRoutes[route.id] = player.id;
  player.trainsLeft -= route.length;
  const points = ROUTE_SCORES[route.length];
  player.score += points;
  player.routeScore += points;

  const cityAName = game.mapData.cities.find((c) => c.id === route.cityA)?.name || route.cityA;
  const cityBName = game.mapData.cities.find((c) => c.id === route.cityB)?.name || route.cityB;

  game.lastClaimedRoute = {
    routeId: route.id,
    playerId: player.id,
    playerColor: player.color,
    points,
    ts: Date.now(),
    seq: (game.lastClaimedRoute?.seq || 0) + 1,
  };

  addActionLog(game, `${player.name} ยึดเส้นทาง ${cityAName} – ${cityBName} (+${points})`, 'claim', {
    routeId: route.id,
    points,
  });

  // If faceUpCards previously had empty slots due to deck exhaustion, refill from newly discarded cards
  refillEmptyFaceUpSlots(game, randInt);

  advanceTurn(game);
  return { route, points };
}

function drawTickets(game, playerId) {
  const player = assertPlayerTurn(game, playerId);

  if (game.turnSubState !== 'IDLE') {
    throw new GameRuleError('INVALID_SUBSTATE', 'ไม่สามารถจั่วตั๋วภารกิจในขณะนี้ได้');
  }
  if (game.ticketDeck.length === 0) {
    throw new GameRuleError('TICKET_DECK_EMPTY', 'กองตั๋วภารกิจหมดแล้ว');
  }

  const count = Math.min(DRAW_TICKET_COUNT, game.ticketDeck.length);
  const drawn = game.ticketDeck.splice(0, count);
  player.pendingTickets = drawn;
  game.turnSubState = 'CHOOSING_TICKETS';
  game.version += 1;

  return { drawn };
}

function keepDrawnTickets(game, playerId, ticketIds) {
  const player = assertPlayerTurn(game, playerId);

  if (game.turnSubState !== 'CHOOSING_TICKETS') {
    throw new GameRuleError('INVALID_SUBSTATE', 'ไม่ได้อยู่ในขั้นตอนเลือกตั๋วภารกิจ');
  }
  if (!Array.isArray(ticketIds)) {
    throw new GameRuleError('INVALID_TICKETS', 'รายการตั๋วไม่ถูกต้อง');
  }

  const uniqueIds = [...new Set(ticketIds)];
  if (uniqueIds.length < DRAW_TICKET_MIN_KEEP || uniqueIds.length > player.pendingTickets.length) {
    throw new GameRuleError('MIN_TICKETS_REQUIRED', 'ต้องเลือกเก็บตั๋วอย่างน้อย 1 ใบ');
  }
  for (const id of uniqueIds) {
    if (!player.pendingTickets.includes(id)) {
      throw new GameRuleError('TICKET_NOT_IN_PENDING', 'พบตั๋วที่ไม่ได้อยู่ในชุดที่จั่วมา');
    }
  }

  const returned = player.pendingTickets.filter((id) => !uniqueIds.includes(id));
  player.tickets.push(...uniqueIds);
  player.pendingTickets = [];

  for (const id of returned) {
    game.ticketDeck.push(id);
  }

  addActionLog(game, `${player.name} จั่วตั๋วภารกิจและเก็บไว้ ${uniqueIds.length} ใบ`, 'ticket');
  advanceTurn(game);
  return { keptCount: uniqueIds.length };
}

function passForced(game, playerId) {
  const player = assertPlayerTurn(game, playerId);
  if (game.turnSubState !== 'IDLE') {
    throw new GameRuleError('INVALID_SUBSTATE', 'กรุณาทำแอ็กชันที่ค้างอยู่ให้เสร็จก่อน');
  }
  if (canPlayerTakeAnyAction(game, playerId)) {
    throw new GameRuleError('ACTIONS_STILL_AVAILABLE', 'ห้ามผ่านเทิร์นโดยสมัครใจ ยังมีแอ็กชันที่ทำได้ตามกติกา');
  }

  addActionLog(game, `${player.name} ผ่านเทิร์น (สุดวิสัย — ไม่มีแอ็กชันที่ทำได้ตามกติกา)`, 'system');
  advanceTurn(game);
  return game;
}

function advanceTurn(game) {
  const finishedPlayer = getCurrentPlayer(game);
  game.turnSubState = 'IDLE';
  game.turnFirstDraw = null;

  if (!game.isFinalRound) {
    if (finishedPlayer && finishedPlayer.trainsLeft <= END_GAME_TRAINS_THRESHOLD) {
      game.isFinalRound = true;
      game.triggerPlayerId = finishedPlayer.id;
      game.finalRoundTurnsRemaining = game.players.length;
      addActionLog(
        game,
        `🚨 ${finishedPlayer.name} เหลือรถไฟ ${finishedPlayer.trainsLeft} ตู้! เข้าสู่รอบสุดท้าย ทุกคนจะได้เล่นอีกคนละ 1 เทิร์น`,
        'final_round',
      );
    }
    game.currentTurnIndex = (game.currentTurnIndex + 1) % game.players.length;
    game.turnNumber += 1;
    game.version += 1;
    return game;
  }

  // Already in final round before this turn ended
  game.finalRoundTurnsRemaining -= 1;
  if (game.finalRoundTurnsRemaining <= 0) {
    finalizeGame(game);
    return game;
  }

  game.currentTurnIndex = (game.currentTurnIndex + 1) % game.players.length;
  game.turnNumber += 1;
  game.version += 1;
  return game;
}

// =========================================================================
// Graph Algorithms: Connectivity (BFS) & Longest Continuous Path (DFS)
// =========================================================================

function isCityPairConnected(claimedRouteIds, cityA, cityB, routesById = DEFAULT_MAP_INDEX.routesById) {
  if (cityA === cityB) return true;
  if (!claimedRouteIds || claimedRouteIds.length === 0) return false;

  const adj = new Map();
  for (const rid of claimedRouteIds) {
    const r = routesById.get(rid);
    if (!r) continue;
    if (!adj.has(r.cityA)) adj.set(r.cityA, []);
    if (!adj.has(r.cityB)) adj.set(r.cityB, []);
    adj.get(r.cityA).push(r.cityB);
    adj.get(r.cityB).push(r.cityA);
  }

  if (!adj.has(cityA) || !adj.has(cityB)) return false;

  const visited = new Set([cityA]);
  const queue = [cityA];
  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++];
    for (const next of adj.get(curr) || []) {
      if (next === cityB) return true;
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

/**
 * Computes the official Ticket to Ride Longest Continuous Path:
 * Edge-Disjoint Longest Trail (can revisit cities/nodes and form loops,
 * cannot reuse any route/edge, cannot count branches).
 * Length = sum of route.length (train cars).
 */
function computeLongestContinuousPath(claimedRouteIds, routesById = DEFAULT_MAP_INDEX.routesById) {
  if (!claimedRouteIds || claimedRouteIds.length === 0) {
    return { length: 0, routeIds: [], cities: [] };
  }

  const adj = new Map();
  const edges = [];

  for (const rid of claimedRouteIds) {
    const r = routesById.get(rid);
    if (!r) continue;
    const edge = { id: r.id, cityA: r.cityA, cityB: r.cityB, length: r.length };
    edges.push(edge);
    if (!adj.has(r.cityA)) adj.set(r.cityA, []);
    if (!adj.has(r.cityB)) adj.set(r.cityB, []);
    adj.get(r.cityA).push({ routeId: r.id, to: r.cityB, length: r.length });
    adj.get(r.cityB).push({ routeId: r.id, to: r.cityA, length: r.length });
  }

  if (edges.length === 0) {
    return { length: 0, routeIds: [], cities: [] };
  }

  let bestLength = 0;
  let bestRouteIds = [];
  let bestCities = [];

  const usedEdges = new Set();
  const currentRoutes = [];
  const currentCities = [];

  function dfs(city, accLength) {
    if (accLength > bestLength) {
      bestLength = accLength;
      bestRouteIds = [...currentRoutes];
      bestCities = [...currentCities];
    }

    const neighbors = adj.get(city);
    if (!neighbors) return;

    for (let i = 0; i < neighbors.length; i++) {
      const e = neighbors[i];
      if (usedEdges.has(e.routeId)) continue;

      usedEdges.add(e.routeId);
      currentRoutes.push(e.routeId);
      currentCities.push(e.to);

      dfs(e.to, accLength + e.length);

      currentCities.pop();
      currentRoutes.pop();
      usedEdges.delete(e.routeId);
    }
  }

  for (const startCity of adj.keys()) {
    currentCities.push(startCity);
    dfs(startCity, 0);
    currentCities.pop();
  }

  return {
    length: bestLength,
    routeIds: bestRouteIds,
    cities: bestCities,
  };
}

function getPlayerClaimedRouteIds(game, playerId) {
  const result = [];
  for (const [routeId, ownerId] of Object.entries(game.claimedRoutes)) {
    if (ownerId === playerId) result.push(routeId);
  }
  return result;
}

function finalizeGame(game) {
  const { routesById, ticketsById, citiesById } = buildMapIndex(game.mapData);

  const playerResults = game.players.map((player) => {
    const ownedRouteIds = getPlayerClaimedRouteIds(game, player.id);

    // Recalculate route points directly from owned routes for 100% integrity
    let verifiedRouteScore = 0;
    for (const rid of ownedRouteIds) {
      const r = routesById.get(rid);
      if (r) verifiedRouteScore += ROUTE_SCORES[r.length];
    }
    player.routeScore = verifiedRouteScore;

    const ticketDetails = player.tickets.map((tid) => {
      const t = ticketsById.get(tid);
      const completed = isCityPairConnected(ownedRouteIds, t.cityA, t.cityB, routesById);
      return {
        id: t.id,
        cityA: t.cityA,
        cityB: t.cityB,
        cityAName: citiesById.get(t.cityA)?.name || t.cityA,
        cityBName: citiesById.get(t.cityB)?.name || t.cityB,
        points: t.points,
        completed,
        delta: completed ? t.points : -t.points,
      };
    });

    const completedTicketsCount = ticketDetails.filter((t) => t.completed).length;
    const ticketScore = ticketDetails.reduce((sum, t) => sum + t.delta, 0);
    const longestPath = computeLongestContinuousPath(ownedRouteIds, routesById);

    return {
      playerId: player.id,
      name: player.name,
      color: player.color,
      trainsLeft: player.trainsLeft,
      routeScore: verifiedRouteScore,
      tickets: ticketDetails,
      completedTicketsCount,
      failedTicketsCount: ticketDetails.length - completedTicketsCount,
      ticketScore,
      longestPathLength: longestPath.length,
      longestPathRouteIds: longestPath.routeIds,
      longestPathCities: longestPath.cities,
      hasLongestPath: false,
      longestPathBonus: 0,
      totalScore: verifiedRouteScore + ticketScore,
    };
  });

  const maxPathLength = playerResults.reduce((max, r) => Math.max(max, r.longestPathLength), 0);
  if (maxPathLength > 0) {
    for (const res of playerResults) {
      if (res.longestPathLength === maxPathLength) {
        res.hasLongestPath = true;
        res.longestPathBonus = LONGEST_PATH_BONUS;
        res.totalScore += LONGEST_PATH_BONUS;
      }
    }
  }

  // Update player scores to final total
  for (const res of playerResults) {
    const p = game.players.find((pl) => pl.id === res.playerId);
    if (p) p.score = res.totalScore;
  }

  // Official Tiebreakers:
  // 1. Total Score
  // 2. Completed Destination Tickets Count
  // 3. Longest Continuous Path Bonus
  // 4. Shared Victory
  const sorted = [...playerResults].sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (b.completedTicketsCount !== a.completedTicketsCount) {
      return b.completedTicketsCount - a.completedTicketsCount;
    }
    if (Number(b.hasLongestPath) !== Number(a.hasLongestPath)) {
      return Number(b.hasLongestPath) - Number(a.hasLongestPath);
    }
    return 0;
  });

  // Assign ranks (shared rank when tied across all 3 criteria)
  for (let i = 0; i < sorted.length; i++) {
    if (i === 0) {
      sorted[i].rank = 1;
    } else {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      const exactTie =
        prev.totalScore === curr.totalScore &&
        prev.completedTicketsCount === curr.completedTicketsCount &&
        prev.hasLongestPath === curr.hasLongestPath;
      curr.rank = exactTie ? prev.rank : i + 1;
    }
  }

  const winners = sorted.filter((r) => r.rank === 1);
  let tiebreakerReason = 'คะแนนรวมสุทธิสูงสุด';
  if (winners.length > 1) {
    tiebreakerReason = 'ครองตำแหน่งผู้ชนะร่วมกัน (คะแนน, จำนวนตั๋วสำเร็จ และโบนัสเส้นทางยาวที่สุดเท่ากัน)';
  } else if (sorted.length > 1 && sorted[0].totalScore === sorted[1].totalScore) {
    if (sorted[0].completedTicketsCount > sorted[1].completedTicketsCount) {
      tiebreakerReason = `ชนะด้วย Tiebreaker ขั้นที่ 2 (ทำตั๋วภารกิจสำเร็จมากกว่า: ${sorted[0].completedTicketsCount} vs ${sorted[1].completedTicketsCount} ใบ)`;
    } else if (sorted[0].hasLongestPath && !sorted[1].hasLongestPath) {
      tiebreakerReason = 'ชนะด้วย Tiebreaker ขั้นที่ 3 (ครองโบนัสเส้นทางต่อเนื่องยาวที่สุด)';
    }
  }

  game.phase = 'FINISHED';
  game.turnSubState = 'IDLE';
  game.turnFirstDraw = null;
  game.finalScoring = {
    standings: sorted,
    winnerIds: winners.map((w) => w.playerId),
    isSharedVictory: winners.length > 1,
    maxPathLength,
    longestPathWinnerIds: sorted.filter((r) => r.hasLongestPath).map((r) => r.playerId),
    tiebreakerReason,
  };
  game.version += 1;

  const winnerNames = winners.map((w) => w.name).join(' & ');
  addActionLog(game, `🏆 จบเกม! ผู้ชนะคือ ${winnerNames} (${winners[0]?.totalScore ?? 0} คะแนน)`, 'winner');
  return game.finalScoring;
}

// =========================================================================
// Anti-Peek State Sanitization
// =========================================================================

function getSanitizedStateForPlayer(game, viewerId) {
  const { routesById, ticketsById, citiesById } = buildMapIndex(game.mapData);
  const viewer = game.players.find((p) => p.id === viewerId) || null;
  const currentPlayer = game.phase === 'PLAYING' ? getCurrentPlayer(game) : null;

  const myClaimedRouteIds = viewer ? getPlayerClaimedRouteIds(game, viewer.id) : [];

  const hydrateTicket = (tid, checkCompleted = false) => {
    const t = ticketsById.get(tid);
    if (!t) return null;
    return {
      id: t.id,
      cityA: t.cityA,
      cityB: t.cityB,
      cityAName: citiesById.get(t.cityA)?.name || t.cityA,
      cityBName: citiesById.get(t.cityB)?.name || t.cityB,
      points: t.points,
      completed: checkCompleted ? isCityPairConnected(myClaimedRouteIds, t.cityA, t.cityB, routesById) : false,
    };
  };

  const sanitizedPlayers = game.players.map((p) => ({
    id: p.id,
    name: p.name,
    color: p.color,
    isHost: p.isHost,
    ready: p.ready,
    connected: p.connected,
    trainsLeft: p.trainsLeft,
    score: p.score,
    routeScore: p.routeScore,
    handCount: p.hand.length,
    ticketCount: p.tickets.length,
    hasKeptInitialTickets: p.hasKeptInitialTickets,
  }));

  const isMyTurn = Boolean(viewer && currentPlayer && currentPlayer.id === viewer.id && game.phase === 'PLAYING');
  const canPassForced = isMyTurn && game.turnSubState === 'IDLE' && !canPlayerTakeAnyAction(game, viewer.id);

  // Pre-compute locked double routes in 2-3p mode & same-player blocked routes for viewer UI clarity
  const lockedRouteIds = [];
  if (game.players.length <= 3) {
    for (const r of game.mapData.routes) {
      if (r.isDouble && r.pairId && !game.claimedRoutes[r.id] && game.claimedRoutes[r.pairId]) {
        lockedRouteIds.push(r.id);
      }
    }
  }

  return {
    roomCode: game.code,
    version: game.version,
    phase: game.phase,
    viewerId,
    isHost: Boolean(viewer?.isHost),
    isMyTurn,
    currentPlayerId: currentPlayer ? currentPlayer.id : null,
    turnNumber: game.turnNumber,
    turnSubState: game.turnSubState,
    canPassForced,
    players: sanitizedPlayers,
    playerCount: game.players.length,
    faceUpCards: [...game.faceUpCards],
    trainDeckCount: game.trainDeck.length,
    discardPileCount: game.discardPile.length,
    ticketDeckCount: game.ticketDeck.length,
    flushSuspended: game.flushSuspended,
    lastFlushEvent: game.lastFlushEvent,
    claimedRoutes: { ...game.claimedRoutes },
    lockedRouteIds,
    lastClaimedRoute: game.lastClaimedRoute,
    isFinalRound: game.isFinalRound,
    triggerPlayerId: game.triggerPlayerId,
    finalRoundTurnsRemaining: game.finalRoundTurnsRemaining,
    initialTicketProgress:
      game.phase === 'INITIAL_TICKETS'
        ? {
            readyCount: game.players.filter((p) => p.hasKeptInitialTickets).length,
            totalCount: game.players.length,
          }
        : null,
    actionLog: game.actionLog.slice(-40),
    // Viewer-only secret state (NEVER includes other players' hands/tickets)
    myHand: viewer ? [...viewer.hand] : [],
    myHandCounts: viewer ? countHandByColor(viewer.hand) : countHandByColor([]),
    myTickets: viewer ? viewer.tickets.map((tid) => hydrateTicket(tid, true)).filter(Boolean) : [],
    myPendingTickets: viewer
      ? viewer.pendingTickets.map((tid) => hydrateTicket(tid, true)).filter(Boolean)
      : [],
    myHasKeptInitialTickets: Boolean(viewer?.hasKeptInitialTickets),
    // Revealed ONLY when game is finished
    finalScoring: game.phase === 'FINISHED' ? game.finalScoring : null,
  };
}

module.exports = {
  DEFAULT_MAP_DATA,
  DEFAULT_MAP_INDEX,
  PLAYER_COLORS,
  TRAIN_CARD_COLORS,
  WILD_COLOR,
  ALL_CARD_TYPES,
  CARDS_PER_COLOR,
  WILD_CARDS_COUNT,
  INITIAL_TRAINS,
  INITIAL_HAND_SIZE,
  FACE_UP_SLOTS,
  ROUTE_SCORES,
  LONGEST_PATH_BONUS,
  GameRuleError,
  validateMapData,
  buildMapIndex,
  createRoomState,
  createTrainDeck,
  createTicketDeck,
  startGame,
  keepInitialTickets,
  drawFaceUpCard,
  drawBlindCard,
  claimRoute,
  drawTickets,
  keepDrawnTickets,
  passForced,
  canPlayerClaimRoute,
  canPlayerTakeAnyAction,
  hasLegalSecondDraw,
  checkAndFlushLocomotives,
  countNonWildOutsideHands,
  isCityPairConnected,
  computeLongestContinuousPath,
  finalizeGame,
  getSanitizedStateForPlayer,
};
