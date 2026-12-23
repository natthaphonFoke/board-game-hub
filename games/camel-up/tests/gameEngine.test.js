'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const gameData = require('../src/gameData');
const engine = require('../src/gameEngine');
const { runBotStep } = require('../src/botAI');

function makePlayers(count) {
  return gameData.CHARACTERS.slice(0, count).map((ch, idx) => ({
    id: `p${idx + 1}`,
    name: `ผู้เล่น ${idx + 1}`,
    characterId: ch.id,
  }));
}

function makeSeededRng(values) {
  let i = 0;
  return () => {
    const v = values[i % values.length];
    i += 1;
    return v;
  };
}

function setTrack(state, trackObj) {
  state.track = {};
  for (const [k, v] of Object.entries(trackObj)) {
    state.track[Number(k)] = [...v];
  }
}

// 1) Exact component counts & numbers 100%
test('1. Exact component counts & configuration match Camel Up 2nd Edition 100%', () => {
  const c = gameData.COMPONENT_COUNTS;
  assert.equal(c.totalCards, 68, 'Total cards = 40 finish + 20 betting + 8 partnership = 68');
  assert.equal(c.bettingTickets, 20);
  assert.equal(c.finishCards, 40);
  assert.equal(c.partnershipCards, 8);
  assert.equal(c.spectatorTiles, 8);
  assert.equal(c.pyramidTickets, 5);
  assert.equal(c.racingDice, 5);
  assert.equal(c.greyDice, 1);
  assert.equal(c.totalDice, 6);
  assert.equal(c.diceTents, 5);
  assert.equal(c.racingCamels, 5);
  assert.equal(c.crazyCamels, 2);
  assert.equal(c.coin1, 50);
  assert.equal(c.coin5, 30);
  assert.equal(c.totalCoins, 80);
  assert.equal(c.totalBankValue, 200);
  assert.equal(gameData.BANK_COINS.unlimitedBankExchangeFallback, true);
  assert.deepEqual([...gameData.BETTING_TICKET_VALUES], [5, 3, 2, 2]);
  assert.deepEqual([...gameData.RACING_DIE_FACES], [1, 1, 2, 2, 3, 3]);
  assert.equal(gameData.GREY_DIE_FACES.length, 6);
});

// 2) Setup for 3, 5, 6, 8 players
test('2. Setup 3, 5, 6, 8 players: 3 EP start, partnership gate at 6+, racing 1-3, crazy 14-16 stack black on white', () => {
  for (const count of [3, 5, 6, 8]) {
    // Use rng = 0.0 so all racing land on 1, and both white & black roll steps=1 -> space 16
    const state = engine.createGameState(makePlayers(count), {}, () => 0.0);
    assert.equal(state.players.length, count);
    assert.equal(state.partnershipEnabled, count >= 6);
    for (const p of state.players) {
      assert.equal(p.coins, 3);
      assert.equal(p.finishHand.length, 5);
      assert.equal(p.partnershipStatus, count >= 6 ? 'AVAILABLE' : 'DISABLED');
    }
    for (const cid of gameData.RACING_CAMEL_IDS) {
      const pos = engine.findCamelPosition(state.track, cid);
      assert.ok(pos.space >= 1 && pos.space <= 3, `Racing camel ${cid} starts on 1-3`);
    }
    const whitePos = engine.findCamelPosition(state.track, 'white');
    const blackPos = engine.findCamelPosition(state.track, 'black');
    assert.ok(whitePos.space >= 14 && whitePos.space <= 16);
    assert.ok(blackPos.space >= 14 && blackPos.space <= 16);
    assert.equal(whitePos.space, 16);
    assert.equal(blackPos.space, 16);
    assert.ok(blackPos.stackIndex > whitePos.stackIndex, 'Black stacks ON TOP of white when tied');
    assert.equal(state.pyramidDice.length, 6);
    assert.equal(state.pyramidTicketsRemaining, 5);
  }
});

