import { Graphics } from 'pixi.js';
import { Viewport } from '../render/Viewport';
import type { VisualNode } from '../types';

export class SelectionTool {
  public isBoxSelecting = false;

  private boxSelectStart = { x: 0, y: 0 };
  private boxSelectCurrent = { x: 0, y: 0 };

  private viewport: Viewport;
  private graphics: Graphics;
  private selectedNodes: Set<number>;

  constructor(
    viewport: Viewport,
    graphics: Graphics,
    selectedNodes: Set<number>,
  ) {
    this.viewport = viewport;
    this.graphics = graphics;
    this.selectedNodes = selectedNodes;
  }

  public startSelection(localPos: { x: number; y: number }) {
    this.isBoxSelecting = true;
    this.boxSelectStart = { x: localPos.x, y: localPos.y };
    this.boxSelectCurrent = { x: localPos.x, y: localPos.y };
  }

  public updateSelection(localPos: { x: number; y: number }) {
    if (!this.isBoxSelecting) return;
    this.boxSelectCurrent = { x: localPos.x, y: localPos.y };
  }

  public endSelection(visualNodes: Record<number, VisualNode>) {
    if (!this.isBoxSelecting) return;
    this.isBoxSelecting = false;
    this.graphics.clear();

    const minX = Math.min(this.boxSelectStart.x, this.boxSelectCurrent.x);
    const maxX = Math.max(this.boxSelectStart.x, this.boxSelectCurrent.x);
    const minY = Math.min(this.boxSelectStart.y, this.boxSelectCurrent.y);
    const maxY = Math.max(this.boxSelectStart.y, this.boxSelectCurrent.y);

    for (const [idStr, v] of Object.entries(visualNodes)) {
      const id = parseInt(idStr);
      const cx = v.container.x;
      const cy = v.container.y;
      if (cx < maxX && cx + 100 > minX && cy < maxY && cy + 60 > minY) {
        this.selectedNodes.add(id);
      }
    }
  }

  public draw() {
    this.graphics.clear();
    if (this.isBoxSelecting) {
      const minX = Math.min(this.boxSelectStart.x, this.boxSelectCurrent.x);
      const minY = Math.min(this.boxSelectStart.y, this.boxSelectCurrent.y);
      this.graphics.rect(
        minX,
        minY,
        Math.abs(this.boxSelectStart.x - this.boxSelectCurrent.x),
        Math.abs(this.boxSelectStart.y - this.boxSelectCurrent.y),
      );
      this.graphics.fill({ color: 0x2196f3, alpha: 0.2 });
      this.graphics.stroke({ width: 1, color: 0x2196f3 });
    }
  }
}
