/**
 * Skull Board Game — Official Rules Engine
 *
 * Implements 100% of the official Skull (Hervé Marly) rules for 3–6 players:
 * - 6 illustrated clans, each with 1 double-sided Play Mat (0 -> 1 -> 2 pts) and 4 Discs (3 Flowers, 1 Skull)
 * - Phase 1 (INITIAL_PLACE): Every active player places 1 face-down disc onto their mat
 * - Phase 2 (PLAY_OR_BID): Clockwise, place another disc OR start a bid (forced bid if hand is empty)
 * - Phase 3 (BIDDING): Clockwise raise or pass; max bid (= total table discs) wins auction immediately
 * - Phase 4 (REVEALING): Challenger MUST flip ALL of their own discs first (top-to-bottom), then opponents' top discs
 * - Phase 5 (PENALTIES & SCORING):
 *   - Success: +1 point (flip mat). 2 points = immediate Victory. Challenger starts next round.
 *   - Fail on Opponent's Skull: Skull owner blindly picks 1 hidden disc from Challenger's pool to eliminate. Skull owner starts next round.
 *   - Fail on Own Skull: Challenger chooses which 1 of their own discs to eliminate. Challenger starts next round (or if eliminated, Challenger chooses next starter).
 *   - Last Survivor: If only 1 active player remains, they win immediately.
 */

export const DISC_TYPES = Object.freeze({
  FLOWER: 'flower',
  SKULL: 'skull',
});

export const PHASES = Object.freeze({
  INITIAL_PLACE: 'INITIAL_PLACE',
  PLAY_OR_BID: 'PLAY_OR_BID',
  BIDDING: 'BIDDING',
  REVEALING: 'REVEALING',
  DISCARD_OWN: 'DISCARD_OWN',
  DISCARD_OPPONENT: 'DISCARD_OPPONENT',
  CHOOSE_NEXT_STARTER: 'CHOOSE_NEXT_STARTER',
  ROUND_END: 'ROUND_END',
  GAME_OVER: 'GAME_OVER',
});

export const CLANS = Object.freeze([
  {
    id: 'samurai',
    nameEn: 'Red Samurai',
    nameTh: 'เผ่าซามูไรแดง',
    color: '#c82828',
    matTint: 'rgba(196, 36, 36, 0.55)',
    accent: '#f5c24c',
    hueRotate: 0,
    emblem: '🪷',
    skullImg: '/assets/skull-samurai.jpg',
    flowerImg: '/assets/flower-samurai.jpg',
  },
  {
    id: 'calavera',
    nameEn: 'Pink Calavera',
    nameTh: 'เผ่าคาลาเวร่าชมพู',
    color: '#d9267b',
    matTint: 'rgba(217, 38, 123, 0.52)',
    accent: '#ffb84d',
    hueRotate: 305,
    emblem: '🌹',
    skullImg: '/assets/skull-calavera.jpg',
    flowerImg: '/assets/flower-calavera.svg',
  },
  {
    id: 'maori',
    nameEn: 'Blue Maori',
    nameTh: 'เผ่าเมารีฟ้าคราม',
    color: '#1e88a8',
    matTint: 'rgba(26, 136, 170, 0.55)',
    accent: '#6ee6f5',
    hueRotate: 185,
    emblem: '🌺',
    skullImg: '/assets/skull-maori.jpg',
    flowerImg: '/assets/flower-maori.svg',
  },
  {
    id: 'viking',
    nameEn: 'Green Viking',
    nameTh: 'เผ่าไวกิ้งเขียว',
    color: '#258546',
    matTint: 'rgba(34, 138, 68, 0.55)',
    accent: '#9be67a',
    hueRotate: 105,
    emblem: '🌿',
    skullImg: '/assets/skull-viking.jpg',
    flowerImg: '/assets/flower-viking.svg',
  },
  {
    id: 'voodoo',
    nameEn: 'Purple Voodoo',
    nameTh: 'เผ่าวูดูม่วง',
    color: '#7338a8',
    matTint: 'rgba(115, 56, 168, 0.55)',
    accent: '#d6a8ff',
    hueRotate: 255,
    emblem: '🔮',
    skullImg: '/assets/skull-voodoo.jpg',
    flowerImg: '/assets/flower-voodoo.svg',
  },
  {
    id: 'tribal',
    nameEn: 'Ochre Tribal',
    nameTh: 'เผ่าพื้นเมืองทอง',
    color: '#b87222',
    matTint: 'rgba(184, 114, 34, 0.55)',
    accent: '#ffe08a',
    hueRotate: 28,
    emblem: '☀️',
    skullImg: '/assets/skull-tribal.jpg',
    flowerImg: '/assets/flower-tribal.svg',
  },
]);

