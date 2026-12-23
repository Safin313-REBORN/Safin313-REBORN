// Draws every profile card (light + dark) as self-contained animated SVGs
// into profile/cards/, and writes README.md. Run with `npm run render`
// (or `npm run build` to fetch fresh data first).
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import sharp from "sharp";
import * as simpleIcons from "simple-icons";
import subsetFont from "subset-font";
import { glyph } from "./font5x7.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const CARDS_DIR = join(__dirname, "cards");
const AVATAR_PATH = join(__dirname, "avatar.jpg");
const FONT_SRC = join(
  ROOT,
  "node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2",
);

const config = JSON.parse(await readFile(join(__dirname, "config.json"), "utf-8"));

// ---------- data (real if fetched, sample otherwise) ----------
async function loadData() {
  try {
    const raw = await readFile(join(__dirname, "data", "github.json"), "utf-8");
    return JSON.parse(raw);
  } catch {
    return sampleData();
  }
}

function seededRandom(seed) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

function sampleData() {
  const rand = seededRandom(42);
  const days = [];
  const today = new Date();
  const start = new Date(today);
  start.setDate(start.getDate() - 371);
  for (let i = 0; i < 371; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    const r = rand();
    const count = r > 0.6 ? Math.floor(r * 10) : r > 0.3 ? Math.floor(r * 3) : 0;
    days.push({ date: d.toISOString().slice(0, 10), contributionCount: count });
  }
  // carve out a clean 9-day streak near the middle so the card has something to show
  for (let i = 150; i < 159; i++) days[i].contributionCount = 2 + (i % 4);
  const total = days.reduce((a, d) => a + d.contributionCount, 0);

  return {
    sample: true,
    user: { name: config.headerName, followers: 12, repos: 11, stars: 9, commits: 372, pullRequests: 14, issues: 7 },
    languages: [
      { name: "JavaScript", color: "#f1e05a", percent: 34 },
      { name: "C++", color: "#f34b7d", percent: 22 },
      { name: "Python", color: "#3572A5", percent: 16 },
      { name: "HTML", color: "#e34c26", percent: 12 },
      { name: "CSS", color: "#563d7c", percent: 9 },
      { name: "C", color: "#555555", percent: 4 },
      { name: "Java", color: "#b07219", percent: 3 },
    ],
    streak: { totalContributions: total, currentStreak: 0, longestStreak: 9, longestStart: days[150].date, longestEnd: days[158].date },
    calendar: days,
  };
}

// ---------- color system ----------
const ACCENTS = {
  red: {
    light: { card: "#FBF3EC", border: "#EAD3CC", text: "#1E0B0C", sub: "#7A5E5A", sq: ["#F1E2DD", "#F7C6BF", "#F4A89D", "#F08A80", "#E1141A", "#B50E13", "#9A0B10"] },
    dark: { card: "#140A0B", border: "#2E1A1C", text: "#FBF3EC", sub: "#A98F8B", sq: ["#24100F", "#3D0F13", "#5A0D12", "#7A0F15", "#9A1218", "#E1141A", "#FF5A5E"] },
  },
  blue: {
    light: { card: "#EEF4FB", border: "#CCDCEA", text: "#0B131E", sub: "#5A6A7A", sq: ["#DDEBF7", "#BFD9F7", "#9DC4F4", "#80AEF0", "#1476E1", "#0E54B5", "#0B3E9A"] },
    dark: { card: "#0A0F14", border: "#1A242E", text: "#EEF4FB", sub: "#8F9DA9", sq: ["#0F1824", "#0F2A3D", "#0D3E5A", "#0F527A", "#12749A", "#1489E1", "#5AC8FF"] },
  },
  green: {
    light: { card: "#EEFBF1", border: "#CCEAD3", text: "#0B1E10", sub: "#5A7A61", sq: ["#DDF7E3", "#BFF7CB", "#9DF4AE", "#80F0A0", "#14E14F", "#0EB543", "#0B9A3A"] },
    dark: { card: "#0A140C", border: "#1A2E1F", text: "#EEFBF1", sub: "#8FA994", sq: ["#0F240F", "#0F3D1A", "#0D5A24", "#0F7A2E", "#129A3A", "#14E14F", "#5AFF8E"] },
  },
};
const THEME = ACCENTS[config.accent] || ACCENTS.red;

