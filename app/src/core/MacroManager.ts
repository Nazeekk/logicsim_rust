import { Simulator, GateType } from 'core';
import type { Blueprint } from '../database';
import type { Connection } from '../types';

export function instantiateMacroLogic(
  sim: Simulator,
  macroId: string,
  registry: Record<string, Blueprint>,
  hiddenConnectionsOutput: Connection[],
): { inputs: number[]; outputs: number[] } {
  const bp = registry[macroId];
  if (!bp) throw new Error('Macro not found: ' + macroId);

  const nodeMap = new Map<
    number,
    { inRustIds: number[]; outRustIds: number[]; baseRustId?: number }
  >();

  bp.nodes.forEach((n) => {
    if (typeof n.type === 'string' && (n.type as string).startsWith('MACRO:')) {
      const subId = (n.type as string).split(':')[1];
      const sub = instantiateMacroLogic(
        sim,
        subId,
        registry,
        hiddenConnectionsOutput,
      );
      nodeMap.set(n.localId, {
        inRustIds: sub.inputs,
        outRustIds: sub.outputs,
      });
    } else {
      let rustType = n.type as GateType;
      if (
        [
          GateType.Switch,
          GateType.Bulb,
          GateType.Clock,
          GateType.HexInput,
          GateType.HexDisplay,
        ].includes(rustType)
      ) {
        rustType = GateType.Tunnel;
      }
      const realId = sim.add_node(rustType);

      if (n.inputsCount !== undefined) {
        sim.resize_node_inputs(realId, n.inputsCount);
      }

      nodeMap.set(n.localId, {
        inRustIds: [],
        outRustIds: [],
        baseRustId: realId,
      });
    }
  });

  bp.connections.forEach((c) => {
    const fromNode = nodeMap.get(c.fromLocal);
    const toNode = nodeMap.get(c.toLocal);

    if (!fromNode || !toNode) {
      console.warn(
        `Ігноруємо битий дріт у макросі ${macroId} (from: ${c.fromLocal}, to: ${c.toLocal})`,
      );
      return;
    }

    const fromRust =
      fromNode.baseRustId !== undefined
        ? fromNode.baseRustId
        : fromNode.outRustIds[c.fromPin];
    const fromPin = fromNode.baseRustId !== undefined ? c.fromPin : 0;

    const toRust =
      toNode.baseRustId !== undefined
        ? toNode.baseRustId
        : toNode.inRustIds[c.toPin];
    const toPin = toNode.baseRustId !== undefined ? c.toPin : 0;

    sim.add_connection(fromRust, fromPin, toRust, toPin);
    hiddenConnectionsOutput.push({
      from: fromRust,
      fromPin,
      to: toRust,
      toPin,
      isHidden: true,
    });
  });

  const inputs = bp.inputs.map((i) => {
    const n = nodeMap.get(i.localId);
    return n && n.baseRustId !== undefined
      ? n.baseRustId
      : n
        ? n.inRustIds[0]
        : 0;
  });
  const outputs = bp.outputs.map((o) => {
    const n = nodeMap.get(o.localId);
    return n && n.baseRustId !== undefined
      ? n.baseRustId
      : n
        ? n.outRustIds[0]
        : 0;
  });

  return { inputs, outputs };
}