let nextDiscUid = 1;

function createStartingDiscs(playerId) {
  return [
    { uid: `${playerId}-d${nextDiscUid++}`, type: DISC_TYPES.FLOWER },
    { uid: `${playerId}-d${nextDiscUid++}`, type: DISC_TYPES.FLOWER },
    { uid: `${playerId}-d${nextDiscUid++}`, type: DISC_TYPES.FLOWER },
    { uid: `${playerId}-d${nextDiscUid++}`, type: DISC_TYPES.SKULL },
  ];
}

function defaultRng() {
  return Math.random();
}

function shuffleArray(arr, rng = defaultRng) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Create a brand-new Skull game state.
 * @param {Array<{ id?: string, name: string, isBot?: boolean, clanId?: string, personality?: string }>} playerConfigs
 * @param {{ startingPlayerIndex?: number, rng?: () => number }} options
 */
export function createGame(playerConfigs, options = {}) {
  if (!Array.isArray(playerConfigs) || playerConfigs.length < 3 || playerConfigs.length > 6) {
    throw new Error('Skull requires between 3 and 6 players.');
  }

  const rng = options.rng || defaultRng;
  const usedClans = new Set();

  const players = playerConfigs.map((cfg, idx) => {
    const id = cfg.id || `p${idx + 1}`;
    let clan = CLANS.find((c) => c.id === cfg.clanId && !usedClans.has(c.id));
    if (!clan) {
      clan = CLANS.find((c) => !usedClans.has(c.id)) || CLANS[idx % CLANS.length];
    }
    usedClans.add(clan.id);

    return {
      id,
      name: cfg.name || `Player ${idx + 1}`,
      isBot: Boolean(cfg.isBot),
      personality: cfg.personality || 'balanced',
      clanId: clan.id,
      points: 0, // 0 = unflipped mat, 1 = flipped golden mat, 2 = win
      eliminated: false,
      hand: createStartingDiscs(id), // discs currently in hand
      stack: [], // [{ uid, type, revealed: boolean }] — index 0 is bottom, length-1 is top
      discardedCount: 0, // public count of permanently lost discs
      discardedTypes: [], // secret record (only visible to owner)
      hasPlacedInitial: false,
      passedBidding: false,
    };
  });

  const starterIdx =
    typeof options.startingPlayerIndex === 'number'
      ? ((options.startingPlayerIndex % players.length) + players.length) % players.length
      : Math.floor(rng() * players.length);

  const starterId = players[starterIdx].id;

  return {
    round: 1,
    phase: PHASES.INITIAL_PLACE,
    players,
    roundStarterId: starterId,
    currentPlayerId: starterId,
    currentBid: 0,
    highestBidderId: null,
    challengerId: null,
    revealedCount: 0,
    lastRevealed: null, // { ownerId, discType }
    pendingDiscard: null, // { victimId, chooserId, hiddenOrder?: number[] }
    pendingStarterChooserId: null,
    nextRoundStarterId: null,
    roundOutcome: null, // { type: 'SUCCESS'|'FAIL_OWN_SKULL'|'FAIL_OPPONENT_SKULL', challengerId, skullOwnerId?, eliminatedPlayerId?, bid }
    winnerId: null,
    winReason: null, // 'TWO_POINTS' | 'LAST_SURVIVOR'
    log: [
      {
        type: 'GAME_START',
        round: 1,
        starterId,
      },
    ],
  };
}

/** Deep-clone state so every engine transition is pure and immutable. */
export function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

export function getPlayer(state, playerId) {
  return state.players.find((p) => p.id === playerId) || null;
}

export function getActivePlayers(state) {
  return state.players.filter((p) => !p.eliminated);
}

export function getTotalDiscsOnTable(state) {
  return state.players.reduce((sum, p) => sum + p.stack.length, 0);
}

