export class ContextMenu {
  private element: HTMLElement | null = null;
  private inputElement: HTMLInputElement | null = null;
  private submitButton: HTMLButtonElement | null = null;
  private closeHandler: ((e: MouseEvent) => void) | null = null;

  public show(
    x: number,
    y: number,
    labelText: string,
    defaultValue: string,
    inputType: 'text' | 'number',
    onSubmit: (value: string) => void,
  ) {
    this.hide();

    this.element = document.createElement('div');
    this.element.id = 'context-menu';
    this.element.style.left = `${x}px`;
    this.element.style.top = `${y}px`;

    const label = document.createElement('label');
    label.innerText = labelText;
    this.element.appendChild(label);

    this.inputElement = document.createElement('input');
    this.inputElement.type = inputType;
    this.inputElement.value = defaultValue;
    if (inputType === 'number') {
      this.inputElement.min = '2';
      this.inputElement.max = '16';
    }
    this.element.appendChild(this.inputElement);

    this.submitButton = document.createElement('button');
    this.submitButton.innerText = 'Застосувати';
    this.element.appendChild(this.submitButton);

    document.body.appendChild(this.element);

    this.inputElement.focus();
    this.inputElement.select();

    const submit = () => {
      const val = this.inputElement!.value;
      this.hide();
      onSubmit(val);
    };

    this.submitButton.onclick = submit;

    this.inputElement.onkeydown = (e) => {
      if (e.key === 'Enter') submit();
      if (e.key === 'Escape') this.hide();
    };

    this.closeHandler = (e: MouseEvent) => {
      if (this.element && !this.element.contains(e.target as Node)) {
        this.hide();
      }
    };
    setTimeout(() => {
      document.addEventListener('mousedown', this.closeHandler!);
    }, 0);
  }

  public hide() {
    if (this.element) {
      this.element.remove();
      this.element = null;
    }
    if (this.closeHandler) {
      document.removeEventListener('mousedown', this.closeHandler);
      this.closeHandler = null;
    }
  }
}
