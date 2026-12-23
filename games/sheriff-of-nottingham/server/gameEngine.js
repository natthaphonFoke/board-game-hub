'use strict';

const crypto = require('crypto');
const { MASTER_DATA, calculateFinalScores } = require('./scoring');

const PLAYER_COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'black'];

const CARDS_BY_ID = new Map();
for (const group of ['legal', 'contraband', 'royal']) {
  for (const c of MASTER_DATA.cards[group]) {
    CARDS_BY_ID.set(c.id, c);
  }
}
const BLACK_MARKET_BY_ID = new Map(MASTER_DATA.cards.blackMarket.map((c) => [c.id, c]));

class GameRuleError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'GameRuleError';
    this.code = code;
  }
}

let uidCounter = 0;
function makeCardUid(cardId) {
  uidCounter += 1;
  return `${cardId}_${uidCounter}_${crypto.randomBytes(2).toString('hex')}`;
}

function makeOfferId() {
  return `offer_${crypto.randomBytes(4).toString('hex')}`;
}

function shuffle(arr, rng = null) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = rng ? Math.floor(rng() * (i + 1)) : crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function createDefaultSettings() {
  return {
    enableRoyalGoods: false,
    enableBlackMarket: false,
    marketMode: '2nd_ed_single', // '2nd_ed_single' | '1st_ed_dual'
    enableInspectionTimer: false,
    enableAntiCardCount: false,
    handSize: MASTER_DATA.gameRules.defaultHandSize, // 6 | 7
    sandboxMode: false, // Allows Dev View Switch ONLY if explicitly enabled in Lobby
  };
}

function addLog(room, text, type = 'info') {
  room.actionLog.push({
    id: `log_${room.actionLog.length + 1}_${Date.now()}`,
    ts: Date.now(),
    round: room.round,
    phase: room.phase,
    type,
    text,
  });
  if (room.actionLog.length > 200) {
    room.actionLog = room.actionLog.slice(-150);
  }
}

function getGoodLabelTh(goodId) {
  const def = CARDS_BY_ID.get(goodId);
  return def ? def.nameTh : goodId;
}

function createPlayerObj({ id, token, name, color, seatIndex = 0, isHost = false, isBot = false, socketId = null }) {
  return {
    id,
    token,
    name,
    color,
    seatIndex,
    isHost,
    isBot,
    connected: isBot ? true : true,
    ready: isHost || isBot,
    socketId,
    gold: MASTER_DATA.gameRules.startingGold,
    hand: [],
    marketDone: false,
    stagedDiscard: [],
    pendingDiscard: [],
    bag: null,
    stand: {
      legal: [],
      contraband: [],
      blackMarket: [],
    },
  };
}

function createRoom({ code, hostPlayer, settings = {} }) {
  const mergedSettings = { ...createDefaultSettings(), ...settings };
  const host = createPlayerObj({
    ...hostPlayer,
    seatIndex: 0,
    isHost: true,
    isBot: false,
  });

  return {
    code,
    version: 1,
    createdAt: Date.now(),
    lastActivity: Date.now(),
    phase: 'LOBBY',
    round: 0,
    totalRounds: 0,
    mode: 'standard_sheriff',
    activeLegalGoods: ['apple', 'cheese', 'bread', 'chicken'],
    settings: mergedSettings,
    players: [host],
    sheriffIndex: 0,
    sheriffIds: [],
    deputyDeck: [],
    deputyCycle: 0,
    drawPile: [],
    discardPile: [],
    discardPileA: [],
    discardPileB: [],
    removedFromGame: [],
    blackMarketPiles: { pepper: [], mead: [], silk: [] },
    marketTurnOrder: [],
    marketTurnIndex: 0,
    marketTurnPlayerId: null,
    market1stEdStep: null, // 'SET_ASIDE' | 'DRAW' | 'PLACE'
    marketDrawsRemaining: 0,
    declarationTurnOrder: [],
    declarationTurnIndex: 0,
    declarationTurnPlayerId: null,
    bribeOffers: [],
    pendingDebts: [],
    bootyTile: { gold: 0, cards: [] },
    bootyDistribution: null,
    inspectionTimerEndsAt: null,
    inspectionTimerPaused: false,
    inspectionTimerPausedRemainingMs: 0,
    activeInspection: null,
    lastInspectionReveal: null,
    revealSeq: 0,
    actionLog: [],
    finalScoring: null,
  };
}

function updateSettings(room, playerId, patch = {}) {
  const player = room.players.find((p) => p.id === playerId);
  if (!player || !player.isHost) {
    throw new GameRuleError('HOST_ONLY', 'เฉพาะโฮสต์เท่านั้นที่เปลี่ยนการตั้งค่าห้องได้');
  }
  if (room.phase !== 'LOBBY') {
    throw new GameRuleError('GAME_ALREADY_STARTED', 'เปลี่ยนการตั้งค่าได้เฉพาะในหน้าห้องรอเท่านั้น');
  }
  if (typeof patch.enableRoyalGoods === 'boolean') room.settings.enableRoyalGoods = patch.enableRoyalGoods;
  if (typeof patch.enableBlackMarket === 'boolean') room.settings.enableBlackMarket = patch.enableBlackMarket;
  if (patch.marketMode === '2nd_ed_single' || patch.marketMode === '1st_ed_dual') {
    room.settings.marketMode = patch.marketMode;
  }
  if (typeof patch.enableInspectionTimer === 'boolean') {
    room.settings.enableInspectionTimer = patch.enableInspectionTimer;
  }
  if (typeof patch.enableAntiCardCount === 'boolean') {
    room.settings.enableAntiCardCount = patch.enableAntiCardCount;
  }
  if (patch.handSize === 6 || patch.handSize === 7) {
    room.settings.handSize = patch.handSize;
  }
  if (typeof patch.sandboxMode === 'boolean') {
    room.settings.sandboxMode = patch.sandboxMode;
  }
  room.version += 1;
  return room.settings;
}

/**
 * Build the exact CMON 2nd Edition deck for playerCount (3..6) and Royal toggle.
 */
function buildDeck(playerCount, enableRoyalGoods = false) {
  const is3P = playerCount === 3;
  const deck = [];

  const groups = enableRoyalGoods ? ['legal', 'contraband', 'royal'] : ['legal', 'contraband'];
  for (const group of groups) {
    for (const def of MASTER_DATA.cards[group]) {
      const count = is3P ? def.countIn3P : def.countTotal;
      for (let i = 0; i < count; i++) {
        deck.push({
          ...def,
          uid: makeCardUid(def.id),
        });
      }
    }
  }
  return deck;
}

function buildBlackMarketPiles() {
  const piles = { pepper: [], mead: [], silk: [] };
  for (const bm of MASTER_DATA.cards.blackMarket) {
    piles[bm.targetGoodId].push({
      ...bm,
      uid: makeCardUid(bm.id),
    });
  }
  for (const gid of Object.keys(piles)) {
    piles[gid].sort((a, b) => a.tier - b.tier); // Tier 1 (high) on top (index 0)
  }
  return piles;
}

function getPlayer(room, playerId) {
  const p = room.players.find((pl) => pl.id === playerId);
  if (!p) throw new GameRuleError('PLAYER_NOT_FOUND', 'ไม่พบผู้เล่นในห้องนี้');
  return p;
}

function isSheriff(room, playerId) {
  return room.sheriffIds.includes(playerId);
}

function getMerchantsClockwise(room) {
  const n = room.players.length;
  const firstSheriffIdx = room.players.findIndex((p) => p.id === room.sheriffIds[0]);
  const startIdx = firstSheriffIdx >= 0 ? (firstSheriffIdx + 1) % n : 0;
  const merchants = [];
  for (let offset = 0; offset < n; offset++) {
    const p = room.players[(startIdx + offset) % n];
    if (!room.sheriffIds.includes(p.id)) {
      merchants.push(p);
    }
  }
  return merchants;
}

function getAllPlayersClockwiseFromLeftOfSheriff(room) {
  const n = room.players.length;
  const firstSheriffIdx = room.players.findIndex((p) => p.id === room.sheriffIds[0]);
  const startIdx = firstSheriffIdx >= 0 ? (firstSheriffIdx + 1) % n : 0;
  const ordered = [];
  for (let offset = 0; offset < n; offset++) {
    ordered.push(room.players[(startIdx + offset) % n]);
  }
  return ordered;
}

/**
 * Draw 1 card from drawPile, reshuffling discardPile (never stagedDiscard) if empty.
 * In 1st Ed dual mode, leaves top 5 cards of each discard pile untouched when reshuffling.
 */
function drawOneFromDeck(room, rng = null) {
  if (room.drawPile.length === 0) {
    if (room.settings.marketMode === '1st_ed_dual') {
      const recyclable = [];
      if (room.discardPileA.length > 5) {
        recyclable.push(...room.discardPileA.splice(0, room.discardPileA.length - 5));
      }
      if (room.discardPileB.length > 5) {
        recyclable.push(...room.discardPileB.splice(0, room.discardPileB.length - 5));
      }
      if (recyclable.length > 0) {
        room.drawPile = shuffle(recyclable, rng);
        addLog(room, `กองจั่วหมด! สับการ์ดจากกองทิ้ง (${recyclable.length} ใบ) กลับเป็นกองจั่วใหม่`, 'system');
      } else if (room.discardPile.length > 0) {
        room.drawPile = shuffle(room.discardPile.splice(0), rng);
      }
    } else {
      if (room.discardPile.length > 0) {
        const count = room.discardPile.length;
        room.drawPile = shuffle(room.discardPile.splice(0), rng);
        addLog(room, `กองจั่วหมด! สับกองทิ้ง (${count} ใบ) กลับเป็นกองจั่วใหม่`, 'system');
      }
    }
  }
  if (room.drawPile.length === 0) return null;
  return room.drawPile.pop();
}

