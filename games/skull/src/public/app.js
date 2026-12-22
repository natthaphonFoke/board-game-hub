import {
  CLANS,
  DISC_TYPES,
  PHASES,
  createGame,
  getLegalActions,
  getPlayer,
  getTotalDiscsOnTable,
  getUnflippedCount,
  placeDisc,
  placeBid,
  passBid,
  revealDisc,
  discardOwnDisc,
  discardOpponentDisc,
  chooseNextStarter,
  startNextRound,
} from './engine/skullEngine.js';
import { chooseBotAction } from './engine/aiBot.js';

const APP_BASE = window.location.pathname.startsWith('/games/skull') ? '/games/skull' : '';
const apiUrl = (p) => `${APP_BASE}${p}`;
const assetUrl = (p) => (p && p.startsWith('/') ? `${APP_BASE}${p}` : `${APP_BASE}/${p || ''}`);

/* ==========================================================================
   Internationalization (Thai default + English toggle)
   ========================================================================== */
const I18N = {
  th: {
    subtitle: 'บอร์ดเกมบลัฟชิงไหวพริบ',
    round: 'รอบที่',
    tableDiscs: 'การ์ดบนโต๊ะ',
    currentBid: 'เดิมพันสูงสุด',
    rulesBtn: 'กติกา',
    newGameBtn: 'ตั้งค่าใหม่',
    setupHeading: 'เตรียมโต๊ะประลองบลัฟ',
    setupDesc:
      'วางดอกไม้หรือซ่อนกะโหลก ท้าประมูล และเปิดการ์ดโดยห้ามเจอกะโหลก — ชนะ 2 รอบหรืออยู่รอดเป็นคนสุดท้ายเพื่อครองชัย!',
    modeLabel: 'โหมดการเล่น',
    modeOnline: '🌐 ออนไลน์กับเพื่อน',
    modeSolo: '🤖 เล่นกับบอท AI',
    modePassPlay: '👥 สลับมือ (Pass & Play)',
    nicknameLabel: 'ชื่อเล่นของคุณ',
    roomCodeLabel: 'รหัสห้อง (ถ้ามี)',
    createRoomBtn: '✨ สร้างห้องออนไลน์ใหม่',
    joinRoomBtn: '🚪 เข้าร่วมด้วยรหัสห้อง',
    openRoomsLabel: 'ห้องที่เปิดรออยู่ตอนนี้',
    lobbyRoomLabel: 'ห้องเล่นออนไลน์',
    copyInviteBtn: '📋 คัดลอกลิงก์เชิญเพื่อน',
    copiedInviteBtn: '✅ คัดลอกลิงก์แล้ว!',
    leaveRoomBtn: 'ออกจากห้อง',
    addBotBtn: '+ เพิ่มบอท AI',
    waitingForHost: 'กำลังรอหัวหน้าห้องกดเริ่มเกม...',
    lobbyNeedMore: (n) => `มีผู้เล่น ${n}/6 คน — ต้องมีอย่างน้อย 3 คน (ส่งลิงก์เชิญเพื่อนหรือกดเพิ่มบอท AI ได้เลย)`,
    lobbyReady: (n) => `พร้อมเล่นแล้ว! (${n}/6 คน) — หัวหน้าห้องกดเริ่มเกมได้เลย`,
    hostTag: '👑 หัวหน้าห้อง',
    youTag: '(คุณ)',
    playerCountLabel: 'จำนวนผู้เล่น (3–6 คน)',
    startGameBtn: 'เริ่มเกม SKULL',
    targetFlowers: 'เป้าหมายดอกไม้',
    nextRoundBtn: 'เริ่มรอบถัดไป',
    logTitle: 'บันทึกเกม',
    passDeviceTo: 'ส่งต่อหน้าจอให้',
    privacyHint: 'ตรวจสอบให้แน่ใจว่าผู้เล่นอื่นไม่ได้แอบดูการ์ดในมือของคุณ',
    readyBtn: 'พร้อมแล้ว — เปิดมือของฉัน',
    championLabel: 'ผู้ชนะแห่งโต๊ะ SKULL',
    rematchBtn: 'เล่นรอบใหม่ด้วยผู้เล่นเดิม',
    backSetupBtn: 'กลับหน้าตั้งค่า',
    backLobbyBtn: 'กลับห้องรอ',
    rulesModalTitle: 'กติกาทางการของบอร์ดเกม SKULL',
    human: 'ผู้เล่นจริง',
    botCautious: 'บอท (ระวังตัว)',
    botBalanced: 'บอท (สมดุล)',
    botBold: 'บอท (บ้าระห่ำ)',
    flower: 'ดอกไม้',
    skull: 'กะโหลก',
    inHand: 'ในมือ',
    lost: 'เสียไป',
    stackCount: (n) => `${n} ใบ`,
    turnBadge: 'ตาเล่น',
    passedBadge: 'หมอบ',
    bidderBadge: (b) => `ท้า ${b}`,
    eliminatedBadge: 'ตกรอบ',
    bidBtn: (n) => `ท้าเปิด ${n} ใบ`,
    raiseBtn: (n) => `เพิ่มเป็น ${n}`,
    passBtn: 'หมอบ (Pass)',
    mustBidHint: 'การ์ดในมือหมดแล้ว — บังคับเปิดประมูล!',
    botThinking: (name) => `${name} กำลังคิด...`,
    waitingTurn: (name) => `รอตาของ ${name}...`,
    handEmpty: 'ไม่มีการ์ดเหลือในมือแล้ว',
    errRoomNotFound: 'ไม่พบห้องรหัสนี้ หรือห้องถูกปิดไปแล้ว',
    errRoomFull: 'ห้องนี้เต็มแล้ว (ครบ 6 คน)',
    errGameStarted: 'เกมในห้องนี้เริ่มเล่นไปแล้ว',
    errEnterCode: 'กรุณาใส่รหัสห้องก่อนกดเข้าร่วม',
    phaseInitialTitle: 'เฟส 1: วางการ์ดใบแรก',
    phaseInitialSub: (name) => `${name} เลือกวางการ์ด 1 ใบคว่ำหน้าลงบนแผ่นรองของตัวเอง`,
    phasePlayOrBidTitle: 'เฟส 2: วางการ์ดเพิ่ม หรือ เปิดประมูล',
    phasePlayOrBidSub: (name) => `${name} เลือกวางการ์ดเพิ่มบนกองตัวเอง หรือประกาศจำนวนดอกไม้ที่กล้าเปิด`,
    phaseBiddingTitle: 'เฟส 3: ช่วงประมูลท้าดวล',
    phaseBiddingSub: (name, bid) => `เดิมพันปัจจุบัน ${bid} ดอก — ตาของ ${name} ตัดสินใจเพิ่มเดิมพันหรือหมอบ`,
    phaseRevealingTitle: 'เฟส 4: เปิดการ์ดพิสูจน์ความจริง!',
    phaseRevealingOwn: (name, cur, target) => `${name} ต้องเปิดกองของตัวเองก่อนทั้งหมด! (เปิดแล้ว ${cur}/${target})`,
    phaseRevealingAny: (name, cur, target) => `${name} เลือกเปิดใบบนสุดจากกองของผู้เล่นอื่น (เปิดแล้ว ${cur}/${target})`,
    discardOwnTitle: 'เปิดเจอกะโหลกของตัวเอง!',
    discardOwnDesc: (name) => `กติกาทางการ: ${name} มีสิทธิ์เลือกทิ้งการ์ด 1 ใบจากมือของตัวเองออกจากเกมแบบถาวร`,
    discardOppTitle: 'เปิดเจอกะโหลกของคู่แข่ง!',
    discardOppDesc: (chooser, victim) =>
      `${chooser} สุ่มเลือกการ์ดคว่ำหน้า 1 ใบจากมือของ ${victim} เพื่อทำลายทิ้งจากเกมแบบลับๆ`,
    chooseStarterTitle: 'เลือกผู้เล่นเริ่มรอบถัดไป',
    chooseStarterDesc: (name) => `${name} ตกรอบจากกะโหลกตัวเอง — เลือกผู้เล่นที่เหลืออยู่ 1 คนเพื่อเริ่มรอบถัดไป`,
    roundSuccessTitle: (name) => `${name} ท้าชิงสำเร็จ! (+1 คะแนน)`,
    roundSuccessDesc: (bid, pts) =>
      `เปิดดอกไม้ครบ ${bid} ใบโดยไม่เจอกะโหลก! พลิกแผ่นรองเป็นด้านทอง (${pts}/2 คะแนน) และได้เริ่มรอบถัดไป`,
    roundFailOwnTitle: (name) => `${name} เจอกะโหลกตัวเอง!`,
    roundFailOwnDesc: (name, elim) =>
      elim
        ? `${name} เสียการ์ดใบสุดท้ายและตกรอบออกจากเกม!`
        : `${name} เสียการ์ดไป 1 ใบอย่างถาวร (เฉพาะเจ้าตัวที่รู้ว่าเสียใบไหน) และได้เริ่มรอบถัดไป`,
    roundFailOppTitle: (challenger, owner) => `${challenger} เจอกะโหลกของ ${owner}!`,
    roundFailOppDesc: (challenger, owner, elim) =>
      elim
        ? `${challenger} เสียการ์ดใบสุดท้ายและตกรอบ! ${owner} ได้สิทธิ์เริ่มรอบถัดไป`
        : `${owner} สุ่มทำลายการ์ดของ ${challenger} ไป 1 ใบ และได้สิทธิ์เริ่มรอบถัดไป`,
    winTwoPoints: 'ทำภารกิจท้าชิงสำเร็จครบ 2 คะแนน (พลิกแผ่นรองครบ 2 ครั้ง)!',
    winLastSurvivor: 'ผู้รอดชีวิตคนสุดท้ายบนโต๊ะ!',
    pointsLabel: (p) => `${p} คะแนน`,
    discsLeftLabel: (n) => `เหลือ ${n} ใบ`,
    rulesHtml: `
      <h4>🎯 เป้าหมายของเกม</h4>
      <ul>
        <li>ทำภารกิจท้าชิงสำเร็จครบ <strong>2 ครั้ง</strong> (ได้ 2 คะแนน) หรือเป็น<strong>ผู้รอดชีวิตคนสุดท้าย</strong>ที่ยังเหลือการ์ดอยู่</li>
      </ul>
      <h4>🃏 อุปกรณ์ของผู้เล่นแต่ละคน</h4>
      <ul>
        <li>แผ่นรอง (Play Mat) 1 แผ่น — ด้านปกติ (0 คะแนน) และด้านทอง (1 คะแนน)</li>
        <li>การ์ดวงกลม 4 ใบ: <strong>ดอกไม้ (Flower) 3 ใบ</strong> และ <strong>กะโหลก (Skull) 1 ใบ</strong> (ด้านหลังเหมือนกันทุกใบ)</li>
      </ul>
      <h4>🔄 ลำดับการเล่นในแต่ละรอบ</h4>
      <ul>
        <li><strong>เฟส 1 — วางใบแรก:</strong> ทุกคนวางการ์ด 1 ใบคว่ำหน้าลงบนแผ่นรองของตัวเอง</li>
        <li><strong>เฟส 2 — วางเพิ่ม หรือ เปิดประมูล:</strong> วนตามเข็มนาฬิกา เลือกระหว่างวางการ์ดเพิ่มบนกองตัวเอง หรือประกาศจำนวนดอกไม้ที่จะเปิด (ตั้งแต่ 1 จนถึงจำนวนการ์ดทั้งหมดบนโต๊ะ) <em>*ถ้าการ์ดในมือหมด บังคับต้องเปิดประมูล</em></li>
        <li><strong>เฟส 3 — ประมูล:</strong> คนถัดไปต้องเลือก <strong>เพิ่มตัวเลข</strong> หรือ <strong>หมอบ (Pass)</strong> จนเหลือผู้เสนอสูงสุดเพียงคนเดียว (หรือมีคนท้าเต็มจำนวนการ์ดทั้งหมดบนโต๊ะ จะได้เป็นผู้ท้าชิงทันที)</li>
        <li><strong>เฟส 4 — เปิดการ์ด:</strong> ผู้ท้าชิง<strong>ต้องเปิดการ์ดในกองของตัวเองก่อนทั้งหมด</strong> (จากบนลงล่าง) จากนั้นจึงเลือกเปิดใบบนสุดจากกองของใครก็ได้ทีละใบ</li>
      </ul>
      <h4>⚖️ ผลลัพธ์และบทลงโทษ (กติกาทางการ 100%)</h4>
      <ul>
        <li><strong>สำเร็จ (เปิดดอกไม้ครบตามเดิมพัน):</strong> ได้ 1 คะแนน (พลิกแผ่นรองเป็นด้านทอง) และเริ่มรอบถัดไป ถ้าครบ 2 คะแนน ชนะทันที!</li>
        <li><strong>เจอกะโหลกของคนอื่น:</strong> เจ้าของกะโหลกจะ<strong>สุ่มหยิบการ์ดคว่ำหน้า 1 ใบ</strong>จากมือของผู้ท้าชิงทิ้งจากเกมแบบลับๆ (มีแค่ผู้ท้าชิงที่รู้ว่าเสียใบไหน) และเจ้าของกะโหลกเริ่มรอบถัดไป</li>
        <li><strong>เจอกะโหลกของตัวเอง:</strong> ผู้ท้าชิง<strong>เลือกเอง</strong>ว่าจะทิ้งการ์ดใบไหนของตัวเอง 1 ใบ และเริ่มรอบถัดไป (หากเสียใบสุดท้ายจนตกรอบ ผู้ท้าชิงเลือกได้ว่าใครเริ่มรอบถัดไป)</li>
      </ul>
    `,
  },
  en: {
    subtitle: 'The Quintessential Bluffing Game',
    round: 'Round',
    tableDiscs: 'On Table',
    currentBid: 'High Bid',
    rulesBtn: 'Rules',
    newGameBtn: 'Setup',
    setupHeading: 'Prepare the Bluffing Table',
    setupDesc:
      'Place Roses or hide a Skull, outbid rivals, and flip coasters without hitting a Skull — win 2 challenges or be the last survivor!',
    modeLabel: 'Game Mode',
    modeOnline: '🌐 Online with Friends',
    modeSolo: '🤖 Solo vs AI',
    modePassPlay: '👥 Pass & Play',
    nicknameLabel: 'Your Nickname',
    roomCodeLabel: 'Room Code (optional)',
    createRoomBtn: '✨ Create Online Room',
    joinRoomBtn: '🚪 Join by Room Code',
    openRoomsLabel: 'Open Rooms Right Now',
    lobbyRoomLabel: 'Online Room',
    copyInviteBtn: '📋 Copy Invite Link',
    copiedInviteBtn: '✅ Link Copied!',
    leaveRoomBtn: 'Leave Room',
    addBotBtn: '+ Add AI Bot',
    waitingForHost: 'Waiting for the room host to start...',
    lobbyNeedMore: (n) => `${n}/6 players — Need at least 3 players (share invite link or add AI bots)`,
    lobbyReady: (n) => `Ready to play! (${n}/6 players) — Host can start now`,
    hostTag: '👑 Host',
    youTag: '(You)',
    playerCountLabel: 'Players (3–6)',
    startGameBtn: 'Start SKULL',
    targetFlowers: 'Target Flowers',
    nextRoundBtn: 'Start Next Round',
    logTitle: 'Game Log',
    passDeviceTo: 'Pass the screen to',
    privacyHint: 'Make sure other players cannot peek at your hand.',
    readyBtn: 'Ready — Reveal My Hand',
    championLabel: 'SKULL Champion',
    rematchBtn: 'Rematch (Same Roster)',
    backSetupBtn: 'Back to Setup',
    backLobbyBtn: 'Back to Lobby',
    rulesModalTitle: 'Official SKULL Board Game Rules',
    human: 'Human',
    botCautious: 'AI (Cautious)',
    botBalanced: 'AI (Balanced)',
    botBold: 'AI (Bold)',
    flower: 'Flower',
    skull: 'Skull',
    inHand: 'Hand',
    lost: 'Lost',
    stackCount: (n) => `${n} disc${n === 1 ? '' : 's'}`,
    turnBadge: 'Turn',
    passedBadge: 'Passed',
    bidderBadge: (b) => `Bid ${b}`,
    eliminatedBadge: 'Out',
    bidBtn: (n) => `Bid ${n}`,
    raiseBtn: (n) => `Raise to ${n}`,
    passBtn: 'Pass',
    mustBidHint: 'Hand empty — you MUST start a bid!',
    botThinking: (name) => `${name} is thinking...`,
    waitingTurn: (name) => `Waiting for ${name}...`,
    handEmpty: 'No discs left in hand',
    errRoomNotFound: 'Room not found or has closed.',
    errRoomFull: 'This room is full (6 players max).',
    errGameStarted: 'This room has already started playing.',
    errEnterCode: 'Please enter a room code to join.',
    phaseInitialTitle: 'Phase 1: Initial Placement',
    phaseInitialSub: (name) => `${name}: place 1 disc face-down onto your play mat.`,
    phasePlayOrBidTitle: 'Phase 2: Place a Disc or Start a Bid',
    phasePlayOrBidSub: (name) => `${name}: stack another disc from your hand or declare a challenge bid.`,
    phaseBiddingTitle: 'Phase 3: Bidding Auction',
    phaseBiddingSub: (name, bid) => `Current bid is ${bid} — ${name} must Raise or Pass.`,
    phaseRevealingTitle: 'Phase 4: Resolution — Flip Coasters!',
    phaseRevealingOwn: (name, cur, target) => `${name} MUST flip ALL own discs first! (${cur}/${target} revealed)`,
    phaseRevealingAny: (name, cur, target) => `${name}: pick any opponent's top disc (${cur}/${target} revealed)`,
    discardOwnTitle: 'You Revealed Your Own Skull!',
    discardOwnDesc: (name) => `Official Rule: ${name} gets to choose which 1 of their own discs to permanently discard.`,
    discardOppTitle: 'Opponent Skull Triggered!',
    discardOppDesc: (chooser, victim) =>
      `${chooser}: blindly pick 1 face-down disc from ${victim}'s shuffled hand to permanently remove.`,
    chooseStarterTitle: 'Choose Next Round Starter',
    chooseStarterDesc: (name) => `${name} was eliminated by their own Skull — choose which active player starts next.`,
    roundSuccessTitle: (name) => `${name} Succeeded! (+1 Point)`,
    roundSuccessDesc: (bid, pts) =>
      `Revealed ${bid} Flowers with zero Skulls! Play mat flips to gold (${pts}/2 pts). Challenger starts next round.`,
    roundFailOwnTitle: (name) => `${name} Hit Their Own Skull!`,
    roundFailOwnDesc: (name, elim) =>
      elim
        ? `${name} lost their final disc and is eliminated!`
        : `${name} permanently lost 1 disc (kept secret from others) and starts the next round.`,
    roundFailOppTitle: (challenger, owner) => `${challenger} Hit ${owner}'s Skull!`,
    roundFailOppDesc: (challenger, owner, elim) =>
      elim
        ? `${challenger} lost their final disc and is eliminated! ${owner} starts next round.`
        : `${owner} blindly discarded 1 of ${challenger}'s discs and starts the next round.`,
    winTwoPoints: 'Won 2 successful challenges!',
    winLastSurvivor: 'Last survivor standing at the table!',
    pointsLabel: (p) => `${p} pt${p === 1 ? '' : 's'}`,
    discsLeftLabel: (n) => `${n} left`,
    rulesHtml: `
      <h4>🎯 Objective</h4>
      <ul>
        <li>Complete <strong>2 successful challenges</strong> (2 points) OR be the <strong>last player remaining</strong> with discs.</li>
      </ul>
      <h4>🃏 Components</h4>
      <ul>
        <li>1 double-sided Play Mat (Dark = 0 pts, Gilded Gold = 1 pt).</li>
        <li>4 circular coasters per player: <strong>3 Flowers</strong> and <strong>1 Skull</strong> with identical backs.</li>
      </ul>
      <h4>🔄 Round Flow</h4>
      <ul>
        <li><strong>1. Initial Placement:</strong> Every active player places 1 disc face-down on their mat.</li>
        <li><strong>2. Play or Bid:</strong> Clockwise, either add 1 disc to your stack OR start a bid (1 to total discs on table). <em>If your hand is empty, you MUST bid.</em></li>
        <li><strong>3. Bidding:</strong> Raise higher or Pass until one Challenger remains (bidding the exact table max wins the auction immediately).</li>
        <li><strong>4. Revealing:</strong> Challenger <strong>MUST flip all of their own discs first</strong> (top-to-bottom), then flip any opponent's top disc until reaching their bid or hitting a Skull.</li>
      </ul>
      <h4>⚖️ Official Penalty Rules</h4>
      <ul>
        <li><strong>Hit Opponent's Skull:</strong> The Skull owner blindly removes 1 random hidden disc from the Challenger's pool and starts the next round.</li>
        <li><strong>Hit Own Skull:</strong> The Challenger chooses which 1 of their own discs to discard and starts the next round (if eliminated, they choose who starts next).</li>
      </ul>
    `,
  },
};