// ---------- font (JetBrains Mono, subset per card, base64) ----------
let FONT_TTF_BUFFER = null;
async function fontFace(text, id) {
  if (!FONT_TTF_BUFFER) {
    try {
      FONT_TTF_BUFFER = await readFile(FONT_SRC);
    } catch {
      FONT_TTF_BUFFER = null;
    }
  }
  if (!FONT_TTF_BUFFER) return { css: "", family: "monospace" };
  const chars = [...new Set(text)].join("") + " 0123456789:-()→·";
  try {
    const subset = await subsetFont(FONT_TTF_BUFFER, chars, { targetFormat: "woff2" });
    const b64 = subset.toString("base64");
    const family = `JBM${id}`;
    return {
      css: `@font-face{font-family:'${family}';src:url(data:font/woff2;base64,${b64}) format('woff2');font-weight:400;font-style:normal;}`,
      family,
    };
  } catch {
    return { css: "", family: "monospace" };
  }
}

// ---------- shared SVG scaffolding ----------
function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function baseStyle(theme, fontCss, family) {
  return `
    ${fontCss}
    svg{background:${theme.card};}
    .txt{font-family:'${family}',monospace;fill:${theme.text};}
    .sub{font-family:'${family}',monospace;fill:${theme.sub};}
    .card-border{fill:none;stroke:${theme.border};stroke-width:2;}
    .pop{opacity:1;transform:scale(1);transform-box:fill-box;transform-origin:center;}
    .bg-sq{opacity:.3;}
    .sweep{opacity:0;}
    .drop,.flip{transform-box:fill-box;transform-origin:center;}
    .sample-tag{font-family:'${family}',monospace;fill:${theme.sub};font-size:13px;}
    @media (prefers-reduced-motion: no-preference){
      .pop{animation:pop 14s ease-in-out infinite;animation-delay:calc(var(--i, 0) * 25ms);}
      .sweep{animation:sweep 14s ease-in-out infinite;}
      .bg-sq{animation:bgflicker 14s ease-in-out infinite;animation-delay:calc(var(--i,0) * 11ms);}
      .fill-bar{animation:fillbar 14s ease-in-out infinite;}
      .done-text{animation:donetext 14s ease-in-out infinite;}
      .drop{animation:drop 14s ease-in-out infinite;animation-delay:calc(var(--i,0) * 70ms);}
      .flip{animation:flip 14s ease-in-out infinite;animation-delay:calc(var(--i,0) * 90ms);}
    }
    @keyframes pop{
      0%,100%{opacity:0;transform:scale(.3);}
      7%{opacity:1;transform:scale(1);}
      91%{opacity:1;transform:scale(1);}
      96%{opacity:0;transform:scale(.3);}
    }
    @keyframes bgflicker{
      0%,100%{opacity:.35;}
      40%{opacity:.08;}
      70%{opacity:.08;}
      85%{opacity:.35;}
    }
    @keyframes sweep{
      0%,15%{transform:translateX(-120%);opacity:0;}
      20%{opacity:.8;}
      45%{transform:translateX(220%);opacity:0;}
      100%{transform:translateX(220%);opacity:0;}
    }
    @keyframes fillbar{
      0%,100%{stroke-dashoffset:var(--len);}
      60%{stroke-dashoffset:0;}
      80%{stroke-dashoffset:0;}
      95%{stroke-dashoffset:var(--len);}
    }
    @keyframes donetext{
      0%,62%{opacity:0;}
      68%,88%{opacity:1;}
      96%,100%{opacity:0;}
    }
    @keyframes drop{
      0%,100%{opacity:0;transform:translateY(-14px);}
      8%{opacity:1;transform:translateY(0);}
      91%{opacity:1;transform:translateY(0);}
      96%{opacity:0;transform:translateY(-14px);}
    }
    @keyframes flip{
      0%,100%{opacity:0;transform:scaleX(0);}
      8%{opacity:1;transform:scaleX(1);}
      91%{opacity:1;transform:scaleX(1);}
      96%{opacity:0;transform:scaleX(0);}
    }
  `;
}

