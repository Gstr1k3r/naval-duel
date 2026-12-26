import type { DuelMove } from '@naval-duel/shared';

export class DuelOverlay {
  private readonly root = document.getElementById('duel-arena-overlay');
  private readonly timerBar = document.getElementById('duel-timer-bar');
  private readonly myNameEl = document.getElementById('duel-my-name');
  private readonly enemyNameEl = document.getElementById('duel-enemy-name');
  private readonly myHpEl = document.getElementById('duel-my-hp');
  private readonly enemyHpEl = document.getElementById('duel-enemy-hp');
  private readonly myAvatar = document.getElementById('duel-my-avatar');
  private readonly enemyAvatar = document.getElementById('duel-enemy-avatar');
  private readonly clashFx = document.getElementById('duel-clash-fx');
  private readonly statusBanner = document.getElementById('duel-status-banner');
  private readonly buttons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-duel-move]'),
  );

  private roundTimerId: number | null = null;
  private roundDeadline = 0;
  private readonly roundDurationMs = 4000;
  private locked = false;

  constructor(private readonly onMove: (move: DuelMove) => void) {
    for (const btn of this.buttons) {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (this.locked) return;
        const move = btn.dataset.duelMove as DuelMove;
        this.submitMove(move, btn);
      });
    }
  }

  public show(
    myCrew: number,
    enemyCrew: number,
    myMaxCrew = 20,
    enemyMaxCrew = 20,
  ): void {
    if (!this.root) return;
    this.root.classList.remove('hidden');
    this.updateStats(myCrew, enemyCrew, myMaxCrew, enemyMaxCrew);
    this.startRoundTimer();
  }

  public hide(): void {
    this.root?.classList.add('hidden');
    this.stopTimer();
  }

  public updateStats(
    myCrew: number,
    enemyCrew: number,
    myMaxCrew = 20,
    enemyMaxCrew = 20,
  ): void {
    if (this.myNameEl) this.myNameEl.textContent = `Te (Legénység: ${Math.max(0, Math.round(myCrew))})`;
    if (this.enemyNameEl) {
      this.enemyNameEl.textContent = `Ellenfél (Legénység: ${Math.max(0, Math.round(enemyCrew))})`;
    }
    if (this.myHpEl) {
      this.myHpEl.style.width = `${Math.max(0, Math.min(100, (myCrew / Math.max(1, myMaxCrew)) * 100))}%`;
    }
    if (this.enemyHpEl) {
      this.enemyHpEl.style.width = `${Math.max(0, Math.min(100, (enemyCrew / Math.max(1, enemyMaxCrew)) * 100))}%`;
    }
  }

  public playExchangeAnimation(outcome: 'win' | 'lose' | 'draw', message: string): void {
    if (this.statusBanner) this.statusBanner.textContent = message;
    this.myAvatar?.classList.remove('lunge-right', 'hit-flash', 'parry-pose');
    this.enemyAvatar?.classList.remove('lunge-left', 'hit-flash', 'parry-pose');

    if (outcome === 'win') {
      this.myAvatar?.classList.add('lunge-right');
      this.enemyAvatar?.classList.add('hit-flash');
      this.flashClash('💥');
      navigator.vibrate?.(25);
    } else if (outcome === 'lose') {
      this.enemyAvatar?.classList.add('lunge-left');
      this.myAvatar?.classList.add('hit-flash');
      this.flashClash('🩸');
      navigator.vibrate?.([35, 30, 35]);
    } else {
      this.myAvatar?.classList.add('parry-pose');
      this.enemyAvatar?.classList.add('parry-pose');
      this.flashClash('🛡️');
      navigator.vibrate?.([15, 25, 15]);
    }

    window.setTimeout(() => {
      this.myAvatar?.classList.remove('lunge-right', 'hit-flash', 'parry-pose');
      this.enemyAvatar?.classList.remove('lunge-left', 'hit-flash', 'parry-pose');
      this.startRoundTimer();
    }, 650);
  }

  private flashClash(emoji: string): void {
    if (!this.clashFx) return;
    this.clashFx.textContent = emoji;
    this.clashFx.classList.add('show');
    window.setTimeout(() => this.clashFx?.classList.remove('show'), 380);
  }

  private submitMove(move: DuelMove, btn?: HTMLButtonElement): void {
    this.locked = true;
    this.stopTimer();
    for (const b of this.buttons) {
      b.disabled = true;
      b.classList.toggle('selected', b === btn);
    }
    if (this.statusBanner) this.statusBanner.textContent = 'Ellenfélre várakozás...';
    navigator.vibrate?.(12);
    this.onMove(move);
  }

  private startRoundTimer(): void {
    this.stopTimer();
    this.locked = false;
    for (const b of this.buttons) {
      b.disabled = false;
      b.classList.remove('selected');
    }
    if (this.statusBanner) this.statusBanner.textContent = 'Válassz lépést!';

    this.roundDeadline = performance.now() + this.roundDurationMs;
    this.roundTimerId = window.setInterval(() => {
      const remaining = Math.max(0, this.roundDeadline - performance.now());
      const pct = (remaining / this.roundDurationMs) * 100;
      if (this.timerBar) this.timerBar.style.width = `${pct}%`;

      if (remaining <= 0 && !this.locked) {
        // Ha lejár a 4 mp, automatikusan védekezik
        this.submitMove('parry' as DuelMove);
      }
    }, 50);
  }

  private stopTimer(): void {
    if (this.roundTimerId !== null) {
      window.clearInterval(this.roundTimerId);
      this.roundTimerId = null;
    }
  }
}