/* ==========================================================================
   Web Audio Synthesizer (Tactile Tabletop Sound Effects)
   ========================================================================== */
class SoundFX {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playClack() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.065);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  playBid() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(560, now + 0.11);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playFlower() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.045);
      gain.gain.setValueAtTime(0.14, now + i * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.045 + 0.28);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.045);
      osc.stop(now + i * 0.045 + 0.3);
    });
  }

  playSkull() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [135, 96].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now + i * 0.07);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.65, now + 0.55);
      gain.gain.setValueAtTime(0.18, now + i * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.07);
      osc.stop(now + 0.6);
    });
  }

  playVictory() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.09);
      gain.gain.setValueAtTime(0.16, now + i * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.45);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.48);
    });
  }
}

const sfx = new SoundFX();

/* ==========================================================================
   Application State
   ========================================================================== */
const appState = {
  lang: 'th',
  mode: 'online', // 'online' | 'solo' | 'passplay'
  playerCount: 4,
  roster: [],
  game: null,
  selectedBid: 1,
  botTimer: null,
  lastHumanRevealedId: null,
  awaitingPrivacyConfirm: false,
  lastRosterConfigs: null,
  online: null, // { roomId, playerId, token, hostId, members, eventSource, lastLogLen }
};

const DEFAULT_NAMES_TH = ['คุณ (Player 1)', 'มาเตโอ', 'โซเฟีย', 'ดีเอโก้', 'คาเมล่า', 'ลูคัส'];
const DEFAULT_NAMES_EN = ['You', 'Mateo', 'Sofia', 'Diego', 'Camila', 'Lucas'];