async function svgWrap({ width, height, title, body, theme, text }) {
  const { css, family } = await fontFace(text || "", width + "x" + height);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>
<style>${baseStyle(theme, css, family)}</style>
<rect x="0" y="0" width="${width}" height="${height}" rx="14" fill="${theme.card}"/>
<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="14" class="card-border"/>
${body}
</svg>`;
}

function shadeFor(theme, level /* 0..6 */) {
  return theme.sq[Math.max(0, Math.min(6, level))];
}

// ---------- card: header ----------
async function faceGrid(theme) {
  let haveAvatar = true;
  try {
    await access(AVATAR_PATH);
  } catch {
    haveAvatar = false;
  }

  const COLS = 66;
  const cell = 6.8;
  let pixels;
  if (haveAvatar) {
    pixels = await sharp(AVATAR_PATH)
      .extract({ left: 44, top: 22, width: 352, height: 352 })
      .resize(COLS, COLS, { fit: "fill" })
      .grayscale()
      .normalise({ lower: 1, upper: 99 })
      .sharpen({ sigma: 1.0, m1: 2, m2: 6 })
      .raw()
      .toBuffer();
  } else {
    pixels = Buffer.alloc(COLS * COLS, 200);
  }

  // local contrast: stretch the tones found inside the face oval so skin glows and features separate
  const inside = [];
  for (let yy = 0; yy < COLS; yy++) for (let xx = 0; xx < COLS; xx++) {
    const ex = (xx - 33) / 23, ey = (yy - 34) / 31.5;
    if (ex * ex + ey * ey <= 0.8) inside.push(pixels[yy * COLS + xx]);
  }
  inside.sort((a, b) => a - b);
  const lo = inside[Math.floor(inside.length * 0.04)] ?? 30;
  const hi = inside[Math.floor(inside.length * 0.96)] ?? 220;

  const rand = seededRandom(5);
  let out = "";
  let i = 0;
  for (let y = 0; y < COLS; y++) {
    for (let x = 0; x < COLS; x++) {
            const v = pixels[y * COLS + x];
      let t;
      if (theme === THEME.dark) {
        // dark card: lit skin glows, shadows/features/hair stay dim, and a soft oval mask removes the backdrop
        const dx = (x - 33) / 23, dy = (y - 34) / 31.5;
        const r = Math.sqrt(dx * dx + dy * dy);
        const mask = r <= 0.95 ? 1 : r >= 1.2 ? 0.35 : 1 - 0.65 * (r - 0.95) / 0.25;
        const tone = Math.min(1, Math.max(0, (hi - v) / (hi - lo)));
        t = Math.min(1, mask * (0.04 + 1.05 * Math.pow(tone, 0.75)));
      } else {
        t = Math.pow(Math.min(1, Math.max(0, (222 - v) / 200)), 0.9);
      }
      const level = Math.round(t * 6);
      const ch = rand() > 0.5 ? "1" : "0";
      // plain background stays as faint digits so the face reads against it
      out += `<text class="pop" style="--i:${i % 23}" x="${(x * cell).toFixed(1)}" y="${((y + 1) * cell).toFixed(1)}" font-size="${(cell * (0.8 + t * 0.35)).toFixed(2)}" fill="${shadeFor(theme, level)}" font-family="monospace" font-weight="700">${ch}</text>`;
      i++;
    }
  }
  return { svg: `<g transform="translate(40,22)">${out}</g>`, haveAvatar };
}

function nameGrid(theme, name) {
  const letters = name.toUpperCase().split("");
  const cell = 16;
  const gap = 1; // columns between letters
  let cols = 0;
  for (const l of letters) cols += 5 + gap;
  cols -= gap;
  const rows = 7;
  const gridW = cols * cell;
  const gridH = rows * cell;

  // decorative random background squares (a "contribution graph" feel)
  const rand = seededRandom(99);
  let bg = "";
  let bi = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (rand() > 0.55) {
        const level = Math.floor(rand() * 4);
        bg += `<rect class="bg-sq" style="--i:${bi % 30}" x="${x * cell}" y="${y * cell}" width="${cell - 1.6}" height="${cell - 1.6}" rx="2" fill="${shadeFor(theme, level)}"/>`;
      }
      bi++;
    }
  }

  // the actual letters, left to right
  let fg = "";
  let colOffset = 0;
  let idx = 0;
  for (const l of letters) {
    const g = glyph(l);
    for (let ry = 0; ry < 7; ry++) {
      for (let rx = 0; rx < 5; rx++) {
        if (g[ry][rx] === "#") {
          fg += `<rect class="pop" style="--i:${idx}" x="${(colOffset + rx) * cell}" y="${ry * cell}" width="${cell - 1.6}" height="${cell - 1.6}" rx="2" fill="${shadeFor(theme, 6)}"/>`;
          idx++;
        }
      }
    }
    colOffset += 5 + gap;
  }

  const sweep = `<rect class="sweep" x="0" y="0" width="${gridW * 0.35}" height="${gridH}" fill="url(#sweepGrad)" opacity=".6"/>`;

  return `
  <defs>
    <linearGradient id="sweepGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="0.5" stop-color="#ffffff" stop-opacity="0.5"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <g transform="translate(40,20)">${bg}${fg}${sweep}</g>`;
}

async function cardHeader(theme) {
  const { svg: face, haveAvatar } = await faceGrid(theme);
  const name = nameGrid(theme, config.headerName);
  const sample = haveAvatar ? "" : `<text x="40" y="482" class="sample-tag">placeholder avatar — drop your photo at profile/avatar.jpg &amp; re-render</text>`;
  const body = `
    ${face}
    <g transform="translate(520,36)">${name}</g>
    <text x="520" y="270" class="txt" font-size="22" font-weight="700">${esc(config.role)}</text>
    <text x="520" y="304" class="sub" font-size="16">${esc(config.location)}</text>
    ${sample}
  `;
  return svgWrap({ width: 1280, height: 490, title: `${config.headerName} — profile header`, body, theme, text: config.headerName + config.role + config.location + "01" });
}

