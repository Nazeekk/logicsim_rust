import { Application, Graphics, Text, Container } from 'pixi.js';
import { Simulator, GateType } from 'core';
import { type Blueprint } from './database';
import { HistoryManager } from './history';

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

export class Editor {
  public sim: Simulator;
  public app: Application;
  public camera: Container;
  private bgGrid: Graphics;
  private wiresGraphics: Graphics;
  private selectionGraphics: Graphics;

  public historyManager = new HistoryManager();

  public connections: Connection[] = [];
  public selectedNodes = new Set<number>();
  public tunnelNames: Record<number, string> = {};
  public hexValues: Record<number, number> = {};
  public macroRegistry: Record<string, Blueprint> = {};
  public visualNodes: Record<
    number,
    {
      container: Container;
      inPins: PinRef[];
      outPins: PinRef[];
      type: GateType | string;
      label: string;
      customName?: string;
      inputsCount?: number;
      updateVisuals: () => void;
    }
  > = {};

  private readonly GRID_SIZE = 20;

  private isPanning = false;
  private panStart = { x: 0, y: 0 };
  private isBoxSelecting = false;
  private boxSelectStart = { x: 0, y: 0 };
  private boxSelectCurrent = { x: 0, y: 0 };
  private isDraggingGroup = false;
  private groupDragStartPos = { x: 0, y: 0 };
  private initialNodePositions = new Map<number, { x: number; y: number }>();
  private hasDragged = false;

  private hoveredPin: PinRef | null = null;
  private wiringState: {
    sourcePin: PinRef;
    mousePos: { x: number; y: number };
  } | null = null;

  private lastClockTime = 0;
  private readonly CLOCK_INTERVAL = 500;

  public isActive = false;

  constructor(sim: Simulator, app: Application) {
    this.sim = sim;
    this.app = app;

    this.camera = new Container();
    this.app.stage.addChild(this.camera);

    this.bgGrid = new Graphics();
    this.app.stage.addChildAt(this.bgGrid, 0);
    this.wiresGraphics = new Graphics();
    this.camera.addChild(this.wiresGraphics);
    this.selectionGraphics = new Graphics();
    this.camera.addChild(this.selectionGraphics);

    this.setupEvents();
    this.setupTicker();
  }

  public clearWorkspace() {
    this.sim.clear();
    this.connections = [];
    this.selectedNodes.clear();
    this.wiringState = null;

    for (const id in this.visualNodes) {
      this.camera.removeChild(this.visualNodes[id].container);
      this.visualNodes[id].container.destroy({ children: true });
      delete this.visualNodes[id];
    }
    for (const id in this.tunnelNames) delete this.tunnelNames[id];
    for (const id in this.hexValues) delete this.hexValues[id];
  }

  public getStateString(): string {
    return JSON.stringify({
      macros: this.macroRegistry,
      nodes: Object.entries(this.visualNodes).map(([id, v]) => ({
        id: parseInt(id),
        type: v.type,
        x: v.container.x,
        y: v.container.y,
        label: v.label,
        customName: v.customName,
        tunnelName: this.tunnelNames[parseInt(id)],
        hexValue: this.hexValues[parseInt(id)],
        inputsCount: v.inputsCount,
      })),
      connections: this.connections.filter((c) => !c.isHidden),
    });
  }

  public saveHistoryState() {
    if (this.isActive) this.historyManager.push(this.getStateString());
  }

  public loadStateString(saved: string) {
    this.clearWorkspace();
    const state = JSON.parse(saved);
    this.macroRegistry = { ...this.macroRegistry, ...state.macros };

    const idMap = new Map<number, number>();
    for (const n of state.nodes) {
      const newId = this.createVisualNode(
        n.type,
        n.x,
        n.y,
        n.label,
        n.customName,
        n.tunnelName,
        n.hexValue,
        n.inputsCount,
      );
      idMap.set(n.id, newId);
    }
    for (const c of state.connections) {
      if (idMap.has(c.from) && idMap.has(c.to)) {
        this.sim.add_connection(
          idMap.get(c.from)!,
          c.fromPin,
          idMap.get(c.to)!,
          c.toPin,
        );
        this.connections.push({
          from: idMap.get(c.from)!,
          fromPin: c.fromPin,
          to: idMap.get(c.to)!,
          toPin: c.toPin,
        });
      }
    }
  }