// 3) Stack & Unit Carry
test('3. Stack & Unit Carry: moving middle camel carries upper camels and leaves lower camels behind', () => {
  const state = engine.createGameState(makePlayers(3), { startingPlayerMode: 'host_pick', startingPlayerId: 'p1' });
  setTrack(state, {
    2: ['blue', 'yellow', 'green', 'red'],
    5: ['purple'],
    15: ['white'],
    16: ['black'],
  });

  const move = engine.moveCamelUnit(state, 'yellow', 3);
  assert.deepEqual(move.unit, ['yellow', 'green', 'red']);
  assert.deepEqual(state.track[2], ['blue']);
  assert.deepEqual(state.track[5], ['purple', 'yellow', 'green', 'red']);
});

// 4) Cheering (+1 top) vs Booing (-1 bottom) + owner receives +1 EP immediately + tile persists
test('4. Cheering (+1 lands on TOP) vs Booing (-1 lands on BOTTOM), owner gains +1 EP immediately and tile stays', () => {
  const state = engine.createGameState(makePlayers(3), { startingPlayerMode: 'host_pick', startingPlayerId: 'p1' });
  setTrack(state, {
    2: ['blue', 'yellow'],
    5: ['green'],
    7: ['red'],
    8: ['purple'],
    15: ['white'],
    16: ['black'],
  });

  // p1 places Cheering at 4, p2 places Booing at 6
  engine.actionPlaceSpectatorTile(state, 'p1', 4, 'CHEERING');
  engine.actionPlaceSpectatorTile(state, 'p2', 6, 'BOOING');

  const p1Before = state.players[0].coins;
  // Move blue+yellow +2 -> lands on 4 (Cheering +1) -> goes to 5 ON TOP of green
  const cheerMove = engine.moveCamelUnit(state, 'blue', 2);
  assert.equal(cheerMove.finalSpace, 5);
  assert.equal(cheerMove.placement, 'TOP');
  assert.deepEqual(state.track[5], ['green', 'blue', 'yellow']);
  assert.equal(state.players[0].coins, p1Before + 1);
  assert.ok(state.spectatorTiles[4], 'Cheering tile remains on board after triggering');

  const p2Before = state.players[1].coins;
  // Move green+blue+yellow +1 -> lands on 6 (Booing -1) -> goes back to 5 (now empty), test landing on occupied space:
  // Put red at 5 first so we verify BOTTOM insertion!
  setTrack(state, {
    4: ['blue', 'yellow'],
    5: ['red'],
    8: ['green', 'purple'],
    15: ['white'],
    16: ['black'],
  });
  const booMove = engine.moveCamelUnit(state, 'blue', 2); // 4 -> 6 (Booing) -> 5 UNDER red
  assert.equal(booMove.finalSpace, 5);
  assert.equal(booMove.placement, 'BOTTOM');
  assert.deepEqual(state.track[5], ['blue', 'yellow', 'red']);
  assert.equal(state.players[1].coins, p2Before + 1);
  assert.ok(state.spectatorTiles[6], 'Booing tile remains on board after triggering');
});

