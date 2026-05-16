import { Application, Container, Graphics } from 'pixi.js';

export class Viewport {
  public container: Container;
  public isActive = false;
  public readonly GRID_SIZE = 20;

  private app: Application;
  private bgGrid: Graphics;
  private isPanning = false;
  private panStart = { x: 0, y: 0 };

  constructor(app: Application) {
    this.app = app;
    this.container = new Container();

    this.bgGrid = new Graphics();
    this.app.stage.addChildAt(this.bgGrid, 0);
    this.app.stage.addChild(this.container);

    this.setupEvents();
  }

  public updateGrid() {
    if (!this.isActive) return;

    this.bgGrid.clear();
    const scaledGrid = this.GRID_SIZE * this.container.scale.x;
    this.bgGrid.stroke({ width: 1, color: 0x333333, alpha: 0.5 });

    const offsetX = this.container.x % scaledGrid;
    const offsetY = this.container.y % scaledGrid;

    for (let x = offsetX; x < this.app.screen.width; x += scaledGrid) {
      this.bgGrid.moveTo(x, 0);
      this.bgGrid.lineTo(x, this.app.screen.height);
    }
    for (let y = offsetY; y < this.app.screen.height; y += scaledGrid) {
      this.bgGrid.moveTo(0, y);
      this.bgGrid.lineTo(this.app.screen.width, y);
    }
  }

  private setupEvents() {
    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = this.app.screen;

    this.app.stage.on('wheel', (e) => {
      if (!this.isActive) return;
      const direction = e.deltaY > 0 ? 1 / 1.1 : 1.1;
      const localPos = this.container.toLocal(e.global);

      this.container.scale.x *= direction;
      this.container.scale.y *= direction;
      this.container.x = e.global.x - localPos.x * this.container.scale.x;
      this.container.y = e.global.y - localPos.y * this.container.scale.y;
    });

    this.app.stage.on('pointerdown', (e) => {
      if (!this.isActive || e.target instanceof HTMLInputElement) return;
      if (e.button === 1) {
        this.isPanning = true;
        this.panStart = {
          x: e.global.x - this.container.x,
          y: e.global.y - this.container.y,
        };
        this.app.canvas.style.cursor = 'grabbing';
      }
    });

    this.app.stage.on('pointermove', (e) => {
      if (!this.isActive) return;
      if (this.isPanning) {
        this.container.x = e.global.x - this.panStart.x;
        this.container.y = e.global.y - this.panStart.y;
      }
    });

    this.app.stage.on('pointerup', () => this.stopPanning());
    this.app.stage.on('pointerupoutside', () => this.stopPanning());
  }

  private stopPanning() {
    if (this.isPanning) {
      this.isPanning = false;
      this.app.canvas.style.cursor = 'default';
    }
  }

  public toLocal(globalPos: { x: number; y: number }) {
    return this.container.toLocal(globalPos);
  }
}
