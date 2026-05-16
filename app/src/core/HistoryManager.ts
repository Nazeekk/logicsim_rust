export class HistoryManager {
  stack: string[] = [];
  currentIndex: number = -1;

  clear() {
    this.stack = [];
    this.currentIndex = -1;
  }

  push(state: string) {
    if (this.currentIndex < this.stack.length - 1) {
      this.stack = this.stack.slice(0, this.currentIndex + 1);
    }
    if (this.stack.length > 0 && this.stack[this.currentIndex] === state)
      return;
    this.stack.push(state);
    this.currentIndex++;
    if (this.stack.length > 50) {
      this.stack.shift();
      this.currentIndex--;
    }
  }

  undo(): string | null {
    if (this.currentIndex > 0) {
      this.currentIndex--;
      return this.stack[this.currentIndex];
    }
    return null;
  }

  redo(): string | null {
    if (this.currentIndex < this.stack.length - 1) {
      this.currentIndex++;
      return this.stack[this.currentIndex];
    }
    return null;
  }
}
