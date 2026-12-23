'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_MAP_DATA,
  DEFAULT_MAP_INDEX,
  PLAYER_COLORS,
  TRAIN_CARD_COLORS,
  WILD_COLOR,
  INITIAL_TRAINS,
  ROUTE_SCORES,
  GameRuleError,
  validateMapData,
  createRoomState,
  createTrainDeck,
  startGame,
  keepInitialTickets,
  drawFaceUpCard,
  drawBlindCard,
  claimRoute,
  drawTickets,
  keepDrawnTickets,
  passForced,
  checkAndFlushLocomotives,
  isCityPairConnected,
  computeLongestContinuousPath,
  finalizeGame,
  getSanitizedStateForPlayer,
} = require('../engine/rules');

function makePlayersRoom(count = 2) {
  const room = createRoomState({
    code: 'TEST1',
    hostPlayer: {
      id: 'p1',
      token: 'tok1',
      name: 'Alice',
      color: PLAYER_COLORS[0],
    },
  });
  for (let i = 1; i < count; i++) {
    room.players.push({
      id: `p${i + 1}`,
      token: `tok${i + 1}`,
      name: `Player${i + 1}`,
      color: PLAYER_COLORS[i],
      isHost: false,
      ready: true,
      connected: true,
      socketId: null,
      trainsLeft: INITIAL_TRAINS,
      score: 0,
      routeScore: 0,
      hand: [],
      tickets: [],
      pendingTickets: [],
      hasKeptInitialTickets: false,
    });
  }
  return room;
}

function startPlayingRoom(count = 2) {
  const room = makePlayersRoom(count);
  startGame(room, { keepOrder: true });
  for (const p of room.players) {
    keepInitialTickets(room, p.id, p.pendingTickets.slice(0, 2));
  }
  assert.equal(room.phase, 'PLAYING');
  return room;
}

// =========================================================================
// 1. Checksum of ttr_usa_map.json & exact deck composition
// =========================================================================
test('1. Map checksum and 110-card train deck + 30 tickets exact verification', () => {
  const result = validateMapData(DEFAULT_MAP_DATA);
  assert.equal(result.ok, true, `Map errors: ${result.errors.join(', ')}`);
  assert.equal(result.stats.cities, 36);
  assert.equal(result.stats.cityPairs, 78);
  assert.equal(result.stats.singleRoutes, 56);
  assert.equal(result.stats.doubleRoutePairs, 22);
  assert.equal(result.stats.totalRouteSegments, 100);
  assert.equal(result.stats.totalSpaces, 309);
  assert.equal(result.stats.tickets, 30);

  for (const color of TRAIN_CARD_COLORS) {
    assert.equal(result.stats.colorStats[color].count, 7);
    assert.equal(result.stats.colorStats[color].spaces, 27);
  }
  assert.equal(result.stats.colorStats.gray.count, 44);
  assert.equal(result.stats.colorStats.gray.spaces, 93);

  // Train car deck exact counts: 8 colors * 12 + 14 wild = 110
  const deck = createTrainDeck();
  assert.equal(deck.length, 110);
  const counts = {};
  for (const c of deck) counts[c] = (counts[c] || 0) + 1;
  for (const color of TRAIN_CARD_COLORS) {
    assert.equal(counts[color], 12);
  }
  assert.equal(counts[WILD_COLOR], 14);
});

// =========================================================================
// 2. 3-Locomotive Flush & Infinite Loop Guard + Mid-Turn Softlock Guard
// =========================================================================
test('2a. 3-Locomotive Flush discards 5 cards and deals fresh 5 with <= 2 locomotives', () => {
  const room = startPlayingRoom(2);
  room.faceUpCards = ['wild', 'wild', 'red', 'blue', 'green'];
  // Top of trainDeck (popped from end) has wild, then 5 normal cards
  room.trainDeck = ['yellow', 'orange', 'pink', 'white', 'black', 'wild'];
  room.discardPile = [];

  // p1 draws 'red' (slot 2) -> replaced by 'wild' -> triggers 3-locomotive flush!
  const res = drawFaceUpCard(room, 'p1', 2);
  assert.equal(res.card, 'red');
  assert.equal(res.flushResult.flushed, true);
  assert.equal(res.flushResult.suspended, false);
  assert.equal(room.faceUpCards.filter((c) => c === 'wild').length <= 2, true);
  assert.equal(room.discardPile.length, 5);
  assert.equal(room.turnSubState, 'DRAWING_SECOND_CARD');
});