  public createVisualNode(
    type: GateType | string,
    x: number,
    y: number,
    label: string,
    customName?: string,
    existingTunnelName?: string,
    initialHexVal?: number,
    inputsCount: number = 2,
  ): number {
    let blueprint: Blueprint | null = null;
    let isMacro = false;
    let mainId: number;

    if (typeof type === 'string' && type.startsWith('MACRO:')) {
      isMacro = true;
      blueprint = this.macroRegistry[type.split(':')[1]];
      mainId = this.sim.add_node(GateType.Bulb);
    } else {
      mainId = this.sim.add_node(type as GateType);
    }

    const container = new Container();
    container.x = Math.round(x / this.GRID_SIZE) * this.GRID_SIZE;
    container.y = Math.round(y / this.GRID_SIZE) * this.GRID_SIZE;
    container.eventMode = 'static';
    container.cursor = 'grab';

    container.on('pointerdown', (e) =>
      this.handleNodePointerDown(e, mainId, type, label, container),
    );

    const bg = new Graphics();
    container.addChild(bg);
    const inPins: PinRef[] = [];
    const outPins: PinRef[] = [];

    const createPin = (
      px: number,
      py: number,
      pinType: 'in' | 'out',
      pinIndex: number,
      targetRustId: number,
      pinLabel?: string,
    ) => {
      return this.createPinGraph(
        container,
        mainId,
        px,
        py,
        pinType,
        pinIndex,
        targetRustId,
        pinLabel,
      );
    };

    let boxWidth = 100;
    let boxHeight = 60;

    const isMultiInputGate =
      type === GateType.And || type === GateType.Or || type === GateType.Xor;
    let currentInputsCount = inputsCount;

    if (isMultiInputGate) {
      boxHeight = Math.max(60, currentInputsCount * 30);
      this.sim.resize_node_inputs(mainId, currentInputsCount);
    }

    if (isMacro && blueprint) {
      const instanceMap = new Map<number, number>();
      blueprint.nodes.forEach((n) => {
        let rustType = n.type;
        if (
          [
            GateType.Switch,
            GateType.Bulb,
            GateType.Clock,
            GateType.HexInput,
            GateType.HexDisplay,
          ].includes(rustType)
        )
          rustType = GateType.Tunnel;
        const realId = this.sim.add_node(rustType);
        instanceMap.set(n.localId, realId);
        if (n.inputsCount !== undefined)
          this.sim.resize_node_inputs(realId, n.inputsCount);
      });
      blueprint.connections.forEach((c) => {
        const fromReal = instanceMap.get(c.fromLocal)!;
        const toReal = instanceMap.get(c.toLocal)!;
        this.sim.add_connection(fromReal, c.fromPin, toReal, c.toPin);
        this.connections.push({
          from: fromReal,
          fromPin: c.fromPin,
          to: toReal,
          toPin: c.toPin,
          isHidden: true,
        });
      });
      boxHeight = Math.max(
        60,
        (Math.max(blueprint.inputs.length, blueprint.outputs.length) + 1) * 20,
      );
      blueprint.inputs.forEach((inp, idx) =>
        inPins.push(
          createPin(
            0,
            20 + idx * 20,
            'in',
            0,
            instanceMap.get(inp.localId)!,
            inp.name,
          ),
        ),
      );
      blueprint.outputs.forEach((out, idx) =>
        outPins.push(
          createPin(
            boxWidth,
            20 + idx * 20,
            'out',
            0,
            instanceMap.get(out.localId)!,
            out.name,
          ),
        ),
      );
    } else {
      if (type === GateType.Tunnel) {
        inPins.push(createPin(0, 30, 'in', 0, mainId));
        outPins.push(createPin(100, 30, 'out', 0, mainId));
        this.tunnelNames[mainId] = existingTunnelName || 'A';
        this.updateTunnelConnections();
      } else if (isMultiInputGate) {
        const pinSpacing = boxHeight / (currentInputsCount + 1);
        for (let i = 0; i < currentInputsCount; i++) {
          inPins.push(createPin(0, pinSpacing * (i + 1), 'in', i, mainId));
        }
        outPins.push(createPin(100, boxHeight / 2, 'out', 0, mainId));
      } else if (type === GateType.Not) {
        inPins.push(createPin(0, 30, 'in', 0, mainId));
        outPins.push(createPin(100, 30, 'out', 0, mainId));
      } else if (
        type === GateType.Switch ||
        type === GateType.Clock ||
        type === GateType.HexInput
      ) {
        outPins.push(createPin(100, 30, 'out', 0, mainId));
      } else if (type === GateType.Bulb || type === GateType.HexDisplay) {
        inPins.push(createPin(0, 30, 'in', 0, mainId));
      }
    }

    if (
      type !== GateType.Tunnel &&
      type !== GateType.HexInput &&
      type !== GateType.HexDisplay
    ) {
      const text = new Text({
        text: customName || label,
        style: { fill: 0xffffff, fontSize: 16, fontWeight: 'bold' },
      });
      text.anchor.set(0.5);
      text.position.set(boxWidth / 2, boxHeight / 2);
      container.addChild(text);
    }

    this.setupNodeVisuals(
      mainId,
      type,
      label,
      customName,
      container,
      bg,
      boxWidth,
      boxHeight,
      isMacro,
      initialHexVal,
    );

    this.visualNodes[mainId].inPins = inPins;
    this.visualNodes[mainId].outPins = outPins;
    this.visualNodes[mainId].inputsCount = currentInputsCount;
    this.camera.addChild(container);
    return mainId;
  }