function drawCardsIntoHand(room, player, count, rng = null) {
  const drawn = [];
  for (let i = 0; i < count; i++) {
    const card = drawOneFromDeck(room, rng);
    if (!card) break;
    player.hand.push(card);
    drawn.push(card);
  }
  return drawn;
}

function discardCardToPile(room, card) {
  if (room.settings.marketMode === '1st_ed_dual') {
    if (room.discardPileA.length <= room.discardPileB.length) {
      room.discardPileA.push(card);
    } else {
      room.discardPileB.push(card);
    }
  } else {
    room.discardPile.push(card);
  }
}

function assignNextDeputies(room, rng = null) {
  if (room.deputyDeck.length < 2) {
    room.deputyCycle += 1;
    room.deputyDeck = shuffle(
      room.players.map((p) => p.id),
      rng,
    );
  }
  const d1 = room.deputyDeck.shift();
  const d2 = room.deputyDeck.shift();
  room.sheriffIds = [d1, d2];
}

function beginMarketPhase(room) {
  room.phase = 'PHASE_1_MARKET';
  room.bribeOffers = [];
  room.pendingDebts = [];
  room.bootyTile = { gold: 0, cards: [] };
  room.bootyDistribution = null;
  room.inspectionTimerEndsAt = null;
  room.inspectionTimerPaused = false;
  room.inspectionTimerPausedRemainingMs = 0;
  room.activeInspection = null;

  for (const p of room.players) {
    p.bag = null;
    p.marketDone = room.sheriffIds.includes(p.id);
    p.stagedDiscard = [];
    p.pendingDiscard = [];
  }

  const merchants = getMerchantsClockwise(room);
  room.marketTurnOrder = merchants.map((m) => m.id);
  room.marketTurnIndex = 0;

  if (room.settings.marketMode === '1st_ed_dual') {
    room.marketTurnPlayerId = room.marketTurnOrder[0] || null;
    room.market1stEdStep = 'SET_ASIDE';
    room.marketDrawsRemaining = 0;
  } else {
    room.marketTurnPlayerId = null;
    room.market1stEdStep = null;
    room.marketDrawsRemaining = 0;
  }

  const sheriffNames = room.sheriffIds.map((id) => getPlayer(room, id).name).join(' & ');
  const roleLabel = room.mode === 'deputies_and_booty' ? 'รองฯ' : 'นายอำเภอ';
  addLog(room, `รอบ ${room.round}/${room.totalRounds} • ${roleLabel}: ${sheriffNames}`, 'round');
}

function startGame(room, options = {}) {
  const rng = options.rng || null;
  const n = room.players.length;
  if (n < MASTER_DATA.meta.minPlayers || n > MASTER_DATA.meta.maxPlayers) {
    throw new GameRuleError('INVALID_PLAYER_COUNT', 'ต้องมีผู้เล่น 3–6 คนเพื่อเริ่มเกม');
  }

  const config = MASTER_DATA.gameRules.playerConfigs[String(n)];
  room.mode = config.mode;
  room.totalRounds = config.totalRounds;
  room.activeLegalGoods = [...config.activeLegalGoods];
  room.round = 1;
  room.finalScoring = null;
  room.lastInspectionReveal = null;
  room.actionLog = [];
  room.removedFromGame = [];
  room.discardPile = [];
  room.discardPileA = [];
  room.discardPileB = [];

  // Re-index seats cleanly
  room.players.forEach((p, idx) => {
    p.seatIndex = idx;
    p.gold = MASTER_DATA.gameRules.startingGold;
    p.hand = [];
    p.stand = { legal: [], contraband: [], blackMarket: [] };
    p.bag = null;
    p.stagedDiscard = [];
    p.pendingDiscard = [];
    p.marketDone = false;
  });

  // Build & shuffle deck
  let deck = shuffle(buildDeck(n, room.settings.enableRoyalGoods), rng);

  // Optional anti-card-counting: remove 10 random cards unseen
  if (room.settings.enableAntiCardCount) {
    const removeCount = Math.min(MASTER_DATA.gameRules.randomRemoveCountOptional, deck.length);
    for (let i = 0; i < removeCount; i++) {
      room.removedFromGame.push(deck.pop());
    }
  }
  room.drawPile = deck;

  // Black Market piles
  room.blackMarketPiles = room.settings.enableBlackMarket
    ? buildBlackMarketPiles()
    : { pepper: [], mead: [], silk: [] };

  // Deal initial hands
  const handSize = room.settings.handSize === 7 ? 7 : 6;
  for (const p of room.players) {
    drawCardsIntoHand(room, p, handSize, rng);
  }

  // 1st Ed dual discard piles: 5 face-up cards each
  if (room.settings.marketMode === '1st_ed_dual') {
    for (let i = 0; i < 5; i++) {
      const a = drawOneFromDeck(room, rng);
      if (a) room.discardPileA.push(a);
      const b = drawOneFromDeck(room, rng);
      if (b) room.discardPileB.push(b);
    }
  }

  // Sheriff / Deputies assignment
  if (room.mode === 'deputies_and_booty') {
    room.deputyCycle = 0;
    room.deputyDeck = [];
    assignNextDeputies(room, rng);
  } else {
    room.sheriffIndex = 0;
    room.sheriffIds = [room.players[0].id];
  }

  addLog(room, `เริ่มเกม (${n} คน • ${room.totalRounds} รอบ)`, 'system');
  beginMarketPhase(room);
  room.version += 1;
  return room;
}

// ============================================================================
// PHASE 1: MARKET (2nd Ed Single & 1st Ed Dual)
// ============================================================================

function transitionToLoadBag(room) {
  // Sweep stagedDiscard (2nd Ed) into discardPile
  for (const p of room.players) {
    if (p.stagedDiscard && p.stagedDiscard.length > 0) {
      room.discardPile.push(...p.stagedDiscard);
      p.stagedDiscard = [];
    }
    p.pendingDiscard = [];
  }
  room.phase = 'PHASE_2_LOAD_BAG';
  room.marketTurnPlayerId = null;
  room.market1stEdStep = null;
  room.marketDrawsRemaining = 0;
  addLog(room, '🎒 เฟสจัดของใส่ถุง', 'phase');
}

function submitMarket2ndEd(room, playerId, cardUids = [], rng = null) {
  if (room.phase !== 'PHASE_1_MARKET') {
    throw new GameRuleError('WRONG_PHASE', 'ไม่ใช่เฟสตลาด');
  }
  if (room.settings.marketMode !== '2nd_ed_single') {
    throw new GameRuleError('WRONG_MARKET_MODE', 'ห้องนี้ใช้โหมดกองทิ้ง 1st Edition (เล่นทีละคน)');
  }
  if (isSheriff(room, playerId)) {
    throw new GameRuleError('SHERIFF_CANNOT_ACT', 'นายอำเภอ/รองนายอำเภอไม่เล่นเฟสตลาด');
  }
  const player = getPlayer(room, playerId);
  if (player.marketDone) {
    throw new GameRuleError('ALREADY_DONE', 'คุณยืนยันเฟสตลาดไปแล้ว');
  }
  if (!Array.isArray(cardUids)) {
    throw new GameRuleError('INVALID_CARDS', 'รายการการ์ดไม่ถูกต้อง');
  }
  const uniqueUids = [...new Set(cardUids)];
  if (uniqueUids.length !== cardUids.length) {
    throw new GameRuleError('DUPLICATE_CARDS', 'ห้ามเลือกการ์ดซ้ำ');
  }
  if (uniqueUids.length > MASTER_DATA.gameRules.maxMarketDiscard) {
    throw new GameRuleError('TOO_MANY_DISCARDS', 'ทิ้งการ์ดได้สูงสุด 5 ใบ');
  }

  const chosen = [];
  for (const uid of uniqueUids) {
    const idx = player.hand.findIndex((c) => c.uid === uid);
    if (idx === -1) {
      throw new GameRuleError('CARD_NOT_IN_HAND', 'ไม่พบการ์ดที่เลือกในมือของคุณ');
    }
    chosen.push(player.hand[idx]);
  }

  // Remove chosen from hand -> stagedDiscard (face-up until all merchants finish)
  const uidSet = new Set(uniqueUids);
  player.hand = player.hand.filter((c) => !uidSet.has(c.uid));
  player.stagedDiscard = chosen;

  // Draw replacements immediately from drawPile (never including stagedDiscard)
  const targetHandSize = room.settings.handSize === 7 ? 7 : 6;
  const need = Math.max(0, targetHandSize - player.hand.length);
  drawCardsIntoHand(room, player, need, rng);

  player.marketDone = true;
  if (chosen.length > 0) {
    const names = chosen.map((c) => c.nameTh).join(', ');
    addLog(room, `${player.name} ทิ้ง ${chosen.length} (${names})`, 'market');
  } else {
    addLog(room, `${player.name} ข้ามตลาด`, 'market');
  }

  const allDone = room.players.every((p) => p.marketDone);
  if (allDone) {
    transitionToLoadBag(room);
  }
  room.version += 1;
}

function advanceMarket1stEdTurn(room) {
  room.marketTurnIndex += 1;
  if (room.marketTurnIndex >= room.marketTurnOrder.length) {
    transitionToLoadBag(room);
  } else {
    room.marketTurnPlayerId = room.marketTurnOrder[room.marketTurnIndex];
    room.market1stEdStep = 'SET_ASIDE';
    room.marketDrawsRemaining = 0;
  }
}