test('2b. 3-Locomotive Flush reshuffles discardPile mid-deal when trainDeck has < 5 cards', () => {
  const room = startPlayingRoom(2);
  room.faceUpCards = ['wild', 'wild', 'wild', 'red', 'blue'];
  room.trainDeck = ['green', 'yellow']; // only 2 cards left
  room.discardPile = ['orange', 'pink', 'white']; // 3 more cards

  const res = checkAndFlushLocomotives(room);
  assert.equal(res.flushed, true);
  assert.equal(res.suspended, false);
  assert.equal(room.faceUpCards.filter(Boolean).length, 5);
  assert.equal(room.faceUpCards.filter((c) => c === 'wild').length <= 2, true);
});

test('2c. Infinite Loop Guard suspends flush when < 3 non-wild cards exist outside hands', () => {
  const room = startPlayingRoom(2);
  room.faceUpCards = ['wild', 'wild', 'wild', 'red', 'blue'];
  room.trainDeck = ['wild', 'wild'];
  room.discardPile = ['wild']; // total non-wild outside hands = 2 (< 3)

  const res = checkAndFlushLocomotives(room);
  assert.equal(res.flushed, false);
  assert.equal(res.suspended, true);
  assert.equal(room.flushSuspended, true);
  assert.equal(room.faceUpCards.filter((c) => c === 'wild').length, 3);
});

test('2d. Face-up Locomotive rules & mid-turn softlock prevention when only wilds remain face-up', () => {
  const room = startPlayingRoom(2);
  // First draw face-up wild ends turn immediately
  room.faceUpCards = ['wild', 'red', 'blue', 'green', 'yellow'];
  room.trainDeck = ['black', 'orange', 'pink'];
  drawFaceUpCard(room, 'p1', 0);
  assert.equal(room.currentTurnIndex, 1);
  assert.equal(room.turnSubState, 'IDLE');

  // Second draw cannot take face-up wild
  room.faceUpCards = ['wild', 'red', 'blue', 'green', 'yellow'];
  drawFaceUpCard(room, 'p2', 1);
  assert.equal(room.turnSubState, 'DRAWING_SECOND_CARD');
  assert.throws(
    () => drawFaceUpCard(room, 'p2', 0),
    (err) => err instanceof GameRuleError && err.code === 'CANNOT_DRAW_FACEUP_WILD_SECOND',
  );
  // Blind draw of wild as 2nd card is legal and ends turn
  room.trainDeck = ['wild'];
  drawBlindCard(room, 'p2');
  assert.equal(room.currentTurnIndex, 0);
  assert.equal(room.turnSubState, 'IDLE');

  // Anti-softlock: deck & discard empty, faceUp has 1 red + 2 wilds -> p1 draws red -> no legal 2nd draw -> auto-ends turn!
  room.trainDeck = [];
  room.discardPile = [];
  room.faceUpCards = ['red', 'wild', 'wild', null, null];
  drawFaceUpCard(room, 'p1', 0);
  assert.equal(room.currentTurnIndex, 1);
  assert.equal(room.turnSubState, 'IDLE');
});

// =========================================================================
// 3. Double Routes rules (2-3 players lock vs 4-5 players no-same-player) & Payment rules
// =========================================================================
test('3a. Double Routes in 2-3 player mode permanently locks sibling track', () => {
  const room = startPlayingRoom(3);
  // r022 & r023: salt_lake_city - denver (length 3, red & yellow)
  room.players[0].hand = ['red', 'red', 'red'];
  room.players[1].hand = ['yellow', 'yellow', 'yellow'];

  claimRoute(room, 'p1', { routeId: 'r022', colorUsed: 'red', wildCount: 0 });
  assert.equal(room.claimedRoutes.r022, 'p1');
  assert.equal(room.players[0].trainsLeft, 42);
  assert.equal(room.players[0].score, ROUTE_SCORES[3]);

  // p2 tries sibling r023 in 3-player game -> blocked!
  assert.throws(
    () => claimRoute(room, 'p2', { routeId: 'r023', colorUsed: 'yellow', wildCount: 0 }),
    (err) => err instanceof GameRuleError && err.code === 'DOUBLE_ROUTE_LOCKED_2_3P',
  );
});

