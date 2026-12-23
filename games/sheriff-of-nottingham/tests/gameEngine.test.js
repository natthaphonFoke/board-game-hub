'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  MASTER_DATA,
  CARDS_BY_ID,
  GameRuleError,
  createPlayerObj,
  createRoom,
  buildDeck,
  startGame,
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
  resolveBootyTimeout,
  resolveInspectionTimeout,
} = require('../server/gameEngine');
const { calculateFinalScores } = require('../server/scoring');
const { serializeStateForPlayer } = require('../server/stateSerializer');
const { runSingleActionForPlayer } = require('../server/botAI');

let testUid = 0;
function makeCard(id) {
  const def = CARDS_BY_ID.get(id);
  assert.ok(def, `Unknown card id ${id}`);
  testUid += 1;
  return { ...def, uid: `t_${id}_${testUid}` };
}

function makeRoomWithPlayers(count, settings = {}) {
  const colors = ['red', 'blue', 'green', 'yellow', 'purple', 'black'];
  const room = createRoom({
    code: 'TEST',
    hostPlayer: { id: 'p1', token: 'tok1', name: 'P1', color: colors[0] },
    settings,
  });
  for (let i = 2; i <= count; i++) {
    room.players.push(
      createPlayerObj({
        id: `p${i}`,
        token: `tok${i}`,
        name: `P${i}`,
        color: colors[i - 1],
        seatIndex: i - 1,
      }),
    );
  }
  return room;
}

function fastForwardToInspection(room, bagSetupFn) {
  // Phase 1: all merchants keep hand
  const merchants = room.players.filter((p) => !room.sheriffIds.includes(p.id));
  for (const m of merchants) {
    submitMarket2ndEd(room, m.id, []);
  }
  assert.equal(room.phase, 'PHASE_2_LOAD_BAG');

  // Optional custom hand/bag injection before loading
  if (bagSetupFn) bagSetupFn(room, merchants);

  // Phase 2: load bags
  for (const m of merchants) {
    const pick = m._testBagUids || [m.hand[0].uid];
    loadBag(room, m.id, pick);
  }
  assert.equal(room.phase, 'PHASE_3_DECLARATION');

  // Phase 3: declare in order
  while (room.phase === 'PHASE_3_DECLARATION') {
    const pid = room.declarationTurnPlayerId;
    const p = room.players.find((pl) => pl.id === pid);
    declareBag(room, pid, p._testDeclare || 'apple');
  }
  assert.equal(room.phase, 'PHASE_4_INSPECTION');
}

// ---------------------------------------------------------------------------
// 1. Deck Integrity
// ---------------------------------------------------------------------------
test('1. Deck Integrity: 4-6P = 204 (216 w/ Royal); 3P = 156 with zero bread (162 w/ Royal)', () => {
  const deck4 = buildDeck(4, false);
  assert.equal(deck4.length, 204);

  const deck4Royal = buildDeck(4, true);
  assert.equal(deck4Royal.length, 216);

  const deck3 = buildDeck(3, false);
  assert.equal(deck3.length, 156);
  assert.equal(deck3.filter((c) => c.id === 'bread').length, 0);
  assert.equal(deck3.filter((c) => c.id === 'pepper').length, 18);
  assert.equal(deck3.filter((c) => c.id === 'mead').length, 16);
  assert.equal(deck3.filter((c) => c.id === 'silk').length, 9);
  assert.equal(deck3.filter((c) => c.id === 'crossbow').length, 5);

  const deck3Royal = buildDeck(3, true);
  assert.equal(deck3Royal.length, 162);
  assert.equal(deck3Royal.filter((c) => c.id === 'rye_bread' || c.id === 'pumpernickel_bread' || c.id === 'bleu_cheese').length, 0);

  // 3P rejects declaring bread
  const room3 = makeRoomWithPlayers(3);
  startGame(room3);
  assert.equal(room3.totalRounds, 9);
  for (const m of room3.players.slice(1)) submitMarket2ndEd(room3, m.id, []);
  for (const m of room3.players.slice(1)) loadBag(room3, m.id, [m.hand[0].uid]);
  assert.throws(() => declareBag(room3, room3.declarationTurnPlayerId, 'bread'), (err) => err instanceof GameRuleError);

  // Anti-card-count removes 10 cards unseen
  const roomAnti = makeRoomWithPlayers(4, { enableAntiCardCount: true });
  startGame(roomAnti);
  assert.equal(roomAnti.removedFromGame.length, 10);
  assert.equal(roomAnti.drawPile.length, 204 - 10 - 4 * 6);
});

