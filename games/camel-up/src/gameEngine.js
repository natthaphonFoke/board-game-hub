'use strict';

const {
  MIN_PLAYERS,
  MAX_PLAYERS,
  PARTNERSHIP_MIN_PLAYERS,
  STARTING_COINS,
  TRACK_SPACES,
  PYRAMID_TICKETS_COUNT,
  BETTING_TICKET_VALUES,
  FINISH_PAYOUT_TABLE,
  WRONG_FINISH_PENALTY,
  WRONG_LEG_BET_PENALTY,
  SECOND_PLACE_LEG_PAYOUT,
  PYRAMID_TICKET_PAYOUT,
  SPECTATOR_TRIGGER_PAYOUT,
  RACING_CAMEL_IDS,
  CRAZY_CAMEL_IDS,
  RACING_DIE_FACES,
  GREY_DIE_FACES,
  CHARACTER_BY_ID,
  BANK_COINS,
  DEFAULT_CONFIG,
  SPECTATOR_SIDES,
  FINISH_PILES,
  PHASES,
  isRacingCamel,
  isCrazyCamel,
} = require('./gameData');

class GameRuleError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'GameRuleError';
    this.code = code;
  }
}

function defaultRng() {
  return Math.random();
}

function randIndex(length, rng = defaultRng) {
  const r = rng();
  const clamped = Math.min(Math.max(r, 0), 0.999999999999);
  return Math.floor(clamped * length);
}

function shuffleArray(items, rng = defaultRng) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randIndex(i + 1, rng);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function createFreshBettingStacks() {
  const stacks = {};
  for (const camelId of RACING_CAMEL_IDS) {
    stacks[camelId] = [...BETTING_TICKET_VALUES];
  }
  return stacks;
}

function createFreshPyramidDice() {
  return [...RACING_CAMEL_IDS, 'grey'];
}

function ensureSpaceStack(track, space) {
  if (!Array.isArray(track[space])) {
    track[space] = [];
  }
  return track[space];
}

function cleanEmptySpace(track, space) {
  if (Array.isArray(track[space]) && track[space].length === 0) {
    delete track[space];
  }
}

function findCamelPosition(track, camelId) {
  for (const key of Object.keys(track)) {
    const stack = track[key];
    if (!Array.isArray(stack)) continue;
    const idx = stack.indexOf(camelId);
    if (idx !== -1) {
      return { space: Number(key), stackIndex: idx };
    }
  }
  return null;
}

function getAllSpacesWithCamels(track) {
  const spaces = [];
  for (const key of Object.keys(track)) {
    if (Array.isArray(track[key]) && track[key].length > 0) {
      spaces.push(Number(key));
    }
  }
  return spaces.sort((a, b) => a - b);
}

/**
 * Computes ranking of the 5 racing camels ONLY (never counts crazy camels).
 * Higher space wins; if tied on same space, higher stackIndex (on top) wins.
 */
function getRacingRanking(track) {
  const entries = RACING_CAMEL_IDS.map((camelId) => {
    const pos = findCamelPosition(track, camelId);
    if (!pos) {
      throw new GameRuleError('MISSING_CAMEL', `ไม่พบอูฐแข่ง ${camelId} บนกระดาน`);
    }
    return {
      camelId,
      space: pos.space,
      stackIndex: pos.stackIndex,
    };
  });

  entries.sort((a, b) => {
    if (b.space !== a.space) return b.space - a.space;
    return b.stackIndex - a.stackIndex;
  });

  return entries.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
  }));
}

function getPlayerById(state, playerId) {
  return state.players.find((p) => p.id === playerId) || null;
}

function getCurrentPlayer(state) {
  return state.players[state.currentTurnIndex] || null;
}

function getTotalCoinsInPlay(state) {
  return state.players.reduce((sum, p) => sum + Math.max(0, p.coins), 0);
}

function getBankStatus(state) {
  const inPlay = getTotalCoinsInPlay(state);
  return {
    totalBankValue: BANK_COINS.totalValue,
    coinsInPlay: inPlay,
    bankRemaining: Math.max(0, BANK_COINS.totalValue - inPlay),
    overflowAmount: Math.max(0, inPlay - BANK_COINS.totalValue),
    unlimitedBankExchangeFallback: Boolean(state.config.unlimitedBankExchangeFallback),
  };
}

/**
 * Creates initial Camel Up: 2nd Edition game state.
 */