// ---------- card: about (git log) ----------
function hashOf(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, "0").slice(0, 7);
}

async function cardAbout(theme) {
  const items = config.about;
  const rowH = 62;
  const top = 96;
  const gx = 56;
  const typeLevel = { feat: 6, learn: 5, research: 6, ship: 5, lead: 4, init: 3 };
  let rows = "";
  let branch = "";
  items.forEach((item, i) => {
    const y = top + i * rowH;
    const hash = hashOf(item.message + i);
    const lvl = typeLevel[item.type] ?? 5;
    const label = item.type || "log";
    const badgeW = 124;
    const head = i === 0 ? `<text x="1224" y="${y + 6}" class="txt" font-size="15" font-weight="700" text-anchor="end" fill="${theme.sq[5]}" style="fill:${theme.sq[5]}">HEAD -&gt; main</text>` : "";
    const when = i === 0 ? "" : `<text x="1224" y="${y + 6}" class="sub" font-size="17" text-anchor="end">${esc(item.when)}</text>`;
    rows += `
      <g class="pop" style="--i:${i * 6}">
        <rect x="${gx - 8}" y="${y - 8}" width="16" height="16" rx="4" fill="${theme.sq[i === 0 ? 6 : 5]}"/>
        <text x="${gx + 28}" y="${y + 6}" class="sub" font-size="17">${hash}</text>
        <rect x="${gx + 130}" y="${y - 14}" width="${badgeW}" height="28" rx="14" fill="none" stroke="${theme.sq[lvl]}" stroke-width="2"/>
        <text x="${gx + 130 + badgeW / 2}" y="${y + 6}" class="txt" font-size="15" font-weight="700" text-anchor="middle" style="fill:${theme.sq[lvl]}">${esc(label)}</text>
        <text x="${gx + 130 + badgeW + 20}" y="${y + 7}" class="txt" font-size="20">${esc(item.message)}</text>
        ${head}${when}
      </g>`;
    if (i < items.length - 1) {
      branch += `<line class="pop" style="--i:${i * 6}" x1="${gx}" y1="${y + 12}" x2="${gx}" y2="${y + rowH - 12}" stroke="${theme.sq[3]}" stroke-width="3" stroke-dasharray="2 6" stroke-linecap="round"/>`;
    }
  });
  let deco = "";
  for (let k = 0; k < 7; k++) {
    deco += `<rect class="pop" style="--i:${k * 3}" x="${1224 - (6 - k) * 20}" y="30" width="14" height="14" rx="3" fill="${shadeFor(theme, k)}"/>`;
  }
  const body = `
    <text x="${gx - 8}" y="46" class="txt" font-size="24" font-weight="700">$ git log --graph</text>
    <text x="${gx - 8}" y="68" class="sub" font-size="15">about me, newest first</text>
    ${deco}
    ${branch}
    ${rows}
  `;
  return svgWrap({
    width: 1280,
    height: top + items.length * rowH + 14,
    title: "git log: about me",
    body,
    theme,
    text: items.map((i) => (i.type || "") + i.message + i.when).join(" ") + "$ git log --graph about me, newest first HEAD -> main",
  });
}

// ---------- card: stack ----------
function iconFor(slug) {
  const key = "si" + slug[0].toUpperCase() + slug.slice(1);
  return simpleIcons[key] || null;
}

async function cardStack(theme) {
  const perRow = 8;
  const cell = 140;
  const gap = 16;
  const rows = Math.ceil(config.stack.length / perRow);
  const width = perRow * cell + (perRow - 1) * gap + 80;
  const height = rows * cell + (rows - 1) * gap + 80;

  let tiles = "";
  config.stack.forEach((slug, i) => {
    const col = i % perRow;
    const row = Math.floor(i / perRow);
    const x = 40 + col * (cell + gap);
    const y = 40 + row * (cell + gap);
    const icon = iconFor(slug);
    let logo;
    if (icon) {
      // a monochrome black/white brand mark would be invisible on a same-tone card, so fall back to the theme text color
      const iconColor = icon.hex === "000000" || icon.hex === "ffffff" ? theme.text : `#${icon.hex}`;
      logo = `<g transform="translate(${x + cell / 2 - 28},${y + 18}) scale(2.33)"><path d="${icon.path}" fill="${iconColor}"/></g>`;
    } else {
      logo = `<circle cx="${x + cell / 2}" cy="${y + 50}" r="24" fill="none" stroke="${theme.sq[5]}" stroke-width="3"/><text x="${x + cell / 2}" y="${y + 58}" class="txt" font-size="20" text-anchor="middle">${esc(slug[0].toUpperCase())}</text>`;
    }
    const label = icon ? icon.title : slug;
    tiles += `
      <g class="flip" style="--i:${i}">
        <rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="16" fill="none" stroke="${theme.border}" stroke-width="2"/>
        ${logo}
        <text x="${x + cell / 2}" y="${y + cell - 16}" class="sub" font-size="13" text-anchor="middle">${esc(label)}</text>
      </g>`;
  });

  return svgWrap({
    width,
    height,
    title: "Tech stack",
    body: tiles,
    theme,
    text: config.stack.map((s) => (iconFor(s) ? iconFor(s).title : s)).join(" "),
  });
}

