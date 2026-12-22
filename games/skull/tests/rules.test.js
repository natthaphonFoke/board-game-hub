import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  DISC_TYPES,
  PHASES,
  createGame,
  getLegalActions,
  getPlayer,
  getTotalDiscsOnTable,
  placeDisc,
  placeBid,
  passBid,
  revealDisc,
  discardOwnDisc,
  discardOpponentDisc,
  chooseNextStarter,
  startNextRound,
} from '../src/engine/skullEngine.js';
import { chooseBotAction } from '../src/engine/aiBot.js';
import { RoomManager, sanitizeGameState } from '../src/engine/roomManager.js';

function make3PlayerGame(starterIdx = 0) {
  return createGame(
    [
      { id: 'p1', name: 'Alice' },
      { id: 'p2', name: 'Bob' },
      { id: 'p3', name: 'Carol' },
    ],
    { startingPlayerIndex: starterIdx },
  );
}

function findDiscIndex(state, playerId, discType) {
  const p = getPlayer(state, playerId);
  const idx = p.hand.findIndex((d) => d.type === discType);
  assert.notEqual(idx, -1, `Expected ${playerId} to have a ${discType} in hand`);
  return idx;
}

describe('Skull Official Rules — Setup & Components', () => {
  it('enforces 3 to 6 players', () => {
    assert.throws(() => createGame([{ name: 'A' }, { name: 'B' }]));
    assert.throws(() =>
      createGame(Array.from({ length: 7 }, (_, i) => ({ name: `P${i}` }))),
    );
    const g6 = createGame(Array.from({ length: 6 }, (_, i) => ({ name: `P${i}` })));
    assert.equal(g6.players.length, 6);
  });

  it('gives each player exactly 3 Flowers, 1 Skull, 0 points, and unique clan', () => {
    const g = createGame([
      { name: 'P1' },
      { name: 'P2' },
      { name: 'P3' },
      { name: 'P4' },
    ]);
    const clans = new Set();
    for (const p of g.players) {
      assert.equal(p.points, 0);
      assert.equal(p.eliminated, false);
      assert.equal(p.hand.length, 4);
      assert.equal(p.hand.filter((d) => d.type === DISC_TYPES.FLOWER).length, 3);
      assert.equal(p.hand.filter((d) => d.type === DISC_TYPES.SKULL).length, 1);
      assert.equal(p.stack.length, 0);
      clans.add(p.clanId);
    }
    assert.equal(clans.size, 4);
  });
});

describe('Skull Official Rules — Initial Placement & Play-or-Bid', () => {
  it('requires every active player to place 1 disc before bidding can begin', () => {
    let s = make3PlayerGame(0);
    assert.equal(s.phase, PHASES.INITIAL_PLACE);
    assert.throws(() => placeBid(s, 'p1', 1));

    s = placeDisc(s, 'p1', findDiscIndex(s, 'p1', DISC_TYPES.FLOWER));
    assert.equal(s.phase, PHASES.INITIAL_PLACE);
    assert.equal(s.currentPlayerId, 'p2');

    s = placeDisc(s, 'p2', findDiscIndex(s, 'p2', DISC_TYPES.FLOWER));
    assert.equal(s.phase, PHASES.INITIAL_PLACE);
    assert.equal(s.currentPlayerId, 'p3');

    s = placeDisc(s, 'p3', findDiscIndex(s, 'p3', DISC_TYPES.SKULL));
    assert.equal(s.phase, PHASES.PLAY_OR_BID);
    assert.equal(s.currentPlayerId, 'p1');
    assert.equal(getTotalDiscsOnTable(s), 3);
  });

  it('forces a player to bid when their hand is empty in PLAY_OR_BID', () => {
    let s = make3PlayerGame(0);
    // Initial place (1 each)
    s = placeDisc(s, 'p1', 0);
    s = placeDisc(s, 'p2', 0);
    s = placeDisc(s, 'p3', 0);
    // Place remaining 3 discs each
    for (let round = 0; round < 3; round += 1) {
      s = placeDisc(s, 'p1', 0);
      s = placeDisc(s, 'p2', 0);
      s = placeDisc(s, 'p3', 0);
    }
    assert.equal(s.currentPlayerId, 'p1');
    assert.equal(getPlayer(s, 'p1').hand.length, 0);

    const legal = getLegalActions(s);
    assert.equal(legal.mustBid, true);
    assert.equal(legal.canPlaceDiscs.length, 0);
    assert.throws(() => placeDisc(s, 'p1', 0));

    // Must bid
    s = placeBid(s, 'p1', 3);
    assert.equal(s.phase, PHASES.BIDDING);
  });
});