// 5) Spectator Tile Validation (all 4 rules + move/flip own tile)
test('5. Spectator Tile Validation enforces all 4 rules and allows moving/flipping own tile', () => {
  const state = engine.createGameState(makePlayers(3), { startingPlayerMode: 'host_pick', startingPlayerId: 'p1' });
  setTrack(state, {
    1: ['blue'],
    2: ['yellow'],
    3: ['green', 'red', 'purple'],
    15: ['white'],
    16: ['black'],
  });

  // Rule 1: cannot place on space 1
  assert.throws(() => engine.actionPlaceSpectatorTile(state, 'p1', 1, 'CHEERING'), { code: 'INVALID_SPACE' });
  // Rule 2: cannot place on space with camel
  assert.throws(() => engine.actionPlaceSpectatorTile(state, 'p1', 2, 'CHEERING'), { code: 'SPACE_HAS_CAMEL' });
  assert.throws(() => engine.actionPlaceSpectatorTile(state, 'p1', 15, 'CHEERING'), { code: 'SPACE_HAS_CAMEL' });

  // Valid placement by p1 on space 6
  engine.actionPlaceSpectatorTile(state, 'p1', 6, 'CHEERING');

  // Rule 3: p2 cannot place on same space 6
  assert.throws(() => engine.actionPlaceSpectatorTile(state, 'p2', 6, 'BOOING'), { code: 'SPACE_HAS_TILE' });
  // Rule 4: p2 cannot place adjacent to p1 (5 or 7)
  assert.throws(() => engine.actionPlaceSpectatorTile(state, 'p2', 5, 'BOOING'), { code: 'ADJACENT_TO_OTHER_TILE' });
  assert.throws(() => engine.actionPlaceSpectatorTile(state, 'p2', 7, 'BOOING'), { code: 'ADJACENT_TO_OTHER_TILE' });

  // Valid placement by p2 on space 10
  engine.actionPlaceSpectatorTile(state, 'p2', 10, 'BOOING');
  // p3 takes ticket so turn returns to p1
  engine.actionTakeBettingTicket(state, 'p3', 'blue');

  // p1 cannot re-place on same space 6 with same side CHEERING
  assert.throws(() => engine.actionPlaceSpectatorTile(state, 'p1', 6, 'CHEERING'), { code: 'SAME_SPACE_AND_SIDE' });
  // p1 CAN flip on space 6 to BOOING
  engine.actionPlaceSpectatorTile(state, 'p1', 6, 'BOOING');
  assert.equal(state.spectatorTiles[6].side, 'BOOING');

  // Advance back to p1
  engine.actionTakeBettingTicket(state, 'p2', 'blue');
  engine.actionTakeBettingTicket(state, 'p3', 'blue');

  // p1 CAN move their OWN tile from 6 to adjacent 7 (own old space does not block!)
  engine.actionPlaceSpectatorTile(state, 'p1', 7, 'CHEERING');
  assert.equal(state.spectatorTiles[6], undefined);
  assert.equal(state.spectatorTiles[7].playerId, 'p1');
});

// 6) Crazy Camel normal CCW movement
test('6. Crazy Camel moves normally CCW according to rolled grey die color', () => {
  const state = engine.createGameState(makePlayers(3), { startingPlayerMode: 'host_pick', startingPlayerId: 'p1' });
  setTrack(state, {
    1: ['blue', 'yellow', 'green', 'red', 'purple'],
    14: ['white'],
    16: ['black'],
  });

  engine.actionRollPyramid(state, 'p1', Math.random, { dieId: 'grey', rolledColor: 'white', steps: 2 });
  assert.equal(engine.findCamelPosition(state.track, 'white').space, 12);
  assert.equal(engine.findCamelPosition(state.track, 'black').space, 16);
});

// 7) Crazy Camel Exception 1: directly stacked -> top crazy camel moves regardless of rolled color
test('7. Crazy Camel Exception 1: directly stacked crazy camels always move the top one', () => {
  const state = engine.createGameState(makePlayers(3), { startingPlayerMode: 'host_pick', startingPlayerId: 'p1' });
  setTrack(state, {
    2: ['blue', 'yellow', 'green', 'red', 'purple'],
    15: ['white', 'black'], // black directly on top of white
  });

  // Grey die rolls WHITE, but black is directly on top -> black MUST move!
  const res = engine.actionRollPyramid(state, 'p1', Math.random, { dieId: 'grey', rolledColor: 'white', steps: 3 });
  assert.equal(res.action.die.actualCamelId, 'black');
  assert.equal(res.action.die.crazyRuleApplied, 'DIRECT_STACK_TOP');
  assert.equal(engine.findCamelPosition(state.track, 'black').space, 12);
  assert.equal(engine.findCamelPosition(state.track, 'white').space, 15);
});

// 8) Crazy Camel Exception 2: strictly one crazy camel carries racing camel -> moves that one
test('8. Crazy Camel Exception 2: only one crazy camel carrying a racing camel must move', () => {
  const state = engine.createGameState(makePlayers(3), { startingPlayerMode: 'host_pick', startingPlayerId: 'p1' });
  setTrack(state, {
    2: ['blue', 'yellow', 'green', 'purple'],
    10: ['white', 'red'],
    16: ['black'],
  });

  // Grey die rolls BLACK, but only white carries a racing camel -> white MUST move (carrying red)
  const res = engine.actionRollPyramid(state, 'p1', Math.random, { dieId: 'grey', rolledColor: 'black', steps: 2 });
  assert.equal(res.action.die.actualCamelId, 'white');
  assert.equal(res.action.die.crazyRuleApplied, 'ONLY_CARRIER');
  assert.deepEqual(state.track[8], ['white', 'red']);
  assert.equal(engine.findCamelPosition(state.track, 'black').space, 16);
});

