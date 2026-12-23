'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { io: ioClient } = require('socket.io-client');
const { createTicketToRideModule } = require('../router');

function emitAck(socket, event, payload = {}) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res) => resolve(res));
  });
}

test('Multiplayer Socket.IO E2E: invite preview, name required, play, reconnect, anti-peek, and close room', async () => {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server);

  const ttr = createTicketToRideModule({ basePath: '/games/ticket-to-ride', io });
  app.use('/games/ticket-to-ride', ttr.router);

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const s1 = ioClient(`${baseUrl}/ticket-to-ride`, { transports: ['websocket'] });
  const s2 = ioClient(`${baseUrl}/ticket-to-ride`, { transports: ['websocket'] });

  await Promise.all([
    new Promise((r) => s1.on('connect', r)),
    new Promise((r) => s2.on('connect', r)),
  ]);

  try {
    // 1. Blank name rejected on room:create
    const badCreate = await emitAck(s1, 'room:create', { name: '   ', color: 'blue' });
    assert.equal(badCreate.ok, false);
    assert.equal(badCreate.code, 'NAME_REQUIRED');

    // 2. Host creates room
    const created = await emitAck(s1, 'room:create', { name: 'Foke', color: 'blue' });
    assert.equal(created.ok, true);
    assert.ok(created.roomCode);
    assert.ok(created.playerToken);
    const roomCode = created.roomCode;

    // 3. Invite preview REST endpoint works before friend joins
    const previewRes = await fetch(`${baseUrl}/games/ticket-to-ride/api/rooms/${roomCode}`);
    const preview = await previewRes.json();
    assert.equal(preview.exists, true);
    assert.equal(preview.playerCount, 1);
    assert.deepEqual(preview.takenColors, ['blue']);
    assert.equal(preview.availableColors.includes('red'), true);

    // 4. Friend cannot join without typing a name
    const badJoin = await emitAck(s2, 'room:join', { roomCode, name: '', color: 'red' });
    assert.equal(badJoin.ok, false);
    assert.equal(badJoin.code, 'NAME_REQUIRED');

    // 5. Friend cannot take already reserved color
    const takenColorJoin = await emitAck(s2, 'room:join', { roomCode, name: 'Beam', color: 'blue' });
    assert.equal(takenColorJoin.ok, false);
    assert.equal(takenColorJoin.code, 'COLOR_TAKEN');

    // 6. Friend joins with name and available color
    const joined = await emitAck(s2, 'room:join', { roomCode, name: 'Beam', color: 'red' });
    assert.equal(joined.ok, true);
    assert.equal(joined.state.players.length, 2);

    // Hub rooms list includes this room
    assert.equal(ttr.listHubRooms().length, 1);
    assert.equal(ttr.listHubRooms()[0].roomId, roomCode);

    // 7. Start requires non-host ready
    const startNotReady = await emitAck(s1, 'room:start', {});
    assert.equal(startNotReady.ok, false);

    await emitAck(s2, 'room:ready', { ready: true });
    const started = await emitAck(s1, 'room:start', {});
    assert.equal(started.ok, true);

    // 8. Reconnect restores session & pending initial tickets (anti-peek verified)
    s2.disconnect();
    const s2Re = ioClient(`${baseUrl}/ticket-to-ride`, { transports: ['websocket'] });
    await new Promise((r) => s2Re.on('connect', r));

    const re = await emitAck(s2Re, 'room:reconnect', {
      roomCode,
      playerToken: joined.playerToken,
    });
    assert.equal(re.ok, true);
    assert.equal(re.state.phase, 'INITIAL_TICKETS');
    assert.equal(re.state.myPendingTickets.length, 3);
    assert.equal(re.state.myHand.length, 4);
    // Ensure opponent secrets are never leaked
    for (const pl of re.state.players) {
      assert.equal('hand' in pl, false);
      assert.equal('tickets' in pl, false);
    }

    // 9. Non-host cannot close room
    const nonHostClose = await emitAck(s2Re, 'room:close', {});
    assert.equal(nonHostClose.ok, false);

    // 10. Host closes room -> friend receives room:closed and room is deleted from Hub
    const closedEventPromise = new Promise((resolve) => {
      s2Re.once('room:closed', (payload) => resolve(payload));
    });
    const hostClose = await emitAck(s1, 'room:close', {});
    assert.equal(hostClose.ok, true);

    const closedPayload = await closedEventPromise;
    assert.equal(closedPayload.roomCode, roomCode);
    assert.equal(ttr.getActiveRoomCount(), 0);
    assert.equal(ttr.listHubRooms().length, 0);

    s2Re.disconnect();
  } finally {
    s1.disconnect();
    s2.disconnect();
    io.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