function t(key, ...args) {
  const dict = I18N[appState.lang];
  const val = dict[key];
  return typeof val === 'function' ? val(...args) : val || key;
}

function getClan(clanId) {
  return CLANS.find((c) => c.id === clanId) || CLANS[0];
}

/* ==========================================================================
   DOM References
   ========================================================================== */
const el = {
  setupScreen: document.getElementById('setup-screen'),
  onlineLobbyScreen: document.getElementById('online-lobby-screen'),
  gameScreen: document.getElementById('game-screen'),
  hudStatus: document.getElementById('hud-status'),
  hudRoomChip: document.getElementById('hud-room-chip'),
  hudRoomCode: document.getElementById('hud-room-code'),
  hudRound: document.getElementById('hud-round'),
  hudTableCount: document.getElementById('hud-table-count'),
  hudBidChip: document.getElementById('hud-bid-chip'),
  hudBidValue: document.getElementById('hud-bid-value'),
  btnRules: document.getElementById('btn-rules'),
  btnSound: document.getElementById('btn-sound'),
  soundIcon: document.getElementById('sound-icon'),
  btnLang: document.getElementById('btn-lang'),
  btnNewGame: document.getElementById('btn-new-game'),
  modeSelector: document.getElementById('mode-selector'),
  onlineEntryPanel: document.getElementById('online-entry-panel'),
  offlineSetupPanel: document.getElementById('offline-setup-panel'),
  onlinePlayerName: document.getElementById('online-player-name'),
  onlineRoomCode: document.getElementById('online-room-code'),
  btnCreateRoom: document.getElementById('btn-create-room'),
  btnJoinRoom: document.getElementById('btn-join-room'),
  onlineError: document.getElementById('online-error'),
  publicRoomsBox: document.getElementById('public-rooms-box'),
  publicRoomsList: document.getElementById('public-rooms-list'),
  lobbyRoomCode: document.getElementById('lobby-room-code'),
  lobbyHint: document.getElementById('lobby-hint'),
  lobbyMembers: document.getElementById('lobby-members'),
  btnCopyInvite: document.getElementById('btn-copy-invite'),
  btnLeaveRoom: document.getElementById('btn-leave-room'),
  btnAddBot: document.getElementById('btn-add-bot'),
  btnStartOnline: document.getElementById('btn-start-online'),
  lobbyWaitHost: document.getElementById('lobby-wait-host'),
  countSelector: document.getElementById('count-selector'),
  playerRoster: document.getElementById('player-roster'),
  btnStartGame: document.getElementById('btn-start-game'),
  phaseTitle: document.getElementById('phase-title'),
  phaseSubtitle: document.getElementById('phase-subtitle'),
  seatsContainer: document.getElementById('seats-container'),
  centerBidDisplay: document.getElementById('center-bid-display'),
  centerBidNum: document.getElementById('center-bid-num'),
  centerBidWho: document.getElementById('center-bid-who'),
  roundEndPanel: document.getElementById('round-end-panel'),
  roundEndIcon: document.getElementById('round-end-icon'),
  roundEndTitle: document.getElementById('round-end-title'),
  roundEndDesc: document.getElementById('round-end-desc'),
  btnNextRound: document.getElementById('btn-next-round'),
  dockPlayerInfo: document.getElementById('dock-player-info'),
  dockControls: document.getElementById('dock-controls'),
  handTray: document.getElementById('hand-tray'),
  logDrawer: document.getElementById('log-drawer'),
  btnToggleLog: document.getElementById('btn-toggle-log'),
  gameLogList: document.getElementById('game-log-list'),
  actionModal: document.getElementById('action-modal'),
  actionModalTitle: document.getElementById('action-modal-title'),
  actionModalDesc: document.getElementById('action-modal-desc'),
  actionModalBody: document.getElementById('action-modal-body'),
  privacyCurtain: document.getElementById('privacy-curtain'),
  privacyEmblem: document.getElementById('privacy-emblem'),
  privacyPlayerName: document.getElementById('privacy-player-name'),
  btnPrivacyReady: document.getElementById('btn-privacy-ready'),
  gameoverModal: document.getElementById('gameover-modal'),
  gameoverWinnerName: document.getElementById('gameover-winner-name'),
  gameoverReason: document.getElementById('gameover-reason'),
  gameoverStandings: document.getElementById('gameover-standings'),
  btnRematch: document.getElementById('btn-rematch'),
  btnBackSetup: document.getElementById('btn-back-setup'),
  rulesModal: document.getElementById('rules-modal'),
  btnCloseRules: document.getElementById('btn-close-rules'),
  rulesContent: document.getElementById('rules-content'),
};

/* ==========================================================================
   Online Multiplayer Client (REST + SSE)
   ========================================================================== */
function getSavedRoomToken(roomId) {
  try {
    const raw = localStorage.getItem(`skull_room_${roomId.toUpperCase()}`);
    if (!raw) return null;
    return JSON.parse(raw).token || null;
  } catch {
    return null;
  }
}

function saveRoomToken(roomId, playerId, token) {
  try {
    localStorage.setItem(
      `skull_room_${roomId.toUpperCase()}`,
      JSON.stringify({ playerId, token }),
    );
  } catch {}
}

function showOnlineError(codeOrMsg) {
  const map = {
    ROOM_NOT_FOUND: t('errRoomNotFound'),
    ROOM_FULL: t('errRoomFull'),
    GAME_ALREADY_STARTED: t('errGameStarted'),
    ENTER_CODE: t('errEnterCode'),
  };
  el.onlineError.textContent = map[codeOrMsg] || codeOrMsg;
  el.onlineError.classList.remove('hidden');
}