// 9) Crazy Camel Sandwiched Edge Case: [black, red, white] rolls white -> MUST move black carrying red & white
test('9. Crazy Camel Sandwiched Edge Case: [black, red, white] with grey die white -> moves black carrying red and white', () => {
  const state = engine.createGameState(makePlayers(3), { startingPlayerMode: 'host_pick', startingPlayerId: 'p1' });
  setTrack(state, {
    2: ['blue', 'yellow', 'green', 'purple'],
    12: ['black', 'red', 'white'],
  });

  const res = engine.actionRollPyramid(state, 'p1', Math.random, { dieId: 'grey', rolledColor: 'white', steps: 2 });
  assert.equal(res.action.die.actualCamelId, 'black');
  assert.equal(res.action.die.crazyRuleApplied, 'ONLY_CARRIER');
  assert.deepEqual(state.track[10], ['black', 'red', 'white']);
});

// 10) Crazy Camel lands on Spectator Tile (Cheering -> CCW top, Booing -> CW bottom)
test('10. Crazy Camel on Spectator Tile: Cheering pushes CCW to TOP, Booing pushes CW to BOTTOM', () => {
  const state = engine.createGameState(makePlayers(3), { startingPlayerMode: 'host_pick', startingPlayerId: 'p1' });
  setTrack(state, {
    1: ['blue', 'yellow', 'green'],
    9: ['red'],
    13: ['purple'],
    12: ['white'],
    16: ['black'],
  });

  // Place Cheering at 10, Booing at 12? No, 12 has white. Put Cheering at 10, Booing at 14.
  engine.actionPlaceSpectatorTile(state, 'p1', 10, 'CHEERING');
  engine.actionPlaceSpectatorTile(state, 'p2', 14, 'BOOING');

  // White moves 2 CCW: 12 -> 10 (Cheering) -> 9 (CCW forward) ON TOP of red
  const cheerMove = engine.moveCamelUnit(state, 'white', 2);
  assert.equal(cheerMove.finalSpace, 9);
  assert.equal(cheerMove.placement, 'TOP');
  assert.deepEqual(state.track[9], ['red', 'white']);

  // Black moves 2 CCW: 16 -> 14 (Booing) -> 15? Wait: CW is +1, so 14 + 1 = 15! Let's put purple at 15 to test BOTTOM!
  setTrack(state, {
    1: ['blue', 'yellow', 'green'],
    9: ['red', 'white'],
    15: ['purple'],
    16: ['black'],
  });
  const booMove = engine.moveCamelUnit(state, 'black', 2); // 16 -> 14 (Booing) -> 15 (CW backward) UNDER purple
  assert.equal(booMove.finalSpace, 15);
  assert.equal(booMove.placement, 'BOTTOM');
  assert.deepEqual(state.track[15], ['black', 'purple']);
});

// 11) Ranking never counts crazy camels
test('11. Ranking ignores Crazy Camels even when ahead or on top', () => {
  const state = engine.createGameState(makePlayers(3));
  setTrack(state, {
    16: ['white'],
    15: ['black'],
    10: ['blue', 'yellow'],
    8: ['green'],
    5: ['red'],
    3: ['purple'],
  });
  const ranking = engine.getRacingRanking(state.track);
  assert.equal(ranking.length, 5);
  assert.deepEqual(
    ranking.map((r) => r.camelId),
    ['yellow', 'blue', 'green', 'red', 'purple']
  );
  assert.equal(ranking.some((r) => r.camelId === 'white' || r.camelId === 'black'), false);
});

