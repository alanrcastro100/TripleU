import {
  EntitySprite,
  Script,
  type CollisionEvent,
  type CoreSysGridSeq,
  type EntityText,
  type ScriptContext,
} from "@tripleu/runtime";
import { Assets } from "../assets.gen.js";
import { LAYER_GEM, LAYER_PLAYER, LAYER_WALL } from "../project.js";

export default class GameController extends Script<CoreSysGridSeq> {
  private score = 0;
  private activeGemId: string | null = null;
  private readonly wallIndices = new Set<number>();

  override onReady(ctx: ScriptContext): void {
    const grid = this.node;

    // Build perimeter walls + interior obstacles using CoreSysGridSeq
    for (let i = 0; i < grid.totalCells; i++) {
      const cell = grid.indexToCell(i);
      const isBorder =
        cell.col === 0 ||
        cell.col === grid.cols - 1 ||
        cell.row === 0 ||
        cell.row === grid.rows - 1;
      const isPillar =
        (cell.col === 5 && (cell.row === 3 || cell.row === 5)) ||
        (cell.col === 10 && (cell.row === 3 || cell.row === 5));

      if (isBorder || isPillar) {
        this.wallIndices.add(i);
        const pos = grid.cellToWorld(cell, "center");
        ctx.scenes.spawn((id) => {
          const wall = new EntitySprite(id, `Wall_${i}`, Assets.textures.wall);
          wall.zIndex = 5;
          wall.transform.set({ x: pos.x, y: pos.y, anchorX: 0.5, anchorY: 0.5 });
          wall.collider = {
            shape: "box",
            width: grid.cellWidth,
            height: grid.cellHeight,
            isTrigger: false,
            isStatic: true,
            layer: LAYER_WALL,
            mask: LAYER_PLAYER,
          };
          return wall;
        });
      }
    }

    this.spawnGem(ctx);

    ctx.events.on<CollisionEvent>("physics:enter", (ev) => {
      if (!ev.isTrigger || !this.activeGemId) return;
      if (ev.entityA === this.activeGemId || ev.entityB === this.activeGemId) {
        const gem = ctx.scenes.findById(this.activeGemId);
        if (gem) {
          ctx.scenes.destroy(gem);
        }
        this.activeGemId = null;
        this.score += 10;
        ctx.audio.play(Assets.audio.pickup, { bus: "sfx", volume: 0.7 });

        const label = ctx.scenes.findById("hud_score") as EntityText | null;
        if (label) {
          label.text = `Score: ${this.score}`;
        }

        ctx.timers.afterTicks(8, () => this.spawnGem(ctx));
      }
    });
  }

  override onTick(dt: number, ctx: ScriptContext): void {
    if (!this.activeGemId) return;
    const gem = ctx.scenes.findById(this.activeGemId) as EntitySprite | null;
    if (gem) {
      gem.transform.rotation += 2.2 * dt;
    }
  }

  private spawnGem(ctx: ScriptContext): void {
    const grid = this.node;
    const freeIndices: number[] = [];
    for (let i = 0; i < grid.totalCells; i++) {
      if (!this.wallIndices.has(i)) {
        freeIndices.push(i);
      }
    }
    if (freeIndices.length === 0) return;

    const pickIdx = freeIndices[Math.floor(ctx.rng() * freeIndices.length)]!;
    const cell = grid.indexToCell(pickIdx);
    const pos = grid.cellToWorld(cell, "center");

    const gem = ctx.scenes.spawn((id) => {
      const sprite = new EntitySprite(id, "Gem", Assets.textures.gem);
      sprite.zIndex = 15;
      sprite.transform.set({ x: pos.x, y: pos.y, anchorX: 0.5, anchorY: 0.5 });
      sprite.collider = {
        shape: "circle",
        radius: 14,
        isTrigger: true,
        layer: LAYER_GEM,
        mask: LAYER_PLAYER,
      };
      return sprite;
    });

    this.activeGemId = gem.id;
  }
}
