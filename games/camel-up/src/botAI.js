'use strict';

const {
  SPECTATOR_SIDES,
  FINISH_PILES,
  PHASES,
} = require('./gameData');

const {
  getRacingRanking,
  getValidSpectatorSpaces,
  getPartnerTicketOptions,
  actionTakeBettingTicket,
  actionPlaceSpectatorTile,
  actionRollPyramid,
  actionPlaceFinishBet,
  actionEnterPartnership,
  submitPartnershipPick,
} = require('./gameEngine');

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Executes 1 valid turn action for a bot player (or 1 partnership pick).
 * Returns { acted: boolean, type?: string }.
 */
function runBotStep(state, botId) {
  const bot = state.players.find((p) => p.id === botId);
  if (!bot || !bot.isBot) return { acted: false };

  if (state.phase === PHASES.PARTNERSHIP_PICK) {
    if (!bot.partnerId || bot.partnershipPickDone) return { acted: false };
    const options = getPartnerTicketOptions(state, botId);
    const positive = options.filter((o) => o.delta > 0).sort((a, b) => b.delta - a.delta);
    const choice = positive.length > 0 ? positive[0] : null;
    submitPartnershipPick(state, botId, choice);
    return { acted: true, type: 'PARTNERSHIP_PICK' };
  }

  if (state.phase !== PHASES.PLAYING) return { acted: false };
  const current = state.players[state.currentTurnIndex];
  if (!current || current.id !== botId) return { acted: false };

  const ranking = getRacingRanking(state.track);
  const leader = ranking[0];
  const trailer = ranking[ranking.length - 1];
  const roll = Math.random();

  // 1) Partnership (6-8 players)
  if (state.partnershipEnabled && bot.partnershipStatus === 'AVAILABLE' && roll < 0.16) {
    const candidates = state.players.filter(
      (p) => p.id !== botId && p.partnershipStatus === 'AVAILABLE'
    );
    if (candidates.length > 0) {
      const target = pickRandom(candidates);
      actionEnterPartnership(state, botId, target.id);
      return { acted: true, type: 'ENTER_PARTNERSHIP' };
    }
  }

  // 2) Late-race Finish Bet
  if (bot.finishHand.length > 0 && leader.space >= 10 && roll < 0.34) {
    if (bot.finishHand.includes(leader.camelId) && Math.random() < 0.65) {
      actionPlaceFinishBet(state, botId, leader.camelId, FINISH_PILES.OVERALL_WINNER);
      return { acted: true, type: 'PLACE_FINISH_BET' };
    }
    if (bot.finishHand.includes(trailer.camelId)) {
      actionPlaceFinishBet(state, botId, trailer.camelId, FINISH_PILES.OVERALL_LOSER);
      return { acted: true, type: 'PLACE_FINISH_BET' };
    }
  }

  // 3) Take high-value Leg Betting Ticket on leader or 2nd place
  const leaderStack = state.bettingTickets[leader.camelId] || [];
  const secondStack = state.bettingTickets[ranking[1].camelId] || [];
  if (leaderStack.length > 0 && (leaderStack[0] >= 3 || state.pyramidTicketsRemaining <= 2) && roll < 0.62) {
    actionTakeBettingTicket(state, botId, leader.camelId);
    return { acted: true, type: 'TAKE_BETTING_TICKET' };
  }
  if (secondStack.length > 0 && secondStack[0] >= 5 && roll < 0.50) {
    actionTakeBettingTicket(state, botId, ranking[1].camelId);
    return { acted: true, type: 'TAKE_BETTING_TICKET' };
  }

  // 4) Place Spectator Tile ahead of active pack
  if (bot.spectatorTileSpace === null && roll < 0.78) {
    const side = Math.random() < 0.55 ? SPECTATOR_SIDES.CHEERING : SPECTATOR_SIDES.BOOING;
    const validSpaces = getValidSpectatorSpaces(state, botId, side);
    if (validSpaces.length > 0) {
      const preferred = validSpaces.filter(
        (s) => s >= leader.space + 1 && s <= Math.min(16, leader.space + 3)
      );
      const chosen = preferred.length > 0 ? pickRandom(preferred) : pickRandom(validSpaces);
      actionPlaceSpectatorTile(state, botId, chosen, side);
      return { acted: true, type: 'PLACE_SPECTATOR_TILE' };
    }
  }

  // 5) Default: Roll Pyramid (keeps pace snappy and guaranteed valid!)
  actionRollPyramid(state, botId);
  return { acted: true, type: 'ROLL_PYRAMID' };
}

module.exports = {
  runBotStep,
};