// 12) Leg End on 5th Pyramid Ticket: 1 die remains, starter moves clockwise of 5th roller, camels & finish cards preserved
test('12. Leg ends on 5th Pyramid Ticket: 1 die stays, starter moves clockwise of 5th roller, camels & finish cards stay', () => {
  const state = engine.createGameState(makePlayers(3), { startingPlayerMode: 'host_pick', startingPlayerId: 'p1' });
  setTrack(state, {
    1: ['blue', 'yellow', 'green', 'red', 'purple'],
    15: ['white'],
    16: ['black'],
  });

  // p1 places a finish bet first so turn rotates cleanly
  engine.actionPlaceFinishBet(state, 'p1', 'blue', 'OVERALL_WINNER'); // p1 -> p2
  engine.actionRollPyramid(state, 'p2', Math.random, { dieId: 'blue', steps: 1 }); // 1st die (p2 -> p3)
  engine.actionRollPyramid(state, 'p3', Math.random, { dieId: 'yellow', steps: 1 }); // 2nd die (p3 -> p1)
  engine.actionRollPyramid(state, 'p1', Math.random, { dieId: 'green', steps: 1 }); // 3rd die (p1 -> p2)
  engine.actionRollPyramid(state, 'p2', Math.random, { dieId: 'red', steps: 1 }); // 4th die (p2 -> p3)

  // Before 5th die: 2 dice left in pyramid
  assert.equal(state.pyramidDice.length, 2);
  assert.equal(state.pyramidTicketsRemaining, 1);

  // p3 rolls 5th die -> leg ends! Next starter must be left (clockwise) of p3 -> p1 (index 0)
  engine.actionRollPyramid(state, 'p3', Math.random, { dieId: 'purple', steps: 1 });
  assert.equal(state.leg, 2);
  assert.equal(state.startingPlayerIndex, 0, 'Starter passed clockwise from p3 (idx 2) to p1 (idx 0)');
  assert.equal(state.currentTurnIndex, 0);
  assert.equal(state.pyramidDice.length, 6, 'All 6 dice returned to pyramid for Leg 2');
  assert.equal(state.diceTents.length, 0);
  assert.equal(state.pyramidTicketsRemaining, 5);
  assert.equal(state.finishPiles.OVERALL_WINNER.length, 1, 'Finish cards NOT reset between legs');
  assert.equal(engine.findCamelPosition(state.track, 'blue').space, 2, 'Camels stay in place for Leg 2');
});

// 13) Leg Scoring (1st = face 5/3/2, 2nd = +1, 3rd-5th = -1, Pyramid = +1)
test('13. Leg Scoring pays 1st face value (5/3/2), 2nd +1, 3rd-5th -1, and Pyramid +1 each', () => {
  const state = engine.createGameState(makePlayers(3), { startingPlayerMode: 'host_pick', startingPlayerId: 'p1' });
  setTrack(state, {
    10: ['blue'], // 1st
    8: ['yellow'], // 2nd
    6: ['green'], // 3rd
    4: ['red'], // 4th
    2: ['purple'], // 5th
    15: ['white'],
    16: ['black'],
  });

  // p1 takes blue(5) and yellow(5) -> 5 + 1 = +6
  // p2 takes blue(3) and green(5) -> 3 - 1 = +2
  // p3 takes blue(2), red(5), purple(5) -> 2 - 1 - 1 = 0, plus 2 pyramid tickets = +2
  state.players[0].bettingTickets = [
    { id: 't1', camelId: 'blue', value: 5 },
    { id: 't2', camelId: 'yellow', value: 5 },
  ];
  state.players[0].pyramidTickets = 1; // +1 -> total +7 -> 3+7 = 10

  state.players[1].bettingTickets = [
    { id: 't3', camelId: 'blue', value: 3 },
    { id: 't4', camelId: 'green', value: 5 },
  ];
  state.players[1].pyramidTickets = 0; // total +2 -> 3+2 = 5

  state.players[2].bettingTickets = [
    { id: 't5', camelId: 'blue', value: 2 },
    { id: 't6', camelId: 'red', value: 5 },
    { id: 't7', camelId: 'purple', value: 5 },
  ];
  state.players[2].pyramidTickets = 2; // total +2 -> 3+2 = 5

  engine.resolveLegScoring(state);
  assert.equal(state.players[0].coins, 10);
  assert.equal(state.players[1].coins, 5);
  assert.equal(state.players[2].coins, 5);
});

