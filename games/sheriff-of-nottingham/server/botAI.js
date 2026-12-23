'use strict';

const {
  submitMarket2ndEd,
  setAsideMarket1stEd,
  drawMarket1stEd,
  placeMarket1stEd,
  loadBag,
  declareBag,
  claimBlackMarket,
  submitBribeOffer,
  resolveBagPass,
  resolveBagInspect,
  flipInspectionCard,
  finishInspectionReveal,
  castDeputyVote,
  submitDebtCards,
  submitBootyProposal,
} = require('./gameEngine');

/**
 * Pick a minimal covering subset of cards from `pool` to satisfy `remainingDebt`
 * without triggering the overpayment guard.
 */
function pickMinimalDebtCards(pool, remainingDebt) {
  if (!pool || pool.length === 0) return [];
  const totalValue = pool.reduce((s, c) => s + c.value, 0);
  if (totalValue <= remainingDebt) {
    return pool.map((c) => c.uid);
  }
  // Sort ascending so we pick lowest-value cards first, then prune any redundant smallest card
  const sorted = [...pool].sort((a, b) => a.value - b.value);
  const picked = [];
  let sum = 0;
  for (const c of sorted) {
    picked.push(c);
    sum += c.value;
    if (sum >= remainingDebt) break;
  }
  // Prune redundant cards from smallest upward while keeping sum >= remainingDebt
  picked.sort((a, b) => a.value - b.value);
  for (let i = 0; i < picked.length; ) {
    if (sum - picked[i].value >= remainingDebt) {
      sum -= picked[i].value;
      picked.splice(i, 1);
    } else {
      i += 1;
    }
  }
  return picked.map((c) => c.uid);
}

/**
 * Pick the best legal good in hand to build a bag around.
 */
function chooseBestGoodInHand(hand, activeLegalGoods) {
  const counts = {};
  for (const gid of activeLegalGoods) counts[gid] = 0;
  for (const c of hand) {
    if (!c.isContraband && counts[c.id] !== undefined) {
      counts[c.id] += 1;
    }
  }
  let best = activeLegalGoods[0];
  let bestCount = -1;
  for (const gid of activeLegalGoods) {
    if (counts[gid] > bestCount) {
      bestCount = counts[gid];
      best = gid;
    }
  }
  return { goodId: best, count: bestCount };
}

/**
 * Execute one legal, reasonably smart action for `playerId` (bot or offline-assisted player).
 * Returns true if an action was performed.
 */
