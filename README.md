# Flappy Arcade — Retro Edition

A retro 8-bit Flappy Bird-style browser game built with **HTML5 Canvas**, **CSS**, and **vanilla JavaScript** (no frameworks or external game engines).

> **Note:** This version runs completely locally in the browser using `localStorage` for player nicknames, personal bests, sound preferences, and the **LOCAL LEADERBOARD**. Cloud/Firebase integration is not connected yet.

---

## Features

- **Retro 8-Bit Arcade Styling**: Pixel-art bird, 3D-shaded pipes, parallax clouds and skyline, CRT scanline bezel, and dynamic sky transitions (day → dusk → night) as you level up.
- **Increasing Difficulty**: Scroll speed increases (`155` to `295` px/s) and pipe gaps gradually narrow (`156` to `108` px) as your score climbs, with `LVL` progression every 5 points.
- **Web Audio 8-Bit SFX**: Built-in synthesizer for flap, score, milestone fanfare, crash, and UI click sounds with a persisted mute toggle.
- **Nickname Entry & Personal Best**: Prompts for a player nickname on first visit (editable anytime) and tracks your personal best score.
- **Medal Milestones**:
  - **Bronze**: `10+`
  - **Silver**: `20+`
  - **Gold**: `30+`
  - **Platinum**: `40+`
- **Local Leaderboard**: Displays the top 10 local scores saved in your browser, clearly badged as **LOCAL ONLY**.

---

## Controls

| Action | Input |
| :--- | :--- |
| **Flap / Start Flight** | `Space`, `↑` (ArrowUp), `W`, Mouse Click, or Touch |
| **Toggle Sound (SFX)** | `M` key or `SFX: ON/OFF` button |
| **Restart after Game Over** | `Space`, `Enter`, or **PLAY AGAIN** button |

---

## Project Architecture

```text
public/
├── index.html   # Arcade cabinet markup, Canvas, overlays, stats, and Local Leaderboard panel
├── style.css    # Retro pixel styling, CRT scanlines, medal badges, and responsive grid
└── game.js      # Game engine, Web Audio synth, difficulty scaling, and StorageService
```

Inside `public/game.js`, responsibilities are separated into clean modules so cloud sync can be added later without rewriting gameplay:
- `CONFIG`: Canvas dimensions, physics constants, difficulty scaling curves, and medal thresholds.
- `StorageService`: Encapsulates all persistence (`getNickname`, `setNickname`, `getPersonalBest`, `setPersonalBest`, `isMuted`, `setMuted`, `getLeaderboard`, `submitScore`).
- `SoundEngine`: Zero-dependency Web Audio API 8-bit sound generator.
- `FlappyArcadeGame`: Fixed-delta-clamped `requestAnimationFrame` loop, input handling, collision detection, particle/popup effects, and Canvas rendering.

---

## Current `localStorage` Implementation

All data is currently stored client-side in `window.localStorage` under the following keys:

| Key | Value |
| :--- | :--- |
| `flappy_arcade_nickname` | Active player's uppercase nickname |
| `flappy_arcade_personal_best` | Highest score achieved on this browser |
| `flappy_arcade_muted` | `'true'` or `'false'` sound preference |
| `flappy_arcade_local_leaderboard` | JSON array of up to 10 top `{ nickname, score, medalTier, timestamp }` records |

---

## Running Locally

Serve the `public/` directory with any static HTTP server:

```bash
npx serve public -l 8080
```

Then open `http://localhost:8080` in your browser.