test('3b. Double Routes in 4-5 player mode allows different players, forbids same player', () => {
  const room = startPlayingRoom(4);
  // r022 (red, 3) & r023 (yellow, 3)
  room.players[0].hand = ['red', 'red', 'red', 'yellow', 'yellow', 'yellow'];
  room.players[1].hand = ['yellow', 'yellow', 'wild'];

  // p1 claims r022
  claimRoute(room, 'p1', { routeId: 'r022', colorUsed: 'red', wildCount: 0 });
  // p2 claims r023 -> allowed in 4-player mode!
  claimRoute(room, 'p2', { routeId: 'r023', colorUsed: 'yellow', wildCount: 1 });
  assert.equal(room.claimedRoutes.r023, 'p2');

  // Test same player trying to claim both halves on another double route: r002 & r003 (gray, len 1)
  const room2 = startPlayingRoom(4);
  room2.players[0].hand = ['blue', 'green'];
  claimRoute(room2, 'p1', { routeId: 'r002', colorUsed: 'blue', wildCount: 0 });
  // Advance back to p1
  room2.currentTurnIndex = 0;
  assert.throws(
    () => claimRoute(room2, 'p1', { routeId: 'r003', colorUsed: 'green', wildCount: 0 }),
    (err) => err instanceof GameRuleError && err.code === 'DOUBLE_ROUTE_SAME_PLAYER',
  );
});

test('3c. Colored and Gray route payment strict validation (no mixing colors)', () => {
  const room = startPlayingRoom(2);
  // r001: vancouver - calgary (gray, len 3)
  room.players[0].hand = ['red', 'red', 'blue', 'wild'];
  // Trying to claim gray len 3 with 2 red + 0 wild (missing 1 card) fails
  assert.throws(
    () => claimRoute(room, 'p1', { routeId: 'r001', colorUsed: 'red', wildCount: 0 }),
    (err) => err instanceof GameRuleError && err.code === 'NOT_ENOUGH_COLOR_CARDS',
  );
  // Valid: 2 red + 1 wild
  claimRoute(room, 'p1', { routeId: 'r001', colorUsed: 'red', wildCount: 1 });
  assert.equal(room.claimedRoutes.r001, 'p1');
  assert.deepEqual(room.players[0].hand, ['blue']);

  // Colored route r005: seattle - helena (yellow, len 6) cannot be claimed with wrong color
  room.players[1].hand = ['red', 'red', 'red', 'red', 'red', 'red'];
  assert.throws(
    () => claimRoute(room, 'p2', { routeId: 'r005', colorUsed: 'red', wildCount: 0 }),
    (err) => err instanceof GameRuleError && err.code === 'WRONG_ROUTE_COLOR',
  );
  // All wilds on colored route IS legal
  room.players[1].hand = ['wild', 'wild', 'wild', 'wild', 'wild', 'wild'];
  claimRoute(room, 'p2', { routeId: 'r005', colorUsed: 'yellow', wildCount: 6 });
  assert.equal(room.claimedRoutes.r005, 'p2');
  assert.equal(room.players[1].score, 15);
});