export function getUnflippedCount(player) {
  return player.stack.filter((d) => !d.revealed).length;
}

export function getNextActivePlayerId(state, fromPlayerId, predicate = () => true) {
  const n = state.players.length;
  const startIdx = state.players.findIndex((p) => p.id === fromPlayerId);
  if (startIdx === -1) return null;

  for (let offset = 1; offset <= n; offset += 1) {
    const candidate = state.players[(startIdx + offset) % n];
    if (!candidate.eliminated && predicate(candidate)) {
      return candidate.id;
    }
  }
  return null;
}

/**
 * Returns legal actions for the current player in the current phase.
 */
export function getLegalActions(state) {
  const active = getActivePlayers(state);
  const totalOnTable = getTotalDiscsOnTable(state);

  switch (state.phase) {
    case PHASES.INITIAL_PLACE: {
      const player = getPlayer(state, state.currentPlayerId);
      return {
        phase: state.phase,
        actorId: player.id,
        canPlaceDiscs: player.hand.map((d, idx) => ({ index: idx, uid: d.uid, type: d.type })),
        canBid: false,
      };
    }

    case PHASES.PLAY_OR_BID: {
      const player = getPlayer(state, state.currentPlayerId);
      const mustBid = player.hand.length === 0;
      return {
        phase: state.phase,
        actorId: player.id,
        canPlaceDiscs: mustBid
          ? []
          : player.hand.map((d, idx) => ({ index: idx, uid: d.uid, type: d.type })),
        canBid: totalOnTable >= 1,
        mustBid,
        minBid: 1,
        maxBid: totalOnTable,
      };
    }

    case PHASES.BIDDING: {
      const player = getPlayer(state, state.currentPlayerId);
      const canRaise = state.currentBid < totalOnTable;
      return {
        phase: state.phase,
        actorId: player.id,
        canRaise,
        minBid: state.currentBid + 1,
        maxBid: totalOnTable,
        canPass: true,
      };
    }

    case PHASES.REVEALING: {
      const challenger = getPlayer(state, state.challengerId);
      const ownUnflipped = getUnflippedCount(challenger);
      let validTargetIds;
      if (ownUnflipped > 0) {
        // OFFICIAL RULE: Must flip ALL of your own discs first!
        validTargetIds = [challenger.id];
      } else {
        validTargetIds = active
          .filter((p) => p.id !== challenger.id && getUnflippedCount(p) > 0)
          .map((p) => p.id);
      }
      return {
        phase: state.phase,
        actorId: challenger.id,
        mustRevealOwnFirst: ownUnflipped > 0,
        validTargetIds,
        remainingToReveal: state.currentBid - state.revealedCount,
      };
    }

    case PHASES.DISCARD_OWN: {
      const victim = getPlayer(state, state.pendingDiscard.victimId);
      return {
        phase: state.phase,
        actorId: victim.id,
        discardableDiscs: victim.hand.map((d, idx) => ({ index: idx, uid: d.uid, type: d.type })),
      };
    }

    case PHASES.DISCARD_OPPONENT: {
      const { chooserId, victimId, hiddenCount } = state.pendingDiscard;
      return {
        phase: state.phase,
        actorId: chooserId,
        victimId,
        selectableIndices: Array.from({ length: hiddenCount }, (_, i) => i),
      };
    }

    case PHASES.CHOOSE_NEXT_STARTER: {
      return {
        phase: state.phase,
        actorId: state.pendingStarterChooserId,
        validStarterIds: active.map((p) => p.id),
      };
    }

    case PHASES.ROUND_END:
      return { phase: state.phase, canStartNextRound: true };

    case PHASES.GAME_OVER:
      return { phase: state.phase, winnerId: state.winnerId };

    default:
      return { phase: state.phase };
  }
}

/**
 * Place a disc from the current player's hand face-down onto their own stack.
 * Valid in INITIAL_PLACE and PLAY_OR_BID.
 */