describe('Skull Official Rules — Bidding & Auction', () => {
  it('auto-wins auction immediately when bidding exact maximum discs on table', () => {
    let s = make3PlayerGame(0);
    s = placeDisc(s, 'p1', findDiscIndex(s, 'p1', DISC_TYPES.FLOWER));
    s = placeDisc(s, 'p2', findDiscIndex(s, 'p2', DISC_TYPES.FLOWER));
    s = placeDisc(s, 'p3', findDiscIndex(s, 'p3', DISC_TYPES.FLOWER));

    // Total on table = 3; p1 bids 3 -> immediate REVEALING!
    s = placeBid(s, 'p1', 3);
    assert.equal(s.phase, PHASES.REVEALING);
    assert.equal(s.challengerId, 'p1');
    assert.equal(s.currentBid, 3);
  });

  it('skips passed players and starts REVEALING when all others pass', () => {
    let s = make3PlayerGame(0);
    s = placeDisc(s, 'p1', findDiscIndex(s, 'p1', DISC_TYPES.FLOWER));
    s = placeDisc(s, 'p2', findDiscIndex(s, 'p2', DISC_TYPES.FLOWER));
    s = placeDisc(s, 'p3', findDiscIndex(s, 'p3', DISC_TYPES.FLOWER));
    s = placeDisc(s, 'p1', findDiscIndex(s, 'p1', DISC_TYPES.FLOWER)); // total 4

    s = placeBid(s, 'p2', 1);
    assert.equal(s.currentPlayerId, 'p3');
    s = passBid(s, 'p3');
    assert.equal(s.currentPlayerId, 'p1');
    s = placeBid(s, 'p1', 2);
    assert.equal(s.currentPlayerId, 'p2');
    // p2 cannot bid <= 2
    assert.throws(() => placeBid(s, 'p2', 2));
    s = passBid(s, 'p2');
    // Both p3 and p2 passed -> p1 becomes challenger!
    assert.equal(s.phase, PHASES.REVEALING);
    assert.equal(s.challengerId, 'p1');
    assert.equal(s.currentBid, 2);
  });
});

describe('Skull Official Rules — Revealing (Own Stack First & LIFO)', () => {
  it('enforces flipping ALL own discs top-to-bottom before touching any opponent stack', () => {
    let s = make3PlayerGame(0);
    // p1 places Skull at bottom, Flower on top
    s = placeDisc(s, 'p1', findDiscIndex(s, 'p1', DISC_TYPES.SKULL));
    s = placeDisc(s, 'p2', findDiscIndex(s, 'p2', DISC_TYPES.FLOWER));
    s = placeDisc(s, 'p3', findDiscIndex(s, 'p3', DISC_TYPES.FLOWER));
    s = placeDisc(s, 'p1', findDiscIndex(s, 'p1', DISC_TYPES.FLOWER));

    // p2 bids 1, p3 passes, p1 raises to 2, p2 passes -> p1 is challenger with 2 own discs
    s = placeBid(s, 'p2', 1);
    s = passBid(s, 'p3');
    s = placeBid(s, 'p1', 2);
    s = passBid(s, 'p2');

    assert.equal(s.phase, PHASES.REVEALING);
    // p1 CANNOT reveal p2 before clearing own stack!
    assert.throws(() => revealDisc(s, 'p1', 'p2'));

    // First flip on p1 reveals TOP disc (Flower)
    s = revealDisc(s, 'p1', 'p1');
    assert.equal(s.lastRevealed.discType, DISC_TYPES.FLOWER);
    assert.equal(s.revealedCount, 1);

    // STILL cannot reveal p2 because p1 has 1 unflipped disc left!
    assert.throws(() => revealDisc(s, 'p1', 'p2'));

    // Second flip on p1 reveals BOTTOM disc (Own Skull!) -> DISCARD_OWN!
    s = revealDisc(s, 'p1', 'p1');
    assert.equal(s.lastRevealed.discType, DISC_TYPES.SKULL);
    assert.equal(s.phase, PHASES.DISCARD_OWN);
  });

  it('allows revealing opponents after own stack is cleared and awards 1 point on success (2 points = win)', () => {
    let s = make3PlayerGame(0);
    // Round 1: all flowers, p1 bids 3 -> wins 1 point
    s = placeDisc(s, 'p1', findDiscIndex(s, 'p1', DISC_TYPES.FLOWER));
    s = placeDisc(s, 'p2', findDiscIndex(s, 'p2', DISC_TYPES.FLOWER));
    s = placeDisc(s, 'p3', findDiscIndex(s, 'p3', DISC_TYPES.FLOWER));
    s = placeBid(s, 'p1', 3);

    s = revealDisc(s, 'p1', 'p1');
    s = revealDisc(s, 'p1', 'p2');
    s = revealDisc(s, 'p1', 'p3');

    assert.equal(s.phase, PHASES.ROUND_END);
    assert.equal(getPlayer(s, 'p1').points, 1);
    assert.equal(s.nextRoundStarterId, 'p1');

    // Round 2: p1 starts again, wins 2nd point -> GAME_OVER!
    s = startNextRound(s);
    assert.equal(s.round, 2);
    assert.equal(s.currentPlayerId, 'p1');

    s = placeDisc(s, 'p1', findDiscIndex(s, 'p1', DISC_TYPES.FLOWER));
    s = placeDisc(s, 'p2', findDiscIndex(s, 'p2', DISC_TYPES.FLOWER));
    s = placeDisc(s, 'p3', findDiscIndex(s, 'p3', DISC_TYPES.FLOWER));
    s = placeBid(s, 'p1', 3);

    s = revealDisc(s, 'p1', 'p1');
    s = revealDisc(s, 'p1', 'p2');
    s = revealDisc(s, 'p1', 'p3');

    assert.equal(s.phase, PHASES.GAME_OVER);
    assert.equal(s.winnerId, 'p1');
    assert.equal(s.winReason, 'TWO_POINTS');
  });
});

