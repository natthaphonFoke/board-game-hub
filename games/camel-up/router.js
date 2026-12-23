'use strict';

const path = require('path');
const express = require('express');
const gameData = require('./src/gameData');
const { RoomManager } = require('./src/roomManager');
const { attachSocketHandlers } = require('./src/socketHandlers');

const PUBLIC_DIR = path.join(__dirname, 'public');

function createCamelUpModule(options = {}) {
  const basePath = (options.basePath || '/games/camel-up').replace(/\/+$/, '');
  const ioServer = options.io;
  const nsp = ioServer.of('/camel-up');

  const roomManager = new RoomManager();
  const socketCtrl = attachSocketHandlers(nsp, roomManager);

  const router = express.Router();

  router.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      game: 'camel-up',
      edition: '2nd Edition (2018)',
      activeRooms: roomManager.getActiveRoomCount(),
    });
  });

  router.get('/api/data', (_req, res) => {
    res.json({
      ok: true,
      racingCamels: gameData.RACING_CAMELS,
      crazyCamels: gameData.CRAZY_CAMELS,
      characters: gameData.CHARACTERS,
      bettingTicketValues: gameData.BETTING_TICKET_VALUES,
      finishPayoutTable: gameData.FINISH_PAYOUT_TABLE,
      componentCounts: gameData.COMPONENT_COUNTS,
    });
  });

  router.get('/api/rooms/:code', (req, res) => {
    res.json({
      ok: true,
      preview: roomManager.buildRoomPreview(req.params.code),
    });
  });

  router.use('/assets', express.static(path.join(PUBLIC_DIR, 'assets'), { maxAge: '7d' }));
  router.use(express.static(PUBLIC_DIR, { maxAge: 0 }));

  router.get('/', (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  return {
    basePath,
    router,
    roomManager,
    getActiveRoomCount: () => roomManager.getActiveRoomCount(),
    listHubRooms: () => roomManager.listHubRooms(),
    closeRoom: (roomCode, reason) => socketCtrl.closeRoom(roomCode, reason),
  };
}

module.exports = {
  createCamelUpModule,
};
