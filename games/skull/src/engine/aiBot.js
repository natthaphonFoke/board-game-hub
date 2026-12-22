/**
 * Smart AI Bot for Skull Board Game
 *
 * Uses personality traits ('cautious', 'balanced', 'bold') + game state awareness:
 * - Tracks whether its own Skull is on the table (never overbids if its own Skull is in its stack unless bluffing!)
 * - Evaluates total discs on table, remaining opponents, and opponent point threats (1-point players!)
 * - Reveals safest stacks first (avoids players who played suspiciously early or stopped bidding early)
 */

import {
  DISC_TYPES,
  PHASES,
  getActivePlayers,
  getLegalActions,
  getPlayer,
  getTotalDiscsOnTable,
  getUnflippedCount,
} from './skullEngine.js';

function ownStackHasSkull(player) {
  return player.stack.some((d) => d.type === DISC_TYPES.SKULL && !d.revealed);
}

function ownSkullDepthFromTop(player) {
  const unflipped = player.stack.filter((d) => !d.revealed);
  for (let i = unflipped.length - 1; i >= 0; i -= 1) {
    if (unflipped[i].type === DISC_TYPES.SKULL) {
      return unflipped.length - 1 - i; // 0 = top disc, 1 = 2nd from top...
    }
  }
  return -1; // no skull in own stack
}

/**
 * Decides the next action for the AI bot currently acting in `state`.
 * Returns an action descriptor object:
 * - { action: 'placeDisc', discIndex }
 * - { action: 'placeBid', bidAmount }
 * - { action: 'passBid' }
 * - { action: 'revealDisc', targetPlayerId }
 * - { action: 'discardOwnDisc', discIndex }
 * - { action: 'discardOpponentDisc', hiddenSlotIndex }
 * - { action: 'chooseNextStarter', chosenStarterId }
 */
