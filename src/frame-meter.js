// Use independent wall-clock intervals for HUD updates and FPS reporting.
// The old shared frame counter could reset before reaching five frames on
// slower devices, leaving the distance and score stuck indefinitely.
export class FrameMeter {
  constructor(hudInterval = 1 / 12) {
    this.hudInterval = hudInterval;
    this.reset();
  }
  reset() {
    this.hudElapsed = 0;
    this.fpsElapsed = 0;
    this.fpsFrames = 0;
  }
  record(elapsed) {
    if (!Number.isFinite(elapsed) || elapsed <= 0) return { refreshHud: false, fps: null };
    this.hudElapsed += elapsed;
    this.fpsElapsed += elapsed;
    this.fpsFrames++;
    const refreshHud = this.hudElapsed >= this.hudInterval - 1e-9;
    if (refreshHud) this.hudElapsed = 0;
    let fps = null;
    if (this.fpsElapsed >= 1 - 1e-9) {
      fps = Math.round(this.fpsFrames / this.fpsElapsed);
      this.fpsFrames = 0;
      this.fpsElapsed = 0;
    }
    return { refreshHud, fps };
  }
}
