# daily-term

One beautiful, animated computer-science term per day — static site for [GitHub Pages](https://pmn4.github.io/daily-term/).

## Develop

```bash
npm ci
npm run dev
npm run check
npm run build
npm run check:visual   # Playwright layout gate (starts preview automatically)
npm run check:demos    # Demo gate: tap/layout/status hooks per demo
```

Deployed from `main` via GitHub Actions (see `.github/workflows/pages.yml`).

## Adding a day

Pick today's term at random with `npm run pick-term` (backlog: `terms.json`), then:

1. `src/terms/<slug>.astro` — explainer + demo island  
2. `public/t/<slug>/og.png` — 1200×630 card art  
3. Append to `manifest.json` and mark `published: true` in `terms.json`  
4. `npm run check && npm run build`

Details: [AGENTS.md](./AGENTS.md).