export function placeDisc(prevState, playerId, discIndex) {
  const state = cloneState(prevState);

  if (state.phase !== PHASES.INITIAL_PLACE && state.phase !== PHASES.PLAY_OR_BID) {
    throw new Error(`Cannot place a disc during phase ${state.phase}.`);
  }
  if (state.currentPlayerId !== playerId) {
    throw new Error(`It is not ${playerId}'s turn.`);
  }

  const player = getPlayer(state, playerId);
  if (!player || player.eliminated) {
    throw new Error(`Player ${playerId} is not active.`);
  }
  if (discIndex < 0 || discIndex >= player.hand.length) {
    throw new Error(`Invalid disc index ${discIndex}.`);
  }

  const [disc] = player.hand.splice(discIndex, 1);
  player.stack.push({
    uid: disc.uid,
    type: disc.type,
    revealed: false,
  });

  state.log.push({
    type: 'PLACE_DISC',
    round: state.round,
    playerId,
    stackSize: player.stack.length,
  });

  if (state.phase === PHASES.INITIAL_PLACE) {
    player.hasPlacedInitial = true;
    const nextUnplaced = getNextActivePlayerId(state, playerId, (p) => !p.hasPlacedInitial);
    if (nextUnplaced) {
      state.currentPlayerId = nextUnplaced;
    } else {
      // Everyone placed their initial disc! Move to PLAY_OR_BID starting from roundStarterId
      state.phase = PHASES.PLAY_OR_BID;
      state.currentPlayerId = state.roundStarterId;
    }
  } else {
    // PLAY_OR_BID: advance clockwise to next active player
    state.currentPlayerId = getNextActivePlayerId(state, playerId);
  }

  return state;
}

/**
 * Start a challenge (in PLAY_OR_BID) or raise the current bid (in BIDDING).
 */
export function placeBid(prevState, playerId, bidAmount) {
  const state = cloneState(prevState);

  if (state.phase !== PHASES.PLAY_OR_BID && state.phase !== PHASES.BIDDING) {
    throw new Error(`Cannot bid during phase ${state.phase}.`);
  }
  if (state.currentPlayerId !== playerId) {
    throw new Error(`It is not ${playerId}'s turn.`);
  }

  const player = getPlayer(state, playerId);
  if (!player || player.eliminated || player.passedBidding) {
    throw new Error(`Player ${playerId} cannot bid.`);
  }

  const totalOnTable = getTotalDiscsOnTable(state);
  const minBid = state.phase === PHASES.PLAY_OR_BID ? 1 : state.currentBid + 1;

  if (!Number.isInteger(bidAmount) || bidAmount < minBid || bidAmount > totalOnTable) {
    throw new Error(`Bid must be an integer between ${minBid} and ${totalOnTable}.`);
  }

  state.currentBid = bidAmount;
  state.highestBidderId = playerId;

  state.log.push({
    type: state.phase === PHASES.PLAY_OR_BID ? 'START_BID' : 'RAISE_BID',
    round: state.round,
    playerId,
    bid: bidAmount,
  });

  // OFFICIAL RULE: Bidding the exact maximum immediately wins the auction!
  if (bidAmount === totalOnTable) {
    enterRevealingPhase(state, playerId);
    return state;
  }

  state.phase = PHASES.BIDDING;
  const nextBidder = getNextActivePlayerId(
    state,
    playerId,
    (p) => !p.passedBidding && p.id !== state.highestBidderId,
  );

  if (!nextBidder) {
    // No other eligible bidders left
    enterRevealingPhase(state, playerId);
  } else {
    state.currentPlayerId = nextBidder;
  }

  return state;
}

/**
 * Pass during the BIDDING phase.
 */
export function passBid(prevState, playerId) {
  const state = cloneState(prevState);

  if (state.phase !== PHASES.BIDDING) {
    throw new Error(`Cannot pass outside BIDDING phase (current: ${state.phase}).`);
  }
  if (state.currentPlayerId !== playerId) {
    throw new Error(`It is not ${playerId}'s turn.`);
  }
  if (playerId === state.highestBidderId) {
    throw new Error('The highest bidder cannot pass.');
  }

  const player = getPlayer(state, playerId);
  player.passedBidding = true;

  state.log.push({
    type: 'PASS_BID',
    round: state.round,
    playerId,
  });

  const remainingBidders = getActivePlayers(state).filter((p) => !p.passedBidding);
  if (remainingBidders.length === 1) {
    enterRevealingPhase(state, state.highestBidderId);
  } else {
    const nextBidder = getNextActivePlayerId(state, playerId, (p) => !p.passedBidding);
    state.currentPlayerId = nextBidder;
  }

  return state;
}

