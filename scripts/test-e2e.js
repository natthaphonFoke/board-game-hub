#!/usr/bin/env node
'use strict';

const assert = require('assert');
const http = require('http');
const { spawn } = require('child_process');
const path = require('path');
const { io } = require('socket.io-client');
const engine = require('../gameEngine');

const TEST_PORT = 3097;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

function httpGet(urlPath) {
  return new Promise((resolve, reject) => {
    http.get(BASE_URL + urlPath, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject);
  });
}

function httpDelete(urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(BASE_URL + urlPath, { method: 'DELETE' }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

function connectClient() {
  return new Promise((resolve, reject) => {
    const sock = io(BASE_URL, { transports: ['websocket'], forceNew: true });
    const stateBox = { latest: null };
    sock.on('room:state', (st) => { stateBox.latest = st; });
    sock.on('connect', () => resolve({ sock, stateBox }));
    sock.on('connect_error', reject);
  });
}

function emitAck(sock, event, payload = {}) {
  return new Promise((resolve) => sock.emit(event, payload, (res) => resolve(res)));
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function runUnitTests() {
  console.log('=== PART A: VTT STRICT RULES UNIT TESTS ===');
  // 1. Setup tile counts for 3, 4, 5, 6 players
  const expected = { 3: [2, 0], 4: [1, 2], 5: [1, 1], 6: [1, 0] };
  for (const [nStr, [perP, free]] of Object.entries(expected)) {
    const n = Number(nStr);
    const s = engine.createInitialRoomState('U_' + n);
    for (let i = 0; i < n; i++) {
      const id = 'p' + (i + 1);
      s.players[id] = { id, name: 'P' + (i + 1), color: '#fff', seatIndex: i, connected: true, isHost: i === 0, cash: { 1: 0, 2: 0, 5: 0, 10: 0 } };
      s.playerOrder.push(id);
    }
    engine.runAutoSetup(s, 'Host');
    assert.strictEqual(s.bossSpaceIndex, -1, 'Pawn starts at Start (-1)');
    assert.strictEqual(Object.values(s.investorOwners).filter((o) => o === null).length, free, `${n}p unassigned tiles`);
    for (const pid of s.playerOrder) {
      assert.strictEqual(Object.values(s.investorOwners).filter((o) => o === pid).length, perP, `${n}p player tiles`);
      assert.strictEqual(engine.getPlayerHandCount(s, pid), 5, 'Starts with 5 cards');
    }
  }
  // 2. Skip closed spaces permanently (Space 2 -> skip closed 3,4 -> roll 2 lands on Space 6!)
  const sm = engine.createInitialRoomState('MOVE');
  const sp1 = engine.moveBossPawnSkippingClosed(sm, 2);
  assert.strictEqual(sp1.spaceNumber, 2, 'First roll 2 from Start -> Space 2');
  sm.closedSpaces[2] = 1;
  sm.closedSpaces[3] = 2;
  const sp2 = engine.moveBossPawnSkippingClosed(sm, 2);
  assert.strictEqual(sp2.spaceNumber, 6, 'Roll 2 skipping closed 3,4 -> Space 6');

  // 3. Hand Cycling (12 -> draw 3 -> 15) + Mid-draw reshuffle
  const sh = engine.createInitialRoomState('HAND');
  sh.players.p1 = { id: 'p1', name: 'P1', color: '#fff', seatIndex: 0, connected: true, isHost: true, cash: { 1: 0, 2: 0, 5: 0, 10: 0 } };
  sh.playerOrder.push('p1');
  engine.drawCardsForPlayer(sh, 'p1', 12);
  assert.strictEqual(engine.getPlayerHandCount(sh, 'p1'), 12);
  const moved = sh.deckOrder.splice(1);
  for (const cid of moved) { sh.objects[cid].zone = 'discard'; sh.discardOrder.push(cid); }
  const dr = engine.drawCardsForPlayer(sh, 'p1', 3);
  assert.strictEqual(dr.drawn, 3);
  assert.strictEqual(dr.reshuffled, true);
  assert.strictEqual(engine.getPlayerHandCount(sh, 'p1'), 15, 'Hand Cycling allows 15 before discarding down to 12');

  // 4. Co-Champions Tie
  const st = engine.createInitialRoomState('TIE');
  st.players.p1 = { id: 'p1', name: 'A', color: '#f00', seatIndex: 0, connected: true, isHost: true, cash: { 10: 2, 5: 0, 2: 0, 1: 0 } };
  st.players.p2 = { id: 'p2', name: 'B', color: '#0f0', seatIndex: 1, connected: true, isHost: false, cash: { 10: 2, 5: 0, 2: 0, 1: 0 } };
  st.playerOrder.push('p1', 'p2');
  engine.finalizeGameAndComputeWinners(st);
  assert.strictEqual(st.winners.length, 2, 'Tied top cash -> Co-Champions');

  // 5. Real STOP! & Counter-STOP! Resolution Stack (Travel, Boss, Recruitment)
  const sr = engine.createInitialRoomState('STOP_CHAIN');
  sr.players.p1 = { id: 'p1', name: 'Alice', color: '#f00', seatIndex: 0, connected: true, isHost: true, cash: { 1: 0, 2: 0, 5: 0, 10: 0 } };
  sr.players.p2 = { id: 'p2', name: 'Bob', color: '#0f0', seatIndex: 1, connected: true, isHost: false, cash: { 1: 0, 2: 0, 5: 0, 10: 0 } };
  sr.players.p3 = { id: 'p3', name: 'Charlie', color: '#00f', seatIndex: 2, connected: true, isHost: false, cash: { 1: 0, 2: 0, 5: 0, 10: 0 } };
  sr.playerOrder.push('p1', 'p2', 'p3');
  sr.investorOwners = { investor_W: 'p1', investor_S: 'p2', investor_C: 'p3', investor_D: null, investor_L: null, investor_G: null };
  sr.turnState = {
    ...engine.createDefaultTurnState(),
    phase: 'negotiation',
    initialBossId: 'p1',
    currentBossId: 'p1',
    initialInvestorOwners: { ...sr.investorOwners },
    actionStack: [
      { id: 'act_1', seq: 1, type: 'TRAVEL_SPECIFIC', cardIds: [], actorId: 'p2', actorName: 'Bob', label: 'Travel A', targetInvestorId: 'investor_W', targetInvestorCode: 'A' },
      { id: 'act_2', seq: 2, type: 'IM_THE_BOSS', cardIds: [], actorId: 'p2', actorName: 'Bob', label: 'Boss' },
      { id: 'act_3', seq: 3, type: 'RECRUITMENT', cardIds: [], actorId: 'p3', actorName: 'Charlie', label: 'Rec A', targetInvestorId: 'investor_W', targetInvestorCode: 'A', prevOwnerId: 'p1' },
    ],
    actionSeq: 3,
  };
  engine.recomputeDealEffects(sr);
  assert.strictEqual(sr.turnState.travelingClans.includes('investor_W'), true, 'Travel A active');
  assert.strictEqual(sr.turnState.currentBossId, 'p2', 'Boss stolen by Bob');
  assert.strictEqual(sr.investorOwners.investor_W, 'p3', 'Recruitment transferred A to Charlie');

  // STOP Travel A -> A is immediately usable again!
  sr.turnState.actionStack.push({ id: 'act_4', seq: 4, type: 'STOP', cardIds: [], actorId: 'p1', actorName: 'Alice', label: 'STOP Travel A', targetActionId: 'act_1' });
  engine.recomputeDealEffects(sr);
  assert.strictEqual(sr.turnState.travelingClans.includes('investor_W'), false, 'STOP cancels Travel A -> immediately usable!');

  // Counter-STOP the STOP -> Travel A reactivates!
  sr.turnState.actionStack.push({ id: 'act_5', seq: 5, type: 'STOP', cardIds: [], actorId: 'p2', actorName: 'Bob', label: 'STOP STOP', targetActionId: 'act_4' });
  engine.recomputeDealEffects(sr);
  assert.strictEqual(sr.turnState.travelingClans.includes('investor_W'), true, 'Counter-STOP reactivates Travel A!');

  // STOP Boss & STOP Recruitment -> revert Boss to p1 & revert investor_W to p1!
  sr.turnState.actionStack.push(
    { id: 'act_6', seq: 6, type: 'STOP', cardIds: [], actorId: 'p1', actorName: 'Alice', label: 'STOP Boss', targetActionId: 'act_2' },
    { id: 'act_7', seq: 7, type: 'STOP', cardIds: [], actorId: 'p1', actorName: 'Alice', label: 'STOP Rec', targetActionId: 'act_3' }
  );
  engine.recomputeDealEffects(sr);
  assert.strictEqual(sr.turnState.currentBossId, 'p1', 'STOP Boss reverts Boss back to Alice');
  assert.strictEqual(sr.investorOwners.investor_W, 'p1', 'STOP Recruitment returns tile to Alice');

  // 6. Spacious Play Arena slot allocation & tidyArenaObjects (never overlaps main board!)
  const arenaRoom = engine.createInitialRoomState('ARENA1');
  const sampleCards = Object.values(arenaRoom.objects).filter((o) => o.type === 'card').slice(0, 6);
  sampleCards.forEach((c, idx) => {
    const slot = engine.findOpenArenaSlot(arenaRoom, idx < 3 ? 'staged' : 'active', [c.id]);
    c.zone = 'table';
    c.used = idx >= 3;
    c.x = slot.x;
    c.y = slot.y;
    assert.ok(slot.x >= 45 && slot.x <= 82, 'Card placed inside right-center Play Arena (never on Main Board)');
  });
  // Clump cards artificially, then tidy
  sampleCards.forEach((c) => { c.x = 50; c.y = 50; });
  const tidiedCount = engine.tidyArenaObjects(arenaRoom);
  assert.strictEqual(tidiedCount, 6, 'tidyArenaObjects counts all 6 tabletop cards');
  const stagedCoords = sampleCards.slice(0, 3);
  const activeCoords = sampleCards.slice(3, 6);
  assert.ok(stagedCoords.every((c) => c.y < 52), 'Tidied staged cards stay in top Staging sub-zone');
  assert.ok(activeCoords.every((c) => c.y > 55), 'Tidied active cards stay in bottom Active sub-zone');
  assert.strictEqual(new Set(stagedCoords.map((c) => `${c.x},${c.y}`)).size, 3, 'Tidied staged cards have distinct non-overlapping slots');
  assert.strictEqual(new Set(activeCoords.map((c) => `${c.x},${c.y}`)).size, 3, 'Tidied active cards have distinct non-overlapping slots');

  console.log('  ✓ All VTT strict unit tests passed!');
}

const fs = require('fs');
const os = require('os');

function httpPostJson(urlPath, payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload || {});
    const req = http.request(
      BASE_URL + urlPath,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
        },
      },
      (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      },
    );
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function runLiveTests() {
  console.log('\n=== PART B: LIVE UNIFIED HUB + I\'M THE BOSS! + SKULL E2E TESTS ===');
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bghub-test-'));
  const srv = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(TEST_PORT), DATA_DIR: tmpDataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Server timeout')), 8000);
    srv.stdout.on('data', (d) => { if (d.toString().includes('VTT Strict Rules Server running')) { clearTimeout(t); resolve(); } });
    srv.stderr.on('data', (d) => console.error(d.toString()));
  });

  const clients = [];
  try {
    for (const p of [
      '/',
      '/games/im-the-boss',
      '/games/skull/',
      '/games/skull/styles.css',
      '/games/skull/app.js',
      '/games/skull/engine/skullEngine.js',
      '/games/skull/assets/skull-calavera.jpg',
      '/games/sheriff-of-nottingham/',
      '/games/sheriff-of-nottingham/css/theme.css',
      '/games/sheriff-of-nottingham/js/app.js',
      '/games/sheriff-of-nottingham/js/ui.js',
      '/games/sheriff-of-nottingham/js/cardRenderer.js',
      '/games/sheriff-of-nottingham/js/audio.js',
      '/games/sheriff-of-nottingham/assets/cover.webp',
      '/games/sheriff-of-nottingham/assets/cards/apple.webp',
      '/games/sheriff-of-nottingham/assets/ui/sheriff_badge.webp',
      '/games/sheriff-of-nottingham/api/health',
      '/games/sheriff-of-nottingham/api/data',
      '/games/camel-up/',
      '/games/camel-up/styles.css',
      '/games/camel-up/js/app.js',
      '/games/camel-up/js/boardView.js',
      '/games/camel-up/js/audio.js',
      '/games/camel-up/assets/cover.webp',
      '/games/camel-up/assets/board_bg.webp',
      '/games/camel-up/assets/camels/camel_blue.webp',
      '/games/camel-up/assets/ui/pyramid.webp',
      '/games/camel-up/api/health',
      '/games/camel-up/api/data',
      '/api/health',
      '/api/games',
      '/api/manifest',
    ]) {
      const r = await httpGet(p);
      assert.strictEqual(r.status, 200, `${p} expected 200, got ${r.status}`);
    }

    // Verify Host Control Panel is accessible locally and strictly blocked behind proxy/tunnel headers
    const hostPage = await httpGet('/host');
    assert.strictEqual(hostPage.status, 200, '/host expected 200 from localhost');
    const hostStatus = JSON.parse((await httpGet('/api/host/status')).body);
    assert.strictEqual(hostStatus.ok, true, '/api/host/status expected ok: true');
    const blockedHost = await new Promise((resolve, reject) => {
      http.get(BASE_URL + '/api/host/status', { headers: { 'cf-connecting-ip': '203.0.113.10' } }, (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      }).on('error', reject);
    });
    assert.strictEqual(blockedHost, 403, '/api/host/status MUST block tunneled requests with 403');

    // Verify sub-games without trailing slash redirect cleanly preserving query string
    const skullRedirect = await httpGet('/games/skull?room=ABC123');
    assert.strictEqual(skullRedirect.status, 302, '/games/skull should redirect to trailing slash');
    assert.strictEqual(skullRedirect.headers.location, '/games/skull/?room=ABC123');

    const sheriffRedirect = await httpGet('/games/sheriff-of-nottingham?room=SHRF');
    assert.strictEqual(sheriffRedirect.status, 302, '/games/sheriff-of-nottingham should redirect to trailing slash');
    assert.strictEqual(sheriffRedirect.headers.location, '/games/sheriff-of-nottingham/?room=SHRF');

    const camelRedirect = await httpGet('/games/camel-up?room=CML1');
    assert.strictEqual(camelRedirect.status, 302, '/games/camel-up should redirect to trailing slash');
    assert.strictEqual(camelRedirect.headers.location, '/games/camel-up/?room=CML1');

    // Verify Hub registry lists I'm the Boss!, SKULL, Sheriff of Nottingham, and Camel Up as playable
    const gamesRes = JSON.parse((await httpGet('/api/games')).body);
    assert.strictEqual(gamesRes.some((g) => g.id === 'im-the-boss' && g.status === 'playable'), true);
    assert.strictEqual(gamesRes.some((g) => g.id === 'skull' && g.status === 'playable'), true);
    assert.strictEqual(gamesRes.some((g) => g.id === 'sheriff-of-nottingham' && g.status === 'playable'), true);
    assert.strictEqual(gamesRes.some((g) => g.id === 'camel-up' && g.status === 'playable'), true);

    const alice = await connectClient();
    const bob = await connectClient();
    const charlie = await connectClient();
    clients.push(alice, bob, charlie);
    const byId = {};

    const roomId = 'VTT' + Math.floor(100 + Math.random() * 900);
    const jA = await emitAck(alice.sock, 'room:join', { roomId, name: 'Alice' });
    const jB = await emitAck(bob.sock, 'room:join', { roomId, name: 'Bob' });
    const jC = await emitAck(charlie.sock, 'room:join', { roomId, name: 'Charlie' });
    byId[jA.playerId] = alice;
    byId[jB.playerId] = bob;
    byId[jC.playerId] = charlie;

    const setup = await emitAck(alice.sock, 'game:autoSetup', {});
    assert.strictEqual(setup.ok, true, 'Host Auto Setup succeeds');
    await sleep(80);
    assert.strictEqual(alice.stateBox.latest.investors.filter((i) => !i.ownerId).length, 0, '3p => 0 unassigned');

    // Play window guard: cannot play Influence card before rolling!
    const p1Id = alice.stateBox.latest.currentTurnPlayerId;
    const p1 = byId[p1Id];
    const playBeforeRoll = await emitAck(p1.sock, 'hand:playCard', { cardId: p1.stateBox.latest.myHand[0].id, x: 50, y: 50 });
    assert.strictEqual(playBeforeRoll.ok, false, 'Cannot play Influence card before rolling!');

    // Option A: Draw 3 -> advances turn immediately!
    const optA = await emitAck(p1.sock, 'turn:drawOptionA', {});
    assert.strictEqual(optA.ok && optA.drawn === 3, true, 'Option A draws 3');
    await sleep(80);
    assert.notStrictEqual(alice.stateBox.latest.currentTurnPlayerId, p1Id, 'Turn advances after Option A');

    // Option B: Roll & Open Deal -> Stage card (can take back to hand!) -> Re-stage & Activate (CANNOT take back!) -> Fail Deal!
    const p2Id = alice.stateBox.latest.currentTurnPlayerId;
    const p2 = byId[p2Id];
    const roll = await emitAck(p2.sock, 'dice:roll', {});
    assert.strictEqual(roll.ok, true, 'Option B roll succeeds');
    await sleep(80);

    // Find a directly-activatable card (CLAN or TRAVEL_SPECIFIC) in p2's hand
    const playableCard = p2.stateBox.latest.myHand.find(
      (c) => c.cardType === 'CLAN' || c.cardType === 'TRAVEL_SPECIFIC'
    );
    if (playableCard) {
      // 1. Stage card on table (activate: false by default) -> CAN return to hand!
      const stageRes = await emitAck(p2.sock, 'hand:playCard', { cardId: playableCard.id, x: 50, y: 50 });
      assert.strictEqual(stageRes.ok && stageRes.staged === true, true, 'Staging card during negotiation succeeds');
      await sleep(60);
      const returnRes = await emitAck(p2.sock, 'card:returnToHand', { cardId: playableCard.id });
      assert.strictEqual(returnRes.ok, true, 'Staged (unactivated) card CAN be returned to hand!');
      await sleep(60);

      // 2. Re-stage and manually activate -> CANNOT return to hand!
      const stageAgain = await emitAck(p2.sock, 'hand:playCard', { cardId: playableCard.id, x: 50, y: 50 });
      assert.strictEqual(stageAgain.ok, true);
      await sleep(60);
      const actRes = await emitAck(p2.sock, 'card:activate', { cardId: playableCard.id });
      assert.strictEqual(actRes.ok, true, 'Manual activation via card:activate succeeds');
      await sleep(60);
      await emitAck(p2.sock, 'object:lock', { objectId: playableCard.id });
      const takeBack = await emitAck(p2.sock, 'object:drop', { objectId: playableCard.id, x: 50, y: 95, toZone: 'hand' });
      assert.strictEqual(takeBack.ok, false, 'CRITICAL EDGE CASE #6: Activated card MUST NOT return to hand!');
    }

    // Fail Deal flow: Declare Fail (fail_pending) -> Confirm Fail (discards activated, keeps space open!)
    const declFail = await emitAck(p2.sock, 'deal:declareFail', {});
    assert.strictEqual(declFail.ok, true);
    await sleep(60);
    assert.strictEqual(alice.stateBox.latest.turnState.phase, 'fail_pending');
    const confFail = await emitAck(p2.sock, 'deal:confirmFail', {});
    assert.strictEqual(confFail.ok, true);
    await sleep(80);
    assert.strictEqual(Object.keys(alice.stateBox.latest.closedSpaces).length, 0, 'Failed deal keeps space open');

    // Turn 3: Roll -> Close Deal with direct Million-Baht split (amountsM, including 1M non-share increment!) -> Secret Cash paid + Space locked!
    const p3Id = alice.stateBox.latest.currentTurnPlayerId;
    const p3 = byId[p3Id];
    const otherId = [jA.playerId, jB.playerId, jC.playerId].find((id) => id !== p3Id);
    const otherClient = byId[otherId];
    await emitAck(p3.sock, 'dice:roll', {});
    await sleep(80);
    const sp = p3.stateBox.latest.currentSpace;
    const totalPotM = sp.shares * 2;
    const amountsM = { [jA.playerId]: 0, [jB.playerId]: 0, [jC.playerId]: 0 };
    amountsM[p3Id] = totalPotM - 1;
    amountsM[otherId] = 1;
    const closeRes = await emitAck(p3.sock, 'deal:closeCurrent', { amountsM });
    assert.strictEqual(closeRes.ok && closeRes.dealNumber === 1, true, 'Close Deal #1 with direct million-Baht split succeeds');
    await sleep(80);

    // Verify secret cash privacy & No Side Payments
    const p3Self = p3.stateBox.latest.players.find((p) => p.id === p3Id);
    const otherSelf = otherClient.stateBox.latest.players.find((p) => p.id === otherId);
    const p3OtherView = otherClient.stateBox.latest.players.find((p) => p.id === p3Id);
    assert.strictEqual(p3Self.cashTotal, totalPotM - 1, 'Boss received exact million-Baht payout');
    assert.strictEqual(otherSelf.cashTotal, 1, 'Partner received 1M Baht payout');
    assert.strictEqual(p3OtherView.cashTotal, undefined, 'Cash stays secret from others');
    const sidePay = await emitAck(p3.sock, 'bank:action', { action: 'transfer', denom: 1, targetPlayerId: jA.playerId });
    assert.strictEqual(sidePay.ok, false, 'No Side Payments strictly enforced!');

    // Verify mounted Skull room API + Socket.IO real-time sync + GET /state + cross-game Hub live room listing
    const skullCreate = await httpPostJson('/games/skull/api/rooms', { roomId: 'SKHUB1', name: 'Alice' });
    assert.strictEqual(skullCreate.status, 200, 'Skull room create expected 200');
    const skullData = JSON.parse(skullCreate.body);
    assert.strictEqual(skullData.roomId, 'SKHUB1');
    assert.ok(skullData.state.version >= 1, 'Skull state includes monotonic version');

    // Subscribe to Socket.IO /skull namespace and verify live push without manual refresh
    const skullSocket = io(`${BASE_URL}/skull`, { transports: ['websocket'] });
    const skullUpdates = [];
    await new Promise((resolve, reject) => {
      skullSocket.on('connect', () => {
        skullSocket.emit('skull:subscribe', { roomId: 'SKHUB1', token: skullData.token });
        resolve();
      });
      skullSocket.on('connect_error', reject);
    });
    skullSocket.on('skull:state', (payload) => skullUpdates.push(payload));
    clients.push({ sock: skullSocket });
    await sleep(60);

    const addBot1 = await httpPostJson('/games/skull/api/rooms/SKHUB1/add-bot', { token: skullData.token });
    const addBot2 = await httpPostJson('/games/skull/api/rooms/SKHUB1/add-bot', { token: skullData.token });
    assert.strictEqual(addBot1.status, 200);
    assert.strictEqual(addBot2.status, 200);
    const addBot2Json = JSON.parse(addBot2.body);
    assert.strictEqual(addBot2Json.state.members.length, 3, 'POST add-bot returns fresh state immediately');

    const skullStart = await httpPostJson('/games/skull/api/rooms/SKHUB1/start', { token: skullData.token });
    assert.strictEqual(skullStart.status, 200, 'Skull room start with 1 human + 2 bots succeeds');
    const skullStartJson = JSON.parse(skullStart.body);
    assert.ok(skullStartJson.state && skullStartJson.state.game, 'POST start returns fresh game state immediately');

    await sleep(100);
    assert.ok(
      skullUpdates.some((u) => u.game && u.members.length === 3),
      'Socket.IO /skull pushed live game state automatically',
    );

    // Verify GET /state?since=... returns unchanged=true for current version and unchanged=false for since=0
    const latestVer = skullUpdates[skullUpdates.length - 1].version;
    const stateSame = JSON.parse(
      (await httpGet(`/games/skull/api/rooms/SKHUB1/state?token=${encodeURIComponent(skullData.token)}&since=${latestVer}`)).body,
    );
    assert.strictEqual(stateSame.unchanged, true, 'GET /state returns unchanged=true when version matches');
    const stateFull = JSON.parse(
      (await httpGet(`/games/skull/api/rooms/SKHUB1/state?token=${encodeURIComponent(skullData.token)}&since=0`)).body,
    );
    assert.strictEqual(stateFull.unchanged, false, 'GET /state returns full state when since=0');
    assert.ok(stateFull.state && stateFull.state.game, 'GET /state includes sanitized game state');

    // Verify Sheriff of Nottingham live Socket.IO namespace + Hub room listing
    const sheriffSocket = io(`${BASE_URL}/sheriff-of-nottingham`, { transports: ['websocket'] });
    await new Promise((resolve, reject) => {
      sheriffSocket.on('connect', resolve);
      sheriffSocket.on('connect_error', reject);
    });
    clients.push({ sock: sheriffSocket });
    const shCreate = await emitAck(sheriffSocket, 'room:create', { name: 'Robin', color: 'red', roomCode: 'SHRF' });
    assert.strictEqual(shCreate.ok, true, 'Sheriff room:create should succeed');
    assert.strictEqual(shCreate.roomCode, 'SHRF');
    assert.strictEqual((await emitAck(sheriffSocket, 'room:add_bot', {})).ok, true, 'Sheriff add bot #1');
    assert.strictEqual((await emitAck(sheriffSocket, 'room:add_bot', {})).ok, true, 'Sheriff add bot #2');
    assert.strictEqual((await emitAck(sheriffSocket, 'room:start', {})).ok, true, 'Sheriff room:start with 3 players');

    // Verify Camel Up (2nd Ed) live Socket.IO namespace + Hub room listing
    const camelSocket = io(`${BASE_URL}/camel-up`, { transports: ['websocket'] });
    await new Promise((resolve, reject) => {
      camelSocket.on('connect', resolve);
      camelSocket.on('connect_error', reject);
    });
    clients.push({ sock: camelSocket });
    const cuCreate = await emitAck(camelSocket, 'room:create', { name: 'Foke', characterId: 'explorer', roomCode: 'CML1' });
    assert.strictEqual(cuCreate.ok, true, 'Camel Up room:create should succeed');
    assert.strictEqual(cuCreate.roomCode, 'CML1');
    assert.strictEqual((await emitAck(camelSocket, 'room:add_bot', {})).ok, true, 'Camel Up add bot #1');
    assert.strictEqual((await emitAck(camelSocket, 'room:add_bot', {})).ok, true, 'Camel Up add bot #2');
    assert.strictEqual((await emitAck(camelSocket, 'room:start', {})).ok, true, 'Camel Up room:start with 3 players');

    const hubRooms = JSON.parse((await httpGet('/api/rooms')).body);
    assert.strictEqual(hubRooms.some((r) => r.gameId === 'im-the-boss' && r.roomId === roomId), true, 'Hub lists active I\'m the Boss! room');
    const skullHubEntry = hubRooms.find((r) => r.gameId === 'skull' && r.roomId === 'SKHUB1');
    assert.ok(skullHubEntry, 'Hub lists active Skull room');
    assert.strictEqual(skullHubEntry.route, '/games/skull/?room=SKHUB1');
    const sheriffHubEntry = hubRooms.find((r) => r.gameId === 'sheriff-of-nottingham' && r.roomId === 'SHRF');
    assert.ok(sheriffHubEntry, 'Hub lists active Sheriff room');
    assert.strictEqual(sheriffHubEntry.route, '/games/sheriff-of-nottingham/?room=SHRF');
    const camelHubEntry = hubRooms.find((r) => r.gameId === 'camel-up' && r.roomId === 'CML1');
    assert.ok(camelHubEntry, 'Hub lists active Camel Up room');
    assert.strictEqual(camelHubEntry.route, '/games/camel-up/?room=CML1');
    assert.strictEqual(camelHubEntry.connectedCount, 3, 'Camel Up Hub entry includes connectedCount');

    // Verify closing rooms from Hub API (single + missing + close all)
    let camelKicked = false;
    camelSocket.once('room:kicked', () => { camelKicked = true; });
    const closeCamel = await httpDelete('/api/rooms/camel-up/CML1');
    assert.strictEqual(closeCamel.status, 200, 'DELETE /api/rooms/camel-up/CML1 succeeds');
    await sleep(60);
    assert.strictEqual(camelKicked, true, 'Closing Camel Up room from Hub notifies connected client');

    const closeMissing = await httpDelete('/api/rooms/camel-up/NOPE');
    assert.strictEqual(closeMissing.status, 404, 'DELETE non-existent room returns 404');

    const closeSkull = await httpDelete('/api/rooms/skull/SKHUB1');
    assert.strictEqual(closeSkull.status, 200, 'DELETE /api/rooms/skull/SKHUB1 succeeds');

    const closeItb = await httpDelete(`/api/rooms/im-the-boss/${encodeURIComponent(roomId)}`);
    assert.strictEqual(closeItb.status, 200, 'DELETE /api/rooms/im-the-boss/:roomId succeeds');

    const roomsAfterSingle = JSON.parse((await httpGet('/api/rooms')).body);
    assert.strictEqual(roomsAfterSingle.some((r) => r.roomId === 'CML1'), false, 'Camel Up room removed after close');
    assert.strictEqual(roomsAfterSingle.some((r) => r.roomId === 'SKHUB1'), false, 'Skull room removed after close');
    assert.strictEqual(roomsAfterSingle.some((r) => r.roomId === roomId), false, 'I\'m the Boss room removed after close');
    assert.strictEqual(roomsAfterSingle.some((r) => r.roomId === 'SHRF'), true, 'Sheriff room still open before close-all');

    const closeAll = await httpDelete('/api/rooms');
    assert.strictEqual(closeAll.status, 200, 'DELETE /api/rooms succeeds');
    const closeAllJson = JSON.parse(closeAll.body);
    assert.strictEqual(closeAllJson.ok, true);
    assert.ok(closeAllJson.closedCount >= 1, 'DELETE /api/rooms closed remaining open rooms');

    const roomsAfterAll = JSON.parse((await httpGet('/api/rooms')).body);
    assert.strictEqual(roomsAfterAll.length, 0, 'Hub room list is empty after closing all rooms');

    console.log('  ✓ All Live Hub + I\'m the Boss! + Skull + Sheriff + Camel Up integration tests passed!');
    console.log('\n✅ ALL UNIFIED BOARD GAME HUB TESTS PASSED!');
  } finally {
    for (const c of clients) c.sock.disconnect();
    srv.kill('SIGTERM');
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }
}

runUnitTests();
runLiveTests().catch((err) => { console.error('❌ FAILED:', err); process.exit(1); });