function clearOnlineError() {
  el.onlineError.classList.add('hidden');
}

async function fetchPublicRooms() {
  if (appState.online || appState.game) return;
  try {
    const res = await fetch(apiUrl('/api/rooms'));
    if (!res.ok) return;
    const rooms = await res.json();
    const open = rooms.filter((r) => r.status === 'lobby' && r.connectedCount < r.maxPlayers);
    if (!open.length) {
      el.publicRoomsBox.classList.add('hidden');
      return;
    }
    el.publicRoomsBox.classList.remove('hidden');
    el.publicRoomsList.innerHTML = '';
    open.forEach((r) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'room-pill-btn';
      btn.innerHTML = `<strong>#${escapeHtml(r.roomId)}</strong> <span>👥 ${r.connectedCount}/${r.maxPlayers}</span>`;
      btn.addEventListener('click', () => {
        el.onlineRoomCode.value = r.roomId;
        connectToOnlineRoom(r.roomId);
      });
      el.publicRoomsList.appendChild(btn);
    });
  } catch {}
}

async function connectToOnlineRoom(rawRoomCode = '') {
  clearOnlineError();
  const nick =
    el.onlinePlayerName.value.trim() ||
    localStorage.getItem('itb_name') ||
    (appState.lang === 'th' ? 'ผู้เล่น' : 'Player');
  localStorage.setItem('itb_name', nick);
  el.onlinePlayerName.value = nick;

  const existingToken = rawRoomCode ? getSavedRoomToken(rawRoomCode) : null;

  try {
    const res = await fetch(apiUrl('/api/rooms'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: rawRoomCode || undefined,
        name: nick,
        token: existingToken || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showOnlineError(data.error || 'Failed to join room');
      return;
    }

    disconnectOnline();
    saveRoomToken(data.roomId, data.playerId, data.token);

    const url = new URL(window.location.href);
    url.searchParams.set('room', data.roomId);
    window.history.replaceState({}, '', url.toString());

    appState.online = {
      roomId: data.roomId,
      playerId: data.playerId,
      token: data.token,
      hostId: data.state.hostId,
      members: data.state.members,
      version: 0,
      socket: null,
      socketConnected: false,
      eventSource: null,
      syncTimer: null,
      syncInFlight: false,
      lastSyncAt: 0,
      lastLogLen: data.state.game ? data.state.game.log.length : 0,
    };

    handleOnlinePayload(data.state);
    openOnlineEventStream();
  } catch (err) {
    showOnlineError(err.message || 'Network error');
  }
}

async function syncOnlineStateNow() {
  const on = appState.online;
  if (!on || on.syncInFlight) return;
  on.syncInFlight = true;
  on.lastSyncAt = Date.now();
  try {
    const res = await fetch(
      apiUrl(
        `/api/rooms/${encodeURIComponent(on.roomId)}/state?token=${encodeURIComponent(on.token)}&since=${encodeURIComponent(on.version || 0)}`,
      ),
      { cache: 'no-store' },
    );
    if (!res.ok) return;
    const data = await res.json();
    if (appState.online !== on) return;
    if (!data.unchanged && data.state) {
      handleOnlinePayload(data.state);
    }
  } catch {
    // Ignore transient network hiccups; next tick will retry
  } finally {
    on.syncInFlight = false;
  }
}

function openOnlineEventStream() {
  const on = appState.online;
  if (!on) return;
  if (on.eventSource) {
    on.eventSource.close();
    on.eventSource = null;
  }
  if (on.socket) {
    on.socket.disconnect();
    on.socket = null;
  }
  if (on.syncTimer) {
    clearInterval(on.syncTimer);
    on.syncTimer = null;
  }

  // 1. Primary real-time channel: Socket.IO WebSocket (/skull) — works reliably over Cloudflare Tunnel
  if (typeof window.io === 'function') {
    const socket = window.io('/skull', {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 4000,
    });
    socket.on('connect', () => {
      if (appState.online !== on) return;
      on.socketConnected = true;
      socket.emit('skull:subscribe', { roomId: on.roomId, token: on.token });
      syncOnlineStateNow();
    });
    socket.on('disconnect', () => {
      if (appState.online !== on) return;
      on.socketConnected = false;
    });
    socket.on('skull:state', (payload) => {
      if (appState.online !== on || !payload) return;
      handleOnlinePayload(payload);
    });
    on.socket = socket;
  } else {
    // Standalone fallback without Socket.IO: EventSource (SSE)
    const es = new EventSource(
      apiUrl(`/api/rooms/${encodeURIComponent(on.roomId)}/events?token=${encodeURIComponent(on.token)}`),
    );
    es.onmessage = (ev) => {
      try {
        const payload = JSON.parse(ev.data);
        handleOnlinePayload(payload);
      } catch {}
    };
    es.onerror = () => {
      syncOnlineStateNow();
    };
    on.eventSource = es;
  }

  // 2. Lightweight version-based safety sync (fast 1.5s if push drops, 4s sanity check when connected)
  on.syncTimer = setInterval(() => {
    if (appState.online !== on) return;
    if (document.hidden) return;
    const minGap = on.socketConnected ? 4000 : 1500;
    if (Date.now() - on.lastSyncAt >= minGap) {
      syncOnlineStateNow();
    }
  }, 1500);
}

function disconnectOnline() {
  if (appState.online?.syncTimer) {
    clearInterval(appState.online.syncTimer);
  }
  if (appState.online?.socket) {
    appState.online.socket.disconnect();
  }
  if (appState.online?.eventSource) {
    appState.online.eventSource.close();
  }
  appState.online = null;
}

// Re-sync immediately when player returns to tab / unlocks phone
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && appState.online) {
    syncOnlineStateNow();
  }
});
window.addEventListener('focus', () => {
  if (appState.online) {
    syncOnlineStateNow();
  }
});

function playSfxForNewLogEntries(game, prevLen) {
  if (!game || !Array.isArray(game.log) || game.log.length <= prevLen) return;
  const latest = game.log[game.log.length - 1];
  switch (latest.type) {
    case 'PLACE_DISC':
    case 'PASS_BID':
    case 'DISC_DISCARDED':
    case 'ROUND_START':
      sfx.playClack();
      break;
    case 'START_BID':
    case 'RAISE_BID':
      sfx.playBid();
      break;
    case 'REVEAL_DISC':
      if (latest.discType === DISC_TYPES.SKULL) sfx.playSkull();
      else sfx.playFlower();
      break;
    case 'GAME_WON':
      sfx.playVictory();
      break;
    default:
      break;
  }
}

function handleOnlinePayload(payload) {
  const on = appState.online;
  if (!on || !payload) return;

  if (typeof payload.version === 'number') {
    if (on.version && payload.version <= on.version) return;
    on.version = payload.version;
  }

  on.hostId = payload.hostId;
  on.members = payload.members || [];

  el.hudRoomCode.textContent = on.roomId;
  el.hudRoomChip.classList.remove('hidden');

  if (!payload.game) {
    // Show Lobby Screen
    appState.game = null;
    el.setupScreen.classList.add('hidden');
    el.gameScreen.classList.add('hidden');
    el.hudStatus.classList.add('hidden');
    el.btnNewGame.classList.add('hidden');
    el.gameoverModal.classList.add('hidden');
    el.onlineLobbyScreen.classList.remove('hidden');
    renderOnlineLobby();
    return;
  }

  // Show Live Game Table
  playSfxForNewLogEntries(payload.game, on.lastLogLen);
  on.lastLogLen = payload.game.log.length;

  appState.game = payload.game;
  const total = getTotalDiscsOnTable(appState.game);
  const minBid = appState.game.phase === PHASES.BIDDING ? appState.game.currentBid + 1 : 1;
  appState.selectedBid = Math.max(minBid, Math.min(total || 1, appState.selectedBid || minBid));

  el.setupScreen.classList.add('hidden');
  el.onlineLobbyScreen.classList.add('hidden');
  el.gameScreen.classList.remove('hidden');
  el.hudStatus.classList.remove('hidden');
  el.btnNewGame.classList.remove('hidden');
  el.privacyCurtain.classList.add('hidden');

  renderGame();
}

function renderOnlineLobby() {
  const on = appState.online;
  if (!on) return;

  const isHost = on.hostId === on.playerId;
  const count = on.members.length;
  el.lobbyRoomCode.textContent = on.roomId;
  el.lobbyHint.textContent = count < 3 ? t('lobbyNeedMore', count) : t('lobbyReady', count);

  el.lobbyMembers.innerHTML = '';
  on.members.forEach((m) => {
    const clan = getClan(m.clanId);
    const row = document.createElement('div');
    row.className = 'roster-row';

    const swatch = document.createElement('div');
    swatch.className = 'clan-swatch';
    swatch.style.backgroundColor = clan.color;
    swatch.innerHTML = `<img src="${assetUrl(clan.skullImg)}" alt="${escapeHtml(clan.nameEn)}" class="clan-swatch-img" />`;

    const meta = document.createElement('div');
    meta.className = 'lobby-member-meta';
    const isMe = m.id === on.playerId;
    const isMemberHost = m.id === on.hostId;
    meta.innerHTML = `
      <div class="lobby-member-name">
        <span class="presence-dot ${m.connected ? 'online' : 'offline'}"></span>
        <span>${escapeHtml(m.name)} ${isMe ? t('youTag') : ''}</span>
      </div>
      <div class="lobby-member-sub">
        ${isMemberHost ? t('hostTag') : m.isBot ? t('botBalanced') : t('human')} • ${appState.lang === 'th' ? clan.nameTh : clan.nameEn}
      </div>
    `;

    row.append(swatch, meta);

    if (isHost && m.id !== on.playerId) {
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'btn-remove-member';
      rmBtn.textContent = '✕';
      rmBtn.addEventListener('click', () => postRoomEndpoint('remove-member', { targetMemberId: m.id }));
      row.appendChild(rmBtn);
    }

    el.lobbyMembers.appendChild(row);
  });

  if (isHost) {
    el.btnAddBot.classList.toggle('hidden', count >= 6);
    el.btnStartOnline.classList.remove('hidden');
    el.btnStartOnline.disabled = count < 3 || count > 6;
    el.lobbyWaitHost.classList.add('hidden');
  } else {
    el.btnAddBot.classList.add('hidden');
    el.btnStartOnline.classList.add('hidden');
    el.lobbyWaitHost.classList.remove('hidden');
  }
}