function createGameState(playersInput, configInput = {}, rng = defaultRng) {
  if (!Array.isArray(playersInput) || playersInput.length < MIN_PLAYERS || playersInput.length > MAX_PLAYERS) {
    throw new GameRuleError(
      'INVALID_PLAYER_COUNT',
      `จำนวนผู้เล่นต้องอยู่ระหว่าง ${MIN_PLAYERS}–${MAX_PLAYERS} คน`
    );
  }

  const seenChars = new Set();
  const seenIds = new Set();
  for (const p of playersInput) {
    if (!p.id || seenIds.has(p.id)) {
      throw new GameRuleError('DUPLICATE_PLAYER_ID', 'พบรหัสผู้เล่นซ้ำกัน');
    }
    seenIds.add(p.id);
    if (!CHARACTER_BY_ID[p.characterId]) {
      throw new GameRuleError('INVALID_CHARACTER', `ไม่พบตัวละคร ${p.characterId}`);
    }
    if (seenChars.has(p.characterId)) {
      throw new GameRuleError('DUPLICATE_CHARACTER', 'ห้ามเลือกตัวละครซ้ำกัน');
    }
    seenChars.add(p.characterId);
  }

  const config = {
    ...DEFAULT_CONFIG,
    ...configInput,
  };

  const partnershipEnabled = playersInput.length >= PARTNERSHIP_MIN_PLAYERS;

  const players = playersInput.map((p, idx) => ({
    id: p.id,
    name: p.name || `ผู้เล่น ${idx + 1}`,
    characterId: p.characterId,
    seatIndex: idx,
    isBot: Boolean(p.isBot),
    connected: p.connected !== false,
    coins: STARTING_COINS,
    bettingTickets: [],
    pyramidTickets: 0,
    finishHand: [...RACING_CAMEL_IDS],
    spectatorTileSpace: null,
    spectatorTileSide: null,
    partnershipStatus: partnershipEnabled ? 'AVAILABLE' : 'DISABLED',
    partnerId: null,
    partnershipPickDone: false,
    partnershipPickChoice: null,
  }));

  // Track placement
  const track = {};
  const setupRolls = {
    racing: [],
    crazy: [],
  };

  // 1) Racing camels: shuffle placement order so ties stack randomly, roll [1,1,2,2,3,3]
  const racingOrder = shuffleArray(RACING_CAMEL_IDS, rng);
  for (const camelId of racingOrder) {
    const face = RACING_DIE_FACES[randIndex(RACING_DIE_FACES.length, rng)];
    ensureSpaceStack(track, face).push(camelId);
    setupRolls.racing.push({ camelId, space: face });
  }

  // 2) Crazy camels: roll grey die twice (1st = white, 2nd = black; ignore color, use steps 1->16, 2->15, 3->14)
  // If same space, black stacks on top of white
  for (const camelId of CRAZY_CAMEL_IDS) {
    const greyFace = GREY_DIE_FACES[randIndex(GREY_DIE_FACES.length, rng)];
    const startSpace = TRACK_SPACES + 1 - greyFace.steps; // 1->16, 2->15, 3->14
    ensureSpaceStack(track, startSpace).push(camelId);
    setupRolls.crazy.push({ camelId, steps: greyFace.steps, space: startSpace });
  }

  // 3) Starting player selection
  let startingPlayerIndex = 0;
  if (config.startingPlayerMode === 'host_pick' && config.startingPlayerId) {
    const foundIdx = players.findIndex((p) => p.id === config.startingPlayerId);
    startingPlayerIndex = foundIdx >= 0 ? foundIdx : 0;
  } else {
    startingPlayerIndex = randIndex(players.length, rng);
  }

  return {
    phase: PHASES.PLAYING,
    config,
    partnershipEnabled,
    leg: 1,
    turnCount: 0,
    ticketSeq: 0,
    finishSeq: 0,
    actionSeq: 0,
    players,
    startingPlayerIndex,
    currentTurnIndex: startingPlayerIndex,
    track,
    setupRolls,
    bettingTickets: createFreshBettingStacks(),
    pyramidTicketsRemaining: PYRAMID_TICKETS_COUNT,
    pyramidDice: createFreshPyramidDice(),
    diceTents: [],
    spectatorTiles: {}, // space -> { playerId, characterId, side }
    finishPiles: {
      [FINISH_PILES.OVERALL_WINNER]: [],
      [FINISH_PILES.OVERALL_LOSER]: [],
    },
    pendingGameOver: false,
    pendingEndReason: null,
    pendingNextStarterIndex: null,
    lastAction: null,
    lastLegReport: null,
    finalReport: null,
    winners: [],
    eventLog: [],
  };
}

function assertPlayingTurn(state, playerId) {
  if (state.phase !== PHASES.PLAYING) {
    throw new GameRuleError('WRONG_PHASE', 'ยังไม่สามารถทำแอ็กชันนี้ได้ในช่วงปัจจุบัน');
  }
  const current = getCurrentPlayer(state);
  if (!current || current.id !== playerId) {
    throw new GameRuleError('NOT_YOUR_TURN', 'ยังไม่ถึงเทิร์นของคุณ');
  }
  return current;
}

function advanceTurn(state) {
  state.turnCount += 1;
  state.currentTurnIndex = (state.currentTurnIndex + 1) % state.players.length;
}

function appendLog(state, type, text, meta = {}) {
  state.actionSeq += 1;
  const entry = {
    seq: state.actionSeq,
    leg: state.leg,
    type,
    text,
    meta,
    at: Date.now(),
  };
  state.eventLog.push(entry);
  if (state.eventLog.length > 80) {
    state.eventLog.splice(0, state.eventLog.length - 80);
  }
  return entry;
}

/**
 * Action 1: Take top Leg Betting Ticket of a racing camel color.
 */
function actionTakeBettingTicket(state, playerId, camelId) {
  const player = assertPlayingTurn(state, playerId);
  if (!isRacingCamel(camelId)) {
    throw new GameRuleError('INVALID_CAMEL', 'สามารถหยิบตั๋วได้เฉพาะสีอูฐแข่ง 5 สีเท่านั้น');
  }
  const stack = state.bettingTickets[camelId];
  if (!stack || stack.length === 0) {
    throw new GameRuleError('NO_TICKETS_LEFT', 'ตั๋วเดิมพันสีนี้หมดแล้ว');
  }

  const value = stack.shift();
  state.ticketSeq += 1;
  const ticket = {
    id: `bt_${state.leg}_${state.ticketSeq}`,
    camelId,
    value,
  };
  player.bettingTickets.push(ticket);

  state.lastAction = {
    type: 'TAKE_BETTING_TICKET',
    playerId,
    camelId,
    value,
    ticketId: ticket.id,
  };
  appendLog(state, 'TAKE_BETTING_TICKET', `${player.name} หยิบตั๋ว ${camelId} (${value} EP)`, state.lastAction);
  advanceTurn(state);

  return { ok: true, action: state.lastAction };
}