  private handleNodePointerDown(
    e: any,
    mainId: number,
    type: any,
    label: string,
    container: Container,
  ) {
    if (e.target instanceof HTMLInputElement) return;
    e.stopPropagation();

    if (
      e.button === 2 &&
      (type === GateType.And || type === GateType.Or || type === GateType.Xor)
    ) {
      const currentCount = this.visualNodes[mainId].inputsCount || 2;
      const inputStr = prompt(
        'Введіть кількість входів (2-16):',
        currentCount.toString(),
      );
      if (inputStr !== null) {
        let newCount = parseInt(inputStr);
        if (
          !isNaN(newCount) &&
          newCount >= 2 &&
          newCount <= 16 &&
          newCount !== currentCount
        ) {
          const outConns = this.connections.filter((c) => c.from === mainId);
          const inConns = this.connections.filter((c) => c.to === mainId);

          const oldX = this.visualNodes[mainId].container.x;
          const oldY = this.visualNodes[mainId].container.y;

          this.deleteNode(mainId);

          const newId = this.createVisualNode(
            type,
            oldX,
            oldY,
            label,
            undefined,
            undefined,
            undefined,
            newCount,
          );

          for (const c of outConns) {
            this.sim.add_connection(newId, c.fromPin, c.to, c.toPin);
            this.connections.push({
              from: newId,
              fromPin: c.fromPin,
              to: c.to,
              toPin: c.toPin,
              isHidden: c.isHidden,
            });
          }

          for (const c of inConns) {
            if (c.toPin < newCount) {
              this.sim.add_connection(c.from, c.fromPin, newId, c.toPin);
              this.connections.push({
                from: c.from,
                fromPin: c.fromPin,
                to: newId,
                toPin: c.toPin,
                isHidden: c.isHidden,
              });
            }
          }

          this.saveHistoryState();
        }
      }
      return;
    }

    if (
      e.button === 2 &&
      [
        GateType.Switch,
        GateType.Bulb,
        GateType.Clock,
        GateType.HexInput,
        GateType.HexDisplay,
      ].includes(type)
    ) {
      const newName = prompt(
        'Введіть назву для цього піна:',
        this.visualNodes[mainId].customName || '',
      );
      if (newName !== null) {
        this.visualNodes[mainId].customName = newName;
        this.visualNodes[mainId].label = newName || label;
        const textEl = container.children.find(
          (c) => c instanceof Text,
        ) as Text;
        if (textEl) textEl.text = this.visualNodes[mainId].label;
        this.saveHistoryState();
      }
      return;
    }

    if (e.button !== 0) return;
    if (!e.shiftKey && !this.selectedNodes.has(mainId))
      this.selectedNodes.clear();
    this.selectedNodes.add(mainId);

    this.isDraggingGroup = true;
    this.hasDragged = false;
    this.groupDragStartPos = this.camera.toLocal(e.global);
    this.initialNodePositions.clear();
    for (const id of this.selectedNodes)
      this.initialNodePositions.set(id, {
        x: this.visualNodes[id].container.x,
        y: this.visualNodes[id].container.y,
      });
  }