// =========================================================================
// 4. Longest Continuous Path (DFS Edge-Disjoint Trail): Cycle, 3-Way Branch, Disconnected
// =========================================================================
test('4. Longest Continuous Path handles cycles, 3-way branches, and disconnected components', () => {
  // Custom synthetic graph to verify edge-disjoint trail semantics rigorously
  const makeRoutesMap = (edges) => new Map(edges.map((e) => [e.id, e]));

  // (A) Cycle + tail (lollipop): A-B (3), B-C (4), C-A (5) forms 12-car cycle, plus C-D (6) tail.
  // Can traverse D -> C -> A -> B -> C (revisiting node C, using all 4 edges once!) = 18 cars!
  const cycleEdges = makeRoutesMap([
    { id: 'e1', cityA: 'A', cityB: 'B', length: 3 },
    { id: 'e2', cityA: 'B', cityB: 'C', length: 4 },
    { id: 'e3', cityA: 'C', cityB: 'A', length: 5 },
    { id: 'e4', cityA: 'C', cityB: 'D', length: 6 },
  ]);
  const cycleRes = computeLongestContinuousPath(['e1', 'e2', 'e3', 'e4'], cycleEdges);
  assert.equal(cycleRes.length, 18);
  assert.equal(cycleRes.routeIds.length, 4);

  // (B) 3-way star (branch): Center X connected to A(5), B(4), C(6).
  // Must NOT sum all 3 branches (15); longest single trail is C-X-A = 11!
  const starEdges = makeRoutesMap([
    { id: 's1', cityA: 'X', cityB: 'A', length: 5 },
    { id: 's2', cityA: 'X', cityB: 'B', length: 4 },
    { id: 's3', cityA: 'X', cityB: 'C', length: 6 },
  ]);
  const starRes = computeLongestContinuousPath(['s1', 's2', 's3'], starEdges);
  assert.equal(starRes.length, 11);
  assert.equal(starRes.routeIds.length, 2);

  // (C) Disconnected components: Component 1 has total 7 (2+5), Component 2 has 9 (3+6).
  // Must NOT combine disconnected components; longest is 9.
  const discEdges = makeRoutesMap([
    { id: 'd1', cityA: 'A', cityB: 'B', length: 2 },
    { id: 'd2', cityA: 'B', cityB: 'C', length: 5 },
    { id: 'd3', cityA: 'P', cityB: 'Q', length: 3 },
    { id: 'd4', cityA: 'Q', cityB: 'R', length: 6 },
  ]);
  const discRes = computeLongestContinuousPath(['d1', 'd2', 'd3', 'd4'], discEdges);
  assert.equal(discRes.length, 9);

  // (D) Real USA map connectivity + figure-8 check:
  // Denver-Santa Fe (r037: 2), Santa Fe-El Paso (r039: 2), Denver-Oklahoma City (r036: 4),
  // Oklahoma City-El Paso (r040: 5), Santa Fe-Oklahoma City (r038: 3)
  // Verify connectivity and longest trail on real map routes
  const realIds = ['r037', 'r039', 'r036', 'r040', 'r038'];
  assert.equal(isCityPairConnected(realIds, 'denver', 'el_paso', DEFAULT_MAP_INDEX.routesById), true);
  assert.equal(isCityPairConnected(realIds, 'denver', 'miami', DEFAULT_MAP_INDEX.routesById), false);
  const realRes = computeLongestContinuousPath(realIds, DEFAULT_MAP_INDEX.routesById);
  // All 5 edges have degrees: denver(2), santa_fe(3), el_paso(2), okc(3) -> Eulerian trail exists! Sum = 2+2+4+5+3 = 16
  assert.equal(realRes.length, 16);
  assert.equal(realRes.routeIds.length, 5);
});

// =========================================================================
// 5. Final Round Trigger (trigger player plays last) & All 4 Tiebreaker Tiers
// =========================================================================
test('5a. End-game triggers when trainsLeft <= 2 and trigger player gets final closing turn', () => {
  const room = startPlayingRoom(3);
  // Set p1 trainsLeft = 4, give cards to claim len 2 route (r015: los_angeles - las_vegas, gray len 2)
  room.players[0].trainsLeft = 4;
  room.players[0].hand = ['red', 'red'];
  room.trainDeck = ['blue', 'blue', 'green', 'green', 'yellow', 'yellow', 'black', 'black'];

  claimRoute(room, 'p1', { routeId: 'r015', colorUsed: 'red', wildCount: 0 });
  assert.equal(room.players[0].trainsLeft, 2);
  assert.equal(room.isFinalRound, true);
  assert.equal(room.triggerPlayerId, 'p1');
  assert.equal(room.finalRoundTurnsRemaining, 3);
  assert.equal(room.phase, 'PLAYING');
  assert.equal(room.currentTurnIndex, 1); // p2's final turn

  // p2 final turn (draws 2 blind)
  drawBlindCard(room, 'p2');
  drawBlindCard(room, 'p2');
  assert.equal(room.phase, 'PLAYING');
  assert.equal(room.finalRoundTurnsRemaining, 2);
  assert.equal(room.currentTurnIndex, 2); // p3's final turn

  // p3 final turn
  drawBlindCard(room, 'p3');
  drawBlindCard(room, 'p3');
  assert.equal(room.phase, 'PLAYING');
  assert.equal(room.finalRoundTurnsRemaining, 1);
  assert.equal(room.currentTurnIndex, 0); // p1's closing turn!

  // p1 closing turn -> game finishes immediately!
  drawBlindCard(room, 'p1');
  drawBlindCard(room, 'p1');
  assert.equal(room.phase, 'FINISHED');
  assert.ok(room.finalScoring);
});

