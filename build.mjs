#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync, existsSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const DIST = join(ROOT, 'dist')
const DARK_SLUGS = new Set(['linear', 'modal', 'zed', 'paco', 'teenage-engineering'])
const CF_WEB_ANALYTICS_TOKEN = (process.env.CF_WEB_ANALYTICS_TOKEN || '').replace(/[^a-z0-9]/gi, '')
const CF_BEACON_TAG = CF_WEB_ANALYTICS_TOKEN
  ? `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='${JSON.stringify({ token: CF_WEB_ANALYTICS_TOKEN })}'></script>`
  : ''

function shortHash(buf) {
  return createHash('sha256').update(buf).digest('hex').slice(0, 8)
}

function webpSize(buf) {
  if (buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    return { w: 960, h: 600 }
  }
  const chunk = buf.toString('ascii', 12, 16)
  if (chunk === 'VP8X' && buf.length >= 30) {
    const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16))
    const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16))
    return { w, h }
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    const w = buf.readUInt16LE(26) & 0x3fff
    const h = buf.readUInt16LE(28) & 0x3fff
    return { w, h }
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const bits = buf.readUInt32LE(21)
    const w = (bits & 0x3fff) + 1
    const h = ((bits >> 14) & 0x3fff) + 1
    return { w, h }
  }
  return { w: 960, h: 600 }
}

function makeAsyncGoogleFonts(html) {
  return html.replace(
    /<link\s+rel="stylesheet"\s+href="(https:\/\/fonts\.googleapis\.com\/css2[^"]+)"\s*\/?>/gi,
    (_m, href) =>
      `<link rel="preload" as="style" href="${href}"><link rel="stylesheet" href="${href}" media="print" onload="this.media='all'"><noscript><link rel="stylesheet" href="${href}"></noscript>`
  )
}

const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8'))

function parseCanvas(slug, item, idx, stripSource) {
  let html = readFileSync(join(ROOT, slug, 'index.html'), 'utf8')
  if (stripSource) {
    html = html.replace(/<template\b[^>]*\bid="source"[^>]*>[\s\S]*?<\/template>\s*/gi, '')
    html = html.replace(/\s*\(source\.[^)]+\)/gi, '')
    html = html.replace(/^\s*source\.\S+\s+is the reference[^\n]*\n?/gim, '')
  }

  const headerM = html.match(/<!--\s*(TASTE[\s\S]*?)-->/)
  const header = headerM ? headerM[1] : ''
  const field = (name) => {
    const m = header.match(new RegExp(`^${name}:\\s*(.+)$`, 'm'))
    return m ? m[1].trim() : ''
  }

  const rulesBlockM = header.match(/Rules:\s*([\s\S]*?)(?:\n(?:Swaps|Avoid):|$)/)
  const rules = rulesBlockM
    ? rulesBlockM[1]
        .split('\n')
        .filter((l) => /^\s*-\s+/.test(l))
        .map((l) => l.replace(/^\s*-\s+/, '').trim())
    : []

  const headM = html.match(/<head>([\s\S]*?)<\/head>/)
  const head = headM ? headM[1] : ''
  const styles = [...head.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')
  const tokens = []
  for (const vm of styles.matchAll(/(--(?!canvas)[\w-]+)\s*:\s*([^;]+);/g)) {
    tokens.push({ name: vm[1].trim(), value: vm[2].trim() })
  }
  const varMap = Object.fromEntries(tokens.map((t) => [t.name, t.value]))

  const pieces = []
  for (const tm of html.matchAll(/<template\b([^>]*)>/g)) {
    const attrs = tm[1]
    const idM = attrs.match(/\bid="([^"]+)"/)
    const nameM = attrs.match(/\bdata-name="([^"]+)"/)
    const wM = attrs.match(/\bdata-w="([^"]+)"/)
    const hM = attrs.match(/\bdata-h="([^"]+)"/)
    if (!idM || !nameM) continue
    const rawName = nameM[1]
    const parts = rawName.split('·')
    const kind = parts[0].trim()
    const subtitle = parts.slice(1).join('·').trim()
    pieces.push({
      id: idM[1],
      name: rawName,
      kind,
      subtitle,
      w: wM && /^\d+$/.test(wM[1]) ? Number(wM[1]) : 640,
      h: hM && /^\d+$/.test(hM[1]) ? Number(hM[1]) : null,
    })
  }

  const hexes = item.palette_hexes || []
  const ground = varMap['--taste-ground'] || hexes[0] || '#ffffff'
  const ink = varMap['--taste-ink'] || (DARK_SLUGS.has(slug) ? '#ededed' : '#111111')
  const accent = varMap['--taste-accent'] || hexes[hexes.length - 1] || ink

  const thumbBuf = readFileSync(join(ROOT, '_thumbs', `${slug}.webp`))
  const thumbDim = webpSize(thumbBuf)
  const thumbV = shortHash(thumbBuf)

  return {
    cleanedHtml: html,
    meta: {
      index: String(idx + 1).padStart(2, '0'),
      slug,
      thumb_v: thumbV,
      thumb_w: thumbDim.w,
      thumb_h: thumbDim.h,
      name: item.name,
      bucket: item.bucket,
      polarity: DARK_SLUGS.has(slug) ? 'dark' : 'light',
      source_url: item.source_url,
      feels: field('Feels') || item.feels || '',
      rules,
      swaps: field('Swaps') || item.swaps || 'none',
      avoid: field('Avoid') || '',
      fonts: item.fonts || '',
      palette_hexes: hexes,
      ground,
      ink,
      accent,
      tokens,
      pieces,
      piece_count: pieces.length,
    },
  }
}