function setAsideMarket1stEd(room, playerId, cardUids = []) {
  if (room.phase !== 'PHASE_1_MARKET' || room.settings.marketMode !== '1st_ed_dual') {
    throw new GameRuleError('WRONG_PHASE', 'ไม่ใช่เฟสตลาดโหมด 1st Edition');
  }
  if (room.marketTurnPlayerId !== playerId || room.market1stEdStep !== 'SET_ASIDE') {
    throw new GameRuleError('NOT_YOUR_TURN', 'ยังไม่ถึงคิวเลือกการ์ดทิ้งของคุณ');
  }
  const player = getPlayer(room, playerId);
  const uniqueUids = [...new Set(cardUids || [])];
  if (uniqueUids.length !== (cardUids || []).length) {
    throw new GameRuleError('DUPLICATE_CARDS', 'ห้ามเลือกการ์ดซ้ำ');
  }
  if (uniqueUids.length > MASTER_DATA.gameRules.maxMarketDiscard) {
    throw new GameRuleError('TOO_MANY_DISCARDS', 'ทิ้งการ์ดได้สูงสุด 5 ใบ');
  }

  if (uniqueUids.length === 0) {
    player.marketDone = true;
    addLog(room, `${player.name} ไม่เปลี่ยนการ์ดในเฟสตลาด`, 'market');
    advanceMarket1stEdTurn(room);
    room.version += 1;
    return;
  }

  const chosen = [];
  for (const uid of uniqueUids) {
    const card = player.hand.find((c) => c.uid === uid);
    if (!card) throw new GameRuleError('CARD_NOT_IN_HAND', 'ไม่พบการ์ดที่เลือกในมือ');
    chosen.push(card);
  }
  const uidSet = new Set(uniqueUids);
  player.hand = player.hand.filter((c) => !uidSet.has(c.uid));
  player.pendingDiscard = chosen;
  room.marketDrawsRemaining = chosen.length;
  room.market1stEdStep = 'DRAW';
  room.version += 1;
}

function drawMarket1stEd(room, playerId, source, rng = null) {
  if (room.phase !== 'PHASE_1_MARKET' || room.settings.marketMode !== '1st_ed_dual') {
    throw new GameRuleError('WRONG_PHASE', 'ไม่ใช่เฟสตลาดโหมด 1st Edition');
  }
  if (room.marketTurnPlayerId !== playerId || room.market1stEdStep !== 'DRAW') {
    throw new GameRuleError('NOT_YOUR_TURN', 'ยังไม่ถึงคิวจั่วการ์ดของคุณ');
  }
  const player = getPlayer(room, playerId);
  let card = null;
  if (source === 'DRAW') {
    card = drawOneFromDeck(room, rng);
    if (!card) throw new GameRuleError('DECK_EMPTY', 'กองจั่วไม่มีการ์ดเหลือแล้ว');
  } else if (source === 'DISCARD_A') {
    if (room.discardPileA.length === 0) throw new GameRuleError('PILE_EMPTY', 'กองทิ้ง A ว่างอยู่');
    card = room.discardPileA.pop();
  } else if (source === 'DISCARD_B') {
    if (room.discardPileB.length === 0) throw new GameRuleError('PILE_EMPTY', 'กองทิ้ง B ว่างอยู่');
    card = room.discardPileB.pop();
  } else {
    throw new GameRuleError('INVALID_SOURCE', 'แหล่งจั่วไม่ถูกต้อง');
  }

  player.hand.push(card);
  room.marketDrawsRemaining -= 1;
  if (source !== 'DRAW') {
    const pileName = source === 'DISCARD_A' ? 'กองทิ้ง A' : 'กองทิ้ง B';
    addLog(room, `${player.name} หยิบ "${card.nameTh}" จาก${pileName}`, 'market');
  } else {
    addLog(room, `${player.name} จั่วการ์ด 1 ใบจากกองจั่ว`, 'market');
  }

  if (room.marketDrawsRemaining <= 0) {
    room.market1stEdStep = 'PLACE';
  }
  room.version += 1;
  return card;
}

function placeMarket1stEd(room, playerId, targetPile, topCardUid = null) {
  if (room.phase !== 'PHASE_1_MARKET' || room.settings.marketMode !== '1st_ed_dual') {
    throw new GameRuleError('WRONG_PHASE', 'ไม่ใช่เฟสตลาดโหมด 1st Edition');
  }
  if (room.marketTurnPlayerId !== playerId || room.market1stEdStep !== 'PLACE') {
    throw new GameRuleError('NOT_YOUR_TURN', 'ยังไม่ถึงคิววางการ์ดทิ้งของคุณ');
  }
  if (targetPile !== 'DISCARD_A' && targetPile !== 'DISCARD_B') {
    throw new GameRuleError('INVALID_PILE', 'กรุณาเลือกกองทิ้ง A หรือ B');
  }
  const player = getPlayer(room, playerId);
  const cards = [...player.pendingDiscard];
  if (topCardUid) {
    const topIdx = cards.findIndex((c) => c.uid === topCardUid);
    if (topIdx !== -1) {
      const [topCard] = cards.splice(topIdx, 1);
      cards.push(topCard);
    }
  }
  const pile = targetPile === 'DISCARD_A' ? room.discardPileA : room.discardPileB;
  pile.push(...cards);
  player.pendingDiscard = [];
  player.marketDone = true;

  const pileLabel = targetPile === 'DISCARD_A' ? 'กองทิ้ง A' : 'กองทิ้ง B';
  addLog(room, `${player.name} วางการ์ดทิ้ง ${cards.length} ใบลง${pileLabel}`, 'market');

  advanceMarket1stEdTurn(room);
  room.version += 1;
}

// ============================================================================
// PHASE 2: LOAD BAG
// ============================================================================

function loadBag(room, playerId, cardUids = []) {
  if (room.phase !== 'PHASE_2_LOAD_BAG') {
    throw new GameRuleError('WRONG_PHASE', 'ไม่ใช่เฟสจัดของใส่ถุง');
  }
  if (isSheriff(room, playerId)) {
    throw new GameRuleError('SHERIFF_CANNOT_ACT', 'นายอำเภอ/รองนายอำเภอไม่ต้องจัดถุงสินค้า');
  }
  const player = getPlayer(room, playerId);
  if (player.bag && player.bag.locked) {
    throw new GameRuleError('BAG_ALREADY_LOCKED', 'คุณปิดกระดุมถุงไปแล้ว ห้ามแก้ไข');
  }
  const uniqueUids = [...new Set(cardUids || [])];
  if (uniqueUids.length !== (cardUids || []).length) {
    throw new GameRuleError('DUPLICATE_CARDS', 'ห้ามเลือกการ์ดซ้ำ');
  }
  if (uniqueUids.length < MASTER_DATA.gameRules.bagMinCards || uniqueUids.length > MASTER_DATA.gameRules.bagMaxCards) {
    throw new GameRuleError('INVALID_BAG_SIZE', 'ต้องใส่สินค้าในถุงอย่างน้อย 1 ใบ และไม่เกิน 5 ใบ');
  }

  const chosen = [];
  for (const uid of uniqueUids) {
    const card = player.hand.find((c) => c.uid === uid);
    if (!card) throw new GameRuleError('CARD_NOT_IN_HAND', 'ไม่พบการ์ดที่เลือกในมือ');
    chosen.push(card);
  }
  const uidSet = new Set(uniqueUids);
  player.hand = player.hand.filter((c) => !uidSet.has(c.uid));
  player.bag = {
    cards: chosen,
    locked: true,
    declaration: null,
    status: 'LOCKED',
    deputyVotes: {},
  };

  addLog(room, `🔒 ${player.name} ปิดถุง (${chosen.length} ใบ)`, 'bag');

  const merchants = getMerchantsClockwise(room);
  if (merchants.every((m) => m.bag && m.bag.locked)) {
    room.phase = 'PHASE_3_DECLARATION';
    room.declarationTurnOrder = merchants.map((m) => m.id);
    room.declarationTurnIndex = 0;
    room.declarationTurnPlayerId = room.declarationTurnOrder[0];
    addLog(room, '📣 เฟสแจ้งรายการ', 'phase');
  }

  room.version += 1;
}

// ============================================================================
// PHASE 3: DECLARATION
// ============================================================================

function declareBag(room, playerId, goodId) {
  if (room.phase !== 'PHASE_3_DECLARATION') {
    throw new GameRuleError('WRONG_PHASE', 'ไม่ใช่เฟสแจ้งรายการสินค้า');
  }
  if (room.declarationTurnPlayerId !== playerId) {
    throw new GameRuleError('NOT_YOUR_TURN', 'ยังไม่ถึงคิวแจ้งรายการสินค้าของคุณ');
  }
  if (!room.activeLegalGoods.includes(goodId)) {
    throw new GameRuleError(
      'INVALID_DECLARATION_GOOD',
      `ไม่สามารถแจ้ง "${goodId}" ได้ (ต้องเป็นสินค้าถูกกฎหมายที่เปิดใช้งานในโหมดนี้เท่านั้น)`,
    );
  }
  const player = getPlayer(room, playerId);
  if (!player.bag || !player.bag.locked) {
    throw new GameRuleError('BAG_NOT_LOCKED', 'ถุงสินค้ายังไม่ถูกปิด');
  }

  // Server strictly enforces declared count === actual bag card count
  const count = player.bag.cards.length;
  player.bag.declaration = { goodId, count };
  player.bag.status = 'DECLARED';

  addLog(room, `📣 ${player.name}: ${getGoodLabelTh(goodId)} ×${count}`, 'declare');

  room.declarationTurnIndex += 1;
  if (room.declarationTurnIndex >= room.declarationTurnOrder.length) {
    room.phase = 'PHASE_4_INSPECTION';
    room.declarationTurnPlayerId = null;
    room.bribeOffers = [];
    room.bootyTile = { gold: 0, cards: [] };

    if (room.settings.enableInspectionTimer) {
      const merchantCount = getMerchantsClockwise(room).length;
      const durationMs = merchantCount * MASTER_DATA.gameRules.inspectionTimerSecondsPerMerchant * 1000;
      room.inspectionTimerEndsAt = Date.now() + durationMs;
      room.inspectionTimerPaused = false;
      room.inspectionTimerPausedRemainingMs = 0;
    }

    addLog(room, '🏰 เข้าสู่ด่านตรวจค้น', 'phase');
  } else {
    room.declarationTurnPlayerId = room.declarationTurnOrder[room.declarationTurnIndex];
  }

  room.version += 1;
}

// ============================================================================
// PHASE 4: BLACK MARKET, BRIBERY, INSPECTION, DEBT & BOOTY
// ============================================================================