async function postRoomEndpoint(subRoute, extra = {}) {
  const on = appState.online;
  if (!on) return;
  try {
    const res = await fetch(apiUrl(`/api/rooms/${encodeURIComponent(on.roomId)}/${subRoute}`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: on.token, ...extra }),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => null);
    if (appState.online !== on) return;
    if (res.ok && data && data.state) {
      handleOnlinePayload(data.state);
    } else if (!res.ok) {
      syncOnlineStateNow();
    }
  } catch (err) {
    console.error('Room API error:', err);
    syncOnlineStateNow();
  }
}

async function copyInviteLink(buttonEl) {
  const on = appState.online;
  if (!on) return;
  const inviteUrl = `${window.location.origin}${APP_BASE}/?room=${encodeURIComponent(on.roomId)}`;
  try {
    await navigator.clipboard.writeText(inviteUrl);
    if (buttonEl) {
      const prev = buttonEl.textContent;
      buttonEl.textContent = t('copiedInviteBtn');
      setTimeout(() => {
        buttonEl.textContent = prev;
      }, 1800);
    }
  } catch {
    window.prompt('Invite link:', inviteUrl);
  }
}

/* ==========================================================================
   Offline Setup Roster Management
   ========================================================================== */
function buildDefaultRoster() {
  const names = appState.lang === 'th' ? DEFAULT_NAMES_TH : DEFAULT_NAMES_EN;
  const personalities = ['balanced', 'bold', 'cautious', 'balanced', 'bold', 'cautious'];
  appState.roster = Array.from({ length: appState.playerCount }, (_, idx) => {
    const isBot = appState.mode === 'solo' ? idx > 0 : false;
    return {
      id: `p${idx + 1}`,
      name:
        appState.mode === 'passplay'
          ? appState.lang === 'th'
            ? `ผู้เล่น ${idx + 1}`
            : `Player ${idx + 1}`
          : names[idx],
      isBot,
      personality: personalities[idx],
      clanId: CLANS[idx].id,
    };
  });
}

function renderRoster() {
  el.playerRoster.innerHTML = '';
  appState.roster.forEach((p, idx) => {
    const clan = getClan(p.clanId);
    const row = document.createElement('div');
    row.className = 'roster-row';

    const swatch = document.createElement('div');
    swatch.className = 'clan-swatch';
    swatch.style.backgroundColor = clan.color;
    swatch.innerHTML = `<img src="${assetUrl(clan.skullImg)}" alt="${escapeHtml(clan.nameEn)}" class="clan-swatch-img" />`;
    swatch.title = appState.lang === 'th' ? clan.nameTh : clan.nameEn;

    const input = document.createElement('input');
    input.className = 'roster-input';
    input.type = 'text';
    input.value = p.name;
    input.maxLength = 18;
    input.addEventListener('input', (e) => {
      appState.roster[idx].name = e.target.value.trim() || `Player ${idx + 1}`;
    });

    const select = document.createElement('select');
    select.className = 'roster-select';
    select.innerHTML = `
      <option value="human">${t('human')}</option>
      <option value="bot:cautious">${t('botCautious')}</option>
      <option value="bot:balanced">${t('botBalanced')}</option>
      <option value="bot:bold">${t('botBold')}</option>
    `;
    select.value = p.isBot ? `bot:${p.personality}` : 'human';
    select.addEventListener('change', (e) => {
      const val = e.target.value;
      if (val === 'human') {
        appState.roster[idx].isBot = false;
      } else {
        appState.roster[idx].isBot = true;
        appState.roster[idx].personality = val.split(':')[1];
      }
    });

    row.append(swatch, input, select);
    el.playerRoster.appendChild(row);
  });
}

function syncModePanels() {
  const isOnline = appState.mode === 'online';
  el.onlineEntryPanel.classList.toggle('hidden', !isOnline);
  el.offlineSetupPanel.classList.toggle('hidden', isOnline);
  el.modeSelector.querySelectorAll('.seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === appState.mode);
  });
  if (isOnline) {
    fetchPublicRooms();
  } else {
    buildDefaultRoster();
    renderRoster();
  }
}

function applyStaticI18n() {
  document.documentElement.lang = appState.lang;
  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.getAttribute('data-i18n');
    if (I18N[appState.lang][key]) {
      node.textContent = t(key);
    }
  });
  el.rulesContent.innerHTML = t('rulesHtml');
  if (appState.online && !appState.game) {
    renderOnlineLobby();
  } else if (appState.game) {
    renderGame();
  } else {
    renderRoster();
  }
}

/* ==========================================================================
   Offline & Unified Game Lifecycle
   ========================================================================== */
function clearBotTimer() {
  if (appState.botTimer) {
    clearTimeout(appState.botTimer);
    appState.botTimer = null;
  }
}

function startNewOfflineMatch(configs) {
  clearBotTimer();
  disconnectOnline();
  el.hudRoomChip.classList.add('hidden');
  appState.lastRosterConfigs = configs.map((c) => ({ ...c }));
  appState.game = createGame(configs);
  appState.selectedBid = 1;
  appState.lastHumanRevealedId = null;
  appState.awaitingPrivacyConfirm = false;

  el.setupScreen.classList.add('hidden');
  el.onlineLobbyScreen.classList.add('hidden');
  el.gameScreen.classList.remove('hidden');
  el.hudStatus.classList.remove('hidden');
  el.btnNewGame.classList.remove('hidden');
  el.gameoverModal.classList.add('hidden');

  checkPrivacyAndRender();
}

function getPerspectivePlayer() {
  const g = appState.game;
  if (!g) return null;

  // In online mode, ALWAYS view from your own player seat!
  if (appState.online) {
    return getPlayer(g, appState.online.playerId);
  }

  const legal = getLegalActions(g);
  const actor = legal.actorId ? getPlayer(g, legal.actorId) : null;
  if (actor && !actor.isBot) return actor;

  const humans = g.players.filter((p) => !p.isBot);
  if (humans.length === 1) return humans[0];
  return null;
}

function checkPrivacyAndRender() {
  const g = appState.game;
  if (!g) return;

  const legal = getLegalActions(g);
  const actor = legal.actorId ? getPlayer(g, legal.actorId) : null;
  const multiHuman = !appState.online && g.players.filter((p) => !p.isBot).length > 1;

  if (
    multiHuman &&
    actor &&
    !actor.isBot &&
    g.phase !== PHASES.ROUND_END &&
    g.phase !== PHASES.GAME_OVER &&
    appState.lastHumanRevealedId !== actor.id
  ) {
    appState.awaitingPrivacyConfirm = true;
    const clan = getClan(actor.clanId);
    el.privacyEmblem.textContent = clan.emblem;
    el.privacyPlayerName.textContent = actor.name;
    el.privacyCurtain.classList.remove('hidden');
  } else {
    appState.awaitingPrivacyConfirm = false;
    el.privacyCurtain.classList.add('hidden');
  }

  const total = getTotalDiscsOnTable(g);
  const minBid = g.phase === PHASES.BIDDING ? g.currentBid + 1 : 1;
  appState.selectedBid = Math.max(minBid, Math.min(total || 1, appState.selectedBid || minBid));

  renderGame();
  scheduleBotIfNeeded();
}

function scheduleBotIfNeeded() {
  clearBotTimer();
  if (appState.online) return; // Server runs bots in online mode!
  const g = appState.game;
  if (!g || appState.awaitingPrivacyConfirm) return;
  if (g.phase === PHASES.ROUND_END || g.phase === PHASES.GAME_OVER) return;

  const legal = getLegalActions(g);
  const actor = legal.actorId ? getPlayer(g, legal.actorId) : null;
  if (!actor || !actor.isBot) return;

  const delay = g.phase === PHASES.REVEALING ? 950 : 680;
  appState.botTimer = setTimeout(() => {
    const move = chooseBotAction(appState.game);
    if (!move) return;
    executeAction(move);
  }, delay);
}