// ---------------------------------------------------------------------------
// 2. Inspection Logic (Honest vs Lying with mixed contraband & wrong legal)
// ---------------------------------------------------------------------------
test('2. Inspection Logic: honest 100% vs lying with contraband and wrong legal goods', () => {
  const room = makeRoomWithPlayers(4, { enableRoyalGoods: true });
  startGame(room);

  fastForwardToInspection(room, (_r, [m1, m2, m3]) => {
    // m1: 3 apples, declares apples (100% honest -> Sheriff pays 3*2 = 6G)
    const a1 = makeCard('apple'), a2 = makeCard('apple'), a3 = makeCard('apple');
    m1.hand.push(a1, a2, a3);
    m1._testBagUids = [a1.uid, a2.uid, a3.uid];
    m1._testDeclare = 'apple';

    // m2: 1 apple (match) + 1 cheese (wrong legal, penalty 2) + 1 silk (contraband, penalty 4) + 1 bleu_cheese (royal, penalty 5)
    // Declares apple -> apple kept, 3 confiscated, merchant pays 2+4+5 = 11G
    const ma = makeCard('apple'), mc = makeCard('cheese'), ms = makeCard('silk'), mr = makeCard('bleu_cheese');
    m2.hand.push(ma, mc, ms, mr);
    m2._testBagUids = [ma.uid, mc.uid, ms.uid, mr.uid];
    m2._testDeclare = 'apple';

    // m3: honest 1 chicken
    const ch = makeCard('chicken');
    m3.hand.push(ch);
    m3._testBagUids = [ch.uid];
    m3._testDeclare = 'chicken';
  });

  const sheriff = room.players[0]; // p1
  const [m1, m2, m3] = room.players.slice(1);

  // Inspect m1 (honest)
  resolveBagInspect(room, sheriff.id, m1.id);
  assert.equal(sheriff.gold, 44); // 50 - 6
  assert.equal(m1.gold, 56); // 50 + 6
  assert.equal(m1.stand.legal.length, 3);
  assert.equal(room.lastInspectionReveal.isTruthful, true);

  // Inspect m2 (busted)
  const discardBefore = room.discardPile.length;
  resolveBagInspect(room, sheriff.id, m2.id);
  assert.equal(m2.stand.legal.length, 1); // Only matching apple kept
  assert.equal(m2.stand.legal[0].id, 'apple');
  assert.equal(room.discardPile.length, discardBefore + 3); // 3 non-matching confiscated
  assert.equal(m2.gold, 39); // 50 - 11
  assert.equal(sheriff.gold, 55); // 44 + 11
  assert.equal(room.lastInspectionReveal.isTruthful, false);
  assert.equal(room.lastInspectionReveal.totalPenalty, 11);

  // Pass m3 to complete round
  resolveBagPass(room, sheriff.id, m3.id);
  assert.equal(room.round, 2);
  assert.equal(room.phase, 'PHASE_1_MARKET');
});