function renderIndexHtml(catalog, isPublicDist) {
  const safeJson = JSON.stringify(catalog).replace(/<\/script>/gi, '<\\/script>')
  const subtitleCopy = isPublicDist
    ? 'An interactive index exploring 15 extracted design systems built from live DOM, CSS, and industrial hardware measurements. Inspect individual HTML/CSS specimens, copy :root tokens and measured rules, or compare systems side by side.'
    : 'An interactive local index exploring 15 extracted design systems (including source comparison references). Inspect every live HTML/CSS specimen, copy :root tokens and measured rules, or compare systems side by side.'

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Taste Index · 15 Extracted Design Systems</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23151513'/%3E%3Crect x='7' y='7' width='8' height='8' rx='1.5' fill='%23faf9f5'/%3E%3Crect x='17' y='7' width='8' height='8' rx='1.5' fill='%23d97757'/%3E%3Crect x='7' y='17' width='8' height='8' rx='1.5' fill='%235e6ad2'/%3E%3Crect x='17' y='17' width='8' height='8' rx='1.5' fill='%237fee64'/%3E%3C/svg%3E">
<meta name="description" content="Interactive index exploring 15 extracted brand design systems with live HTML/CSS specimens, measured rules, :root tokens, and side-by-side comparison.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preload" as="style" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600&display=swap">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600&display=swap" media="print" onload="this.media='all'">
<noscript><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600&display=swap"></noscript>
<style>
  :root {
    --bg: #f6f5f2;
    --bg-elev: #ffffff;
    --bg-subtle: #efede7;
    --bg-hover: #eae7df;
    --ink: #151513;
    --ink-soft: #595750;
    --ink-muted: #8a877e;
    --line: rgba(21, 21, 19, 0.10);
    --line-strong: rgba(21, 21, 19, 0.22);
    --badge-bg: rgba(21, 21, 19, 0.06);
    --backdrop: rgba(246, 245, 242, 0.96);
    --shadow-lg: 0 24px 60px rgba(15, 15, 13, 0.14);
    --serif: "Instrument Serif", Georgia, serif;
    --sans: "Inter", -apple-system, BlinkMacSystemFont, sans-serif;
    --mono: "IBM Plex Mono", ui-monospace, monospace;
    --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  [data-theme="dark"] {
    --bg: #0f0f0e;
    --bg-elev: #161615;
    --bg-subtle: #1d1d1b;
    --bg-hover: #232320;
    --ink: #ededeb;
    --ink-soft: #a4a29b;
    --ink-muted: #706e68;
    --line: rgba(255, 255, 255, 0.09);
    --line-strong: rgba(255, 255, 255, 0.20);
    --badge-bg: rgba(255, 255, 255, 0.07);
    --backdrop: rgba(15, 15, 14, 0.96);
    --shadow-lg: 0 24px 60px rgba(0, 0, 0, 0.55);
  }

  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    background: var(--bg);
    color: var(--ink);
    font: 400 13.5px/1.5 var(--sans);
    -webkit-font-smoothing: antialiased;
    min-height: 100%;
  }

  /* Top navigation bar */
  .topbar {
    position: sticky;
    top: 0;
    z-index: 30;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 0 28px;
    height: 54px;
    background: var(--backdrop);
    border-bottom: 1px solid var(--line);
    contain: layout style;
  }
  .brand-mark {
    display: flex;
    align-items: baseline;
    gap: 10px;
    text-decoration: none;
    color: var(--ink);
    white-space: nowrap;
  }
  .brand-mark .word {
    font: 400 22px/1 var(--serif);
    letter-spacing: -0.01em;
  }
  .brand-mark .count {
    font: 400 11px/1 var(--mono);
    color: var(--ink-muted);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .segmented {
    display: inline-flex;
    align-items: center;
    background: var(--bg-subtle);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 2px;
    gap: 2px;
  }
  .seg-btn {
    appearance: none;
    border: 0;
    background: transparent;
    color: var(--ink-soft);
    font: 500 12px/1 var(--sans);
    padding: 6px 12px;
    border-radius: 6px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
    transition: background-color 140ms var(--ease), color 140ms var(--ease);
  }
  .seg-btn:hover { color: var(--ink); }
  .seg-btn.active {
    background: var(--bg-elev);
    color: var(--ink);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
  }
  .kbd {
    font: 400 10px/1 var(--mono);
    color: var(--ink-muted);
    background: var(--badge-bg);
    padding: 2px 4px;
    border-radius: 3px;
  }

  .top-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .search-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }
  .search {
    width: 220px;
    height: 32px;
    padding: 0 28px 0 12px;
    border-radius: 7px;
    border: 1px solid var(--line);
    background: var(--bg-elev);
    color: var(--ink);
    font: 400 12.5px/1 var(--sans);
    transition: border-color 140ms var(--ease), width 180ms var(--ease);
  }
  .search:focus { width: 260px; border-color: var(--line-strong); outline: none; }
  .search::placeholder { color: var(--ink-muted); }
  .search-hint {
    position: absolute;
    right: 8px;
    pointer-events: none;
  }
  .icon-btn {
    appearance: none;
    width: 32px;
    height: 32px;
    border-radius: 7px;
    border: 1px solid var(--line);
    background: var(--bg-elev);
    color: var(--ink-soft);
    cursor: pointer;
    display: grid;
    place-items: center;
    font-size: 14px;
    transition: border-color 140ms var(--ease), color 140ms var(--ease);
  }
  .icon-btn:hover { border-color: var(--line-strong); color: var(--ink); }

  button:focus-visible, a:focus-visible, select:focus-visible, input:focus-visible {
    outline: 2px solid var(--ink);
    outline-offset: 2px;
  }

  /* Page container */
  .shell {
    max-width: 1480px;
    margin: 0 auto;
    padding: 36px 28px 96px;
    transition: padding-right 240ms var(--ease);
  }

  .hero {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: end;
    gap: 24px;
    padding-bottom: 24px;
    border-bottom: 1px solid var(--line);
  }
  .hero-kicker {
    font: 500 11px/1 var(--mono);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink-muted);
    margin-bottom: 10px;
  }
  .hero h1 {
    margin: 0;
    font: 400 50px/0.98 var(--serif);
    letter-spacing: -0.02em;
  }
  .hero p {
    margin: 12px 0 0;
    max-width: 66ch;
    color: var(--ink-soft);
    font-size: 13.5px;
    line-height: 1.55;
  }
  .hero-metrics {
    display: flex;
    gap: 26px;
  }
  .metric {
    text-align: right;
  }
  .metric strong {
    display: block;
    font: 500 24px/1.1 var(--sans);
    letter-spacing: -0.025em;
    font-variant-numeric: tabular-nums;
  }
  .metric span {
    font: 400 11px/1 var(--mono);
    color: var(--ink-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  /* Filter strip */
  .filterbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 16px 0 22px;
  }
  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .pill {
    appearance: none;
    border: 1px solid var(--line);
    background: var(--bg-elev);
    color: var(--ink-soft);
    font: 500 12px/1 var(--sans);
    padding: 7px 12px;
    border-radius: 999px;
    cursor: pointer;
    transition: background-color 140ms var(--ease), color 140ms var(--ease), border-color 140ms var(--ease);
  }
  .pill:hover { border-color: var(--line-strong); color: var(--ink); }
  .pill.active { background: var(--ink); border-color: var(--ink); color: var(--bg); }

  /* VIEW 1: INDEX TABLE */
  .index-table {
    width: 100%;
    border-collapse: collapse;
    border-top: 1px solid var(--line);
  }
  .index-table th {
    text-align: left;
    font: 500 10.5px/1 var(--mono);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--ink-muted);
    padding: 12px 12px;
    border-bottom: 1px solid var(--line);
    white-space: nowrap;
  }
  .index-row {
    border-bottom: 1px solid var(--line);
    cursor: pointer;
    transition: background-color 120ms var(--ease);
  }
  .index-row:hover { background: var(--bg-subtle); }
  .index-row.selected { background: var(--bg-hover); }
  .index-row td {
    padding: 14px 12px;
    vertical-align: middle;
  }
  .col-idx {
    font: 400 12px/1 var(--mono);
    color: var(--ink-muted);
    width: 44px;
    font-variant-numeric: tabular-nums;
  }
  .col-thumb {
    width: 104px;
  }
  .mini-thumb {
    width: 92px;
    height: 58px;
    border-radius: 5px;
    overflow: hidden;
    border: 1px solid var(--line);
    background: var(--bg-subtle);
  }
  .mini-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
    display: block;
  }
  .brand-cell-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font: 600 14.5px/1.25 var(--sans);
    letter-spacing: -0.015em;
  }
  .pol-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    display: inline-block;
    border: 1px solid var(--line-strong);
    flex: none;
  }
  .pol-dot.dark { background: #151513; border-color: rgba(255,255,255,0.35); }
  .pol-dot.light { background: #faf9f5; border-color: rgba(0,0,0,0.28); }
  .brand-cell-feels {
    margin-top: 3px;
    color: var(--ink-soft);
    font-size: 12.5px;
    line-height: 1.45;
    max-width: 46ch;
  }
  .palette-col { width: 210px; }
  .swatch-bar {
    display: flex;
    height: 16px;
    border-radius: 4px;
    overflow: hidden;
    border: 1px solid var(--line);
    margin-bottom: 6px;
  }
  .swatch-bar span { flex: 1; }
  .hex-mini {
    font: 400 10.5px/1.2 var(--mono);
    color: var(--ink-muted);
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .fonts-col {
    max-width: 220px;
    font: 400 11.5px/1.45 var(--mono);
    color: var(--ink-soft);
  }
  .bucket-col {
    width: 165px;
  }
  .bucket-chip {
    display: inline-block;
    font: 400 11px/1.2 var(--mono);
    color: var(--ink-soft);
    background: var(--badge-bg);
    padding: 4px 8px;
    border-radius: 4px;
    margin-bottom: 5px;
  }
  .piece-count {
    display: block;
    font: 400 11px/1 var(--mono);
    color: var(--ink-muted);
  }
  .actions-col {
    width: 168px;
    text-align: right;
    white-space: nowrap;
  }
  .row-btn {
    appearance: none;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 6px 10px;
    border-radius: 6px;
    border: 1px solid var(--line);
    background: var(--bg-elev);
    color: var(--ink);
    font: 500 11.5px/1 var(--sans);
    text-decoration: none;
    cursor: pointer;
    margin-left: 5px;
    transition: background-color 120ms var(--ease), border-color 120ms var(--ease);
  }
  .row-btn:hover { border-color: var(--line-strong); background: var(--bg-hover); }
  .row-btn.primary { background: var(--ink); border-color: var(--ink); color: var(--bg); }
  .row-btn.primary:hover { opacity: 0.88; }

  /* VIEW 2: GALLERY GRID */
  .gallery-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 20px;
  }
  .g-card {
    background: var(--bg-elev);
    border: 1px solid var(--line);
    border-radius: 10px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    content-visibility: auto;
    contain-intrinsic-size: auto 390px;
    transition: border-color 160ms var(--ease), transform 160ms var(--ease), box-shadow 160ms var(--ease);
  }
  .g-card:hover {
    border-color: var(--line-strong);
    transform: translateY(-2px);
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.07);
  }
  .g-thumb {
    aspect-ratio: 16 / 10;
    overflow: hidden;
    background: var(--bg-subtle);
    border-bottom: 1px solid var(--line);
    cursor: pointer;
  }
  .g-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
    display: block;
    transition: transform 280ms var(--ease);
  }
  .g-card:hover .g-thumb img { transform: scale(1.02); }
  .g-strip { display: flex; height: 7px; border-bottom: 1px solid var(--line); }
  .g-strip span { flex: 1; }
  .g-body { padding: 15px 17px 17px; display: flex; flex-direction: column; flex: 1; gap: 9px; }
  .g-top { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
  .g-name { margin: 0; font: 600 15.5px/1.2 var(--sans); letter-spacing: -0.015em; cursor: pointer; }
  .g-meta { font: 400 11px/1 var(--mono); color: var(--ink-muted); white-space: nowrap; }
  .g-feels { margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--ink-soft); }
  .g-fonts { margin-top: auto; padding-top: 9px; border-top: 1px solid var(--line); font: 400 11px/1.4 var(--mono); color: var(--ink-muted); }
  .g-actions { display: flex; gap: 7px; margin-top: 4px; }
  .g-actions .row-btn { flex: 1; justify-content: center; margin-left: 0; padding: 8px 10px; }

  /* VIEW 3: COMPARE MATRIX */
  .compare-presets {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 18px;
  }
  .compare-presets-label {
    font: 500 11px/1 var(--mono);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--ink-muted);
    margin-right: 4px;
  }
  .compare-controls {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 16px;
    padding: 14px 18px;
    background: var(--bg-elev);
    border: 1px solid var(--line);
    border-radius: 10px;
    margin-bottom: 20px;
  }
  .select-group {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .select-group label {
    font: 500 11px/1 var(--mono);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--ink-muted);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .select-wrap {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
  }
  .brand-select {
    appearance: none;
    -webkit-appearance: none;
    width: 100%;
    height: 32px;
    padding: 0 30px 0 11px;
    border-radius: 7px;
    border: 1px solid var(--line);
    background: var(--bg);
    color: var(--ink);
    font: 500 12.5px/30px var(--sans);
    cursor: pointer;
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
    transition: border-color 140ms var(--ease), background-color 140ms var(--ease);
  }
  .brand-select:hover {
    border-color: var(--line-strong);
    background: var(--bg-hover);
  }
  .select-chevron {
    position: absolute;
    right: 10px;
    width: 12px;
    height: 12px;
    color: var(--ink-muted);
    pointer-events: none;
    transition: color 140ms var(--ease);
  }
  .select-wrap:hover .select-chevron {
    color: var(--ink);
  }
  .compare-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
  }
  .compare-pane {
    background: var(--bg-elev);
    border: 1px solid var(--line);
    border-radius: 10px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .compare-pane-head {
    padding: 14px 18px;
    border-bottom: 1px solid var(--line);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  .compare-pane-head h3 {
    margin: 0;
    font: 600 15px/1.2 var(--sans);
  }
  .compare-stage {
    background: var(--bg-subtle);
    padding: 20px;
    min-height: 420px;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    overflow: auto;
    border-bottom: 1px solid var(--line);
  }
  .compare-specs {
    padding: 18px;
    display: grid;
    gap: 14px;
  }

  /* LIVE WORKBENCH DRAWER */
  .drawer-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.28);
    z-index: 40;
    opacity: 0;
    pointer-events: none;
    will-change: opacity;
    transition: opacity 200ms var(--ease);
  }
  .drawer-backdrop.open { opacity: 1; pointer-events: auto; }

  .drawer {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(860px, 94vw);
    background: var(--bg);
    border-left: 1px solid var(--line-strong);
    box-shadow: var(--shadow-lg);
    z-index: 50;
    display: flex;
    flex-direction: column;
    will-change: transform;
    transform: translateX(100%);
    transition: transform 240ms var(--ease);
  }
  .drawer.open { transform: translateX(0); }

  .drawer-head {
    padding: 16px 22px;
    border-bottom: 1px solid var(--line);
    background: var(--bg-elev);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
  }
  .drawer-title-wrap {
    min-width: 0;
  }
  .drawer-eyebrow {
    font: 400 11px/1 var(--mono);
    color: var(--ink-muted);
    margin-bottom: 4px;
  }
  .drawer-title {
    margin: 0;
    font: 600 18px/1.2 var(--sans);
    letter-spacing: -0.02em;
  }
  .drawer-head-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
  }

  .piece-tabs {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 10px 22px;
    overflow-x: auto;
    border-bottom: 1px solid var(--line);
    background: var(--bg-elev);
  }
  .piece-tab {
    appearance: none;
    border: 1px solid var(--line);
    background: transparent;
    color: var(--ink-soft);
    font: 500 11.5px/1 var(--mono);
    padding: 6px 10px;
    border-radius: 6px;
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 120ms var(--ease), color 120ms var(--ease), border-color 120ms var(--ease);
  }
  .piece-tab:hover { color: var(--ink); border-color: var(--line-strong); }
  .piece-tab.active { background: var(--ink); border-color: var(--ink); color: var(--bg); }

  .drawer-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 22px;
    display: block;
  }
  .drawer-body > * + * {
    margin-top: 20px;
  }

  .stage-shell {
    background: var(--bg-subtle);
    border: 1px solid var(--line);
    border-radius: 10px;
    overflow: hidden;
  }
  .stage-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 9px 14px;
    border-bottom: 1px solid var(--line);
    background: var(--bg-elev);
    font: 400 11.5px/1 var(--mono);
    color: var(--ink-soft);
  }
  .stage-viewport {
    padding: 20px;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    overflow: auto;
    min-height: 280px;
    background-image: radial-gradient(var(--line) 1px, transparent 1px);
    background-size: 16px 16px;
  }
  .iframe-scaler {
    position: relative;
    overflow: hidden;
    border-radius: 4px;
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.12);
    background: transparent;
  }
  .solo-frame {
    border: 0;
    display: block;
    transform-origin: 0 0;
    background: transparent;
  }

  .spec-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
  }
  .spec-card {
    background: var(--bg-elev);
    border: 1px solid var(--line);
    border-radius: 9px;
    padding: 16px 18px;
  }
  .spec-card.full { grid-column: 1 / -1; }
  .spec-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    margin: 0 0 11px;
    font: 500 11px/1.3 var(--mono);
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--ink-muted);
  }
  .rules-list {
    margin: 0;
    padding-left: 16px;
    display: grid;
    gap: 7px;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--ink);
  }
  .avoid-text, .swaps-text {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-soft);
  }
  .token-list {
    display: grid;
    gap: 6px;
    font: 400 11.5px/1.4 var(--mono);
  }
  .token-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 5px 8px;
    border-radius: 5px;
    background: var(--bg);
    border: 1px solid var(--line);
  }
  .token-name { color: var(--ink); white-space: nowrap; flex: none; }
  .token-val {
    color: var(--ink-soft);
    display: inline-flex;
    align-items: center;
    gap: 6px;
    text-align: right;
    overflow-wrap: anywhere;
  }
  .token-dot {
    width: 10px;
    height: 10px;
    border-radius: 2px;
    border: 1px solid var(--line-strong);
    flex: none;
  }

  .prompt-box {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 11px 14px;
    border-radius: 8px;
    background: var(--bg);
    border: 1px solid var(--line);
    font: 400 12px/1.4 var(--mono);
    color: var(--ink);
  }
  .prompt-box code {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .empty {
    text-align: center;
    padding: 72px 20px;
    color: var(--ink-muted);
    font: 400 13px/1.5 var(--mono);
  }

  @media (max-width: 1080px) {
    .gallery-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .compare-grid, .spec-grid { grid-template-columns: 1fr; }
    .compare-controls { grid-template-columns: 1fr; }
    .palette-col, .fonts-col { display: none; }
  }
  @media (max-width: 720px) {
    .topbar { padding: 0 14px; }
    .shell { padding: 24px 14px 72px; }
    .hero { grid-template-columns: 1fr; }
    .hero h1 { font-size: 38px; }
    .hero-metrics { justify-content: flex-start; }
    .metric { text-align: left; }
    .gallery-grid { grid-template-columns: 1fr; }
    .search { width: 130px; }
    .col-thumb, .bucket-col { display: none; }
  }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { transition: none !important; }
  }