function claimBlackMarket(room, playerId, goodId) {
  if (!room.settings.enableBlackMarket) {
    throw new GameRuleError('BLACK_MARKET_DISABLED', 'ห้องนี้ไม่ได้เปิดใช้งานโหมดตลาดมืด');
  }
  if (room.phase !== 'PHASE_4_INSPECTION' && room.phase !== 'BOOTY_DISTRIBUTION') {
    throw new GameRuleError('WRONG_PHASE', 'แลกการ์ดตลาดมืดได้ในช่วงเฟสตรวจค้นเท่านั้น');
  }
  if (!['pepper', 'mead', 'silk'].includes(goodId)) {
    throw new GameRuleError('INVALID_BLACK_MARKET_GOOD', 'สินค้านี้ไม่สามารถแลกการ์ดตลาดมืดได้');
  }
  const pile = room.blackMarketPiles[goodId];
  if (!pile || pile.length === 0) {
    throw new GameRuleError('BLACK_MARKET_EMPTY', `การ์ดตลาดมืดของ${getGoodLabelTh(goodId)}หมดแล้ว`);
  }

  const player = getPlayer(room, playerId);
  const matching = player.stand.contraband.filter((c) => c.id === goodId && c.blackMarketEligible);
  if (matching.length < 3) {
    throw new GameRuleError('INSUFFICIENT_CONTRABAND', `ต้องมี${getGoodLabelTh(goodId)}บนแผงอย่างน้อย 3 ใบ`);
  }

  // Remove 3 matching contraband cards permanently from game
  const toRemoveUids = new Set(matching.slice(0, 3).map((c) => c.uid));
  const removed = [];
  player.stand.contraband = player.stand.contraband.filter((c) => {
    if (toRemoveUids.has(c.uid)) {
      removed.push(c);
      return false;
    }
    return true;
  });
  room.removedFromGame.push(...removed);

  // Give top Black Market card (Tier 1 high first, then Tier 2 low)
  const bmCard = pile.shift();
  player.stand.blackMarket.push(bmCard);

  // Revalidate open bribe offers in case removed contraband was offered
  revalidateBribeOffers(room);

  // Public log announces type only, NOT point value!
  addLog(
    room,
    `🕶️ ${player.name} นำ${getGoodLabelTh(goodId)} 3 ใบไปแลกการ์ดตลาดมืด (คว่ำหน้าบนแผง)!`,
    'black_market',
  );
  room.version += 1;
  return bmCard;
}

function submitBribeOffer(room, playerId, payload = {}) {
  if (room.phase !== 'PHASE_4_INSPECTION') {
    throw new GameRuleError('WRONG_PHASE', 'ยื่นสินบนได้เฉพาะช่วงตรวจค้นเท่านั้น');
  }
  const offeror = getPlayer(room, playerId);
  const targetMerchant = getPlayer(room, payload.targetMerchantId);
  if (!targetMerchant.bag || targetMerchant.bag.status !== 'DECLARED') {
    throw new GameRuleError('BAG_ALREADY_RESOLVED', 'ถุงสินค้านี้ถูกตัดสินใจไปแล้ว');
  }

  const intent = payload.intent === 'INSPECT' ? 'INSPECT' : 'PASS';
  let targetSheriff = 'ALL';
  if (payload.targetSheriff && payload.targetSheriff !== 'ALL') {
    if (!room.sheriffIds.includes(payload.targetSheriff)) {
      throw new GameRuleError('INVALID_TARGET_SHERIFF', 'เป้าหมายนายอำเภอไม่ถูกต้อง');
    }
    targetSheriff = payload.targetSheriff;
  }

  const gold = Math.floor(Number(payload.gold || 0));
  if (!Number.isFinite(gold) || gold < 0 || gold > offeror.gold) {
    throw new GameRuleError('INVALID_BRIBE_GOLD', `จำนวนเหรียญทองต้องอยู่ระหว่าง 0 ถึง ${offeror.gold}`);
  }

  const standLegalIds = [...new Set(Array.isArray(payload.standLegalIds) ? payload.standLegalIds : [])];
  for (const uid of standLegalIds) {
    if (!offeror.stand.legal.some((c) => c.uid === uid)) {
      throw new GameRuleError('INVALID_BRIBE_CARD', 'ไม่พบสินค้าถูกกฎหมายที่ระบุบนแผงของคุณ');
    }
  }

  const standContrabandIds = [...new Set(Array.isArray(payload.standContrabandIds) ? payload.standContrabandIds : [])];
  for (const uid of standContrabandIds) {
    if (!offeror.stand.contraband.some((c) => c.uid === uid)) {
      throw new GameRuleError('INVALID_BRIBE_CARD', 'ไม่พบสินค้าเถื่อนที่ระบุบนแผงของคุณ (การ์ดตลาดมืดใช้ติดสินบนไม่ได้)');
    }
  }

  // Bag-promised goods: ONLY bag owner can promise items from their own bag;
  // Server intentionally does NOT check if those items actually exist inside the bag!
  const bagPromisedGoods = {};
  if (payload.bagPromisedGoods && typeof payload.bagPromisedGoods === 'object') {
    if (offeror.id !== targetMerchant.id) {
      throw new GameRuleError('CANNOT_PROMISE_OTHER_BAG', 'สามารถสัญญาของในถุงได้เฉพาะเจ้าของถุงเท่านั้น');
    }
    for (const [gid, rawCount] of Object.entries(payload.bagPromisedGoods)) {
      const cnt = Math.floor(Number(rawCount || 0));
      if (cnt > 0 && CARDS_BY_ID.has(gid)) {
        bagPromisedGoods[gid] = Math.min(cnt, MASTER_DATA.gameRules.bagMaxCards);
      }
    }
  }

  const promiseText = String(payload.promiseText || '')
    .trim()
    .slice(0, 140);

  const hasContent =
    gold > 0 ||
    standLegalIds.length > 0 ||
    standContrabandIds.length > 0 ||
    Object.keys(bagPromisedGoods).length > 0 ||
    promiseText.length > 0;
  if (!hasContent) {
    throw new GameRuleError('EMPTY_BRIBE', 'กรุณาระบุสินบนอย่างน้อย 1 อย่าง');
  }

  // Upsert offer by (offerorId, targetMerchantId, intent, targetSheriff)
  const existingIdx = room.bribeOffers.findIndex(
    (o) =>
      o.offerorId === offeror.id &&
      o.targetMerchantId === targetMerchant.id &&
      o.intent === intent &&
      o.targetSheriff === targetSheriff,
  );

  const offerObj = {
    id: existingIdx !== -1 ? room.bribeOffers[existingIdx].id : makeOfferId(),
    offerorId: offeror.id,
    targetMerchantId: targetMerchant.id,
    intent,
    targetSheriff,
    gold,
    standLegalIds,
    standContrabandIds,
    bagPromisedGoods,
    promiseText,
    createdAt: Date.now(),
  };

  if (existingIdx !== -1) {
    room.bribeOffers[existingIdx] = offerObj;
  } else {
    room.bribeOffers.push(offerObj);
  }

  const intentText = intent === 'INSPECT' ? `ให้ตรวจถุงของ ${targetMerchant.name}` : `ให้ปล่อยผ่านถุงของ ${targetMerchant.name}`;
  addLog(room, `💰 ${offeror.name} ยื่นข้อเสนอ${intentText} (${gold}G${standLegalIds.length + standContrabandIds.length > 0 ? ` + ของบนแผง ${standLegalIds.length + standContrabandIds.length} ใบ` : ''}${Object.keys(bagPromisedGoods).length > 0 ? ' + ของในถุง' : ''})`, 'bribe');

  room.version += 1;
  return offerObj;
}

function cancelBribeOffer(room, playerId, offerId) {
  if (room.phase !== 'PHASE_4_INSPECTION') {
    throw new GameRuleError('WRONG_PHASE', 'ยกเลิกข้อเสนอได้เฉพาะช่วงตรวจค้นเท่านั้น');
  }
  const idx = room.bribeOffers.findIndex((o) => o.id === offerId);
  if (idx === -1) throw new GameRuleError('OFFER_NOT_FOUND', 'ไม่พบข้อเสนอสินบน');
  if (room.bribeOffers[idx].offerorId !== playerId) {
    throw new GameRuleError('NOT_OFFER_OWNER', 'ยกเลิกได้เฉพาะข้อเสนอของตัวเองเท่านั้น');
  }
  room.bribeOffers.splice(idx, 1);
  room.version += 1;
}

/**
 * Prevent double-spend: invalidate any open bribe offer whose offeror no longer holds
 * the promised gold or stand cards after another transaction occurred.
 */
function revalidateBribeOffers(room) {
  room.bribeOffers = room.bribeOffers.filter((o) => {
    const target = room.players.find((p) => p.id === o.targetMerchantId);
    if (!target || !target.bag || target.bag.status !== 'DECLARED') return false;
    const offeror = room.players.find((p) => p.id === o.offerorId);
    if (!offeror) return false;
    if (o.gold > offeror.gold) return false;
    for (const uid of o.standLegalIds || []) {
      if (!offeror.stand.legal.some((c) => c.uid === uid)) return false;
    }
    for (const uid of o.standContrabandIds || []) {
      if (!offeror.stand.contraband.some((c) => c.uid === uid)) return false;
    }
    return true;
  });
}

function giveCardToRecipient(room, recipient, card) {
  if (recipient.type === 'BOOTY') {
    room.bootyTile.cards.push(card);
  } else {
    const targetPlayer = getPlayer(room, recipient.id);
    if (card.isContraband) {
      targetPlayer.stand.contraband.push(card);
    } else {
      targetPlayer.stand.legal.push(card);
    }
  }
}

function giveGoldToRecipient(room, recipient, amount) {
  if (amount <= 0) return;
  if (recipient.type === 'BOOTY') {
    room.bootyTile.gold += amount;
  } else {
    const targetPlayer = getPlayer(room, recipient.id);
    targetPlayer.gold += amount;
  }
}