// ---------------------------------------------------------------------------
// 3. Bag-Promise Bluffing + 3rd-Party Inspect Bribe + Double-Spend Guard
// ---------------------------------------------------------------------------
test('3. Bag-Promise Bluffing & 3rd-Party Inspect Bribe & Anti Double-Spend', () => {
  const room = makeRoomWithPlayers(4);
  startGame(room);

  fastForwardToInspection(room, (_r, [m1, m2, m3]) => {
    // m1 has ONLY 2 apples, but will promise 2 silk from bag (bluff!) + 5G
    const a1 = makeCard('apple'), a2 = makeCard('apple');
    m1.hand.push(a1, a2);
    m1._testBagUids = [a1.uid, a2.uid];
    m1._testDeclare = 'apple';

    // m2 has 1 crossbow (smuggling)
    const xb = makeCard('crossbow');
    m2.hand.push(xb);
    m2._testBagUids = [xb.uid];
    m2._testDeclare = 'cheese';

    // m3 has 1 apple (will try double-spend across 2 offers!)
    const a3 = makeCard('apple');
    m3.hand.push(a3);
    m3._testBagUids = [a3.uid];
    m3._testDeclare = 'apple';
    m3.gold = 10;
  });

  const sheriff = room.players[0];
  const [m1, m2, m3] = room.players.slice(1);

  // m1 promises 5G + 2 silk from bag (bluff — no silk in bag!) + 1 apple from bag (real!)
  const bluffOffer = submitBribeOffer(room, m1.id, {
    targetMerchantId: m1.id,
    intent: 'PASS',
    gold: 5,
    bagPromisedGoods: { silk: 2, apple: 1 },
  });

  // m3 tries to double-spend their 10G across 2 offers
  const inspectBribe = submitBribeOffer(room, m3.id, {
    targetMerchantId: m2.id,
    intent: 'INSPECT',
    gold: 10,
  });
  submitBribeOffer(room, m3.id, {
    targetMerchantId: m3.id,
    intent: 'PASS',
    gold: 10,
  });
  assert.equal(room.bribeOffers.length, 3);

  // Sheriff accepts m1's bluff offer & passes m1:
  // -> gets 5G + 1 apple (actual), NO error and NO compensation for missing 2 silk!
  resolveBagPass(room, sheriff.id, m1.id, bluffOffer.id);
  assert.equal(sheriff.gold, 55);
  assert.equal(m1.gold, 45);
  assert.equal(sheriff.stand.legal.length, 1);
  assert.equal(sheriff.stand.legal[0].id, 'apple');
  assert.equal(m1.stand.legal.length, 1);

  // Sheriff accepts m3's 3rd-party INSPECT bribe on m2:
  // -> m3 pays 10G (now 0G), m2 gets busted for crossbow (4G), AND m3's second 10G offer auto-invalidates!
  resolveBagInspect(room, sheriff.id, m2.id, inspectBribe.id);
  assert.equal(m3.gold, 0);
  assert.equal(sheriff.gold, 55 + 10 + 4);
  assert.equal(room.bribeOffers.length, 0); // Double-spend offer purged!
});