function executeAction(move) {
  if (appState.online) {
    postRoomEndpoint('action', { move });
    return;
  }

  const g = appState.game;
  if (!g) return;
  const legal = getLegalActions(g);

  try {
    switch (move.action) {
      case 'placeDisc':
        appState.game = placeDisc(g, legal.actorId, move.discIndex);
        sfx.playClack();
        break;
      case 'placeBid':
        appState.game = placeBid(g, legal.actorId, move.bidAmount);
        sfx.playBid();
        break;
      case 'passBid':
        appState.game = passBid(g, legal.actorId);
        sfx.playClack();
        break;
      case 'revealDisc': {
        appState.game = revealDisc(g, legal.actorId, move.targetPlayerId);
        if (appState.game.lastRevealed?.discType === DISC_TYPES.SKULL) {
          sfx.playSkull();
        } else {
          sfx.playFlower();
        }
        if (appState.game.phase === PHASES.GAME_OVER) {
          setTimeout(() => sfx.playVictory(), 350);
        }
        break;
      }
      case 'discardOwnDisc':
        appState.game = discardOwnDisc(g, legal.actorId, move.discIndex);
        sfx.playClack();
        break;
      case 'discardOpponentDisc':
        appState.game = discardOpponentDisc(g, legal.actorId, move.hiddenSlotIndex);
        sfx.playClack();
        break;
      case 'chooseNextStarter':
        appState.game = chooseNextStarter(g, legal.actorId, move.chosenStarterId);
        sfx.playBid();
        break;
      case 'startNextRound':
        appState.game = startNextRound(g);
        sfx.playClack();
        break;
      default:
        return;
    }
  } catch (err) {
    console.error('Action error:', err);
    return;
  }

  checkPrivacyAndRender();
}

/* ==========================================================================
   Rendering
   ========================================================================== */
function renderGame() {
  const g = appState.game;
  if (!g) return;
  const legal = getLegalActions(g);
  const totalOnTable = getTotalDiscsOnTable(g);

  el.hudRound.textContent = String(g.round);
  el.hudTableCount.textContent = String(totalOnTable);
  if (g.currentBid > 0 && g.phase !== PHASES.ROUND_END && g.phase !== PHASES.GAME_OVER) {
    el.hudBidChip.classList.remove('hidden');
    el.hudBidValue.textContent = String(g.currentBid);
  } else {
    el.hudBidChip.classList.add('hidden');
  }

  renderPhaseBanner(g, legal);
  renderSeats(g, legal);
  renderCenterStage(g);
  renderPlayerDock(g, legal);
  renderActionModal(g, legal);
  renderGameOverModal(g);
  renderLog(g);
}

function renderPhaseBanner(g, legal) {
  const actor = legal.actorId ? getPlayer(g, legal.actorId) : null;
  const actorName = actor ? actor.name : '';

  switch (g.phase) {
    case PHASES.INITIAL_PLACE:
      el.phaseTitle.textContent = t('phaseInitialTitle');
      el.phaseSubtitle.textContent = actor?.isBot
        ? t('botThinking', actorName)
        : t('phaseInitialSub', actorName);
      break;
    case PHASES.PLAY_OR_BID:
      el.phaseTitle.textContent = t('phasePlayOrBidTitle');
      el.phaseSubtitle.textContent = actor?.isBot
        ? t('botThinking', actorName)
        : t('phasePlayOrBidSub', actorName);
      break;
    case PHASES.BIDDING:
      el.phaseTitle.textContent = t('phaseBiddingTitle');
      el.phaseSubtitle.textContent = actor?.isBot
        ? t('botThinking', actorName)
        : t('phaseBiddingSub', actorName, g.currentBid);
      break;
    case PHASES.REVEALING:
      el.phaseTitle.textContent = t('phaseRevealingTitle');
      el.phaseSubtitle.textContent = legal.mustRevealOwnFirst
        ? t('phaseRevealingOwn', actorName, g.revealedCount, g.currentBid)
        : t('phaseRevealingAny', actorName, g.revealedCount, g.currentBid);
      break;
    case PHASES.DISCARD_OWN:
      el.phaseTitle.textContent = t('discardOwnTitle');
      el.phaseSubtitle.textContent = t('discardOwnDesc', actorName);
      break;
    case PHASES.DISCARD_OPPONENT: {
      const victim = getPlayer(g, g.pendingDiscard.victimId);
      el.phaseTitle.textContent = t('discardOppTitle');
      el.phaseSubtitle.textContent = t('discardOppDesc', actorName, victim.name);
      break;
    }
    case PHASES.CHOOSE_NEXT_STARTER:
      el.phaseTitle.textContent = t('chooseStarterTitle');
      el.phaseSubtitle.textContent = t('chooseStarterDesc', actorName);
      break;
    case PHASES.ROUND_END:
      el.phaseTitle.textContent = `${t('round')} ${g.round}`;
      el.phaseSubtitle.textContent = '';
      break;
    case PHASES.GAME_OVER: {
      const winner = getPlayer(g, g.winnerId);
      el.phaseTitle.textContent = `${t('championLabel')}: ${winner.name}`;
      el.phaseSubtitle.textContent =
        g.winReason === 'TWO_POINTS' ? t('winTwoPoints') : t('winLastSurvivor');
      break;
    }
    default:
      break;
  }
}

function renderSeats(g, legal) {
  el.seatsContainer.innerHTML = '';
  const viewer = getPerspectivePlayer();
  const canLocalAct = appState.online
    ? viewer && legal.actorId === viewer.id
    : legal.actorId && !getPlayer(g, legal.actorId)?.isBot;
  const isHumanRevealing = g.phase === PHASES.REVEALING && canLocalAct;

  g.players.forEach((p) => {
    const clan = getClan(p.clanId);
    const isTurn = legal.actorId === p.id && g.phase !== PHASES.ROUND_END && g.phase !== PHASES.GAME_OVER;
    const canRevealTarget = isHumanRevealing && legal.validTargetIds.includes(p.id);
    const onlineMember = appState.online?.members?.find((m) => m.id === p.id);

    const card = document.createElement('div');
    card.className = 'seat-card';
    card.style.setProperty('--clan-color', clan.color);
    card.style.setProperty('--clan-hue', `${clan.hueRotate}deg`);
    card.style.setProperty('--mat-tint', clan.matTint);
    if (isTurn) card.classList.add('is-active-turn');
    if (p.eliminated) card.classList.add('is-eliminated');
    if (canRevealTarget) {
      card.classList.add('is-reveal-target');
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.addEventListener('click', () => {
        executeAction({ action: 'revealDisc', targetPlayerId: p.id });
      });
    }

    const top = document.createElement('div');
    top.className = 'seat-top';

    const ident = document.createElement('div');
    ident.className = 'seat-identity';
    const presenceHtml = onlineMember
      ? `<span class="presence-dot ${onlineMember.connected ? 'online' : 'offline'}"></span>`
      : `<span class="seat-dot" style="background:${clan.color}"></span>`;
    ident.innerHTML = `
      ${presenceHtml}
      <span class="seat-name">${escapeHtml(p.name)}</span>
    `;
    top.appendChild(ident);

    const badge = document.createElement('span');
    badge.className = 'seat-badge';
    if (p.eliminated) {
      badge.classList.add('badge-eliminated');
      badge.textContent = t('eliminatedBadge');
    } else if (g.highestBidderId === p.id && g.currentBid > 0) {
      badge.classList.add('badge-bidder');
      badge.textContent = t('bidderBadge', g.currentBid);
    } else if (p.passedBidding && g.phase === PHASES.BIDDING) {
      badge.classList.add('badge-passed');
      badge.textContent = t('passedBadge');
    } else if (isTurn) {
      badge.classList.add('badge-turn');
      badge.textContent = t('turnBadge');
    } else {
      badge.style.display = 'none';
    }
    top.appendChild(badge);
    card.appendChild(top);

    const matWrap = document.createElement('div');
    matWrap.className = 'playmat-wrap';

    const mat = document.createElement('div');
    mat.className = `playmat ${p.points >= 1 ? 'mat-victory' : 'mat-base'}`;
    const matImg = document.createElement('img');
    matImg.className = 'playmat-img';
    matImg.src = assetUrl(p.points >= 1 ? '/assets/playmat-victory.jpg' : '/assets/playmat-base.jpg');
    matImg.alt = p.points >= 1 ? 'Victory Play Mat' : 'Play Mat';
    mat.appendChild(matImg);
    if (p.points >= 1) {
      const star = document.createElement('div');
      star.className = 'mat-point-star';
      star.textContent = `${p.points}★`;
      mat.appendChild(star);
    }
    matWrap.appendChild(mat);

    const stackEl = document.createElement('div');
    stackEl.className = 'disc-stack';

    p.stack.forEach((disc, idx) => {
      const coaster = document.createElement('div');
      coaster.className = `table-coaster${disc.revealed ? ' revealed' : ''}`;
      const yOffset = -idx * 7;
      const xOffset = (idx % 2 === 0 ? -1 : 1) * idx * 1.5;
      coaster.style.transform = `translate(${xOffset}px, ${yOffset}px)`;
      coaster.style.zIndex = String(idx + 2);

      const inner = document.createElement('div');
      inner.className = 'coaster-inner';

      const back = document.createElement('div');
      back.className = 'coaster-face coaster-back';
      back.innerHTML = `<img src="${assetUrl('/assets/coaster-back.jpg')}" alt="Coaster back" />`;

      const front = document.createElement('div');
      const faceType = disc.revealed ? disc.type : DISC_TYPES.FLOWER;
      front.className = `coaster-face coaster-front type-${faceType}`;
      if (disc.revealed) {
        front.innerHTML = `<img src="${assetUrl(disc.type === DISC_TYPES.SKULL ? clan.skullImg : clan.flowerImg)}" alt="${disc.type}" />`;
      }

      inner.append(back, front);
      coaster.appendChild(inner);
      stackEl.appendChild(coaster);
    });

    if (p.stack.length > 0) {
      const unflipped = getUnflippedCount(p);
      const pill = document.createElement('div');
      pill.className = 'stack-count-pill';
      pill.textContent =
        g.phase === PHASES.REVEALING
          ? `${t('stackCount', unflipped)} / ${p.stack.length}`
          : t('stackCount', p.stack.length);
      matWrap.appendChild(pill);
    }

    matWrap.appendChild(stackEl);
    card.appendChild(matWrap);

    const meta = document.createElement('div');
    meta.className = 'seat-meta';
    meta.innerHTML = `
      <span>${t('inHand')}: <strong>${p.hand.length}</strong></span>
      <span>${t('lost')}: <strong>${p.discardedCount}</strong></span>
    `;
    card.appendChild(meta);

    el.seatsContainer.appendChild(card);
  });
}