function executeBribeTransfer(room, offer, recipient) {
  const offeror = getPlayer(room, offer.offerorId);
  if (offer.gold > offeror.gold) {
    throw new GameRuleError('OFFEROR_INSUFFICIENT_GOLD', 'ผู้เสนอสินบนมีเหรียญทองไม่พอแล้ว');
  }
  for (const uid of offer.standLegalIds || []) {
    if (!offeror.stand.legal.some((c) => c.uid === uid)) {
      throw new GameRuleError('OFFEROR_MISSING_CARD', 'ผู้เสนอสินบนไม่มีสินค้าบนแผงตามที่เสนอแล้ว');
    }
  }
  for (const uid of offer.standContrabandIds || []) {
    if (!offeror.stand.contraband.some((c) => c.uid === uid)) {
      throw new GameRuleError('OFFEROR_MISSING_CARD', 'ผู้เสนอสินบนไม่มีสินค้าเถื่อนบนแผงตามที่เสนอแล้ว');
    }
  }

  // Transfer gold
  if (offer.gold > 0) {
    offeror.gold -= offer.gold;
    giveGoldToRecipient(room, recipient, offer.gold);
  }

  // Transfer stand legal cards
  const legalSet = new Set(offer.standLegalIds || []);
  if (legalSet.size > 0) {
    const moved = [];
    offeror.stand.legal = offeror.stand.legal.filter((c) => {
      if (legalSet.has(c.uid)) {
        moved.push(c);
        return false;
      }
      return true;
    });
    for (const c of moved) giveCardToRecipient(room, recipient, c);
  }

  // Transfer stand contraband cards
  const cbSet = new Set(offer.standContrabandIds || []);
  if (cbSet.size > 0) {
    const moved = [];
    offeror.stand.contraband = offeror.stand.contraband.filter((c) => {
      if (cbSet.has(c.uid)) {
        moved.push(c);
        return false;
      }
      return true;
    });
    for (const c of moved) giveCardToRecipient(room, recipient, c);
  }
}

function pauseInspectionTimer(room) {
  if (room.settings.enableInspectionTimer && room.inspectionTimerEndsAt && !room.inspectionTimerPaused) {
    room.inspectionTimerPausedRemainingMs = Math.max(0, room.inspectionTimerEndsAt - Date.now());
    room.inspectionTimerPaused = true;
    room.inspectionTimerEndsAt = null;
  }
}

function resumeInspectionTimer(room) {
  if (room.settings.enableInspectionTimer && room.inspectionTimerPaused) {
    room.inspectionTimerEndsAt = Date.now() + (room.inspectionTimerPausedRemainingMs || 0);
    room.inspectionTimerPaused = false;
    room.inspectionTimerPausedRemainingMs = 0;
  }
}

/**
 * Charge a monetary penalty from debtor to creditor (PLAYER or BOOTY).
 * Pays cash first; if short, queues DEBT_SETTLEMENT (legal -> contraband -> forgive).
 */
function chargePayment(room, debtorId, creditor, amount, reason = '') {
  if (amount <= 0) return { cashPaid: 0, remainingDebt: 0, forgiven: false };
  const debtor = getPlayer(room, debtorId);
  const cashPaid = Math.min(debtor.gold, amount);
  debtor.gold -= cashPaid;
  giveGoldToRecipient(room, creditor, cashPaid);

  const remainingDebt = amount - cashPaid;
  if (remainingDebt <= 0) {
    return { cashPaid, remainingDebt: 0, forgiven: false };
  }

  // Check if debtor has any payable cards (legal or contraband; NEVER blackMarket)
  const hasLegal = debtor.stand.legal.length > 0;
  const hasContraband = debtor.stand.contraband.length > 0;

  if (!hasLegal && !hasContraband) {
    addLog(
      room,
      `💸 ${debtor.name} จ่ายเงินหมดตัว (${cashPaid}G) และไม่มีสินค้าบนแผง — หนี้คงเหลือ ${remainingDebt}G ถือเป็นอันยกเลิก!`,
      'debt',
    );
    return { cashPaid, remainingDebt: 0, forgiven: true };
  }

  room.pendingDebts.push({
    debtorId,
    creditor,
    originalDebt: amount,
    remainingDebt,
    stage: hasLegal ? 'LEGAL' : 'CONTRABAND',
    reason,
  });

  room.phase = 'DEBT_SETTLEMENT';
  pauseInspectionTimer(room);
  addLog(
    room,
    `⚖️ ${debtor.name} เงินไม่พอจ่ายค่าปรับ! จ่ายสดแล้ว ${cashPaid}G — ต้องเลือกสินค้าบนแผงชดใช้อีก ${remainingDebt}G`,
    'debt',
  );
  return { cashPaid, remainingDebt, forgiven: false };
}

function submitDebtCards(room, debtorId, cardUids = []) {
  if (room.phase !== 'DEBT_SETTLEMENT' || room.pendingDebts.length === 0) {
    throw new GameRuleError('NO_ACTIVE_DEBT', 'ไม่มีรายการค้างชำระหนี้ในขณะนี้');
  }
  const debt = room.pendingDebts[0];
  if (debt.debtorId !== debtorId) {
    throw new GameRuleError('NOT_DEBTOR', 'ไม่ใช่คิวการชดใช้หนี้ของคุณ');
  }
  const debtor = getPlayer(room, debtorId);
  const pool = debt.stage === 'LEGAL' ? debtor.stand.legal : debtor.stand.contraband;

  const uniqueUids = [...new Set(cardUids || [])];
  if (uniqueUids.length === 0 || uniqueUids.length !== (cardUids || []).length) {
    throw new GameRuleError('INVALID_DEBT_SELECTION', 'กรุณาเลือกสินค้าบนแผงอย่างน้อย 1 ใบโดยไม่ซ้ำ');
  }

  const selected = [];
  for (const uid of uniqueUids) {
    const card = pool.find((c) => c.uid === uid);
    if (!card) {
      throw new GameRuleError(
        'WRONG_DEBT_POOL',
        debt.stage === 'LEGAL'
          ? 'ต้องเลือกสินค้าถูกกฎหมายบนแผงจ่ายก่อน (ห้ามข้ามไปของเถื่อน)'
          : 'ต้องเลือกสินค้าเถื่อนบนแผง (ห้ามใช้การ์ดตลาดมืด)',
      );
    }
    selected.push(card);
  }

  const selectedValue = selected.reduce((sum, c) => sum + c.value, 0);
  const selectedAllPool = selected.length === pool.length;

  if (!selectedAllPool && selectedValue < debt.remainingDebt) {
    throw new GameRuleError(
      'INSUFFICIENT_DEBT_VALUE',
      `มูลค่าสินค้าที่เลือก (${selectedValue}G) ยังไม่ครบยอดหนี้ (${debt.remainingDebt}G) กรุณาเลือกเพิ่มหรือเลือกทั้งหมดที่มี`,
    );
  }

  // Prevent accidental overpayment: disallow strictly redundant extra cards
  if (selectedValue > debt.remainingDebt) {
    const smallest = Math.min(...selected.map((c) => c.value));
    if (selectedValue - smallest >= debt.remainingDebt) {
      throw new GameRuleError(
        'OVERPAYMENT_REDUNDANT',
        'คุณเลือกการ์ดเกินความจำเป็น (ไม่ต้องส่งเกินยอดหนี้เพราะไม่มีเงินทอน)',
      );
    }
  }

  // Remove selected cards from debtor's pool & transfer to creditor
  const uidSet = new Set(uniqueUids);
  if (debt.stage === 'LEGAL') {
    debtor.stand.legal = debtor.stand.legal.filter((c) => !uidSet.has(c.uid));
  } else {
    debtor.stand.contraband = debtor.stand.contraband.filter((c) => !uidSet.has(c.uid));
  }

  for (const c of selected) {
    giveCardToRecipient(room, debt.creditor, c);
  }

  const cardNames = selected.map((c) => `${c.nameTh}(${c.value}G)`).join(', ');
  const creditorLabel =
    debt.creditor.type === 'BOOTY' ? 'กองกลาง Booty' : getPlayer(room, debt.creditor.id).name;
  addLog(
    room,
    `⚖️ ${debtor.name} ส่งมอบ ${cardNames} รวม ${selectedValue}G ให้ ${creditorLabel} ชดใช้หนี้`,
    'debt',
  );

  debt.remainingDebt = Math.max(0, debt.remainingDebt - selectedValue);

  if (debt.remainingDebt > 0 && debt.stage === 'LEGAL' && debtor.stand.contraband.length > 0) {
    debt.stage = 'CONTRABAND';
    addLog(
      room,
      `⚖️ ${debtor.name} สินค้าถูกกฎหมายหมดแผงแล้ว ยังค้างอีก ${debt.remainingDebt}G — ต้องเปิดเผยและส่งมอบสินค้าเถื่อน!`,
      'debt',
    );
  } else {
    if (debt.remainingDebt > 0) {
      addLog(
        room,
        `💸 ${debtor.name} หมดแผงแล้ว! หนี้ส่วนที่เหลือ ${debt.remainingDebt}G ถือเป็นอันยกเลิก (Forgiven)`,
        'debt',
      );
    }
    room.pendingDebts.shift();
  }

  revalidateBribeOffers(room);

  if (room.pendingDebts.length === 0) {
    resumeInspectionTimer(room);
    room.phase = 'PHASE_4_INSPECTION';
    checkEndOfInspectionPhase(room);
  }

  room.version += 1;
}