function enterRevealingPhase(state, challengerId) {
  state.phase = PHASES.REVEALING;
  state.challengerId = challengerId;
  state.currentPlayerId = challengerId;
  state.revealedCount = 0;
  state.lastRevealed = null;

  state.log.push({
    type: 'CHALLENGE_BEGIN',
    round: state.round,
    challengerId,
    bid: state.currentBid,
  });
}

function collectPlayerDiscsToHand(player) {
  for (const disc of player.stack) {
    player.hand.push({ uid: disc.uid, type: disc.type });
  }
  player.stack = [];
}

function checkLastSurvivorWin(state) {
  const active = getActivePlayers(state);
  if (active.length === 1) {
    state.phase = PHASES.GAME_OVER;
    state.winnerId = active[0].id;
    state.winReason = 'LAST_SURVIVOR';
    state.log.push({
      type: 'GAME_WON',
      round: state.round,
      winnerId: active[0].id,
      reason: 'LAST_SURVIVOR',
    });
    return true;
  }
  return false;
}

/**
 * Reveal the top unflipped disc of targetPlayerId's stack during REVEALING phase.
 */
export function revealDisc(prevState, challengerId, targetPlayerId, rng = defaultRng) {
  const state = cloneState(prevState);

  if (state.phase !== PHASES.REVEALING) {
    throw new Error(`Cannot reveal a disc during phase ${state.phase}.`);
  }
  if (state.challengerId !== challengerId) {
    throw new Error(`Only the challenger (${state.challengerId}) can reveal discs.`);
  }

  const challenger = getPlayer(state, challengerId);
  const target = getPlayer(state, targetPlayerId);
  if (!target || target.eliminated) {
    throw new Error(`Invalid target player ${targetPlayerId}.`);
  }

  // OFFICIAL RULE: Challenger MUST reveal all of their own discs first!
  const ownUnflipped = getUnflippedCount(challenger);
  if (ownUnflipped > 0 && targetPlayerId !== challengerId) {
    throw new Error('Challenger must reveal all of their own discs before revealing opponents.');
  }

  // Find the TOP unflipped disc (LIFO: highest index that is not yet revealed)
  let topUnflippedIdx = -1;
  for (let i = target.stack.length - 1; i >= 0; i -= 1) {
    if (!target.stack[i].revealed) {
      topUnflippedIdx = i;
      break;
    }
  }
  if (topUnflippedIdx === -1) {
    throw new Error(`Player ${targetPlayerId} has no unflipped discs left.`);
  }

  const disc = target.stack[topUnflippedIdx];
  disc.revealed = true;
  state.lastRevealed = { ownerId: targetPlayerId, discType: disc.type };

  state.log.push({
    type: 'REVEAL_DISC',
    round: state.round,
    challengerId,
    targetPlayerId,
    discType: disc.type,
  });

  if (disc.type === DISC_TYPES.FLOWER) {
    state.revealedCount += 1;

    if (state.revealedCount >= state.currentBid) {
      // SUCCESS!
      challenger.points += 1;
      state.roundOutcome = {
        type: 'SUCCESS',
        challengerId,
        bid: state.currentBid,
        newPoints: challenger.points,
      };

      state.log.push({
        type: 'CHALLENGE_SUCCESS',
        round: state.round,
        challengerId,
        bid: state.currentBid,
        points: challenger.points,
      });

      if (challenger.points >= 2) {
        state.phase = PHASES.GAME_OVER;
        state.winnerId = challengerId;
        state.winReason = 'TWO_POINTS';
        state.log.push({
          type: 'GAME_WON',
          round: state.round,
          winnerId: challengerId,
          reason: 'TWO_POINTS',
        });
      } else {
        state.nextRoundStarterId = challengerId;
        state.phase = PHASES.ROUND_END;
      }
    }
    return state;
  }

  // SKULL REVEALED! Challenge FAILS!
  const hitOwnSkull = targetPlayerId === challengerId;

  // Gather challenger's discs back into hand to resolve penalty
  collectPlayerDiscsToHand(challenger);

  // If challenger only had 1 disc total, it is automatically lost and challenger is eliminated!
  if (challenger.hand.length <= 1) {
    const [lostDisc] = challenger.hand.splice(0, 1);
    if (lostDisc) {
      challenger.discardedCount += 1;
      challenger.discardedTypes.push(lostDisc.type);
    }
    challenger.eliminated = true;

    state.roundOutcome = {
      type: hitOwnSkull ? 'FAIL_OWN_SKULL' : 'FAIL_OPPONENT_SKULL',
      challengerId,
      skullOwnerId: targetPlayerId,
      eliminatedPlayerId: challengerId,
      bid: state.currentBid,
    };

    state.log.push({
      type: 'CHALLENGE_FAIL',
      round: state.round,
      challengerId,
      skullOwnerId: targetPlayerId,
      hitOwnSkull,
      eliminatedPlayerId: challengerId,
    });

    if (checkLastSurvivorWin(state)) {
      return state;
    }

    if (hitOwnSkull) {
      // OFFICIAL RULE: Eliminated by own skull -> eliminated challenger chooses who starts next round!
      state.phase = PHASES.CHOOSE_NEXT_STARTER;
      state.pendingStarterChooserId = challengerId;
      state.currentPlayerId = challengerId;
    } else {
      // Eliminated by opponent's skull -> skull owner starts next round
      state.nextRoundStarterId = targetPlayerId;
      state.phase = PHASES.ROUND_END;
    }
    return state;
  }

  // Challenger has >= 2 discs remaining:
  if (hitOwnSkull) {
    // OFFICIAL RULE: Hit own skull -> Challenger chooses which of their own discs to discard
    state.phase = PHASES.DISCARD_OWN;
    state.currentPlayerId = challengerId;
    state.pendingDiscard = {
      victimId: challengerId,
      chooserId: challengerId,
    };
    state.roundOutcome = {
      type: 'FAIL_OWN_SKULL',
      challengerId,
      skullOwnerId: challengerId,
      bid: state.currentBid,
    };
    state.log.push({
      type: 'CHALLENGE_FAIL',
      round: state.round,
      challengerId,
      skullOwnerId: challengerId,
      hitOwnSkull: true,
    });
  } else {
    // OFFICIAL RULE: Hit opponent's skull -> Skull owner blindly chooses 1 random disc from Challenger's shuffled pool
    const indices = challenger.hand.map((_, idx) => idx);
    const hiddenOrder = shuffleArray(indices, rng);

    state.phase = PHASES.DISCARD_OPPONENT;
    state.currentPlayerId = targetPlayerId;
    state.pendingDiscard = {
      victimId: challengerId,
      chooserId: targetPlayerId,
      hiddenOrder,
      hiddenCount: hiddenOrder.length,
    };
    state.roundOutcome = {
      type: 'FAIL_OPPONENT_SKULL',
      challengerId,
      skullOwnerId: targetPlayerId,
      bid: state.currentBid,
    };
    state.log.push({
      type: 'CHALLENGE_FAIL',
      round: state.round,
      challengerId,
      skullOwnerId: targetPlayerId,
      hitOwnSkull: false,
    });
  }

  return state;
}