// ---------- card: stats (half width, log-scale towers) ----------
async function cardStats(theme, data) {
  const width = 630;
  const height = 250;
  const metrics = [
    { label: "Commits", value: data.user.commits },
    { label: "PRs", value: data.user.pullRequests },
    { label: "Issues", value: data.user.issues },
    { label: "Stars", value: data.user.stars },
    { label: "Repos", value: data.user.repos },
  ];
  const maxH = 110;
  const base = 190;
  const barW = 64;
  const gap = (width - 80 - metrics.length * barW) / (metrics.length - 1);
  const maxLog = Math.log10(Math.max(...metrics.map((m) => m.value), 1) + 1) || 1;

  let bars = "";
  metrics.forEach((m, i) => {
    const x = 40 + i * (barW + gap);
    const h = Math.max(6, (Math.log10(m.value + 1) / maxLog) * maxH);
    const y = base - h;
    const blocks = Math.max(1, Math.round(h / 12));
    let stack = "";
    for (let b = 0; b < blocks; b++) {
      stack += `<rect class="drop" style="--i:${i * 2 + b}" x="${x}" y="${base - (b + 1) * 12 + 1}" width="${barW}" height="10" rx="2" fill="${shadeFor(theme, Math.min(6, 2 + b))}"/>`;
    }
    bars += `
      <text x="${x + barW / 2}" y="${y - 10}" class="txt" font-size="20" font-weight="700" text-anchor="middle">${m.value}</text>
      ${stack}
      <text x="${x + barW / 2}" y="${base + 24}" class="sub" font-size="13" text-anchor="middle">${m.label}</text>
    `;
  });

  const sampleTag = data.sample ? `<text x="${width - 20}" y="24" class="sample-tag" text-anchor="end">Sample data</text>` : "";

  return svgWrap({
    width,
    height,
    title: "GitHub stats",
    body: `<text x="40" y="32" class="txt" font-size="18" font-weight="700">Stats</text>${sampleTag}${bars}`,
    theme,
    text: metrics.map((m) => m.label + m.value).join(" "),
  });
}

// ---------- card: languages (half width, 100 squares = 100%) ----------
async function cardLanguages(theme, data) {
  const width = 630;
  const height = 250;
  const gridX = 40, gridY = 40, cell = 16;
  const langs = data.languages;
  let squares = [];
  langs.forEach((l) => {
    const n = Math.round(l.percent);
    for (let k = 0; k < n; k++) squares.push(l.color);
  });
  while (squares.length < 100) squares.push(theme.border);
  squares = squares.slice(0, 100);

  let sq = "";
  squares.forEach((color, i) => {
    const col = i % 10;
    const row = Math.floor(i / 10);
    sq += `<rect class="pop" style="--i:${i}" x="${gridX + col * cell}" y="${gridY + row * cell}" width="${cell - 2}" height="${cell - 2}" rx="2" fill="${color}"/>`;
  });

  let legend = "";
  langs.slice(0, 6).forEach((l, i) => {
    const y = 48 + i * 22;
    legend += `
      <rect x="370" y="${y - 12}" width="12" height="12" rx="3" fill="${l.color}"/>
      <text x="390" y="${y - 2}" class="txt" font-size="13">${esc(l.name)}</text>
      <text x="600" y="${y - 2}" class="sub" font-size="13" text-anchor="end">${l.percent.toFixed(1)}%</text>
    `;
  });

  const sampleTag = data.sample ? `<text x="${width - 20}" y="24" class="sample-tag" text-anchor="end">Sample data</text>` : "";

  return svgWrap({
    width,
    height,
    title: "Most used languages",
    body: `<text x="40" y="32" class="txt" font-size="18" font-weight="700">Languages</text>${sampleTag}${sq}${legend}`,
    theme,
    text: langs.map((l) => l.name + l.percent).join(" "),
  });
}

