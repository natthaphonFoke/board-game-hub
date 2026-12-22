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

    // Verify /games/skull without trailing slash redirects cleanly preserving query string
    const skullRedirect = await httpGet('/games/skull?room=ABC123');
    assert.strictEqual(skullRedirect.status, 302, '/games/skull should redirect to trailing slash');
    assert.strictEqual(skullRedirect.headers.location, '/games/skull/?room=ABC123');

    // Verify Hub registry lists both I'm the Boss! and SKULL as playable
    const gamesRes = JSON.parse((await httpGet('/api/games')).body);
    assert.strictEqual(gamesRes.some((g) => g.id === 'im-the-boss' && g.status === 'playable'), true);
    assert.strictEqual(gamesRes.some((g) => g.id === 'skull' && g.status === 'playable'), true);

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

    // Option B: Roll & Open Deal -> Play a card -> CANNOT take back to hand -> Declare Fail -> Confirm Fail!
    const p2Id = alice.stateBox.latest.currentTurnPlayerId;
    const p2 = byId[p2Id];
    const roll = await emitAck(p2.sock, 'dice:roll', {});
    assert.strictEqual(roll.ok, true, 'Option B roll succeeds');
    await sleep(80);

    // Find a non-Recruitment, non-Boss card in p2's hand to drop on table
    const playableCard = p2.stateBox.latest.myHand.find((c) => c.cardType !== 'RECRUITMENT' && c.cardType !== 'IM_THE_BOSS');
    if (playableCard) {
      const playRes = await emitAck(p2.sock, 'hand:playCard', { cardId: playableCard.id, x: 50, y: 50 });
      assert.strictEqual(playRes.ok, true, 'Playing card during negotiation succeeds');
      await sleep(60);
      await emitAck(p2.sock, 'object:lock', { objectId: playableCard.id });
      const takeBack = await emitAck(p2.sock, 'object:drop', { objectId: playableCard.id, x: 50, y: 95, toZone: 'hand' });
      assert.strictEqual(takeBack.ok, false, 'CRITICAL EDGE CASE #6: Played card MUST NOT return to hand!');
    }

    // Fail Deal flow: Declare Fail (fail_pending) -> Confirm Fail (discards all, keeps space open!)
    const declFail = await emitAck(p2.sock, 'deal:declareFail', {});
    assert.strictEqual(declFail.ok, true);
    await sleep(60);
    assert.strictEqual(alice.stateBox.latest.turnState.phase, 'fail_pending');
    const confFail = await emitAck(p2.sock, 'deal:confirmFail', {});
    assert.strictEqual(confFail.ok, true);
    await sleep(80);
    assert.strictEqual(Object.keys(alice.stateBox.latest.closedSpaces).length, 0, 'Failed deal keeps space open');

    // Turn 3: Roll -> Close Deal with exact integer shares -> Secret Cash paid + Space locked!
    const p3Id = alice.stateBox.latest.currentTurnPlayerId;
    const p3 = byId[p3Id];
    await emitAck(p3.sock, 'dice:roll', {});
    await sleep(80);
    const sp = p3.stateBox.latest.currentSpace;
    const shares = { [jA.playerId]: 0, [jB.playerId]: 0, [jC.playerId]: 0 };
    shares[p3Id] = sp.shares;
    const closeRes = await emitAck(p3.sock, 'deal:closeCurrent', { shares });
    assert.strictEqual(closeRes.ok && closeRes.dealNumber === 1, true, 'Close Deal #1 succeeds');
    await sleep(80);

    // Verify secret cash privacy & No Side Payments
    const p3Self = p3.stateBox.latest.players.find((p) => p.id === p3Id);
    const otherClient = byId[[jA.playerId, jB.playerId, jC.playerId].find((id) => id !== p3Id)];
    const p3OtherView = otherClient.stateBox.latest.players.find((p) => p.id === p3Id);
    assert.strictEqual(p3Self.cashTotal, sp.shares * 2, 'Automatic cash payout received');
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

    const hubRooms = JSON.parse((await httpGet('/api/rooms')).body);
    assert.strictEqual(hubRooms.some((r) => r.gameId === 'im-the-boss' && r.roomId === roomId), true, 'Hub lists active I\'m the Boss! room');
    const skullHubEntry = hubRooms.find((r) => r.gameId === 'skull' && r.roomId === 'SKHUB1');
    assert.ok(skullHubEntry, 'Hub lists active Skull room');
    assert.strictEqual(skullHubEntry.route, '/games/skull/?room=SKHUB1');

    console.log('  ✓ All Live Hub + I\'m the Boss! + Skull integration tests passed!');
    console.log('\n✅ ALL UNIFIED BOARD GAME HUB TESTS PASSED!');
  } finally {
    for (const c of clients) c.sock.disconnect();
    srv.kill('SIGTERM');
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  }
}

runUnitTests();
runLiveTests().catch((err) => { console.error('❌ FAILED:', err); process.exit(1); });
