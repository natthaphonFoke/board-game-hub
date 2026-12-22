'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MANIFEST_PATH = path.join(__dirname, 'public', 'assets', 'manifest.json');

const PLAYER_COLORS = [
  '#ef4444', // Red
  '#3b82f6', // Blue
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#a855f7', // Purple
  '#ec4899', // Pink
];

const MAX_HAND_SIZE = 12;
const DRAW_PER_OPTION_A = 3;
const STARTING_HAND_SIZE = 5;
const RECRUITMENT_SET_SIZE = 3;

// Start position just outside Space 1 (bottom-left corner) so 1st roll counts Space 1 as step 1!
const START_POS = { x: 27.2, y: 89.2, label: 'จุดเริ่มต้น (หน้าช่องที่ 1)' };

// 16 clockwise spaces around the centered 600x600 board inside the 1280x700 stage
const BOARD_SPACES = [
  { idx: 0,  spaceNumber: 1,  label: 'ช่อง 1 (มุมซ้ายล่าง)',  x: 32.65, y: 80.21, shares: 6, totalClans: 5, reqSummary: 'บังคับ A เหลือง + B ฟ้า + C แดง + เลือก 2 จาก [D ชมพู / E เขียว / F ส้ม]' },
  { idx: 1,  spaceNumber: 2,  label: 'ช่อง 2 (ซ้ายล่าง)',     x: 32.65, y: 64.36, shares: 4, totalClans: 3, reqSummary: 'บังคับ A เหลือง + เลือก 1 [D/E] + เลือก 1 [B/C]' },
  { idx: 2,  spaceNumber: 3,  label: 'ช่อง 3 (ซ้ายกลาง)',     x: 32.65, y: 48.50, shares: 3, totalClans: 2, reqSummary: 'บังคับ D ชมพู + F ส้ม' },
  { idx: 3,  spaceNumber: 4,  label: 'ช่อง 4 (ซ้ายบน)',       x: 32.65, y: 32.64, shares: 4, totalClans: 3, reqSummary: 'เลือก 3 จาก [A เหลือง / C แดง / D ชมพู / F ส้ม]' },
  { idx: 4,  spaceNumber: 5,  label: 'ช่อง 5 (มุมซ้ายบน)',    x: 32.65, y: 16.78, shares: 6, totalClans: 5, reqSummary: 'บังคับ B ฟ้า + C แดง + เลือก 3 จาก [A เหลือง / D ชมพู / E เขียว / F ส้ม]' },
  { idx: 5,  spaceNumber: 6,  label: 'ช่อง 6 (บนซ้าย)',       x: 41.33, y: 16.78, shares: 5, totalClans: 4, reqSummary: 'เลือก 4 จากทุกตระกูล (A/B/C/D/E/F)' },
  { idx: 6,  spaceNumber: 7,  label: 'ช่อง 7 (บนกลาง)',       x: 50.00, y: 16.78, shares: 4, totalClans: 3, reqSummary: 'บังคับ B ฟ้า + C แดง + F ส้ม' },
  { idx: 7,  spaceNumber: 8,  label: 'ช่อง 8 (บนขวา)',        x: 58.67, y: 16.78, shares: 5, totalClans: 4, reqSummary: 'เลือก 2 [B/C/E] + เลือก 2 [A/D/F]' },
  { idx: 8,  spaceNumber: 9,  label: 'ช่อง 9 (มุมขวาบน)',     x: 67.35, y: 16.78, shares: 6, totalClans: 5, reqSummary: 'บังคับ D ชมพู + E เขียว + เลือก 3 จาก [A เหลือง / B ฟ้า / C แดง / F ส้ม]' },
  { idx: 9,  spaceNumber: 10, label: 'ช่อง 10 (ขวาบน)',       x: 67.35, y: 32.64, shares: 4, totalClans: 3, reqSummary: 'บังคับ D ชมพู + E เขียว + เลือก 1 [A/B]' },
  { idx: 10, spaceNumber: 11, label: 'ช่อง 11 (ขวากลาง)',     x: 67.35, y: 48.50, shares: 4, totalClans: 3, reqSummary: 'เลือก 1 [E/F] + เลือก 1 [C/D] + เลือก 1 [A/B]' },
  { idx: 11, spaceNumber: 12, label: 'ช่อง 12 (ขวาล่าง)',     x: 67.35, y: 64.36, shares: 3, totalClans: 2, reqSummary: 'บังคับ A เหลือง + E เขียว' },
  { idx: 12, spaceNumber: 13, label: 'ช่อง 13 (มุมขวาล่าง)',  x: 67.35, y: 80.21, shares: 6, totalClans: 5, reqSummary: 'บังคับ B ฟ้า + เลือก 4 จาก [A เหลือง / C แดง / D ชมพู / E เขียว / F ส้ม]' },
  { idx: 13, spaceNumber: 14, label: 'ช่อง 14 (ล่างขวา)',     x: 58.67, y: 80.21, shares: 3, totalClans: 2, reqSummary: 'บังคับ C แดง + F ส้ม' },
  { idx: 14, spaceNumber: 15, label: 'ช่อง 15 (ล่างกลาง)',    x: 50.00, y: 80.21, shares: 5, totalClans: 4, reqSummary: 'เลือก 4 จาก [A เหลือง / C แดง / D ชมพู / E เขียว / F ส้ม]' },
  { idx: 15, spaceNumber: 16, label: 'ช่อง 16 (ล่างซ้าย)',    x: 41.33, y: 80.21, shares: 4, totalClans: 3, reqSummary: 'เลือก 2 [A/B/F] + เลือก 1 [D/E]' },
];