</style>
</head>
<body>

<header class="topbar">
  <a class="brand-mark" href="#index" id="home-link">
    <span class="word">Taste Index</span>
    <span class="count" id="top-count">15 systems</span>
  </a>

  <nav class="segmented" aria-label="Explorer view">
    <button class="seg-btn active" data-view="index" type="button">Index <span class="kbd">1</span></button>
    <button class="seg-btn" data-view="gallery" type="button">Gallery <span class="kbd">2</span></button>
    <button class="seg-btn" data-view="compare" type="button">Compare <span class="kbd">3</span></button>
  </nav>

  <div class="top-right">
    <div class="search-wrap">
      <input class="search" id="search" type="search" placeholder="Search brand, font, hex, rule...">
      <span class="kbd search-hint">/</span>
    </div>
    <button class="icon-btn" id="theme-toggle" type="button" title="Toggle light/dark chrome" aria-label="Toggle theme">◐</button>
  </div>
</header>

<div class="shell">
  <section class="hero">
    <div>
      <div class="hero-kicker">Measured Visual Reference Index · 2026</div>
      <h1>Fifteen Design Tastes</h1>
      <p>${subtitleCopy}</p>
    </div>
    <div class="hero-metrics">
      <div class="metric"><strong id="m-brands">15</strong><span>Systems</span></div>
      <div class="metric"><strong id="m-pieces">0</strong><span>Live Pieces</span></div>
      <div class="metric"><strong>4</strong><span>Domains</span></div>
    </div>
  </section>

  <div class="filterbar" id="filterbar">
    <div class="pills" id="bucket-pills"></div>
    <div class="pills" id="polarity-pills">
      <button class="pill active" data-polarity="all" type="button">All</button>
      <button class="pill" data-polarity="light" type="button">Light</button>
      <button class="pill" data-polarity="dark" type="button">Dark</button>
    </div>
  </div>

  <main id="stage"></main>