/**
 * Validates all 4 official rules + move/flip constraints for Spectator Tile placement.
 */
function validateSpectatorPlacement(state, playerId, space, side) {
  const numSpace = Number(space);
  if (!Number.isInteger(numSpace) || numSpace < 2 || numSpace > TRACK_SPACES) {
    return { valid: false, code: 'INVALID_SPACE', message: 'วางแผ่นผู้ชมได้เฉพาะช่อง 2–16 (ห้ามวางช่อง 1)' };
  }
  if (side !== SPECTATOR_SIDES.CHEERING && side !== SPECTATOR_SIDES.BOOING) {
    return { valid: false, code: 'INVALID_SIDE', message: 'กรุณาเลือกด้าน กองเชียร์ (+1) หรือ กองโห่ (-1)' };
  }
  if (Array.isArray(state.track[numSpace]) && state.track[numSpace].length > 0) {
    return { valid: false, code: 'SPACE_HAS_CAMEL', message: 'ห้ามวางแผ่นผู้ชมบนช่องที่มีอูฐอยู่' };
  }

  const existingAtSpace = state.spectatorTiles[numSpace];
  if (existingAtSpace && existingAtSpace.playerId !== playerId) {
    return { valid: false, code: 'SPACE_HAS_TILE', message: 'ช่องนี้มีแผ่นผู้ชมของคนอื่นอยู่แล้ว' };
  }

  if (existingAtSpace && existingAtSpace.playerId === playerId && existingAtSpace.side === side) {
    return { valid: false, code: 'SAME_SPACE_AND_SIDE', message: 'ต้องย้ายไปช่องใหม่ หรือพลิกสลับด้าน (+1 ↔ -1)' };
  }

  // Check adjacency against OTHER players' spectator tiles only (own previous position does NOT block!)
  for (const [spKey, tile] of Object.entries(state.spectatorTiles)) {
    if (!tile || tile.playerId === playerId) continue;
    const otherSpace = Number(spKey);
    if (Math.abs(numSpace - otherSpace) === 1) {
      return {
        valid: false,
        code: 'ADJACENT_TO_OTHER_TILE',
        message: 'ห้ามวางแผ่นผู้ชมติดกับแผ่นผู้ชมของคนอื่น',
      };
    }
  }

  return { valid: true };
}

function getValidSpectatorSpaces(state, playerId, side) {
  const validSpaces = [];
  for (let s = 2; s <= TRACK_SPACES; s++) {
    const check = validateSpectatorPlacement(state, playerId, s, side);
    if (check.valid) validSpaces.push(s);
  }
  return validSpaces;
}

/**
 * Action 2: Place, move, or flip Spectator Tile (+1 Cheering / -1 Booing).
 */
function actionPlaceSpectatorTile(state, playerId, space, side) {
  const player = assertPlayingTurn(state, playerId);
  const numSpace = Number(space);
  const check = validateSpectatorPlacement(state, playerId, numSpace, side);
  if (!check.valid) {
    throw new GameRuleError(check.code, check.message);
  }

  const previousSpace = player.spectatorTileSpace;
  const previousSide = player.spectatorTileSide;

  if (previousSpace !== null && state.spectatorTiles[previousSpace]?.playerId === playerId) {
    delete state.spectatorTiles[previousSpace];
  }

  state.spectatorTiles[numSpace] = {
    playerId,
    characterId: player.characterId,
    side,
  };
  player.spectatorTileSpace = numSpace;
  player.spectatorTileSide = side;

  const isFlip = previousSpace === numSpace;
  const isMove = previousSpace !== null && previousSpace !== numSpace;

  state.lastAction = {
    type: 'PLACE_SPECTATOR_TILE',
    playerId,
    space: numSpace,
    side,
    previousSpace,
    previousSide,
    isFlip,
    isMove,
  };
  const label = side === SPECTATOR_SIDES.CHEERING ? '+1' : '-1';
  const verb = isFlip ? 'พลิกแผ่นผู้ชม' : isMove ? 'ย้ายแผ่นผู้ชม' : 'วางแผ่นผู้ชม';
  appendLog(state, 'PLACE_SPECTATOR_TILE', `${player.name} ${verb} ช่อง ${numSpace} (${label})`, state.lastAction);
  advanceTurn(state);

  return { ok: true, action: state.lastAction };
}

/**
 * Determines which crazy camel MUST move when the grey die is rolled.
 * Strict official 2nd Edition exception order:
 * 1) Directly stacked together (no racing camel between) -> top crazy camel moves.
 * 2) Strictly ONE crazy camel is carrying >= 1 racing camel -> that crazy camel moves.
 * 3) Otherwise -> move the crazy camel matching the rolled color on the grey die.
 */