function renderCenterStage(g) {
  if (g.phase === PHASES.ROUND_END && g.roundOutcome) {
    el.centerBidDisplay.classList.add('hidden');
    el.roundEndPanel.classList.remove('hidden');

    const out = g.roundOutcome;
    const challenger = getPlayer(g, out.challengerId);

    if (out.type === 'SUCCESS') {
      el.roundEndIcon.textContent = '🌹';
      el.roundEndTitle.textContent = t('roundSuccessTitle', challenger.name, out.newPoints);
      el.roundEndDesc.textContent = t('roundSuccessDesc', out.bid, out.newPoints);
    } else if (out.type === 'FAIL_OWN_SKULL') {
      el.roundEndIcon.textContent = '💀';
      el.roundEndTitle.textContent = t('roundFailOwnTitle', challenger.name);
      el.roundEndDesc.textContent = t('roundFailOwnDesc', challenger.name, Boolean(out.eliminatedPlayerId));
    } else {
      const owner = getPlayer(g, out.skullOwnerId);
      el.roundEndIcon.textContent = '💀';
      el.roundEndTitle.textContent = t('roundFailOppTitle', challenger.name, owner.name);
      el.roundEndDesc.textContent = t(
        'roundFailOppDesc',
        challenger.name,
        owner.name,
        Boolean(out.eliminatedPlayerId),
      );
    }
    return;
  }

  el.roundEndPanel.classList.add('hidden');
  if (g.currentBid > 0 && (g.phase === PHASES.BIDDING || g.phase === PHASES.REVEALING)) {
    const bidder = getPlayer(g, g.challengerId || g.highestBidderId);
    el.centerBidDisplay.classList.remove('hidden');
    el.centerBidNum.textContent =
      g.phase === PHASES.REVEALING ? `${g.revealedCount}/${g.currentBid}` : String(g.currentBid);
    el.centerBidWho.textContent = bidder ? bidder.name : '';
  } else {
    el.centerBidDisplay.classList.add('hidden');
  }
}

function renderPlayerDock(g, legal) {
  const viewer = getPerspectivePlayer();
  el.dockControls.innerHTML = '';
  el.handTray.innerHTML = '';

  if (!viewer || appState.awaitingPrivacyConfirm) {
    el.dockPlayerInfo.innerHTML = '';
    el.handTray.innerHTML = `<span class="hand-empty-note">${t('botThinking', getPlayer(g, legal.actorId)?.name || 'AI')}</span>`;
    return;
  }

  const clan = getClan(viewer.clanId);
  el.dockPlayerInfo.innerHTML = `
    <span class="seat-dot" style="background:${clan.color}"></span>
    <strong>${escapeHtml(viewer.name)}</strong>
    <span style="color:var(--parchment-muted)">• ${t('pointsLabel', viewer.points)}</span>
  `;

  const isMyTurn = legal.actorId === viewer.id;
  const totalOnTable = getTotalDiscsOnTable(g);

  if (!isMyTurn && g.phase !== PHASES.ROUND_END && g.phase !== PHASES.GAME_OVER) {
    const activePlayer = getPlayer(g, legal.actorId);
    if (activePlayer) {
      const waitTag = document.createElement('span');
      waitTag.style.color = 'var(--parchment-muted)';
      waitTag.style.fontSize = '0.84rem';
      waitTag.textContent = t('waitingTurn', activePlayer.name);
      el.dockControls.appendChild(waitTag);
    }
  }

  if (isMyTurn && (g.phase === PHASES.PLAY_OR_BID || g.phase === PHASES.BIDDING)) {
    const minBid = g.phase === PHASES.PLAY_OR_BID ? 1 : g.currentBid + 1;
    const maxBid = totalOnTable;

    if (g.phase === PHASES.PLAY_OR_BID && legal.mustBid) {
      const note = document.createElement('span');
      note.style.color = '#f5b856';
      note.style.fontSize = '0.84rem';
      note.style.fontWeight = '600';
      note.textContent = t('mustBidHint');
      el.dockControls.appendChild(note);
    }

    if (minBid <= maxBid) {
      const stepper = document.createElement('div');
      stepper.className = 'bid-stepper';

      const minusBtn = document.createElement('button');
      minusBtn.type = 'button';
      minusBtn.textContent = '−';
      minusBtn.disabled = appState.selectedBid <= minBid;
      minusBtn.addEventListener('click', () => {
        appState.selectedBid = Math.max(minBid, appState.selectedBid - 1);
        renderPlayerDock(g, legal);
      });

      const valSpan = document.createElement('span');
      valSpan.className = 'bid-stepper-val';
      valSpan.textContent = String(appState.selectedBid);

      const plusBtn = document.createElement('button');
      plusBtn.type = 'button';
      plusBtn.textContent = '+';
      plusBtn.disabled = appState.selectedBid >= maxBid;
      plusBtn.addEventListener('click', () => {
        appState.selectedBid = Math.min(maxBid, appState.selectedBid + 1);
        renderPlayerDock(g, legal);
      });

      stepper.append(minusBtn, valSpan, plusBtn);
      el.dockControls.appendChild(stepper);

      const bidBtn = document.createElement('button');
      bidBtn.type = 'button';
      bidBtn.className = 'btn-primary';
      bidBtn.id = 'btn-submit-bid';
      bidBtn.textContent =
        g.phase === PHASES.PLAY_OR_BID
          ? t('bidBtn', appState.selectedBid)
          : t('raiseBtn', appState.selectedBid);
      bidBtn.addEventListener('click', () => {
        executeAction({ action: 'placeBid', bidAmount: appState.selectedBid });
      });
      el.dockControls.appendChild(bidBtn);
    }

    if (g.phase === PHASES.BIDDING) {
      const passBtn = document.createElement('button');
      passBtn.type = 'button';
      passBtn.className = 'btn-pass';
      passBtn.id = 'btn-pass-bid';
      passBtn.textContent = t('passBtn');
      passBtn.addEventListener('click', () => {
        executeAction({ action: 'passBid' });
      });
      el.dockControls.appendChild(passBtn);
    }
  }

  const canPlaceNow =
    isMyTurn && (g.phase === PHASES.INITIAL_PLACE || (g.phase === PHASES.PLAY_OR_BID && !legal.mustBid));

  if (viewer.hand.length === 0) {
    el.handTray.innerHTML = `<span class="hand-empty-note">${t('handEmpty')}</span>`;
    return;
  }

  viewer.hand.forEach((disc, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `hand-coaster-btn ${disc.type === DISC_TYPES.SKULL ? 'is-skull' : 'is-flower'}`;
    btn.style.setProperty('--clan-color', clan.color);
    btn.disabled = !canPlaceNow;
    btn.setAttribute('data-disc-type', disc.type || 'hidden');

    const img = document.createElement('img');
    img.src = assetUrl(disc.type === DISC_TYPES.SKULL ? clan.skullImg : clan.flowerImg);
    img.alt = disc.type === DISC_TYPES.SKULL ? t('skull') : t('flower');

    const lbl = document.createElement('span');
    lbl.className = 'hand-coaster-label';
    lbl.textContent = disc.type === DISC_TYPES.SKULL ? `💀 ${t('skull')}` : `${clan.emblem} ${t('flower')}`;

    btn.append(img, lbl);
    if (canPlaceNow) {
      btn.addEventListener('click', () => {
        executeAction({ action: 'placeDisc', discIndex: idx });
      });
    }
    el.handTray.appendChild(btn);
  });
}