</div>

<div class="drawer-backdrop" id="drawer-backdrop"></div>
<aside class="drawer" id="drawer" aria-label="Brand specimen inspector">
  <div class="drawer-head">
    <div class="drawer-title-wrap">
      <div class="drawer-eyebrow" id="drawer-eyebrow">01 · Research Labs</div>
      <h2 class="drawer-title" id="drawer-title">Brand</h2>
    </div>
    <div class="drawer-head-actions">
      <button class="row-btn" id="drawer-prev" type="button" title="Previous (k)">↑</button>
      <button class="row-btn" id="drawer-next" type="button" title="Next (j)">↓</button>
      <button class="row-btn" id="drawer-compare" type="button">Compare ⇄</button>
      <a class="row-btn primary" id="drawer-canvas-link" href="#" target="_blank" rel="noopener">Full Canvas ↗</a>
      <button class="row-btn" id="drawer-close" type="button" title="Close (Esc)">✕</button>
    </div>
  </div>
  <div class="piece-tabs" id="drawer-piece-tabs"></div>
  <div class="drawer-body" id="drawer-body"></div>
</aside>

<script>
const CATALOG = ${safeJson};
const PROMPT_PREFIX = ${JSON.stringify('taste/')};
const IS_PUBLIC = ${isPublicDist ? 'true' : 'false'};
const TRACK_EVENTS = IS_PUBLIC;
function canvasUrl(slug, pieceId) {
  const base = IS_PUBLIC ? (slug + "/") : (slug + "/index.html");
  return pieceId ? (base + "?solo=" + encodeURIComponent(pieceId)) : base;
}
function thumbUrl(b) {
  return "_thumbs/" + b.slug + ".webp" + (IS_PUBLIC && b.thumb_v ? ("?v=" + b.thumb_v) : "");
}
const prefetchedSlugs = new Set();
function prefetchCanvas(slug) {
  if (!IS_PUBLIC || !slug || prefetchedSlugs.has(slug)) return;
  prefetchedSlugs.add(slug);
  const link = document.createElement("link");
  link.rel = "prefetch";
  link.as = "document";
  link.href = canvasUrl(slug, "signature");
  document.head.appendChild(link);
}
function trackEvent(event, slug) {
  if (!TRACK_EVENTS) return;
  if (!/^https?:$/.test(location.protocol) || location.hostname === "127.0.0.1" || location.hostname === "localhost") return;
  try {
    const u = "/_ping?e=" + encodeURIComponent(event) + (slug ? "&s=" + encodeURIComponent(slug) : "");
    if (navigator.sendBeacon) navigator.sendBeacon(u);
    else fetch(u, { method: "POST", keepalive: true }).catch(() => {});
  } catch {}
}
const BUCKETS = [
  "Research Labs & Scientific Editorial",
  "Precision Hardware & Industrial Design",
  "High-Craft Dev Tools & Systems Infra",
  "Warm Editorial & Non-Tech Contrast"
];
const SHORT_BUCKET = {
  "Research Labs & Scientific Editorial": "Research Labs",
  "Precision Hardware & Industrial Design": "Industrial Hardware",
  "High-Craft Dev Tools & Systems Infra": "Dev Tools & Infra",
  "Warm Editorial & Non-Tech Contrast": "Warm Editorial"
};
const PRESETS = [
  ["anthropic-research", "transformer-circuits", "Anthropic vs Circuits"],
  ["braun-dieter-rams", "teenage-engineering", "Braun SK 4 vs TE"],
  ["linear", "modal", "Linear vs Modal"],
  ["stripe-press", "wealthsimple", "Stripe Press vs Wealthsimple"],
  ["rauno", "paco", "Rauno vs Paco"],
  ["zed", "nothing", "Zed vs Nothing"]
];

