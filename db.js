'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : process.env.K_SERVICE
    ? path.join(os.tmpdir(), 'im-the-boss-data')
    : path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'vtt.sqlite');
const db = new Database(DB_PATH);

// Enable WAL mode for fast, crash-safe concurrent reads/writes
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS rooms (
    room_id TEXT PRIMARY KEY,
    state_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

const stmtGet = db.prepare('SELECT state_json FROM rooms WHERE room_id = ?');
const stmtUpsert = db.prepare(`
  INSERT INTO rooms (room_id, state_json, updated_at)
  VALUES (?, ?, ?)
  ON CONFLICT(room_id) DO UPDATE SET
    state_json = excluded.state_json,
    updated_at = excluded.updated_at
`);
const stmtList = db.prepare('SELECT room_id, updated_at FROM rooms ORDER BY updated_at DESC LIMIT 50');
const stmtDelete = db.prepare('DELETE FROM rooms WHERE room_id = ?');

const pendingTimers = new Map();
const pendingPayloads = new Map();

function loadRoom(roomId) {
  const row = stmtGet.get(roomId);
  if (!row) return null;
  try {
    return JSON.parse(row.state_json);
  } catch (err) {
    console.error(`Failed to parse room ${roomId} state:`, err);
    return null;
  }
}

function saveRoomImmediate(roomId, state) {
  const json = JSON.stringify(state);
  stmtUpsert.run(roomId, json, Date.now());
}

/**
 * Debounced save (500ms) to avoid hammering disk during rapid drag/move updates.
 */
function saveRoomDebounced(roomId, state, delayMs = 500) {
  pendingPayloads.set(roomId, state);
  if (pendingTimers.has(roomId)) {
    clearTimeout(pendingTimers.get(roomId));
  }
  const timer = setTimeout(() => {
    pendingTimers.delete(roomId);
    const latest = pendingPayloads.get(roomId);
    pendingPayloads.delete(roomId);
    if (latest) {
      try {
        saveRoomImmediate(roomId, latest);
      } catch (err) {
        console.error(`SQLite debounced save failed for ${roomId}:`, err);
      }
    }
  }, delayMs);
  pendingTimers.set(roomId, timer);
}

function deleteRoom(roomId) {
  if (pendingTimers.has(roomId)) {
    clearTimeout(pendingTimers.get(roomId));
    pendingTimers.delete(roomId);
  }
  pendingPayloads.delete(roomId);
  try {
    stmtDelete.run(roomId);
  } catch (err) {
    console.error(`SQLite delete failed for ${roomId}:`, err);
  }
}

function flushAllPending() {
  for (const [roomId, timer] of pendingTimers.entries()) {
    clearTimeout(timer);
    const latest = pendingPayloads.get(roomId);
    if (latest) {
      try {
        saveRoomImmediate(roomId, latest);
      } catch (err) {
        console.error(`SQLite flush failed for ${roomId}:`, err);
      }
    }
  }
  pendingTimers.clear();
  pendingPayloads.clear();
}

function listRecentRooms() {
  return stmtList.all();
}

module.exports = {
  DATA_DIR,
  DB_PATH,
  loadRoom,
  saveRoomImmediate,
  saveRoomDebounced,
  deleteRoom,
  flushAllPending,
  listRecentRooms,
};