function renderActionModal(g, legal) {
  const actor = legal.actorId ? getPlayer(g, legal.actorId) : null;
  const isMyModal = appState.online
    ? actor && actor.id === appState.online.playerId
    : actor && !actor.isBot;

  const shouldShow =
    !appState.awaitingPrivacyConfirm &&
    isMyModal &&
    (g.phase === PHASES.DISCARD_OWN ||
      g.phase === PHASES.DISCARD_OPPONENT ||
      g.phase === PHASES.CHOOSE_NEXT_STARTER);

  if (!shouldShow) {
    el.actionModal.classList.add('hidden');
    return;
  }

  el.actionModal.classList.remove('hidden');
  el.actionModalBody.innerHTML = '';

  if (g.phase === PHASES.DISCARD_OWN) {
    const clan = getClan(actor.clanId);
    el.actionModalTitle.textContent = t('discardOwnTitle');
    el.actionModalDesc.textContent = t('discardOwnDesc', actor.name);

    actor.hand.forEach((disc, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `hand-coaster-btn ${disc.type === DISC_TYPES.SKULL ? 'is-skull' : 'is-flower'}`;
      btn.style.setProperty('--clan-color', clan.color);
      btn.innerHTML = `
        <img src="${assetUrl(disc.type === DISC_TYPES.SKULL ? clan.skullImg : clan.flowerImg)}" alt="${disc.type}" />
        <span class="hand-coaster-label">${disc.type === DISC_TYPES.SKULL ? t('skull') : t('flower')}</span>
      `;
      btn.addEventListener('click', () => {
        executeAction({ action: 'discardOwnDisc', discIndex: idx });
      });
      el.actionModalBody.appendChild(btn);
    });
  } else if (g.phase === PHASES.DISCARD_OPPONENT) {
    const victim = getPlayer(g, g.pendingDiscard.victimId);
    const victimClan = getClan(victim.clanId);
    el.actionModalTitle.textContent = t('discardOppTitle');
    el.actionModalDesc.textContent = t('discardOppDesc', actor.name, victim.name);

    legal.selectableIndices.forEach((slotIdx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hand-coaster-btn';
      btn.style.setProperty('--clan-color', victimClan.color);
      btn.innerHTML = `
        <img src="${assetUrl('/assets/coaster-back.jpg')}" style="filter:hue-rotate(${victimClan.hueRotate}deg)" alt="Hidden disc" />
        <span class="hand-coaster-label">#${slotIdx + 1}</span>
      `;
      btn.addEventListener('click', () => {
        executeAction({ action: 'discardOpponentDisc', hiddenSlotIndex: slotIdx });
      });
      el.actionModalBody.appendChild(btn);
    });
  } else if (g.phase === PHASES.CHOOSE_NEXT_STARTER) {
    el.actionModalTitle.textContent = t('chooseStarterTitle');
    el.actionModalDesc.textContent = t('chooseStarterDesc', actor.name);

    legal.validStarterIds.forEach((pid) => {
      const p = getPlayer(g, pid);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-primary';
      btn.textContent = p.name;
      btn.addEventListener('click', () => {
        executeAction({ action: 'chooseNextStarter', chosenStarterId: pid });
      });
      el.actionModalBody.appendChild(btn);
    });
  }
}

function renderGameOverModal(g) {
  if (g.phase !== PHASES.GAME_OVER) {
    el.gameoverModal.classList.add('hidden');
    return;
  }

  const winner = getPlayer(g, g.winnerId);
  el.gameoverWinnerName.textContent = winner ? winner.name : '';
  el.gameoverReason.textContent =
    g.winReason === 'TWO_POINTS' ? t('winTwoPoints') : t('winLastSurvivor');

  el.gameoverStandings.innerHTML = '';
  const sorted = [...g.players].sort((a, b) => {
    if (a.id === g.winnerId) return -1;
    if (b.id === g.winnerId) return 1;
    if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
    return b.points - a.points || b.hand.length + b.stack.length - (a.hand.length + a.stack.length);
  });

  sorted.forEach((p, idx) => {
    const row = document.createElement('div');
    row.className = 'standing-row';
    const remaining = p.hand.length + p.stack.length;
    row.innerHTML = `
      <span><strong>#${idx + 1}</strong> ${escapeHtml(p.name)}</span>
      <span>${t('pointsLabel', p.points)} • ${p.eliminated ? t('eliminatedBadge') : t('discsLeftLabel', remaining)}</span>
    `;
    el.gameoverStandings.appendChild(row);
  });

  if (appState.online) {
    const isHost = appState.online.hostId === appState.online.playerId;
    el.btnRematch.classList.toggle('hidden', !isHost);
    el.btnBackSetup.textContent = isHost ? t('backLobbyBtn') : t('leaveRoomBtn');
  } else {
    el.btnRematch.classList.remove('hidden');
    el.btnBackSetup.textContent = t('backSetupBtn');
  }

  el.gameoverModal.classList.remove('hidden');
}

function renderLog(g) {
  const recent = g.log.slice(-24).reverse();
  el.gameLogList.innerHTML = recent
    .map((entry) => {
      const pName = (id) => escapeHtml(getPlayer(g, id)?.name || id);
      switch (entry.type) {
        case 'GAME_START':
        case 'ROUND_START':
          return `<li><strong>— ${t('round')} ${entry.round}</strong> (${pName(entry.starterId)})</li>`;
        case 'PLACE_DISC':
          return `<li>🃏 ${pName(entry.playerId)} placed a disc (${entry.stackSize})</li>`;
        case 'START_BID':
        case 'RAISE_BID':
          return `<li>📣 ${pName(entry.playerId)} → <strong>${entry.bid}</strong></li>`;
        case 'PASS_BID':
          return `<li>✋ ${pName(entry.playerId)} passed</li>`;
        case 'REVEAL_DISC':
          return `<li>${entry.discType === DISC_TYPES.SKULL ? '💀' : '🌹'} ${pName(entry.challengerId)} flipped ${pName(entry.targetPlayerId)}</li>`;
        case 'CHALLENGE_SUCCESS':
          return `<li>🏆 ${pName(entry.challengerId)} +1 pt (${entry.points}/2)</li>`;
        case 'DISC_DISCARDED':
          return `<li>🔥 ${pName(entry.victimId)} lost 1 disc (${entry.remainingDiscs} left)</li>`;
        default:
          return '';
      }
    })
    .filter(Boolean)
    .join('');
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function returnToSetupScreen() {
  clearBotTimer();
  disconnectOnline();
  appState.game = null;
  const url = new URL(window.location.href);
  url.searchParams.delete('room');
  window.history.replaceState({}, '', url.toString());

  el.gameoverModal.classList.add('hidden');
  el.gameScreen.classList.add('hidden');
  el.onlineLobbyScreen.classList.add('hidden');
  el.hudStatus.classList.add('hidden');
  el.hudRoomChip.classList.add('hidden');
  el.btnNewGame.classList.add('hidden');
  el.setupScreen.classList.remove('hidden');
  syncModePanels();
}

/* ==========================================================================
   Event Listeners
   ========================================================================== */
el.modeSelector.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-mode]');
  if (!btn) return;
  appState.mode = btn.dataset.mode;
  clearOnlineError();
  syncModePanels();
});

el.countSelector.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-count]');
  if (!btn) return;
  appState.playerCount = Number(btn.dataset.count);
  el.countSelector.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
  buildDefaultRoster();
  renderRoster();
});

el.btnCreateRoom.addEventListener('click', () => {
  connectToOnlineRoom('');
});

el.btnJoinRoom.addEventListener('click', () => {
  const code = el.onlineRoomCode.value.trim().toUpperCase();
  if (!code) {
    showOnlineError('ENTER_CODE');
    el.onlineRoomCode.focus();
    return;
  }
  connectToOnlineRoom(code);
});

el.onlineRoomCode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') el.btnJoinRoom.click();
});

el.btnCopyInvite.addEventListener('click', () => copyInviteLink(el.btnCopyInvite));
el.hudRoomChip.addEventListener('click', () => copyInviteLink(null));

el.btnLeaveRoom.addEventListener('click', async () => {
  if (appState.online && !appState.game) {
    await postRoomEndpoint('remove-member', { targetMemberId: appState.online.playerId });
  }
  returnToSetupScreen();
});

el.btnAddBot.addEventListener('click', () => postRoomEndpoint('add-bot'));
el.btnStartOnline.addEventListener('click', () => postRoomEndpoint('start'));

el.btnStartGame.addEventListener('click', () => {
  sfx.playBid();
  startNewOfflineMatch(appState.roster);
});

el.btnNextRound.addEventListener('click', () => {
  executeAction({ action: 'startNextRound' });
});

el.btnPrivacyReady.addEventListener('click', () => {
  const legal = getLegalActions(appState.game);
  appState.lastHumanRevealedId = legal.actorId;
  appState.awaitingPrivacyConfirm = false;
  el.privacyCurtain.classList.add('hidden');
  renderGame();
});

el.btnRematch.addEventListener('click', () => {
  if (appState.online) {
    postRoomEndpoint('rematch');
  } else if (appState.lastRosterConfigs) {
    startNewOfflineMatch(appState.lastRosterConfigs);
  }
});

el.btnBackSetup.addEventListener('click', () => {
  if (appState.online && appState.online.hostId === appState.online.playerId) {
    postRoomEndpoint('lobby');
  } else {
    returnToSetupScreen();
  }
});

el.btnNewGame.addEventListener('click', () => {
  returnToSetupScreen();
});

el.btnRules.addEventListener('click', () => {
  el.rulesModal.classList.remove('hidden');
});

el.btnCloseRules.addEventListener('click', () => {
  el.rulesModal.classList.add('hidden');
});

el.rulesModal.addEventListener('click', (e) => {
  if (e.target === el.rulesModal) el.rulesModal.classList.add('hidden');
});

el.btnSound.addEventListener('click', () => {
  sfx.enabled = !sfx.enabled;
  el.soundIcon.textContent = sfx.enabled ? '🔊' : '🔇';
});

el.btnLang.addEventListener('click', () => {
  appState.lang = appState.lang === 'th' ? 'en' : 'th';
  applyStaticI18n();
});

el.btnToggleLog.addEventListener('click', () => {
  el.logDrawer.classList.toggle('open');
});

/* ==========================================================================
   Bootstrap & Auto-Join ?room=CODE from URL
   ========================================================================== */
el.onlinePlayerName.value = localStorage.getItem('itb_name') || '';
buildDefaultRoster();
applyStaticI18n();
syncModePanels();

const initialParams = new URLSearchParams(window.location.search);
const urlRoom = initialParams.get('room');
if (urlRoom) {
  el.onlineRoomCode.value = urlRoom.toUpperCase();
  connectToOnlineRoom(urlRoom);
}