const totalPieces = CATALOG.reduce((s, b) => s + b.piece_count, 0);
document.getElementById("m-brands").textContent = CATALOG.length;
document.getElementById("m-pieces").textContent = totalPieces;
document.getElementById("top-count").textContent = CATALOG.length + " systems · " + totalPieces + " pieces";

const state = {
  view: "index",
  bucket: "all",
  polarity: "all",
  query: "",
  selectedSlug: null,
  selectedPieceId: null,
  compareA: "anthropic-research",
  compareB: "linear",
  compareLens: "signature"
};

// Theme toggle
const savedTheme = (() => { try { return localStorage.getItem("taste-index:theme"); } catch { return null; } })();
if (savedTheme) document.documentElement.dataset.theme = savedTheme;
document.getElementById("theme-toggle").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("taste-index:theme", next); } catch {}
});

function copyText(text, btn, doneLabel = "Copied!") {
  const orig = btn.textContent;
  navigator.clipboard?.writeText(text).then(() => {
    btn.textContent = doneLabel;
    setTimeout(() => (btn.textContent = orig), 1400);
  }).catch(() => {});
}

function getFiltered() {
  return CATALOG.filter((b) => {
    if (state.bucket !== "all" && b.bucket !== state.bucket) return false;
    if (state.polarity !== "all" && b.polarity !== state.polarity) return false;
    if (state.query) {
      const hay = [
        b.index, b.name, b.slug, b.bucket, b.feels, b.fonts, b.swaps, b.avoid,
        ...(b.rules || []), ...(b.palette_hexes || [])
      ].join(" ").toLowerCase();
      if (!hay.includes(state.query)) return false;
    }
    return true;
  });
}

function findPieceByLens(brand, lens) {
  if (lens === "canvas") return null;
  const exact = brand.pieces.find((p) => p.id === lens);
  if (exact) return exact;
  const byKind = brand.pieces.find((p) => p.kind.toLowerCase().includes(lens));
  return byKind || brand.pieces[0];
}

function applyScaledSize(scaler, iframe, naturalW, h, maxW) {
  const availW = Math.max(280, Math.min(maxW || 740, 960));
  const scale = Math.min(1, availW / naturalW);
  scaler.dataset.scale = String(scale);
  scaler.dataset.naturalW = String(naturalW);
  scaler.style.width = Math.round(naturalW * scale) + "px";
  scaler.style.height = Math.round(h * scale) + "px";
  iframe.style.width = naturalW + "px";
  iframe.style.height = h + "px";
  iframe.style.transform = "scale(" + scale + ")";
}

window.addEventListener("message", (e) => {
  const d = e.data;
  if (!d || d.type !== "taste:solo-height" || !d.h || d.h <= 40) return;
  const frames = document.querySelectorAll("iframe.solo-frame");
  for (const iframe of frames) {
    if (iframe.contentWindow === e.source) {
      const scaler = iframe.parentElement;
      if (!scaler) break;
      const scale = Number(scaler.dataset.scale) || 1;
      iframe.style.height = d.h + "px";
      scaler.style.height = Math.round(d.h * scale) + "px";
      break;
    }
  }
});

function mountScaledIframe(container, slug, piece, maxW, fallbackH = 440) {
  const naturalW = piece ? piece.w : 960;
  const availW = Math.max(280, Math.min(maxW || container.clientWidth - 40 || 740, 960));
  const initialH = piece && piece.h ? piece.h : fallbackH;

  // Fast path: reuse already-loaded solo iframe for the same brand (<2ms, 0 network requests)
  const existing = container.querySelector("iframe.solo-frame");
  if (piece && existing && existing.dataset.slug === slug && existing.dataset.mode === "solo") {
    try {
      const api = existing.contentWindow && existing.contentWindow.taste;
      if (api && typeof api.setSolo === "function") {
        const res = api.setSolo(piece.id);
        const h = (res && res.h > 40) ? res.h : initialH;
        applyScaledSize(existing.parentElement, existing, naturalW, h, availW);
        existing.title = slug + " · " + piece.name;
        return;
      }
    } catch {}
  }

  container.innerHTML = "";
  const scaler = document.createElement("div");
  scaler.className = "iframe-scaler";

  const iframe = document.createElement("iframe");
  iframe.className = "solo-frame";
  iframe.dataset.slug = slug;
  iframe.dataset.mode = piece ? "solo" : "canvas";
  iframe.src = canvasUrl(slug, piece ? piece.id : null);
  iframe.title = slug + (piece ? " · " + piece.name : " · full canvas");
  applyScaledSize(scaler, iframe, naturalW, initialH, availW);

  iframe.addEventListener("load", () => {
    if (!piece) return;
    try {
      const doc = iframe.contentDocument;
      const frame = doc && doc.querySelector(".tc-frame");
      if (!frame) return;
      const h = Math.ceil(frame.getBoundingClientRect().height);
      if (h > 40) applyScaledSize(scaler, iframe, naturalW, h, availW);
    } catch {}
  });

  scaler.appendChild(iframe);
  container.appendChild(scaler);
}

// Filter pills setup
const bucketPills = document.getElementById("bucket-pills");
function buildFilterPills() {
  bucketPills.innerHTML = "";
  const defs = [["all", "All (" + CATALOG.length + ")"], ...BUCKETS.map((b) => [b, SHORT_BUCKET[b] + " (" + CATALOG.filter((x) => x.bucket === b).length + ")"])];
  for (const [val, label] of defs) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pill" + (state.bucket === val ? " active" : "");
    btn.textContent = label;
    btn.addEventListener("click", () => {
      state.bucket = val;
      buildFilterPills();
      render();
    });
    bucketPills.appendChild(btn);
  }
}
buildFilterPills();

document.querySelectorAll("#polarity-pills .pill").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.polarity = btn.dataset.polarity;
    document.querySelectorAll("#polarity-pills .pill").forEach((p) => p.classList.toggle("active", p === btn));
    render();
  });
});