// ---------------------------------------------------------------------------
// 4. Debt Settlement Cascade (Cash -> Legal -> Contraband -> Forgive) + Timer Pause
// ---------------------------------------------------------------------------
test('4. Debt Settlement Cascade & Timer Pause', () => {
  const room = makeRoomWithPlayers(4, { enableBlackMarket: true, enableInspectionTimer: true });
  startGame(room);

  fastForwardToInspection(room, (_r, [m1, m2, m3]) => {
    // m1 has 2G cash, 1 apple (val 2) + 1 cheese (val 3) on legal stand, 1 pepper (val 6) on contraband,
    // and 1 Black Market card (cannot pay penalty!).
    // Bag has 4 crossbows -> penalty = 16G!
    // Cascade: 2G cash -> 14G remaining -> must give both legal (val 5, remaining 9) -> must give pepper (val 6, remaining 3) -> forgiven!
    m1.gold = 2;
    m1.stand.legal = [makeCard('apple'), makeCard('cheese')];
    m1.stand.contraband = [makeCard('pepper')];
    m1.stand.blackMarket = [{ ...MASTER_DATA.cards.blackMarket[0], uid: 'bm_fixed_1' }];

    const x1 = makeCard('crossbow'), x2 = makeCard('crossbow'), x3 = makeCard('crossbow'), x4 = makeCard('crossbow');
    m1.hand.push(x1, x2, x3, x4);
    m1._testBagUids = [x1.uid, x2.uid, x3.uid, x4.uid];
    m1._testDeclare = 'apple';

    m2._testBagUids = [m2.hand[0].uid];
    m3._testBagUids = [m3.hand[0].uid];
  });

  const sheriff = room.players[0];
  const m1 = room.players[1];

  resolveBagInspect(room, sheriff.id, m1.id);
  assert.equal(room.phase, 'DEBT_SETTLEMENT');
  assert.equal(room.inspectionTimerPaused, true); // Timer paused during debt!
  assert.equal(m1.gold, 0);
  assert.equal(sheriff.gold, 52);
  assert.equal(room.pendingDebts[0].remainingDebt, 14);
  assert.equal(room.pendingDebts[0].stage, 'LEGAL');

  // Cannot skip legal and submit contraband first
  assert.throws(() => submitDebtCards(room, m1.id, [m1.stand.contraband[0].uid]), GameRuleError);

  // Must submit ALL legal cards since total legal (5) < 14
  assert.throws(() => submitDebtCards(room, m1.id, [m1.stand.legal[0].uid]), GameRuleError);

  submitDebtCards(room, m1.id, m1.stand.legal.map((c) => c.uid));
  assert.equal(m1.stand.legal.length, 0);
  assert.equal(sheriff.stand.legal.length, 2);
  assert.equal(room.pendingDebts[0].remainingDebt, 9);
  assert.equal(room.pendingDebts[0].stage, 'CONTRABAND');

  // Submit pepper (val 6) -> remaining 3 forgiven, Black Market card stays untouched!
  submitDebtCards(room, m1.id, [m1.stand.contraband[0].uid]);
  assert.equal(m1.stand.contraband.length, 0);
  assert.equal(m1.stand.blackMarket.length, 1); // Black Market untouched!
  assert.equal(sheriff.stand.contraband.length, 1);
  assert.equal(room.pendingDebts.length, 0);
  assert.equal(room.phase, 'PHASE_4_INSPECTION');
  assert.equal(room.inspectionTimerPaused, false); // Timer resumed!

  // Timer expiry passes remaining unresolved bags free
  const timedOut = resolveInspectionTimeout(room);
  assert.equal(timedOut, true);
  assert.equal(room.round, 2);
});

// ---------------------------------------------------------------------------
// 5. Black Market Claim (High then Low, 3 Contraband Removed from Game)
// ---------------------------------------------------------------------------
test('5. Black Market Claim: Tier 1 first, Tier 2 second, 3 cards removed from game', () => {
  const room = makeRoomWithPlayers(4, { enableBlackMarket: true });
  startGame(room);

  fastForwardToInspection(room, (_r, [m1, m2]) => {
    m1.stand.contraband = [makeCard('pepper'), makeCard('pepper'), makeCard('pepper')];
    m2.stand.contraband = [makeCard('pepper'), makeCard('pepper'), makeCard('pepper'), makeCard('crossbow')];
  });

  const [m1, m2] = room.players.slice(1);
  const bm1 = claimBlackMarket(room, m1.id, 'pepper');
  assert.equal(bm1.id, 'bm_pepper_high');
  assert.equal(bm1.value, 30);
  assert.equal(m1.stand.contraband.length, 0);
  assert.equal(m1.stand.blackMarket.length, 1);
  assert.equal(room.removedFromGame.length, 3);

  const bm2 = claimBlackMarket(room, m2.id, 'pepper');
  assert.equal(bm2.id, 'bm_pepper_low');
  assert.equal(bm2.value, 27);
  assert.equal(m2.stand.contraband.length, 1); // crossbow stays
  assert.equal(room.removedFromGame.length, 6);

  // 3rd claim fails (pile empty)
  assert.throws(() => claimBlackMarket(room, m2.id, 'pepper'), GameRuleError);
});