// ---------- card: streak (full width calendar) ----------
async function cardStreak(theme, data) {
  const width = 1280;
  const height = 296;
  const days = data.calendar;
  const cell = 13;
  const gap = 3;
  const step = cell + gap;
  const cols = Math.ceil(days.length / 7);
  const gx = 40, gy = 100;
  const longestStart = data.streak.longestStart;
  const longestEnd = data.streak.longestEnd;

  let sq = "";
  let months = "";
  let lastMonth = "";
  const MN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  days.forEach((d, i) => {
    const col = Math.floor(i / 7);
    const row = i % 7;
    const x = gx + col * step;
    const y = gy + row * step;
    const level = d.contributionCount === 0 ? 0 : Math.min(6, 1 + Math.floor(Math.log2(d.contributionCount + 1) * 1.6));
    const inStreak = longestStart && d.date >= longestStart && d.date <= longestEnd;
    sq += `<rect class="pop" style="--i:${col % 30}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" fill="${shadeFor(theme, level)}" ${inStreak ? `stroke="${theme.sq[6]}" stroke-width="1.5"` : ""}/>`;
    if (row === 0) {
      const m = MN[Number(d.date.slice(5, 7)) - 1];
      if (m !== lastMonth && col < cols - 2 && !(lastMonth === "" && Number(d.date.slice(8, 10)) > 7)) {
        months += `<text x="${x}" y="${gy - 10}" class="sub" font-size="13">${m}</text>`;
      }
      lastMonth = m;
    }
  });

  const gridRight = gx + cols * step;
  const gridBottom = gy + 7 * step;
  // legend: less -> more
  let legend = `<text x="${gridRight - 7 * 18 - 84}" y="${gridBottom + 28}" class="sub" font-size="13">Less</text>`;
  for (let k = 0; k < 7; k++) {
    legend += `<rect x="${gridRight - 7 * 18 - 40 + k * 18}" y="${gridBottom + 16}" width="14" height="14" rx="3" fill="${shadeFor(theme, k)}"/>`;
  }
  legend += `<text x="${gridRight - 2}" y="${gridBottom + 28}" class="sub" font-size="13" text-anchor="end">More</text>`;

  const px = gridRight + 64;
  const sampleTag = data.sample ? `<text x="${width - 24}" y="30" class="sample-tag" text-anchor="end">Sample data</text>` : "";
  const longestLabel = longestStart ? `Longest · ${longestStart.slice(5).replace("-", "/")} to ${longestEnd.slice(5).replace("-", "/")}` : "Longest streak (days)";

  const stat = (y, value, label) => `
      <text x="${px}" y="${y}" class="txt" font-size="40" font-weight="700">${value}</text>
      <text x="${px}" y="${y + 24}" class="sub" font-size="15">${label}</text>`;

  const body = `
    <text x="${gx}" y="44" class="txt" font-size="24" font-weight="700">Contribution streak</text>
    ${sampleTag}
    ${months}
    ${sq}
    ${legend}
    <line x1="${px - 35}" y1="64" x2="${px - 35}" y2="${height - 36}" stroke="${theme.border}" stroke-width="2"/>
    ${stat(108, data.streak.totalContributions, "Total contributions, all time")}
    ${stat(184, data.streak.currentStreak, "Current streak (days)")}
    ${stat(260, data.streak.longestStreak, longestLabel)}
  `;
  return svgWrap({ width, height, title: "GitHub contribution streak", body, theme, text: "Contribution streak Total contributions, all time Current streak (days) Longest streak to Less More Sample data JanFebMarAprMayJunJulAugSepOctNovDec/" });
}

// ---------- cards: projects ----------
async function cardProjectsHeading(theme) {
  const body = `<text x="40" y="54" class="txt pop" style="--i:0" font-size="26" font-weight="700">Projects</text>
  <text x="40" y="84" class="sub pop" style="--i:1" font-size="15">Things I've built, each card links to the project</text>`;
  return svgWrap({ width: 1280, height: 120, title: "Projects", body, theme, text: "Projects Things I've built" });
}

