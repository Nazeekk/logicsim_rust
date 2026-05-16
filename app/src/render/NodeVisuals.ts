import { Text } from 'pixi.js';
import { GateType } from 'core';
import type { NodeSetupParams, EditorContext, VisualNode } from '../types';

export function setupNodeVisuals(
  params: NodeSetupParams,
  ctx: EditorContext,
  visualNode: VisualNode,
) {
  const {
    mainId,
    type,
    boxWidth,
    boxHeight,
    isMacro,
    container,
    bg,
    initialHexVal,
  } = params;

  if (type === GateType.Switch) {
    let isOn = false;
    container.on('pointerup', (e) => {
      if (e.button === 2) return;
      if (!ctx.checkHasDragged() && !e.shiftKey) {
        isOn = !isOn;
        ctx.sim.set_node_value(mainId, isOn ? 1 : 0);
      }
    });
    visualNode.updateVisuals = () => {
      bg.clear();
      bg.roundRect(0, 0, boxWidth, boxHeight, 8);
      bg.fill(isOn ? 0x4caf50 : 0x333333);
      bg.stroke({
        width: 2,
        color: ctx.selectedNodes.has(mainId) ? 0xffeb3b : 0x555555,
      });
    };
  } else if (type === GateType.Bulb) {
    visualNode.updateVisuals = () => {
      const isLit = ctx.sim.get_node_input(mainId, 0) > 0;
      bg.clear();
      bg.roundRect(0, 0, boxWidth, boxHeight, 8);
      bg.fill(isLit ? 0xffc107 : 0x333333);
      bg.stroke({
        width: 2,
        color: ctx.selectedNodes.has(mainId)
          ? 0xffeb3b
          : isLit
            ? 0xffea00
            : 0x555555,
      });
    };
  } else if (type === GateType.Clock) {
    visualNode.updateVisuals = () => {
      const isHigh = ctx.sim.get_node_output(mainId, 0) > 0;
      bg.clear();
      bg.roundRect(0, 0, boxWidth, boxHeight, 8);
      bg.fill(isHigh ? 0xff9800 : 0x333333);
      bg.stroke({
        width: 2,
        color: ctx.selectedNodes.has(mainId) ? 0xffeb3b : 0x555555,
      });
    };
  } else if (type === GateType.HexInput) {
    ctx.hexValues[mainId] = initialHexVal || 0;
    ctx.sim.set_node_value(mainId, ctx.hexValues[mainId]);

    const input = document.createElement('input');
    input.type = 'text';
    input.value = ctx.hexValues[mainId].toString(16).toUpperCase();
    input.style.position = 'absolute';
    input.style.width = '70px';
    input.style.height = '20px';
    input.style.textAlign = 'center';
    input.style.background = '#000';
    input.style.color = '#fff';
    input.style.border = '1px solid #555';
    input.style.borderRadius = '4px';
    input.style.outline = 'none';
    input.style.left = '0px';
    input.style.top = '0px';
    input.style.fontFamily = 'monospace';
    document.getElementById('app')!.appendChild(input);

    input.addEventListener('change', (e) => {
      let val = parseInt((e.target as HTMLInputElement).value, 16);
      if (isNaN(val)) val = 0;
      ctx.hexValues[mainId] = val;
      ctx.sim.set_node_value(mainId, val);
      ctx.saveHistoryState();
    });

    visualNode.updateVisuals = () => {
      bg.clear();
      bg.roundRect(0, 0, boxWidth, boxHeight, 8);
      bg.fill(0x3f51b5);
      bg.stroke({
        width: 2,
        color: ctx.selectedNodes.has(mainId) ? 0xffeb3b : 0x555555,
      });

      const globalPos = container.toGlobal({ x: 50, y: 30 });
      const newTransform = `translate3d(calc(${globalPos.x}px - 50%), calc(${globalPos.y}px - 50%), 0)`;
      if (input.style.transform !== newTransform)
        input.style.transform = newTransform;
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

    visualNode.updateVisuals = () => {
      const val = ctx.sim.get_node_input(mainId, 0);
      hexText.text = '0x' + val.toString(16).toUpperCase();
      bg.clear();
      bg.roundRect(0, 0, boxWidth, boxHeight, 8);
      bg.fill(0x607d8b);
      bg.stroke({
        width: 2,
        color: ctx.selectedNodes.has(mainId) ? 0xffeb3b : 0x555555,
      });
    };
  } else if (type === GateType.Tunnel) {
    const input = document.createElement('input');
    input.type = 'text';
    input.value = ctx.tunnelNames[mainId];
    input.style.position = 'absolute';
    input.style.width = '60px';
    input.style.height = '20px';
    input.style.textAlign = 'center';
    input.style.background = '#000';
    input.style.color = '#fff';
    input.style.border = '1px solid #555';
    input.style.borderRadius = '4px';
    input.style.outline = 'none';
    input.style.left = '0px';
    input.style.top = '0px';
    document.getElementById('app')!.appendChild(input);

    input.addEventListener('change', (e) => {
      ctx.tunnelNames[mainId] = (e.target as HTMLInputElement).value;
      ctx.updateTunnelConnections();
      ctx.saveHistoryState();
    });

    visualNode.updateVisuals = () => {
      const hasSignal = ctx.sim.get_node_output(mainId, 0) > 0;
      bg.clear();
      bg.roundRect(0, 0, boxWidth, boxHeight, 8);
      bg.fill(hasSignal ? 0x2196f3 : 0x114670);
      bg.stroke({
        width: 2,
        color: ctx.selectedNodes.has(mainId) ? 0xffeb3b : 0x555555,
      });

      const globalPos = container.toGlobal({ x: 50, y: 30 });
      const newTransform = `translate3d(calc(${globalPos.x}px - 50%), calc(${globalPos.y}px - 50%), 0)`;
      if (input.style.transform !== newTransform)
        input.style.transform = newTransform;
    };

    const originalDestroy = container.destroy.bind(container);
    container.destroy = (options) => {
      input.remove();
      originalDestroy(options);
    };
  } else {
    visualNode.updateVisuals = () => {
      bg.clear();
      bg.roundRect(0, 0, boxWidth, boxHeight, 8);
      bg.fill(isMacro ? 0x4a148c : 0x333333);
      bg.stroke({
        width: 2,
        color: ctx.selectedNodes.has(mainId) ? 0xffeb3b : 0x555555,
      });
    };
  }
}