document.querySelectorAll(".seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => setView(btn.dataset.view));
});
document.getElementById("home-link").addEventListener("click", (e) => {
  e.preventDefault();
  setView("index");
});

function setView(v) {
  state.view = v;
  document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === v));
  document.getElementById("filterbar").style.display = v === "compare" ? "none" : "flex";
  render();
}

const searchEl = document.getElementById("search");
searchEl.addEventListener("input", (e) => {
  state.query = e.target.value.trim().toLowerCase();
  render();
});

// RENDER DISPATCH (cached per view so switching Index <-> Gallery is <1ms with zero image teardown)
const viewEls = { index: null, gallery: null, compare: null, empty: null };
const viewKeys = { index: null, gallery: null, compare: null };

function filterKey() {
  return state.bucket + "|" + state.polarity + "|" + state.query;
}

function syncSelectedRows() {
  if (!viewEls.index) return;
  viewEls.index.querySelectorAll(".index-row").forEach((tr) => {
    tr.classList.toggle("selected", tr.dataset.slug === state.selectedSlug);
  });
}

function showOnlyView(stage, activeKey) {
  for (const [k, el] of Object.entries(viewEls)) {
    if (el) el.hidden = (k !== activeKey);
  }
}

function render() {
  const stage = document.getElementById("stage");
  if (state.view === "compare") {
    const cKey = state.compareA + "|" + state.compareB + "|" + state.compareLens;
    if (viewEls.compare && viewKeys.compare === cKey) {
      return showOnlyView(stage, "compare");
    }
    renderCompare(stage);
    viewKeys.compare = cKey;
    return showOnlyView(stage, "compare");
  }
  const items = getFiltered();
  if (!items.length) {
    if (!viewEls.empty) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "No extracted tastes match that filter.";
      stage.appendChild(empty);
      viewEls.empty = empty;
    }
    return showOnlyView(stage, "empty");
  }
  const fKey = filterKey();
  if (state.view === "gallery") {
    if (!viewEls.gallery || viewKeys.gallery !== fKey) {
      renderGallery(stage, items);
      viewKeys.gallery = fKey;
    }
    return showOnlyView(stage, "gallery");
  }
  if (!viewEls.index || viewKeys.index !== fKey) {
    renderIndex(stage, items);
    viewKeys.index = fKey;
  } else {
    syncSelectedRows();
  }
  return showOnlyView(stage, "index");
}

function renderIndex(stage, items) {
  const table = document.createElement("table");
  table.className = "index-table";
  table.innerHTML = '<thead><tr><th>#</th><th>Signature</th><th>Brand &amp; Feels</th><th class="palette-col">Palette</th><th class="fonts-col">Typography</th><th class="bucket-col">Domain</th><th class="actions-col">Explore</th></tr></thead><tbody></tbody>';
  const tbody = table.querySelector("tbody");

  items.forEach((b, idx) => {
    const tr = document.createElement("tr");
    tr.dataset.slug = b.slug;
    tr.className = "index-row" + (state.selectedSlug === b.slug ? " selected" : "");
    const hexes = b.palette_hexes.slice(0, 6);
    const bar = hexes.map((h) => '<span style="background:' + h + '" title="' + h + '"></span>').join("");
    const miniHex = hexes.slice(0, 3).map((h) => '<span>' + h + '</span>').join("");
    const imgAttrs = idx < 5
      ? 'width="' + b.thumb_w + '" height="' + b.thumb_h + '" decoding="async" fetchpriority="high"'
      : 'width="' + b.thumb_w + '" height="' + b.thumb_h + '" loading="lazy" decoding="async"';
    tr.innerHTML =
      '<td class="col-idx">' + b.index + '</td>' +
      '<td class="col-thumb"><div class="mini-thumb"><img src="' + thumbUrl(b) + '" alt="' + b.name + '" ' + imgAttrs + '></div></td>' +
      '<td><div class="brand-cell-title"><span class="pol-dot ' + b.polarity + '" title="' + b.polarity + ' ground"></span>' + b.name + '</div><div class="brand-cell-feels">' + b.feels + '</div></td>' +
      '<td class="palette-col"><div class="swatch-bar">' + bar + '</div><div class="hex-mini">' + miniHex + '</div></td>' +
      '<td class="fonts-col">' + b.fonts + '</td>' +
      '<td class="bucket-col"><span class="bucket-chip">' + SHORT_BUCKET[b.bucket] + '</span><span class="piece-count">' + b.piece_count + ' pieces · ' + b.polarity + '</span></td>' +
      '<td class="actions-col">' +
        '<button class="row-btn primary inspect-btn" type="button">Inspect</button>' +
        '<a class="row-btn" href="' + canvasUrl(b.slug) + '" target="_blank" rel="noopener">Canvas ↗</a>' +
      '</td>';

    tr.addEventListener("pointerenter", () => prefetchCanvas(b.slug), { passive: true });
    tr.addEventListener("click", (e) => {
      if (e.target.closest("a")) return;
      openDrawer(b.slug);
    });
    tbody.appendChild(tr);
  });
  if (viewEls.index) viewEls.index.remove();
  viewEls.index = table;
  stage.appendChild(table);
}

function renderGallery(stage, items) {
  const grid = document.createElement("div");
  grid.className = "gallery-grid";

  items.forEach((b, idx) => {
    const card = document.createElement("article");
    card.className = "g-card";
    const strip = b.palette_hexes.slice(0, 6).map((h) => '<span style="background:' + h + '" title="' + h + '"></span>').join("");
    const imgAttrs = idx < 6
      ? 'width="' + b.thumb_w + '" height="' + b.thumb_h + '" decoding="async" fetchpriority="high"'
      : 'width="' + b.thumb_w + '" height="' + b.thumb_h + '" loading="lazy" decoding="async"';
    card.innerHTML =
      '<div class="g-thumb"><img src="' + thumbUrl(b) + '" alt="' + b.name + '" ' + imgAttrs + '></div>' +
      '<div class="g-strip">' + strip + '</div>' +
      '<div class="g-body">' +
        '<div class="g-top"><h3 class="g-name">' + b.index + ' · ' + b.name + '</h3><span class="g-meta">' + b.piece_count + ' pieces · ' + b.polarity + '</span></div>' +
        '<p class="g-feels">' + b.feels + '</p>' +
        '<div class="g-fonts">' + b.fonts + '</div>' +
        '<div class="g-actions">' +
          '<button class="row-btn primary inspect-btn" type="button">Inspect Live</button>' +
          '<a class="row-btn" href="' + canvasUrl(b.slug) + '" target="_blank" rel="noopener">Canvas ↗</a>' +
          '<button class="row-btn copy-btn" type="button">Prompt</button>' +
        '</div>' +
      '</div>';

    card.addEventListener("pointerenter", () => prefetchCanvas(b.slug), { passive: true });
    card.querySelector(".g-thumb").addEventListener("click", () => openDrawer(b.slug));
    card.querySelector(".g-name").addEventListener("click", () => openDrawer(b.slug));
    card.querySelector(".inspect-btn").addEventListener("click", () => openDrawer(b.slug));
    card.querySelector(".copy-btn").addEventListener("click", (e) => {
      copyText("use the taste in " + PROMPT_PREFIX + b.slug + " to build ", e.currentTarget);
    });
    grid.appendChild(card);
  });
  if (viewEls.gallery) viewEls.gallery.remove();
  viewEls.gallery = grid;
  stage.appendChild(grid);
}