// 14) Partnership (6-8 players): copy partner ticket for free without partner losing anything, skip allowed, resets next leg
test('14. Partnership (6-8 players): copy partner ticket free, allow skip, reset to AVAILABLE next leg', () => {
  const state = engine.createGameState(makePlayers(6), { startingPlayerMode: 'host_pick', startingPlayerId: 'p1' });
  setTrack(state, {
    10: ['blue'],
    8: ['yellow'],
    6: ['green'],
    4: ['red'],
    2: ['purple'],
    15: ['white'],
    16: ['black'],
  });

  // p1 partners with p2 (cannot refuse)
  engine.actionEnterPartnership(state, 'p1', 'p2');
  assert.equal(state.players[0].partnerId, 'p2');
  assert.equal(state.players[1].partnerId, 'p1');
  assert.equal(state.players[0].partnershipStatus, 'PARTNERED');

  // p2 takes blue(5) betting ticket; p1 holds a losing purple(5) ticket
  engine.actionTakeBettingTicket(state, 'p2', 'blue'); // p2 -> p3
  state.players[0].bettingTickets.push({ id: 'bad1', camelId: 'purple', value: 5 });

  // Roll 5 dice with safe steps
  engine.actionRollPyramid(state, 'p3', Math.random, { dieId: 'purple', steps: 1 }); // p4
  engine.actionRollPyramid(state, 'p4', Math.random, { dieId: 'red', steps: 1 }); // p5
  engine.actionRollPyramid(state, 'p5', Math.random, { dieId: 'green', steps: 1 }); // p6
  engine.actionRollPyramid(state, 'p6', Math.random, { dieId: 'yellow', steps: 1 }); // p1
  engine.actionRollPyramid(state, 'p1', Math.random, { dieId: 'blue', steps: 1 }); // 5th die -> PARTNERSHIP_PICK

  assert.equal(state.phase, gameData.PHASES.PARTNERSHIP_PICK);

  // p1 copies p2's blue(5) ticket -> +5 free!
  const p1Opts = engine.getPartnerTicketOptions(state, 'p1');
  const blueOpt = p1Opts.find((o) => o.kind === 'BETTING' && o.camelId === 'blue');
  assert.ok(blueOpt);
  engine.submitPartnershipPick(state, 'p1', blueOpt);

  // p2 skips (p1's purple ticket is -1, p1's pyramid is +1 -> test explicit skip!)
  engine.submitPartnershipPick(state, 'p2', null);

  assert.equal(state.phase, gameData.PHASES.PLAYING);
  assert.equal(state.leg, 2);
  // p1: start 3 - 1 (purple) + 1 (pyramid) + 5 (partner copy) = 8
  assert.equal(state.players[0].coins, 8);
  // p2: start 3 + 5 (blue own ticket, untouched by p1 copying) = 8
  assert.equal(state.players[1].coins, 8);
  // Partnerships reset to AVAILABLE for leg 2
  assert.equal(state.players[0].partnershipStatus, 'AVAILABLE');
  assert.equal(state.players[0].partnerId, null);
  assert.equal(state.players[1].partnershipStatus, 'AVAILABLE');
});

// 15) Finish Cards FIFO with wrong cards interspersed: [W, R, W, R, R, R, R, R] -> [-1, +8, -1, +5, +3, +2, +1, +1]
test('15. Finish Cards FIFO payout table ignores wrong cards in tier progression', () => {
  const state = engine.createGameState(makePlayers(8));
  setTrack(state, {
    17: ['blue'], // Overall Winner
    10: ['yellow'],
    8: ['green'],
    6: ['red'],
    2: ['purple'], // Overall Loser
    15: ['white'],
    16: ['black'],
  });
  // Give everyone 10 coins so floor doesn't mask -1
  state.players.forEach((p) => { p.coins = 10; });

  state.finishPiles.OVERALL_WINNER = [
    { playerId: 'p1', camelId: 'red', placedAtSeq: 1 }, // Wrong -> -1
    { playerId: 'p2', camelId: 'blue', placedAtSeq: 2 }, // Correct #1 -> +8
    { playerId: 'p3', camelId: 'green', placedAtSeq: 3 }, // Wrong -> -1
    { playerId: 'p4', camelId: 'blue', placedAtSeq: 4 }, // Correct #2 -> +5
    { playerId: 'p5', camelId: 'blue', placedAtSeq: 5 }, // Correct #3 -> +3
    { playerId: 'p6', camelId: 'blue', placedAtSeq: 6 }, // Correct #4 -> +2
    { playerId: 'p7', camelId: 'blue', placedAtSeq: 7 }, // Correct #5 -> +1
    { playerId: 'p8', camelId: 'blue', placedAtSeq: 8 }, // Correct #6 -> +1
  ];

  const report = engine.resolveFinalScoring(state);
  assert.deepEqual(
    report.winnerReveals.map((r) => r.payout),
    [-1, 8, -1, 5, 3, 2, 1, 1]
  );
  assert.deepEqual(
    state.players.map((p) => p.coins),
    [9, 18, 9, 15, 13, 12, 11, 11]
  );
});

