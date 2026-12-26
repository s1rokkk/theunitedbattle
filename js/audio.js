// Лёгкий синтезатор звуковых эффектов на Web Audio API (0 КБ внешних аудиофайлов)

class SoundEngine {
  constructor() {
    this.enabled = localStorage.getItem('united_battle_sound') !== 'off';
    this.ctx = null;
  }

  _ensureCtx() {
    if (!this.enabled) return null;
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

  toggle() {
    this.enabled = !this.enabled;
    localStorage.setItem('united_battle_sound', this.enabled ? 'on' : 'off');
    return this.enabled;
  }

  playTone(freq, duration = 0.16, type = 'triangle', gainVal = 0.12, delay = 0) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playPackOpen() {
    this.playTone(320, 0.12, 'sine', 0.12, 0);
    this.playTone(480, 0.15, 'triangle', 0.13, 0.08);
    this.playTone(640, 0.22, 'triangle', 0.12, 0.16);
  }

  playGoldWalkout() {
    // Торжественное золотое арпеджио + аккорд
    const notes = [261.63, 329.63, 392.0, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone(n, 0.45, idx > 3 ? 'sawtooth' : 'triangle', 0.09, idx * 0.1);
    });
    // Финальный золотой аккорд
    [523.25, 659.25, 783.99, 987.77].forEach((n) => {
      this.playTone(n, 1.1, 'triangle', 0.08, 0.85);
    });
  }

  playBattleWin() {
    this.playTone(440, 0.14, 'triangle', 0.12, 0);
    this.playTone(554.37, 0.16, 'triangle', 0.12, 0.1);
    this.playTone(659.25, 0.28, 'triangle', 0.14, 0.2);
  }

  playBattleLose() {
    this.playTone(310, 0.18, 'sawtooth', 0.08, 0);
    this.playTone(233, 0.28, 'sawtooth', 0.08, 0.14);
  }
}

export const sound = new SoundEngine();