describe('Skull Official Rules — Penalties, Secret Discards & Elimination', () => {
  it('hitting OPPONENT skull: skull owner blindly picks 1 disc from challenger & starts next round', () => {
    let s = make3PlayerGame(0);
    s = placeDisc(s, 'p1', findDiscIndex(s, 'p1', DISC_TYPES.FLOWER));
    s = placeDisc(s, 'p2', findDiscIndex(s, 'p2', DISC_TYPES.SKULL));
    s = placeDisc(s, 'p3', findDiscIndex(s, 'p3', DISC_TYPES.FLOWER));
    s = placeBid(s, 'p1', 3);

    s = revealDisc(s, 'p1', 'p1'); // Flower
    s = revealDisc(s, 'p1', 'p2', () => 0.5); // p2's Skull!

    assert.equal(s.phase, PHASES.DISCARD_OPPONENT);
    assert.equal(s.pendingDiscard.chooserId, 'p2');
    assert.equal(s.pendingDiscard.victimId, 'p1');
    assert.equal(s.pendingDiscard.hiddenCount, 4);

    // Wrong player cannot pick
    assert.throws(() => discardOpponentDisc(s, 'p1', 0));

    // p2 picks slot 1
    s = discardOpponentDisc(s, 'p2', 1);
    assert.equal(s.phase, PHASES.ROUND_END);
    assert.equal(getPlayer(s, 'p1').hand.length, 3);
    assert.equal(getPlayer(s, 'p1').discardedCount, 1);
    // Skull owner (p2) starts next round!
    assert.equal(s.nextRoundStarterId, 'p2');
  });

  it('hitting OWN skull: challenger chooses which own disc to discard & starts next round', () => {
    let s = make3PlayerGame(0);
    s = placeDisc(s, 'p1', findDiscIndex(s, 'p1', DISC_TYPES.SKULL));
    s = placeDisc(s, 'p2', findDiscIndex(s, 'p2', DISC_TYPES.FLOWER));
    s = placeDisc(s, 'p3', findDiscIndex(s, 'p3', DISC_TYPES.FLOWER));
    s = placeBid(s, 'p1', 3);

    s = revealDisc(s, 'p1', 'p1'); // Own Skull!
    assert.equal(s.phase, PHASES.DISCARD_OWN);
    assert.equal(s.pendingDiscard.chooserId, 'p1');

    // p1 explicitly chooses to discard a Flower (keeping their Skull!)
    const flowerIdx = findDiscIndex(s, 'p1', DISC_TYPES.FLOWER);
    s = discardOwnDisc(s, 'p1', flowerIdx);

    assert.equal(s.phase, PHASES.ROUND_END);
    assert.equal(getPlayer(s, 'p1').hand.length, 3);
    assert.equal(
      getPlayer(s, 'p1').hand.filter((d) => d.type === DISC_TYPES.SKULL).length,
      1,
    );
    assert.equal(s.nextRoundStarterId, 'p1');
  });

  it('eliminated by OWN skull: eliminated challenger chooses who starts next round', () => {
    let s = make3PlayerGame(0);
    // Reduce p1 to only 1 disc (their Skull) to test elimination edge case
    s.players[0].hand = [{ uid: 'p1-skull-last', type: DISC_TYPES.SKULL }];
    s.players[0].discardedCount = 3;

    s = placeDisc(s, 'p1', 0);
    s = placeDisc(s, 'p2', findDiscIndex(s, 'p2', DISC_TYPES.FLOWER));
    s = placeDisc(s, 'p3', findDiscIndex(s, 'p3', DISC_TYPES.FLOWER));
    s = placeBid(s, 'p1', 3);

    s = revealDisc(s, 'p1', 'p1'); // Hits own last disc (Skull)!
    assert.equal(getPlayer(s, 'p1').eliminated, true);
    assert.equal(s.phase, PHASES.CHOOSE_NEXT_STARTER);
    assert.equal(s.pendingStarterChooserId, 'p1');

    // Cannot pick eliminated player
    assert.throws(() => chooseNextStarter(s, 'p1', 'p1'));

    // p1 picks p3 to start next round
    s = chooseNextStarter(s, 'p1', 'p3');
    assert.equal(s.phase, PHASES.ROUND_END);
    assert.equal(s.nextRoundStarterId, 'p3');

    // Start next round: only p2 and p3 participate
    s = startNextRound(s);
    assert.equal(s.currentPlayerId, 'p3');
    s = placeDisc(s, 'p3', 0);
    assert.equal(s.currentPlayerId, 'p2');
    s = placeDisc(s, 'p2', 0);
    assert.equal(s.phase, PHASES.PLAY_OR_BID);
    assert.equal(s.currentPlayerId, 'p3');
  });

  it('wins immediately by LAST_SURVIVOR when all other players are eliminated', () => {
    let s = make3PlayerGame(0);
    s.players[2].eliminated = true;
    s.players[2].hand = [];
    s.players[0].hand = [{ uid: 'p1-last-flower', type: DISC_TYPES.FLOWER }];

    s = placeDisc(s, 'p1', 0);
    s = placeDisc(s, 'p2', findDiscIndex(s, 'p2', DISC_TYPES.SKULL));
    s = placeBid(s, 'p1', 2);

    s = revealDisc(s, 'p1', 'p1'); // Flower
    s = revealDisc(s, 'p1', 'p2'); // p2's Skull -> p1 loses last disc -> eliminated!

    assert.equal(getPlayer(s, 'p1').eliminated, true);
    assert.equal(s.phase, PHASES.GAME_OVER);
    assert.equal(s.winnerId, 'p2');
    assert.equal(s.winReason, 'LAST_SURVIVOR');
  });
});