test('5b. Tiebreaker Tier 2: Tied Total Score -> More Completed Tickets Wins', () => {
  const room = startPlayingRoom(2);
  // p1: route r037 (denver-santa_fe, 2 -> +2) + r039 (santa_fe-el_paso, 2 -> +2) = 4 route pts,
  //     ticket t01 (denver-el_paso, +4), longest path len 4 (+10) -> Total = 18, completedTickets = 1
  // p2: route r005 (seattle-helena, 6 -> +15) -> Wait, let's give BOTH same longest path length 6!
  // Let's craft exact scores:
  // p1: r037(2->2), r039(2->2), r059(dallas-houston, 1->1), r061(houston-new_orleans, 2->2)
  // Actually simplest exact tie:
  // p1: r037(denver-sf,2->2) + r039(sf-ep,2->2) = 4 pts, path=4; ticket t01(denver-el_paso +4) -> route 4 + ticket 4 + LP 10 = 18 (1 ticket)
  // p2: r004(seattle-calgary,4->7) + r006(seattle-portland,1->1) -> path=5 (gets LP!)
  // Better: give both longest path = 4 (both get +10 LP):
  // p1: r037(2->2) + r039(2->2) = 4 pts, path=4 (+10 LP), ticket t01 (denver-el_paso +4) => Total = 18, completed = 1
  // p2: r004(seattle-calgary,4->7) + r002(vancouver-seattle,1->1) -> wait that's path 5.
  // Use disconnected for p2: r019(calgary-helena, 4->7) + r085(nashville-atlanta, 1->1) = 8 route pts, path = 4 (+10 LP), 0 tickets => Total = 18, completed = 0!
  room.claimedRoutes = {
    r037: 'p1', // len 2 (+2)
    r039: 'p1', // len 2 (+2)
    r019: 'p2', // len 4 (+7)
    r085: 'p2', // len 1 (+1)
  };
  room.players[0].tickets = ['t01']; // denver-el_paso (+4) -> completed!
  room.players[1].tickets = [];

  const scoring = finalizeGame(room);
  assert.equal(scoring.standings[0].totalScore, 18);
  assert.equal(scoring.standings[1].totalScore, 18);
  assert.equal(scoring.standings[0].playerId, 'p1');
  assert.equal(scoring.isSharedVictory, false);
  assert.deepEqual(scoring.winnerIds, ['p1']);
});

