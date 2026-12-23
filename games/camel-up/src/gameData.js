'use strict';

/**
 * Camel Up: 2nd Edition (2018) — Exact 100% Official Component Configuration
 * Pretzel Games / Eggertspiele (Designer: Steffen Bogen)
 */

const MIN_PLAYERS = 3;
const MAX_PLAYERS = 8;
const PARTNERSHIP_MIN_PLAYERS = 6;
const STARTING_COINS = 3;
const TRACK_SPACES = 16;
const DICE_TENTS_COUNT = 5;
const PYRAMID_TICKETS_COUNT = 5;

const BETTING_TICKET_VALUES = Object.freeze([5, 3, 2, 2]);
const FINISH_PAYOUT_TABLE = Object.freeze([8, 5, 3, 2, 1]);
const WRONG_FINISH_PENALTY = -1;
const WRONG_LEG_BET_PENALTY = -1;
const SECOND_PLACE_LEG_PAYOUT = 1;
const PYRAMID_TICKET_PAYOUT = 1;
const SPECTATOR_TRIGGER_PAYOUT = 1;

const RACING_CAMELS = Object.freeze([
  Object.freeze({
    id: 'blue',
    nameTh: 'น้ำเงิน',
    nameEn: 'Blue',
    color: '#2563EB',
    textColor: '#FFFFFF',
    symbol: '◆',
    type: 'racing',
    direction: 1, // CW: 1 -> 16
    assetKey: 'camel_blue',
  }),
  Object.freeze({
    id: 'yellow',
    nameTh: 'เหลือง',
    nameEn: 'Yellow',
    color: '#EAB308',
    textColor: '#1E293B',
    symbol: '●',
    type: 'racing',
    direction: 1,
    assetKey: 'camel_yellow',
  }),
  Object.freeze({
    id: 'green',
    nameTh: 'เขียว',
    nameEn: 'Green',
    color: '#16A34A',
    textColor: '#FFFFFF',
    symbol: '▲',
    type: 'racing',
    direction: 1,
    assetKey: 'camel_green',
  }),
  Object.freeze({
    id: 'red',
    nameTh: 'แดง',
    nameEn: 'Red',
    color: '#DC2626',
    textColor: '#FFFFFF',
    symbol: '■',
    type: 'racing',
    direction: 1,
    assetKey: 'camel_red',
  }),
  Object.freeze({
    id: 'purple',
    nameTh: 'ม่วง',
    nameEn: 'Purple',
    color: '#9333EA',
    textColor: '#FFFFFF',
    symbol: '★',
    type: 'racing',
    direction: 1,
    assetKey: 'camel_purple',
  }),
]);

const CRAZY_CAMELS = Object.freeze([
  Object.freeze({
    id: 'white',
    nameTh: 'ขาว',
    nameEn: 'White',
    color: '#F8FAFC',
    borderColor: '#334155',
    textColor: '#0F172A',
    symbol: '○',
    type: 'crazy',
    direction: -1, // CCW: 16 -> 1
    assetKey: 'camel_white',
  }),
  Object.freeze({
    id: 'black',
    nameTh: 'ดำ',
    nameEn: 'Black',
    color: '#1E293B',
    borderColor: '#94A3B8',
    textColor: '#F8FAFC',
    symbol: '✖',
    type: 'crazy',
    direction: -1,
    assetKey: 'camel_black',
  }),
]);

const ALL_CAMELS = Object.freeze([...RACING_CAMELS, ...CRAZY_CAMELS]);

const CAMEL_BY_ID = Object.freeze(
  ALL_CAMELS.reduce((acc, c) => {
    acc[c.id] = c;
    return acc;
  }, {})
);

const RACING_CAMEL_IDS = Object.freeze(RACING_CAMELS.map((c) => c.id));
const CRAZY_CAMEL_IDS = Object.freeze(CRAZY_CAMELS.map((c) => c.id));

const RACING_DIE_FACES = Object.freeze([1, 1, 2, 2, 3, 3]);

const GREY_DIE_FACES = Object.freeze([
  Object.freeze({ camelId: 'white', steps: 1 }),
  Object.freeze({ camelId: 'white', steps: 2 }),
  Object.freeze({ camelId: 'white', steps: 3 }),
  Object.freeze({ camelId: 'black', steps: 1 }),
  Object.freeze({ camelId: 'black', steps: 2 }),
  Object.freeze({ camelId: 'black', steps: 3 }),
]);

const DICE_SPECS = Object.freeze([
  ...RACING_CAMELS.map((c) =>
    Object.freeze({
      id: c.id,
      type: 'racing',
      camelId: c.id,
      color: c.color,
      faces: RACING_DIE_FACES,
    })
  ),
  Object.freeze({
    id: 'grey',
    type: 'crazy',
    camelId: null,
    color: '#64748B',
    faces: GREY_DIE_FACES,
  }),
]);

