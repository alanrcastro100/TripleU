import { Node } from "./Node.js";

export abstract class Sound extends Node {
  busId: string;
  volume: number;

  constructor(id: string, name?: string, busId = "ch2", volume = 1) {
    super(id, name);
    this.busId = busId;
    this.volume = volume;
  }
}

export interface SoundBasicOptions {
  readonly busId?: string;
  readonly volume?: number;
  readonly loop?: boolean;
  readonly autoplay?: boolean;
}

export class SoundBasic extends Sound {
  assetId: string;
  loop: boolean;
  autoplay: boolean;

  constructor(
    id: string,
    name?: string,
    assetId = "",
    opts?: SoundBasicOptions,
  ) {
    super(id, name, opts?.busId ?? "ch2", opts?.volume ?? 1);
    this.assetId = assetId;
    this.loop = opts?.loop ?? false;
    this.autoplay = opts?.autoplay ?? false;
  }
}

export type SoundTransitionMode = "immediate" | "onClipEnd";

export interface SoundComplexStateConfig {
  readonly assetId: string;
  readonly loop?: boolean;
  readonly volume?: number;
  readonly onClipEnd?: string;
  readonly transitionMode?: SoundTransitionMode;
  readonly fadeMs?: number;
}

export interface SoundComplexOptions {
  readonly busId?: string;
  readonly volume?: number;
  readonly autoplay?: boolean;
  readonly initialState?: string;
  readonly states?: Readonly<Record<string, SoundComplexStateConfig>>;
}

export class SoundComplex extends Sound {
  autoplay: boolean;
  initialState: string | null;
  readonly states: Record<string, SoundComplexStateConfig> = {};

  constructor(id: string, name?: string, opts?: SoundComplexOptions) {
    super(id, name, opts?.busId ?? "ch1", opts?.volume ?? 1);
    this.autoplay = opts?.autoplay ?? false;
    this.initialState = opts?.initialState ?? null;
    if (opts?.states) {
      for (const [stateName, cfg] of Object.entries(opts.states)) {
        this.defineState(stateName, cfg);
      }
    }
  }

  defineState(name: string, config: SoundComplexStateConfig): void {
    if (!name || name.length === 0) {
      throw new RangeError("SoundComplex state name must be a non-empty string");
    }
    if (
      config.volume !== undefined &&
      (!Number.isFinite(config.volume) || config.volume < 0 || config.volume > 1)
    ) {
      throw new RangeError(
        `SoundComplex state "${name}" volume must be in [0, 1], received ${String(config.volume)}`,
      );
    }
    if (config.fadeMs !== undefined && (!Number.isFinite(config.fadeMs) || config.fadeMs < 0)) {
      throw new RangeError(
        `SoundComplex state "${name}" fadeMs must be >= 0, received ${String(config.fadeMs)}`,
      );
    }
    this.states[name] = { ...config };
  }
}