function resolveCrazyCamelTarget(track, rolledColor) {
  const whitePos = findCamelPosition(track, 'white');
  const blackPos = findCamelPosition(track, 'black');
  if (!whitePos || !blackPos) {
    throw new GameRuleError('MISSING_CRAZY_CAMEL', 'ไม่พบอูฐบ้าบนกระดาน');
  }

  // Exception 1: Directly stacked (adjacent in same stack, no racing camel in between)
  if (whitePos.space === blackPos.space && Math.abs(whitePos.stackIndex - blackPos.stackIndex) === 1) {
    return {
      camelId: whitePos.stackIndex > blackPos.stackIndex ? 'white' : 'black',
      ruleApplied: 'DIRECT_STACK_TOP',
    };
  }

  // Exception 2: Strictly one crazy camel carries at least one racing camel
  const whiteStack = track[whitePos.space] || [];
  const blackStack = track[blackPos.space] || [];
  const whiteCarriesRacing = whiteStack.slice(whitePos.stackIndex + 1).some(isRacingCamel);
  const blackCarriesRacing = blackStack.slice(blackPos.stackIndex + 1).some(isRacingCamel);

  if (whiteCarriesRacing && !blackCarriesRacing) {
    return { camelId: 'white', ruleApplied: 'ONLY_CARRIER' };
  }
  if (blackCarriesRacing && !whiteCarriesRacing) {
    return { camelId: 'black', ruleApplied: 'ONLY_CARRIER' };
  }

  // Normal case
  return { camelId: rolledColor, ruleApplied: 'NORMAL' };
}

/**
 * Moves a camel and all camels stacked on top of it, applying spectator tile effects and finish checks.
 */
function moveCamelUnit(state, movingCamelId, steps) {
  const pos = findCamelPosition(state.track, movingCamelId);
  if (!pos) {
    throw new GameRuleError('MISSING_CAMEL', `ไม่พบอูฐ ${movingCamelId} บนกระดาน`);
  }

  const dir = isCrazyCamel(movingCamelId) ? -1 : 1;
  const sourceStack = state.track[pos.space];
  const unit = sourceStack.splice(pos.stackIndex);
  cleanEmptySpace(state.track, pos.space);

  const landSpace = pos.space + dir * steps;
  let finalSpace = landSpace;
  let placement = 'TOP';
  let spectatorTriggered = null;

  const tile = state.spectatorTiles[landSpace];
  if (tile) {
    const owner = getPlayerById(state, tile.playerId);
    if (owner) {
      owner.coins += SPECTATOR_TRIGGER_PAYOUT;
    }
    if (tile.side === SPECTATOR_SIDES.CHEERING) {
      finalSpace = landSpace + dir; // Forward in moving camel's direction
      placement = 'TOP';
    } else {
      finalSpace = landSpace - dir; // Backward opposite to moving camel's direction
      placement = 'BOTTOM';
    }
    spectatorTriggered = {
      space: landSpace,
      side: tile.side,
      ownerId: tile.playerId,
      ownerName: owner ? owner.name : '',
      payout: SPECTATOR_TRIGGER_PAYOUT,
    };
  }

  const destStack = ensureSpaceStack(state.track, finalSpace);
  if (placement === 'BOTTOM') {
    state.track[finalSpace] = [...unit, ...destStack];
  } else {
    state.track[finalSpace] = [...destStack, ...unit];
  }

  const crossedFinishForward = finalSpace >= TRACK_SPACES + 1;
  const crossedStartBackward = Boolean(state.config.crazyCamelCrossStartEndsGame) && finalSpace <= 0;
  const gameEnded = crossedFinishForward || crossedStartBackward;
  let endReason = null;
  if (crossedFinishForward) endReason = 'CROSSED_FINISH_LINE';
  else if (crossedStartBackward) endReason = 'CRAZY_CROSSED_START';

  return {
    movingCamelId,
    unit,
    direction: dir,
    steps,
    fromSpace: pos.space,
    landSpace,
    finalSpace,
    placement,
    spectatorTriggered,
    gameEnded,
    endReason,
  };
}

/**
 * Helper: lists selectable tickets from a player's partner during PARTNERSHIP_PICK.
 */
function getPartnerTicketOptions(state, playerId) {
  const player = getPlayerById(state, playerId);
  if (!player || !player.partnerId) return [];
  const partner = getPlayerById(state, player.partnerId);
  if (!partner) return [];

  const ranking = getRacingRanking(state.track);
  const firstCamel = ranking[0].camelId;
  const secondCamel = ranking[1].camelId;

  const options = [];
  for (const ticket of partner.bettingTickets) {
    let delta = WRONG_LEG_BET_PENALTY;
    if (ticket.camelId === firstCamel) delta = ticket.value;
    else if (ticket.camelId === secondCamel) delta = SECOND_PLACE_LEG_PAYOUT;
    options.push({
      kind: 'BETTING',
      ticketId: ticket.id,
      camelId: ticket.camelId,
      value: ticket.value,
      delta,
    });
  }

  if (partner.pyramidTickets > 0) {
    options.push({
      kind: 'PYRAMID',
      ticketId: 'PYRAMID',
      camelId: null,
      value: PYRAMID_TICKET_PAYOUT,
      delta: PYRAMID_TICKET_PAYOUT,
    });
  }

  return options;
}

function hasAnyPendingPartnershipPicks(state) {
  return state.players.some((p) => p.partnerId && !p.partnershipPickDone);
}

