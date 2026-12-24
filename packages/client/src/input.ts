import { createDefaultInput, type AmmoType, type PlayerInput } from '@naval-duel/shared';

export class InputController {
  private keys = new Set<string>();
  private sailState: 0 | 1 | 2 = 0;
  private ammoType: AmmoType = 'round';
  private pendingPort = false;
  private pendingStarboard = false;
  private lastSendMs = 0;

  public attach(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  public detach(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }

  public getInput(): PlayerInput {
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const turn: -1 | 0 | 1 = left && !right ? -1 : right && !left ? 1 : 0;

    return {
      turn,
      sailState: this.sailState,
      ammoType: this.ammoType,
      firePort: this.pendingPort,
      fireStarboard: this.pendingStarboard,
    };
  }

  public pollForSend(nowMs: number): PlayerInput | null {
    const hasFire = this.pendingPort || this.pendingStarboard;
    if (!hasFire && nowMs - this.lastSendMs < 50) {
      return null;
    }

    const input = this.getInput();
    this.pendingPort = false;
    this.pendingStarboard = false;
    this.lastSendMs = nowMs;
    return input;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    this.keys.add(e.code);

    if (e.code === 'KeyW' || e.code === 'ArrowUp') {
      if (this.sailState < 2) this.sailState = (this.sailState + 1) as 0 | 1 | 2;
    } else if (e.code === 'KeyS' || e.code === 'ArrowDown') {
      if (this.sailState > 0) this.sailState = (this.sailState - 1) as 0 | 1 | 2;
    } else if (e.code === 'KeyQ') {
      this.pendingPort = true;
    } else if (e.code === 'KeyE') {
      this.pendingStarboard = true;
    } else if (e.code === 'Digit1') {
      this.ammoType = 'round';
    } else if (e.code === 'Digit2') {
      this.ammoType = 'chain';
    } else if (e.code === 'Digit3') {
      this.ammoType = 'grape';
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };
}