// 16) Coin Floor: coins can NEVER go below 0 EP
test('16. Coin Floor: player coins clamp at 0 EP during leg penalties and finish card penalties', () => {
  const state = engine.createGameState(makePlayers(3));
  setTrack(state, {
    17: ['blue'],
    10: ['yellow'],
    8: ['green'],
    6: ['red'],
    2: ['purple'],
    15: ['white'],
    16: ['black'],
  });
  state.players[0].coins = 1;
  state.players[0].bettingTickets = [
    { id: 'x1', camelId: 'purple', value: 5 }, // -1
    { id: 'x2', camelId: 'red', value: 5 }, // -1
    { id: 'x3', camelId: 'green', value: 5 }, // -1
  ];
  state.pendingGameOver = true;
  state.finishPiles.OVERALL_WINNER = [
    { playerId: 'p1', camelId: 'red', placedAtSeq: 1 }, // -1 while at 0 -> stays 0
    { playerId: 'p1', camelId: 'blue', placedAtSeq: 2 }, // +8 from 0 -> 8!
  ];

  engine.resolveLegScoring(state);
  assert.equal(state.lastLegReport.playerBreakdowns[0].coinsAfter, 0, 'Clamped at 0 after leg scoring');
  assert.equal(state.players[0].coins, 8, 'Wrong finish card at 0 stays 0, then +8 gives 8');
});

// 17) Game End triggers (die cross >=17, cheering at 16 -> 17, crazy backward cross <=0) + Final Leg before Finish + Shared Victory
test('17. Game End triggers (die >=17, cheering at 16, crazy <=0) run Final Leg before Finish Cards & support Shared Victory', () => {
  // 17a: Die crosses finish line (>=17) + Shared Victory
  const s1 = engine.createGameState(makePlayers(3), { startingPlayerMode: 'host_pick', startingPlayerId: 'p1' });
  setTrack(s1, {
    15: ['blue'],
    10: ['yellow'],
    8: ['green'],
    6: ['red'],
    2: ['purple'],
    14: ['white'],
    16: ['black'],
  });
  s1.players[0].coins = 10;
  s1.players[1].coins = 11; // p1 will get +1 pyramid ticket -> tie 11 vs 11!
  s1.players[2].coins = 5;
  engine.actionRollPyramid(s1, 'p1', Math.random, { dieId: 'blue', steps: 2 });
  assert.equal(s1.phase, gameData.PHASES.GAME_OVER);
  assert.ok(s1.lastLegReport && s1.lastLegReport.isFinalLeg, 'Final leg scored before game over');
  assert.equal(s1.finalReport.isSharedVictory, true);
  assert.equal(s1.winners.length, 2);

  // 17b: Cheering tile at space 16 pushes racing camel to 17 -> ends game
  const s2 = engine.createGameState(makePlayers(3), { startingPlayerMode: 'host_pick', startingPlayerId: 'p1' });
  setTrack(s2, {
    14: ['blue'],
    10: ['yellow'],
    8: ['green'],
    6: ['red'],
    2: ['purple'],
    12: ['white'],
    13: ['black'],
  });
  engine.actionPlaceSpectatorTile(s2, 'p1', 16, 'CHEERING');
  engine.actionRollPyramid(s2, 'p2', Math.random, { dieId: 'blue', steps: 2 }); // 14 -> 16 (Cheering) -> 17
  assert.equal(s2.phase, gameData.PHASES.GAME_OVER);
  assert.equal(s2.finalReport.overallWinner, 'blue');

  // 17c: Crazy camel carrying racing camel crosses space 1 backward (<= 0) -> ends game and carried camel is Overall Loser
  const s3 = engine.createGameState(makePlayers(3), { startingPlayerMode: 'host_pick', startingPlayerId: 'p1' });
  setTrack(s3, {
    10: ['blue'],
    8: ['yellow'],
    6: ['green'],
    4: ['red'],
    1: ['white', 'purple'], // white carries purple at space 1
    14: ['black'],
  });
  engine.actionRollPyramid(s3, 'p1', Math.random, { dieId: 'grey', rolledColor: 'white', steps: 2 }); // 1 -> -1
  assert.equal(s3.phase, gameData.PHASES.GAME_OVER);
  assert.equal(s3.finalReport.endReason, 'CRAZY_CROSSED_START');
  assert.equal(engine.findCamelPosition(s3.track, 'purple').space, -1);
  assert.equal(s3.finalReport.overallLoser, 'purple');
});

