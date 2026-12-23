import React, { useEffect, useState } from 'react';
import { MAP_BG_IMAGE, PLAYER_COLORS, PLAYER_COLOR_MAP } from '../constants/cards';

export default function LobbyScreen({
  gameState,
  inviteRoomCode,
  roomPreview,
  loadingPreview,
  busy,
  errorMsg,
  closedNotice,
  onClearNotice,
  onRefreshPreview,
  onCreateRoom,
  onJoinRoom,
  onSelectColor,
  onToggleReady,
  onKickPlayer,
  onStartGame,
  onLeaveRoom,
  onCloseRoom,
}) {
  const [mode, setMode] = useState(inviteRoomCode ? 'invite' : 'home');
  const [name, setName] = useState(() => (inviteRoomCode ? '' : localStorage.getItem('itb_name') || ''));
  const [manualCode, setManualCode] = useState(inviteRoomCode || '');
  const [selectedColor, setSelectedColor] = useState('blue');
  const [copied, setCopied] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  useEffect(() => {
    if (inviteRoomCode) {
      setMode('invite');
      setManualCode(inviteRoomCode);
      if (roomPreview && !roomPreview.exists) {
        const savedName = localStorage.getItem('itb_name') || '';
        if (savedName && !name) setName(savedName);
      }
    }
  }, [inviteRoomCode, roomPreview]);

  useEffect(() => {
    if (roomPreview?.availableColors?.length > 0) {
      if (!roomPreview.availableColors.includes(selectedColor)) {
        setSelectedColor(roomPreview.availableColors[0]);
      }
    }
  }, [roomPreview, selectedColor]);

  // =========================================================================
  // Waiting Room Lobby
  // =========================================================================
  if (gameState && gameState.phase === 'LOBBY') {
    const me = gameState.players.find((p) => p.id === gameState.viewerId);
    const takenByOthers = new Set(
      gameState.players.filter((p) => p.id !== gameState.viewerId).map((p) => p.color),
    );
    const canStart =
      gameState.isHost &&
      gameState.players.length >= 2 &&
      gameState.players.length <= 5 &&
      gameState.players.every((p) => p.isHost || p.ready);

    const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(gameState.roomCode)}`;

    const handleCopy = async () => {
      try {
        await navigator.clipboard.writeText(inviteUrl);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      } catch {
        window.prompt('ลิงก์เชิญ:', inviteUrl);
      }
    };

    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="w-full max-w-2xl brass-panel rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-amber-500/25 bg-[#241911] flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-display text-2xl font-extrabold text-amber-100 tracking-wide">
              TICKET TO RIDE
            </h1>

            <div className="flex items-center gap-2">
              <span className="px-3 py-1.5 rounded-xl bg-black/50 border border-amber-500/40 font-mono text-lg font-black tracking-widest text-amber-200">
                #{gameState.roomCode}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-extrabold text-xs transition cursor-pointer"
              >
                {copied ? '✓ คัดลอกแล้ว' : '🔗 เชิญเพื่อน'}
              </button>
            </div>
          </div>

          <div className="p-5 space-y-5">
            {errorMsg && (
              <div className="px-3 py-2 rounded-xl bg-red-950/70 border border-red-500/50 text-red-200 text-xs font-bold">
                ⚠️ {errorMsg}
              </div>
            )}

            {/* Color Picker */}
            <div className="grid grid-cols-5 gap-2">
              {PLAYER_COLORS.map((c) => {
                const isMine = me?.color === c.id;
                const isTaken = takenByOthers.has(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={isTaken || busy}
                    onClick={() => onSelectColor(c.id)}
                    className={[
                      'rounded-xl py-2.5 border-2 flex flex-col items-center gap-1 transition',
                      isMine
                        ? 'border-amber-300 bg-amber-500/20'
                        : isTaken
                        ? 'border-stone-800 bg-stone-950/50 opacity-40 cursor-not-allowed'
                        : 'border-stone-700 hover:border-amber-400/70 bg-stone-900/70 cursor-pointer',
                    ].join(' ')}
                  >
                    <span
                      className="w-6 h-6 rounded-full border-2 border-white/60"
                      style={{ backgroundColor: c.fill }}
                    />
                    <span className="text-[11px] font-bold">{c.nameTh}</span>
                  </button>
                );
              })}
            </div>

            {/* Player List */}
            <div className="space-y-2">
              {gameState.players.map((p) => {
                const pc = PLAYER_COLOR_MAP[p.color] || PLAYER_COLORS[0];
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-black/35 border border-amber-500/20"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/60"
                        style={{ backgroundColor: pc.fill }}
                      />
                      <span className="font-bold text-sm text-stone-100 truncate">
                        {p.name} {p.isHost && '👑'}
                      </span>
                      <span
                        className={[
                          'w-2 h-2 rounded-full shrink-0',
                          p.connected ? 'bg-emerald-400' : 'bg-red-500',
                        ].join(' ')}
                      />
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={[
                          'px-2.5 py-0.5 rounded-full text-xs font-bold',
                          p.isHost || p.ready
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-stone-800 text-stone-400',
                        ].join(' ')}
                      >
                        {p.isHost || p.ready ? '✓ พร้อม' : 'รอ'}
                      </span>

                      {gameState.isHost && !p.isHost && (
                        <button
                          type="button"
                          onClick={() => onKickPlayer(p.id)}
                          className="px-2 py-0.5 rounded-lg bg-red-950/70 hover:bg-red-900 border border-red-500/40 text-red-200 text-xs font-bold cursor-pointer"
                        >
                          เตะ
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer Controls */}
            <div className="pt-2 border-t border-amber-500/20 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onLeaveRoom}
                  className="px-3.5 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-200 text-xs font-bold cursor-pointer"
                >
                  ← ออก
                </button>
                {gameState.isHost && (
                  <button
                    type="button"
                    onClick={() => setConfirmClose(true)}
                    className="px-3.5 py-2 rounded-xl bg-red-950/85 hover:bg-red-900 border border-red-500/50 text-red-200 text-xs font-extrabold cursor-pointer"
                  >
                    🗑️ ปิดห้อง
                  </button>
                )}
              </div>

              {!gameState.isHost ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onToggleReady(!me?.ready)}
                  className={[
                    'px-5 py-2 rounded-xl font-extrabold text-sm transition cursor-pointer',
                    me?.ready
                      ? 'bg-stone-700 hover:bg-stone-600 text-stone-100'
                      : 'bg-emerald-500 hover:bg-emerald-400 text-stone-950',
                  ].join(' ')}
                >
                  {me?.ready ? 'ยกเลิกพร้อม' : '✓ พร้อม'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!canStart || busy}
                  onClick={onStartGame}
                  className={[
                    'px-6 py-2 rounded-xl font-extrabold text-sm transition',
                    canStart
                      ? 'bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 text-stone-950 cursor-pointer'
                      : 'bg-stone-800 text-stone-500 border border-stone-700 cursor-not-allowed',
                  ].join(' ')}
                >
                  🚂 เริ่มเกม ({gameState.players.length}/5)
                </button>
              )}
            </div>
          </div>
        </div>

        {confirmClose && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-xs brass-panel rounded-2xl p-5 space-y-4 text-center">
              <h3 className="text-base font-extrabold text-amber-100">ปิดห้อง #{gameState.roomCode}?</h3>
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClose(false)}
                  className="px-4 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-200 text-xs font-bold cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClose(false);
                    onCloseRoom();
                  }}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold cursor-pointer"
                >
                  ปิดห้อง
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // Entry / Invite Name Prompt
  // =========================================================================
  const isInviteExistingRoom = Boolean(inviteRoomCode && roomPreview?.exists);
  const isInviteFreshCode = Boolean(inviteRoomCode && roomPreview && !roomPreview.exists);

  const handleInviteSubmit = (e) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    if (isInviteExistingRoom) {
      onJoinRoom({ roomCode: inviteRoomCode, name: clean, color: selectedColor });
    } else {
      onCreateRoom({ name: clean, color: selectedColor, roomCode: inviteRoomCode });
    }
  };

  const handleHomeSubmit = (e) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    if (mode === 'join') {
      onJoinRoom({ roomCode: manualCode.trim().toUpperCase(), name: clean, color: selectedColor });
    } else {
      onCreateRoom({ name: clean, color: selectedColor });
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md brass-panel rounded-2xl overflow-hidden">
        {/* Vintage Map Banner */}
        <div className="relative h-32 overflow-hidden border-b border-amber-500/30">
          <img src={MAP_BG_IMAGE} alt="USA Map" className="w-full h-full object-cover opacity-50" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#1a130d] via-[#1a130d]/45 to-transparent" />
          <a
            href="/"
            className="absolute left-3 top-3 px-2.5 py-1 rounded-lg bg-black/55 hover:bg-black/75 border border-amber-500/35 text-amber-200 text-xs font-bold"
          >
            ← Hub
          </a>
          <div className="absolute bottom-3 inset-x-0 text-center">
            <h1 className="font-display text-3xl font-extrabold text-amber-100 tracking-wide drop-shadow-lg">
              TICKET TO RIDE
            </h1>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {closedNotice && (
            <div className="px-3 py-2 rounded-xl bg-amber-950/75 border border-amber-500/50 text-amber-200 text-xs font-bold flex items-center justify-between gap-2">
              <span>{closedNotice}</span>
              <button type="button" onClick={onClearNotice} className="underline cursor-pointer">
                ✕
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="px-3 py-2 rounded-xl bg-red-950/75 border border-red-500/50 text-red-200 text-xs font-bold">
              ⚠️ {errorMsg}
            </div>
          )}

          {mode === 'invite' && inviteRoomCode ? (
            <form onSubmit={handleInviteSubmit} className="space-y-4">
              <div className="px-3.5 py-3 rounded-xl bg-black/45 border border-amber-500/35 flex items-center justify-between gap-2">
                <div>
                  <div className="font-mono text-xl font-black tracking-widest text-amber-200">
                    #{inviteRoomCode}
                  </div>
                  {isInviteExistingRoom && (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {roomPreview.players.map((p, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-900 border border-stone-700 text-[11px] font-bold"
                        >
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: PLAYER_COLOR_MAP[p.color]?.fill || '#999' }}
                          />
                          {p.name}
                        </span>
                      ))}
                    </div>
                  )}
                  {loadingPreview && <div className="text-[11px] text-stone-400">กำลังโหลด...</div>}
                </div>
                <button
                  type="button"
                  onClick={() => onRefreshPreview(inviteRoomCode)}
                  className="px-2.5 py-1 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs text-stone-200 cursor-pointer"
                >
                  ↻
                </button>
              </div>

              <input
                type="text"
                maxLength={20}
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ชื่อของคุณ..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-amber-500/40 focus:border-amber-300 text-stone-100 placeholder:text-stone-500 outline-none text-sm font-bold"
              />

              <div className="grid grid-cols-5 gap-2">
                {PLAYER_COLORS.map((c) => {
                  const taken = isInviteExistingRoom && roomPreview.takenColors.includes(c.id);
                  const active = selectedColor === c.id && !taken;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={taken}
                      onClick={() => setSelectedColor(c.id)}
                      className={[
                        'rounded-xl py-2 border-2 flex flex-col items-center gap-1 transition',
                        active
                          ? 'border-amber-300 bg-amber-500/20'
                          : taken
                          ? 'border-stone-800 bg-stone-950/50 opacity-35 cursor-not-allowed'
                          : 'border-stone-700 hover:border-amber-400/60 bg-stone-900/70 cursor-pointer',
                      ].join(' ')}
                    >
                      <span className="w-5 h-5 rounded-full border border-white/60" style={{ backgroundColor: c.fill }} />
                      <span className="text-[10px] font-bold">{c.nameTh}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    window.history.replaceState({}, '', window.location.pathname);
                    setMode('home');
                  }}
                  className="px-3.5 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-300 text-xs font-bold cursor-pointer"
                >
                  ห้องอื่น
                </button>
                <button
                  type="submit"
                  disabled={
                    busy ||
                    !name.trim() ||
                    (isInviteExistingRoom && (roomPreview.phase !== 'LOBBY' || roomPreview.playerCount >= 5))
                  }
                  className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 disabled:opacity-40 text-stone-950 font-extrabold text-sm cursor-pointer"
                >
                  {isInviteExistingRoom ? '🚂 เข้าห้อง' : isInviteFreshCode ? '🚂 สร้างห้อง' : '🚂 เข้าสู่ห้อง'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleHomeSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-black/45 border border-amber-500/20">
                <button
                  type="button"
                  onClick={() => setMode('home')}
                  className={[
                    'py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer',
                    mode !== 'join' ? 'bg-amber-500 text-stone-950' : 'text-stone-300',
                  ].join(' ')}
                >
                  สร้างห้อง
                </button>
                <button
                  type="button"
                  onClick={() => setMode('join')}
                  className={[
                    'py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer',
                    mode === 'join' ? 'bg-amber-500 text-stone-950' : 'text-stone-300',
                  ].join(' ')}
                >
                  เข้าห้อง
                </button>
              </div>

              <input
                type="text"
                maxLength={20}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ชื่อของคุณ..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-amber-500/40 focus:border-amber-300 text-stone-100 placeholder:text-stone-500 outline-none text-sm font-bold"
              />

              {mode === 'join' && (
                <input
                  type="text"
                  maxLength={8}
                  required
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value.toUpperCase())}
                  placeholder="รหัสห้อง (เช่น X7K9P)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-amber-500/40 focus:border-amber-300 text-amber-200 font-mono text-base tracking-widest uppercase placeholder:text-stone-500 outline-none"
                />
              )}

              <div className="grid grid-cols-5 gap-2">
                {PLAYER_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedColor(c.id)}
                    className={[
                      'rounded-xl py-2 border-2 flex flex-col items-center gap-1 transition cursor-pointer',
                      selectedColor === c.id
                        ? 'border-amber-300 bg-amber-500/20'
                        : 'border-stone-700 hover:border-amber-400/60 bg-stone-900/70',
                    ].join(' ')}
                  >
                    <span className="w-5 h-5 rounded-full border border-white/60" style={{ backgroundColor: c.fill }} />
                    <span className="text-[10px] font-bold">{c.nameTh}</span>
                  </button>
                ))}
              </div>

              <button
                type="submit"
                disabled={busy || !name.trim() || (mode === 'join' && !manualCode.trim())}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 disabled:opacity-40 text-stone-950 font-extrabold text-sm cursor-pointer"
              >
                {mode === 'join' ? '🎟️ เข้าห้อง' : '🚂 สร้างห้อง'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
