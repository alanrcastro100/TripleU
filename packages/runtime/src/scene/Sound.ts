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