function deliverPassedBag(room, merchant, bagPromiseOffer = null, promiseRecipient = null) {
  const remainingCards = [...merchant.bag.cards];
  const transferredFromBag = [];

  // Fulfill bagPromisedGoods ONLY if actually present in bag; bluffing incurs NO penalty!
  if (bagPromiseOffer && bagPromiseOffer.bagPromisedGoods && promiseRecipient) {
    for (const [goodId, promisedCount] of Object.entries(bagPromiseOffer.bagPromisedGoods)) {
      let left = promisedCount;
      for (let i = remainingCards.length - 1; i >= 0 && left > 0; i--) {
        if (remainingCards[i].id === goodId) {
          const [card] = remainingCards.splice(i, 1);
          giveCardToRecipient(room, promiseRecipient, card);
          transferredFromBag.push(card);
          left -= 1;
        }
      }
    }
  }

  let legalAdded = [];
  let contrabandCount = 0;
  for (const c of remainingCards) {
    if (c.isContraband) {
      merchant.stand.contraband.push(c);
      contrabandCount += 1;
    } else {
      merchant.stand.legal.push(c);
      legalAdded.push(c);
    }
  }

  merchant.bag.status = 'PASSED';

  // Public log reveals ONLY legal goods and hidden count of contraband (never contraband names!)
  const legalSummary = {};
  for (const c of legalAdded) legalSummary[c.nameTh] = (legalSummary[c.nameTh] || 0) + 1;
  const legalParts = Object.entries(legalSummary).map(([k, v]) => `${k}×${v}`);
  const summaryParts = [];
  if (legalParts.length > 0) summaryParts.push(legalParts.join(', '));
  if (contrabandCount > 0) summaryParts.push(`ลับ×${contrabandCount}`);
  if (transferredFromBag.length > 0) summaryParts.push(`ส่งสินบน×${transferredFromBag.length}`);

  addLog(room, `✅ ${merchant.name} ผ่าน (${summaryParts.join(' • ') || '-'})`, 'pass');
}

function executeInspectionOnBag(room, merchant, inspectorIds, penaltyRecipient, truthfulPayers) {
  const declaredGoodId = merchant.bag.declaration.goodId;
  const allCards = [...merchant.bag.cards];
  const matching = allCards.filter((c) => c.id === declaredGoodId);
  const nonMatching = allCards.filter((c) => c.id !== declaredGoodId);

  const isTruthful = nonMatching.length === 0;
  room.revealSeq += 1;

  if (isTruthful) {
    // 100% honest: Merchant keeps all cards; Sheriff/Deputies pay penalty
    const totalPenalty = matching.reduce((sum, c) => sum + c.penalty, 0);
    merchant.stand.legal.push(...matching);
    merchant.bag.status = 'INSPECTED_TRUTH';

    room.lastInspectionReveal = {
      seq: room.revealSeq,
      merchantId: merchant.id,
      merchantName: merchant.name,
      merchantColor: merchant.color,
      inspectorIds: [...inspectorIds],
      declaredGoodId,
      declaredCount: allCards.length,
      isTruthful: true,
      cards: allCards.map((c) => ({ ...c, matched: true })),
      keptCards: matching.map((c) => ({ ...c })),
      confiscatedCards: [],
      totalPenalty,
      ts: Date.now(),
    };

    addLog(room, `🎺 ${merchant.name} บริสุทธิ์! (+${totalPenalty}G)`, 'innocent');

    // Split payment across truthfulPayers (1 sheriff in 3-5P, or 2 deputies in 6P INSPECT+INSPECT)
    const payerCount = truthfulPayers.length;
    const baseShare = Math.floor(totalPenalty / payerCount);
    const extra = totalPenalty % payerCount;
    truthfulPayers.forEach((payerId, idx) => {
      const share = baseShare + (idx < extra ? 1 : 0);
      chargePayment(room, payerId, { type: 'PLAYER', id: merchant.id }, share, 'ค่าชดเชยเปิดตรวจพ่อค้าบริสุทธิ์');
    });
  } else {
    // Busted! Matching cards go to merchant's legal stand; all non-matching confiscated to discardPile
    const totalPenalty = nonMatching.reduce((sum, c) => sum + c.penalty, 0);
    merchant.stand.legal.push(...matching);
    for (const c of nonMatching) {
      discardCardToPile(room, c);
    }
    merchant.bag.status = 'INSPECTED_BUSTED';

    room.lastInspectionReveal = {
      seq: room.revealSeq,
      merchantId: merchant.id,
      merchantName: merchant.name,
      merchantColor: merchant.color,
      inspectorIds: [...inspectorIds],
      declaredGoodId,
      declaredCount: allCards.length,
      isTruthful: false,
      cards: allCards.map((c) => ({ ...c, matched: c.id === declaredGoodId })),
      keptCards: matching.map((c) => ({ ...c })),
      confiscatedCards: nonMatching.map((c) => ({ ...c })),
      totalPenalty,
      ts: Date.now(),
    };

    const confiscatedNames = nonMatching.map((c) => c.nameTh).join(', ');
    addLog(room, `🔨 จับได้ ${merchant.name}! ยึด ${confiscatedNames} (-${totalPenalty}G)`, 'busted');

    chargePayment(room, merchant.id, penaltyRecipient, totalPenalty, 'ค่าปรับลักลอบขนสินค้า');
  }
}

function checkEndOfInspectionPhase(room, rng = null) {
  if (room.pendingDebts.length > 0) return;
  const merchants = getMerchantsClockwise(room);
  const allResolved = merchants.every((m) => m.bag && m.bag.status !== 'DECLARED');
  if (!allResolved) return;

  room.inspectionTimerEndsAt = null;
  room.inspectionTimerPaused = false;
  room.inspectionTimerPausedRemainingMs = 0;

  if (room.mode === 'deputies_and_booty' && (room.bootyTile.gold > 0 || room.bootyTile.cards.length > 0)) {
    beginBootyDistribution(room, rng);
  } else {
    finishRound(room, rng);
  }
}

function startInteractiveInspection(room, merchant, inspectorIds, penaltyRecipient, truthfulPayers, rng = null) {
  pauseInspectionTimer(room);
  room.revealSeq += 1;
  const declaredGoodId = merchant.bag.declaration.goodId;
  const shuffledCards = shuffle(
    merchant.bag.cards.map((c) => ({ ...c, matched: c.id === declaredGoodId })),
    rng,
  );
  room.phase = 'INSPECTION_REVEAL';
  room.activeInspection = {
    seq: room.revealSeq,
    merchantId: merchant.id,
    merchantName: merchant.name,
    merchantColor: merchant.color,
    inspectorIds: [...inspectorIds],
    penaltyRecipient,
    truthfulPayers: [...truthfulPayers],
    declaredGoodId,
    declaredCount: shuffledCards.length,
    cards: shuffledCards,
    flippedIndices: [],
    allFlipped: false,
    isTruthful: null,
    totalPenalty: null,
    settled: false,
    settledAt: null,
  };
  addLog(room, `🔍 กำลังเปิดถุง ${merchant.name} (${shuffledCards.length} ใบ)…`, 'inspect');
}

function flipInspectionCard(room, playerId, { index = null, flipAll = false } = {}, rng = null) {
  if (room.phase !== 'INSPECTION_REVEAL' || !room.activeInspection) {
    throw new GameRuleError('NO_ACTIVE_INSPECTION', 'ไม่ได้อยู่ในฉากเปิดถุง');
  }
  const ai = room.activeInspection;
  if (ai.settled) {
    throw new GameRuleError('ALREADY_REVEALED', 'เปิดการ์ดครบทุกใบแล้ว');
  }
  const caller = getPlayer(room, playerId);
  const canFlip = ai.inspectorIds.includes(playerId) || (caller.isHost && ai.inspectorIds.every((id) => {
    const ins = room.players.find((p) => p.id === id);
    return !ins || ins.isBot || !ins.connected;
  }));
  if (!canFlip) {
    throw new GameRuleError('INSPECTOR_ONLY', 'เฉพาะผู้ตรวจค้นเท่านั้นที่เปิดการ์ดได้');
  }

  if (flipAll) {
    for (let i = 0; i < ai.cards.length; i++) {
      if (!ai.flippedIndices.includes(i)) ai.flippedIndices.push(i);
    }
  } else {
    const idx = Number(index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= ai.cards.length) {
      throw new GameRuleError('INVALID_CARD_INDEX', 'ตำแหน่งการ์ดไม่ถูกต้อง');
    }
    if (ai.flippedIndices.includes(idx)) {
      throw new GameRuleError('ALREADY_FLIPPED', 'การ์ดใบนี้เปิดไปแล้ว');
    }
    ai.flippedIndices.push(idx);
  }

  // When the final card is flipped -> settle verdict & gold immediately, keeping overlay open for verdict slam!
  if (ai.flippedIndices.length >= ai.cards.length) {
    const merchant = getPlayer(room, ai.merchantId);
    executeInspectionOnBag(room, merchant, ai.inspectorIds, ai.penaltyRecipient, ai.truthfulPayers);
    ai.allFlipped = true;
    ai.settled = true;
    ai.settledAt = Date.now();
    ai.isTruthful = room.lastInspectionReveal.isTruthful;
    ai.totalPenalty = room.lastInspectionReveal.totalPenalty;
    // Keep phase in INSPECTION_REVEAL until finishInspectionReveal so verdict stamp shows cleanly before Debt/next round
    room.phase = 'INSPECTION_REVEAL';
  }

  room.version += 1;
  return ai;
}

function finishInspectionReveal(room, playerId = null, rng = null) {
  if (room.phase !== 'INSPECTION_REVEAL' || !room.activeInspection) {
    return false;
  }
  const ai = room.activeInspection;
  if (!ai.settled) {
    throw new GameRuleError('CARDS_NOT_FLIPPED', 'กรุณาเปิดการ์ดให้ครบทุกใบก่อน');
  }
  if (playerId) {
    const caller = getPlayer(room, playerId);
    const allowed = ai.inspectorIds.includes(playerId) || caller.isHost || ai.merchantId === playerId;
    if (!allowed) {
      throw new GameRuleError('INSPECTOR_ONLY', 'รอผู้ตรวจค้นกดดำเนินการต่อ');
    }
  }

  room.activeInspection = null;
  revalidateBribeOffers(room);

  if (room.pendingDebts.length > 0) {
    room.phase = 'DEBT_SETTLEMENT';
    pauseInspectionTimer(room);
  } else {
    resumeInspectionTimer(room);
    room.phase = 'PHASE_4_INSPECTION';
    checkEndOfInspectionPhase(room, rng);
  }
  room.version += 1;
  return true;
}