function preparePartnershipPickPhase(state) {
  if (!state.partnershipEnabled) return false;

  let anyPending = false;
  for (const p of state.players) {
    if (!p.partnerId) {
      p.partnershipPickDone = true;
      p.partnershipPickChoice = null;
      continue;
    }
    const opts = getPartnerTicketOptions(state, p.id);
    if (opts.length === 0) {
      p.partnershipPickDone = true;
      p.partnershipPickChoice = null;
    } else if (state.config.autoSkipUnprofitablePartnership && opts.every((o) => o.delta <= 0)) {
      p.partnershipPickDone = true;
      p.partnershipPickChoice = null;
    } else {
      p.partnershipPickDone = false;
      p.partnershipPickChoice = null;
      anyPending = true;
    }
  }
  return anyPending;
}

/**
 * Action 3: Take 1 Pyramid Ticket & Roll 1 random remaining die from the Pyramid.
 * Optional `forcedRoll` for unit tests: { dieId, steps, rolledColor? }.
 */
function actionRollPyramid(state, playerId, rng = defaultRng, forcedRoll = null) {
  const player = assertPlayingTurn(state, playerId);
  if (state.pyramidTicketsRemaining <= 0 || state.pyramidDice.length === 0) {
    throw new GameRuleError('PYRAMID_EMPTY', 'ไม่มีตั๋วพีระมิดหรือลูกเต๋าเหลือในพีระมิดแล้ว');
  }

  // Pick die
  let dieId;
  let steps;
  let rolledColor;

  if (forcedRoll && forcedRoll.dieId) {
    const idx = state.pyramidDice.indexOf(forcedRoll.dieId);
    if (idx === -1) {
      throw new GameRuleError('DIE_NOT_IN_PYRAMID', `ลูกเต๋า ${forcedRoll.dieId} ไม่อยู่ในพีระมิด`);
    }
    dieId = state.pyramidDice.splice(idx, 1)[0];
    if (dieId === 'grey') {
      rolledColor = forcedRoll.rolledColor || 'white';
      steps = forcedRoll.steps || 1;
    } else {
      rolledColor = dieId;
      steps = forcedRoll.steps || 1;
    }
  } else {
    const dieIdx = randIndex(state.pyramidDice.length, rng);
    dieId = state.pyramidDice.splice(dieIdx, 1)[0];
    if (dieId === 'grey') {
      const face = GREY_DIE_FACES[randIndex(GREY_DIE_FACES.length, rng)];
      rolledColor = face.camelId;
      steps = face.steps;
    } else {
      rolledColor = dieId;
      steps = RACING_DIE_FACES[randIndex(RACING_DIE_FACES.length, rng)];
    }
  }

  // Take Pyramid Ticket
  state.pyramidTicketsRemaining -= 1;
  player.pyramidTickets += 1;

  // Determine actual camel to move
  let actualCamelId = rolledColor;
  let crazyRuleApplied = null;
  if (dieId === 'grey') {
    const resolved = resolveCrazyCamelTarget(state.track, rolledColor);
    actualCamelId = resolved.camelId;
    crazyRuleApplied = resolved.ruleApplied;
  }

  // Place die onto dice tent
  const tentEntry = {
    dieId,
    rolledColor,
    steps,
    actualCamelId,
    crazyRuleApplied,
    rolledBy: playerId,
  };
  state.diceTents.push(tentEntry);

  // Move camel unit + handle spectator tile + check game end
  const moveResult = moveCamelUnit(state, actualCamelId, steps);

  const legEndedByFifthDie = state.pyramidTicketsRemaining === 0;
  const gameEnded = moveResult.gameEnded;

  state.lastAction = {
    type: 'ROLL_PYRAMID',
    playerId,
    die: tentEntry,
    move: moveResult,
    legEnded: legEndedByFifthDie || gameEnded,
    gameEnded,
  };

  appendLog(
    state,
    'ROLL_PYRAMID',
    `${player.name} ทอยเต๋า ${actualCamelId} +${steps} (ช่อง ${moveResult.fromSpace}→${moveResult.finalSpace})`,
    state.lastAction
  );

  if (gameEnded) {
    state.pendingGameOver = true;
    state.pendingEndReason = moveResult.endReason;
    state.pendingNextStarterIndex = (player.seatIndex + 1) % state.players.length;
    if (preparePartnershipPickPhase(state)) {
      state.phase = PHASES.PARTNERSHIP_PICK;
    } else {
      resolveLegScoring(state);
    }
  } else if (legEndedByFifthDie) {
    // Starting player marker passes clockwise to the left of the player who took the 5th Pyramid Ticket
    state.pendingNextStarterIndex = (player.seatIndex + 1) % state.players.length;
    if (preparePartnershipPickPhase(state)) {
      state.phase = PHASES.PARTNERSHIP_PICK;
    } else {
      resolveLegScoring(state);
    }
  } else {
    advanceTurn(state);
  }

  return { ok: true, action: state.lastAction };
}

/**
 * Action 4: Place 1 secret Finish Card face-down on OVERALL_WINNER or OVERALL_LOSER pile (FIFO).
 */
