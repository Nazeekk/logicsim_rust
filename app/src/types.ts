import { Graphics, Container } from 'pixi.js';
import { GateType, Simulator } from 'core';

export type Connection = {
  from: number;
  fromPin: number;
  to: number;
  toPin: number;
  isHidden?: boolean;
};

export type PinRef = {
  nodeId: number;
  pinIndex: number;
  type: 'in' | 'out';
  x: number;
  y: number;
  globalX: number;
  globalY: number;
  targetRustId: number;
};

export type WiringState = {
  sourcePin: PinRef;
  mousePos: { x: number; y: number };
};

export type VisualNode = {
  container: Container;
  inPins: PinRef[];
  outPins: PinRef[];
  type: GateType | string;
  label: string;
  customName?: string;
  inputsCount?: number;
  updateVisuals: () => void;
};

export type NodeSetupParams = {
  mainId: number;
  type: GateType | string;
  boxWidth: number;
  boxHeight: number;
  isMacro: boolean;
  container: Container;
  bg: Graphics;
  initialHexVal?: number;
};

export interface EditorContext {
  sim: Simulator;
  selectedNodes: Set<number>;
  hexValues: Record<number, number>;
  tunnelNames: Record<number, string>;
  saveHistoryState: () => void;
  updateTunnelConnections: () => void;
  checkHasDragged: () => boolean;
}