// ---------------------------------------------------------------------------
// 6. 6-Player Deputies & Booty Tile (PASS+PASS, INSPECT+INSPECT, INSPECT+PASS & Booty Split)
// ---------------------------------------------------------------------------
test('6. 6-Player Deputies & Booty Tile: all 3 vote outcomes & Booty distribution', () => {
  const room = makeRoomWithPlayers(6);
  startGame(room);
  assert.equal(room.mode, 'deputies_and_booty');
  assert.equal(room.sheriffIds.length, 2);
  assert.equal(room.totalRounds, 9);

  const [d1Id, d2Id] = room.sheriffIds;
  const d1 = room.players.find((p) => p.id === d1Id);
  const d2 = room.players.find((p) => p.id === d2Id);
  const merchants = room.players.filter((p) => !room.sheriffIds.includes(p.id));
  assert.equal(merchants.length, 4);

  fastForwardToInspection(room, () => {
    const [m1, m2, m3, m4] = merchants;

    // m1: PASS+PASS with joint bribe 5G (odd! -> 2G each + 1G remainder)
    const a1 = makeCard('apple');
    m1.hand.push(a1);
    m1._testBagUids = [a1.uid];
    m1._testDeclare = 'apple';

    // m2: INSPECT+INSPECT on honest 3 apples -> penalty 6G split 3G each!
    const b1 = makeCard('apple'), b2 = makeCard('apple'), b3 = makeCard('apple');
    m2.hand.push(b1, b2, b3);
    m2._testBagUids = [b1.uid, b2.uid, b3.uid];
    m2._testDeclare = 'apple';

    // m3: INSPECT+INSPECT on busted 1 pepper -> penalty 4G goes to Booty Tile!
    const p1 = makeCard('pepper');
    m3.hand.push(p1);
    m3._testBagUids = [p1.uid];
    m3._testDeclare = 'cheese';

    // m4: INSPECT+PASS (d1 inspects alone, d2 passes) on busted 1 crossbow -> d1 gets 4G alone!
    const x1 = makeCard('crossbow');
    m4.hand.push(x1);
    m4._testBagUids = [x1.uid];
    m4._testDeclare = 'bread';
  });

  const [m1, m2, m3, m4] = merchants;

  // m1: Joint PASS bribe 5G -> Booty Tile gets 5G
  const offer1 = submitBribeOffer(room, m1.id, { targetMerchantId: m1.id, intent: 'PASS', targetSheriff: 'ALL', gold: 5 });
  castDeputyVote(room, d1Id, m1.id, 'PASS', offer1.id);
  castDeputyVote(room, d2Id, m1.id, 'PASS', offer1.id);
  assert.equal(room.bootyTile.gold, 5);

  // m2: INSPECT+INSPECT honest 3 apples -> d1 & d2 each pay 3G
  castDeputyVote(room, d1Id, m2.id, 'INSPECT');
  castDeputyVote(room, d2Id, m2.id, 'INSPECT');
  assert.equal(d1.gold, 47);
  assert.equal(d2.gold, 47);
  assert.equal(m2.gold, 56);

  // m3: INSPECT+INSPECT busted pepper -> 4G to Booty Tile (now 9G total -> 4G each + 1G remainder!)
  castDeputyVote(room, d1Id, m3.id, 'INSPECT');
  castDeputyVote(room, d2Id, m3.id, 'INSPECT');
  assert.equal(room.bootyTile.gold, 9);

  // m4: INSPECT+PASS -> d1 inspects alone, collects 4G directly!
  castDeputyVote(room, d1Id, m4.id, 'INSPECT');
  castDeputyVote(room, d2Id, m4.id, 'PASS');
  assert.equal(d1.gold, 47 + 4 + 4); // +4 solo penalty + 4 even booty share = 55!
  assert.equal(d2.gold, 47 + 4); // +4 even booty share = 51!
  assert.equal(room.phase, 'BOOTY_DISTRIBUTION');
  assert.equal(room.bootyDistribution.remainderGold, 1);

  // Both deputies agree to give remainder 1G to d2
  submitBootyProposal(room, d1Id, { goldTo: d2Id, cardsTo: {} });
  assert.equal(room.phase, 'BOOTY_DISTRIBUTION'); // Waiting for d2
  submitBootyProposal(room, d2Id, { goldTo: d2Id, cardsTo: {} });
  assert.equal(d2.gold, 52);
  assert.equal(room.round, 2);
  assert.equal(room.phase, 'PHASE_1_MARKET');
});

