import { Viewport } from '../render/Viewport';
import type { VisualNode } from '../types';

export class NodeMover {
  private isDraggingGroup = false;
  private groupDragStartPos = { x: 0, y: 0 };
  private initialNodePositions = new Map<number, { x: number; y: number }>();
  private hasDragged = false;
  private viewport: Viewport;

  constructor(viewport: Viewport) {
    this.viewport = viewport;
  }

  public getHasDragged(): boolean {
    return this.hasDragged;
  }

  public startDrag(
    localPos: { x: number; y: number },
    selectedNodes: Set<number>,
    visualNodes: Record<number, VisualNode>,
  ) {
    this.isDraggingGroup = true;
    this.hasDragged = false;
    this.groupDragStartPos = { x: localPos.x, y: localPos.y };
    this.initialNodePositions.clear();

    for (const id of selectedNodes) {
      if (visualNodes[id]) {
        this.initialNodePositions.set(id, {
          x: visualNodes[id].container.x,
          y: visualNodes[id].container.y,
        });
      }
    }
  }

  public onPointerMove(
    localPos: { x: number; y: number },
    selectedNodes: Set<number>,
    visualNodes: Record<number, VisualNode>,
  ) {
    if (!this.isDraggingGroup) return;

    const dx = localPos.x - this.groupDragStartPos.x;
    const dy = localPos.y - this.groupDragStartPos.y;

    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
      this.hasDragged = true;
    }

    for (const id of selectedNodes) {
      const initialPos = this.initialNodePositions.get(id);
      if (initialPos && visualNodes[id]) {
        visualNodes[id].container.x =
          Math.round((initialPos.x + dx) / this.viewport.GRID_SIZE) *
          this.viewport.GRID_SIZE;
        visualNodes[id].container.y =
          Math.round((initialPos.y + dy) / this.viewport.GRID_SIZE) *
          this.viewport.GRID_SIZE;
      }
    }
  }

  public stopDrag(): boolean {
    if (!this.isDraggingGroup) return false;
    this.isDraggingGroup = false;
    this.initialNodePositions.clear();

    const didDrag = this.hasDragged;
    this.hasDragged = false;
    return didDrag;
  }
}