// Discard, Deck, and Deal Stack zones (% coordinates) on the outer wings
const DECK_ZONE = { x: 8.5, y: 27, w: 12, h: 25 };
const DISCARD_ZONE = { x: 8.5, y: 71, w: 12, h: 25 };
const DEAL_STACK_POS = { x: 90.5, y: 22 };

function findNearestBoardSpace(x, y) {
  let best = 0;
  let bestDist = Infinity;
  for (const sp of BOARD_SPACES) {
    const d = (sp.x - x) ** 2 + (sp.y - y) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = sp.idx;
    }
  }
  return best;
}

let cachedManifest = null;
function getManifest() {
  if (!cachedManifest) {
    cachedManifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  }
  return cachedManifest;
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatServerTime(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function addLog(state, message, type = 'info') {
  const entry = {
    id: crypto.randomUUID().slice(0, 8),
    time: formatServerTime(),
    message,
    type,
  };
  state.logs.push(entry);
  if (state.logs.length > 80) {
    state.logs = state.logs.slice(-80);
  }
  return entry;
}

function calcCashTotal(cash) {
  if (!cash) return 0;
  return (cash[1] || 0) * 1 + (cash[2] || 0) * 2 + (cash[5] || 0) * 5 + (cash[10] || 0) * 10;
}

function calcCashCount(cash) {
  if (!cash) return 0;
  return (cash[1] || 0) + (cash[2] || 0) + (cash[5] || 0) + (cash[10] || 0);
}

function addCashOptimal(player, amountM) {
  if (!player.cash) player.cash = { 1: 0, 2: 0, 5: 0, 10: 0 };
  let rem = Math.max(0, Math.floor(amountM));
  let billsAdded = 0;
  for (const d of [10, 5, 2, 1]) {
    const cnt = Math.floor(rem / d);
    if (cnt > 0) {
      player.cash[d] = (player.cash[d] || 0) + cnt;
      rem -= cnt * d;
      billsAdded += cnt;
    }
  }
  return billsAdded;
}

function buildInfluenceDeck(manifest) {
  const cards = [];
  let seq = 1;
  const makeCard = (cardType, title, frontImage, meta = {}) => ({
    id: `card_${String(seq++).padStart(3, '0')}`,
    type: 'card',
    cardType,
    title,
    frontImage,
    backImage: manifest.cardBack.path,
    zone: 'deck', // 'deck' | 'table' | 'hand' | 'discard'
    ownerId: null,
    faceUp: false,
    x: DECK_ZONE.x,
    y: DECK_ZONE.y,
    zIndex: 10,
    lockedBy: null,
    ...meta,
  });

  const effMap = Object.fromEntries(manifest.effects.map((e) => [e.code, e]));

  for (let i = 0; i < 33; i++) {
    cards.push(makeCard('RECRUITMENT', 'Recruitment (ชุด 3 ใบ)', effMap.RECRUITMENT.path));
  }
  for (const clan of manifest.clans) {
    for (let i = 0; i < 4; i++) {
      cards.push(makeCard('CLAN', clan.label, clan.path, { investorCode: clan.code, investorId: clan.investorId || `investor_${clan.code}` }));
    }
  }
  for (const tr of manifest.travelSpecific) {
    for (let i = 0; i < 3; i++) {
      cards.push(makeCard('TRAVEL_SPECIFIC', tr.label, tr.path, { investorCode: tr.code, investorId: tr.investorId || `investor_${tr.code}` }));
    }
  }
  for (let i = 0; i < 5; i++) {
    cards.push(makeCard('TRAVEL_WILD', 'Travel Wild (?)', effMap.TRAVEL_WILD.path));
  }
  for (let i = 0; i < 10; i++) {
    cards.push(makeCard('IM_THE_BOSS', "I'm the BOSS!", effMap.IM_THE_BOSS.path));
  }
  for (let i = 0; i < 10; i++) {
    cards.push(makeCard('STOP', 'STOP!', effMap.STOP.path));
  }

  return cards;
}

function createDefaultTurnState() {
  return {
    phase: 'choose_turn', // 'choose_turn' | 'discard_excess' | 'negotiation' | 'fail_pending' | 'endgame_check' | 'game_over'
    currentBossId: null,
    bossHistory: [],
    travelingClans: [], // investorIds currently on Travel (attached to Clan Tile, NOT player!)
    lastRecruitment: null, // { investorId, prevOwnerId, newOwnerId }
    closedDealNumber: null,
    endgameCheckPending: false,
    discardRequired: 0,
  };
}

function createInitialRoomState(roomId) {
  const manifest = getManifest();
  const objects = {};

  // 1. Boss Pawn at Start (before Space 1)
  objects['boss_pawn'] = {
    id: 'boss_pawn',
    type: 'boss_pawn',
    title: 'Boss Pawn',
    frontImage: manifest.bossPawn.path,
    backImage: manifest.bossPawn.path,
    zone: 'table',
    faceUp: true,
    x: START_POS.x,
    y: START_POS.y,
    zIndex: 500,
    lockedBy: null,
  };

  // 2. 6 Investor Ownership map
  const investorOwners = {};
  manifest.investors.forEach((inv) => {
    investorOwners[inv.id] = null;
  });

  // 3. 15 Deal Tiles (#1 on top -> #15 on bottom)
  manifest.dealFronts.forEach((deal) => {
    const num = deal.dealNumber;
    const stackOffset = (15 - num) * 0.08;
    objects[deal.id] = {
      id: deal.id,
      type: 'deal',
      dealNumber: num,
      shareValue: deal.shareValue,
      title: deal.label,
      frontImage: deal.path,
      backImage: deal.backPath,
      zone: 'table',
      faceUp: true,
      x: DEAL_STACK_POS.x - stackOffset,
      y: DEAL_STACK_POS.y - stackOffset,
      zIndex: 200 + (16 - num),
      lockedBy: null,
    };
  });

  // 4. 100 Influence Cards in shuffled deck
  const cards = buildInfluenceDeck(manifest);
  for (const c of cards) objects[c.id] = c;
  const deckOrder = shuffleArray(cards.map((c) => c.id));

  const state = {
    schemaVersion: 4,
    roomId,
    createdAt: Date.now(),
    maxZIndex: 505,
    players: {},
    playerOrder: [],
    objects,
    investorOwners,
    bossSpaceIndex: -1, // -1 = Start (before Space 1)
    closedSpaces: {}, // { [spaceIdx]: dealNumber }
    currentTurnIndex: 0, // ORIGINAL Active Player index (NEVER changes on Boss steal!)
    turnState: createDefaultTurnState(),
    gameEnded: false,
    winners: [],
    deckOrder,
    discardOrder: [],
    dice: { value: 6, rolledBy: null, rolledAt: null, rollSeq: 0 },
    cashRevealed: false,
    logs: [],
  };

  addLog(state, `สร้างห้อง ${roomId} พร้อมอุปกรณ์เกมครบชุด — เมื่อเพื่อนเข้าครบ 3–6 คน หัวห้องกด ⚡ Auto Setup เริ่มเกมได้เลย!`, 'system');
  return state;
}

function getPlayerHandCount(state, playerId) {
  return Object.values(state.objects || {}).filter(
    (o) => o.type === 'card' && o.zone === 'hand' && o.ownerId === playerId
  ).length;
}

function getNextOpenDeal(state) {
  const openDeals = Object.values(state.objects || {})
    .filter((o) => o.type === 'deal' && o.zone === 'table' && o.faceUp === true)
    .sort((a, b) => a.dealNumber - b.dealNumber);
  return openDeals[0] || null;
}

/**
 * Check if a board space is permanently locked/closed.
 */
function isSpaceClosed(state, spaceIdx) {
  if (!Number.isInteger(spaceIdx) || spaceIdx < 0) return false;
  if (state.closedSpaces && state.closedSpaces[spaceIdx]) return true;
  return false;
}

/**
 * Official Section 4 Movement:
 * - First roll (bossSpaceIndex === -1): Space 1 (idx 0) is step 1 clockwise.
 * - Counts ONLY Open Spaces, completely skipping all Closed Spaces permanently!
 */
function moveBossPawnSkippingClosed(state, steps) {
  const n = Math.max(1, Math.min(6, Number(steps) || 1));
  const total = BOARD_SPACES.length;
  let cur = Number.isInteger(state.bossSpaceIndex) ? state.bossSpaceIndex : -1;
  let remaining = n;
  let guard = 0;

  while (remaining > 0 && guard < total * 10) {
    cur = cur === -1 ? 0 : (cur + 1) % total;
    if (!isSpaceClosed(state, cur)) {
      remaining--;
    }
    guard++;
  }

  state.bossSpaceIndex = cur;
  const sp = BOARD_SPACES[cur];
  if (state.objects['boss_pawn'] && sp) {
    state.objects['boss_pawn'].x = sp.x;
    state.objects['boss_pawn'].y = sp.y;
    state.maxZIndex += 1;
    state.objects['boss_pawn'].zIndex = state.maxZIndex;
  }
  return sp;
}

/**
 * Official Section 3 Option A Draw (3 cards):
 * - Mid-draw auto-reshuffle of discard pile if deck runs out.
 * - If both deck & discard empty, draws whatever is available.
 * - Supports Hand Cycling (12 cards -> draws 3 to 15 -> discards 3 back to 12!).
 */
function drawCardsForPlayer(state, playerId, count = DRAW_PER_OPTION_A) {
  let drawn = 0;
  let reshuffled = false;

  for (let i = 0; i < count; i++) {
    if (state.deckOrder.length === 0) {
      if (state.discardOrder.length > 0) {
        const recycled = state.discardOrder.length;
        for (const cid of state.discardOrder) {
          const c = state.objects[cid];
          if (c) {
            c.zone = 'deck';
            c.ownerId = null;
            c.lastOwnerId = null;
            c.used = false;
            c.faceUp = false;
            c.lockedBy = null;
            c.x = DECK_ZONE.x;
            c.y = DECK_ZONE.y;
            state.deckOrder.push(cid);
          }
        }
        state.discardOrder = [];
        state.deckOrder = shuffleArray(state.deckOrder);
        reshuffled = true;
        addLog(state, `♻️ กองจั่วหมดระหว่างจั่ว — สับกองทิ้ง ${recycled} ใบกลับมาเป็นกองจั่วใหม่ทันที`, 'shuffle');
      } else {
        break;
      }
    }

    const cid = state.deckOrder.pop();
    const card = state.objects[cid];
    if (card) {
      card.zone = 'hand';
      card.ownerId = playerId;
      card.lastOwnerId = playerId;
      card.used = false;
      card.faceUp = false;
      card.lockedBy = null;
      drawn++;
    }
  }

  return { drawn, reshuffled };
}

/**
 * Official Section 2 Setup (Host Only):
 * - Pawn at Start (-1, before Space 1)
 * - Deal Tiles #1 (top) .. #15 (bottom)
 * - Clan Tiles distribution:
 *     3 players -> 2 tiles each (0 unassigned)
 *     4 players -> 1 tile each (2 unassigned)
 *     5 players -> 1 tile each (1 unassigned)
 *     6 players -> 1 tile each (0 unassigned)
 * - 100 Influence Cards shuffled, deal 5 to each player
 * - Randomize First Player!
 */
function runAutoSetup(state, actorName) {
  const manifest = getManifest();
  const seatedPlayers = state.playerOrder.filter((pid) => state.players[pid]);
  const count = seatedPlayers.length;

  // Reset cash, reveal, winners
  state.cashRevealed = false;
  state.gameEnded = false;
  state.winners = [];
  for (const pid of seatedPlayers) {
    state.players[pid].cash = { 1: 0, 2: 0, 5: 0, 10: 0 };
  }

  // 1. Pawn at Start (-1, before Space 1)
  state.bossSpaceIndex = -1;
  state.closedSpaces = {};
  state.turnState = createDefaultTurnState();
  if (state.objects['boss_pawn']) {
    state.objects['boss_pawn'].x = START_POS.x;
    state.objects['boss_pawn'].y = START_POS.y;
    state.objects['boss_pawn'].zIndex = 500;
    state.objects['boss_pawn'].lockedBy = null;
  }

  // 2. Stack Deal Tiles #1..#15
  for (let num = 1; num <= 15; num++) {
    const d = state.objects[`deal_${num}`];
    if (d) {
      const stackOffset = (15 - num) * 0.08;
      d.zone = 'table';
      d.faceUp = true;
      d.x = DEAL_STACK_POS.x - stackOffset;
      d.y = DEAL_STACK_POS.y - stackOffset;
      d.zIndex = 200 + (16 - num);
      d.lockedBy = null;
    }
  }

  // 3. Official Clan Tiles distribution (3p => 2 each; 4-6p => 1 each)
  state.investorOwners = {};
  const investorIds = shuffleArray(manifest.investors.map((inv) => inv.id));
  for (const invId of investorIds) {
    state.investorOwners[invId] = null;
    if (state.objects[invId]) delete state.objects[invId];
  }

  const tilesPerPlayer = count === 3 ? 2 : 1;
  let invIdx = 0;
  for (const pid of seatedPlayers) {
    for (let t = 0; t < tilesPerPlayer && invIdx < investorIds.length; t++) {
      state.investorOwners[investorIds[invIdx++]] = pid;
    }
  }
  const unassignedCount = Math.max(0, investorIds.length - invIdx);

  // 4. Shuffle all 100 Influence Cards & deal 5 to each player
  const allCardIds = Object.values(state.objects)
    .filter((o) => o.type === 'card')
    .map((o) => o.id);
  for (const cid of allCardIds) {
    const c = state.objects[cid];
    c.zone = 'deck';
    c.ownerId = null;
    c.lastOwnerId = null;
    c.used = false;
    c.faceUp = false;
    c.x = DECK_ZONE.x;
    c.y = DECK_ZONE.y;
    c.zIndex = 10;
    c.lockedBy = null;
  }
  const shuffled = shuffleArray(allCardIds);
  state.discardOrder = [];
  for (const pid of seatedPlayers) {
    for (let k = 0; k < STARTING_HAND_SIZE && shuffled.length > 0; k++) {
      const cid = shuffled.pop();
      const card = state.objects[cid];
      card.zone = 'hand';
      card.ownerId = pid;
      card.lastOwnerId = pid;
      card.faceUp = false;
    }
  }
  state.deckOrder = shuffled;
  state.maxZIndex = 510;

  // 5. Randomize First Player (Section 2 #5)
  state.currentTurnIndex = count > 0 ? crypto.randomInt(0, count) : 0;
  const firstPlayer = seatedPlayers[state.currentTurnIndex] ? state.players[seatedPlayers[state.currentTurnIndex]] : null;

  addLog(
    state,
    `⚡ ${actorName} กด Auto Setup (${count} คน) — แจกป้ายตระกูลคนละ ${tilesPerPlayer} ป้าย (ว่างกลางโต๊ะ ${unassignedCount} ป้าย), ไพ่คนละ ${STARTING_HAND_SIZE} ใบ, หมากอยู่ที่จุดเริ่มต้น • สุ่มคนเริ่มได้แก่ 🎯 ${firstPlayer ? firstPlayer.name : '-'}!`,
    'setup'
  );
  return { firstPlayerId: firstPlayer ? firstPlayer.id : null, tilesPerPlayer, unassignedCount };
}

/**
 * Compute final winners (supports Co-Champions tie!).
 */
function finalizeGameAndComputeWinners(state) {
  state.gameEnded = true;
  state.cashRevealed = true;
  state.turnState.phase = 'game_over';
  state.turnState.endgameCheckPending = false;

  const standings = state.playerOrder
    .map((pid) => state.players[pid])
    .filter(Boolean)
    .map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      cashTotal: calcCashTotal(p.cash),
      cashCount: calcCashCount(p.cash),
    }))
    .sort((a, b) => b.cashTotal - a.cashTotal);

  const topCash = standings.length > 0 ? standings[0].cashTotal : 0;
  state.winners = standings.filter((p) => p.cashTotal === topCash);

  const names = state.winners.map((w) => w.name).join(' และ ');
  if (state.winners.length > 1) {
    addLog(state, `🏆 จบเกม! ครองแชมป์ร่วมกัน: ${names} (คนละ $${topCash}M)!`, 'reveal');
  } else if (state.winners.length === 1) {
    addLog(state, `🏆 จบเกม! ผู้ชนะคือ 👑 ${names} ด้วยมูลค่าเงินรวม $${topCash}M!`, 'reveal');
  }
  return standings;
}