// ---------------------------------------------------------------------------
// 7. Scoring & Tie-Breakers (Royal x2/x3, King Tie cancels Queen, Queen Tie, 3-Tier Tie-Breakers)
// ---------------------------------------------------------------------------
test('7. Scoring & Tie-Breakers: Royal multipliers, King tie, Queen tie, 3-tier tie-breakers', () => {
  const room = makeRoomWithPlayers(4);
  const [p1, p2, p3, p4] = room.players;

  // Apples (K=20, Q=10):
  // p1: 1 apple + 1 golden_apple (x3) => effective 4 apples
  // p2: 2 apples + 1 green_apple (x2) => effective 4 apples
  // -> Tie for King! floor((20+10)/2) = 15 each, Queen cancelled (p3 with 2 apples gets 0)!
  p1.stand.legal = [makeCard('apple')];
  p1.stand.contraband = [makeCard('golden_apple')];

  p2.stand.legal = [makeCard('apple'), makeCard('apple')];
  p2.stand.contraband = [makeCard('green_apple')];

  p3.stand.legal = [makeCard('apple'), makeCard('apple')];

  // Chickens (K=10, Q=5):
  // p4: 1 royal_rooster (x2) => 2 chickens (Sole King = 10)
  // p1 & p2 & p3: 1 chicken each => 3-way Queen tie: floor(5/3) = 1 each!
  p4.stand.contraband = [makeCard('royal_rooster')];
  p1.stand.legal.push(makeCard('chicken'));
  p2.stand.legal.push(makeCard('chicken'));
  p3.stand.legal.push(makeCard('chicken'));

  // Set exact golds to test tie-breaker #2 (legal card count) & #3 (contraband card count)
  // p1 score: legal(2+4=6) + royal(6) + bonus(15+1=16) = 28 -> +72G = 100
  // p2 score: legal(2+2+4=8) + royal(4) + bonus(15+1=16) = 28 -> +72G = 100
  // p1 has 2 legal cards, p2 has 3 legal cards -> p2 beats p1 on Tie-Breaker #2!
  p1.gold = 72;
  p2.gold = 72;
  p3.gold = 0;
  p4.gold = 0;

  const result = calculateFinalScores(room);
  assert.equal(result.kingQueenAwards.apple.queenCancelled, true);
  assert.equal(result.kingQueenAwards.apple.kingPayout, 15);
  assert.equal(result.kingQueenAwards.chicken.kingPayout, 10);
  assert.equal(result.kingQueenAwards.chicken.queenPayout, 1);

  assert.equal(result.standings[0].playerId, 'p2');
  assert.equal(result.standings[0].totalScore, 100);
  assert.equal(result.standings[1].playerId, 'p1');
  assert.equal(result.standings[1].totalScore, 100);
  assert.equal(result.winners.length, 1);
  assert.equal(result.winners[0].playerId, 'p2');

  // Test Tie-Breaker #3 (same score & legal count, more contraband wins)
  const roomTie = makeRoomWithPlayers(3);
  roomTie.players[0].gold = 50;
  roomTie.players[0].stand.legal = [makeCard('apple')]; // val 2
  roomTie.players[0].stand.contraband = [makeCard('crossbow')]; // val 9 -> 1 contraband
  roomTie.players[1].gold = 47;
  roomTie.players[1].stand.legal = [makeCard('apple')]; // val 2
  roomTie.players[1].stand.contraband = [makeCard('pepper'), makeCard('pepper')]; // val 12 -> 2 contraband (same total 61 + tie bonus!)
  roomTie.players[2].gold = 0;

  const tieRes = calculateFinalScores(roomTie);
  assert.equal(tieRes.standings[0].totalScore, tieRes.standings[1].totalScore);
  assert.equal(tieRes.standings[0].legalGoodsCardCount, tieRes.standings[1].legalGoodsCardCount);
  assert.equal(tieRes.standings[0].playerId, 'p2'); // 2 contraband > 1 contraband
});