function renderCompare(stage) {
  const brandA = CATALOG.find((b) => b.slug === state.compareA) || CATALOG[0];
  const brandB = CATALOG.find((b) => b.slug === state.compareB) || CATALOG[7];

  // Fast path: if only the lens changed and both brands are already mounted in solo mode, switch in-place (<3ms)
  if (viewEls.compare && viewEls.compare.dataset.brands === (brandA.slug + "|" + brandB.slug) && state.compareLens !== "canvas") {
    const panes = viewEls.compare.querySelectorAll(".compare-pane");
    const brands = [brandA, brandB];
    const canReuse = panes.length === 2 && [...panes].every((p, i) => {
      const f = p.querySelector("iframe.solo-frame");
      return f && f.dataset.slug === brands[i].slug && f.dataset.mode === "solo";
    });
    if (canReuse) {
      viewEls.compare.querySelectorAll("#lens-bar .seg-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.lens === state.compareLens);
      });
      brands.forEach((brand, i) => {
        const piece = findPieceByLens(brand, state.compareLens);
        panes[i].querySelector(".compare-piece-sub").textContent = piece ? piece.name : "Full Pan-and-Zoom Canvas";
        const stageEl = panes[i].querySelector(".compare-stage");
        mountScaledIframe(stageEl, brand.slug, piece, stageEl.clientWidth - 40, 420);
      });
      return;
    }
  }

  const wrap = document.createElement("div");
  wrap.dataset.brands = brandA.slug + "|" + brandB.slug;

  // Curated presets
  const presetsRow = document.createElement("div");
  presetsRow.className = "compare-presets";
  presetsRow.innerHTML = '<span class="compare-presets-label">Pairings</span>';
  for (const [a, b, label] of PRESETS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pill" + (state.compareA === a && state.compareB === b ? " active" : "");
    btn.textContent = label;
    btn.addEventListener("click", () => {
      state.compareA = a;
      state.compareB = b;
      render();
    });
    presetsRow.appendChild(btn);
  }
  wrap.appendChild(presetsRow);

  // Controls
  const controls = document.createElement("div");
  controls.className = "compare-controls";
  const optsHtml = (selected) => CATALOG.map((b) => '<option value="' + b.slug + '"' + (b.slug === selected ? ' selected' : '') + '>' + b.index + ' · ' + b.name + ' (' + b.polarity + ')</option>').join("");
  const lenses = [
    ["signature", "Signature"],
    ["palette", "Palette"],
    ["fonts", "Fonts"],
    ["type-scale", "Type scale"],
    ["application", "Application"],
    ["canvas", "Full Canvas"]
  ];
  const chevronSvg = '<svg class="select-chevron" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  controls.innerHTML =
    '<div class="select-group"><label for="sel-a">System A</label><div class="select-wrap"><select class="brand-select" id="sel-a">' + optsHtml(brandA.slug) + '</select>' + chevronSvg + '</div></div>' +
    '<div class="segmented" id="lens-bar">' + lenses.map(([v, l]) => '<button class="seg-btn' + (state.compareLens === v ? ' active' : '') + '" data-lens="' + v + '" type="button">' + l + '</button>').join("") + '</div>' +
    '<div class="select-group"><label for="sel-b">System B</label><div class="select-wrap"><select class="brand-select" id="sel-b">' + optsHtml(brandB.slug) + '</select>' + chevronSvg + '</div></div>';
  wrap.appendChild(controls);

  controls.querySelector("#sel-a").addEventListener("change", (e) => { state.compareA = e.target.value; render(); });
  controls.querySelector("#sel-b").addEventListener("change", (e) => { state.compareB = e.target.value; render(); });
  controls.querySelectorAll("#lens-bar .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => { state.compareLens = btn.dataset.lens; render(); });
  });

  // Side-by-side panes
  const grid = document.createElement("div");
  grid.className = "compare-grid";

  for (const brand of [brandA, brandB]) {
    const piece = findPieceByLens(brand, state.compareLens);
    const pane = document.createElement("div");
    pane.className = "compare-pane";
    pane.innerHTML =
      '<div class="compare-pane-head">' +
        '<div><h3>' + brand.index + ' · ' + brand.name + '</h3><div class="g-meta compare-piece-sub" style="margin-top:3px">' + (piece ? piece.name : 'Full Pan-and-Zoom Canvas') + '</div></div>' +
        '<a class="row-btn" href="' + canvasUrl(brand.slug) + '" target="_blank" rel="noopener">Canvas ↗</a>' +
      '</div>' +
      '<div class="compare-stage"></div>' +
      '<div class="compare-specs">' +
        '<div class="swatch-bar" style="height:18px">' + brand.palette_hexes.slice(0, 8).map((h) => '<span style="background:' + h + '" title="' + h + '"></span>').join("") + '</div>' +
        '<div><div class="spec-heading">Feels</div><div class="swaps-text">' + brand.feels + '</div></div>' +
        '<div><div class="spec-heading">Measured Rules</div><ul class="rules-list">' + brand.rules.map((r) => '<li>' + r + '</li>').join("") + '</ul></div>' +
        '<div><div class="spec-heading">Avoid</div><div class="avoid-text">' + (brand.avoid || 'None noted') + '</div></div>' +
      '</div>';

    grid.appendChild(pane);
    requestAnimationFrame(() => {
      const stageEl = pane.querySelector(".compare-stage");
      mountScaledIframe(stageEl, brand.slug, piece, stageEl.clientWidth - 40, state.compareLens === "canvas" ? 500 : 420);
    });
  }

  wrap.appendChild(grid);
  if (viewEls.compare) viewEls.compare.remove();
  viewEls.compare = wrap;
  stage.appendChild(wrap);
}

// WORKBENCH DRAWER
const drawer = document.getElementById("drawer");
const backdrop = document.getElementById("drawer-backdrop");

