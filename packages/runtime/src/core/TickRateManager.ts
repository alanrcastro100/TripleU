export interface TickRateConfig {
  /** Fixed ticks per second. Valid range: [15, 240]. Default: 60. */
  tickRate?: number;
  /** Maximum simulation ticks executed per advance() call. Valid range: [1, 60]. Default: 5. */
  maxCatchUpTicks?: number;
}

export interface TickStepInfo {
  readonly tick: number;
  readonly dt: number;
  readonly time: number;
}

export type TickCallback = (info: TickStepInfo) => void;

export class TickRateManager {
  readonly tickRate: number;
  readonly dt: number;
  readonly maxCatchUpTicks: number;

  private accumulator = 0;
  private _currentTick = 0;
  private _paused = false;

  constructor(config: TickRateConfig = {}) {
    const tickRate = config.tickRate ?? 60;
    const maxCatchUpTicks = config.maxCatchUpTicks ?? 5;

    if (!Number.isFinite(tickRate) || tickRate < 15 || tickRate > 240) {
      throw new RangeError(
        `tickRate must be a finite number in [15, 240], received ${String(tickRate)}`,
      );
    }
    if (
      !Number.isInteger(maxCatchUpTicks) ||
      maxCatchUpTicks < 1 ||
      maxCatchUpTicks > 60
    ) {
      throw new RangeError(
        `maxCatchUpTicks must be an integer in [1, 60], received ${String(maxCatchUpTicks)}`,
      );
    }

    this.tickRate = tickRate;
    this.dt = 1 / tickRate;
    this.maxCatchUpTicks = maxCatchUpTicks;
  }

  get currentTick(): number {
    return this._currentTick;
  }

  get simTime(): number {
    return this._currentTick * this.dt;
  }

  get alpha(): number {
    return this.accumulator / this.dt;
  }

  get paused(): boolean {
    return this._paused;
  }

  set paused(value: boolean) {
    this._paused = value;
  }

  advance(frameDeltaSec: number, onTick: TickCallback): number {
    if (!Number.isFinite(frameDeltaSec) || frameDeltaSec < 0) {
      throw new RangeError(
        `frameDeltaSec must be a finite non-negative number, received ${String(frameDeltaSec)}`,
      );
    }
    if (this._paused) {
      return 0;
    }

    this.accumulator += frameDeltaSec;

    // Small epsilon absorbs binary float drift (e.g., 144 * (1/144) = 0.9999999999999999)
    const eps = 1e-12;
    let ticksExecuted = 0;

    while (this.accumulator + eps >= this.dt && ticksExecuted < this.maxCatchUpTicks) {
      this.accumulator = Math.max(0, this.accumulator - this.dt);
      const tick = this._currentTick;
      const info: TickStepInfo = {
        tick,
        dt: this.dt,
        time: tick * this.dt,
      };
      this._currentTick += 1;
      ticksExecuted += 1;
      onTick(info);
    }

    // Discard excess catch-up debt to prevent spiral of death
    if (ticksExecuted >= this.maxCatchUpTicks && this.accumulator + eps >= this.dt) {
      this.accumulator = 0;
    }

    return ticksExecuted;
  }

  stepTicks(count: number, onTick: TickCallback): void {
    if (!Number.isInteger(count) || count < 0) {
      throw new RangeError(
        `count must be a non-negative integer, received ${String(count)}`,
      );
    }
    for (let i = 0; i < count; i++) {
      const tick = this._currentTick;
      const info: TickStepInfo = {
        tick,
        dt: this.dt,
        time: tick * this.dt,
      };
      this._currentTick += 1;
      onTick(info);
    }
  }

  reset(): void {
    this.accumulator = 0;
    this._currentTick = 0;
  }
}
