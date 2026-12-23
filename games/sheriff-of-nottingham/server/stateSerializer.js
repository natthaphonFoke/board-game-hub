'use strict';

const { MASTER_DATA } = require('./scoring');

/**
 * Summarize legal cards on a player's stand by goodId.
 */
function summarizeLegalCards(cards) {
  const counts = {};
  for (const c of cards || []) {
    counts[c.id] = (counts[c.id] || 0) + 1;
  }
  return counts;
}

/**
 * Strip sensitive fields and filter hidden information for a specific viewer.
 * Never send raw room state directly to clients!
 */
function serializeStateForPlayer(room, viewerId) {
  const isGameOver = room.phase === 'GAME_OVER_SCORING';
  const playerCountKey = String(Math.max(3, Math.min(6, room.players.length || 4)));
  const playerConfig = MASTER_DATA.gameRules.playerConfigs[playerCountKey];

  const players = room.players.map((p) => {
    const isSelf = p.id === viewerId;
    const isSheriff = room.sheriffIds.includes(p.id);

    // Hand: only visible to owner
    const hand = isSelf ? p.hand.map((c) => ({ ...c })) : null;

    // Staged discard (2nd Ed face-up) vs pending discard (1st Ed hidden until placed)
    const stagedDiscard = (p.stagedDiscard || []).map((c) => ({ ...c }));
    const pendingDiscard = isSelf ? (p.pendingDiscard || []).map((c) => ({ ...c })) : null;
    const pendingDiscardCount = (p.pendingDiscard || []).length;

    // Bag: cards visible ONLY to owner or after game over
    let bag = null;
    if (p.bag) {
      const canSeeBagCards = isSelf || isGameOver;
      bag = {
        locked: Boolean(p.bag.locked),
        count: p.bag.cards.length,
        declaration: p.bag.declaration ? { ...p.bag.declaration } : null,
        status: p.bag.status,
        deputyVotes: p.bag.deputyVotes ? { ...p.bag.deputyVotes } : {},
        cards: canSeeBagCards ? p.bag.cards.map((c) => ({ ...c })) : null,
      };
    }

    // Stand: legal is always public; contraband & blackMarket hidden from others until game over
    const legalCards = (p.stand.legal || []).map((c) => ({ ...c }));
    const canSeeHiddenStand = isSelf || isGameOver;

    const stand = {
      legal: legalCards,
      legalCounts: summarizeLegalCards(legalCards),
      contraband: canSeeHiddenStand ? (p.stand.contraband || []).map((c) => ({ ...c })) : null,
      hiddenContrabandCount: (p.stand.contraband || []).length,
      blackMarket: canSeeHiddenStand ? (p.stand.blackMarket || []).map((c) => ({ ...c })) : null,
      hiddenBlackMarketCount: (p.stand.blackMarket || []).length,
    };

    // Black Market claim eligibility (only computed for self so we don't leak contraband counts of others!)
    let claimableBlackMarket = [];
    if (isSelf && room.settings.enableBlackMarket && room.phase === 'PHASE_4_INSPECTION') {
      const cbCounts = {};
      for (const c of p.stand.contraband || []) {
        if (c.blackMarketEligible) {
          cbCounts[c.id] = (cbCounts[c.id] || 0) + 1;
        }
      }
      for (const gid of ['pepper', 'mead', 'silk']) {
        if ((cbCounts[gid] || 0) >= 3 && (room.blackMarketPiles[gid] || []).length > 0) {
          claimableBlackMarket.push(gid);
        }
      }
    }

    return {
      id: p.id,
      name: p.name,
      color: p.color,
      seatIndex: p.seatIndex,
      isHost: Boolean(p.isHost),
      isBot: Boolean(p.isBot),
      connected: Boolean(p.connected),
      ready: Boolean(p.ready),
      isSheriff,
      gold: p.gold,
      hand,
      handCount: p.hand.length,
      marketDone: Boolean(p.marketDone),
      stagedDiscard,
      pendingDiscard,
      pendingDiscardCount,
      bag,
      stand,
      claimableBlackMarket,
    };
  });

  // Black Market piles (public availability + top tier/value)
  const blackMarketPiles = {};
  for (const gid of ['pepper', 'mead', 'silk']) {
    const pile = (room.blackMarketPiles && room.blackMarketPiles[gid]) || [];
    blackMarketPiles[gid] = {
      goodId: gid,
      remaining: pile.length,
      topTier: pile.length > 0 ? pile[0].tier : null,
      topValue: pile.length > 0 ? pile[0].value : null,
    };
  }

  // Sanitize bribe offers: hide specific contraband card identities from non-offerors
  const bribeOffers = (room.bribeOffers || []).map((o) => {
    const isOfferor = o.offerorId === viewerId;
    const offeror = room.players.find((pl) => pl.id === o.offerorId);
    const legalCardsOffered = (o.standLegalIds || [])
      .map((uid) => offeror?.stand.legal.find((c) => c.uid === uid))
      .filter(Boolean)
      .map((c) => ({ uid: c.uid, id: c.id, name: c.name, nameTh: c.nameTh, value: c.value }));

    return {
      id: o.id,
      offerorId: o.offerorId,
      targetMerchantId: o.targetMerchantId,
      intent: o.intent, // 'PASS' | 'INSPECT'
      targetSheriff: o.targetSheriff, // 'ALL' | sheriffId
      gold: o.gold,
      standLegalCards: legalCardsOffered,
      standLegalIds: isOfferor ? [...(o.standLegalIds || [])] : [],
      standContrabandCount: (o.standContrabandIds || []).length,
      standContrabandIds: isOfferor ? [...(o.standContrabandIds || [])] : [],
      bagPromisedGoods: { ...(o.bagPromisedGoods || {}) },
      promiseText: o.promiseText || '',
      createdAt: o.createdAt,
    };
  });

  // Discard piles (respecting 2nd Ed single vs 1st Ed dual)
  const discardPileTop = room.discardPile.length > 0 ? { ...room.discardPile[room.discardPile.length - 1] } : null;
  const discardPileA = (room.discardPileA || []).map((c) => ({ ...c }));
  const discardPileB = (room.discardPileB || []).map((c) => ({ ...c }));

  // Active debt info
  const activeDebt =
    room.pendingDebts && room.pendingDebts.length > 0
      ? {
          debtorId: room.pendingDebts[0].debtorId,
          creditor: { ...room.pendingDebts[0].creditor },
          remainingDebt: room.pendingDebts[0].remainingDebt,
          originalDebt: room.pendingDebts[0].originalDebt,
          stage: room.pendingDebts[0].stage,
          reason: room.pendingDebts[0].reason || '',
          queueLength: room.pendingDebts.length,
        }
      : null;

  // Booty tile & distribution info (6P mode)
  const bootyTile = {
    gold: room.bootyTile?.gold || 0,
    cards: (room.bootyTile?.cards || []).map((c) => ({ ...c })),
  };

  const bootyDistribution = room.bootyDistribution
    ? {
        evenGoldEach: room.bootyDistribution.evenGoldEach,
        evenCardsEach: room.bootyDistribution.evenCardsEach.map((c) => ({ ...c })),
        remainderGold: room.bootyDistribution.remainderGold,
        remainderCards: room.bootyDistribution.remainderCards.map((c) => ({ ...c })),
        proposals: { ...room.bootyDistribution.proposals },
        deadlineAt: room.bootyDistribution.deadlineAt,
      }
    : null;

  // Active interactive bag inspection (strictly hides unflipped card faces until flipped!)
  let activeInspection = null;
  if (room.activeInspection) {
    const ai = room.activeInspection;
    const flippedSet = new Set(ai.flippedIndices || []);
    const inspectorNames = (ai.inspectorIds || []).map(
      (id) => room.players.find((p) => p.id === id)?.name || 'นายอำเภอ',
    );
    activeInspection = {
      seq: ai.seq,
      merchantId: ai.merchantId,
      merchantName: ai.merchantName,
      merchantColor: ai.merchantColor,
      inspectorIds: [...ai.inspectorIds],
      inspectorNames,
      declaredGoodId: ai.declaredGoodId,
      declaredCount: ai.declaredCount,
      flippedIndices: [...ai.flippedIndices],
      allFlipped: Boolean(ai.allFlipped),
      settled: Boolean(ai.settled),
      isTruthful: ai.allFlipped ? ai.isTruthful : null,
      totalPenalty: ai.allFlipped ? ai.totalPenalty : null,
      slots: ai.cards.map((c, idx) =>
        flippedSet.has(idx)
          ? { index: idx, flipped: true, card: { ...c } }
          : { index: idx, flipped: false, card: null },
      ),
    };
  }

  return {
    code: room.code,
    version: room.version,
    phase: room.phase,
    round: room.round,
    totalRounds: room.totalRounds,
    mode: room.mode,
    activeLegalGoods: room.activeLegalGoods || playerConfig.activeLegalGoods,
    settings: { ...room.settings },
    viewerId,
    sheriffIds: [...room.sheriffIds],
    deputyCycle: room.deputyCycle || 0,
    deputyDeckRemaining: (room.deputyDeck || []).length,
    marketTurnPlayerId: room.marketTurnPlayerId || null,
    market1stEdStep: room.market1stEdStep || null,
    marketDrawsRemaining: room.marketDrawsRemaining || 0,
    declarationTurnPlayerId: room.declarationTurnPlayerId || null,
    drawPileCount: room.drawPile.length,
    discardPileCount: room.discardPile.length,
    discardPileTop,
    discardPileA,
    discardPileB,
    removedFromGameCount: (room.removedFromGame || []).length,
    blackMarketPiles,
    bribeOffers,
    activeDebt,
    bootyTile,
    bootyDistribution,
    activeInspection,
    inspectionTimer: {
      enabled: Boolean(room.settings.enableInspectionTimer),
      paused: Boolean(room.inspectionTimerPaused),
      remainingMs: room.inspectionTimerPaused
        ? room.inspectionTimerPausedRemainingMs || 0
        : room.inspectionTimerEndsAt
          ? Math.max(0, room.inspectionTimerEndsAt - Date.now())
          : 0,
      endsAt: room.inspectionTimerPaused ? null : room.inspectionTimerEndsAt || null,
    },
    lastInspectionReveal: room.lastInspectionReveal ? { ...room.lastInspectionReveal } : null,
    players,
    actionLog: (room.actionLog || []).slice(-60),
    finalScoring: isGameOver ? room.finalScoring : null,
  };
}

module.exports = {
  serializeStateForPlayer,
};