async function cardProject(theme, p, index) {
  const width = 630;
  const height = 168;
  const tags = p.tags
    .map((t, i) => {
      const w = 14 + t.length * 7.2;
      return { t, w };
    })
    .reduce(
      (acc, { t, w }, i) => {
        const x = acc.x;
        acc.html += `<rect x="${x}" y="126" width="${w}" height="24" rx="12" fill="none" stroke="${theme.border}" stroke-width="1.5"/><text x="${x + w / 2}" y="142" class="sub" font-size="12" text-anchor="middle">${esc(t)}</text>`;
        acc.x += w + 8;
        return acc;
      },
      { x: 40, html: "" },
    ).html;

  const words = p.description.split(" ");
  const lines = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > 60) { lines.push(cur.trim()); cur = w; }
    else cur += " " + w;
  }
  if (cur.trim()) lines.push(cur.trim());
  const descSvg = lines.slice(0, 2).map((l, k) => `<text x="40" y="${70 + k * 20}" class="sub" font-size="14">${esc(l)}</text>`).join("");

  const badge = p.comingSoon ? `<text x="${width - 40}" y="40" class="sub" font-size="12" text-anchor="end" font-style="italic">coming soon</text>` : "";

  const body = `
    <g class="pop" style="--i:${index}">
      <text x="40" y="40" class="txt" font-size="22" font-weight="700">${esc(p.name)}</text>
      ${badge}
      ${descSvg}
      <circle cx="46" cy="106" r="5" fill="${p.languageColor}"/>
      <text x="58" y="111" class="sub" font-size="13">${esc(p.language)}</text>
      ${tags}
    </g>
  `;
  const href = p.comingSoon ? null : p.url || `https://github.com/${p.repo}`;
  return { svg: await svgWrap({ width, height, title: p.name, body, theme, text: p.name + p.description + p.language + p.tags.join(" ") }), href };
}

// ---------- card: achievements ----------
async function cardAchievements(theme) {
  const list = config.achievements || [];
  const perRow = 3;
  const w = 380, h = 90, gap = 20;
  const rows = Math.max(1, Math.ceil(list.length / perRow));
  const width = 1280;
  const height = 76 + rows * (h + gap);
  let tiles = "";
  list.forEach((a, i) => {
    const x = 40 + (i % perRow) * (w + gap);
    const y = 76 + Math.floor(i / perRow) * (h + gap);
    let cup = "";
    for (let k = 0; k < 9; k++) {
      const cx = k % 3, cy = Math.floor(k / 3);
      cup += `<rect x="${x + 24 + cx * 12}" y="${y + 26 + cy * 12}" width="10" height="10" rx="2" fill="${theme.sq[k === 4 ? 6 : 5 - (k % 2)]}"/>`;
    }
    tiles += `<g class="flip" style="--i:${i}">
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="none" stroke="${theme.border}" stroke-width="2"/>
      ${cup}
      <text x="${x + 84}" y="${y + 38}" class="txt" font-size="19" font-weight="700">${esc(a.title)}</text>
      <text x="${x + 84}" y="${y + 64}" class="sub" font-size="15">${esc(a.result)}</text>
    </g>`;
  });
  const body = `<text x="40" y="44" class="txt" font-size="26" font-weight="700">Achievements</text>${tiles}`;
  return svgWrap({ width, height, title: "Achievements", body, theme, text: "Achievements" + list.map((a) => a.title + a.result).join(" ") });
}

// ---------- cards: links ----------
async function cardLink(theme, link) {
  const width = 280;
  const height = 76;
  const icon = iconFor(link.icon);
  const logo = icon
    ? `<g transform="translate(26,22) scale(1.3)"><path d="${icon.path}" fill="${theme.text}"/></g>`
    : `<circle cx="45" cy="45" r="16" fill="none" stroke="${theme.text}" stroke-width="2"/>`;
  const body = `
    <g class="pop" style="--i:0">
      ${logo}
      <text x="72" y="45" class="txt" font-size="18" font-weight="700">${esc(link.label)}</text>
    </g>
  `;
  return { svg: await svgWrap({ width, height, title: link.label, body, theme, text: link.label }), href: link.url };
}

// ---------- card: footer ----------
async function cardFooter(theme) {
  const width = 1280;
  const height = 140;
  const n = 48;
  const gx = 40, gy = 70, cell = 22, gap = 2;
  let sq = "";
  for (let i = 0; i < n; i++) {
    sq += `<rect class="drop" style="--i:${i}" x="${gx + i * (cell + gap)}" y="${gy}" width="${cell}" height="${cell}" rx="3" fill="${shadeFor(theme, (i % 7))}"/>`;
  }
  const body = `
    <text x="${gx}" y="40" class="txt" font-size="18" font-weight="700">$ git push origin main</text>
    ${sq}
    <text x="${gx}" y="${gy + cell + 36}" class="txt done-text" font-size="16" font-weight="700" fill="${theme.sq[6]}">Everything up-to-date</text>
  `;
  return svgWrap({ width, height, title: "git push origin main — everything up to date", body, theme, text: "git push origin main Everything up-to-date" });
}

// ---------- write + readme ----------
async function writeCard(name, theme, svg) {
  await mkdir(CARDS_DIR, { recursive: true });
  await writeFile(join(CARDS_DIR, `${name}-${theme === THEME.dark ? "dark" : "light"}.svg`), svg);
}

