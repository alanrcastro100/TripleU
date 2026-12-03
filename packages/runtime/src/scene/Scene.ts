import { Camera } from "./Camera.js";
import { Node } from "./Node.js";

export class Scene extends Node {
  getActiveCamera(): Camera | null {
    let found: Camera | null = null;
    this.traversePreOrder((node) => {
      if (found === null && node instanceof Camera && node.active) {
        found = node;
      }
    });
    return found;
  }
}