function runSingleActionForPlayer(room, playerId, opts = {}) {
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return false;

  if (room.phase === 'INSPECTION_REVEAL' && room.activeInspection) {
    const ai = room.activeInspection;
    if (!ai.inspectorIds.includes(playerId)) return false;
    if (!ai.settled) {
      const nextIdx = ai.cards.findIndex((_, idx) => !ai.flippedIndices.includes(idx));
      if (nextIdx !== -1) {
        flipInspectionCard(room, playerId, { index: nextIdx });
        return true;
      }
      return false;
    }
    if (ai.settledAt && Date.now() - ai.settledAt >= 2000) {
      finishInspectionReveal(room, playerId);
      return true;
    }
    return false;
  }

  if (room.phase === 'DEBT_SETTLEMENT') {
    const active = room.pendingDebts[0];
    if (!active || active.debtorId !== playerId) return false;
    const pool = active.stage === 'LEGAL' ? player.stand.legal : player.stand.contraband;
    const uids = pickMinimalDebtCards(pool, active.remainingDebt);
    if (uids.length === 0) return false;
    submitDebtCards(room, playerId, uids);
    return true;
  }

  if (room.phase === 'BOOTY_DISTRIBUTION') {
    if (!room.sheriffIds.includes(playerId) || !room.bootyDistribution) return false;
    // Check if partner already proposed -> agree immediately! Otherwise propose fair split
    const partnerId = room.sheriffIds.find((id) => id !== playerId);
    const partnerProp = room.bootyDistribution.proposals[partnerId];
    if (partnerProp) {
      submitBootyProposal(room, playerId, partnerProp);
      return true;
    }
    if (room.bootyDistribution.proposals[playerId]) return false;
    const cardsTo = {};
    room.bootyDistribution.remainderCards.forEach((c, idx) => {
      cardsTo[c.uid] = room.sheriffIds[idx % 2];
    });
    submitBootyProposal(room, playerId, {
      goldTo: room.bootyDistribution.remainderGold > 0 ? room.sheriffIds[0] : null,
      cardsTo,
    });
    return true;
  }

  if (room.phase === 'PHASE_1_MARKET') {
    if (room.sheriffIds.includes(playerId) || player.marketDone) return false;
    const best = chooseBestGoodInHand(player.hand, room.activeLegalGoods);
    const discardCandidates = player.hand
      .filter((c) => !c.isContraband && c.id !== best.goodId)
      .slice(0, 3);

    if (room.settings.marketMode === '2nd_ed_single') {
      submitMarket2ndEd(
        room,
        playerId,
        discardCandidates.map((c) => c.uid),
      );
      return true;
    }

    // 1st Ed dual mode
    if (room.marketTurnPlayerId !== playerId) return false;
    if (room.market1stEdStep === 'SET_ASIDE') {
      setAsideMarket1stEd(
        room,
        playerId,
        discardCandidates.slice(0, 2).map((c) => c.uid),
      );
      return true;
    }
    if (room.market1stEdStep === 'DRAW') {
      const topA = room.discardPileA[room.discardPileA.length - 1];
      const topB = room.discardPileB[room.discardPileB.length - 1];
      if (topA && (topA.id === best.goodId || topA.isContraband)) {
        drawMarket1stEd(room, playerId, 'DISCARD_A');
      } else if (topB && (topB.id === best.goodId || topB.isContraband)) {
        drawMarket1stEd(room, playerId, 'DISCARD_B');
      } else {
        drawMarket1stEd(room, playerId, 'DRAW');
      }
      return true;
    }
    if (room.market1stEdStep === 'PLACE') {
      placeMarket1stEd(room, playerId, room.discardPileA.length <= room.discardPileB.length ? 'DISCARD_A' : 'DISCARD_B');
      return true;
    }
    return false;
  }

  if (room.phase === 'PHASE_2_LOAD_BAG') {
    if (room.sheriffIds.includes(playerId)) return false;
    if (player.bag && player.bag.locked) return false;

    const best = chooseBestGoodInHand(player.hand, room.activeLegalGoods);
    const matchingLegal = player.hand.filter((c) => c.id === best.goodId);
    const contraband = player.hand.filter((c) => c.isContraband).sort((a, b) => b.value - a.value);

    const chosen = [];
    // ~45% chance to slip 1-2 contraband in if available, otherwise play honest
    const wantSmuggle = contraband.length > 0 && Math.random() < 0.45;
    if (wantSmuggle) {
      chosen.push(...matchingLegal.slice(0, 2));
      chosen.push(...contraband.slice(0, Math.min(2, 4 - chosen.length)));
    } else {
      chosen.push(...matchingLegal.slice(0, 4));
    }
    if (chosen.length === 0) {
      chosen.push(...player.hand.slice(0, Math.min(2, player.hand.length)));
    }
    loadBag(
      room,
      playerId,
      chosen.slice(0, 5).map((c) => c.uid),
    );
    return true;
  }

  if (room.phase === 'PHASE_3_DECLARATION') {
    if (room.declarationTurnPlayerId !== playerId) return false;
    const bagCards = player.bag?.cards || [];
    const legalInBag = bagCards.filter((c) => !c.isContraband && room.activeLegalGoods.includes(c.id));
    let declareId = room.activeLegalGoods[0];
    if (legalInBag.length > 0) {
      const freq = {};
      for (const c of legalInBag) freq[c.id] = (freq[c.id] || 0) + 1;
      declareId = Object.entries(freq).sort((a, b) => b[1] - a[1])[0][0];
    } else {
      declareId = room.activeLegalGoods[Math.floor(Math.random() * room.activeLegalGoods.length)];
    }
    declareBag(room, playerId, declareId);
    return true;
  }

  if (room.phase === 'PHASE_4_INSPECTION') {
    // 1. Claim Black Market if eligible
    if (room.settings.enableBlackMarket) {
      for (const gid of ['silk', 'mead', 'pepper']) {
        const count = player.stand.contraband.filter((c) => c.id === gid && c.blackMarketEligible).length;
        if (count >= 3 && (room.blackMarketPiles[gid] || []).length > 0) {
          claimBlackMarket(room, playerId, gid);
          return true;
        }
      }
    }

    // 2. If Merchant and smuggling, maybe submit a bribe offer once
    if (!room.sheriffIds.includes(playerId)) {
      if (player.bag && player.bag.status === 'DECLARED') {
        const alreadyOffered = room.bribeOffers.some(
          (o) => o.offerorId === playerId && o.targetMerchantId === playerId && o.intent === 'PASS',
        );
        const hasContraband = player.bag.cards.some((c) => c.id !== player.bag.declaration.goodId);
        if (!alreadyOffered && hasContraband && player.gold >= 4 && Math.random() < 0.7) {
          const bribeGold = Math.min(player.gold, Math.max(3, Math.min(10, player.bag.cards.length * 2)));
          submitBribeOffer(room, playerId, {
            targetMerchantId: playerId,
            intent: 'PASS',
            targetSheriff: 'ALL',
            gold: bribeGold,
            promiseText: 'ปล่อยผ่านเถอะท่านนายอำเภอ ของดีทั้งนั้น!',
          });
          return true;
        }
      }
      return false;
    }

    // 3. Sheriff / Deputy decision on next unresolved merchant bag
    const unresolved = room.players.filter(
      (p) => !room.sheriffIds.includes(p.id) && p.bag && p.bag.status === 'DECLARED',
    );
    if (unresolved.length === 0) return false;

    if (room.mode === 'deputies_and_booty') {
      const target = unresolved.find((m) => !m.bag.deputyVotes[playerId]);
      if (!target) return false;
      const passOffer = room.bribeOffers.find(
        (o) =>
          o.targetMerchantId === target.id &&
          o.intent === 'PASS' &&
          (o.targetSheriff === 'ALL' || o.targetSheriff === playerId),
      );
      if (passOffer && passOffer.gold >= 5) {
        castDeputyVote(room, playerId, target.id, 'PASS', passOffer.id, null, opts);
      } else {
        const wantInspect = target.bag.cards.length >= 4 ? Math.random() < 0.65 : Math.random() < 0.35;
        castDeputyVote(room, playerId, target.id, wantInspect ? 'INSPECT' : 'PASS', null, null, opts);
      }
      return true;
    } else {
      const target = unresolved[0];
      const passOffer = room.bribeOffers.find((o) => o.targetMerchantId === target.id && o.intent === 'PASS');
      if (passOffer && passOffer.gold >= 5) {
        resolveBagPass(room, playerId, target.id, passOffer.id);
      } else if (target.bag.cards.length >= 4 && Math.random() < 0.6) {
        resolveBagInspect(room, playerId, target.id, null, null, opts);
      } else if (Math.random() < 0.35) {
        resolveBagInspect(room, playerId, target.id, null, null, opts);
      } else {
        resolveBagPass(room, playerId, target.id, passOffer ? passOffer.id : null);
      }
      return true;
    }
  }

  return false;
}

module.exports = {
  pickMinimalDebtCards,
  runSingleActionForPlayer,
};
