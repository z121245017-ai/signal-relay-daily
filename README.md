# ⚡ Signal Relay · 信号中继 — Daily Deterministic Logic Circuit

[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](LICENSE)

**Signal Relay (`信号中继：每日电路破译`)** is an original, 60-second daily spatial logic & digital-circuit puzzle built as an open-source MIT web instrument with native adapters for **Reddit Devvit Interactive Posts** and **ModelScope Studio (`sdk: static`)**.

- **Live Web Edition (GitHub Pages)**: https://z121245017-ai.github.io/signal-relay-daily/
- **60-Second Full HD (1080p) Bilingual Demo Video**: https://z121245017-ai.github.io/signal-relay-daily/demo.mp4
- **Zero External Dependencies / Zero CDN Calls**: Single-file tactile bundle (`docs/index.html`) with pure WebAudio mechanical switch synthesis and instant `EN / 中文` toggle.
- **365-Day Mathematical Guarantee**: Every UTC date (`YYYY-MM-DD`) is synthesized deterministically via `mulberry32` ray-graph construction and proven 100% solvable at its exact global-minimum click budget (`Par`) via canonical-order BFS.

---

## How to Play (60-Second Daily Loop)

Each UTC day presents a fresh hardware relay matrix (`5×5` on Mon–Fri, `6×6` on Sat–Sun):

1. **Inspect Sources & Target Docks**:
   - Bolted **Oscillator Sources (`+` / `−`)** emit continuous optical beams in **Amber (`+` Standard Phase)** or **Cyan (`−` Inverted Phase)**.
   - Bolted **RX Terminals (`RX+` / `RX−`)** lock green (`RX✓`) only when hit on their receiving dish by a steady beam of matching polarity.
2. **Rotate Hardware Modules (`+90°` CW per tap = `1` Move)**:
   - **`∟` 90° Waveguide Relay**: Bends a beam 90° between its two brass edge pins while preserving polarity.
   - **`⊤` T-Splitter**: Reads from its rear input pin and splits the beam simultaneously Left and Right.
   - **`¬` Phase Inverter**: Passes a beam straight through while flipping polarity (`Amber +` ↔ `Cyan −`).
   - **`&` Coincidence AND Gate**: Fires only when **both** adjacent input pins receive matching active polarity.
   - **`⊕` Phase-Diff XOR Gate**: Fires when **one** input pin is active, OR when **both** input pins receive **opposite** polarities (`+` and `−`). Identical polarities phase-cancel!
3. **Hit Exact `Par` & Share Spoiler-Free Telemetry**:
   - Use **Undo (`↶`)** or **Reset (`↺`)** freely while planning.
   - Upon locking every `RX` terminal, copy your spoiler-free Wordle-style move-by-move Emoji telemetry card (or post directly to the daily Reddit post comments!).

```text
⚡ Signal Relay #2026-11-29 · 5/5 moves ★ Par!
⬜⬜⬜
🟨⬜⬜
🟨🟩⬜
🟨🟩🟨
🟩🟩🟩
🔥 Streak 1 · Top 8%
```

---

## Modes Included

- **Today (`今日挑战`)**: Synchronized UTC daily puzzle with streak tracking and cohort move histogram.
- **Archive (`历日题库`)**: Replay the past 12 days with one click, jump to any date (`2026–2027`), or spin up randomized `5×5` / `6×6` boards with optional BFS step hints.
- **15s Guide (`15秒上手`)**: 3 interactive micro-stages teaching `90° Relay`, `T-Splitter + Phase Inverter`, and `AND Gate` in 4 clicks.
- **Results (`战绩卡`)**: Verified replay hash, move-distribution histogram, percentile rank, and one-click spoiler-free share.

---

## Repository Architecture

```text
signal-relay-daily/
├── src/
│   ├── engine/
│   │   ├── prng.mjs          # mulberry32 PRNG & UTC calendar math
│   │   ├── circuit.mjs       # Synchronous fixed-point optical & logic-gate physics
│   │   ├── solver.mjs        # Line-of-sight compiler & canonical-order exact BFS solver
│   │   ├── generator.mjs     # Constructive ray-graph synthesizer with essentiality checks
│   │   ├── validator.mjs     # Server-verifiable move replay anti-cheat & share card formatter
│   │   ├── leaderboard.mjs   # Redis-compatible streak, histogram & leaderboard store
│   │   └── tutorial.mjs      # 3-stage interactive 15-second onboarding boards
│   ├── ui/
│   │   ├── app.mjs           # Tactile SVG relay board, cumulative rotation & inspector
│   │   ├── audio.mjs         # Pure WebAudio rotary switch click & analog chord synth
│   │   ├── i18n.mjs          # Bilingual EN / 中文 copy dictionary
│   │   └── styles.css        # Industrial anodized-aluminum & recessed PCB styling
│   └── devvit/
│       ├── main.tsx          # @devvit/public-api Interactive Post, UTC scheduler & WebView bridge
│       └── server.mjs        # Server-side anti-cheat replay validation & Redis store bridge
├── docs/
│   └── index.html            # Self-contained single-file production bundle (GitHub Pages & Devvit Web)
├── modelscope_space/
│   ├── README.md             # ModelScope Studio `sdk: static` manifest + AI Creation Notes
│   └── index.html            # Self-contained bilingual studio entry
├── scripts/
│   ├── build-web.mjs         # Deterministic zero-dependency single-file HTML bundler
│   ├── verify-cdp.mjs        # Headless Chrome CDP verifier (1440×900 & 390×844, 0 errors, 0 CDN)
│   └── render-demo-video.mjs # Automated 60s 1080p CDP + FFmpeg bilingual demo video renderer
├── tests/
│   └── signal-relay.test.mjs # 25 unit & regression tests incl. 365-day consecutive BFS audit
├── devvit.json               # Devvit Web v1 configuration
└── devvit.yaml               # Devvit classic app manifest
```

---

## Local Development, Verification & Deployment

Requires Node.js `>= 20` (zero third-party `npm` dependencies required for engine, build, and tests):

```bash
# 1. Rebuild self-contained docs/index.html & modelscope_space/index.html
npm run build

# 2. Run all 25 unit tests (including 365-day consecutive solvability & BFS par optimality)
npm test

# 3. Run headless Chrome CDP verification across Desktop (1440×900) & Mobile (390×844)
npm run verify:cdp
```

### Deploying to Reddit Devvit
1. Install the Devvit CLI (`npm install -g devvit`) and authenticate (`devvit login`).
2. Upload from this directory (`devvit upload`) and install on your test subreddit (`devvit playtest <subreddit>`).
3. Use the moderator menu item **"Post Today's Signal Relay Circuit"** (or enable the `post_daily_signal_relay` scheduler job) to publish live interactive daily circuits backed by Devvit Redis anti-cheat validation.

---

## License

Released under the [MIT License](LICENSE). Original IP owned by the author (`z121245017-ai`), compliant with non-exclusive open-source distribution across Web, Reddit Devvit, and ModelScope Studio.
