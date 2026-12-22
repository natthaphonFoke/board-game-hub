#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const RAW_DIR = path.join(ROOT, 'raw_assets');
const PUBLIC_ASSETS = path.join(ROOT, 'public', 'assets');
const CARDS_DIR = path.join(PUBLIC_ASSETS, 'cards');

const TARGET_CARD_WIDTH = 380;
const TARGET_CASH_WIDTH = 400;

fs.mkdirSync(CARDS_DIR, { recursive: true });

// Exact discovered source files in raw_assets/
const SOURCES = {
  board: 'Gemini_Generated_Image_72eaef954808a06f.jpeg',
  investors: '7584aba9-c531-4388-b71d-1e9ccea576ce.jpg',        // 6x1: C, G, W, L, S, D
  travelSpecific: 'f9720d78-2bd4-458e-a309-20d029e1d749.jpg',   // 3x2: C,G,W / L,S,D
  effects: 'd60b59c7-03ed-44c6-9b78-8564935a89be.jpg',          // 4x1: STOP, TRAVEL_WILD, IM_THE_BOSS, RECRUITMENT
  cash: 'ab967485-8476-419f-8e69-6d87da67f772.jpg',             // 2x2: $1M, $2M / $5M, $10M
  dealFronts: 'Screenshot_67.jpg',                              // 4x1: #1, #4, #7, #10
  dealBackNormal: '6d4aae3b-3864-472c-880a-82d1fef95dd8.jpg',   // 2x1: THIS DEAL IS DONE
  dealBackEndgame: 'ceec780b-a5a1-46ec-b0d9-7775df2a7671.jpg',  // 3x2: 1, 1-2, 1-3 / 1-4, 1-5, Game ends
};

