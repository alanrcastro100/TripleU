import { Node } from "./Node.js";

/** Base class for logic-only service nodes (no Transform2D, never rendered). */
export class CoreSys extends Node {
  constructor(id: string, name?: string) {
    super(id, name);
  }
}
