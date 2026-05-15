import './style.css';
import { Application } from 'pixi.js';
import init, { Simulator } from 'core';
import { Database, type ProjectData } from './database';
import { Editor } from './Editor';

let currentProjectId: string | null = null;
let currentProjectName: string = '';
let currentProjectIsMacro: boolean = false;
let editor: Editor;

async function bootstrap() {
  await init();
  const sim = new Simulator();

  const app = new Application();
  await app.init({
    resizeTo: window,
    backgroundColor: 0x1e1e1e,
    antialias: true,
  });
  document.getElementById('app')!.appendChild(app.canvas);

  editor = new Editor(sim, app);

  const dashView = document.getElementById('dashboard-view')!;
  const editorView = document.getElementById('editor-view')!;
  const projectsList = document.getElementById('projects-list')!;

  async function showDashboard() {
    dashView.style.display = 'block';
    editorView.style.display = 'none';
    currentProjectId = null;

    editor.isActive = false;
    editor.clearWorkspace();

    const projects = await Database.getProjects();
    projectsList.innerHTML =
      projects.length === 0 ? '<p>У вас ще немає схем чи макросів.</p>' : '';

    projects.forEach((p) => {
      const card = document.createElement('div');
      card.className = 'project-card';
      if (p.isMacro) card.style.borderColor = '#9C27B0';

      card.innerHTML = `<div><h3>${p.isMacro ? '📦 ' : '📄 '}${p.name}</h3><p>Оновлено: ${new Date(p.updatedAt).toLocaleString()}</p></div>
                        <div class="project-actions"><button class="delete-btn" data-id="${p.id}">Видалити</button></div>`;
      card.addEventListener('click', (e) => {
        if (!(e.target as HTMLElement).classList.contains('delete-btn'))
          openProject(p.id);
      });
      card.querySelector('.delete-btn')!.addEventListener('click', async () => {
        if (confirm(`Видалити "${p.name}"?`)) {
          await Database.deleteProject(p.id);
          showDashboard();
        }
      });
      projectsList.appendChild(card);
    });
  }

  function addMacroButton(id: string, name: string) {
    if (document.querySelector(`[data-type="MACRO:${id}"]`)) return;
    const btn = document.createElement('div');
    btn.className = 'tool-item';
    btn.draggable = true;
    btn.innerText = name;
    btn.setAttribute('data-type', 'MACRO:' + id);
    btn.addEventListener('dragstart', (ev) =>
      ev.dataTransfer?.setData('text/plain', btn.getAttribute('data-type')!),
    );
    document.getElementById('macro-tools-container')!.appendChild(btn);
  }

  async function openProject(id: string) {
    const project = await Database.getProject(id);
    if (!project) return;

    currentProjectId = project.id;
    currentProjectName = project.name;
    currentProjectIsMacro = project.isMacro || false;

    dashView.style.display = 'none';
    editorView.style.display = 'block';
    editor.isActive = true;

    const globalMacros = await Database.getGlobalMacros();
    const macroContainer = document.getElementById('macro-tools-container')!;
    macroContainer.innerHTML = '';

    for (const macroId in globalMacros) {
      if (macroId !== currentProjectId) {
        editor.macroRegistry[macroId] = globalMacros[macroId];
        addMacroButton(macroId, globalMacros[macroId].name);
      }
    }

    editor.loadStateString(project.state);

    editor.historyManager.clear();
    editor.saveHistoryState();

    window.dispatchEvent(new Event('resize'));
  }

  document.getElementById('btn-new-project')!.onclick = async () => {
    const name = prompt('Назва нової схеми:', 'Моя Схема');
    if (!name) return;
    const newProject: ProjectData = {
      id: 'proj_' + Date.now(),
      name,
      updatedAt: Date.now(),
      state: JSON.stringify({ macros: {}, nodes: [], connections: [] }),
      isMacro: false,
    };
    await Database.saveProject(newProject);
    openProject(newProject.id);
  };

  document.getElementById('btn-new-macro')!.onclick = async () => {
    const name = prompt('Назва нового макросу (наприклад, ALU):', 'New Macro');
    if (!name) return;
    const newProject: ProjectData = {
      id: 'macro_' + Date.now(),
      name,
      updatedAt: Date.now(),
      state: JSON.stringify({ macros: {}, nodes: [], connections: [] }),
      isMacro: true,
    };
    await Database.saveProject(newProject);
    openProject(newProject.id);
  };

  document.getElementById('btn-back')!.onclick = () => {
    if (currentProjectId) {
      Database.saveProject({
        id: currentProjectId,
        name: currentProjectName,
        updatedAt: Date.now(),
        state: editor.getStateString(),
        isMacro: currentProjectIsMacro,
      });
    }
    showDashboard();
  };

  document.getElementById('btn-save')!.onclick = () => {
    if (currentProjectId) {
      Database.saveProject({
        id: currentProjectId,
        name: currentProjectName,
        updatedAt: Date.now(),
        state: editor.getStateString(),
        isMacro: currentProjectIsMacro,
      });
      alert('Схему збережено!');
    }
  };

  document.getElementById('btn-export')!.onclick = () => {
    const stateStr = editor.getStateString();
    const blob = new Blob([stateStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `logic_schema_${new Date().getTime()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const fileInput = document.getElementById('file-import') as HTMLInputElement;
  document.getElementById('btn-import')!.onclick = () => fileInput.click();
  fileInput.addEventListener('change', (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        editor.loadStateString(event.target?.result as string);
        editor.historyManager.clear();
        editor.saveHistoryState();
        alert('Схему успішно імпортовано!');
      } catch (err) {
        alert('Помилка читання файлу!');
      }
    };
    reader.readAsText(file);
    fileInput.value = '';
  });

  const toolbarItems = document.querySelectorAll('.tool-item');
  toolbarItems.forEach((item) => {
    item.addEventListener('dragstart', (e: any) =>
      e.dataTransfer?.setData(
        'text/plain',
        (e.target as HTMLElement).getAttribute('data-type')!,
      ),
    );
  });

  showDashboard();
}

bootstrap();