// --- Standard 3-5 Player Sheriff Actions ---

function resolveBagPass(room, sheriffId, merchantId, acceptedOfferId = null, rng = null) {
  if (room.phase !== 'PHASE_4_INSPECTION') {
    throw new GameRuleError('WRONG_PHASE', 'ไม่ใช่เฟสตรวจค้น');
  }
  if (room.mode === 'deputies_and_booty') {
    throw new GameRuleError('USE_DEPUTY_VOTE', 'โหมด 6 คนต้องใช้ระบบโหวตของรองนายอำเภอ 2 คน');
  }
  if (!isSheriff(room, sheriffId)) {
    throw new GameRuleError('SHERIFF_ONLY', 'เฉพาะนายอำเภอเท่านั้นที่ตัดสินใจได้');
  }
  const merchant = getPlayer(room, merchantId);
  if (!merchant.bag || merchant.bag.status !== 'DECLARED') {
    throw new GameRuleError('BAG_ALREADY_RESOLVED', 'ถุงสินค้านี้ถูกตัดสินใจไปแล้ว');
  }

  let acceptedOffer = null;
  if (acceptedOfferId) {
    acceptedOffer = room.bribeOffers.find((o) => o.id === acceptedOfferId);
    if (!acceptedOffer || acceptedOffer.targetMerchantId !== merchantId || acceptedOffer.intent !== 'PASS') {
      throw new GameRuleError('INVALID_OFFER', 'ข้อเสนอสินบนปล่อยผ่านไม่ถูกต้องหรือหมดอายุแล้ว');
    }
    executeBribeTransfer(room, acceptedOffer, { type: 'PLAYER', id: sheriffId });
    addLog(room, `🤝 รับสินบนจาก ${getPlayer(room, acceptedOffer.offerorId).name} ปล่อยผ่าน ${merchant.name}`, 'bribe');
  }

  const bagPromiseOffer = acceptedOffer && acceptedOffer.offerorId === merchantId ? acceptedOffer : null;
  deliverPassedBag(room, merchant, bagPromiseOffer, { type: 'PLAYER', id: sheriffId });

  revalidateBribeOffers(room);
  checkEndOfInspectionPhase(room, rng);
  room.version += 1;
}

function resolveBagInspect(room, sheriffId, merchantId, acceptedOfferId = null, rng = null, opts = {}) {
  if (room.phase !== 'PHASE_4_INSPECTION') {
    throw new GameRuleError('WRONG_PHASE', 'ไม่ใช่เฟสตรวจค้น');
  }
  if (room.mode === 'deputies_and_booty') {
    throw new GameRuleError('USE_DEPUTY_VOTE', 'โหมด 6 คนต้องใช้ระบบโหวตของรองนายอำเภอ 2 คน');
  }
  if (!isSheriff(room, sheriffId)) {
    throw new GameRuleError('SHERIFF_ONLY', 'เฉพาะนายอำเภอเท่านั้นที่เปิดตรวจถุงได้');
  }
  const merchant = getPlayer(room, merchantId);
  if (!merchant.bag || merchant.bag.status !== 'DECLARED') {
    throw new GameRuleError('BAG_ALREADY_RESOLVED', 'ถุงสินค้านี้ถูกตัดสินใจไปแล้ว');
  }

  if (acceptedOfferId) {
    const acceptedOffer = room.bribeOffers.find((o) => o.id === acceptedOfferId);
    if (!acceptedOffer || acceptedOffer.targetMerchantId !== merchantId || acceptedOffer.intent !== 'INSPECT') {
      throw new GameRuleError('INVALID_OFFER', 'ข้อเสนอสินบนสั่งตรวจไม่ถูกต้องหรือหมดอายุแล้ว');
    }
    executeBribeTransfer(room, acceptedOffer, { type: 'PLAYER', id: sheriffId });
    addLog(room, `🤝 รับสินบนจาก ${getPlayer(room, acceptedOffer.offerorId).name} สั่งเปิดตรวจ ${merchant.name}`, 'bribe');
  }

  if (opts && opts.interactiveReveal) {
    startInteractiveInspection(room, merchant, [sheriffId], { type: 'PLAYER', id: sheriffId }, [sheriffId], rng);
    revalidateBribeOffers(room);
    room.version += 1;
    return;
  }

  executeInspectionOnBag(room, merchant, [sheriffId], { type: 'PLAYER', id: sheriffId }, [sheriffId]);
  revalidateBribeOffers(room);
  checkEndOfInspectionPhase(room, rng);
  room.version += 1;
}

// --- 6-Player Deputies & Booty Voting ---

function castDeputyVote(room, deputyId, merchantId, vote, acceptedOfferId = null, rng = null, opts = {}) {
  if (room.phase !== 'PHASE_4_INSPECTION') {
    throw new GameRuleError('WRONG_PHASE', 'ไม่ใช่เฟสตรวจค้น');
  }
  if (room.mode !== 'deputies_and_booty') {
    throw new GameRuleError('NOT_DEPUTY_MODE', 'ใช้ได้เฉพาะโหมด 6 คน (Deputies & Booty)');
  }
  if (!isSheriff(room, deputyId)) {
    throw new GameRuleError('DEPUTY_ONLY', 'เฉพาะรองนายอำเภอเท่านั้นที่โหวตได้');
  }
  if (vote !== 'PASS' && vote !== 'INSPECT') {
    throw new GameRuleError('INVALID_VOTE', 'ต้องเลือก PASS หรือ INSPECT เท่านั้น');
  }
  const merchant = getPlayer(room, merchantId);
  if (!merchant.bag || merchant.bag.status !== 'DECLARED') {
    throw new GameRuleError('BAG_ALREADY_RESOLVED', 'ถุงสินค้านี้ถูกตัดสินใจไปแล้ว');
  }

  // Validate optional acceptedOfferId if provided
  if (acceptedOfferId) {
    const offer = room.bribeOffers.find((o) => o.id === acceptedOfferId);
    if (!offer || offer.targetMerchantId !== merchantId || offer.intent !== vote) {
      throw new GameRuleError('INVALID_OFFER', 'ข้อเสนอสินบนไม่ตรงกับการตัดสินใจที่เลือก');
    }
    if (offer.targetSheriff !== 'ALL' && offer.targetSheriff !== deputyId) {
      throw new GameRuleError('OFFER_NOT_FOR_YOU', 'ข้อเสนอนี้ไม่ได้ยื่นให้คุณ');
    }
  }

  merchant.bag.deputyVotes[deputyId] = { vote, acceptedOfferId: acceptedOfferId || null };

  const [d1, d2] = room.sheriffIds;
  const v1 = merchant.bag.deputyVotes[d1];
  const v2 = merchant.bag.deputyVotes[d2];

  if (v1 && v2) {
    // Both Deputies have voted -> resolve bag!
    if (v1.vote === 'PASS' && v2.vote === 'PASS') {
      let jointBagPromise = null;
      const handledOfferIds = new Set();

      for (const [depId, v] of [
        [d1, v1],
        [d2, v2],
      ]) {
        if (!v.acceptedOfferId || handledOfferIds.has(v.acceptedOfferId)) continue;
        const offer = room.bribeOffers.find((o) => o.id === v.acceptedOfferId);
        if (!offer) continue;
        if (offer.targetSheriff === 'ALL') {
          executeBribeTransfer(room, offer, { type: 'BOOTY' });
          if (offer.offerorId === merchantId) jointBagPromise = { offer, recipient: { type: 'BOOTY' } };
          handledOfferIds.add(offer.id);
        } else if (offer.targetSheriff === depId) {
          executeBribeTransfer(room, offer, { type: 'PLAYER', id: depId });
          if (offer.offerorId === merchantId && !jointBagPromise) {
            jointBagPromise = { offer, recipient: { type: 'PLAYER', id: depId } };
          }
          handledOfferIds.add(offer.id);
        }
      }

      deliverPassedBag(
        room,
        merchant,
        jointBagPromise ? jointBagPromise.offer : null,
        jointBagPromise ? jointBagPromise.recipient : null,
      );
      revalidateBribeOffers(room);
      checkEndOfInspectionPhase(room, rng);
    } else if (v1.vote === 'INSPECT' && v2.vote === 'INSPECT') {
      const handledOfferIds = new Set();
      for (const [depId, v] of [
        [d1, v1],
        [d2, v2],
      ]) {
        if (!v.acceptedOfferId || handledOfferIds.has(v.acceptedOfferId)) continue;
        const offer = room.bribeOffers.find((o) => o.id === v.acceptedOfferId);
        if (!offer) continue;
        const recipient = offer.targetSheriff === 'ALL' ? { type: 'BOOTY' } : { type: 'PLAYER', id: depId };
        executeBribeTransfer(room, offer, recipient);
        handledOfferIds.add(offer.id);
      }

      if (opts && opts.interactiveReveal) {
        startInteractiveInspection(room, merchant, [d1, d2], { type: 'BOOTY' }, [d1, d2], rng);
        revalidateBribeOffers(room);
      } else {
        executeInspectionOnBag(room, merchant, [d1, d2], { type: 'BOOTY' }, [d1, d2]);
        revalidateBribeOffers(room);
        checkEndOfInspectionPhase(room, rng);
      }
    } else {
      const inspectorId = v1.vote === 'INSPECT' ? d1 : d2;
      const passerId = v1.vote === 'PASS' ? d1 : d2;
      const inspectorVote = merchant.bag.deputyVotes[inspectorId];
      const passerVote = merchant.bag.deputyVotes[passerId];

      if (passerVote.acceptedOfferId) {
        const pOffer = room.bribeOffers.find((o) => o.id === passerVote.acceptedOfferId);
        if (pOffer && pOffer.targetSheriff === passerId) {
          executeBribeTransfer(room, pOffer, { type: 'PLAYER', id: passerId });
        }
      }
      if (inspectorVote.acceptedOfferId) {
        const iOffer = room.bribeOffers.find((o) => o.id === inspectorVote.acceptedOfferId);
        if (iOffer && (iOffer.targetSheriff === inspectorId || iOffer.targetSheriff === 'ALL')) {
          executeBribeTransfer(room, iOffer, { type: 'PLAYER', id: inspectorId });
        }
      }

      addLog(room, `⚔️ เสียงแตก! ${getPlayer(room, inspectorId).name} ตรวจถุง ${merchant.name} คนเดียว`, 'inspect');
      if (opts && opts.interactiveReveal) {
        startInteractiveInspection(room, merchant, [inspectorId], { type: 'PLAYER', id: inspectorId }, [inspectorId], rng);
        revalidateBribeOffers(room);
      } else {
        executeInspectionOnBag(room, merchant, [inspectorId], { type: 'PLAYER', id: inspectorId }, [inspectorId]);
        revalidateBribeOffers(room);
        checkEndOfInspectionPhase(room, rng);
      }
    }
  }

  room.version += 1;
}