function actionPlaceFinishBet(state, playerId, camelId, pile) {
  const player = assertPlayingTurn(state, playerId);
  if (pile !== FINISH_PILES.OVERALL_WINNER && pile !== FINISH_PILES.OVERALL_LOSER) {
    throw new GameRuleError('INVALID_FINISH_PILE', 'กองเดิมพันรวมต้องเป็น OVERALL_WINNER หรือ OVERALL_LOSER');
  }
  const handIdx = player.finishHand.indexOf(camelId);
  if (handIdx === -1) {
    throw new GameRuleError('CARD_NOT_IN_HAND', 'คุณไม่มีการ์ดอูฐสีนี้ในมือแล้ว');
  }

  player.finishHand.splice(handIdx, 1);
  state.finishSeq += 1;
  state.finishPiles[pile].push({
    playerId,
    camelId,
    placedAtSeq: state.finishSeq,
  });

  state.lastAction = {
    type: 'PLACE_FINISH_BET',
    playerId,
    pile,
    pileCount: state.finishPiles[pile].length,
  };
  const pileLabel = pile === FINISH_PILES.OVERALL_WINNER ? 'ผู้ชนะรวม' : 'ผู้แพ้รวม';
  appendLog(state, 'PLACE_FINISH_BET', `${player.name} วางการ์ดลับในกอง${pileLabel}`, state.lastAction);
  advanceTurn(state);

  return { ok: true, action: state.lastAction };
}

/**
 * Action 5: Enter Betting Partnership (6-8 players only). Target cannot refuse.
 */
function actionEnterPartnership(state, playerId, targetPlayerId) {
  const player = assertPlayingTurn(state, playerId);
  if (!state.partnershipEnabled) {
    throw new GameRuleError('PARTNERSHIP_DISABLED', 'ระบบหุ้นส่วนใช้เฉพาะเกม 6–8 คนเท่านั้น');
  }
  if (player.partnershipStatus !== 'AVAILABLE') {
    throw new GameRuleError('ALREADY_PARTNERED', 'คุณจับคู่หุ้นส่วนไปแล้วในเลกนี้');
  }
  if (playerId === targetPlayerId) {
    throw new GameRuleError('CANNOT_PARTNER_SELF', 'ไม่สามารถจับคู่กับตัวเองได้');
  }

  const target = getPlayerById(state, targetPlayerId);
  if (!target) {
    throw new GameRuleError('TARGET_NOT_FOUND', 'ไม่พบผู้เล่นที่เลือก');
  }
  if (target.partnershipStatus !== 'AVAILABLE') {
    throw new GameRuleError('TARGET_UNAVAILABLE', 'ผู้เล่นคนนี้มีคู่หูแล้วในเลกนี้');
  }

  player.partnershipStatus = 'PARTNERED';
  player.partnerId = target.id;
  target.partnershipStatus = 'PARTNERED';
  target.partnerId = player.id;

  state.lastAction = {
    type: 'ENTER_PARTNERSHIP',
    playerId,
    targetPlayerId: target.id,
  };
  appendLog(state, 'ENTER_PARTNERSHIP', `${player.name} จับคู่หุ้นส่วนกับ ${target.name}`, state.lastAction);
  advanceTurn(state);

  return { ok: true, action: state.lastAction };
}

/**
 * Sub-phase PARTNERSHIP_PICK: player chooses 1 ticket from their partner to copy for free (or null to skip).
 */
function submitPartnershipPick(state, playerId, selection = null) {
  if (state.phase !== PHASES.PARTNERSHIP_PICK) {
    throw new GameRuleError('WRONG_PHASE', 'ไม่ได้อยู่ในช่วงเลือกตั๋วหุ้นส่วน');
  }
  const player = getPlayerById(state, playerId);
  if (!player || !player.partnerId) {
    throw new GameRuleError('NO_PARTNER', 'คุณไม่มีคู่หูในเลกนี้');
  }
  if (player.partnershipPickDone) {
    throw new GameRuleError('ALREADY_PICKED', 'คุณเลือกตั๋วหุ้นส่วนไปแล้ว');
  }

  if (selection === null || selection === undefined || selection.skip) {
    player.partnershipPickChoice = null;
    player.partnershipPickDone = true;
  } else {
    const options = getPartnerTicketOptions(state, playerId);
    const match = options.find((opt) => {
      if (selection.kind === 'PYRAMID') return opt.kind === 'PYRAMID';
      return opt.kind === 'BETTING' && opt.ticketId === selection.ticketId;
    });
    if (!match) {
      throw new GameRuleError('INVALID_PARTNER_TICKET', 'ไม่พบตั๋วของคู่หูที่เลือก');
    }
    player.partnershipPickChoice = match;
    player.partnershipPickDone = true;
  }

  if (!hasAnyPendingPartnershipPicks(state)) {
    resolveLegScoring(state);
  }

  return { ok: true, allResolved: state.phase !== PHASES.PARTNERSHIP_PICK };
}

/**
 * Resolves End-of-Leg scoring, then either resets for next leg or runs Final Scoring if game ended.
 */
