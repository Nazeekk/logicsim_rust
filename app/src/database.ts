import { GateType } from 'core';

export type Blueprint = {
  name: string;
  nodes: {
    localId: number;
    type: GateType;
    label: string;
    customName?: string;
    hexValue?: number;
    inputsCount?: number;
  }[];
  connections: {
    fromLocal: number;
    fromPin: number;
    toLocal: number;
    toPin: number;
  }[];
  inputs: { localId: number; name: string }[];
  outputs: { localId: number; name: string }[];
};

export type ProjectData = {
  id: string;
  name: string;
  updatedAt: number;
  state: string;
  isMacro: boolean;
  category?: string;
};

export class Database {
  static async getProjects(): Promise<ProjectData[]> {
    const raw = localStorage.getItem('db_projects');
    return raw ? JSON.parse(raw) : [];
  }

  static async getProject(id: string): Promise<ProjectData | null> {
    const projects = await this.getProjects();
    return projects.find((p) => p.id === id) || null;
  }

  static async saveProject(project: ProjectData): Promise<void> {
    const projects = await this.getProjects();
    const idx = projects.findIndex((p) => p.id === project.id);
    if (idx !== -1) projects[idx] = project;
    else projects.push(project);
    localStorage.setItem('db_projects', JSON.stringify(projects));
  }

  static async deleteProject(id: string): Promise<void> {
    let projects = await this.getProjects();
    projects = projects.filter((p) => p.id !== id);
    localStorage.setItem('db_projects', JSON.stringify(projects));
  }

  static async getGlobalMacros(): Promise<Record<string, Blueprint>> {
    const projects = await this.getProjects();
    const macros = projects.filter((p) => p.isMacro);
    const registry: Record<string, Blueprint> = {};

    macros.forEach((m) => {
      const state = JSON.parse(m.state);
      const inputNodes = state.nodes.filter(
        (n: any) =>
          n.type === GateType.Switch ||
          n.type === GateType.Clock ||
          n.type === GateType.HexInput,
      );
      const outputNodes = state.nodes.filter(
        (n: any) => n.type === GateType.Bulb || n.type === GateType.HexDisplay,
      );
      inputNodes.sort((a: any, b: any) => a.y - b.y);
      outputNodes.sort((a: any, b: any) => a.y - b.y);

      const blueprint: Blueprint = {
        name: m.name,
        nodes: [],
        connections: [],
        inputs: [],
        outputs: [],
      };
      const localIdMap = new Map<number, number>();

      state.nodes.forEach((n: any, idx: number) => {
        localIdMap.set(n.id, idx);
        blueprint.nodes.push({
          localId: idx,
          type: n.type,
          label: n.label,
          customName: n.customName,
          hexValue: n.hexValue,
          inputsCount: n.inputsCount,
        });
      });

      state.connections.forEach((c: any) => {
        const fromRef = c.fromNode !== undefined ? c.fromNode : c.from;
        const toRef = c.toNode !== undefined ? c.toNode : c.to;

        if (localIdMap.has(fromRef) && localIdMap.has(toRef)) {
          blueprint.connections.push({
            fromLocal: localIdMap.get(fromRef)!,
            fromPin: c.fromPin,
            toLocal: localIdMap.get(toRef)!,
            toPin: c.toPin,
          });
        }
      });

      inputNodes.forEach((n: any) =>
        blueprint.inputs.push({
          localId: localIdMap.get(n.id)!,
          name: n.customName || `In${blueprint.inputs.length + 1}`,
        }),
      );
      outputNodes.forEach((n: any) =>
        blueprint.outputs.push({
          localId: localIdMap.get(n.id)!,
          name: n.customName || `Out${blueprint.outputs.length + 1}`,
        }),
      );

      registry[m.id] = blueprint;
    });

    return registry;
  }
}