/**
 * SECURITY: Strict Per-Player Filtering (Anti-F12 Cheating).
 */
function filterStateForPlayer(state, viewerId) {
  const manifest = getManifest();
  const visibleObjects = {};
  const myHand = [];
  const handCounts = {};
  const travelingSet = new Set(state.turnState?.travelingClans || []);

  for (const pid of state.playerOrder) handCounts[pid] = 0;

  for (const obj of Object.values(state.objects)) {
    if (obj.type === 'investor') {
      if (obj.zone === 'table') {
        const ownerId = (state.investorOwners && state.investorOwners[obj.id]) || obj.ownerId || null;
        const owner = ownerId ? state.players[ownerId] : null;
        visibleObjects[obj.id] = {
          id: obj.id,
          type: 'investor',
          code: obj.code,
          title: obj.title,
          imageUrl: obj.frontImage,
          ownerId,
          ownerName: owner ? owner.name : null,
          ownerColor: owner ? owner.color : null,
          isTraveling: travelingSet.has(obj.id),
          zone: 'table',
          x: obj.x,
          y: obj.y,
          zIndex: obj.zIndex,
          faceUp: true,
          lockedBy: obj.lockedBy,
        };
      }
      continue;
    }
    if (obj.type === 'card') {
      if (obj.zone === 'deck') continue;
      if (obj.zone === 'hand') {
        if (obj.ownerId) handCounts[obj.ownerId] = (handCounts[obj.ownerId] || 0) + 1;
        if (obj.ownerId === viewerId) {
          myHand.push({
            id: obj.id,
            type: 'card',
            cardType: obj.cardType,
            title: obj.title,
            investorCode: obj.investorCode || null,
            investorId: obj.investorId || null,
            frontImage: obj.frontImage,
            backImage: obj.backImage,
            zone: 'hand',
            ownerId: obj.ownerId,
          });
        }
        continue;
      }
      if (obj.zone === 'discard') {
        const topDiscardId = state.discardOrder[state.discardOrder.length - 1];
        if (obj.id === topDiscardId) {
          visibleObjects[obj.id] = {
            id: obj.id,
            type: 'card',
            zone: 'discard',
            x: obj.x,
            y: obj.y,
            zIndex: obj.zIndex,
            faceUp: true,
            title: obj.title,
            frontImage: obj.frontImage,
            backImage: obj.backImage,
            lockedBy: obj.lockedBy,
          };
        }
        continue;
      }
      // zone === 'table' (all cards played during negotiation are face-up & permanently committed!)
      visibleObjects[obj.id] = {
        id: obj.id,
        type: 'card',
        cardType: obj.cardType,
        title: obj.title,
        frontImage: obj.frontImage,
        backImage: obj.backImage,
        lastOwnerId: obj.lastOwnerId || null,
        lastOwnerName: obj.lastOwnerId && state.players[obj.lastOwnerId] ? state.players[obj.lastOwnerId].name : null,
        used: true,
        zone: 'table',
        x: obj.x,
        y: obj.y,
        zIndex: obj.zIndex,
        faceUp: obj.faceUp !== false,
        lockedBy: obj.lockedBy,
      };
    } else if (obj.type === 'deal') {
      visibleObjects[obj.id] = {
        id: obj.id,
        type: 'deal',
        dealNumber: obj.dealNumber,
        shareValue: obj.shareValue,
        title: obj.faceUp ? obj.title : `Deal #${obj.dealNumber} (ปิดแล้ว)`,
        imageUrl: obj.faceUp ? obj.frontImage : obj.backImage,
        zone: 'table',
        x: obj.x,
        y: obj.y,
        zIndex: obj.zIndex,
        faceUp: obj.faceUp,
        lockedBy: obj.lockedBy,
      };
    } else {
      visibleObjects[obj.id] = {
        id: obj.id,
        type: obj.type,
        title: obj.title,
        imageUrl: obj.frontImage,
        zone: 'table',
        x: obj.x,
        y: obj.y,
        zIndex: obj.zIndex,
        faceUp: true,
        lockedBy: obj.lockedBy,
      };
    }
  }

  const investorOwners = state.investorOwners || {};
  const investors = manifest.investors.map((inv) => {
    const ownerId = investorOwners[inv.id] || null;
    const owner = ownerId ? state.players[ownerId] : null;
    return {
      id: inv.id,
      code: inv.code,
      boardLetter: inv.boardLetter,
      label: inv.label,
      name: inv.name,
      colorName: inv.colorName,
      hex: inv.hex,
      path: inv.path,
      ownerId: owner ? owner.id : null,
      ownerName: owner ? owner.name : null,
      ownerColor: owner ? owner.color : null,
      isTraveling: travelingSet.has(inv.id),
    };
  });

  const validTurnIdx =
    state.playerOrder.length > 0
      ? ((Number.isInteger(state.currentTurnIndex) ? state.currentTurnIndex : 0) % state.playerOrder.length + state.playerOrder.length) % state.playerOrder.length
      : 0;
  const currentTurnPlayerId = state.playerOrder[validTurnIdx] || null;
  const currentTurnPlayer = currentTurnPlayerId ? state.players[currentTurnPlayerId] : null;
  const ts = state.turnState || createDefaultTurnState();
  const currentBossId = ts.currentBossId || null;
  const currentBoss = currentBossId ? state.players[currentBossId] : null;

  const players = state.playerOrder
    .map((pid) => state.players[pid])
    .filter(Boolean)
    .map((p) => {
      const isSelf = p.id === viewerId;
      const canSeeCash = isSelf || state.cashRevealed;
      const ownedInvs = investors
        .filter((inv) => inv.ownerId === p.id)
        .map((inv) => ({ code: inv.code, isTraveling: inv.isTraveling, hex: inv.hex }));
      const base = {
        id: p.id,
        name: p.name,
        color: p.color,
        seatIndex: p.seatIndex,
        connected: p.connected,
        isHost: p.isHost,
        isActiveTurn: p.id === currentTurnPlayerId,
        isCurrentBoss: p.id === currentBossId,
        handCount: handCounts[p.id] || 0,
        cashCount: calcCashCount(p.cash),
        investorCodes: ownedInvs.map((i) => i.code),
        ownedInvs,
      };
      if (canSeeCash) {
        base.cash = { ...p.cash };
        base.cashTotal = calcCashTotal(p.cash);
      }
      return base;
    });

  const me = state.players[viewerId];
  const currentSpace =
    Number.isInteger(state.bossSpaceIndex) && state.bossSpaceIndex >= 0
      ? BOARD_SPACES[state.bossSpaceIndex]
      : null;
  const nextDeal = getNextOpenDeal(state);

  return {
    schemaVersion: 3,
    roomId: state.roomId,
    viewerId,
    isHost: Boolean(me && me.isHost),
    maxHandSize: MAX_HAND_SIZE,
    drawPerTurn: DRAW_PER_OPTION_A,
    bossSpaceIndex: Number.isInteger(state.bossSpaceIndex) ? state.bossSpaceIndex : -1,
    currentSpace,
    closedSpaces: state.closedSpaces || {},
    nextDeal: nextDeal ? { dealNumber: nextDeal.dealNumber, shareValue: nextDeal.shareValue, title: nextDeal.title } : null,
    gameEnded: Boolean(state.gameEnded),
    winners: state.winners || [],
    currentTurnIndex: validTurnIdx,
    currentTurnPlayerId,
    currentTurnPlayerName: currentTurnPlayer ? currentTurnPlayer.name : null,
    currentTurnPlayerColor: currentTurnPlayer ? currentTurnPlayer.color : null,
    currentBossId,
    currentBossName: currentBoss ? currentBoss.name : null,
    currentBossColor: currentBoss ? currentBoss.color : null,
    turnState: {
      phase: ts.phase || 'choose_turn',
      currentBossId,
      bossHistoryCount: (ts.bossHistory || []).length,
      travelingClans: [...(ts.travelingClans || [])],
      lastRecruitment: ts.lastRecruitment || null,
      closedDealNumber: ts.closedDealNumber || null,
      endgameCheckPending: Boolean(ts.endgameCheckPending),
      discardRequired: ts.discardRequired || 0,
    },
    boardImage: manifest.board.path,
    cardBackImage: manifest.cardBack.path,
    cashAssets: manifest.cash,
    investors,
    players,
    objects: visibleObjects,
    myHand,
    deckCount: state.deckOrder.length,
    discardCount: state.discardOrder.length,
    dice: state.dice,
    cashRevealed: Boolean(state.cashRevealed),
    logs: state.logs.slice(-45),
    zones: {
      deck: DECK_ZONE,
      discard: DISCARD_ZONE,
      dealStack: DEAL_STACK_POS,
    },
  };
}

