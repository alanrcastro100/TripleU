import {
  Script,
  type CollisionEvent,
  type EntitySprite,
  type EntityTilingSprite,
  type ScriptContext,
} from "@tripleu/runtime";
import { Assets } from "../assets.gen.js";

export default class PlayerController extends Script<EntitySprite> {
  speed = 240;

  override onReady(ctx: ScriptContext): void {
    ctx.input.bind("left", ["ArrowLeft", "KeyA"]);
    ctx.input.bind("right", ["ArrowRight", "KeyD"]);
    ctx.input.bind("up", ["ArrowUp", "KeyW"]);
    ctx.input.bind("down", ["ArrowDown", "KeyS"]);

    ctx.events.on<CollisionEvent>("physics:enter", (ev) => {
      if (!ev.isTrigger && (ev.entityA === this.node.id || ev.entityB === this.node.id)) {
        ctx.audio.play(Assets.audio.bump, { bus: "sfx", volume: 0.35 });
      }
    });
  }

  override onTick(dt: number, ctx: ScriptContext): void {
    let dx = ctx.input.axis("left", "right");
    let dy = ctx.input.axis("up", "down");

    // Multi-touch / mouse steering when pointer is held down
    if (dx === 0 && dy === 0) {
      const activePointer = ctx.input.pointers.find((p) => p.down);
      if (activePointer) {
        const vx = activePointer.worldX - this.node.transform.x;
        const vy = activePointer.worldY - this.node.transform.y;
        const dist = Math.hypot(vx, vy);
        if (dist > 6) {
          dx = vx / dist;
          dy = vy / dist;
        }
      }
    }

    const len = Math.hypot(dx, dy);
    if (len > 0) {
      const nx = dx / len;
      const ny = dy / len;
      this.node.transform.x += nx * this.speed * dt;
      this.node.transform.y += ny * this.speed * dt;
      this.node.transform.rotation = Math.atan2(ny, nx);
    }

    // Subtle parallax scroll on background TilingSprite
    const bg = ctx.scenes.findById("bg_grid") as EntityTilingSprite | null;
    if (bg) {
      bg.tilePositionX += 12 * dt;
      bg.tilePositionY += 6 * dt;
    }
  }
}
