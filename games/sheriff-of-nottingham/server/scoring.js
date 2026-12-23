'use strict';

const fs = require('fs');
const path = require('path');

const DATA_PATH = path.join(__dirname, '..', 'data', 'sheriff_2nd_ed_data.json');
const MASTER_DATA = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));

const LEGAL_BY_ID = new Map(MASTER_DATA.cards.legal.map((c) => [c.id, c]));

/**
 * Compute official Sheriff of Nottingham (2nd Edition) end-game scores,
 * King & Queen bonuses (with Royal Goods multipliers), and 3-tier tie-breakers.
 */
function calculateFinalScores(state) {
  const playerCount = String(state.players.length);
  const config = MASTER_DATA.gameRules.playerConfigs[playerCount] || MASTER_DATA.gameRules.playerConfigs['4'];
  const activeLegalGoods = config.activeLegalGoods;
  const minQualify = MASTER_DATA.scoring.kingQueenRules.minimumCountToQualify || 1;

  // Build per-player base stats and effective legal counts (including Royal multipliers)
  const breakdowns = new Map();
  for (const p of state.players) {
    const legalCards = p.stand.legal || [];
    const contrabandCards = p.stand.contraband || [];
    const blackMarketCards = p.stand.blackMarket || [];

    const effectiveCounts = {};
    for (const gid of activeLegalGoods) effectiveCounts[gid] = 0;

    let legalValue = 0;
    for (const c of legalCards) {
      legalValue += c.value;
      if (effectiveCounts[c.id] !== undefined) {
        effectiveCounts[c.id] += 1;
      }
    }

    let contrabandValue = 0;
    let royalValue = 0;
    for (const c of contrabandCards) {
      if (c.isRoyal) {
        royalValue += c.value;
        if (c.legalEquivalentType && effectiveCounts[c.legalEquivalentType] !== undefined) {
          effectiveCounts[c.legalEquivalentType] += c.legalEquivalentCount || 1;
        }
      } else {
        contrabandValue += c.value;
      }
    }

    let blackMarketValue = 0;
    for (const c of blackMarketCards) {
      blackMarketValue += c.value;
    }

    breakdowns.set(p.id, {
      playerId: p.id,
      name: p.name,
      color: p.color,
      gold: p.gold,
      legalValue,
      contrabandValue,
      royalValue,
      blackMarketValue,
      legalGoodsCardCount: legalCards.length,
      contrabandGoodsCardCount: contrabandCards.length, // Includes Royal, excludes Black Market
      blackMarketCardCount: blackMarketCards.length,
      effectiveLegalCounts: effectiveCounts,
      bonusesByGood: {},
      totalBonus: 0,
      totalScore: 0,
      rank: 1,
      isWinner: false,
      stand: {
        legal: legalCards,
        contraband: contrabandCards,
        blackMarket: blackMarketCards,
      },
    });
  }

  // Compute King & Queen awards for each active legal good
  const kingQueenAwards = {};
  for (const goodId of activeLegalGoods) {
    const goodDef = LEGAL_BY_ID.get(goodId);
    const qualified = state.players
      .map((p) => ({
        playerId: p.id,
        name: p.name,
        color: p.color,
        count: breakdowns.get(p.id).effectiveLegalCounts[goodId] || 0,
      }))
      .filter((entry) => entry.count >= minQualify)
      .sort((a, b) => b.count - a.count);

    const award = {
      goodId,
      name: goodDef.name,
      nameTh: goodDef.nameTh,
      kingBonusPool: goodDef.kingBonus,
      queenBonusPool: goodDef.queenBonus,
      kings: [],
      queens: [],
      kingPayout: 0,
      queenPayout: 0,
      queenCancelled: false,
    };

    if (qualified.length > 0) {
      const topCount = qualified[0].count;
      const kings = qualified.filter((e) => e.count === topCount);

      if (kings.length > 1) {
        // Tie for 1st: split (kingBonus + queenBonus) floored; Queen cancelled
        const payout = Math.floor((goodDef.kingBonus + goodDef.queenBonus) / kings.length);
        award.kings = kings;
        award.kingPayout = payout;
        award.queenCancelled = true;
        for (const k of kings) {
          const b = breakdowns.get(k.playerId);
          b.bonusesByGood[goodId] = { title: 'KING_TIE', amount: payout, count: k.count };
          b.totalBonus += payout;
        }
      } else {
        // Sole King
        award.kings = kings;
        award.kingPayout = goodDef.kingBonus;
        const kb = breakdowns.get(kings[0].playerId);
        kb.bonusesByGood[goodId] = { title: 'KING', amount: goodDef.kingBonus, count: kings[0].count };
        kb.totalBonus += goodDef.kingBonus;

        // Remaining qualified players compete for Queen
        const remaining = qualified.filter((e) => e.count < topCount);
        if (remaining.length > 0) {
          const secondCount = remaining[0].count;
          const queens = remaining.filter((e) => e.count === secondCount);
          const qPayout = Math.floor(goodDef.queenBonus / queens.length);
          award.queens = queens;
          award.queenPayout = qPayout;
          for (const q of queens) {
            const qb = breakdowns.get(q.playerId);
            qb.bonusesByGood[goodId] = {
              title: queens.length > 1 ? 'QUEEN_TIE' : 'QUEEN',
              amount: qPayout,
              count: q.count,
            };
            qb.totalBonus += qPayout;
          }
        }
      }
    }

    kingQueenAwards[goodId] = award;
  }

  // Finalize totals and sort with official 3-level tie-breakers
  const standings = Array.from(breakdowns.values()).map((b) => {
    b.totalScore = b.gold + b.legalValue + b.contrabandValue + b.royalValue + b.blackMarketValue + b.totalBonus;
    return b;
  });

  standings.sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (b.legalGoodsCardCount !== a.legalGoodsCardCount) return b.legalGoodsCardCount - a.legalGoodsCardCount;
    if (b.contrabandGoodsCardCount !== a.contrabandGoodsCardCount) {
      return b.contrabandGoodsCardCount - a.contrabandGoodsCardCount;
    }
    return 0;
  });

  // Assign ranks & detect shared victories
  const isTied = (a, b) =>
    a.totalScore === b.totalScore &&
    a.legalGoodsCardCount === b.legalGoodsCardCount &&
    a.contrabandGoodsCardCount === b.contrabandGoodsCardCount;

  for (let i = 0; i < standings.length; i++) {
    if (i === 0) {
      standings[i].rank = 1;
    } else if (isTied(standings[i], standings[i - 1])) {
      standings[i].rank = standings[i - 1].rank;
    } else {
      standings[i].rank = i + 1;
    }
    standings[i].isWinner = standings[i].rank === 1;
  }

  const winners = standings.filter((s) => s.isWinner);

  return {
    standings,
    winners,
    isSharedVictory: winners.length > 1,
    kingQueenAwards,
  };
}

module.exports = {
  MASTER_DATA,
  calculateFinalScores,
};