// ---------------------------------------------------------------------------
// 8. Anti-Cheat State Serializer
// ---------------------------------------------------------------------------
test('8. Anti-Cheat Serializer: never leaks other players hand, bag.cards, stand.contraband, or tokens', () => {
  const room = makeRoomWithPlayers(4, { enableBlackMarket: true });
  startGame(room);

  fastForwardToInspection(room, (_r, [m1, m2]) => {
    m1.stand.contraband = [makeCard('silk')];
    m1.stand.blackMarket = [{ ...MASTER_DATA.cards.blackMarket[0], uid: 'bm_secret' }];
    m2.stand.contraband = [makeCard('crossbow')];
  });

  const sheriffView = serializeStateForPlayer(room, 'p1');
  const rawJson = JSON.stringify(sheriffView);

  // Never leak tokens or drawPile cards
  assert.ok(!rawJson.includes('tok1'));
  assert.ok(!rawJson.includes('tok2'));
  assert.ok(!rawJson.includes('bm_secret'));

  const selfView = sheriffView.players.find((p) => p.id === 'p1');
  const m1View = sheriffView.players.find((p) => p.id === 'p2');
  const m2View = sheriffView.players.find((p) => p.id === 'p3');

  assert.ok(Array.isArray(selfView.hand));
  assert.equal(m1View.hand, null);
  assert.equal(m1View.bag.cards, null);
  assert.equal(m1View.bag.count, m1View.bag.declaration.count);
  assert.equal(m1View.stand.contraband, null);
  assert.equal(m1View.stand.hiddenContrabandCount, 1);
  assert.equal(m1View.stand.blackMarket, null);
  assert.equal(m1View.stand.hiddenBlackMarketCount, 1);
  assert.equal(m2View.stand.contraband, null);

  // Owner CAN see their own hand, bag.cards, contraband, and blackMarket
  const m1SelfView = serializeStateForPlayer(room, 'p2').players.find((p) => p.id === 'p2');
  assert.ok(Array.isArray(m1SelfView.hand));
  assert.ok(Array.isArray(m1SelfView.bag.cards));
  assert.equal(m1SelfView.stand.contraband.length, 1);
  assert.equal(m1SelfView.stand.blackMarket.length, 1);
});

// ---------------------------------------------------------------------------
// 9. 1st Ed Dual Discard Mode + Full 6-Player Bot Simulation to Game Over
// ---------------------------------------------------------------------------
test('9. 1st Ed Dual Discard flow & full 6-player Bot simulation completes all 9 rounds cleanly', () => {
  // Verify 1st Ed dual discard exact flow
  const room1st = makeRoomWithPlayers(4, { marketMode: '1st_ed_dual' });
  startGame(room1st);
  assert.equal(room1st.discardPileA.length, 5);
  assert.equal(room1st.discardPileB.length, 5);
  const firstMerchantId = room1st.marketTurnPlayerId;
  const firstMerchant = room1st.players.find((p) => p.id === firstMerchantId);
  const setAsideUids = [firstMerchant.hand[0].uid, firstMerchant.hand[1].uid];
  setAsideMarket1stEd(room1st, firstMerchantId, setAsideUids);
  assert.equal(room1st.market1stEdStep, 'DRAW');
  assert.equal(room1st.marketDrawsRemaining, 2);
  drawMarket1stEd(room1st, firstMerchantId, 'DISCARD_A');
  assert.equal(room1st.discardPileA.length, 4);
  drawMarket1stEd(room1st, firstMerchantId, 'DRAW');
  assert.equal(room1st.market1stEdStep, 'PLACE');
  placeMarket1stEd(room1st, firstMerchantId, 'DISCARD_B', setAsideUids[0]);
  assert.equal(room1st.discardPileB.length, 7);
  assert.equal(room1st.discardPileB[room1st.discardPileB.length - 1].uid, setAsideUids[0]);

  // Simulate full 6-player game with Royal + Black Market + Bots from Round 1 to GAME_OVER_SCORING
  const room6 = makeRoomWithPlayers(6, { enableRoyalGoods: true, enableBlackMarket: true });
  startGame(room6);
  let safetySteps = 0;
  while (room6.phase !== 'GAME_OVER_SCORING' && safetySteps < 2000) {
    let progressed = false;
    for (const p of room6.players) {
      if (runSingleActionForPlayer(room6, p.id)) {
        progressed = true;
        break;
      }
    }
    if (!progressed && room6.phase === 'BOOTY_DISTRIBUTION') {
      resolveBootyTimeout(room6);
      progressed = true;
    }
    assert.ok(progressed, `Simulation stalled at round ${room6.round} phase ${room6.phase}`);
    safetySteps += 1;
  }
  assert.equal(room6.phase, 'GAME_OVER_SCORING');
  assert.equal(room6.round, 9);
  assert.ok(room6.finalScoring);
  assert.equal(room6.finalScoring.standings.length, 6);
  assert.ok(room6.finalScoring.winners.length >= 1);
});

