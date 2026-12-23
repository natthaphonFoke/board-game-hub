import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { TRAIN_CARD_TYPES } from './constants/cards';
import { sound } from './utils/sound';
import LobbyScreen from './components/LobbyScreen';
import MapBoard from './components/MapBoard';
import LeftSidebar from './components/LeftSidebar';
import RightSidebar from './components/RightSidebar';
import BottomDock from './components/BottomDock';
import ClaimRouteModal from './components/ClaimRouteModal';
import TicketSelectionModal from './components/TicketSelectionModal';
import GrandRevealModal from './components/GrandRevealModal';

const NORMAL_COLORS = TRAIN_CARD_TYPES.filter((c) => c.id !== 'wild').map((c) => c.id);

function getSessionKey(roomCode) {
  return `ttr_session_${String(roomCode || '').toUpperCase()}`;
}

function readUrlRoomCode() {
  const params = new URLSearchParams(window.location.search);
  return String(params.get('room') || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

export default function App() {
  const socketRef = useRef(null);
  const [connected, setConnected] = useState(false);
  const [mapData, setMapData] = useState(null);
  const [gameState, setGameState] = useState(null);
  const [inviteRoomCode, setInviteRoomCode] = useState(() => readUrlRoomCode());
  const [roomPreview, setRoomPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [closedNotice, setClosedNotice] = useState('');
  const [muted, setMuted] = useState(() => sound.isMuted());
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [highlightedTicket, setHighlightedTicket] = useState(null);
  const [longestPathHighlightIds, setLongestPathHighlightIds] = useState([]);
  const [flushBannerVisible, setFlushBannerVisible] = useState(false);
  const [confirmCloseGame, setConfirmCloseGame] = useState(false);

  // Refs for detecting state transitions to trigger subtle Web Audio cues
  const prevTurnMineRef = useRef(false);
  const prevClaimSeqRef = useRef(0);
  const prevFlushSeqRef = useRef(0);
  const prevFinalRoundRef = useRef(false);
  const prevCompletedTicketIdsRef = useRef(new Set());

  const citiesById = useMemo(() => {
    if (!mapData) return {};
    return Object.fromEntries(mapData.cities.map((c) => [c.id, c]));
  }, [mapData]);

  // Load ttr_usa_map.json as single source of truth from server
  useEffect(() => {
    fetch('./api/map')
      .then((r) => r.json())
      .then((data) => setMapData(data))
      .catch((err) => {
        console.error('Failed to load map:', err);
        setErrorMsg('ไม่สามารถโหลดข้อมูลแผนที่ได้ กรุณารีเฟรชหน้าเว็บ');
      });
  }, []);

  const fetchRoomPreview = useCallback((code) => {
    if (!code) {
      setRoomPreview(null);
      return;
    }
    setLoadingPreview(true);
    fetch(`./api/rooms/${encodeURIComponent(code)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => setRoomPreview(data))
      .catch(() => setRoomPreview(null))
      .finally(() => setLoadingPreview(false));
  }, []);

  // Connect Socket.IO to /ticket-to-ride namespace
  useEffect(() => {
    const sock = io('/ticket-to-ride', {
      transports: ['websocket', 'polling'],
      reconnection: true,
    });
    socketRef.current = sock;

    sock.on('connect', () => {
      setConnected(true);
      const urlCode = readUrlRoomCode();
      if (urlCode) {
        const savedToken = localStorage.getItem(getSessionKey(urlCode));
        if (savedToken) {
          // Existing player returning after refresh/disconnect -> auto-reconnect to seat
          sock.emit('room:reconnect', { roomCode: urlCode, playerToken: savedToken }, (res) => {
            if (res?.ok && res.state) {
              setGameState(res.state);
              setErrorMsg('');
            } else {
              // Stale token or closed room -> clear token and show normal Name/Join prompt
              localStorage.removeItem(getSessionKey(urlCode));
              setInviteRoomCode(urlCode);
              fetchRoomPreview(urlCode);
            }
          });
        } else {
          // Brand new friend clicking invite link -> DO NOT auto-join! Fetch room preview & prompt for Name!
          setInviteRoomCode(urlCode);
          fetchRoomPreview(urlCode);
        }
      }
    });

    sock.on('disconnect', () => {
      setConnected(false);
    });

    sock.on('game:state', (nextState) => {
      setGameState(nextState);
    });

    sock.on('room:closed', ({ roomCode, message }) => {
      if (roomCode) localStorage.removeItem(getSessionKey(roomCode));
      setGameState(null);
      setSelectedRoute(null);
      setHighlightedTicket(null);
      setLongestPathHighlightIds([]);
      setInviteRoomCode('');
      setRoomPreview(null);
      window.history.replaceState({}, '', window.location.pathname);
      setClosedNotice(message || 'โฮสต์ได้ปิดห้องนี้แล้ว');
    });

    sock.on('room:kicked', ({ roomCode, message }) => {
      if (roomCode) localStorage.removeItem(getSessionKey(roomCode));
      setGameState(null);
      setInviteRoomCode('');
      window.history.replaceState({}, '', window.location.pathname);
      setClosedNotice(message || 'คุณถูกเชิญออกจากห้อง');
    });

    return () => {
      sock.disconnect();
    };
  }, [fetchRoomPreview]);

  // Audio & visual feedback on state transitions
  useEffect(() => {
    if (!gameState) {
      prevTurnMineRef.current = false;
      prevClaimSeqRef.current = 0;
      prevFlushSeqRef.current = 0;
      prevFinalRoundRef.current = false;
      prevCompletedTicketIdsRef.current = new Set();
      return;
    }

    // 1. Your turn bell
    if (gameState.isMyTurn && !prevTurnMineRef.current && gameState.phase === 'PLAYING') {
      sound.playTurnBell();
    }
    prevTurnMineRef.current = Boolean(gameState.isMyTurn);

    // 2. Claimed route whistle
    const claimSeq = gameState.lastClaimedRoute?.seq || 0;
    if (claimSeq > prevClaimSeqRef.current && prevClaimSeqRef.current > 0) {
      sound.playClaimRoute();
    }
    prevClaimSeqRef.current = claimSeq;

    // 3. 3-Locomotive Flush banner + sound
    const flushSeq = gameState.lastFlushEvent?.seq || 0;
    if (flushSeq > prevFlushSeqRef.current && prevFlushSeqRef.current > 0) {
      sound.playFlush();
      setFlushBannerVisible(true);
      setTimeout(() => setFlushBannerVisible(false), 3800);
    }
    prevFlushSeqRef.current = flushSeq;

    // 4. Final round alert
    if (gameState.isFinalRound && !prevFinalRoundRef.current) {
      sound.playFinalRound();
    }
    prevFinalRoundRef.current = Boolean(gameState.isFinalRound);

    // 5. Newly completed personal destination ticket chime
    const nowCompleted = new Set(
      (gameState.myTickets || []).filter((t) => t.completed).map((t) => t.id),
    );
    let newlyCompleted = false;
    for (const id of nowCompleted) {
      if (!prevCompletedTicketIdsRef.current.has(id)) {
        newlyCompleted = true;
        break;
      }
    }
    if (newlyCompleted && prevCompletedTicketIdsRef.current.size >= 0 && gameState.turnNumber > 1) {
      sound.playTicketComplete();
    }
    prevCompletedTicketIdsRef.current = nowCompleted;
  }, [gameState]);

  const emitAction = useCallback((event, payload = {}) => {
    return new Promise((resolve) => {
      const sock = socketRef.current;
      if (!sock || !sock.connected) {
        setErrorMsg('ยังไม่ได้เชื่อมต่อกับเซิร์ฟเวอร์');
        resolve({ ok: false });
        return;
      }
      setBusy(true);
      setErrorMsg('');
      sock.emit(event, payload, (res) => {
        setBusy(false);
        if (!res?.ok && res?.error) {
          setErrorMsg(res.error);
        }
        resolve(res || { ok: false });
      });
    });
  }, []);

  const persistJoinedRoom = (roomCode, playerToken, name) => {
    localStorage.setItem(getSessionKey(roomCode), playerToken);
    if (name) localStorage.setItem('itb_name', name);
    const nextUrl = `${window.location.pathname}?room=${encodeURIComponent(roomCode)}`;
    window.history.replaceState({}, '', nextUrl);
    setInviteRoomCode(roomCode);
  };

  const handleCreateRoom = async ({ name, color, roomCode }) => {
    const res = await emitAction('room:create', { name, color, roomCode });
    if (res?.ok && res.state) {
      persistJoinedRoom(res.roomCode, res.playerToken, name);
      setGameState(res.state);
    }
  };

  const handleJoinRoom = async ({ roomCode, name, color }) => {
    const res = await emitAction('room:join', { roomCode, name, color });
    if (res?.ok && res.state) {
      persistJoinedRoom(res.roomCode, res.playerToken, name);
      setGameState(res.state);
    } else if (roomCode) {
      fetchRoomPreview(roomCode);
    }
  };

  const handleLeaveRoom = async () => {
    const code = gameState?.roomCode;
    await emitAction('room:leave', {});
    if (code) localStorage.removeItem(getSessionKey(code));
    setGameState(null);
    setSelectedRoute(null);
    setInviteRoomCode('');
    setRoomPreview(null);
    window.history.replaceState({}, '', window.location.pathname);
  };

  const handleCloseRoom = async () => {
    const code = gameState?.roomCode;
    const res = await emitAction('room:close', {});
    if (res?.ok) {
      if (code) localStorage.removeItem(getSessionKey(code));
      setGameState(null);
      setSelectedRoute(null);
      setInviteRoomCode('');
      setRoomPreview(null);
      window.history.replaceState({}, '', window.location.pathname);
      setClosedNotice('ปิดห้องเรียบร้อยแล้ว');
    }
  };

  const handleDrawFaceUp = async (slotIndex) => {
    const res = await emitAction('game:draw_faceup_card', { slotIndex });
    if (res?.ok) sound.playCardDraw();
  };

  const handleDrawBlind = async () => {
    const res = await emitAction('game:draw_blind_card', {});
    if (res?.ok) sound.playCardDraw();
  };

  const handleClaimRoute = async (payload) => {
    const res = await emitAction('game:claim_route', payload);
    if (res?.ok) {
      setSelectedRoute(null);
    }
  };

  const handleDrawTickets = async () => {
    const res = await emitAction('game:draw_tickets', {});
    if (res?.ok) sound.playCardDraw();
  };

  const handleKeepInitialTickets = async (ticketIds) => {
    await emitAction('game:keep_initial_tickets', { ticketIds });
  };

  const handleKeepDrawnTickets = async (ticketIds) => {
    await emitAction('game:keep_drawn_tickets', { ticketIds });
  };

  const handlePassForced = async () => {
    await emitAction('game:pass_forced', {});
  };

  // Compute which routes the viewer can legally claim RIGHT NOW (for golden hover glow & click)
  const claimableRouteIds = useMemo(() => {
    const set = new Set();
    if (!mapData || !gameState || gameState.phase !== 'PLAYING') return set;
    if (!gameState.isMyTurn || gameState.turnSubState !== 'IDLE') return set;

    const me = gameState.players.find((p) => p.id === gameState.viewerId);
    if (!me) return set;

    const counts = gameState.myHandCounts || {};
    const wilds = counts.wild || 0;
    const lockedSet = new Set(gameState.lockedRouteIds || []);

    for (const r of mapData.routes) {
      if (gameState.claimedRoutes[r.id]) continue;
      if (lockedSet.has(r.id)) continue;
      if (me.trainsLeft < r.length) continue;
      if (r.isDouble && r.pairId && gameState.claimedRoutes[r.pairId] === me.id) continue;

      if (r.color !== 'gray') {
        if ((counts[r.color] || 0) + wilds >= r.length) set.add(r.id);
      } else {
        if (wilds >= r.length || NORMAL_COLORS.some((c) => (counts[c] || 0) + wilds >= r.length)) {
          set.add(r.id);
        }
      }
    }
    return set;
  }, [mapData, gameState]);

  // Show Lobby when not in an active game
  if (!gameState || gameState.phase === 'LOBBY') {
    return (
      <LobbyScreen
        gameState={gameState}
        inviteRoomCode={inviteRoomCode}
        roomPreview={roomPreview}
        loadingPreview={loadingPreview}
        busy={busy}
        errorMsg={errorMsg}
        closedNotice={closedNotice}
        onClearNotice={() => setClosedNotice('')}
        onRefreshPreview={fetchRoomPreview}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onSelectColor={(color) => emitAction('room:select_color', { color })}
        onToggleReady={(ready) => emitAction('room:ready', { ready })}
        onKickPlayer={(targetPlayerId) => emitAction('room:kick', { targetPlayerId })}
        onStartGame={() => emitAction('room:start', {})}
        onLeaveRoom={handleLeaveRoom}
        onCloseRoom={handleCloseRoom}
      />
    );
  }

  // Build Top-Center Turn Status Banner text
  const currentPlayer = gameState.players.find((p) => p.id === gameState.currentPlayerId);
  let turnBanner = '';
  let bannerTone = 'bg-[#261b12]/95 border-amber-500/40 text-amber-100';

  if (gameState.phase === 'INITIAL_TICKETS') {
    turnBanner = `🎟️ ช่วงเลือกตั๋วเริ่มต้น (${gameState.initialTicketProgress?.readyCount || 0}/${gameState.initialTicketProgress?.totalCount || 0} คนพร้อมแล้ว)`;
  } else if (gameState.phase === 'FINISHED') {
    turnBanner = '🏆 จบเกมแล้ว — กำลังสรุปคะแนนสุดท้าย';
    bannerTone = 'bg-amber-500/25 border-amber-300 text-amber-100';
  } else if (gameState.isMyTurn) {
    bannerTone = 'bg-gradient-to-r from-amber-500/30 via-yellow-500/25 to-amber-500/30 border-amber-300 text-amber-100 shadow-[0_0_20px_rgba(251,191,36,0.3)]';
    if (gameState.turnSubState === 'DRAWING_SECOND_CARD') {
      turnBanner = '✨ ตาของคุณ — เหลือจั่วการ์ดรถไฟอีก 1 ใบ (ห้ามเลือกหัวรถจักรสีรุ้งจากแถวหงาย)';
    } else if (gameState.turnSubState === 'CHOOSING_TICKETS') {
      turnBanner = '🎟️ ตาของคุณ — เลือกเก็บตั๋วภารกิจอย่างน้อย 1 ใบ';
    } else if (gameState.canPassForced) {
      turnBanner = '⚠️ ตาของคุณ — ไม่มีแอ็กชันที่ทำได้ กรุณากดผ่านเทิร์นด้านล่างขวา';
    } else {
      turnBanner = '🚂 ตาของคุณ — เลือกจั่วการ์ดรถไฟ, คลิกเส้นทางบนแผนที่เพื่อยึด หรือจั่วตั๋วภารกิจ';
    }
  } else {
    turnBanner = `⏳ กำลังรอ ${currentPlayer?.name || 'ผู้เล่น'} ตัดสินใจ...`;
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col p-2.5 gap-2.5 bg-[#120d09]">
      {/* Top Bar: Branding, Room Code, Turn Banner, Mute, Leave/Close Room */}
      <header className="flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <a
            href="/"
            title="กลับหน้า Board Game Hub"
            className="px-2.5 py-1.5 rounded-xl brass-panel hover:border-amber-300 text-xs font-extrabold text-amber-200 transition"
          >
            🎲 Hub
          </a>
          <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl brass-panel">
            <span className="font-display font-bold text-sm text-amber-200 tracking-wide">
              TICKET TO RIDE
            </span>
            <span className="font-mono text-xs px-2 py-0.5 rounded bg-black/50 text-amber-300 border border-amber-500/30">
              #{gameState.roomCode}
            </span>
          </div>
        </div>

        {/* Center Status Banner */}
        <div
          className={[
            'flex-1 max-w-2xl px-4 py-1.5 rounded-xl border text-center text-xs sm:text-sm font-extrabold truncate transition-all',
            bannerTone,
          ].join(' ')}
        >
          {gameState.isFinalRound && gameState.phase === 'PLAYING' && (
            <span className="mr-2 px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-black animate-pulse">
              🚨 รอบสุดท้าย!
            </span>
          )}
          {turnBanner}
        </div>

        {/* Right Utility Controls: Sound Mute + Leave / Close Room */}
        <div className="flex items-center gap-1.5 shrink-0">
          {!connected && (
            <span className="px-2 py-1 rounded-lg bg-red-900/80 text-red-200 text-[11px] font-bold animate-pulse">
              กำลังเชื่อมต่อใหม่...
            </span>
          )}

          <button
            type="button"
            onClick={() => setMuted(sound.toggleMute())}
            title={muted ? 'เปิดเสียงแจ้งเตือน' : 'ปิดเสียงแจ้งเตือน'}
            className="px-2.5 py-1.5 rounded-xl brass-panel hover:border-amber-300 text-xs font-bold text-amber-200 cursor-pointer"
          >
            {muted ? '🔇' : '🔊'}
          </button>

          {gameState.isHost && (
            <button
              type="button"
              onClick={() => setConfirmCloseGame(true)}
              title="ปิดห้องนี้ (Host)"
              className="px-3 py-1.5 rounded-xl bg-red-950/85 hover:bg-red-900 border border-red-500/50 text-red-200 text-xs font-extrabold cursor-pointer"
            >
              🗑️ ปิดห้อง
            </button>
          )}

          <button
            type="button"
            onClick={handleLeaveRoom}
            title="ออกจากห้อง"
            className="px-2.5 py-1.5 rounded-xl brass-panel hover:border-amber-300 text-xs font-bold text-stone-300 cursor-pointer"
          >
            ออก
          </button>
        </div>
      </header>

      {/* Error Toast */}
      {errorMsg && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-red-950/95 border border-red-400 text-red-100 text-xs sm:text-sm font-bold shadow-2xl flex items-center gap-3">
          <span>⚠️ {errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-red-300 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Main 3-Column Board Area (Zone B | Zone A | Zone C) */}
      <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[235px_minmax(0,1fr)_245px] gap-2.5">
        {/* Zone B: Left Sidebar */}
        <div className="hidden lg:block min-h-0">
          <LeftSidebar gameState={gameState} />
        </div>

        {/* Zone A: Interactive SVG Map (~68% width on desktop) */}
        <div className="min-h-0 h-full">
          <MapBoard
            mapData={mapData}
            gameState={gameState}
            claimableRouteIds={claimableRouteIds}
            highlightedTicket={highlightedTicket}
            longestPathHighlightIds={longestPathHighlightIds}
            onSelectRoute={(route) => setSelectedRoute(route)}
          />
        </div>

        {/* Zone C: Right Sidebar */}
        <div className="min-h-0">
          <RightSidebar
            gameState={gameState}
            busy={busy}
            flushBannerVisible={flushBannerVisible}
            onDrawFaceUp={handleDrawFaceUp}
            onDrawBlind={handleDrawBlind}
            onDrawTickets={handleDrawTickets}
          />
        </div>
      </main>

      {/* Zone D: Bottom Dock */}
      <div className="shrink-0">
        <BottomDock
          gameState={gameState}
          onHoverTicket={setHighlightedTicket}
          onPassForced={handlePassForced}
          busy={busy}
        />
      </div>

      {/* Overlays & Modals */}
      {gameState.phase === 'INITIAL_TICKETS' && (
        <TicketSelectionModal
          mode="initial"
          pendingTickets={gameState.myPendingTickets}
          alreadyKept={gameState.myHasKeptInitialTickets}
          progress={gameState.initialTicketProgress}
          busy={busy}
          onHoverTicket={setHighlightedTicket}
          onConfirm={handleKeepInitialTickets}
        />
      )}

      {gameState.phase === 'PLAYING' &&
        gameState.isMyTurn &&
        gameState.turnSubState === 'CHOOSING_TICKETS' && (
          <TicketSelectionModal
            mode="midgame"
            pendingTickets={gameState.myPendingTickets}
            alreadyKept={false}
            busy={busy}
            onHoverTicket={setHighlightedTicket}
            onConfirm={handleKeepDrawnTickets}
          />
        )}

      {selectedRoute && (
        <ClaimRouteModal
          route={selectedRoute}
          citiesById={citiesById}
          handCounts={gameState.myHandCounts}
          busy={busy}
          onConfirm={handleClaimRoute}
          onClose={() => setSelectedRoute(null)}
        />
      )}

      {gameState.phase === 'FINISHED' && gameState.finalScoring && (
        <GrandRevealModal
          finalScoring={gameState.finalScoring}
          isHost={gameState.isHost}
          busy={busy}
          onHighlightTicket={setHighlightedTicket}
          onHighlightLongestPath={setLongestPathHighlightIds}
          onRematch={() => emitAction('room:rematch', { returnToLobby: false })}
          onBackToLobby={() => emitAction('room:rematch', { returnToLobby: true })}
          onCloseRoom={handleCloseRoom}
        />
      )}

      {/* Confirm Close Room Modal (in-game) */}
      {confirmCloseGame && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm brass-panel rounded-2xl p-5 space-y-4">
            <h3 className="text-lg font-extrabold text-amber-100">ยืนยันการปิดห้อง?</h3>
            <p className="text-sm text-stone-300">
              เกมในห้อง <span className="font-mono font-bold text-amber-300">#{gameState.roomCode}</span> จะถูกยุติทันที และผู้เล่นทุกคนจะถูกนำออกจากห้อง
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmCloseGame(false)}
                className="px-4 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-200 text-sm font-bold cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmCloseGame(false);
                  handleCloseRoom();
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