/**
 * Challenger chooses which of their own discs to permanently discard (after hitting own skull).
 */
export function discardOwnDisc(prevState, playerId, discIndex) {
  const state = cloneState(prevState);

  if (state.phase !== PHASES.DISCARD_OWN) {
    throw new Error(`Not in DISCARD_OWN phase (current: ${state.phase}).`);
  }
  if (!state.pendingDiscard || state.pendingDiscard.chooserId !== playerId) {
    throw new Error(`Player ${playerId} is not choosing a discard.`);
  }

  const victim = getPlayer(state, state.pendingDiscard.victimId);
  if (discIndex < 0 || discIndex >= victim.hand.length) {
    throw new Error(`Invalid discard index ${discIndex}.`);
  }

  const [removed] = victim.hand.splice(discIndex, 1);
  victim.discardedCount += 1;
  victim.discardedTypes.push(removed.type);

  state.pendingDiscard = null;
  state.log.push({
    type: 'DISC_DISCARDED',
    round: state.round,
    victimId: victim.id,
    chooserId: playerId,
    remainingDiscs: victim.hand.length,
  });

  if (victim.hand.length === 0) {
    victim.eliminated = true;
    state.roundOutcome.eliminatedPlayerId = victim.id;
    if (checkLastSurvivorWin(state)) return state;
    state.phase = PHASES.CHOOSE_NEXT_STARTER;
    state.pendingStarterChooserId = victim.id;
    state.currentPlayerId = victim.id;
  } else {
    state.nextRoundStarterId = victim.id;
    state.phase = PHASES.ROUND_END;
  }

  return state;
}