// ---------------------------------------------------------------------------
// 10. Interactive Click-to-Flip Inspection Reveal + Zero-Spoiler Anti-Cheat
// ---------------------------------------------------------------------------
test('10. Interactive Click-to-Flip Reveal: masks unflipped cards, prevents non-inspector flips, settles on final card', () => {
  const room = makeRoomWithPlayers(4);
  startGame(room);

  fastForwardToInspection(room, (_r, [m1, m2, m3]) => {
    const a1 = makeCard('apple'), cb1 = makeCard('silk');
    m1.hand.push(a1, cb1);
    m1._testBagUids = [a1.uid, cb1.uid];
    m1._testDeclare = 'apple';
    m2._testBagUids = [m2.hand[0].uid];
    m3._testBagUids = [m3.hand[0].uid];
  });

  const sheriff = room.players[0];
  const m1 = room.players[1];
  const m2 = room.players[2];

  resolveBagInspect(room, sheriff.id, m1.id, null, null, { interactiveReveal: true });
  assert.equal(room.phase, 'INSPECTION_REVEAL');
  assert.equal(sheriff.gold, 50); // Zero spoiler: gold unchanged before flipping!
  assert.equal(m1.gold, 50);

  // Serializer strictly masks both unflipped cards from Sheriff & other players
  const beforeView = serializeStateForPlayer(room, sheriff.id);
  assert.equal(beforeView.activeInspection.slots.length, 2);
  assert.equal(beforeView.activeInspection.slots[0].flipped, false);
  assert.equal(beforeView.activeInspection.slots[0].card, null);
  assert.equal(beforeView.activeInspection.slots[1].card, null);
  assert.equal(beforeView.activeInspection.isTruthful, null);

  // Non-inspector cannot flip cards
  assert.throws(() => flipInspectionCard(room, m2.id, { index: 0 }), GameRuleError);

  // Sheriff flips card index 1 first (any order!)
  flipInspectionCard(room, sheriff.id, { index: 1 });
  const midView = serializeStateForPlayer(room, sheriff.id);
  assert.equal(midView.activeInspection.slots[1].flipped, true);
  assert.ok(midView.activeInspection.slots[1].card !== null);
  assert.equal(midView.activeInspection.slots[0].flipped, false);
  assert.equal(midView.activeInspection.slots[0].card, null);
  assert.equal(midView.activeInspection.allFlipped, false);
  assert.equal(sheriff.gold, 50); // Still not settled until final card flipped!

  // Sheriff flips last card (index 0) -> settles immediately while keeping verdict overlay open
  flipInspectionCard(room, sheriff.id, { index: 0 });
  const doneView = serializeStateForPlayer(room, sheriff.id);
  assert.equal(doneView.activeInspection.allFlipped, true);
  assert.equal(doneView.activeInspection.isTruthful, false);
  assert.equal(doneView.activeInspection.totalPenalty, 4); // silk penalty = 4
  assert.equal(sheriff.gold, 54);
  assert.equal(m1.gold, 46);
  assert.equal(room.phase, 'INSPECTION_REVEAL');

  // Finish reveal -> returns smoothly to PHASE_4_INSPECTION
  finishInspectionReveal(room, sheriff.id);
  assert.equal(room.phase, 'PHASE_4_INSPECTION');
  assert.equal(room.activeInspection, null);
});