describe('Skull Full AI Simulation Fuzz Tests (3 to 6 players)', () => {
  it('completes 25 full random AI games across 3, 4, 5, and 6 players without illegal states or deadlocks', () => {
    for (let gameNum = 0; gameNum < 25; gameNum += 1) {
      const numPlayers = 3 + (gameNum % 4); // 3, 4, 5, 6
      const personalities = ['cautious', 'balanced', 'bold'];
      const configs = Array.from({ length: numPlayers }, (_, i) => ({
        id: `bot${i + 1}`,
        name: `Bot ${i + 1}`,
        isBot: true,
        personality: personalities[i % personalities.length],
      }));

      let seed = 12345 + gameNum * 997;
      const rng = () => {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      };

      let s = createGame(configs, { rng });
      let steps = 0;
      const MAX_STEPS = 2000;

      while (s.phase !== PHASES.GAME_OVER && steps < MAX_STEPS) {
        steps += 1;
        if (s.phase === PHASES.ROUND_END) {
          s = startNextRound(s);
          continue;
        }

        const legal = getLegalActions(s);
        const move = chooseBotAction(s, rng);
        assert.ok(move, `Bot must return a move in phase ${s.phase}`);

        switch (move.action) {
          case 'placeDisc':
            s = placeDisc(s, legal.actorId, move.discIndex);
            break;
          case 'placeBid':
            s = placeBid(s, legal.actorId, move.bidAmount);
            break;
          case 'passBid':
            s = passBid(s, legal.actorId);
            break;
          case 'revealDisc':
            s = revealDisc(s, legal.actorId, move.targetPlayerId, rng);
            break;
          case 'discardOwnDisc':
            s = discardOwnDisc(s, legal.actorId, move.discIndex);
            break;
          case 'discardOpponentDisc':
            s = discardOpponentDisc(s, legal.actorId, move.hiddenSlotIndex);
            break;
          case 'chooseNextStarter':
            s = chooseNextStarter(s, legal.actorId, move.chosenStarterId);
            break;
          default:
            assert.fail(`Unknown bot action: ${move.action}`);
        }
      }

      assert.equal(s.phase, PHASES.GAME_OVER, `Game ${gameNum} did not finish within ${MAX_STEPS} steps`);
      assert.ok(s.winnerId, `Game ${gameNum} must have a winner`);
      assert.ok(['TWO_POINTS', 'LAST_SURVIVOR'].includes(s.winReason));
    }
  });
});

