import { Application, Graphics, Text, Container } from 'pixi.js';
import { Simulator, GateType } from 'core';
import type { Blueprint } from './database';
import { HistoryManager } from './core/HistoryManager';
import { Viewport } from './render/Viewport';
import { WireRenderer } from './render/WireRenderer';
import type { Connection, PinRef, VisualNode } from './types';
import { SelectionTool } from './interaction/SelectionTool';
import { NodeMover } from './interaction/NodeMover';
import { setupNodeVisuals } from './render/NodeVisuals';
import { WiringTool } from './interaction/WiringTool';
import { SimulationManager } from './core/SimulationManager';
import { ContextMenu } from './interaction/ContextMenu';
import { instantiateMacroLogic } from './core/MacroManager';

export class Editor {
  public app: Application;
  public viewport: Viewport;
  public simManager: SimulationManager;
  private wireRenderer: WireRenderer;
  private selectionGraphics: Graphics;

  public get sim() {
    return this.simManager.core;
  }

  public historyManager = new HistoryManager();

  public connections: Connection[] = [];
  public selectedNodes = new Set<number>();
  public tunnelNames: Record<number, string> = {};
  public hexValues: Record<number, number> = {};
  public macroRegistry: Record<string, Blueprint> = {};
  public visualNodes: Record<number, VisualNode> = {};

  public selectionTool: SelectionTool;
  public nodeMover: NodeMover;
  public wiringTool: WiringTool;

  public contextMenu: ContextMenu;

  private _isActive = false;

  get isActive() {
    return this._isActive;
  }
  set isActive(val: boolean) {
    this._isActive = val;
    this.viewport.isActive = val;
  }

  constructor(sim: Simulator, app: Application) {
    this.simManager = new SimulationManager(sim);
    this.app = app;

    this.viewport = new Viewport(this.app);

    this.wireRenderer = new WireRenderer();
    this.viewport.container.addChild(this.wireRenderer.graphics);
    this.selectionGraphics = new Graphics();
    this.viewport.container.addChild(this.selectionGraphics);

    this.selectionTool = new SelectionTool(
      this.viewport,
      this.selectionGraphics,
      this.selectedNodes,
    );
    this.nodeMover = new NodeMover(this.viewport);
    this.wiringTool = new WiringTool(this.sim);

    this.contextMenu = new ContextMenu();

    this.setupEvents();
    this.setupTicker();
  }

  public clearWorkspace() {
    this.simManager.clear();
    this.connections = [];
    this.selectedNodes.clear();

    this.wiringTool.wiringState = null;
    this.wiringTool.hoveredPin = null;

    this.contextMenu.hide();

    for (const id in this.visualNodes) {
      this.viewport.container.removeChild(this.visualNodes[id].container);
      this.visualNodes[id].container.destroy({ children: true });
      delete this.visualNodes[id];
    }
    for (const id in this.tunnelNames) delete this.tunnelNames[id];
    for (const id in this.hexValues) delete this.hexValues[id];
  }

  public saveHistoryState() {
    if (this.isActive) this.historyManager.push(this.getStateString());
  }

  public getStateString(): string {
    const savedConnections = this.connections
      .filter((c) => !c.isHidden)
      .map((c) => {
        let fromNode: number | undefined, fromPin: number | undefined;
        let toNode: number | undefined, toPin: number | undefined;

        for (const [idStr, v] of Object.entries(this.visualNodes)) {
          const vId = parseInt(idStr);
          const outP = v.outPins.findIndex(
            (p) => p.targetRustId === c.from && p.pinIndex === c.fromPin,
          );
          if (outP !== -1) {
            fromNode = vId;
            fromPin = outP;
          }

          const inP = v.inPins.findIndex(
            (p) => p.targetRustId === c.to && p.pinIndex === c.toPin,
          );
          if (inP !== -1) {
            toNode = vId;
            toPin = inP;
          }
        }
        return { fromNode, fromPin, toNode, toPin };
      })
      .filter((c) => c.fromNode !== undefined && c.toNode !== undefined);

    return JSON.stringify({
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
      connections: savedConnections,
    });
  }

