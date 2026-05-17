import { Simulator } from 'core';
import type { Connection, PinRef, WiringState, VisualNode } from '../types';

export class WiringTool {
  public wiringState: WiringState | null = null;
  public hoveredPin: PinRef | null = null;

  private sim: Simulator;

  constructor(sim: Simulator) {
    this.sim = sim;
  }

  public removeConnectionToInput(
    connections: Connection[],
    toNode: number,
    toPin: number,
  ) {
    const idx = connections.findIndex(
      (c) => c.to === toNode && c.toPin === toPin && !c.isHidden,
    );
    if (idx !== -1) {
      const c = connections[idx];
      this.sim.remove_connection(c.from, c.fromPin, c.to, c.toPin);
      connections.splice(idx, 1);
    }
  }

  public startWiring(
    pin: PinRef,
    mousePos: { x: number; y: number },
    visualNodes: Record<number, VisualNode>,
    connections: Connection[],
  ) {
    if (pin.type === 'in') {
      const existingConnIndex = connections.findIndex(
        (c) =>
          c.to === pin.targetRustId && c.toPin === pin.pinIndex && !c.isHidden,
      );
      if (existingConnIndex !== -1) {
        const c = connections[existingConnIndex];
        let sourcePin: PinRef | null = null;
        for (const v of Object.values(visualNodes)) {
          const found = v.outPins.find(
            (p) => p.targetRustId === c.from && p.pinIndex === c.fromPin,
          );
          if (found) sourcePin = found;
        }
        if (sourcePin) {
          this.removeConnectionToInput(
            connections,
            pin.targetRustId,
            pin.pinIndex,
          );
          this.wiringState = { sourcePin, mousePos };
          return;
        }
      }
    }

    this.wiringState = { sourcePin: pin, mousePos };
  }

  public updateMouse(
    mousePos: { x: number; y: number },
    visualNodes: Record<number, VisualNode>,
  ) {
    if (this.wiringState) {
      this.wiringState.mousePos = mousePos;

      const SNAP_DISTANCE = 25;
      let closestDist = SNAP_DISTANCE;
      let closestPin: PinRef | null = null;

      const p1 = this.wiringState.sourcePin;

      for (const v of Object.values(visualNodes)) {
        const candidatePins = p1.type === 'out' ? v.inPins : v.outPins;

        for (const p2 of candidatePins) {
          if (p1.targetRustId === p2.targetRustId) continue;

          const dist = Math.hypot(
            mousePos.x - p2.globalX,
            mousePos.y - p2.globalY,
          );

          if (dist < closestDist) {
            closestDist = dist;
            closestPin = p2;
          }
        }
      }

      this.hoveredPin = closestPin;
    }
  }

  public completeWiring(connections: Connection[], saveHistory: () => void) {
    if (this.wiringState && this.hoveredPin) {
      const p1 = this.wiringState.sourcePin;
      const p2 = this.hoveredPin;

      if (p1.type !== p2.type && p1.targetRustId !== p2.targetRustId) {
        const outPin = p1.type === 'out' ? p1 : p2;
        const inPin = p1.type === 'in' ? p1 : p2;

        this.removeConnectionToInput(
          connections,
          inPin.targetRustId,
          inPin.pinIndex,
        );

        this.sim.add_connection(
          outPin.targetRustId,
          outPin.pinIndex,
          inPin.targetRustId,
          inPin.pinIndex,
        );

        connections.push({
          from: outPin.targetRustId,
          fromPin: outPin.pinIndex,
          to: inPin.targetRustId,
          toPin: inPin.pinIndex,
        });

        saveHistory();
      }
    }
    this.wiringState = null;
  }
}