export function chooseBotAction(state, rng = Math.random) {
  const legal = getLegalActions(state);
  const bot = getPlayer(state, legal.actorId);
  const personality = bot?.personality || 'balanced';

  const aggression = personality === 'bold' ? 0.22 : personality === 'cautious' ? -0.15 : 0.05;

  switch (state.phase) {
    case PHASES.INITIAL_PLACE: {
      const skullIdx = bot.hand.findIndex((d) => d.type === DISC_TYPES.SKULL);
      const flowerIdx = bot.hand.findIndex((d) => d.type === DISC_TYPES.FLOWER);

      if (skullIdx === -1) return { action: 'placeDisc', discIndex: 0 };
      if (flowerIdx === -1) return { action: 'placeDisc', discIndex: 0 };

      // Bluff with skull more often if someone has 1 point or bot is bold
      const someoneAtMatchPoint = getActivePlayers(state).some(
        (p) => p.id !== bot.id && p.points === 1,
      );
      const skullChance = Math.min(0.65, 0.25 + aggression + (someoneAtMatchPoint ? 0.15 : 0));
      return {
        action: 'placeDisc',
        discIndex: rng() < skullChance ? skullIdx : flowerIdx,
      };
    }

    case PHASES.PLAY_OR_BID: {
      const totalOnTable = getTotalDiscsOnTable(state);
      const hasOwnSkullDown = ownStackHasSkull(bot);
      const skullDepth = ownSkullDepthFromTop(bot);

      if (legal.mustBid) {
        // Must bid! If own skull is on top, bid 1 to bait someone to overbid!
        const safeOwn = hasOwnSkullDown ? skullDepth : bot.stack.length;
        const bid = Math.max(1, Math.min(totalOnTable, safeOwn || 1));
        return { action: 'placeBid', bidAmount: bid };
      }

      // Decide whether to place another disc or open bidding
      const activeCount = getActivePlayers(state).length;
      const shouldBidChance =
        (hasOwnSkullDown ? 0.18 : 0.42) +
        (totalOnTable >= activeCount + 2 ? 0.28 : 0) +
        (bot.hand.length === 1 ? 0.2 : 0) +
        aggression;

      if (rng() < shouldBidChance) {
        // Choose an opening bid
        let desiredBid;
        if (hasOwnSkullDown) {
          // Bait bid! Never bid more than safe discs on top of own skull unless bluffing low
          desiredBid = Math.max(1, Math.min(skullDepth > 0 ? skullDepth : 1, totalOnTable));
        } else {
          const safeEstimate = Math.max(
            bot.stack.length,
            Math.floor(totalOnTable * (0.45 + aggression * 0.5)),
          );
          desiredBid = Math.max(1, Math.min(totalOnTable, safeEstimate));
        }
        return { action: 'placeBid', bidAmount: desiredBid };
      }

      // Otherwise place a disc
      const skullIdx = bot.hand.findIndex((d) => d.type === DISC_TYPES.SKULL);
      const flowerIdx = bot.hand.findIndex((d) => d.type === DISC_TYPES.FLOWER);
      if (skullIdx === -1) return { action: 'placeDisc', discIndex: flowerIdx };
      if (flowerIdx === -1) return { action: 'placeDisc', discIndex: skullIdx };

      const playSkullChance = 0.22 + aggression;
      return {
        action: 'placeDisc',
        discIndex: rng() < playSkullChance ? skullIdx : flowerIdx,
      };
    }

    case PHASES.BIDDING: {
      const totalOnTable = getTotalDiscsOnTable(state);
      const hasOwnSkullDown = ownStackHasSkull(bot);
      const skullDepth = ownSkullDepthFromTop(bot);

      // If our own skull is buried in our stack and next bid would force us to hit it, pass!
      const nextBid = state.currentBid + 1;
      if (!legal.canRaise) {
        return { action: 'passBid' };
      }
      if (hasOwnSkullDown && nextBid > skullDepth) {
        // Rare bluff raise only if total discs is much higher and bot is bold
        if (personality === 'bold' && nextBid <= totalOnTable - 2 && rng() < 0.15) {
          return { action: 'placeBid', bidAmount: nextBid };
        }
        return { action: 'passBid' };
      }

      // Estimate how many flowers are likely on the table
      const activeCount = getActivePlayers(state).length;
      const estimatedFlowers = Math.max(
        bot.stack.length,
        totalOnTable - Math.floor(activeCount * 0.48),
      );
      const maxComfortableBid = Math.min(
        totalOnTable,
        Math.round(estimatedFlowers + aggression * 2),
      );

      // If highest bidder is at 1 point (about to win the game!), be much braver to contest
      const leader = getPlayer(state, state.highestBidderId);
      const desperateBonus = leader && leader.points === 1 ? 1 : 0;

      if (nextBid <= maxComfortableBid + desperateBonus) {
        const jump =
          nextBid + 1 <= maxComfortableBid && rng() < 0.25 ? nextBid + 1 : nextBid;
        return { action: 'placeBid', bidAmount: Math.min(totalOnTable, jump) };
      }

      return { action: 'passBid' };
    }

    case PHASES.REVEALING: {
      if (legal.mustRevealOwnFirst) {
        return { action: 'revealDisc', targetPlayerId: bot.id };
      }

      // Pick opponent stack to flip: prefer opponents with taller stacks (often flowers stacked on top)
      // or those who bid aggressively rather than passing immediately.
      const candidates = legal.validTargetIds.map((id) => {
        const p = getPlayer(state, id);
        const unflipped = getUnflippedCount(p);
        // Slightly prefer taller stacks & players with fewer total discs (less chance of holding skull? actually random)
        const score = unflipped * 1.2 + (p.passedBidding ? 0 : 0.4) + rng() * 1.5;
        return { id, score };
      });
      candidates.sort((a, b) => b.score - a.score);
      return { action: 'revealDisc', targetPlayerId: candidates[0].id };
    }

    case PHASES.DISCARD_OWN: {
      // Keep the Skull if we still have Flowers (losing a flower is usually better than losing your only bluffing weapon!)
      const flowerIdx = bot.hand.findIndex((d) => d.type === DISC_TYPES.FLOWER);
      return {
        action: 'discardOwnDisc',
        discIndex: flowerIdx !== -1 ? flowerIdx : 0,
      };
    }

    case PHASES.DISCARD_OPPONENT: {
      const slot = Math.floor(rng() * legal.selectableIndices.length);
      return { action: 'discardOpponentDisc', hiddenSlotIndex: slot };
    }

    case PHASES.CHOOSE_NEXT_STARTER: {
      // Pick active player with lowest points
      const active = legal.validStarterIds
        .map((id) => getPlayer(state, id))
        .sort((a, b) => a.points - b.points);
      return { action: 'chooseNextStarter', chosenStarterId: active[0].id };
    }

    default:
      return null;
  }
}