  private createPinGraph(
    container: Container,
    mainId: number,
    px: number,
    py: number,
    pinType: 'in' | 'out',
    pinIndex: number,
    targetRustId: number,
    pinLabel?: string,
  ) {
    const pinGraph = new Graphics();
    pinGraph.circle(0, 0, 8);
    pinGraph.fill(0xaaaaaa);
    pinGraph.position.set(px, py);
    pinGraph.eventMode = 'static';
    pinGraph.cursor = 'crosshair';
    const pinRef: PinRef = {
      nodeId: mainId,
      pinIndex,
      type: pinType,
      x: px,
      y: py,
      globalX: 0,
      globalY: 0,
      targetRustId,
    };

    pinGraph.on('pointerenter', () => {
      this.hoveredPin = pinRef;
      pinGraph.scale.set(1.5);
    });
    pinGraph.on('pointerleave', () => {
      this.hoveredPin = null;
      pinGraph.scale.set(1);
    });
    pinGraph.on('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      if (pinType === 'in') {
        const existingConnIndex = this.connections.findIndex(
          (c) => c.to === targetRustId && c.toPin === pinIndex && !c.isHidden,
        );
        if (existingConnIndex !== -1) {
          const c = this.connections[existingConnIndex];
          let sourcePin: PinRef | null = null;
          for (const v of Object.values(this.visualNodes)) {
            const found = v.outPins.find(
              (p) => p.targetRustId === c.from && p.pinIndex === c.fromPin,
            );
            if (found) sourcePin = found;
          }
          if (sourcePin) {
            this.removeConnectionToInput(targetRustId, pinIndex);
            this.wiringState = {
              sourcePin,
              mousePos: this.camera.toLocal(e.global),
            };
            return;
          }
        }
      }
      this.wiringState = {
        sourcePin: pinRef,
        mousePos: this.camera.toLocal(e.global),
      };
    });

    container.addChild(pinGraph);
    if (pinLabel) {
      const text = new Text({
        text: pinLabel,
        style: { fill: 0xffffff, fontSize: 12 },
      });
      text.anchor.set(pinType === 'in' ? 0 : 1, 0.5);
      text.position.set(pinType === 'in' ? px + 12 : px - 12, py);
      container.addChild(text);
    }
    return pinRef;
  }

  private setupNodeVisuals(
    mainId: number,
    type: any,
    label: string,
    customName: string | undefined,
    container: Container,
    bg: Graphics,
    boxWidth: number,
    boxHeight: number,
    isMacro: boolean,
    initialHexVal?: number,
  ) {
    this.visualNodes[mainId] = {
      container,
      inPins: [],
      outPins: [],
      type,
      label,
      customName,
      updateVisuals: () => {},
    };

    if (type === GateType.Switch) {
      let isOn = false;
      container.on('pointerup', (e) => {
        if (e.button === 2) return;
        if (!this.hasDragged && !e.shiftKey) {
          isOn = !isOn;
          this.sim.set_node_value(mainId, isOn ? 1 : 0);
        }
      });
      this.visualNodes[mainId].updateVisuals = () => {
        bg.clear();
        bg.roundRect(0, 0, boxWidth, boxHeight, 8);
        bg.fill(isOn ? 0x4caf50 : 0x333333);
        bg.stroke({
          width: 2,
          color: this.selectedNodes.has(mainId) ? 0xffeb3b : 0x555555,
        });
      };
    } else if (type === GateType.Bulb) {
      this.visualNodes[mainId].updateVisuals = () => {
        const isLit = this.sim.get_node_input(mainId, 0) > 0;
        bg.clear();
        bg.roundRect(0, 0, boxWidth, boxHeight, 8);
        bg.fill(isLit ? 0xffc107 : 0x333333);
        bg.stroke({
          width: 2,
          color: this.selectedNodes.has(mainId)
            ? 0xffeb3b
            : isLit
              ? 0xffea00
              : 0x555555,
        });
      };
    } else if (type === GateType.Clock) {
      this.visualNodes[mainId].updateVisuals = () => {
        const isHigh = this.sim.get_node_output(mainId, 0) > 0;
        bg.clear();
        bg.roundRect(0, 0, boxWidth, boxHeight, 8);
        bg.fill(isHigh ? 0xff9800 : 0x333333);
        bg.stroke({
          width: 2,
          color: this.selectedNodes.has(mainId) ? 0xffeb3b : 0x555555,
        });
      };
    } else if (type === GateType.HexInput) {
      this.hexValues[mainId] = initialHexVal || 0;
      this.sim.set_node_value(mainId, this.hexValues[mainId]);
      const input = document.createElement('input');
      input.type = 'text';
      input.value = this.hexValues[mainId].toString(16).toUpperCase();
      input.style.position = 'absolute';
      input.style.width = '70px';
      input.style.height = '20px';
      input.style.textAlign = 'center';
      input.style.background = '#000';
      input.style.color = '#fff';
      input.style.border = '1px solid #555';
      input.style.borderRadius = '4px';
      input.style.outline = 'none';
      input.style.transform = 'translate(-50%, -50%)';
      input.style.fontFamily = 'monospace';
      document.getElementById('app')!.appendChild(input);
      input.addEventListener('change', (e) => {
        let val = parseInt((e.target as HTMLInputElement).value, 16);
        if (isNaN(val)) val = 0;
        this.hexValues[mainId] = val;
        this.sim.set_node_value(mainId, val);
        this.saveHistoryState();
      });
      this.visualNodes[mainId].updateVisuals = () => {
        bg.clear();
        bg.roundRect(0, 0, boxWidth, boxHeight, 8);
        bg.fill(0x3f51b5);
        bg.stroke({
          width: 2,
          color: this.selectedNodes.has(mainId) ? 0xffeb3b : 0x555555,
        });
        const globalPos = container.toGlobal({ x: 50, y: 30 });
        input.style.left = `${globalPos.x}px`;
        input.style.top = `${globalPos.y}px`;
        if (!this.visualNodes[mainId]) input.remove();
      };
      const originalDestroy = container.destroy.bind(container);
      container.destroy = (options) => {
        input.remove();
        originalDestroy(options);
      };
    } else if (type === GateType.HexDisplay) {
      const hexText = new Text({
        text: '0',
        style: {
          fill: 0xffffff,
          fontSize: 20,
          fontWeight: 'bold',
          fontFamily: 'monospace',
        },
      });
      hexText.anchor.set(0.5);
      hexText.position.set(boxWidth / 2, boxHeight / 2);
      container.addChild(hexText);
      this.visualNodes[mainId].updateVisuals = () => {
        const val = this.sim.get_node_input(mainId, 0);
        hexText.text = '0x' + val.toString(16).toUpperCase();
        bg.clear();
        bg.roundRect(0, 0, boxWidth, boxHeight, 8);
        bg.fill(0x607d8b);
        bg.stroke({
          width: 2,
          color: this.selectedNodes.has(mainId) ? 0xffeb3b : 0x555555,
        });
      };
    } else if (type === GateType.Tunnel) {
      const input = document.createElement('input');
      input.type = 'text';
      input.value = this.tunnelNames[mainId];
      input.style.position = 'absolute';
      input.style.width = '60px';
      input.style.height = '20px';
      input.style.textAlign = 'center';
      input.style.background = '#000';
      input.style.color = '#fff';
      input.style.border = '1px solid #555';
      input.style.borderRadius = '4px';
      input.style.outline = 'none';
      input.style.transform = 'translate(-50%, -50%)';
      document.getElementById('app')!.appendChild(input);
      input.addEventListener('change', (e) => {
        this.tunnelNames[mainId] = (e.target as HTMLInputElement).value;
        this.updateTunnelConnections();
        this.saveHistoryState();
      });
      this.visualNodes[mainId].updateVisuals = () => {
        const hasSignal = this.sim.get_node_output(mainId, 0) > 0;
        bg.clear();
        bg.roundRect(0, 0, boxWidth, boxHeight, 8);
        bg.fill(hasSignal ? 0x2196f3 : 0x114670);
        bg.stroke({
          width: 2,
          color: this.selectedNodes.has(mainId) ? 0xffeb3b : 0x555555,
        });
        const globalPos = container.toGlobal({ x: 50, y: 30 });
        input.style.left = `${globalPos.x}px`;
        input.style.top = `${globalPos.y}px`;
        if (!this.visualNodes[mainId]) input.remove();
      };
      const originalDestroy = container.destroy.bind(container);
      container.destroy = (options) => {
        input.remove();
        originalDestroy(options);
      };
    } else {
      this.visualNodes[mainId].updateVisuals = () => {
        bg.clear();
        bg.roundRect(0, 0, boxWidth, boxHeight, 8);
        bg.fill(isMacro ? 0x4a148c : 0x333333);
        bg.stroke({
          width: 2,
          color: this.selectedNodes.has(mainId) ? 0xffeb3b : 0x555555,
        });
      };
    }
  }

  public deleteNode(id: number) {
    const relatedConnections = this.connections.filter(
      (c) => c.from === id || c.to === id,
    );
    for (const conn of relatedConnections)
      this.removeConnectionToInput(conn.to, conn.toPin);
    this.sim.remove_node(id);
    if (this.visualNodes[id]) {
      this.camera.removeChild(this.visualNodes[id].container);
      this.visualNodes[id].container.destroy({ children: true });
      delete this.visualNodes[id];
    }
    if (this.tunnelNames[id] !== undefined) {
      delete this.tunnelNames[id];
      this.updateTunnelConnections();
    }
    if (this.hexValues[id] !== undefined) delete this.hexValues[id];
  }

  private removeConnectionToInput(toNode: number, toPin: number) {
    const idx = this.connections.findIndex(
      (c) => c.to === toNode && c.toPin === toPin && !c.isHidden,
    );
    if (idx !== -1) {
      const c = this.connections[idx];
      this.sim.remove_connection(c.from, c.fromPin, c.to, c.toPin);
      this.connections.splice(idx, 1);
    }
  }

  private updateTunnelConnections() {
    for (let i = this.connections.length - 1; i >= 0; i--) {
      if (this.connections[i].isHidden) {
        this.sim.remove_connection(
          this.connections[i].from,
          this.connections[i].fromPin,
          this.connections[i].to,
          this.connections[i].toPin,
        );
        this.connections.splice(i, 1);
      }
    }
    const groups: Record<string, number[]> = {};
    for (const [idStr, name] of Object.entries(this.tunnelNames)) {
      if (!name) continue;
      if (!groups[name]) groups[name] = [];
      groups[name].push(parseInt(idStr));
    }
    for (const name in groups) {
      const ids = groups[name];
      if (ids.length > 1) {
        for (let i = 0; i < ids.length; i++) {
          for (let j = 0; j < ids.length; j++) {
            if (i !== j) {
              this.sim.add_connection(ids[i], 0, ids[j], 0);
              this.connections.push({
                from: ids[i],
                fromPin: 0,
                to: ids[j],
                toPin: 0,
                isHidden: true,
              });
            }
          }
        }
      }
    }
  }

  private setupEvents() {
    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = this.app.screen;

    this.app.stage.on('wheel', (e) => {
      if (!this.isActive) return;
      const direction = e.deltaY > 0 ? 1 / 1.1 : 1.1;
      const localPos = this.camera.toLocal(e.global);
      this.camera.scale.x *= direction;
      this.camera.scale.y *= direction;
      this.camera.x = e.global.x - localPos.x * this.camera.scale.x;
      this.camera.y = e.global.y - localPos.y * this.camera.scale.y;
    });

    this.app.stage.on('pointerdown', (e) => {
      if (!this.isActive || e.target instanceof HTMLInputElement) return;
      if (e.button === 1) {
        this.isPanning = true;
        this.panStart = {
          x: e.global.x - this.camera.x,
          y: e.global.y - this.camera.y,
        };
        this.app.canvas.style.cursor = 'grabbing';
        return;
      }
      if (e.button === 0 && e.target === this.app.stage) {
        if (!e.shiftKey) this.selectedNodes.clear();
        this.isBoxSelecting = true;
        const localPos = this.camera.toLocal(e.global);
        this.boxSelectStart = { x: localPos.x, y: localPos.y };
        this.boxSelectCurrent = { x: localPos.x, y: localPos.y };
      }
    });

    this.app.stage.on('pointermove', (e) => {
      if (!this.isActive) return;
      if (this.isPanning) {
        this.camera.x = e.global.x - this.panStart.x;
        this.camera.y = e.global.y - this.panStart.y;
        return;
      }
      if (this.isBoxSelecting) {
        const localPos = this.camera.toLocal(e.global);
        this.boxSelectCurrent = { x: localPos.x, y: localPos.y };
        return;
      }
      if (this.isDraggingGroup) {
        const localPos = this.camera.toLocal(e.global);
        const dx = localPos.x - this.groupDragStartPos.x;
        const dy = localPos.y - this.groupDragStartPos.y;
        if (Math.abs(dx) > 5 || Math.abs(dy) > 5) this.hasDragged = true;
        for (const id of this.selectedNodes) {
          const initialPos = this.initialNodePositions.get(id);
          if (initialPos && this.visualNodes[id]) {
            this.visualNodes[id].container.x =
              Math.round((initialPos.x + dx) / this.GRID_SIZE) * this.GRID_SIZE;
            this.visualNodes[id].container.y =
              Math.round((initialPos.y + dy) / this.GRID_SIZE) * this.GRID_SIZE;
          }
        }
      }
      if (this.wiringState)
        this.wiringState.mousePos = this.camera.toLocal(e.global);
    });

    this.app.stage.on('pointerup', () => {
      if (!this.isActive) return;
      if (this.isPanning) {
        this.isPanning = false;
        this.app.canvas.style.cursor = 'default';
      }
      if (this.isDraggingGroup) {
        this.isDraggingGroup = false;
        this.initialNodePositions.clear();
        if (this.hasDragged) {
          this.saveHistoryState();
          this.hasDragged = false;
        }
      }
      if (this.isBoxSelecting) {
        this.isBoxSelecting = false;
        this.selectionGraphics.clear();
        const minX = Math.min(this.boxSelectStart.x, this.boxSelectCurrent.x);
        const maxX = Math.max(this.boxSelectStart.x, this.boxSelectCurrent.x);
        const minY = Math.min(this.boxSelectStart.y, this.boxSelectCurrent.y);
        const maxY = Math.max(this.boxSelectStart.y, this.boxSelectCurrent.y);
        for (const idStr in this.visualNodes) {
          const id = parseInt(idStr);
          const v = this.visualNodes[id];
          const cx = v.container.x;
          const cy = v.container.y;
          if (cx < maxX && cx + 100 > minX && cy < maxY && cy + 60 > minY)
            this.selectedNodes.add(id);
        }
      }
      if (this.wiringState && this.hoveredPin) {
        const p1 = this.wiringState.sourcePin;
        const p2 = this.hoveredPin;
        if (p1.type !== p2.type && p1.targetRustId !== p2.targetRustId) {
          const outPin = p1.type === 'out' ? p1 : p2;
          const inPin = p1.type === 'in' ? p1 : p2;
          this.removeConnectionToInput(inPin.targetRustId, inPin.pinIndex);
          this.sim.add_connection(
            outPin.targetRustId,
            outPin.pinIndex,
            inPin.targetRustId,
            inPin.pinIndex,
          );
          this.connections.push({
            from: outPin.targetRustId,
            fromPin: outPin.pinIndex,
            to: inPin.targetRustId,
            toPin: inPin.pinIndex,
          });
          this.saveHistoryState();
        }
      }
      this.wiringState = null;
    });

    document.addEventListener('keydown', (e) => {
      if (!this.isActive || e.target instanceof HTMLInputElement) return;
      if (e.ctrlKey || e.metaKey) {
        if (e.key === 'z' || e.key === 'Z') {
          e.preventDefault();
          const state = e.shiftKey
            ? this.historyManager.redo()
            : this.historyManager.undo();
          if (state) this.loadStateString(state);
          return;
        }
        if (e.key === 'y' || e.key === 'Y') {
          e.preventDefault();
          const state = this.historyManager.redo();
          if (state) this.loadStateString(state);
          return;
        }
        if (e.key === 'd' || e.key === 'D') {
          e.preventDefault();
          if (this.selectedNodes.size === 0) return;

          const visualIdMap = new Map<number, number>();
          const rustIdMap = new Map<number, number>();
          const newSelectedNodes = new Set<number>();

          for (const oldId of this.selectedNodes) {
            const oldNode = this.visualNodes[oldId];
            if (!oldNode) continue;

            const newX = oldNode.container.x + 40;
            const newY = oldNode.container.y + 40;

            let typeToCreate = oldNode.type;
            if (
              typeof oldNode.type === 'string' &&
              oldNode.type.startsWith('MACRO:')
            ) {
              typeToCreate = oldNode.type;
            }

            const newVisualId = this.createVisualNode(
              typeToCreate,
              newX,
              newY,
              oldNode.label,
              oldNode.customName,
              this.tunnelNames[oldId],
              this.hexValues[oldId],
              oldNode.inputsCount,
            );

            visualIdMap.set(oldId, newVisualId);
            newSelectedNodes.add(newVisualId);

            const newNode = this.visualNodes[newVisualId];

            oldNode.inPins.forEach((oldPin, idx) => {
              rustIdMap.set(
                oldPin.targetRustId,
                newNode.inPins[idx].targetRustId,
              );
            });
            oldNode.outPins.forEach((oldPin, idx) => {
              rustIdMap.set(
                oldPin.targetRustId,
                newNode.outPins[idx].targetRustId,
              );
            });
          }

          const connectionsToDuplicate = this.connections.filter(
            (c) => rustIdMap.has(c.from) && rustIdMap.has(c.to) && !c.isHidden,
          );

          for (const oldConn of connectionsToDuplicate) {
            const newFromRustId = rustIdMap.get(oldConn.from)!;
            const newToRustId = rustIdMap.get(oldConn.to)!;

            this.sim.add_connection(
              newFromRustId,
              oldConn.fromPin,
              newToRustId,
              oldConn.toPin,
            );
            this.connections.push({
              from: newFromRustId,
              fromPin: oldConn.fromPin,
              to: newToRustId,
              toPin: oldConn.toPin,
            });
          }

          this.selectedNodes = newSelectedNodes;

          this.saveHistoryState();
          return;
        }
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (this.selectedNodes.size > 0) {
          for (const id of this.selectedNodes) this.deleteNode(id);
          this.selectedNodes.clear();
          this.saveHistoryState();
        }
      }
    });

    this.app.canvas.addEventListener('dragover', (e) => e.preventDefault());
    this.app.canvas.addEventListener('drop', (e) => {
      if (!this.isActive) return;
      e.preventDefault();
      const typeString = e.dataTransfer?.getData('text/plain');
      if (!typeString) return;
      const rect = this.app.canvas.getBoundingClientRect();
      const localPos = this.camera.toLocal({
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      });
      if (typeString.startsWith('MACRO:')) {
        const macroId = typeString.split(':')[1];
        const macroName = this.macroRegistry[macroId]?.name || macroId;

        this.createVisualNode(
          typeString,
          localPos.x - 50,
          localPos.y - 30,
          macroName,
        );
        this.saveHistoryState();
        return;
      }
      let gateType: GateType;
      switch (typeString) {
        case 'Switch':
          gateType = GateType.Switch;
          break;
        case 'Bulb':
          gateType = GateType.Bulb;
          break;
        case 'And':
          gateType = GateType.And;
          break;
        case 'Or':
          gateType = GateType.Or;
          break;
        case 'Not':
          gateType = GateType.Not;
          break;
        case 'Xor':
          gateType = GateType.Xor;
          break;
        case 'Tunnel':
          gateType = GateType.Tunnel;
          break;
        case 'Clock':
          gateType = GateType.Clock;
          break;
        case 'HexInput':
          gateType = GateType.HexInput;
          break;
        case 'HexDisplay':
          gateType = GateType.HexDisplay;
          break;
        default:
          return;
      }
      this.createVisualNode(
        gateType,
        localPos.x - 50,
        localPos.y - 30,
        typeString.toUpperCase(),
      );
      this.saveHistoryState();
    });
  }

  private drawBackgroundGrid() {
    this.bgGrid.clear();
    const scaledGrid = this.GRID_SIZE * this.camera.scale.x;
    this.bgGrid.stroke({ width: 1, color: 0x333333, alpha: 0.5 });
    const offsetX = this.camera.x % scaledGrid;
    const offsetY = this.camera.y % scaledGrid;
    for (let x = offsetX; x < this.app.screen.width; x += scaledGrid) {
      this.bgGrid.moveTo(x, 0);
      this.bgGrid.lineTo(x, this.app.screen.height);
    }
    for (let y = offsetY; y < this.app.screen.height; y += scaledGrid) {
      this.bgGrid.moveTo(0, y);
      this.bgGrid.lineTo(this.app.screen.width, y);
    }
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
    this.wiresGraphics.moveTo(startX, startY);
    this.wiresGraphics.bezierCurveTo(midX, startY, midX, endY, endX, endY);
    this.wiresGraphics.stroke({ width, color });
  }

  private setupTicker() {
    this.app.ticker.add(() => {
      if (!this.isActive) return;
      this.drawBackgroundGrid();

      const now = Date.now();
      if (now - this.lastClockTime > this.CLOCK_INTERVAL) {
        this.sim.tick_clocks();
        this.lastClockTime = now;
      }
      this.sim.update_until_stable();

      for (const id in this.visualNodes) {
        this.visualNodes[id].updateVisuals();
        const node = this.visualNodes[id];
        node.inPins.forEach((p) => {
          p.globalX = node.container.x + p.x;
          p.globalY = node.container.y + p.y;
        });
        node.outPins.forEach((p) => {
          p.globalX = node.container.x + p.x;
          p.globalY = node.container.y + p.y;
        });
      }

      this.wiresGraphics.clear();
      for (const conn of this.connections) {
        if (conn.isHidden) continue;
        let outPin: PinRef | undefined;
        let inPin: PinRef | undefined;
        let visualNodeFromId: number | undefined;
        let visualNodeToId: number | undefined;

        for (const [idStr, v] of Object.entries(this.visualNodes)) {
          const vId = parseInt(idStr);
          if (!outPin) {
            const found = v.outPins.find(
              (p) =>
                p.targetRustId === conn.from && p.pinIndex === conn.fromPin,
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
          const val = this.sim.get_node_output(conn.from, conn.fromPin);

          let color = 0x555555;
          let width = 4;

          const isSelected =
            this.selectedNodes.has(visualNodeFromId) ||
            this.selectedNodes.has(visualNodeToId);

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
      if (this.wiringState) {
        const p1 = this.wiringState.sourcePin;
        let targetX = this.wiringState.mousePos.x;
        let targetY = this.wiringState.mousePos.y;

        const SNAP_DISTANCE = 20;
        let closestDist = SNAP_DISTANCE;

        for (const v of Object.values(this.visualNodes)) {
          const candidatePins = p1.type === 'out' ? v.inPins : v.outPins;
          for (const p2 of candidatePins) {
            if (p1.targetRustId === p2.targetRustId) continue;

            const dist = Math.hypot(targetX - p2.globalX, targetY - p2.globalY);
            if (dist < closestDist) {
              closestDist = dist;
              targetX = p2.globalX;
              targetY = p2.globalY;
              this.hoveredPin = p2;
            }
          }
        }

        if (closestDist === SNAP_DISTANCE) {
          this.hoveredPin = null;
        }

        if (p1.type === 'out')
          this.drawWire(p1.globalX, p1.globalY, targetX, targetY, 0xaaaaaa, 4);
        else
          this.drawWire(targetX, targetY, p1.globalX, p1.globalY, 0xaaaaaa, 4);
      }

      this.selectionGraphics.clear();
      if (this.isBoxSelecting) {
        const minX = Math.min(this.boxSelectStart.x, this.boxSelectCurrent.x);
        const minY = Math.min(this.boxSelectStart.y, this.boxSelectCurrent.y);
        this.selectionGraphics.rect(
          minX,
          minY,
          Math.abs(this.boxSelectStart.x - this.boxSelectCurrent.x),
          Math.abs(this.boxSelectStart.y - this.boxSelectCurrent.y),
        );
        this.selectionGraphics.fill({ color: 0x2196f3, alpha: 0.2 });
        this.selectionGraphics.stroke({ width: 1, color: 0x2196f3 });
      }
    });
  }
}
