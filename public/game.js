(() => {
  'use strict';

  // =========================================================================
  // 1. CONFIGURATION
  // =========================================================================
  const CONFIG = {
    width: 400,
    height: 600,
    groundHeight: 84,
    birdX: 96,
    birdRadius: 14,
    gravity: 1450,
    flapVelocity: -435,
    maxFallSpeed: 620,
    pipeWidth: 64,
    pipeCapHeight: 22,
    pipeSpacing: 225,
    baseSpeed: 155,
    speedPerPoint: 3.5,
    maxSpeed: 295,
    baseGap: 156,
    gapShrinkPerPoint: 1.4,
    minGap: 108,
    restartCooldownMs: 400,
    maxLeaderboardEntries: 10,
    medals: [
      { threshold: 40, tier: 'platinum', label: 'PLATINUM', glyph: 'P' },
      { threshold: 30, tier: 'gold', label: 'GOLD', glyph: 'G' },
      { threshold: 20, tier: 'silver', label: 'SILVER', glyph: 'S' },
      { threshold: 10, tier: 'bronze', label: 'BRONZE', glyph: 'B' },
    ],
  };

  const GAME_STATE = {
    NICKNAME: 'NICKNAME',
    READY: 'READY',
    PLAYING: 'PLAYING',
    GAME_OVER: 'GAME_OVER',
  };

  // =========================================================================
  // 2. LOCAL STORAGE & LEADERBOARD SERVICE (Swappable for Cloud/Firebase later)
  // =========================================================================
  const STORAGE_KEYS = {
    NICKNAME: 'flappy_arcade_nickname',
    PERSONAL_BEST: 'flappy_arcade_personal_best',
    MUTED: 'flappy_arcade_muted',
    LEADERBOARD: 'flappy_arcade_local_leaderboard',
  };

  const StorageService = {
    getNickname() {
      return (localStorage.getItem(STORAGE_KEYS.NICKNAME) || '').trim();
    },

    setNickname(name) {
      localStorage.setItem(STORAGE_KEYS.NICKNAME, name.trim());
    },

    getPersonalBest() {
      const raw = Number(localStorage.getItem(STORAGE_KEYS.PERSONAL_BEST));
      return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
    },

    setPersonalBest(score) {
      localStorage.setItem(STORAGE_KEYS.PERSONAL_BEST, String(Math.floor(score)));
    },

    isMuted() {
      return localStorage.getItem(STORAGE_KEYS.MUTED) === 'true';
    },

    setMuted(muted) {
      localStorage.setItem(STORAGE_KEYS.MUTED, String(Boolean(muted)));
    },

    getLeaderboard() {
      try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.LEADERBOARD) || '[]');
        if (!Array.isArray(parsed)) return [];
        return parsed
          .filter((entry) => entry && typeof entry.nickname === 'string' && Number.isFinite(entry.score))
          .sort((a, b) => b.score - a.score || a.timestamp - b.timestamp)
          .slice(0, CONFIG.maxLeaderboardEntries);
      } catch {
        return [];
      }
    },

    submitScore(nickname, score, medalTier) {
      if (score <= 0) return this.getLeaderboard();

      const entries = this.getLeaderboard();
      entries.push({
        nickname,
        score,
        medalTier,
        timestamp: Date.now(),
      });

      const updated = entries
        .sort((a, b) => b.score - a.score || a.timestamp - b.timestamp)
        .slice(0, CONFIG.maxLeaderboardEntries);

      localStorage.setItem(STORAGE_KEYS.LEADERBOARD, JSON.stringify(updated));
      return updated;
    },
  };

  // =========================================================================
  // 3. RETRO 8-BIT WEB AUDIO SYNTHESIZER
  // =========================================================================
  class SoundEngine {
    constructor(muted) {
      this.muted = muted;
      this.ctx = null;
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setMuted(muted) {
      this.muted = muted;
    }

    playTone({ type = 'square', freqStart, freqEnd, duration, volume = 0.12, delay = 0 }) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const startTime = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, startTime);
      if (freqEnd && freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startTime + duration);
      }

      gain.gain.setValueAtTime(volume, startTime);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(startTime);
      osc.stop(startTime + duration);
    }

    flap() {
      this.playTone({ type: 'triangle', freqStart: 280, freqEnd: 520, duration: 0.09, volume: 0.14 });
    }

    score() {
      this.playTone({ type: 'square', freqStart: 660, freqEnd: 660, duration: 0.07, volume: 0.08 });
      this.playTone({ type: 'square', freqStart: 990, freqEnd: 990, duration: 0.12, volume: 0.08, delay: 0.065 });
    }

    milestone() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        this.playTone({ type: 'square', freqStart: freq, freqEnd: freq, duration: 0.11, volume: 0.09, delay: idx * 0.07 });
      });
    }

    hit() {
      this.playTone({ type: 'sawtooth', freqStart: 220, freqEnd: 55, duration: 0.24, volume: 0.16 });
      this.playTone({ type: 'square', freqStart: 130, freqEnd: 40, duration: 0.28, volume: 0.12, delay: 0.04 });
    }

    click() {
      this.playTone({ type: 'square', freqStart: 440, freqEnd: 620, duration: 0.05, volume: 0.07 });
    }
  }

  // =========================================================================
  // 4. HELPERS
  // =========================================================================
  function getMedalForScore(score) {
    for (const medal of CONFIG.medals) {
      if (score >= medal.threshold) return medal;
    }
    return { threshold: 0, tier: 'none', label: 'NONE', glyph: '--' };
  }

  function getNextMedalThreshold(score) {
    const ascending = [...CONFIG.medals].sort((a, b) => a.threshold - b.threshold);
    for (const medal of ascending) {
      if (score < medal.threshold) return medal.threshold;
    }
    return null;
  }

  function validateNickname(raw) {
    const cleaned = raw.trim().replace(/\s+/g, ' ');
    if (cleaned.length < 2) {
      return { valid: false, error: 'Use at least 2 characters.' };
    }
    if (!/^[A-Za-z0-9 _-]+$/.test(cleaned)) {
      return { valid: false, error: 'Letters, numbers, spaces, - and _ only.' };
    }
    return { valid: true, value: cleaned.toUpperCase() };
  }

  // =========================================================================
  // 5. MAIN GAME ENGINE
  // =========================================================================
  class FlappyArcadeGame {
    constructor() {
      this.canvas = document.getElementById('gameCanvas');
      this.ctx = this.canvas.getContext('2d');

      // DOM elements
      this.el = {
        hudNickname: document.getElementById('hudNickname'),
        hudScore: document.getElementById('hudScore'),
        hudBest: document.getElementById('hudBest'),
        hudLevel: document.getElementById('hudLevel'),
        hudNextMedal: document.getElementById('hudNextMedal'),
        muteToggleBtn: document.getElementById('muteToggleBtn'),
        changeNickBtn: document.getElementById('changeNickBtn'),
        nicknameOverlay: document.getElementById('nicknameOverlay'),
        nicknameForm: document.getElementById('nicknameForm'),
        nicknameInput: document.getElementById('nicknameInput'),
        nicknameError: document.getElementById('nicknameError'),
        startOverlay: document.getElementById('startOverlay'),
        startGameBtn: document.getElementById('startGameBtn'),
        gameOverOverlay: document.getElementById('gameOverOverlay'),
        finalScore: document.getElementById('finalScore'),
        finalBest: document.getElementById('finalBest'),
        newBestBadge: document.getElementById('newBestBadge'),
        medalIcon: document.getElementById('medalIcon'),
        medalGlyph: document.getElementById('medalGlyph'),
        medalName: document.getElementById('medalName'),
        restartBtn: document.getElementById('restartBtn'),
        gameOverNickBtn: document.getElementById('gameOverNickBtn'),
        leaderboardList: document.getElementById('leaderboardList'),
        milestoneItems: document.querySelectorAll('.milestones-list li'),
      };

      this.sound = new SoundEngine(StorageService.isMuted());
      this.nickname = StorageService.getNickname();
      this.personalBest = StorageService.getPersonalBest();

      this.state = this.nickname ? GAME_STATE.READY : GAME_STATE.NICKNAME;
      this.gameOverTimestamp = 0;

      // World & entity state
      this.score = 0;
      this.level = 1;
      this.bird = {
        x: CONFIG.birdX,
        y: (CONFIG.height - CONFIG.groundHeight) / 2,
        vy: 0,
        rotation: 0,
        wingTimer: 0,
      };
      this.pipes = [];
      this.particles = [];
      this.popups = [];
      this.groundOffset = 0;
      this.cloudOffset = 0;
      this.cityOffset = 0;
      this.shakeTimer = 0;
      this.flashAlpha = 0;
      this.readyBobTimer = 0;

      this.lastFrameTime = performance.now();

      this.bindEvents();
      this.syncUI();
      this.renderLeaderboard();

      if (this.state === GAME_STATE.NICKNAME) {
        this.showNicknameOverlay(false);
      } else {
        this.showReadyOverlay();
      }

      requestAnimationFrame((now) => this.loop(now));
    }

    bindEvents() {
      // Nickname submission
      this.el.nicknameForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const result = validateNickname(this.el.nicknameInput.value);
        if (!result.valid) {
          this.el.nicknameError.textContent = result.error;
          return;
        }
        this.sound.click();
        this.nickname = result.value;
        StorageService.setNickname(this.nickname);
        this.el.nicknameError.textContent = '';
        this.resetFlight();
        this.showReadyOverlay();
        this.syncUI();
        this.renderLeaderboard();
      });

      // Change nickname buttons
      this.el.changeNickBtn.addEventListener('click', () => {
        this.sound.click();
        this.showNicknameOverlay(true);
      });

      this.el.gameOverNickBtn.addEventListener('click', () => {
        this.sound.click();
        this.showNicknameOverlay(true);
      });

      // Mute toggle
      this.el.muteToggleBtn.addEventListener('click', () => {
        const nextMuted = !this.sound.muted;
        this.sound.setMuted(nextMuted);
        StorageService.setMuted(nextMuted);
        if (!nextMuted) this.sound.click();
        this.syncMuteButton();
      });

      // Start & Restart buttons
      this.el.startGameBtn.addEventListener('click', () => {
        this.startPlayingWithFlap();
      });

      this.el.restartBtn.addEventListener('click', () => {
        this.sound.click();
        this.resetFlight();
        this.showReadyOverlay();
      });

      // Pointer / Touch / Mouse on Canvas
      this.canvas.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.handleFlapInput();
      });

      // Keyboard controls
      window.addEventListener('keydown', (e) => {
        const isTyping = document.activeElement === this.el.nicknameInput;
        if (isTyping) return;

        if (e.code === 'KeyM') {
          e.preventDefault();
          this.el.muteToggleBtn.click();
          return;
        }

        if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
          e.preventDefault();
          if (e.repeat) return;

          if (this.state === GAME_STATE.READY || this.state === GAME_STATE.PLAYING) {
            this.handleFlapInput();
          } else if (
            this.state === GAME_STATE.GAME_OVER &&
            performance.now() - this.gameOverTimestamp >= CONFIG.restartCooldownMs
          ) {
            this.sound.click();
            this.resetFlight();
            this.showReadyOverlay();
          }
          return;
        }

        if (
          e.code === 'Enter' &&
          this.state === GAME_STATE.GAME_OVER &&
          performance.now() - this.gameOverTimestamp >= CONFIG.restartCooldownMs
        ) {
          e.preventDefault();
          this.sound.click();
          this.resetFlight();
          this.showReadyOverlay();
        }
      });
    }

    showNicknameOverlay(prefill) {
      this.state = GAME_STATE.NICKNAME;
      this.el.nicknameOverlay.classList.remove('hidden');
      this.el.startOverlay.classList.add('hidden');
      this.el.gameOverOverlay.classList.add('hidden');
      this.el.nicknameInput.value = prefill && this.nickname ? this.nickname : '';
      this.el.nicknameError.textContent = '';
      setTimeout(() => this.el.nicknameInput.focus(), 30);
    }

    showReadyOverlay() {
      this.state = GAME_STATE.READY;
      if (this.el.nicknameInput && typeof this.el.nicknameInput.blur === 'function') {
        this.el.nicknameInput.blur();
      }
      this.el.nicknameOverlay.classList.add('hidden');
      this.el.startOverlay.classList.remove('hidden');
      this.el.gameOverOverlay.classList.add('hidden');
    }

    startPlayingWithFlap() {
      this.el.startOverlay.classList.add('hidden');
      this.state = GAME_STATE.PLAYING;
      this.flap();
    }

    handleFlapInput() {
      if (this.state === GAME_STATE.READY) {
        this.startPlayingWithFlap();
      } else if (this.state === GAME_STATE.PLAYING) {
        this.flap();
      }
    }

    resetFlight() {
      this.score = 0;
      this.level = 1;
      this.bird.x = CONFIG.birdX;
      this.bird.y = (CONFIG.height - CONFIG.groundHeight) / 2;
      this.bird.vy = 0;
      this.bird.rotation = 0;
      this.pipes = [];
      this.particles = [];
      this.popups = [];
      this.shakeTimer = 0;
      this.flashAlpha = 0;
      this.syncUI();
    }

    getCurrentSpeed() {
      return Math.min(CONFIG.baseSpeed + this.score * CONFIG.speedPerPoint, CONFIG.maxSpeed);
    }

    getCurrentGap() {
      return Math.max(CONFIG.baseGap - this.score * CONFIG.gapShrinkPerPoint, CONFIG.minGap);
    }

    flap() {
      this.bird.vy = CONFIG.flapVelocity;
      this.bird.wingTimer = 0.16;
      this.sound.flap();

      for (let i = 0; i < 5; i++) {
        this.particles.push({
          x: this.bird.x - 10,
          y: this.bird.y + 4,
          vx: -40 - Math.random() * 55,
          vy: (Math.random() - 0.5) * 80,
          size: 3 + Math.random() * 3,
          life: 0.35 + Math.random() * 0.15,
          maxLife: 0.5,
          color: '#fff3b0',
        });
      }
    }

    spawnPipe(xPos) {
      const gap = this.getCurrentGap();
      const playHeight = CONFIG.height - CONFIG.groundHeight;
      const margin = 56;
      const minCenter = margin + gap / 2;
      const maxCenter = playHeight - margin - gap / 2;
      const gapCenter = minCenter + Math.random() * (maxCenter - minCenter);

      this.pipes.push({
        x: xPos,
        gapTop: gapCenter - gap / 2,
        gapBottom: gapCenter + gap / 2,
        scored: false,
      });
    }

    triggerGameOver() {
      if (this.state === GAME_STATE.GAME_OVER) return;
      this.state = GAME_STATE.GAME_OVER;
      this.gameOverTimestamp = performance.now();
      this.shakeTimer = 0.25;
      this.flashAlpha = 0.75;
      this.sound.hit();

      const isNewBest = this.score > this.personalBest;
      if (isNewBest) {
        this.personalBest = this.score;
        StorageService.setPersonalBest(this.personalBest);
      }

      const medal = getMedalForScore(this.score);
      StorageService.submitScore(this.nickname || 'PLAYER 1', this.score, medal.tier);

      // Update Game Over UI
      this.el.finalScore.textContent = String(this.score);
      this.el.finalBest.textContent = String(this.personalBest);
      this.el.newBestBadge.classList.toggle('hidden', !isNewBest);
      this.el.medalIcon.setAttribute('data-tier', medal.tier);
      this.el.medalGlyph.textContent = medal.glyph;
      this.el.medalName.textContent = medal.label;

      this.el.gameOverOverlay.classList.remove('hidden');
      this.syncUI();
      this.renderLeaderboard();
    }

    syncMuteButton() {
      const muted = this.sound.muted;
      this.el.muteToggleBtn.textContent = muted ? 'SFX: OFF' : 'SFX: ON';
      this.el.muteToggleBtn.classList.toggle('muted', muted);
      this.el.muteToggleBtn.setAttribute('aria-pressed', String(muted));
    }

    syncUI() {
      this.el.hudNickname.textContent = this.nickname || '---';
      this.el.hudScore.textContent = String(this.score);
      this.el.hudBest.textContent = String(this.personalBest);
      this.el.hudLevel.textContent = `LVL ${this.level}`;

      const nextThreshold = getNextMedalThreshold(this.score);
      this.el.hudNextMedal.textContent = nextThreshold ? `${nextThreshold} PTS` : 'MAXED!';

      this.el.milestoneItems.forEach((item) => {
        const threshold = Number(item.getAttribute('data-threshold'));
        item.classList.toggle('unlocked', this.personalBest >= threshold || this.score >= threshold);
      });

      this.syncMuteButton();
    }

    renderLeaderboard() {
      const entries = StorageService.getLeaderboard();
      this.el.leaderboardList.innerHTML = '';

      if (entries.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'leaderboard-empty';
        empty.textContent = 'No flights recorded yet. Complete a run to set a local record!';
        this.el.leaderboardList.appendChild(empty);
        return;
      }

      entries.forEach((entry, index) => {
        const li = document.createElement('li');
        const isCurrent = this.nickname && entry.nickname === this.nickname;
        li.className = `leaderboard-item${isCurrent ? ' current-player' : ''}`;

        const rank = document.createElement('span');
        rank.className = 'lb-rank';
        rank.textContent = `#${index + 1}`;

        const name = document.createElement('span');
        name.className = 'lb-name';
        name.textContent = entry.nickname;

        const medal = document.createElement('span');
        if (entry.medalTier && entry.medalTier !== 'none') {
          medal.className = `lb-medal ${entry.medalTier}`;
          medal.textContent = entry.medalTier.slice(0, 1).toUpperCase();
          medal.title = `${entry.medalTier.toUpperCase()} MEDAL`;
        } else {
          medal.className = 'lb-medal';
          medal.textContent = '-';
        }

        const score = document.createElement('span');
        score.className = 'lb-score';
        score.textContent = String(entry.score);

        li.append(rank, name, medal, score);
        this.el.leaderboardList.appendChild(li);
      });
    }

    // =========================================================================
    // 6. UPDATE LOOP
    // =========================================================================
    update(dt) {
      const speed = this.state === GAME_STATE.PLAYING ? this.getCurrentSpeed() : 65;

      if (this.state !== GAME_STATE.GAME_OVER) {
        this.groundOffset = (this.groundOffset + speed * dt) % 32;
        this.cloudOffset = (this.cloudOffset + speed * 0.16 * dt) % CONFIG.width;
        this.cityOffset = (this.cityOffset + speed * 0.32 * dt) % CONFIG.width;
      }

      if (this.bird.wingTimer > 0) {
        this.bird.wingTimer = Math.max(0, this.bird.wingTimer - dt);
      }

      if (this.shakeTimer > 0) {
        this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      }

      if (this.flashAlpha > 0) {
        this.flashAlpha = Math.max(0, this.flashAlpha - dt * 2.5);
      }

      // Particles
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.life <= 0) this.particles.splice(i, 1);
      }

      // Popups
      for (let i = this.popups.length - 1; i >= 0; i--) {
        const pop = this.popups[i];
        pop.y -= 36 * dt;
        pop.life -= dt;
        if (pop.life <= 0) this.popups.splice(i, 1);
      }

      if (this.state === GAME_STATE.READY || this.state === GAME_STATE.NICKNAME) {
        this.readyBobTimer += dt * 4;
        this.bird.y = (CONFIG.height - CONFIG.groundHeight) / 2 + Math.sin(this.readyBobTimer) * 8;
        this.bird.rotation = 0;
        return;
      }

      if (this.state !== GAME_STATE.PLAYING) {
        return;
      }

      // Bird physics
      this.bird.vy = Math.min(this.bird.vy + CONFIG.gravity * dt, CONFIG.maxFallSpeed);
      this.bird.y += this.bird.vy * dt;

      const targetRot = Math.max(-0.48, Math.min(1.25, this.bird.vy / 430));
      this.bird.rotation += (targetRot - this.bird.rotation) * Math.min(1, dt * 14);

      // Spawn pipes
      const lastPipe = this.pipes[this.pipes.length - 1];
      if (!lastPipe) {
        this.spawnPipe(CONFIG.width + 60);
      } else if (CONFIG.width - lastPipe.x >= CONFIG.pipeSpacing) {
        this.spawnPipe(CONFIG.width + 20);
      }

      // Move pipes & check collisions/scoring
      const playFloor = CONFIG.height - CONFIG.groundHeight;
      for (let i = this.pipes.length - 1; i >= 0; i--) {
        const pipe = this.pipes[i];
        pipe.x -= speed * dt;

        // Score when bird passes center of pipe
        if (!pipe.scored && pipe.x + CONFIG.pipeWidth / 2 < this.bird.x) {
          pipe.scored = true;
          this.score += 1;
          const newLevel = Math.floor(this.score / 5) + 1;
          const leveledUp = newLevel > this.level;
          this.level = newLevel;

          const hitMilestone = CONFIG.medals.some((m) => m.threshold === this.score);
          if (hitMilestone) {
            this.sound.milestone();
            const medal = getMedalForScore(this.score);
            this.popups.push({ text: `${medal.label}!`, x: this.bird.x, y: this.bird.y - 28, life: 1.0, color: '#ffd166' });
          } else {
            this.sound.score();
            this.popups.push({
              text: leveledUp ? `LVL ${this.level}!` : '+1',
              x: this.bird.x,
              y: this.bird.y - 24,
              life: 0.75,
              color: leveledUp ? '#4cc9f0' : '#06d6a0',
            });
          }

          this.syncUI();
        }

        // Collision with pipe
        const hitX =
          this.bird.x + CONFIG.birdRadius - 3 > pipe.x &&
          this.bird.x - CONFIG.birdRadius + 3 < pipe.x + CONFIG.pipeWidth;
        const hitY =
          this.bird.y - CONFIG.birdRadius + 3 < pipe.gapTop ||
          this.bird.y + CONFIG.birdRadius - 3 > pipe.gapBottom;

        if (hitX && hitY) {
          this.triggerGameOver();
          return;
        }

        if (pipe.x + CONFIG.pipeWidth < -20) {
          this.pipes.splice(i, 1);
        }
      }

      // Ceiling & Ground collision
      if (this.bird.y - CONFIG.birdRadius < 0) {
        this.bird.y = CONFIG.birdRadius;
        this.bird.vy = 0;
      }

      if (this.bird.y + CONFIG.birdRadius >= playFloor) {
        this.bird.y = playFloor - CONFIG.birdRadius;
        this.triggerGameOver();
      }
    }

    // =========================================================================
    // 7. RENDERING
    // =========================================================================
    drawBackground() {
      const ctx = this.ctx;
      const playHeight = CONFIG.height - CONFIG.groundHeight;

      // Sky shifts subtly with level (day -> dusk -> night)
      const skyGrad = ctx.createLinearGradient(0, 0, 0, playHeight);
      if (this.level >= 6) {
        skyGrad.addColorStop(0, '#0f1633');
        skyGrad.addColorStop(1, '#263566');
      } else if (this.level >= 3) {
        skyGrad.addColorStop(0, '#2b2d5c');
        skyGrad.addColorStop(1, '#e07a5f');
      } else {
        skyGrad.addColorStop(0, '#2f80ed');
        skyGrad.addColorStop(1, '#79d2f7');
      }
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, CONFIG.width, playHeight);

      // Pixel stars at night
      if (this.level >= 6) {
        ctx.fillStyle = '#fff9d6';
        for (let i = 0; i < 18; i++) {
          const sx = (i * 67 + 23) % CONFIG.width;
          const sy = (i * 43 + 17) % (playHeight - 140);
          ctx.fillRect(sx, sy, 2, 2);
        }
      }

      // Parallax clouds
      ctx.fillStyle = this.level >= 6 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.75)';
      for (let i = 0; i < 4; i++) {
        const cx = ((i * 125 - this.cloudOffset + CONFIG.width * 2) % (CONFIG.width + 80)) - 60;
        const cy = 70 + (i % 2) * 48;
        ctx.fillRect(cx, cy, 48, 14);
        ctx.fillRect(cx + 10, cy - 8, 28, 8);
      }

      // Parallax distant skyline
      ctx.fillStyle = this.level >= 6 ? '#141d3d' : this.level >= 3 ? '#3b2e54' : '#539ec4';
      for (let i = 0; i < 10; i++) {
        const bx = ((i * 48 - this.cityOffset + CONFIG.width * 2) % (CONFIG.width + 48)) - 48;
        const bh = 36 + ((i * 29) % 52);
        ctx.fillRect(bx, playHeight - bh, 40, bh);
      }
    }

    drawPipes() {
      const ctx = this.ctx;
      const playHeight = CONFIG.height - CONFIG.groundHeight;

      for (const pipe of this.pipes) {
        // Top pipe body
        this.drawPipeSegment(pipe.x, 0, CONFIG.pipeWidth, Math.max(0, pipe.gapTop - CONFIG.pipeCapHeight));
        // Top pipe cap
        this.drawPipeSegment(pipe.x - 4, pipe.gapTop - CONFIG.pipeCapHeight, CONFIG.pipeWidth + 8, CONFIG.pipeCapHeight);

        // Bottom pipe cap
        this.drawPipeSegment(pipe.x - 4, pipe.gapBottom, CONFIG.pipeWidth + 8, CONFIG.pipeCapHeight);
        // Bottom pipe body
        const bottomY = pipe.gapBottom + CONFIG.pipeCapHeight;
        this.drawPipeSegment(pipe.x, bottomY, CONFIG.pipeWidth, Math.max(0, playHeight - bottomY));
      }
    }

    drawPipeSegment(x, y, w, h) {
      if (h <= 0) return;
      const ctx = this.ctx;

      ctx.fillStyle = '#2ec45c';
      ctx.fillRect(x, y, w, h);

      // Highlight stripe
      ctx.fillStyle = '#7bf19a';
      ctx.fillRect(x + 6, y, 10, h);

      // Shadow stripe
      ctx.fillStyle = '#1b853c';
      ctx.fillRect(x + w - 12, y, 12, h);

      // Crisp pixel outline
      ctx.strokeStyle = '#0d2614';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
    }

    drawGround() {
      const ctx = this.ctx;
      const y = CONFIG.height - CONFIG.groundHeight;

      // Grass top strip
      ctx.fillStyle = '#52d669';
      ctx.fillRect(0, y, CONFIG.width, 16);

      // Scrolling chevron/tile pattern on grass
      ctx.fillStyle = '#36a84b';
      for (let x = -32; x < CONFIG.width + 32; x += 32) {
        ctx.fillRect(x - this.groundOffset, y + 4, 16, 8);
      }

      // Dirt base
      ctx.fillStyle = '#c89b54';
      ctx.fillRect(0, y + 16, CONFIG.width, CONFIG.groundHeight - 16);

      // Top border line
      ctx.fillStyle = '#1b2b18';
      ctx.fillRect(0, y, CONFIG.width, 3);
    }

    drawBird() {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(this.bird.x, this.bird.y);
      ctx.rotate(this.bird.rotation);

      // Body
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(-14, -12, 28, 24);
      ctx.strokeStyle = '#1a1200';
      ctx.lineWidth = 3;
      ctx.strokeRect(-14, -12, 28, 24);

      // Belly highlight
      ctx.fillStyle = '#fff1b8';
      ctx.fillRect(-10, 2, 16, 7);

      // Eye
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(2, -9, 9, 9);
      ctx.fillStyle = '#111111';
      ctx.fillRect(6, -7, 4, 5);

      // Beak
      ctx.fillStyle = '#f77f00';
      ctx.fillRect(10, -1, 10, 8);
      ctx.strokeStyle = '#1a1200';
      ctx.lineWidth = 2;
      ctx.strokeRect(10, -1, 10, 8);

      // Wing (flaps up/down)
      const wingY = this.bird.wingTimer > 0 ? -7 : 0;
      ctx.fillStyle = '#f4a261';
      ctx.fillRect(-11, wingY, 13, 8);
      ctx.strokeRect(-11, wingY, 13, 8);

      ctx.restore();
    }

    drawEffectsAndHud() {
      const ctx = this.ctx;

      // Particles
      for (const p of this.particles) {
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x, p.y, p.size, p.size);
      }
      ctx.globalAlpha = 1;

      // Floating popups
      for (const pop of this.popups) {
        ctx.globalAlpha = Math.min(1, pop.life * 1.5);
        ctx.font = 'bold 14px "Press Start 2P", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#000';
        ctx.fillText(pop.text, pop.x + 2, pop.y + 2);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
      }
      ctx.globalAlpha = 1;

      // On-canvas score during active play
      if (this.state === GAME_STATE.PLAYING) {
        ctx.font = 'bold 28px "Press Start 2P", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#000';
        ctx.fillText(String(this.score), CONFIG.width / 2 + 3, 56 + 3);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(String(this.score), CONFIG.width / 2, 56);
      }

      // Crash flash
      if (this.flashAlpha > 0) {
        ctx.fillStyle = `rgba(255, 255, 255, ${this.flashAlpha})`;
        ctx.fillRect(0, 0, CONFIG.width, CONFIG.height);
      }
    }

    render() {
      const ctx = this.ctx;
      ctx.save();

      if (this.shakeTimer > 0) {
        const mag = 6 * (this.shakeTimer / 0.25);
        ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
      }

      this.drawBackground();
      this.drawPipes();
      this.drawGround();
      this.drawBird();
      this.drawEffectsAndHud();

      ctx.restore();
    }

    loop(now) {
      const dt = Math.min((now - this.lastFrameTime) / 1000, 0.05);
      this.lastFrameTime = now;

      this.update(dt);
      this.render();

      requestAnimationFrame((nextNow) => this.loop(nextNow));
    }
  }

  // Boot once DOM is ready
  window.addEventListener('DOMContentLoaded', () => {
    new FlappyArcadeGame();
  });
})();
