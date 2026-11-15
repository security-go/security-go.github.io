/**
 * Web Audio API 기반 합성 효과음 및 모바일 진동(Haptic) 모듈
 * 외부 음원 파일 없이 짧은 톤만 생성하며, 음소거 상태를 localStorage와 동기화합니다.
 */

import { getMuted, setMuted } from './storage.js';

class SoundManager {
  constructor() {
    this.ctx = null;
    this.muted = getMuted();
    this.lastHoldTickAt = 0;
  }

  /**
   * 사용자 입력 직후 AudioContext를 생성하거나 resumed 상태로 전환합니다.
   */
  unlock() {
    if (this.muted) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        this.ctx = null;
        return;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  isMuted() {
    return this.muted;
  }

  setMuted(nextMuted) {
    this.muted = Boolean(nextMuted);
    setMuted(this.muted);
    if (!this.muted) {
      this.unlock();
      this.playTap();
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  /**
   * 모바일 브라우저 진동(Haptic) 피드백 (지원 기기에서만 동작, 무음 시 비활성)
   * @param {number | number[]} pattern
   */
  _vibrate(pattern) {
    if (this.muted) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // 미지원 환경 무시
    }
  }

  /**
   * 짧은 단일 톤 재생
   */
  _tone(freq, durationSec, type = 'sine', gainPeak = 0.14, delaySec = 0, endFreq = null) {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime + delaySec;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch {
      // 브라우저 오디오 제한 시 조용히 무시
    }
  }

  playTap() {
    this._vibrate(10);
    this._tone(540, 0.055, 'triangle', 0.11, 0, 660);
  }

  playHoldTick() {
    const now = performance.now();
    if (now - this.lastHoldTickAt < 95) return;
    this.lastHoldTickAt = now;
    this._tone(420, 0.035, 'sine', 0.05, 0, 440);
  }

  playSuccess() {
    this._vibrate(18);
    this._tone(587.33, 0.075, 'triangle', 0.14, 0);
    this._tone(880, 0.11, 'triangle', 0.14, 0.06);
  }

  playSpeedUp() {
    this._vibrate([15, 25, 25]);
    this._tone(587.33, 0.06, 'triangle', 0.14, 0);
    this._tone(783.99, 0.06, 'triangle', 0.14, 0.05);
    this._tone(1046.5, 0.11, 'triangle', 0.15, 0.1);
  }

  playFail() {
    this._vibrate([35, 25, 45]);
    this._tone(240, 0.12, 'sawtooth', 0.11, 0, 150);
    this._tone(160, 0.14, 'sawtooth', 0.1, 0.07, 110);
  }

  playStart() {
    this._vibrate(15);
    this._tone(440, 0.065, 'triangle', 0.12, 0);
    this._tone(554.37, 0.065, 'triangle', 0.12, 0.06);
    this._tone(659.25, 0.1, 'triangle', 0.13, 0.12);
  }

  playClear() {
    this._vibrate([25, 40, 60]);
    this._tone(523.25, 0.08, 'triangle', 0.14, 0);
    this._tone(659.25, 0.08, 'triangle', 0.14, 0.08);
    this._tone(783.99, 0.08, 'triangle', 0.14, 0.16);
    this._tone(1046.5, 0.18, 'triangle', 0.15, 0.24);
  }

  playGameOver() {
    this._vibrate([45, 30, 65]);
    this._tone(330, 0.11, 'sawtooth', 0.09, 0, 290);
    this._tone(262, 0.13, 'sawtooth', 0.09, 0.11, 210);
    this._tone(196, 0.2, 'sawtooth', 0.1, 0.23, 140);
  }
}

export const sound = new SoundManager();