/**
 * Skull owner blindly picks a face-down disc slot (0..hiddenCount-1) from Challenger's shuffled hand.
 */
export function discardOpponentDisc(prevState, chooserId, hiddenSlotIndex) {
  const state = cloneState(prevState);

  if (state.phase !== PHASES.DISCARD_OPPONENT) {
    throw new Error(`Not in DISCARD_OPPONENT phase (current: ${state.phase}).`);
  }
  if (!state.pendingDiscard || state.pendingDiscard.chooserId !== chooserId) {
    throw new Error(`Player ${chooserId} is not choosing the opponent discard.`);
  }

  const { victimId, hiddenOrder } = state.pendingDiscard;
  if (hiddenSlotIndex < 0 || hiddenSlotIndex >= hiddenOrder.length) {
    throw new Error(`Invalid hidden slot index ${hiddenSlotIndex}.`);
  }

  const actualHandIndex = hiddenOrder[hiddenSlotIndex];
  const victim = getPlayer(state, victimId);
  const [removed] = victim.hand.splice(actualHandIndex, 1);
  victim.discardedCount += 1;
  victim.discardedTypes.push(removed.type);

  state.pendingDiscard = null;
  state.log.push({
    type: 'DISC_DISCARDED',
    round: state.round,
    victimId: victim.id,
    chooserId,
    remainingDiscs: victim.hand.length,
  });

  if (victim.hand.length === 0) {
    victim.eliminated = true;
    state.roundOutcome.eliminatedPlayerId = victim.id;
    if (checkLastSurvivorWin(state)) return state;
  }

  // Skull owner starts next round
  state.nextRoundStarterId = chooserId;
  state.phase = PHASES.ROUND_END;
  return state;
}

/**
 * Eliminated challenger (who hit their own skull) chooses which active player starts the next round.
 */
export function chooseNextStarter(prevState, chooserId, chosenStarterId) {
  const state = cloneState(prevState);

  if (state.phase !== PHASES.CHOOSE_NEXT_STARTER) {
    throw new Error(`Not in CHOOSE_NEXT_STARTER phase (current: ${state.phase}).`);
  }
  if (state.pendingStarterChooserId !== chooserId) {
    throw new Error(`Player ${chooserId} cannot choose the next starter.`);
  }

  const chosen = getPlayer(state, chosenStarterId);
  if (!chosen || chosen.eliminated) {
    throw new Error(`Chosen starter ${chosenStarterId} must be an active player.`);
  }

  state.pendingStarterChooserId = null;
  state.nextRoundStarterId = chosenStarterId;
  state.phase = PHASES.ROUND_END;

  state.log.push({
    type: 'NEXT_STARTER_CHOSEN',
    round: state.round,
    chooserId,
    chosenStarterId,
  });

  return state;
}

/**
 * Collect all remaining discs from mats back into hands and begin the next round.
 */
export function startNextRound(prevState) {
  const state = cloneState(prevState);

  if (state.phase !== PHASES.ROUND_END) {
    throw new Error(`Cannot start next round during phase ${state.phase}.`);
  }

  for (const player of state.players) {
    collectPlayerDiscsToHand(player);
    player.hasPlacedInitial = false;
    player.passedBidding = false;
  }

  state.round += 1;
  state.phase = PHASES.INITIAL_PLACE;
  state.roundStarterId = state.nextRoundStarterId;
  state.currentPlayerId = state.nextRoundStarterId;
  state.currentBid = 0;
  state.highestBidderId = null;
  state.challengerId = null;
  state.revealedCount = 0;
  state.lastRevealed = null;
  state.pendingDiscard = null;
  state.pendingStarterChooserId = null;
  state.nextRoundStarterId = null;
  state.roundOutcome = null;

  state.log.push({
    type: 'ROUND_START',
    round: state.round,
    starterId: state.roundStarterId,
  });

  return state;
}