function resolveLegScoring(state) {
  const ranking = getRacingRanking(state.track);
  const firstCamel = ranking[0].camelId;
  const secondCamel = ranking[1].camelId;
  const scoredLeg = state.leg;

  const playerBreakdowns = state.players.map((p) => {
    const coinsBefore = p.coins;
    let bettingDelta = 0;
    const ticketDetails = p.bettingTickets.map((t) => {
      let delta = WRONG_LEG_BET_PENALTY;
      if (t.camelId === firstCamel) delta = t.value;
      else if (t.camelId === secondCamel) delta = SECOND_PLACE_LEG_PAYOUT;
      bettingDelta += delta;
      return { ...t, delta };
    });

    const pyramidDelta = p.pyramidTickets * PYRAMID_TICKET_PAYOUT;
    let partnershipDelta = 0;
    let partnershipCopied = null;
    if (p.partnershipPickChoice) {
      partnershipDelta = p.partnershipPickChoice.delta;
      partnershipCopied = { ...p.partnershipPickChoice };
    }

    const rawDelta = bettingDelta + pyramidDelta + partnershipDelta;
    const coinsAfter = Math.max(0, coinsBefore + rawDelta);
    p.coins = coinsAfter;

    return {
      playerId: p.id,
      name: p.name,
      characterId: p.characterId,
      coinsBefore,
      coinsAfter,
      netDelta: coinsAfter - coinsBefore,
      rawDelta,
      bettingDelta,
      pyramidCount: p.pyramidTickets,
      pyramidDelta,
      partnershipDelta,
      partnershipCopied,
      tickets: ticketDetails,
    };
  });

  state.lastLegReport = {
    leg: scoredLeg,
    isFinalLeg: state.pendingGameOver,
    ranking,
    firstCamel,
    secondCamel,
    playerBreakdowns,
  };

  appendLog(state, 'LEG_SCORED', `จบเลก ${scoredLeg} — อันดับ 1: ${firstCamel}, อันดับ 2: ${secondCamel}`, {
    leg: scoredLeg,
    firstCamel,
    secondCamel,
  });

  if (state.pendingGameOver) {
    resolveFinalScoring(state);
  } else {
    resetForNextLeg(state);
  }

  return state.lastLegReport;
}

/**
 * Resets leg components (tickets, spectator tiles, partnerships, pyramid dice) without moving camels or finish cards.
 */
function resetForNextLeg(state) {
  state.leg += 1;
  state.bettingTickets = createFreshBettingStacks();
  state.pyramidTicketsRemaining = PYRAMID_TICKETS_COUNT;
  state.pyramidDice = createFreshPyramidDice();
  state.diceTents = [];
  state.spectatorTiles = {};

  for (const p of state.players) {
    p.bettingTickets = [];
    p.pyramidTickets = 0;
    p.spectatorTileSpace = null;
    p.spectatorTileSide = null;
    p.partnershipStatus = state.partnershipEnabled ? 'AVAILABLE' : 'DISABLED';
    p.partnerId = null;
    p.partnershipPickDone = false;
    p.partnershipPickChoice = null;
  }

  if (state.pendingNextStarterIndex !== null) {
    state.startingPlayerIndex = state.pendingNextStarterIndex;
    state.currentTurnIndex = state.pendingNextStarterIndex;
    state.pendingNextStarterIndex = null;
  }

  state.phase = PHASES.PLAYING;
}

/**
 * Resolves a Finish Card pile (OVERALL_WINNER or OVERALL_LOSER) in strict FIFO order.
 * Wrong cards penalize -1 EP and do NOT consume payout tiers (8, 5, 3, 2, 1, 1...).
 * Coins are updated card-by-card with a floor of 0 EP.
 */
function resolveFinishPile(state, pileName, targetCamelId) {
  const pile = state.finishPiles[pileName] || [];
  let correctHits = 0;
  const reveals = [];

  for (const card of pile) {
    const player = getPlayerById(state, card.playerId);
    const isCorrect = card.camelId === targetCamelId;
    let payout;
    if (isCorrect) {
      const tierIdx = Math.min(correctHits, FINISH_PAYOUT_TABLE.length - 1);
      payout = FINISH_PAYOUT_TABLE[tierIdx];
      correctHits += 1;
    } else {
      payout = WRONG_FINISH_PENALTY;
    }

    const coinsBefore = player ? player.coins : 0;
    const coinsAfter = Math.max(0, coinsBefore + payout);
    if (player) {
      player.coins = coinsAfter;
    }

    reveals.push({
      pile: pileName,
      playerId: card.playerId,
      playerName: player ? player.name : '',
      characterId: player ? player.characterId : '',
      camelId: card.camelId,
      placedAtSeq: card.placedAtSeq,
      isCorrect,
      payout,
      coinsBefore,
      coinsAfter,
    });
  }

  return reveals;
}

/**
 * Final Scoring: Overall Winner pile (FIFO) -> Overall Loser pile (FIFO) -> Richest player(s) win.
 */
function resolveFinalScoring(state) {
  const ranking = getRacingRanking(state.track);
  const overallWinner = ranking[0].camelId;
  const overallLoser = ranking[ranking.length - 1].camelId;

  const winnerReveals = resolveFinishPile(state, FINISH_PILES.OVERALL_WINNER, overallWinner);
  const loserReveals = resolveFinishPile(state, FINISH_PILES.OVERALL_LOSER, overallLoser);

  const standings = [...state.players]
    .map((p) => ({
      playerId: p.id,
      name: p.name,
      characterId: p.characterId,
      coins: p.coins,
    }))
    .sort((a, b) => b.coins - a.coins);

  const topCoins = standings.length > 0 ? standings[0].coins : 0;
  const winners = standings.filter((s) => s.coins === topCoins);

  state.winners = winners;
  state.finalReport = {
    endReason: state.pendingEndReason || 'CROSSED_FINISH_LINE',
    ranking,
    overallWinner,
    overallLoser,
    winnerReveals,
    loserReveals,
    standings,
    winners,
    isSharedVictory: winners.length > 1,
  };
  state.phase = PHASES.GAME_OVER;

  const winnerNames = winners.map((w) => w.name).join(', ');
  appendLog(state, 'GAME_OVER', `จบเกม! ผู้ชนะ: ${winnerNames} (${topCoins} EP)`, {
    overallWinner,
    overallLoser,
    winners: winners.map((w) => w.playerId),
  });

  return state.finalReport;
}