const CHARACTERS = Object.freeze([
  Object.freeze({ id: 'explorer', nameTh: 'นักสำรวจหญิง', shortTh: 'นักสำรวจ', color: '#E11D48', icon: '🧭' }),
  Object.freeze({ id: 'tycoon', nameTh: 'เศรษฐีหมวกทรงสูง', shortTh: 'เศรษฐี', color: '#0284C7', icon: '🎩' }),
  Object.freeze({ id: 'merchant', nameTh: 'พ่อค้าเครื่องเทศ', shortTh: 'พ่อค้า', color: '#D97706', icon: '🏺' }),
  Object.freeze({ id: 'lady', nameTh: 'สุภาพสตรีทะเลทราย', shortTh: 'สุภาพสตรี', color: '#C026D3', icon: '👑' }),
  Object.freeze({ id: 'photographer', nameTh: 'ช่างภาพนักข่าว', shortTh: 'ช่างภาพ', color: '#059669', icon: '📷' }),
  Object.freeze({ id: 'sultan', nameTh: 'สุลต่านน้อย', shortTh: 'สุลต่าน', color: '#7C3AED', icon: '👳' }),
  Object.freeze({ id: 'archaeologist', nameTh: 'นักโบราณคดี', shortTh: 'โบราณคดี', color: '#B45309', icon: '⛏️' }),
  Object.freeze({ id: 'fortuneteller', nameTh: 'หมอดูแห่งไคโร', shortTh: 'หมอดู', color: '#0D9488', icon: '🔮' }),
]);

const CHARACTER_BY_ID = Object.freeze(
  CHARACTERS.reduce((acc, ch) => {
    acc[ch.id] = ch;
    return acc;
  }, {})
);

const BANK_COINS = Object.freeze({
  coin1Count: 50,
  coin5Count: 30,
  totalCoins: 80,
  totalValue: 200, // 50*1 + 30*5
  unlimitedBankExchangeFallback: true,
});

const COMPONENT_COUNTS = Object.freeze({
  board: 1,
  trackSpaces: TRACK_SPACES,
  pyramid: 1,
  startingPlayerMarker: 1,
  racingCamels: RACING_CAMELS.length, // 5
  crazyCamels: CRAZY_CAMELS.length, // 2
  totalCamels: ALL_CAMELS.length, // 7
  racingDice: 5,
  greyDice: 1,
  totalDice: DICE_SPECS.length, // 6
  diceTents: DICE_TENTS_COUNT, // 5
  bettingTicketsPerColor: BETTING_TICKET_VALUES.length, // 4
  bettingTickets: RACING_CAMELS.length * BETTING_TICKET_VALUES.length, // 20
  finishCardsPerCharacter: RACING_CAMELS.length, // 5
  finishCards: CHARACTERS.length * RACING_CAMELS.length, // 40
  partnershipCards: CHARACTERS.length, // 8
  totalCards:
    RACING_CAMELS.length * BETTING_TICKET_VALUES.length +
    CHARACTERS.length * RACING_CAMELS.length +
    CHARACTERS.length, // 68 (20 + 40 + 8)
  pyramidTickets: PYRAMID_TICKETS_COUNT, // 5
  spectatorTiles: CHARACTERS.length, // 8
  coin1: BANK_COINS.coin1Count, // 50
  coin5: BANK_COINS.coin5Count, // 30
  totalCoins: BANK_COINS.totalCoins, // 80
  totalBankValue: BANK_COINS.totalValue, // 200
  characters: CHARACTERS.length, // 8
});

const DEFAULT_CONFIG = Object.freeze({
  crazyCamelCrossStartEndsGame: true,
  unlimitedBankExchangeFallback: true,
  publicCoinTotals: true,
  startingPlayerMode: 'random', // 'random' | 'host_pick'
  autoSkipUnprofitablePartnership: false,
});

const SPECTATOR_SIDES = Object.freeze({
  CHEERING: 'CHEERING', // +1
  BOOING: 'BOOING', // -1
});

const FINISH_PILES = Object.freeze({
  OVERALL_WINNER: 'OVERALL_WINNER',
  OVERALL_LOSER: 'OVERALL_LOSER',
});

const PHASES = Object.freeze({
  LOBBY: 'LOBBY',
  PLAYING: 'PLAYING',
  PARTNERSHIP_PICK: 'PARTNERSHIP_PICK',
  LEG_SUMMARY: 'LEG_SUMMARY',
  GAME_OVER: 'GAME_OVER',
});

function isRacingCamel(camelId) {
  return RACING_CAMEL_IDS.includes(camelId);
}

function isCrazyCamel(camelId) {
  return CRAZY_CAMEL_IDS.includes(camelId);
}

module.exports = {
  MIN_PLAYERS,
  MAX_PLAYERS,
  PARTNERSHIP_MIN_PLAYERS,
  STARTING_COINS,
  TRACK_SPACES,
  DICE_TENTS_COUNT,
  PYRAMID_TICKETS_COUNT,
  BETTING_TICKET_VALUES,
  FINISH_PAYOUT_TABLE,
  WRONG_FINISH_PENALTY,
  WRONG_LEG_BET_PENALTY,
  SECOND_PLACE_LEG_PAYOUT,
  PYRAMID_TICKET_PAYOUT,
  SPECTATOR_TRIGGER_PAYOUT,
  RACING_CAMELS,
  CRAZY_CAMELS,
  ALL_CAMELS,
  CAMEL_BY_ID,
  RACING_CAMEL_IDS,
  CRAZY_CAMEL_IDS,
  RACING_DIE_FACES,
  GREY_DIE_FACES,
  DICE_SPECS,
  CHARACTERS,
  CHARACTER_BY_ID,
  BANK_COINS,
  COMPONENT_COUNTS,
  DEFAULT_CONFIG,
  SPECTATOR_SIDES,
  FINISH_PILES,
  PHASES,
  isRacingCamel,
  isCrazyCamel,
};
