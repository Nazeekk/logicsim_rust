import { Graphics } from 'pixi.js';
import { Simulator } from 'core';
import type { Connection, VisualNode, WiringState, PinRef } from '../types';

export class WireRenderer {
  public graphics: Graphics;

  constructor() {
    this.graphics = new Graphics();
  }

  private drawWire(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    color: number,
    width: number,
  ) {
    const midX = (startX + endX) / 2;
    this.graphics.moveTo(startX, startY);
    this.graphics.bezierCurveTo(midX, startY, midX, endY, endX, endY);
    this.graphics.stroke({ width, color });
  }

  public render(
    sim: Simulator,
    connections: Connection[],
    visualNodes: Record<number, VisualNode>,
    selectedNodes: Set<number>,
    wiringState: WiringState | null,
    hoveredPin: PinRef | null,
  ) {
    this.graphics.clear();

    for (const conn of connections) {
      if (conn.isHidden) continue;

      let outPin: PinRef | undefined;
      let inPin: PinRef | undefined;
      let visualNodeFromId: number | undefined;
      let visualNodeToId: number | undefined;

      for (const [idStr, v] of Object.entries(visualNodes)) {
        const vId = parseInt(idStr);
        if (!outPin) {
          const found = v.outPins.find(
            (p) => p.targetRustId === conn.from && p.pinIndex === conn.fromPin,
          );
          if (found) {
            outPin = found;
            visualNodeFromId = vId;
          }
        }
        if (!inPin) {
          const found = v.inPins.find(
            (p) => p.targetRustId === conn.to && p.pinIndex === conn.toPin,
          );
          if (found) {
            inPin = found;
            visualNodeToId = vId;
          }
        }
      }

      if (
        outPin &&
        inPin &&
        visualNodeFromId !== undefined &&
        visualNodeToId !== undefined
      ) {
        const val = sim.get_node_output(conn.from, conn.fromPin);

        let color = 0x555555;
        let width = 4;
        const isSelected =
          selectedNodes.has(visualNodeFromId) ||
          selectedNodes.has(visualNodeToId);

        if (isSelected) {
          color = 0xffffff;
          width = 6;
        } else if (val === 1 || val === 4294967295) {
          color = 0x4caf50;
          width = 4;
        } else if (val > 0) {
          color = 0x2196f3;
          width = 6;
        }

        this.drawWire(
          outPin.globalX,
          outPin.globalY,
          inPin.globalX,
          inPin.globalY,
          color,
          width,
        );
      }
    }

    if (wiringState) {
      const p1 = wiringState.sourcePin;
      let targetX = wiringState.mousePos.x;
      let targetY = wiringState.mousePos.y;

      if (hoveredPin) {
        targetX = hoveredPin.globalX;
        targetY = hoveredPin.globalY;
      }

      if (p1.type === 'out') {
        this.drawWire(p1.globalX, p1.globalY, targetX, targetY, 0xaaaaaa, 4);
      } else {
        this.drawWire(targetX, targetY, p1.globalX, p1.globalY, 0xaaaaaa, 4);
      }
    }
  }
}
