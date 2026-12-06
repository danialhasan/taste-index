# Taste Index

An interactive catalog of **15 extracted design systems** rendered in real, self-contained HTML, CSS, and JavaScript (142 original drawn specimen pieces across 4 domains), built so coding agents and design engineers can inspect, compare, and build directly from concrete visual grammar instead of vague style prompts.

**Live demo:** [taste-index.danialhasan.workers.dev](https://taste-index.danialhasan.workers.dev)

## What is inside

Each system lives in its own `<slug>/index.html` canvas with role-named CSS custom properties (`:root`), exact typography pairings (with documented open-source swaps for commercially licensed faces), measured spacing/radius/motion rules, interactive controls, and an original application piece.

The top-level explorer (`build.mjs` -> `dist/index.html`) provides three live views:
- **Index:** Filterable specification table by domain, polarity (light/dark), palette swatches, fonts, and search query.
- **Gallery:** Visual overview of all 15 signature pieces with light/dark theme switching.
- **Compare:** Side-by-side live iframe comparison across any two systems (plus curated pairings like *Anthropic vs Circuits*, *Braun SK 4 vs Teenage Engineering*, and *Linear vs Modal*), complete with copyable CSS tokens and agent build prompts.

## Extracted Design Systems (15)

| # | System | Domain | Polarity | Primary Fonts | Live Canvas |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 01 | **Anthropic Research** | Research Labs & Scientific Editorial | Light | DM Sans, IBM Plex Mono | [`/anthropic-research/`](https://taste-index.danialhasan.workers.dev/anthropic-research/) |
| 02 | **Transformer Circuits** | Research Labs & Scientific Editorial | Light | Plus Jakarta Sans, Source Serif 4 | [`/transformer-circuits/`](https://taste-index.danialhasan.workers.dev/transformer-circuits/) |
| 03 | **Thinking Machines Lab** | Research Labs & Scientific Editorial | Light | Chakra Petch, Source Serif 4, Public Sans | [`/thinking-machines/`](https://taste-index.danialhasan.workers.dev/thinking-machines/) |
| 04 | **Stripe Press** | Research Labs & Scientific Editorial | Light | Instrument Serif, Newsreader, Inter, IBM Plex Mono | [`/stripe-press/`](https://taste-index.danialhasan.workers.dev/stripe-press/) |
| 05 | **Works in Progress** | Research Labs & Scientific Editorial | Light | Source Serif 4, IBM Plex Mono | [`/works-in-progress/`](https://taste-index.danialhasan.workers.dev/works-in-progress/) |
| 06 | **Teenage Engineering** | Precision Hardware & Industrial Design | Dark | Inter (100, 300) | [`/teenage-engineering/`](https://taste-index.danialhasan.workers.dev/teenage-engineering/) |
| 07 | **Nothing** | Precision Hardware & Industrial Design | Light | Slabo 27px, Doto, Geist, Geist Mono | [`/nothing/`](https://taste-index.danialhasan.workers.dev/nothing/) |
| 08 | **Linear** | High-Craft Dev Tools & Systems Infra | Dark | Inter Variable (300/400/510), JetBrains Mono | [`/linear/`](https://taste-index.danialhasan.workers.dev/linear/) |
| 09 | **Modal** | High-Craft Dev Tools & Systems Infra | Dark | Inter (400/500), DM Mono | [`/modal/`](https://taste-index.danialhasan.workers.dev/modal/) |
| 10 | **Zed** | High-Craft Dev Tools & Systems Infra | Dark | IBM Plex Serif, IBM Plex Mono, IBM Plex Sans | [`/zed/`](https://taste-index.danialhasan.workers.dev/zed/) |
| 11 | **Rauno Freiberg** | High-Craft Dev Tools & Systems Infra | Light | Inter Tight, JetBrains Mono | [`/rauno/`](https://taste-index.danialhasan.workers.dev/rauno/) |
| 12 | **Paco Coursey** | High-Craft Dev Tools & Systems Infra | Dark | Inter (400/500), Newsreader Italic | [`/paco/`](https://taste-index.danialhasan.workers.dev/paco/) |
| 13 | **Aesop** | Warm Editorial & Non-Tech Contrast | Light | Belleza, Inter | [`/aesop/`](https://taste-index.danialhasan.workers.dev/aesop/) |
| 14 | **Wealthsimple** | Warm Editorial & Non-Tech Contrast | Light | Source Serif 4, Jost | [`/wealthsimple/`](https://taste-index.danialhasan.workers.dev/wealthsimple/) |
| 15 | **Braun SK 4 (Dieter Rams)** | Precision Hardware & Industrial Design | Light | Inter, IBM Plex Mono | [`/braun-dieter-rams/`](https://taste-index.danialhasan.workers.dev/braun-dieter-rams/) |

## Quickstart (Zero Dependencies)

Requires Node.js 20+.

```bash
# Build dist/ (clean static bundle with all 15 systems + interactive index)
node build.mjs

# Preview locally at http://127.0.0.1:4174
npm run dev
```

### Deploy your own copy to Cloudflare Workers

```bash
npm run deploy
```

`wrangler.jsonc` deploys `dist/` directly via Cloudflare Workers Static Assets with zero runtime code.

## Clean-Room Policy & Attribution

- Every specimen piece in this repository is drawn from scratch in HTML, CSS, SVG, and Canvas with original placeholder copy and procedural visuals.
- Third-party reference screenshots (`*/source.*`) are excluded via `.gitignore` and stripped from `dist/` during build so no third-party brand images are redistributed.
- All canvases were built using the `extract-taste` workflow and verified against automated layout and contrast checks.

## License

[MIT](LICENSE)