// 18) Hidden-Info Sanitizer: Player A NEVER sees other players' finishHand camelIds or finishPiles camelIds before GAME_OVER
test('18. Hidden-Info Sanitizer strips secret camelIds from other hands and finish piles until GAME_OVER', () => {
  const state = engine.createGameState(makePlayers(3), {
    startingPlayerMode: 'host_pick',
    startingPlayerId: 'p1',
    publicCoinTotals: false,
  });
  setTrack(state, {
    10: ['blue'],
    8: ['yellow'],
    6: ['green'],
    4: ['red'],
    2: ['purple'],
    15: ['white'],
    16: ['black'],
  });

  engine.actionPlaceFinishBet(state, 'p1', 'blue', 'OVERALL_WINNER');
  engine.actionPlaceFinishBet(state, 'p2', 'purple', 'OVERALL_LOSER');

  const viewP1 = engine.sanitizeStateForPlayer(state, 'p1');
  const p1Self = viewP1.players.find((p) => p.id === 'p1');
  const p2Other = viewP1.players.find((p) => p.id === 'p2');

  assert.ok(Array.isArray(p1Self.finishHand), 'Player sees own finishHand');
  assert.equal(p2Other.finishHand, null, 'Player MUST NOT see other player finishHand');
  assert.equal(p2Other.finishHandCount, 4);
  assert.equal(p2Other.coins, null, 'Other player exact coins hidden when publicCoinTotals=false');
  assert.equal(p1Self.coins, 3, 'Player always sees own coins');

  assert.equal(viewP1.finishPiles.OVERALL_WINNER.length, 1);
  assert.equal('camelId' in viewP1.finishPiles.OVERALL_WINNER[0], false, 'Winner pile camelId hidden before GAME_OVER');
  assert.equal('camelId' in viewP1.finishPiles.OVERALL_LOSER[0], false, 'Loser pile camelId hidden before GAME_OVER');
  assert.equal(viewP1.finalReport, null);

  // Once GAME_OVER, reveal camelIds
  engine.resolveFinalScoring(state);
  const viewAfter = engine.sanitizeStateForPlayer(state, 'p1');
  assert.equal(viewAfter.finishPiles.OVERALL_WINNER[0].camelId, 'blue');
  assert.equal(viewAfter.finishPiles.OVERALL_LOSER[0].camelId, 'purple');
  assert.ok(viewAfter.finalReport);
});

// 19) Full 6-player Bot Simulation runs cleanly to GAME_OVER without rule violations
test('19. Full 6-player AI Bot game completes cleanly to GAME_OVER', () => {
  const players = makePlayers(6).map((p) => ({ ...p, isBot: true }));
  const state = engine.createGameState(players);
  let steps = 0;
  while (state.phase !== gameData.PHASES.GAME_OVER && steps < 400) {
    if (state.phase === gameData.PHASES.PARTNERSHIP_PICK) {
      const pending = state.players.find((p) => p.partnerId && !p.partnershipPickDone);
      assert.ok(pending);
      runBotStep(state, pending.id);
    } else {
      const cur = state.players[state.currentTurnIndex];
      runBotStep(state, cur.id);
    }
    steps += 1;
  }
  assert.equal(state.phase, gameData.PHASES.GAME_OVER, 'Bot game must terminate cleanly');
  assert.ok(state.winners.length >= 1);
  assert.ok(state.players.every((p) => p.coins >= 0));
});