function pictureTag(name, alt, widthAttr) {
  return `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./profile/cards/${name}-dark.svg">
  <img src="./profile/cards/${name}-light.svg" alt="${esc(alt)}"${widthAttr ? ` width="${widthAttr}"` : ""}>
</picture>`;
}

async function main() {
  const data = await loadData();

  console.log("[render] generating cards...");

  // header
  await writeCard("header", THEME.light, await cardHeader(THEME.light));
  await writeCard("header", THEME.dark, await cardHeader(THEME.dark));

  // about
  await writeCard("about", THEME.light, await cardAbout(THEME.light));
  await writeCard("about", THEME.dark, await cardAbout(THEME.dark));

  // stack
  await writeCard("stack", THEME.light, await cardStack(THEME.light));
  await writeCard("stack", THEME.dark, await cardStack(THEME.dark));

  // stats
  await writeCard("stats", THEME.light, await cardStats(THEME.light, data));
  await writeCard("stats", THEME.dark, await cardStats(THEME.dark, data));

  // languages
  await writeCard("languages", THEME.light, await cardLanguages(THEME.light, data));
  await writeCard("languages", THEME.dark, await cardLanguages(THEME.dark, data));

  // streak
  await writeCard("streak", THEME.light, await cardStreak(THEME.light, data));
  await writeCard("streak", THEME.dark, await cardStreak(THEME.dark, data));

  // projects
  await writeCard("projects-heading", THEME.light, await cardProjectsHeading(THEME.light));
  await writeCard("projects-heading", THEME.dark, await cardProjectsHeading(THEME.dark));

  const projectHrefs = [];
  for (let i = 0; i < config.projects.length; i++) {
    const p = config.projects[i];
    const lightRes = await cardProject(THEME.light, p, i);
    const darkRes = await cardProject(THEME.dark, p, i);
    await writeCard(`project-${i + 1}`, THEME.light, lightRes.svg);
    await writeCard(`project-${i + 1}`, THEME.dark, darkRes.svg);
    projectHrefs.push(lightRes.href);
  }

  // achievements
  await writeCard("achievements", THEME.light, await cardAchievements(THEME.light));
  await writeCard("achievements", THEME.dark, await cardAchievements(THEME.dark));

  // links
  const linkHrefs = [];
  for (let i = 0; i < config.links.length; i++) {
    const l = config.links[i];
    const lightRes = await cardLink(THEME.light, l);
    const darkRes = await cardLink(THEME.dark, l);
    await writeCard(`link-${i + 1}`, THEME.light, lightRes.svg);
    await writeCard(`link-${i + 1}`, THEME.dark, darkRes.svg);
    linkHrefs.push(lightRes.href);
  }

  // footer
  await writeCard("footer", THEME.light, await cardFooter(THEME.light));
  await writeCard("footer", THEME.dark, await cardFooter(THEME.dark));

  // ---------- README ----------
  const projectRows = [];
  for (let i = 0; i < config.projects.length / 2; i++) {
    const a = i * 2, b = i * 2 + 1;
    const aTag = projectHrefs[a]
      ? `<a href="${projectHrefs[a]}">${pictureTag(`project-${a + 1}`, config.projects[a].name, "49.5%")}</a>`
      : pictureTag(`project-${a + 1}`, config.projects[a].name, "49.5%");
    const bTag = config.projects[b]
      ? projectHrefs[b]
        ? `<a href="${projectHrefs[b]}">${pictureTag(`project-${b + 1}`, config.projects[b].name, "49.5%")}</a>`
        : pictureTag(`project-${b + 1}`, config.projects[b].name, "49.5%")
      : "";
    projectRows.push(`${aTag}${bTag}`);
  }

  const linkTags = config.links
    .map((l, i) => `<a href="${l.url}">${pictureTag(`link-${i + 1}`, l.label, "24%")}</a>`)
    .join("");

  const readme = `<div align="center">

${pictureTag("header", `${config.headerName} — ${config.role}`)}

${pictureTag("about", "About me, as a git log")}

${pictureTag("stack", "Tech stack")}

${pictureTag("stats", "GitHub stats", "49.5%")}${pictureTag("languages", "Most used languages", "49.5%")}

${pictureTag("streak", "Contribution streak")}

${pictureTag("projects-heading", "Projects")}

${projectRows.join("\n\n")}

${pictureTag("achievements", "Achievements")}

${linkTags}

${pictureTag("footer", "git push origin main — everything up to date")}

</div>
`;

  await writeFile(join(ROOT, "README.md"), readme);
  console.log("[render] done — README.md + profile/cards/*.svg written.");
}

main().catch((err) => {
  console.error("[render] failed:", err);
  process.exit(1);
});