test('5c. Tiebreaker Tier 3: Tied Score & Tied Completed Tickets -> Longest Continuous Path Wins', () => {
  const room = startPlayingRoom(2);
  // p1: r044 (duluth-toronto, len 6 -> +15), path=6 (+10 LP) => Total = 25, completed = 0, LP = true
  // p2: r017 (los_angeles-el_paso? no len 6 too). Use len 5 (10) + len 5 (10) + len 3 (4) + len 1 (1) = 25!
  // Wait make sure p2's max continuous path < 6!
  // p2: r009 (portland-sf, len 5 -> +10), r089 (atlanta-miami, len 5 -> +10), r020 (las_vegas-slc, len 3 -> +4), r085 (nashville-atlanta? connects to atlanta!).
  // Use r049 (omaha-kansas_city, len 1 -> +1) -> disconnected from all!
  // p2 routeScore = 10 + 10 + 4 + 1 = 25, maxPath = 5 (no LP), completed = 0 => Total = 25
  // p1 routeScore = 15, maxPath = 6 (+10 LP), completed = 0 => Total = 25
  room.claimedRoutes = {
    r044: 'p1', // len 6 (+15)
    r009: 'p2', // len 5 (+10)
    r089: 'p2', // len 5 (+10)
    r020: 'p2', // len 3 (+4)
    r049: 'p2', // len 1 (+1)
  };
  room.players[0].tickets = [];
  room.players[1].tickets = [];

  const scoring = finalizeGame(room);
  assert.equal(scoring.standings[0].totalScore, 25);
  assert.equal(scoring.standings[1].totalScore, 25);
  assert.equal(scoring.standings[0].playerId, 'p1');
  assert.equal(scoring.standings[0].hasLongestPath, true);
  assert.equal(scoring.standings[1].hasLongestPath, false);
  assert.equal(scoring.isSharedVictory, false);
});

test('5d. Tiebreaker Tier 4: Tied Score, Tied Completed Tickets, Tied Longest Path -> Shared Victory', () => {
  const room = startPlayingRoom(2);
  // p1: r044 (len 6 -> +15, LP +10) = 25
  // p2: r005 (len 6 -> +15, LP +10) = 25
  room.claimedRoutes = {
    r044: 'p1',
    r005: 'p2',
  };
  room.players[0].tickets = [];
  room.players[1].tickets = [];

  const scoring = finalizeGame(room);
  assert.equal(scoring.isSharedVictory, true);
  assert.equal(scoring.winnerIds.length, 2);
  assert.equal(scoring.standings[0].rank, 1);
  assert.equal(scoring.standings[1].rank, 1);
  assert.equal(scoring.standings[0].longestPathBonus, 10);
  assert.equal(scoring.standings[1].longestPathBonus, 10);
});

// =========================================================================
// 6. Anti-Peek Sanitization, Forced Pass, and Mid-Turn State Lock
// =========================================================================
test('6. Anti-peek sanitization never leaks opponent secrets and forced pass only when truly stuck', () => {
  const room = startPlayingRoom(2);
  const p1View = getSanitizedStateForPlayer(room, 'p1');

  // p1 sees own hand & tickets
  assert.equal(p1View.myHand.length, 4);
  assert.equal(p1View.myTickets.length, 2);

  // Opponent objects do NOT contain hand or tickets arrays
  for (const pl of p1View.players) {
    assert.equal('hand' in pl, false);
    assert.equal('tickets' in pl, false);
    assert.equal('token' in pl, false);
    assert.equal('pendingTickets' in pl, false);
  }
  assert.equal(p1View.finalScoring, null);

  // Mid-turn state lock: when CHOOSING_TICKETS, cannot draw cards or claim routes
  drawTickets(room, 'p1');
  assert.equal(room.turnSubState, 'CHOOSING_TICKETS');
  assert.throws(
    () => drawBlindCard(room, 'p1'),
    (err) => err instanceof GameRuleError && err.code === 'INVALID_SUBSTATE',
  );
  assert.throws(
    () => keepDrawnTickets(room, 'p1', []),
    (err) => err instanceof GameRuleError && err.code === 'MIN_TICKETS_REQUIRED',
  );
  keepDrawnTickets(room, 'p1', [room.players[0].pendingTickets[0]]);
  assert.equal(room.currentTurnIndex, 1);

  // Forced pass forbidden while actions are available
  assert.throws(
    () => passForced(room, 'p2'),
    (err) => err instanceof GameRuleError && err.code === 'ACTIONS_STILL_AVAILABLE',
  );

  // Forced pass allowed ONLY when deck/discard/faceUp/tickets all empty AND cannot claim any route
  room.trainDeck = [];
  room.discardPile = [];
  room.faceUpCards = [null, null, null, null, null];
  room.ticketDeck = [];
  room.players[1].hand = [];
  passForced(room, 'p2');
  assert.equal(room.currentTurnIndex, 0);
});
