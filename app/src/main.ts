import './style.css';
import { Application } from 'pixi.js';
import init, { Simulator } from 'core';
import { Database, type ProjectData } from './database';
import { Editor } from './Editor';

let currentProjectId: string | null = null;
let currentProjectName: string = '';
let currentProjectIsMacro: boolean = false;
let currentProjectCategory: string = 'General';
let editor: Editor;

async function bootstrap() {
  await init();
  const sim = new Simulator();

  const app = new Application();
  await app.init({
    resizeTo: document.getElementById('app')!,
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
  }

  async function openProject(id: string) {
    const project = await Database.getProject(id);
    if (!project) return;

    currentProjectId = project.id;
    currentProjectName = project.name;
    currentProjectIsMacro = project.isMacro || false;
    currentProjectCategory = project.category || 'General';

    dashView.style.display = 'none';
    editorView.style.display = 'flex';
    editor.isActive = true;

    const globalMacros = await Database.getGlobalMacros();

    for (const macroId in globalMacros) {
      if (macroId !== currentProjectId) {
        editor.macroRegistry[macroId] = globalMacros[macroId];
        addMacroButton(macroId, globalMacros[macroId].name);
      }
    }

    editor.loadStateString(project.state);

    editor.historyManager.clear();
    editor.saveHistoryState();

    setTimeout(() => {
      app.resize();
    }, 0);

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
      category: 'General',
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
      category: 'General',
    };
    await Database.saveProject(newProject);
    openProject(newProject.id);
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

  const settingsModal = document.getElementById('settings-modal')!;
  const macrosModal = document.getElementById('macros-modal')!;

  document.getElementById('btn-settings')!.onclick = () => {
    (document.getElementById('proj-name-input') as HTMLInputElement).value =
      currentProjectName;
    const isMacroCheck = document.getElementById(
      'proj-macro-check',
    ) as HTMLInputElement;
    isMacroCheck.checked = currentProjectIsMacro;
    (document.getElementById('proj-cat-input') as HTMLInputElement).value =
      currentProjectCategory;

    document.getElementById('proj-category-group')!.style.display =
      currentProjectIsMacro ? 'flex' : 'none';

    settingsModal.style.display = 'flex';
  };

  document.getElementById('proj-macro-check')!.onchange = (e) => {
    document.getElementById('proj-category-group')!.style.display = (
      e.target as HTMLInputElement
    ).checked
      ? 'flex'
      : 'none';
  };

  document.getElementById('btn-close-settings')!.onclick = () =>
    (settingsModal.style.display = 'none');

  document.getElementById('btn-save-settings')!.onclick = () => {
    currentProjectName = (
      document.getElementById('proj-name-input') as HTMLInputElement
    ).value;
    currentProjectIsMacro = (
      document.getElementById('proj-macro-check') as HTMLInputElement
    ).checked;
    currentProjectCategory =
      (document.getElementById('proj-cat-input') as HTMLInputElement).value ||
      'General';
    settingsModal.style.display = 'none';

    if (currentProjectId) {
      Database.saveProject({
        id: currentProjectId,
        name: currentProjectName,
        updatedAt: Date.now(),
        state: editor.getStateString(),
        isMacro: currentProjectIsMacro,
        category: currentProjectCategory,
      });
    }
  };

  document.getElementById('btn-open-macros')!.onclick = async () => {
    const list = document.getElementById('macro-list-container')!;
    list.innerHTML = '';

    const globalMacros = await Database.getGlobalMacros();
    let count = 0;

    for (const macroId in globalMacros) {
      if (macroId !== currentProjectId) {
        count++;
        editor.macroRegistry[macroId] = globalMacros[macroId];

        const pData = await Database.getProject(macroId);
        const cat = pData?.category || 'General';

        const item = document.createElement('div');
        item.className = 'macro-list-item';
        item.innerHTML = `<span>${globalMacros[macroId].name}</span> <span class="macro-cat-badge">${cat}</span>`;

        item.onclick = () => {
          const center = editor.viewport.toLocal({
            x: window.innerWidth / 2 + 130,
            y: window.innerHeight / 2,
          });
          editor.createVisualNode(
            'MACRO:' + macroId,
            center.x - 50,
            center.y - 30,
            globalMacros[macroId].name,
          );
          editor.saveHistoryState();
          macrosModal.style.display = 'none';
        };
        list.appendChild(item);
      }
    }

    if (count === 0)
      list.innerHTML =
        '<p style="color:#aaa; font-size: 14px;">У вас ще немає інших макросів.</p>';
    macrosModal.style.display = 'flex';
  };

  document.getElementById('btn-close-macros')!.onclick = () =>
    (macrosModal.style.display = 'none');

  document.getElementById('btn-back')!.onclick = () => {
    if (currentProjectId) {
      Database.saveProject({
        id: currentProjectId,
        name: currentProjectName,
        updatedAt: Date.now(),
        state: editor.getStateString(),
        isMacro: currentProjectIsMacro,
        category: currentProjectCategory,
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
        category: currentProjectCategory,
      });
      alert('Схему збережено!');
    }
  };

  showDashboard();
}

bootstrap();