function createUndoSnapshot(state) {
  const playersCash = {};
  for (const [pid, p] of Object.entries(state.players)) {
    playersCash[pid] = { ...p.cash };
  }
  return JSON.stringify({
    maxZIndex: state.maxZIndex,
    objects: state.objects,
    investorOwners: state.investorOwners || {},
    bossSpaceIndex: state.bossSpaceIndex,
    closedSpaces: state.closedSpaces || {},
    currentTurnIndex: state.currentTurnIndex || 0,
    turnState: state.turnState || createDefaultTurnState(),
    gameEnded: Boolean(state.gameEnded),
    winners: state.winners || [],
    deckOrder: state.deckOrder,
    discardOrder: state.discardOrder,
    playersCash,
    cashRevealed: state.cashRevealed,
    dice: state.dice,
  });
}

function applyUndoSnapshot(state, snapshotStr) {
  const snap = JSON.parse(snapshotStr);
  state.maxZIndex = snap.maxZIndex;
  state.objects = snap.objects;
  state.investorOwners = snap.investorOwners || {};
  state.bossSpaceIndex = Number.isInteger(snap.bossSpaceIndex) ? snap.bossSpaceIndex : -1;
  state.closedSpaces = snap.closedSpaces || {};
  state.currentTurnIndex = Number.isInteger(snap.currentTurnIndex) ? snap.currentTurnIndex : 0;
  state.turnState = snap.turnState || createDefaultTurnState();
  state.gameEnded = Boolean(snap.gameEnded);
  state.winners = snap.winners || [];
  state.deckOrder = snap.deckOrder;
  state.discardOrder = snap.discardOrder;
  state.cashRevealed = snap.cashRevealed;
  state.dice = snap.dice;
  for (const [pid, cash] of Object.entries(snap.playersCash || {})) {
    if (state.players[pid]) state.players[pid].cash = { ...cash };
  }
  for (const obj of Object.values(state.objects)) obj.lockedBy = null;
}

module.exports = {
  PLAYER_COLORS,
  MAX_HAND_SIZE,
  DRAW_PER_OPTION_A,
  STARTING_HAND_SIZE,
  RECRUITMENT_SET_SIZE,
  START_POS,
  BOARD_SPACES,
  DISCARD_ZONE,
  DECK_ZONE,
  DEAL_STACK_POS,
  findNearestBoardSpace,
  isSpaceClosed,
  moveBossPawnSkippingClosed,
  drawCardsForPlayer,
  getPlayerHandCount,
  getNextOpenDeal,
  getManifest,
  shuffleArray,
  addLog,
  addCashOptimal,
  createDefaultTurnState,
  createInitialRoomState,
  runAutoSetup,
  finalizeGameAndComputeWinners,
  filterStateForPlayer,
  createUndoSnapshot,
  applyUndoSnapshot,
  calcCashTotal,
  calcCashCount,
};
