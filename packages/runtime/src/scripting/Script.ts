import type { Node } from "../scene/Node.js";
import type { ScriptContext } from "./ScriptContext.js";

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export abstract class Script<TNode extends Node = Node> {
  /** Assigned by ScriptHost before onAttach. Never reassign in user code. */
  readonly node!: TNode;

  onAttach?(ctx: ScriptContext): void;
  onReady?(ctx: ScriptContext): void;
  onTick?(dt: number, ctx: ScriptContext): void;
  onDetach?(ctx: ScriptContext): void;
}

export type ScriptConstructor<TNode extends Node = Node> = new () => Script<TNode>;