/**
 * Hidden-Info Sanitizer:
 * - Never exposes other players' finishHand camelIds.
 * - Never exposes camelId inside finishPiles before GAME_OVER.
 * - Optionally masks other players' exact coin totals if config.publicCoinTotals is false.
 */
function sanitizeStateForPlayer(state, viewerPlayerId) {
  const isGameOver = state.phase === PHASES.GAME_OVER;
  const ranking = getRacingRanking(state.track);

  const sanitizedPlayers = state.players.map((p) => {
    const isSelf = p.id === viewerPlayerId;
    const showCoins = isGameOver || isSelf || Boolean(state.config.publicCoinTotals);
    const coinPileLevel = p.coins === 0 ? 0 : p.coins <= 4 ? 1 : p.coins <= 10 ? 2 : 3;

    const base = {
      id: p.id,
      name: p.name,
      characterId: p.characterId,
      seatIndex: p.seatIndex,
      isBot: p.isBot,
      connected: p.connected,
      coins: showCoins ? p.coins : null,
      coinPileLevel,
      bettingTickets: p.bettingTickets.map((t) => ({ ...t })),
      pyramidTickets: p.pyramidTickets,
      finishHandCount: p.finishHand.length,
      finishHand: isSelf ? [...p.finishHand] : null,
      spectatorTileSpace: p.spectatorTileSpace,
      spectatorTileSide: p.spectatorTileSide,
      partnershipStatus: p.partnershipStatus,
      partnerId: p.partnerId,
      partnershipPickDone: p.partnershipPickDone,
    };

    if (isSelf && state.phase === PHASES.PARTNERSHIP_PICK && p.partnerId && !p.partnershipPickDone) {
      base.partnershipPickOptions = getPartnerTicketOptions(state, p.id);
    }

    return base;
  });

  const sanitizePile = (pile) =>
    pile.map((card) =>
      isGameOver
        ? { playerId: card.playerId, camelId: card.camelId, placedAtSeq: card.placedAtSeq }
        : { playerId: card.playerId, placedAtSeq: card.placedAtSeq }
    );

  // Also sanitize lastLegReport coin totals if publicCoinTotals is false (while game is running)
  const sanitizedLegReport = state.lastLegReport
    ? {
        ...state.lastLegReport,
        playerBreakdowns: state.lastLegReport.playerBreakdowns.map((b) => {
          const show = isGameOver || b.playerId === viewerPlayerId || Boolean(state.config.publicCoinTotals);
          return {
            ...b,
            coinsBefore: show ? b.coinsBefore : null,
            coinsAfter: show ? b.coinsAfter : null,
          };
        }),
      }
    : null;

  return {
    phase: state.phase,
    config: { ...state.config },
    partnershipEnabled: state.partnershipEnabled,
    leg: state.leg,
    turnCount: state.turnCount,
    startingPlayerIndex: state.startingPlayerIndex,
    currentTurnIndex: state.currentTurnIndex,
    currentTurnPlayerId: state.players[state.currentTurnIndex]?.id || null,
    players: sanitizedPlayers,
    track: Object.fromEntries(Object.entries(state.track).map(([k, v]) => [k, [...v]])),
    ranking,
    bettingTickets: Object.fromEntries(
      Object.entries(state.bettingTickets).map(([k, v]) => [k, [...v]])
    ),
    pyramidTicketsRemaining: state.pyramidTicketsRemaining,
    pyramidDiceRemainingCount: state.pyramidDice.length,
    diceTents: state.diceTents.map((d) => ({ ...d })),
    spectatorTiles: Object.fromEntries(
      Object.entries(state.spectatorTiles).map(([k, v]) => [k, { ...v }])
    ),
    finishPiles: {
      [FINISH_PILES.OVERALL_WINNER]: sanitizePile(state.finishPiles[FINISH_PILES.OVERALL_WINNER]),
      [FINISH_PILES.OVERALL_LOSER]: sanitizePile(state.finishPiles[FINISH_PILES.OVERALL_LOSER]),
    },
    bank: getBankStatus(state),
    lastAction: state.lastAction ? { ...state.lastAction } : null,
    lastLegReport: sanitizedLegReport,
    finalReport: isGameOver ? state.finalReport : null,
    winners: isGameOver ? state.winners : [],
    eventLog: state.eventLog.slice(-30),
  };
}

module.exports = {
  GameRuleError,
  createGameState,
  findCamelPosition,
  getAllSpacesWithCamels,
  getRacingRanking,
  getPlayerById,
  getCurrentPlayer,
  getTotalCoinsInPlay,
  getBankStatus,
  validateSpectatorPlacement,
  getValidSpectatorSpaces,
  resolveCrazyCamelTarget,
  moveCamelUnit,
  getPartnerTicketOptions,
  actionTakeBettingTicket,
  actionPlaceSpectatorTile,
  actionRollPyramid,
  actionPlaceFinishBet,
  actionEnterPartnership,
  submitPartnershipPick,
  resolveLegScoring,
  resetForNextLeg,
  resolveFinalScoring,
  sanitizeStateForPlayer,
};