describe('Skull Online Multiplayer — Rooms, Turn Auth & Anti-Cheat Sanitization', () => {
  it('creates rooms, lets friends join, enforces host-only start, and supports reconnection', () => {
    const rm = new RoomManager({ botDelayMs: 10, botRevealDelayMs: 10 });
    const host = rm.createOrJoinRoom('SKULL1', 'Alice');
    assert.equal(host.room.roomId, 'SKULL1');
    assert.equal(host.room.hostId, host.member.id);

    const p2 = rm.createOrJoinRoom('SKULL1', 'Bob');
    assert.equal(p2.reconnected, false);
    assert.equal(host.room.members.length, 2);

    // Non-host cannot start or add bot
    assert.throws(() => rm.addBot('SKULL1', p2.member.token), /HOST_ONLY/);
    assert.throws(() => rm.startGame('SKULL1', p2.member.token), /HOST_ONLY/);

    // Cannot start with only 2 players
    assert.throws(() => rm.startGame('SKULL1', host.member.token), /NEED_3_TO_6_PLAYERS/);

    // Third friend joins
    const p3 = rm.createOrJoinRoom('SKULL1', 'Carol');
    assert.equal(host.room.members.length, 3);

    // Host starts game
    rm.startGame('SKULL1', host.member.token);
    assert.equal(host.room.game.phase, PHASES.INITIAL_PLACE);

    // Reconnection with saved token works even after game started
    const reconn = rm.createOrJoinRoom('SKULL1', 'Bob', p2.member.token);
    assert.equal(reconn.reconnected, true);
    assert.equal(reconn.member.id, p2.member.id);

    // New stranger cannot join mid-game
    assert.throws(() => rm.createOrJoinRoom('SKULL1', 'Intruder'), /GAME_ALREADY_STARTED/);
  });

  it('strictly hides opponents hands, unflipped stack faces, and secret discards per viewer', () => {
    const rm = new RoomManager({ botDelayMs: 10, botRevealDelayMs: 10 });
    const p1 = rm.createOrJoinRoom('SEC99', 'Alice');
    const p2 = rm.createOrJoinRoom('SEC99', 'Bob');
    const p3 = rm.createOrJoinRoom('SEC99', 'Carol');
    rm.startGame('SEC99', p1.member.token);

    const starterId = p1.room.game.currentPlayerId;
    const starter = [p1, p2, p3].find((x) => x.member.id === starterId);
    const other = [p1, p2, p3].find((x) => x.member.id !== starterId);

    // Wrong player cannot act
    assert.throws(
      () => rm.performAction('SEC99', other.member.token, { action: 'placeDisc', discIndex: 0 }),
      /NOT_YOUR_TURN/,
    );

    // Starter places a disc
    rm.performAction('SEC99', starter.member.token, { action: 'placeDisc', discIndex: 0 });

    const viewForOther = sanitizeGameState(p1.room.game, other.member.id);
    const selfInView = viewForOther.players.find((p) => p.id === other.member.id);
    const starterInView = viewForOther.players.find((p) => p.id === starter.member.id);

    // Viewer sees own hand disc types
    assert.ok(selfInView.hand.every((d) => d.type === DISC_TYPES.FLOWER || d.type === DISC_TYPES.SKULL));
    // Viewer NEVER sees opponent hand disc types
    assert.ok(starterInView.hand.every((d) => d.hidden === true && d.type === undefined));
    // Viewer NEVER sees unflipped stack disc type
    assert.equal(starterInView.stack.length, 1);
    assert.equal(starterInView.stack[0].revealed, false);
    assert.equal(starterInView.stack[0].type, undefined);
  });
});