// --- 6-Player Booty Distribution ---

function beginBootyDistribution(room, rng = null) {
  const [d1Id, d2Id] = room.sheriffIds;
  const d1 = getPlayer(room, d1Id);
  const d2 = getPlayer(room, d2Id);

  // Split evenly divisible gold immediately
  const totalGold = room.bootyTile.gold;
  const evenGoldEach = Math.floor(totalGold / 2);
  const remainderGold = totalGold % 2;
  d1.gold += evenGoldEach;
  d2.gold += evenGoldEach;

  // Split pairs of identical card IDs immediately
  const cardsByGoodId = new Map();
  for (const c of room.bootyTile.cards) {
    if (!cardsByGoodId.has(c.id)) cardsByGoodId.set(c.id, []);
    cardsByGoodId.get(c.id).push(c);
  }

  const evenCardsEach = [];
  const remainderCards = [];
  for (const list of cardsByGoodId.values()) {
    while (list.length >= 2) {
      const c1 = list.pop();
      const c2 = list.pop();
      giveCardToRecipient(room, { type: 'PLAYER', id: d1Id }, c1);
      giveCardToRecipient(room, { type: 'PLAYER', id: d2Id }, c2);
      evenCardsEach.push(c1);
    }
    if (list.length === 1) {
      remainderCards.push(list.pop());
    }
  }

  room.bootyTile = { gold: remainderGold, cards: [...remainderCards] };

  if (evenGoldEach > 0 || evenCardsEach.length > 0) {
    addLog(
      room,
      `🪙 แบ่งกองกลาง Booty เท่ากันให้ ${d1.name} และ ${d2.name} คนละ ${evenGoldEach}G${evenCardsEach.length > 0 ? ` + สินค้า ${evenCardsEach.length} ใบ` : ''}`,
      'booty',
    );
  }

  if (remainderGold === 0 && remainderCards.length === 0) {
    room.bootyDistribution = null;
    finishRound(room, rng);
    return;
  }

  room.phase = 'BOOTY_DISTRIBUTION';
  room.bootyDistribution = {
    evenGoldEach,
    evenCardsEach,
    remainderGold,
    remainderCards,
    proposals: {},
    deadlineAt: Date.now() + 30000,
  };
  addLog(
    room,
    `⚖️ กองกลาง Booty มีเศษแบ่งไม่ลงตัว (${remainderGold}G, การ์ด ${remainderCards.length} ใบ) — รองนายอำเภอทั้งสองมีเวลา 30 วินาทีตกลงกัน!`,
    'booty',
  );
}

function normalizeBootyProposal(room, proposal = {}) {
  const bd = room.bootyDistribution;
  const validTargets = new Set([...room.sheriffIds, 'DISCARD']);
  const goldTo = bd.remainderGold > 0 ? (validTargets.has(proposal.goldTo) ? proposal.goldTo : 'DISCARD') : null;
  const cardsTo = {};
  for (const c of bd.remainderCards) {
    const target = proposal.cardsTo && proposal.cardsTo[c.uid];
    cardsTo[c.uid] = validTargets.has(target) ? target : 'DISCARD';
  }
  return { goldTo, cardsTo };
}

function submitBootyProposal(room, deputyId, proposal = {}, rng = null) {
  if (room.phase !== 'BOOTY_DISTRIBUTION' || !room.bootyDistribution) {
    throw new GameRuleError('WRONG_PHASE', 'ไม่ได้อยู่ในช่วงแบ่งกองกลาง Booty');
  }
  if (!isSheriff(room, deputyId)) {
    throw new GameRuleError('DEPUTY_ONLY', 'เฉพาะรองนายอำเภอทั้ง 2 คนเท่านั้นที่ตกลงแบ่งกองกลางได้');
  }

  const normalized = normalizeBootyProposal(room, proposal);
  room.bootyDistribution.proposals[deputyId] = normalized;

  const [d1, d2] = room.sheriffIds;
  const p1 = room.bootyDistribution.proposals[d1];
  const p2 = room.bootyDistribution.proposals[d2];

  if (p1 && p2 && JSON.stringify(p1) === JSON.stringify(p2)) {
    // Agreement reached!
    if (room.bootyDistribution.remainderGold > 0 && p1.goldTo && p1.goldTo !== 'DISCARD') {
      giveGoldToRecipient(room, { type: 'PLAYER', id: p1.goldTo }, room.bootyDistribution.remainderGold);
    }
    for (const c of room.bootyDistribution.remainderCards) {
      const target = p1.cardsTo[c.uid];
      if (target && target !== 'DISCARD') {
        giveCardToRecipient(room, { type: 'PLAYER', id: target }, c);
      } else {
        discardCardToPile(room, c);
      }
    }
    addLog(room, '🤝 รองนายอำเภอทั้งสองตกลงแบ่งเศษกองกลาง Booty สำเร็จ!', 'booty');
    room.bootyTile = { gold: 0, cards: [] };
    room.bootyDistribution = null;
    finishRound(room, rng);
  }

  room.version += 1;
}

function resolveBootyTimeout(room, rng = null) {
  if (room.phase !== 'BOOTY_DISTRIBUTION' || !room.bootyDistribution) return false;
  for (const c of room.bootyDistribution.remainderCards) {
    discardCardToPile(room, c);
  }
  addLog(room, '⏱️ หมดเวลาตกลงแบ่ง Booty! เศษเงินและสินค้าถูกคืนเข้าธนาคารและกองทิ้ง', 'booty');
  room.bootyTile = { gold: 0, cards: [] };
  room.bootyDistribution = null;
  finishRound(room, rng);
  room.version += 1;
  return true;
}

function resolveInspectionTimeout(room, rng = null) {
  if (room.phase !== 'PHASE_4_INSPECTION') return false;
  if (!room.settings.enableInspectionTimer || room.inspectionTimerPaused) return false;

  const unresolved = getMerchantsClockwise(room).filter((m) => m.bag && m.bag.status === 'DECLARED');
  if (unresolved.length === 0) return false;

  addLog(room, `⏱️ หมดเวลาตรวจค้น! ถุงที่เหลือ (${unresolved.length} ถุง) ผ่านด่านฟรีทั้งหมด!`, 'system');
  for (const m of unresolved) {
    deliverPassedBag(room, m, null, null);
  }
  revalidateBribeOffers(room);
  checkEndOfInspectionPhase(room, rng);
  room.version += 1;
  return true;
}

// ============================================================================
// PHASE 5: END ROUND & GAME OVER SCORING
// ============================================================================

function finishRound(room, rng = null) {
  room.phase = 'PHASE_5_END_ROUND';

  if (room.round >= room.totalRounds) {
    // Discard remaining hands (do not score)
    for (const p of room.players) {
      if (p.hand.length > 0) {
        for (const c of p.hand) discardCardToPile(room, c);
        p.hand = [];
      }
      p.bag = null;
      p.stagedDiscard = [];
      p.pendingDiscard = [];
    }
    room.finalScoring = calculateFinalScores(room);
    room.phase = 'GAME_OVER_SCORING';

    const winnerNames = room.finalScoring.winners.map((w) => w.name).join(' & ');
    addLog(
      room,
      `🏆 จบเกม! ผู้ชนะคือ ${winnerNames} (${room.finalScoring.winners[0]?.totalScore || 0} คะแนน)`,
      'victory',
    );
    return;
  }

  // Draw everyone back up to handSize clockwise from left of outgoing Sheriff
  const targetHandSize = room.settings.handSize === 7 ? 7 : 6;
  const drawOrder = getAllPlayersClockwiseFromLeftOfSheriff(room);
  for (const p of drawOrder) {
    const need = Math.max(0, targetHandSize - p.hand.length);
    if (need > 0) {
      drawCardsIntoHand(room, p, need, rng);
    }
  }

  // Advance round & rotate Sheriff / Deputies
  room.round += 1;
  if (room.mode === 'deputies_and_booty') {
    assignNextDeputies(room, rng);
  } else {
    room.sheriffIndex = (room.sheriffIndex + 1) % room.players.length;
    room.sheriffIds = [room.players[room.sheriffIndex].id];
  }

  beginMarketPhase(room);
}

module.exports = {
  MASTER_DATA,
  PLAYER_COLORS,
  CARDS_BY_ID,
  BLACK_MARKET_BY_ID,
  GameRuleError,
  createDefaultSettings,
  createPlayerObj,
  createRoom,
  updateSettings,
  buildDeck,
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
  revalidateBribeOffers,
  resolveBagPass,
  resolveBagInspect,
  flipInspectionCard,
  finishInspectionReveal,
  castDeputyVote,
  submitDebtCards,
  submitBootyProposal,
  resolveBootyTimeout,
  resolveInspectionTimeout,
  finishRound,
};
