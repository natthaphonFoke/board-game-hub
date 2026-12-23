import React, { useState, useEffect } from 'react';
import { PLAYER_COLORS, PLAYER_COLOR_MAP } from '../constants/cards';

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
  const [name, setName] = useState(() => {
    // When invited via link, keep empty if never set so friend types their own name cleanly,
    // or pre-fill editable saved name ONLY when creating a room (NOT auto-joining!).
    return inviteRoomCode ? '' : localStorage.getItem('itb_name') || '';
  });
  const [manualCode, setManualCode] = useState(inviteRoomCode || '');
  const [selectedColor, setSelectedColor] = useState('blue');
  const [copied, setCopied] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  // Sync mode when inviteRoomCode / roomPreview updates
  useEffect(() => {
    if (inviteRoomCode) {
      setMode('invite');
      setManualCode(inviteRoomCode);
      if (roomPreview && !roomPreview.exists) {
        // Host clicked "Create Room" from Hub with a fresh generated code
        const savedName = localStorage.getItem('itb_name') || '';
        if (savedName && !name) setName(savedName);
      }
    }
  }, [inviteRoomCode, roomPreview]);

  // Auto-select first available color in invite preview
  useEffect(() => {
    if (roomPreview?.availableColors?.length > 0) {
      if (!roomPreview.availableColors.includes(selectedColor)) {
        setSelectedColor(roomPreview.availableColors[0]);
      }
    }
  }, [roomPreview, selectedColor]);

  // =========================================================================
  // Case 1: Already inside a room's LOBBY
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
        setTimeout(() => setCopied(false), 2000);
      } catch {
        window.prompt('คัดลอกลิงก์เชิญเพื่อน:', inviteUrl);
      }
    };

    return (
      <div className="min-h-screen flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-3xl brass-panel rounded-2xl overflow-hidden">
          {/* Header */}
          <div className="px-6 py-5 border-b border-amber-500/25 bg-gradient-to-r from-[#2c1e14] via-[#221810] to-[#1a130d] flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-[11px] uppercase tracking-[0.22em] text-amber-400/90 font-bold">
                USA Classic 2004 • Multiplayer Lobby
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-amber-100 tracking-wide mt-0.5">
                TICKET TO RIDE
              </h1>
            </div>

            <div className="flex items-center gap-2">
              <div className="px-3.5 py-2 rounded-xl bg-black/45 border border-amber-500/40 text-center">
                <div className="text-[10px] uppercase tracking-wider text-amber-300/75">รหัสห้อง</div>
                <div className="font-mono text-xl font-black tracking-widest text-amber-200">
                  {gameState.roomCode}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-extrabold text-sm transition shadow-lg shadow-amber-900/40 cursor-pointer"
              >
                {copied ? '✓ คัดลอกแล้ว!' : '🔗 คัดลอกลิงก์เชิญ'}
              </button>
            </div>
          </div>

          <div className="p-6 space-y-6">
            {errorMsg && (
              <div className="px-4 py-2.5 rounded-xl bg-red-950/70 border border-red-500/50 text-red-200 text-sm font-medium">
                ⚠️ {errorMsg}
              </div>
            )}

            {/* Invite hint */}
            <div className="px-4 py-3 rounded-xl bg-amber-950/30 border border-amber-500/20 text-xs sm:text-sm text-amber-100/85 flex flex-wrap items-center justify-between gap-2">
              <span>
                ส่งลิงก์เชิญเข้า Discord ให้เพื่อนได้เลย — เพื่อนจะได้กรอกชื่อและเลือกสีรถไฟก่อนเข้าห้องนี้
              </span>
              <span className="font-mono text-xs text-amber-300/90">
                ผู้เล่น {gameState.players.length}/5 คน
              </span>
            </div>

            {/* Color Picker for current player */}
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-amber-300/80 mb-2.5">
                เลือกสีตู้รถไฟของคุณ (เริ่มต้นคนละ 45 ตู้)
              </div>
              <div className="grid grid-cols-5 gap-2.5">
                {PLAYER_COLORS.map((c) => {
                  const isMine = me?.color === c.id;
                  const isTaken = takenByOthers.has(c.id);
                  const owner = gameState.players.find((p) => p.color === c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={isTaken || busy}
                      onClick={() => onSelectColor(c.id)}
                      className={[
                        'relative rounded-xl p-2.5 border-2 flex flex-col items-center gap-1.5 transition',
                        isMine
                          ? 'border-amber-300 bg-amber-500/15 shadow-lg shadow-amber-500/15'
                          : isTaken
                          ? 'border-stone-700/60 bg-stone-900/50 opacity-50 cursor-not-allowed'
                          : 'border-stone-700 hover:border-amber-400/70 bg-stone-900/70 cursor-pointer',
                      ].join(' ')}
                    >
                      <span
                        className="w-7 h-7 rounded-full border-2 border-white/60 shadow-inner"
                        style={{ backgroundColor: c.fill }}
                      />
                      <span className="text-xs font-bold text-stone-100">{c.nameTh}</span>
                      <span className="text-[10px] text-stone-400 truncate max-w-full">
                        {isMine ? 'คุณเลือกอยู่' : isTaken ? `จอง: ${owner?.name}` : 'ว่าง'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Player List */}
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-amber-300/80 mb-2.5">
                รายชื่อผู้เล่นในห้อง ({gameState.players.length}/5)
              </div>
              <div className="space-y-2">
                {gameState.players.map((p) => {
                  const pc = PLAYER_COLOR_MAP[p.color] || PLAYER_COLORS[0];
                  const isMe = p.id === gameState.viewerId;
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-black/35 border border-amber-500/20"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-4 h-4 rounded-full shrink-0 border border-white/60"
                          style={{ backgroundColor: pc.fill }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-stone-100 truncate">
                              {p.name} {isMe && <span className="text-amber-300 text-xs">(คุณ)</span>}
                            </span>
                            {p.isHost && (
                              <span className="px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40">
                                👑 HOST
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-stone-400 flex items-center gap-2">
                            <span className={p.connected ? 'text-emerald-400' : 'text-red-400'}>
                              ● {p.connected ? 'ออนไลน์' : 'ออฟไลน์'}
                            </span>
                            <span>• สี{pc.nameTh}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={[
                            'px-2.5 py-1 rounded-full text-xs font-bold',
                            p.isHost || p.ready
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-stone-800 text-stone-400 border border-stone-700',
                          ].join(' ')}
                        >
                          {p.isHost || p.ready ? '✓ พร้อมแล้ว' : 'รอเตรียมพร้อม'}
                        </span>

                        {gameState.isHost && !p.isHost && (
                          <button
                            type="button"
                            onClick={() => onKickPlayer(p.id)}
                            title="เตะผู้เล่นออกจากห้อง"
                            className="px-2.5 py-1 rounded-lg bg-red-950/60 hover:bg-red-900/80 border border-red-500/40 text-red-200 text-xs font-bold cursor-pointer"
                          >
                            เตะ
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Action Bar */}
            <div className="pt-2 border-t border-amber-500/20 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onLeaveRoom}
                  className="px-4 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-700 border border-stone-600 text-stone-200 text-sm font-bold cursor-pointer"
                >
                  ← ออกจากห้อง
                </button>

                {gameState.isHost && (
                  <button
                    type="button"
                    onClick={() => setConfirmClose(true)}
                    className="px-4 py-2.5 rounded-xl bg-red-950/80 hover:bg-red-900 border border-red-500/50 text-red-200 text-sm font-bold cursor-pointer"
                  >
                    🗑️ ปิดห้อง
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                {!gameState.isHost && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onToggleReady(!me?.ready)}
                    className={[
                      'px-5 py-2.5 rounded-xl font-extrabold text-sm transition cursor-pointer',
                      me?.ready
                        ? 'bg-stone-700 hover:bg-stone-600 text-stone-100'
                        : 'bg-emerald-500 hover:bg-emerald-400 text-stone-950 shadow-lg shadow-emerald-900/40',
                    ].join(' ')}
                  >
                    {me?.ready ? 'ยกเลิกพร้อม' : '✓ กดพร้อมเล่น'}
                  </button>
                )}

                {gameState.isHost && (
                  <button
                    type="button"
                    disabled={!canStart || busy}
                    onClick={onStartGame}
                    className={[
                      'px-6 py-2.5 rounded-xl font-extrabold text-sm transition',
                      canStart
                        ? 'bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 text-stone-950 shadow-lg shadow-amber-900/50 cursor-pointer'
                        : 'bg-stone-800 text-stone-500 border border-stone-700 cursor-not-allowed',
                    ].join(' ')}
                  >
                    🚂 เริ่มเกม ({gameState.players.length} คน)
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Confirm Close Room Modal */}
        {confirmClose && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-sm brass-panel rounded-2xl p-5 space-y-4">
              <h3 className="text-lg font-extrabold text-amber-100">ยืนยันการปิดห้อง?</h3>
              <p className="text-sm text-stone-300">
                ห้อง <span className="font-mono font-bold text-amber-300">#{gameState.roomCode}</span> จะถูกลบทันทีและผู้เล่นทุกคนจะถูกนำออกจากห้อง
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClose(false)}
                  className="px-4 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-200 text-sm font-bold cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClose(false);
                    onCloseRoom();
                  }}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-extrabold cursor-pointer"
                >
                  ยืนยันปิดห้อง
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // Case 2: Not in a room yet (Home / Invite Link Name Prompt)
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
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-xl brass-panel rounded-2xl overflow-hidden">
        {/* Vintage Banner Header */}
        <div className="px-6 py-6 bg-gradient-to-b from-[#2e2015] to-[#1d140e] border-b border-amber-500/25 text-center relative">
          <a
            href="/"
            className="absolute left-4 top-4 px-3 py-1.5 rounded-lg bg-black/35 hover:bg-black/55 border border-amber-500/30 text-amber-200 text-xs font-bold transition"
          >
            ← กลับ Hub
          </a>
          <div className="text-[11px] uppercase tracking-[0.25em] text-amber-400 font-bold">
            USA Classic 2004 • 2–5 Players
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-amber-100 mt-1 tracking-wide drop-shadow">
            TICKET TO RIDE
          </h1>
          <p className="text-xs sm:text-sm text-amber-100/70 mt-1">
            Golden Age of American Rail • Strict Official Rules
          </p>
        </div>

        <div className="p-6 space-y-5">
          {closedNotice && (
            <div className="px-4 py-3 rounded-xl bg-amber-950/70 border border-amber-500/50 text-amber-200 text-sm flex items-center justify-between gap-2">
              <span>📢 {closedNotice}</span>
              <button
                type="button"
                onClick={onClearNotice}
                className="text-xs underline text-amber-300 cursor-pointer"
              >
                ปิด
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="px-4 py-2.5 rounded-xl bg-red-950/70 border border-red-500/50 text-red-200 text-sm font-medium">
              ⚠️ {errorMsg}
            </div>
          )}

          {/* INVITE LINK FLOW (?room=XXXXX): ALWAYS prompts friend for name + color BEFORE entering */}
          {mode === 'invite' && inviteRoomCode ? (
            <form onSubmit={handleInviteSubmit} className="space-y-5">
              <div className="p-4 rounded-xl bg-black/40 border border-amber-500/35">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs text-amber-300/80 font-bold">
                      {loadingPreview
                        ? 'กำลังตรวจสอบข้อมูลห้อง...'
                        : isInviteExistingRoom
                        ? 'คุณได้รับเชิญเข้าร่วมห้อง'
                        : 'สร้างห้องใหม่ด้วยรหัสนี้'}
                    </div>
                    <div className="font-mono text-2xl font-black tracking-widest text-amber-200 mt-0.5">
                      #{inviteRoomCode}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRefreshPreview(inviteRoomCode)}
                    className="px-3 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs font-bold text-stone-200 cursor-pointer"
                  >
                    ↻ รีเฟรช
                  </button>
                </div>

                {isInviteExistingRoom && (
                  <div className="mt-3 pt-3 border-t border-amber-500/15 space-y-1.5">
                    <div className="text-xs text-stone-300">
                      ผู้เล่นในห้องตอนนี้ ({roomPreview.playerCount}/5 คน):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {roomPreview.players.map((p, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-stone-900/90 border border-stone-700 text-xs font-semibold"
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: PLAYER_COLOR_MAP[p.color]?.fill || '#999' }}
                          />
                          {p.name} {p.isHost ? '👑' : ''}
                        </span>
                      ))}
                    </div>
                    {roomPreview.phase !== 'LOBBY' && (
                      <div className="text-xs text-red-300 font-bold mt-1">
                        ⚠️ เกมในห้องนี้เริ่มไปแล้ว ไม่สามารถเข้ากลางคันได้
                      </div>
                    )}
                    {roomPreview.playerCount >= 5 && (
                      <div className="text-xs text-red-300 font-bold mt-1">
                        ⚠️ ห้องนี้เต็มแล้ว (5/5 คน)
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-amber-300/90 mb-1.5">
                  กรอกชื่อของคุณก่อนเข้าห้อง *
                </label>
                <input
                  type="text"
                  maxLength={20}
                  required
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="เช่น Foke, Beam, Mint..."
                  className="w-full px-4 py-3 rounded-xl bg-black/50 border border-amber-500/40 focus:border-amber-300 text-stone-100 placeholder:text-stone-500 outline-none text-base font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-amber-300/90 mb-2">
                  เลือกสีตู้รถไฟของคุณ
                </label>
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
                          'rounded-xl p-2 border-2 flex flex-col items-center gap-1 transition',
                          active
                            ? 'border-amber-300 bg-amber-500/20'
                            : taken
                            ? 'border-stone-800 bg-stone-950/60 opacity-40 cursor-not-allowed'
                            : 'border-stone-700 hover:border-amber-400/60 bg-stone-900/70 cursor-pointer',
                        ].join(' ')}
                      >
                        <span
                          className="w-6 h-6 rounded-full border border-white/60"
                          style={{ backgroundColor: c.fill }}
                        />
                        <span className="text-[11px] font-bold">{c.nameTh}</span>
                        {taken && <span className="text-[9px] text-red-300">จองแล้ว</span>}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    window.history.replaceState({}, '', window.location.pathname);
                    setMode('home');
                  }}
                  className="px-4 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-300 text-sm font-bold cursor-pointer"
                >
                  สร้าง/เข้าห้องอื่น
                </button>
                <button
                  type="submit"
                  disabled={
                    busy ||
                    !name.trim() ||
                    (isInviteExistingRoom && (roomPreview.phase !== 'LOBBY' || roomPreview.playerCount >= 5))
                  }
                  className="flex-1 py-3 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed text-stone-950 font-extrabold text-base shadow-lg shadow-amber-900/50 cursor-pointer"
                >
                  {isInviteExistingRoom
                    ? '🚂 ยืนยันชื่อและเข้าร่วมห้อง'
                    : isInviteFreshCode
                    ? '🚂 สร้างห้องนี้เลย'
                    : '🚂 เข้าสู่ห้อง'}
                </button>
              </div>
            </form>
          ) : (
            /* STANDARD HOME SCREEN: Create or Join */
            <form onSubmit={handleHomeSubmit} className="space-y-5">
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-black/45 border border-amber-500/20">
                <button
                  type="button"
                  onClick={() => setMode('home')}
                  className={[
                    'py-2 rounded-lg text-sm font-extrabold transition cursor-pointer',
                    mode !== 'join'
                      ? 'bg-amber-500 text-stone-950 shadow'
                      : 'text-stone-300 hover:text-amber-200',
                  ].join(' ')}
                >
                  ✨ สร้างห้องใหม่
                </button>
                <button
                  type="button"
                  onClick={() => setMode('join')}
                  className={[
                    'py-2 rounded-lg text-sm font-extrabold transition cursor-pointer',
                    mode === 'join'
                      ? 'bg-amber-500 text-stone-950 shadow'
                      : 'text-stone-300 hover:text-amber-200',
                  ].join(' ')}
                >
                  🎟️ เข้าร่วมด้วยรหัสห้อง
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-amber-300/90 mb-1.5">
                  ชื่อเล่นของคุณ *
                </label>
                <input
                  type="text"
                  maxLength={20}
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="กรอกชื่อเล่น..."
                  className="w-full px-4 py-3 rounded-xl bg-black/50 border border-amber-500/40 focus:border-amber-300 text-stone-100 placeholder:text-stone-500 outline-none font-semibold"
                />
              </div>

              {mode === 'join' && (
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-amber-300/90 mb-1.5">
                    รหัสห้อง (5 ตัวอักษร) *
                  </label>
                  <input
                    type="text"
                    maxLength={8}
                    required
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value.toUpperCase())}
                    placeholder="เช่น X7K9P"
                    className="w-full px-4 py-3 rounded-xl bg-black/50 border border-amber-500/40 focus:border-amber-300 text-amber-200 font-mono text-lg tracking-widest uppercase placeholder:text-stone-500 outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-amber-300/90 mb-2">
                  สีตู้รถไฟที่ต้องการ
                </label>
                <div className="grid grid-cols-5 gap-2">
                  {PLAYER_COLORS.map((c) => {
                    const active = selectedColor === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedColor(c.id)}
                        className={[
                          'rounded-xl p-2 border-2 flex flex-col items-center gap-1 transition cursor-pointer',
                          active
                            ? 'border-amber-300 bg-amber-500/20'
                            : 'border-stone-700 hover:border-amber-400/60 bg-stone-900/70',
                        ].join(' ')}
                      >
                        <span
                          className="w-6 h-6 rounded-full border border-white/60"
                          style={{ backgroundColor: c.fill }}
                        />
                        <span className="text-[11px] font-bold">{c.nameTh}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || !name.trim() || (mode === 'join' && !manualCode.trim())}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed text-stone-950 font-extrabold text-base shadow-lg shadow-amber-900/50 cursor-pointer"
              >
                {mode === 'join' ? '🎟️ เข้าร่วมห้อง' : '🚂 สร้างห้องเล่นกับเพื่อน'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