  public loadStateString(saved: string) {
    this.clearWorkspace();
    const state = JSON.parse(saved);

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
      const oldFromId = c.fromNode ?? c.from;
      const oldToId = c.toNode ?? c.to;

      const newFromId = idMap.get(oldFromId);
      const newToId = idMap.get(oldToId);

      if (newFromId !== undefined && newToId !== undefined) {
        const vFrom = this.visualNodes[newFromId];
        const vTo = this.visualNodes[newToId];

        const pFrom = vFrom.outPins[c.fromPin];
        const pTo = vTo.inPins[c.toPin];

        if (pFrom && pTo) {
          this.sim.add_connection(
            pFrom.targetRustId,
            pFrom.pinIndex,
            pTo.targetRustId,
            pTo.pinIndex,
          );
          this.connections.push({
            from: pFrom.targetRustId,
            fromPin: pFrom.pinIndex,
            to: pTo.targetRustId,
            toPin: pTo.pinIndex,
          });
        }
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
    container.x =
      Math.round(x / this.viewport.GRID_SIZE) * this.viewport.GRID_SIZE;
    container.y =
      Math.round(y / this.viewport.GRID_SIZE) * this.viewport.GRID_SIZE;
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
      const sub = instantiateMacroLogic(
        this.sim,
        (type as string).split(':')[1],
        this.macroRegistry,
        this.connections,
      );

      boxHeight = Math.max(
        60,
        (Math.max(blueprint.inputs.length, blueprint.outputs.length) + 1) * 20,
      );

      blueprint.inputs.forEach((inp, idx) =>
        inPins.push(
          createPin(0, 20 + idx * 20, 'in', 0, sub.inputs[idx], inp.name),
        ),
      );
      blueprint.outputs.forEach((out, idx) =>
        outPins.push(
          createPin(
            boxWidth,
            20 + idx * 20,
            'out',
            0,
            sub.outputs[idx],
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

    this.visualNodes[mainId] = {
      container,
      inPins,
      outPins,
      type,
      label,
      customName,
      inputsCount: currentInputsCount,
      updateVisuals: () => {},
    };

    setupNodeVisuals(
      {
        mainId,
        type,
        container,
        bg,
        boxWidth,
        boxHeight,
        isMacro,
        initialHexVal,
      },
      {
        sim: this.sim,
        selectedNodes: this.selectedNodes,
        hexValues: this.hexValues,
        tunnelNames: this.tunnelNames,
        saveHistoryState: () => this.saveHistoryState(),
        updateTunnelConnections: () => this.updateTunnelConnections(),
        checkHasDragged: () => this.nodeMover.getHasDragged(),
      },
      this.visualNodes[mainId],
    );

    this.viewport.container.addChild(container);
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

      this.contextMenu.show(
        e.global.x,
        e.global.y,
        'Кількість входів (2-16):',
        currentCount.toString(),
        'number',
        (inputStr) => {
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
        },
      );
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
      this.contextMenu.show(
        e.global.x,
        e.global.y,
        'Введіть назву:',
        this.visualNodes[mainId].customName || '',
        'text',
        (newName) => {
          this.visualNodes[mainId].customName = newName;
          this.visualNodes[mainId].label = newName || label;
          const textEl = container.children.find(
            (c) => c instanceof Text,
          ) as Text;
          if (textEl) textEl.text = this.visualNodes[mainId].label;
          this.saveHistoryState();
        },
      );
      return;
    }

    if (e.button !== 0) return;
    if (!e.shiftKey && !this.selectedNodes.has(mainId)) {
      this.selectedNodes.clear();
    }
    this.selectedNodes.add(mainId);

    this.nodeMover.startDrag(
      this.viewport.toLocal(e.global),
      this.selectedNodes,
      this.visualNodes,
    );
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
      this.wiringTool.hoveredPin = pinRef;
      pinGraph.scale.set(1.5);
    });
    pinGraph.on('pointerleave', () => {
      this.wiringTool.hoveredPin = null;
      pinGraph.scale.set(1);
    });
    pinGraph.on('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      this.wiringTool.startWiring(
        pinRef,
        this.viewport.toLocal(e.global),
        this.visualNodes,
        this.connections,
      );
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

  public deleteNode(id: number) {
    const relatedConnections = this.connections.filter(
      (c) => c.from === id || c.to === id,
    );
    for (const conn of relatedConnections) {
      this.wiringTool.removeConnectionToInput(
        this.connections,
        conn.to,
        conn.toPin,
      );
    }
    this.sim.remove_node(id);
    if (this.visualNodes[id]) {
      this.viewport.container.removeChild(this.visualNodes[id].container);
      this.visualNodes[id].container.destroy({ children: true });
      delete this.visualNodes[id];
    }
    if (this.tunnelNames[id] !== undefined) {
      delete this.tunnelNames[id];
      this.updateTunnelConnections();
    }
    if (this.hexValues[id] !== undefined) delete this.hexValues[id];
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

  private duplicateSelectedNodes() {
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
        rustIdMap.set(oldPin.targetRustId, newNode.inPins[idx].targetRustId);
      });
      oldNode.outPins.forEach((oldPin, idx) => {
        rustIdMap.set(oldPin.targetRustId, newNode.outPins[idx].targetRustId);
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

    this.selectedNodes.clear();
    newSelectedNodes.forEach((id) => this.selectedNodes.add(id));
    this.saveHistoryState();
  }

  private setupEvents() {
    this.app.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = this.app.screen;

    this.app.stage.on('pointerdown', (e) => {
      if (!this.isActive || e.target instanceof HTMLInputElement) return;

      if (e.button === 0) {
        if (!e.shiftKey) this.selectedNodes.clear();
        this.selectionTool.startSelection(this.viewport.toLocal(e.global));
      }
    });

    this.app.stage.on('pointermove', (e) => {
      if (!this.isActive) return;
      const localPos = this.viewport.toLocal(e.global);

      this.selectionTool.updateSelection(localPos);
      this.nodeMover.onPointerMove(
        localPos,
        this.selectedNodes,
        this.visualNodes,
      );

      this.wiringTool.updateMouse(localPos, this.visualNodes);
    });

    this.app.stage.on('pointerup', () => {
      if (!this.isActive) return;

      this.selectionTool.endSelection(this.visualNodes);

      if (this.nodeMover.stopDrag()) {
        this.saveHistoryState();
      }

      this.wiringTool.completeWiring(this.connections, () =>
        this.saveHistoryState(),
      );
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
          this.duplicateSelectedNodes();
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
      const localPos = this.viewport.toLocal({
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

  private setupTicker() {
    this.app.ticker.add(() => {
      if (!this.isActive) return;
      this.viewport.updateGrid();

      this.simManager.tick();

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

      this.wireRenderer.render(
        this.sim,
        this.connections,
        this.visualNodes,
        this.selectedNodes,
        this.wiringTool.wiringState,
        this.wiringTool.hoveredPin,
      );

      this.selectionTool.draw();
    });
  }
}