function openDrawer(slug, pieceId) {
  const brand = CATALOG.find((b) => b.slug === slug);
  if (!brand) return;
  trackEvent("canvas", slug);
  state.selectedSlug = slug;
  const preferred = brand.pieces.find((p) => p.id === pieceId)
    || brand.pieces.find((p) => p.id === "signature")
    || brand.pieces[0];
  state.selectedPieceId = preferred ? preferred.id : null;

  document.getElementById("drawer-eyebrow").textContent = brand.index + " · " + brand.bucket + " · " + brand.polarity;
  document.getElementById("drawer-title").textContent = brand.name;
  document.getElementById("drawer-canvas-link").href = canvasUrl(brand.slug);

  const tabsEl = document.getElementById("drawer-piece-tabs");
  tabsEl.innerHTML = "";
  for (const p of brand.pieces) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "piece-tab" + (p.id === state.selectedPieceId ? " active" : "");
    btn.textContent = p.kind;
    btn.title = p.name;
    btn.addEventListener("click", () => {
      state.selectedPieceId = p.id;
      tabsEl.querySelectorAll(".piece-tab").forEach((t) => t.classList.toggle("active", t === btn));
      renderDrawerStage(brand, p);
    });
    tabsEl.appendChild(btn);
  }

  const body = document.getElementById("drawer-body");
  const rootCss = ":root {\\n" + brand.tokens.map((t) => "  " + t.name + ": " + t.value + ";").join("\\n") + "\\n}";
  const promptStr = "use the taste in " + PROMPT_PREFIX + brand.slug + " to build ";

  body.innerHTML =
    '<div class="stage-shell">' +
      '<div class="stage-bar"><span id="stage-piece-name"></span><a class="row-btn" id="stage-solo-link" href="#" target="_blank" rel="noopener">Open 1:1 ↗</a></div>' +
      '<div class="stage-viewport" id="drawer-stage"></div>' +
    '</div>' +
    '<div class="prompt-box">' +
      '<code>' + promptStr + '…</code>' +
      '<button class="row-btn primary" id="copy-prompt-btn" type="button">Copy Prompt</button>' +
    '</div>' +
    '<div class="spec-grid">' +
      '<div class="spec-card full">' +
        '<div class="spec-heading"><span>Measured Rules (' + brand.rules.length + ')</span><span>' + brand.fonts + '</span></div>' +
        '<ul class="rules-list">' + brand.rules.map((r) => '<li>' + r + '</li>').join("") + '</ul>' +
      '</div>' +
      '<div class="spec-card">' +
        '<div class="spec-heading"><span>:root Tokens (' + brand.tokens.length + ')</span><button class="row-btn" id="copy-css-btn" type="button">Copy CSS</button></div>' +
        '<div class="token-list">' +
          brand.tokens.map((t) => {
            const isColor = /^(#|rgb|hsl|oklch)/i.test(t.value);
            return '<div class="token-row"><span class="token-name">' + t.name + '</span><span class="token-val">' +
              (isColor ? '<i class="token-dot" style="background:' + t.value + '"></i>' : '') +
              t.value + '</span></div>';
          }).join("") +
        '</div>' +
      '</div>' +
      '<div class="spec-card" style="display:flex;flex-direction:column;gap:14px">' +
        '<div><div class="spec-heading">Feels</div><p class="swaps-text">' + brand.feels + '</p></div>' +
        '<div><div class="spec-heading">Font Swaps</div><p class="swaps-text">' + brand.swaps + '</p></div>' +
        '<div><div class="spec-heading">Avoid</div><p class="avoid-text">' + (brand.avoid || 'None noted') + '</p></div>' +
        '<div><div class="spec-heading">Source</div><a class="row-btn" style="margin-left:0" href="' + brand.source_url + '" target="_blank" rel="noopener">' + brand.source_url + ' ↗</a></div>' +
      '</div>' +
    '</div>';

  body.querySelector("#copy-prompt-btn").addEventListener("click", (e) => { trackEvent("copy_prompt", brand.slug); copyText(promptStr, e.currentTarget); });
  body.querySelector("#copy-css-btn").addEventListener("click", (e) => { trackEvent("copy_css", brand.slug); copyText(rootCss, e.currentTarget); });

  drawer.classList.add("open");
  backdrop.classList.add("open");
  syncSelectedRows();

  requestAnimationFrame(() => renderDrawerStage(brand, preferred));
}

function renderDrawerStage(brand, piece) {
  if (!piece) return;
  document.getElementById("stage-piece-name").textContent = piece.name + " (" + piece.w + "px)";
  document.getElementById("stage-solo-link").href = canvasUrl(brand.slug, piece.id);
  const vp = document.getElementById("drawer-stage");
  mountScaledIframe(vp, brand.slug, piece, vp.clientWidth - 40, piece.h || 420);
}

function closeDrawer() {
  state.selectedSlug = null;
  drawer.classList.remove("open");
  backdrop.classList.remove("open");
  syncSelectedRows();
}

function stepDrawer(delta) {
  const list = getFiltered();
  if (!list.length) return;
  const idx = list.findIndex((b) => b.slug === state.selectedSlug);
  const next = list[(idx + delta + list.length) % list.length];
  openDrawer(next.slug);
}

document.getElementById("drawer-close").addEventListener("click", closeDrawer);
backdrop.addEventListener("click", closeDrawer);
document.getElementById("drawer-prev").addEventListener("click", () => stepDrawer(-1));
document.getElementById("drawer-next").addEventListener("click", () => stepDrawer(1));
document.getElementById("drawer-compare").addEventListener("click", () => {
  if (state.selectedSlug) {
    state.compareA = state.selectedSlug;
    if (state.compareB === state.selectedSlug) {
      state.compareB = CATALOG.find((b) => b.slug !== state.selectedSlug).slug;
    }
  }
  closeDrawer();
  setView("compare");
});

// Keyboard shortcuts
document.addEventListener("keydown", (e) => {
  if (e.target.matches("input, textarea, select")) {
    if (e.key === "Escape") e.target.blur();
    return;
  }
  if (e.key === "/") { e.preventDefault(); searchEl.focus(); }
  else if (e.key === "1") setView("index");
  else if (e.key === "2") setView("gallery");
  else if (e.key === "3") setView("compare");
  else if (e.key === "Escape" && drawer.classList.contains("open")) closeDrawer();
  else if (e.key === "j" && drawer.classList.contains("open")) stepDrawer(1);
  else if (e.key === "k" && drawer.classList.contains("open")) stepDrawer(-1);
});

render();
</script>
${isPublicDist ? CF_BEACON_TAG : ''}
</body>
</html>
`
}

// 1. Parse local (with Source) and public dist (without Source)
const localCatalog = []
const publicCatalog = []

rmSync(DIST, { recursive: true, force: true })
mkdirSync(DIST, { recursive: true })
cpSync(join(ROOT, '_thumbs'), join(DIST, '_thumbs'), { recursive: true })

const sharedCanvasJs = readFileSync(join(ROOT, manifest[0].slug, 'canvas.js'))
const sharedCanvasHash = shortHash(sharedCanvasJs)
writeFileSync(join(DIST, 'canvas.js'), sharedCanvasJs)

manifest.forEach((item, idx) => {
  const slug = item.slug
  const hasLocalSource = readdirSync(join(ROOT, slug)).some((f) => /^source\./i.test(f))
  const local = parseCanvas(slug, item, idx, !hasLocalSource)
  const pub = parseCanvas(slug, item, idx, true)
  localCatalog.push(local.meta)
  publicCatalog.push(pub.meta)

  const distSlugDir = join(DIST, slug)
  mkdirSync(distSlugDir, { recursive: true })
  let distCanvasHtml = makeAsyncGoogleFonts(pub.cleanedHtml).replace(
    /<script\s+src="canvas\.js"\s*><\/script>/i,
    `<script src="/canvas.js?v=${sharedCanvasHash}" defer></script>`
  )
  if (CF_BEACON_TAG) {
    distCanvasHtml = distCanvasHtml.replace(/<\/body>/i, `${CF_BEACON_TAG}\n</body>`)
  }
  writeFileSync(join(distSlugDir, 'index.html'), distCanvasHtml)
})

writeFileSync(join(ROOT, 'index.html'), renderIndexHtml(localCatalog, false))
writeFileSync(join(DIST, 'index.html'), renderIndexHtml(publicCatalog, true))
writeFileSync(
  join(DIST, '_headers'),
  `/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: SAMEORIGIN\n\n/_thumbs/*\n  Cache-Control: public, max-age=31536000, immutable\n\n/canvas.js\n  Cache-Control: public, max-age=31536000, immutable\n`
)

console.log(`Built local index (${localCatalog.reduce((s, b) => s + b.piece_count, 0)} pieces) and clean CF Workers dist/ (${publicCatalog.reduce((s, b) => s + b.piece_count, 0)} original drawn pieces, 0 third-party source.* files).`)