function colorDist(r1, g1, b1, r2, g2, b2) {
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

/**
 * Sample average RGB from the 4 corners of an image buffer to detect background color.
 */
function sampleCornerBg(data, width, height, channels) {
  const pts = [
    [2, 2], [width - 3, 2], [2, height - 3], [width - 3, height - 3],
    [Math.floor(width / 2), 1], [Math.floor(width / 2), height - 2],
  ];
  let sr = 0, sg = 0, sb = 0;
  for (const [x, y] of pts) {
    const idx = (y * width + x) * channels;
    sr += data[idx];
    sg += data[idx + 1];
    sb += data[idx + 2];
  }
  return [sr / pts.length, sg / pts.length, sb / pts.length];
}

/**
 * Compute tight bounding box of non-background pixels inside a region.
 */
function findTightBox(data, width, height, channels, region, bgColor, tol = 28) {
  const { left, top, w, h } = region;
  const [br, bg, bb] = bgColor;
  const xEnd = Math.min(width, left + w);
  const yEnd = Math.min(height, top + h);

  let minX = xEnd, maxX = left, minY = yEnd, maxY = top;
  // Use a fraction threshold per row/col to ignore stray noise
  const rowCounts = new Int32Array(yEnd - top);
  const colCounts = new Int32Array(xEnd - left);

  for (let y = top; y < yEnd; y++) {
    for (let x = left; x < xEnd; x++) {
      const idx = (y * width + x) * channels;
      const d = colorDist(data[idx], data[idx + 1], data[idx + 2], br, bg, bb);
      if (d > tol) {
        rowCounts[y - top]++;
        colCounts[x - left]++;
      }
    }
  }

  const minRowPx = Math.max(4, Math.floor((xEnd - left) * 0.06));
  const minColPx = Math.max(4, Math.floor((yEnd - top) * 0.06));

  for (let ry = 0; ry < rowCounts.length; ry++) {
    if (rowCounts[ry] >= minRowPx) {
      minY = top + ry;
      break;
    }
  }
  for (let ry = rowCounts.length - 1; ry >= 0; ry--) {
    if (rowCounts[ry] >= minRowPx) {
      maxY = top + ry;
      break;
    }
  }
  for (let cx = 0; cx < colCounts.length; cx++) {
    if (colCounts[cx] >= minColPx) {
      minX = left + cx;
      break;
    }
  }
  for (let cx = colCounts.length - 1; cx >= 0; cx--) {
    if (colCounts[cx] >= minColPx) {
      maxX = left + cx;
      break;
    }
  }

  if (maxX <= minX || maxY <= minY) {
    return { left, top, width: w, height: h };
  }
  return {
    left: minX,
    top: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

/**
 * Create a rounded-corner SVG mask buffer for crisp card edges.
 */
function roundedMaskSvg(w, h, radius) {
  return Buffer.from(
    `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">` +
    `<rect x="0" y="0" width="${w}" height="${h}" rx="${radius}" ry="${radius}" fill="#fff"/>` +
    `</svg>`
  );
}

/**
 * Create a crisp uniform subtle frame border SVG so every card sits cleanly in its frame.
 */
function cardFrameSvg(w, h, radius, strokeColor = '#ffffff', strokeWidth = 5) {
  const half = strokeWidth / 2;
  return Buffer.from(
    `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">` +
    `<rect x="${half}" y="${half}" width="${w - strokeWidth}" height="${h - strokeWidth}" ` +
    `rx="${Math.max(2, radius - half)}" ry="${Math.max(2, radius - half)}" ` +
    `fill="none" stroke="${strokeColor}" stroke-width="${strokeWidth}"/>` +
    `</svg>`
  );
}

/**
 * Smart-slice a multi-card sheet into cols x rows cards with exact uniform framing & sharpening.
 */
async function sliceSheet(filename, cols, rows, options = {}) {
  const {
    tol = 28,
    insetPx = 5,
    targetWidth = TARGET_CARD_WIDTH,
    targetHeight = 560,
    radius = 18,
    skipCellTrim = false,
    frameBorder = true,
    frameColor = '#f8f8f6',
  } = options;

  const filepath = path.join(RAW_DIR, filename);
  const { data, info } = await sharp(filepath).raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const bg = sampleCornerBg(data, width, height, channels);

  const outer = findTightBox(data, width, height, channels, { left: 0, top: 0, w: width, h: height }, bg, tol);
  const cellW = outer.width / cols;
  const cellH = outer.height / rows;

  const results = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const approxLeft = Math.round(outer.left + c * cellW);
      const approxTop = Math.round(outer.top + r * cellH);
      const approxW = Math.round(cellW);
      const approxH = Math.round(cellH);

      let box = { left: approxLeft, top: approxTop, width: approxW, height: approxH };
      if (!skipCellTrim) {
        box = findTightBox(
          data,
          width,
          height,
          channels,
          { left: approxLeft, top: approxTop, w: approxW, h: approxH },
          bg,
          tol
        );
      }

      // Apply inward inset to cleanly remove any tilted background fringe or neighbor seams
      const cropLeft = Math.min(width - 2, Math.max(0, box.left + insetPx));
      const cropTop = Math.min(height - 2, Math.max(0, box.top + insetPx));
      const cropW = Math.max(10, Math.min(width - cropLeft, box.width - insetPx * 2));
      const cropH = Math.max(10, Math.min(height - cropTop, box.height - insetPx * 2));

      // Extract, resize to exact uniform dimensions, and apply crisp unsharp mask
      const extracted = await sharp(filepath)
        .extract({ left: cropLeft, top: cropTop, width: cropW, height: cropH })
        .resize({
          width: targetWidth,
          height: targetHeight,
          fit: 'cover',
          position: 'centre',
          kernel: sharp.kernel.lanczos3,
        })
        .sharpen({ sigma: 0.85, m1: 1.0, m2: 0.5 })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

      const outW = extracted.info.width;
      const outH = extracted.info.height;
      const mask = roundedMaskSvg(outW, outH, radius);
      const composites = [];
      if (frameBorder) {
        composites.push({ input: cardFrameSvg(outW, outH, radius, frameColor, 14), blend: 'over' });
      }
      composites.push({ input: mask, blend: 'dest-in' });

      const finalBuf = await sharp(extracted.data, {
        raw: { width: outW, height: outH, channels: extracted.info.channels },
      })
        .composite(composites)
        .webp({ quality: 95 })
        .toBuffer();

      results.push({ buffer: finalBuf, width: outW, height: outH, col: c, row: r });
    }
  }
  return results;
}

/**
 * Sample average RGB color inside a rectangle of a WebP/PNG buffer.
 */
async function sampleRectColor(buf, x, y, w, h) {
  const { data, info } = await sharp(buf)
    .extract({ left: x, top: y, width: w, height: h })
    .raw()
    .toBuffer({ resolveWithObject: true });
  let r = 0, g = 0, b = 0;
  const count = info.width * info.height;
  for (let i = 0; i < data.length; i += info.channels) {
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
  }
  return [Math.round(r / count), Math.round(g / count), Math.round(b / count)];
}

/**
 * Generate Deal Tile Front #1..#15 from the 4 templates with clean header text overlay.
 */
async function generateDealFront(templateBuf, dealNumber) {
  const meta = await sharp(templateBuf).metadata();
  const w = meta.width;
  const h = meta.height;

  // Sample background color right below the top header band
  const [r, g, b] = await sampleRectColor(templateBuf, Math.round(w * 0.08), Math.round(h * 0.22), 24, 12);
  const bgHex = `rgb(${r},${g},${b})`;

  const bandTop = Math.round(h * 0.03);
  const bandHeight = Math.round(h * 0.185);
  const fontSize = dealNumber >= 10 ? Math.round(w * 0.15) : Math.round(w * 0.16);
  const textY = Math.round(bandTop + bandHeight * 0.74);

  const overlaySvg = Buffer.from(
    `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">` +
    `<rect x="0" y="${bandTop}" width="${w}" height="${bandHeight}" fill="${bgHex}"/>` +
    `<text x="${Math.round(w / 2)}" y="${textY}" text-anchor="middle" ` +
    `font-family="'Impact', 'Arial Black', 'DejaVu Sans', sans-serif" font-weight="900" ` +
    `font-size="${fontSize}" letter-spacing="-1" fill="#111111">DEAL: #${dealNumber}</text>` +
    `</svg>`
  );

  const mask = roundedMaskSvg(w, h, 16);
  return sharp(templateBuf)
    .composite([
      { input: overlaySvg, blend: 'over' },
      { input: mask, blend: 'dest-in' },
    ])
    .webp({ quality: 95 })
    .toBuffer();
}

/**
 * Generate Clan Card from an Investor portrait by adding a crisp "CLAN" corner badge.
 */
async function generateClanCard(investorBuf, accentHex) {
  const meta = await sharp(investorBuf).metadata();
  const w = meta.width;
  const h = meta.height;

  const badgeW = Math.round(w * 0.36);
  const badgeH = Math.round(h * 0.095);
  const bx = w - badgeW - Math.round(w * 0.055);
  const by = Math.round(h * 0.045);

  const badgeSvg = Buffer.from(
    `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">` +
    `<defs><filter id="sh" x="-20%" y="-20%" width="140%" height="140%">` +
    `<feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#000" flood-opacity="0.45"/>` +
    `</filter></defs>` +
    `<g filter="url(#sh)">` +
    `<rect x="${bx}" y="${by}" width="${badgeW}" height="${badgeH}" rx="8" fill="${accentHex}" stroke="#ffffff" stroke-width="3.5"/>` +
    `<text x="${bx + badgeW / 2}" y="${by + badgeH * 0.70}" text-anchor="middle" ` +
    `font-family="'DejaVu Sans', 'Arial Black', sans-serif" font-weight="900" ` +
    `font-size="${Math.round(badgeH * 0.56)}" letter-spacing="2" fill="#ffffff">CLAN</text>` +
    `</g></svg>`
  );

  const mask = roundedMaskSvg(w, h, 18);
  return sharp(investorBuf)
    .composite([
      { input: badgeSvg, blend: 'over' },
      { input: mask, blend: 'dest-in' },
    ])
    .webp({ quality: 90 })
    .toBuffer();
}

/**
 * Generate classic vintage Wall Street Card Back (card_back.webp).
 */
async function generateCardBack(w = 380, h = 580) {
  const svg = Buffer.from(`
<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1a1f36"/>
      <stop offset="50%" stop-color="#101526"/>
      <stop offset="100%" stop-color="#090c18"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f7df8b"/>
      <stop offset="50%" stop-color="#d4a738"/>
      <stop offset="100%" stop-color="#9e741c"/>
    </linearGradient>
    <pattern id="diag" width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="24" height="24" fill="none"/>
      <path d="M 12 0 L 12 24 M 0 12 L 24 12" stroke="#d4a738" stroke-opacity="0.10" stroke-width="1"/>
      <circle cx="12" cy="12" r="2" fill="#d4a738" fill-opacity="0.14"/>
    </pattern>
  </defs>
  <rect width="${w}" height="${h}" rx="20" fill="#f8f6f0"/>
  <rect x="14" y="14" width="${w - 28}" height="${h - 28}" rx="14" fill="url(#bg)"/>
  <rect x="24" y="24" width="${w - 48}" height="${h - 48}" rx="10" fill="url(#diag)" stroke="url(#gold)" stroke-width="3"/>
  <rect x="33" y="33" width="${w - 66}" height="${h - 66}" rx="6" fill="none" stroke="url(#gold)" stroke-opacity="0.55" stroke-width="1.2"/>

  <!-- Corner medallions -->
  <circle cx="54" cy="54" r="10" fill="#1a1f36" stroke="url(#gold)" stroke-width="2"/>
  <text x="54" y="59" text-anchor="middle" font-family="Georgia, serif" font-weight="bold" font-size="14" fill="#f7df8b">$</text>
  <circle cx="${w - 54}" cy="54" r="10" fill="#1a1f36" stroke="url(#gold)" stroke-width="2"/>
  <text x="${w - 54}" y="59" text-anchor="middle" font-family="Georgia, serif" font-weight="bold" font-size="14" fill="#f7df8b">$</text>
  <circle cx="54" cy="${h - 54}" r="10" fill="#1a1f36" stroke="url(#gold)" stroke-width="2"/>
  <text x="54" y="${h - 49}" text-anchor="middle" font-family="Georgia, serif" font-weight="bold" font-size="14" fill="#f7df8b">$</text>
  <circle cx="${w - 54}" cy="${h - 54}" r="10" fill="#1a1f36" stroke="url(#gold)" stroke-width="2"/>
  <text x="${w - 54}" y="${h - 49}" text-anchor="middle" font-family="Georgia, serif" font-weight="bold" font-size="14" fill="#f7df8b">$</text>

  <!-- Center Emblem -->
  <ellipse cx="${w / 2}" cy="${h / 2}" rx="126" ry="165" fill="#11162a" stroke="url(#gold)" stroke-width="4"/>
  <ellipse cx="${w / 2}" cy="${h / 2}" rx="115" ry="154" fill="none" stroke="url(#gold)" stroke-opacity="0.5" stroke-width="1.5" stroke-dasharray="6 4"/>

  <!-- Crown icon -->
  <path d="M ${w / 2 - 36} ${h / 2 - 72} L ${w / 2 - 26} ${h / 2 - 102} L ${w / 2 - 10} ${h / 2 - 84} L ${w / 2} ${h / 2 - 110} L ${w / 2 + 10} ${h / 2 - 84} L ${w / 2 + 26} ${h / 2 - 102} L ${w / 2 + 36} ${h / 2 - 72} Z" fill="url(#gold)"/>
  <rect x="${w / 2 - 36}" y="${h / 2 - 68}" width="72" height="7" rx="3" fill="url(#gold)"/>

  <text x="${w / 2}" y="${h / 2 - 18}" text-anchor="middle" font-family="'Impact', 'Arial Black', 'DejaVu Sans', sans-serif" font-weight="900" font-size="40" fill="#f7df8b" letter-spacing="1">I'M THE</text>
  <text x="${w / 2}" y="${h / 2 + 44}" text-anchor="middle" font-family="'Impact', 'Arial Black', 'DejaVu Sans', sans-serif" font-weight="900" font-size="64" fill="#a78bfa" stroke="#f7df8b" stroke-width="2" letter-spacing="2">BOSS!</text>
  <line x1="${w / 2 - 76}" y1="${h / 2 + 66}" x2="${w / 2 + 76}" y2="${h / 2 + 66}" stroke="url(#gold)" stroke-width="2"/>
  <text x="${w / 2}" y="${h / 2 + 94}" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="16" fill="#d4a738" letter-spacing="2">INFLUENCE CARD</text>
</svg>`);

  return sharp(svg).webp({ quality: 92 }).toBuffer();
}

/**
 * Generate Boss Pawn SVG (public/assets/boss_pawn.svg).
 */
function generateBossPawnSvg() {
  return `<svg width="160" height="200" viewBox="0 0 160 200" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <radialGradient id="headGrad" cx="38%" cy="32%" r="65%">
      <stop offset="0%" stop-color="#fde68a"/>
      <stop offset="45%" stop-color="#d97706"/>
      <stop offset="100%" stop-color="#78350f"/>
    </radialGradient>
    <linearGradient id="bodyGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#92400e"/>
      <stop offset="35%" stop-color="#f59e0b"/>
      <stop offset="65%" stop-color="#fbbf24"/>
      <stop offset="100%" stop-color="#78350f"/>
    </linearGradient>
    <linearGradient id="crownGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fef08a"/>
      <stop offset="100%" stop-color="#ca8a04"/>
    </linearGradient>
    <filter id="drop" x="-20%" y="-10%" width="140%" height="130%">
      <feDropShadow dx="0" dy="8" stdDeviation="6" flood-color="#000" flood-opacity="0.45"/>
    </filter>
  </defs>
  <g filter="url(#drop)">
    <!-- Base shadow ellipse -->
    <ellipse cx="80" cy="182" rx="56" ry="13" fill="#451a03"/>
    <ellipse cx="80" cy="176" rx="54" ry="12" fill="url(#bodyGrad)" stroke="#fef08a" stroke-width="2"/>
    <!-- Pawn torso -->
    <path d="M 38 172 C 44 134, 58 112, 62 92 L 98 92 C 102 112, 116 134, 122 172 Z" fill="url(#bodyGrad)" stroke="#78350f" stroke-width="2.5"/>
    <!-- Collar ring -->
    <ellipse cx="80" cy="92" rx="26" ry="7" fill="#fbbf24" stroke="#78350f" stroke-width="2"/>
    <!-- Head sphere -->
    <circle cx="80" cy="64" r="28" fill="url(#headGrad)" stroke="#78350f" stroke-width="2.5"/>
    <!-- Crown -->
    <path d="M 58 42 L 62 18 L 72 30 L 80 12 L 88 30 L 98 18 L 102 42 Z" fill="url(#crownGrad)" stroke="#78350f" stroke-width="2" stroke-linejoin="round"/>
    <!-- BOSS Emblem -->
    <rect x="52" y="128" width="56" height="24" rx="6" fill="#1e1b4b" stroke="#fde68a" stroke-width="2"/>
    <text x="80" y="145" text-anchor="middle" font-family="'Arial Black', 'DejaVu Sans', sans-serif" font-weight="900" font-size="14" fill="#fde68a" letter-spacing="1">BOSS</text>
  </g>
</svg>`;
}

async function main() {
  console.log('=== I\'m the Boss! Smart Asset Slicer ===');

  // Verify all raw files exist
  for (const [key, fname] of Object.entries(SOURCES)) {
    const p = path.join(RAW_DIR, fname);
    if (!fs.existsSync(p)) {
      throw new Error(`Missing raw source file for ${key}: ${p}`);
    }
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    board: null,
    bossPawn: null,
    cardBack: null,
    investors: [],
    clans: [],
    travelSpecific: [],
    effects: [],
    cash: [],
    dealFronts: [],
    dealBacks: [],
  };

  // 1. Main Board (trim white outer border, resize <= 1600px, sharpen for crisp icons)
  console.log('1) Processing main board...');
  const boardPath = path.join(RAW_DIR, SOURCES.board);
  const boardOutPath = path.join(PUBLIC_ASSETS, 'board.webp');
  const boardInfo = await sharp(boardPath)
    .trim({ threshold: 25 })
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true, kernel: sharp.kernel.lanczos3 })
    .sharpen({ sigma: 0.7, m1: 0.9, m2: 0.4 })
    .webp({ quality: 94 })
    .toFile(boardOutPath);
  manifest.board = {
    id: 'board',
    label: 'Main Game Board (16 Deals)',
    path: '/assets/board.webp',
    width: boardInfo.width,
    height: boardInfo.height,
  };

  // 2. Boss Pawn SVG
  console.log('2) Generating Boss Pawn SVG...');
  const pawnOutPath = path.join(PUBLIC_ASSETS, 'boss_pawn.svg');
  fs.writeFileSync(pawnOutPath, generateBossPawnSvg(), 'utf8');
  manifest.bossPawn = {
    id: 'boss_pawn',
    label: 'Boss Pawn',
    path: '/assets/boss_pawn.svg',
    width: 160,
    height: 200,
  };

  // 3. Card Back (exact 380x560 portrait card ratio)
  console.log('3) Generating Card Back...');
  const backBuf = await generateCardBack(380, 560);
  const backOutPath = path.join(CARDS_DIR, 'card_back.webp');
  fs.writeFileSync(backOutPath, backBuf);
  manifest.cardBack = {
    id: 'card_back',
    label: 'Influence Card Back',
    path: '/assets/cards/card_back.webp',
    width: 380,
    height: 560,
  };

  // 4. 6 Investor Characters (6x1) + 6 Clan Cards (exact 380x560)
  console.log('4) Slicing 6 Investor Characters & generating 6 Clan Cards...');
  const investorMeta = [
    { code: 'C', boardLetter: 'C', name: 'Carolyn Cashman', role: 'Heiress', colorName: 'Red', hex: '#dc2626' },
    { code: 'G', boardLetter: 'F', name: 'George Goldman', role: 'CEO', colorName: 'Orange', hex: '#ea580c' },
    { code: 'W', boardLetter: 'A', name: 'Will Wadsworth', role: 'Whiz Kid', colorName: 'Yellow', hex: '#ca8a04' },
    { code: 'L', boardLetter: 'E', name: 'Lance Liebgeld', role: 'Entrepreneur', colorName: 'Green', hex: '#16a34a' },
    { code: 'S', boardLetter: 'B', name: 'Stephanie Sacks', role: 'Stock Broker', colorName: 'Blue', hex: '#0284c7' },
    { code: 'D', boardLetter: 'D', name: 'Debra Dougherty', role: 'Banker', colorName: 'Pink', hex: '#db2777' },
  ];
  const investorSlices = await sliceSheet(SOURCES.investors, 6, 1, {
    tol: 34,
    insetPx: 4,
    targetWidth: 380,
    targetHeight: 560,
    radius: 18,
    frameBorder: true,
    frameColor: '#f5f5f2',
  });
  for (let i = 0; i < 6; i++) {
    const m = investorMeta[i];
    const slice = investorSlices[i];
    const invFile = `investor_${m.code}.webp`;
    fs.writeFileSync(path.join(CARDS_DIR, invFile), slice.buffer);
    manifest.investors.push({
      id: `investor_${m.code}`,
      code: m.code,
      boardLetter: m.boardLetter,
      label: `${m.code} — ${m.name}`,
      name: m.name,
      colorName: m.colorName,
      hex: m.hex,
      path: `/assets/cards/${invFile}`,
      width: slice.width,
      height: slice.height,
    });

    // Generate Clan Card clone with CLAN badge
    const clanBuf = await generateClanCard(slice.buffer, m.hex);
    const clanFile = `clan_${m.code}.webp`;
    fs.writeFileSync(path.join(CARDS_DIR, clanFile), clanBuf);
    manifest.clans.push({
      id: `clan_${m.code}`,
      code: m.code,
      label: `Clan ${m.code} (${m.colorName})`,
      name: m.name,
      colorName: m.colorName,
      hex: m.hex,
      path: `/assets/cards/${clanFile}`,
      width: slice.width,
      height: slice.height,
    });
  }

  // 5. 6 Specific Travel Cards (3x2: C, G, W / L, S, D) — exact 380x560
  console.log('5) Slicing 6 Specific Travel Cards...');
  const travelSlices = await sliceSheet(SOURCES.travelSpecific, 3, 2, {
    tol: 24,
    insetPx: 6,
    targetWidth: 380,
    targetHeight: 560,
    radius: 18,
    frameBorder: true,
    frameColor: '#f5f5f2',
  });
  for (let i = 0; i < 6; i++) {
    const m = investorMeta[i];
    const slice = travelSlices[i];
    const fname = `travel_${m.code}.webp`;
    fs.writeFileSync(path.join(CARDS_DIR, fname), slice.buffer);
    manifest.travelSpecific.push({
      id: `travel_${m.code}`,
      code: m.code,
      label: `Travel: ${m.code} (${m.name})`,
      colorName: m.colorName,
      hex: m.hex,
      path: `/assets/cards/${fname}`,
      width: slice.width,
      height: slice.height,
    });
  }

  // 6. 4 Effect Cards (4x1: STOP, TRAVEL_WILD, IM_THE_BOSS, RECRUITMENT) — exact 380x560
  console.log('6) Slicing 4 Effect Cards...');
  const effectMeta = [
    { id: 'effect_STOP', code: 'STOP', label: 'STOP!' },
    { id: 'effect_TRAVEL_WILD', code: 'TRAVEL_WILD', label: 'Travel Wild (?)' },
    { id: 'effect_IM_THE_BOSS', code: 'IM_THE_BOSS', label: "I'm the BOSS!" },
    { id: 'effect_RECRUITMENT', code: 'RECRUITMENT', label: 'Recruitment' },
  ];
  const effectSlices = await sliceSheet(SOURCES.effects, 4, 1, {
    tol: 24,
    insetPx: 5,
    targetWidth: 380,
    targetHeight: 560,
    radius: 18,
    frameBorder: true,
    frameColor: '#f5f5f2',
  });
  for (let i = 0; i < 4; i++) {
    const m = effectMeta[i];
    const slice = effectSlices[i];
    const fname = `${m.id}.webp`;
    fs.writeFileSync(path.join(CARDS_DIR, fname), slice.buffer);
    manifest.effects.push({
      id: m.id,
      code: m.code,
      label: m.label,
      path: `/assets/cards/${fname}`,
      width: slice.width,
      height: slice.height,
    });
  }

  // 7. 4 Cash Cards (2x2: $1M, $2M / $5M, $10M) — exact 400x248
  console.log('7) Slicing 4 Cash Cards...');
  const cashMeta = [
    { id: 'cash_1M', value: 1, label: '$1M (One Million)', colorName: 'Blue', hex: '#0284c7' },
    { id: 'cash_2M', value: 2, label: '$2M (Two Million)', colorName: 'Yellow', hex: '#ca8a04' },
    { id: 'cash_5M', value: 5, label: '$5M (Five Million)', colorName: 'Pink', hex: '#db2777' },
    { id: 'cash_10M', value: 10, label: '$10M (Ten Million)', colorName: 'Green', hex: '#16a34a' },
  ];
  const cashSlices = await sliceSheet(SOURCES.cash, 2, 2, {
    tol: 34,
    insetPx: 5,
    targetWidth: TARGET_CASH_WIDTH,
    targetHeight: 248,
    radius: 16,
    frameBorder: true,
    frameColor: '#f5f5f2',
  });
  for (let i = 0; i < 4; i++) {
    const m = cashMeta[i];
    const slice = cashSlices[i];
    const fname = `${m.id}.webp`;
    fs.writeFileSync(path.join(CARDS_DIR, fname), slice.buffer);
    manifest.cash.push({
      id: m.id,
      value: m.value,
      label: m.label,
      colorName: m.colorName,
      hex: m.hex,
      path: `/assets/cards/${fname}`,
      width: slice.width,
      height: slice.height,
    });
  }

  // 8. Deal Tile Backs (Normal + 6 Endgame) — exact 360x510 full-bleed
  console.log('8) Slicing Deal Tile Backs...');
  const normalBackSlices = await sliceSheet(SOURCES.dealBackNormal, 2, 1, {
    tol: 28,
    insetPx: 6,
    targetWidth: 360,
    targetHeight: 510,
    radius: 16,
    frameBorder: false,
  });
  const normalBackFile = 'deal_back_normal.webp';
  fs.writeFileSync(path.join(CARDS_DIR, normalBackFile), normalBackSlices[0].buffer);
  manifest.dealBacks.push({
    id: 'deal_back_normal',
    label: 'THIS DEAL IS DONE (#1–#9)',
    path: `/assets/cards/${normalBackFile}`,
    width: normalBackSlices[0].width,
    height: normalBackSlices[0].height,
  });

  const endgameMeta = [
    { id: 'deal_back_10', dealNumber: 10, label: 'Game ends on: 1 (#10)' },
    { id: 'deal_back_11', dealNumber: 11, label: 'Game ends on: 1–2 (#11)' },
    { id: 'deal_back_12', dealNumber: 12, label: 'Game ends on: 1–3 (#12)' },
    { id: 'deal_back_13', dealNumber: 13, label: 'Game ends on: 1–4 (#13)' },
    { id: 'deal_back_14', dealNumber: 14, label: 'Game ends on: 1–5 (#14)' },
    { id: 'deal_back_15', dealNumber: 15, label: 'Game ends (#15)' },
  ];
  const endgameSlices = await sliceSheet(SOURCES.dealBackEndgame, 3, 2, {
    tol: 28,
    insetPx: 6,
    targetWidth: 360,
    targetHeight: 510,
    radius: 16,
    frameBorder: false,
  });
  for (let i = 0; i < 6; i++) {
    const m = endgameMeta[i];
    const slice = endgameSlices[i];
    const fname = `${m.id}.webp`;
    fs.writeFileSync(path.join(CARDS_DIR, fname), slice.buffer);
    manifest.dealBacks.push({
      id: m.id,
      dealNumber: m.dealNumber,
      label: m.label,
      path: `/assets/cards/${fname}`,
      width: slice.width,
      height: slice.height,
    });
  }

  // 9. Deal Tile Fronts (#1–#15 from 4 templates) — exact 360x510 full-bleed
  console.log('9) Slicing 4 Deal Front templates & generating Deals #1–#15...');
  const dealTemplates = await sliceSheet(SOURCES.dealFronts, 4, 1, {
    tol: 26,
    insetPx: 5,
    targetWidth: 360,
    targetHeight: 510,
    radius: 16,
    skipCellTrim: true, // cards touch horizontally in Screenshot_67.jpg
    frameBorder: false,
  });

  for (let num = 1; num <= 15; num++) {
    let tplIdx, shareValue;
    if (num <= 3) { tplIdx = 0; shareValue = 2; }
    else if (num <= 6) { tplIdx = 1; shareValue = 3; }
    else if (num <= 9) { tplIdx = 2; shareValue = 4; }
    else { tplIdx = 3; shareValue = 5; }

    const buf = await generateDealFront(dealTemplates[tplIdx].buffer, num);
    const fname = `deal_front_${num}.webp`;
    fs.writeFileSync(path.join(CARDS_DIR, fname), buf);
    const backId = num <= 9 ? 'deal_back_normal' : `deal_back_${num}`;
    const backPath = `/assets/cards/${backId}.webp`;

    manifest.dealFronts.push({
      id: `deal_${num}`,
      dealNumber: num,
      shareValue,
      label: `DEAL #${num} ($${shareValue}M / share)`,
      path: `/assets/cards/${fname}`,
      backId,
      backPath,
      width: dealTemplates[tplIdx].width,
      height: dealTemplates[tplIdx].height,
    });
  }

  // Save manifest.json
  const manifestPath = path.join(PUBLIC_ASSETS, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`\n✅ Manifest written to ${manifestPath}`);

  // Verify every single file in manifest exists and size > 0
  const allItems = [
    manifest.board,
    manifest.bossPawn,
    manifest.cardBack,
    ...manifest.investors,
    ...manifest.clans,
    ...manifest.travelSpecific,
    ...manifest.effects,
    ...manifest.cash,
    ...manifest.dealFronts,
    ...manifest.dealBacks,
  ];

  let missing = 0;
  for (const item of allItems) {
    const abs = path.join(ROOT, 'public', item.path);
    if (!fs.existsSync(abs) || fs.statSync(abs).size === 0) {
      console.error(`❌ Missing or empty: ${abs}`);
      missing++;
    }
  }
  if (missing > 0) {
    throw new Error(`${missing} assets failed verification!`);
  }
  console.log(`✅ Verified ${allItems.length} assets — all exist and > 0 bytes!`);
}

main().catch((err) => {
  console.error('❌ Asset slicing failed:', err);
  process.exit(1);
});
