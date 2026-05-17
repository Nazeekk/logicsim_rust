# ⚡ Logic Simulator

Цей проєкт складається з двох частин:

1. **`core/`** — Ядро логічного симулятора, написане на Rust та скомпільоване у WebAssembly (WASM) для максимальної продуктивності.
2. **`app/`** — Фронтенд на TypeScript + PIXI.js, який відповідає за рендеринг, UX/UI та взаємодію з користувачем.

---

## 🐧 Інструкція з налаштування для Linux

Цей посібник допоможе швидко розгорнути проєкт на свіжій системі Linux (Ubuntu/Debian, Mint, Pop!\_OS тощо).

### Крок 1: Встановлення системних залежностей

Відкрий термінал і онови пакети, а також встанови базові інструменти для збірки (C/C++ компілятори потрібні для деяких пакетів Rust та Node.js):

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install build-essential curl git -y
```

````

### Крок 2: Встановлення Rust та WASM-Pack

1. **Встанови Rust** (через офіційний скрипт `rustup`):

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

_(Після завершення натисни `1` для стандартного встановлення. Потім перезапусти термінал або виконай `source $HOME/.cargo/env`)_

2. **Встанови `wasm-pack`** (інструмент для компіляції Rust у WebAssembly):

```bash
curl https://rustwasm.github.io/wasm-pack/installer/init.sh -sSf | sh
```

### Крок 3: Встановлення Node.js та npm

Найкращий спосіб встановити Node.js на Linux — через [NVM (Node Version Manager)](https://github.com/nvm-sh/nvm):

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
```

_(Перезапусти термінал або виконай `source ~/.bashrc`)_, а потім встанови останню стабільну версію Node:

```bash
nvm install node
nvm use node
```

---

## 🚀 Збірка та Запуск проєкту

Коли всі інструменти встановлені, перейди в папку з проєктом.

### 1. Компіляція ядра (Rust -> WASM)

Зайди в папку `core` і збери WebAssembly пакет. Ми використовуємо таргет `web`, щоб Vite міг легко його підключити:

```bash
cd core
wasm-pack build --target web
```

_(Ця команда створить папку `core/pkg`, яка і є нашим локальним npm-пакетом)._

### 2. Встановлення залежностей Frontend-у

Повернись на рівень вище, зайди в `app`, встанови пакети та прив'яжи наш локальний `core` модуль:

```bash
cd ../app
npm install
```

### 3. Запуск сервера розробки

Запусти Vite:

```bash
npm run dev
```

Готово! Відкрий посилання `http://localhost:5173/` у своєму браузері.

---

## 🛠 Корисні поради для Linux

- **Часта помилка ENOSPC (System limit for number of file watchers reached):**
  Якщо під час роботи `npm run dev` Vite видає помилку про ліміт файлів, збільш його в системі:

  ```bash
  echo fs.inotify.max_user_watches=524288 | sudo tee -a /etc/sysctl.conf && sudo sysctl -p
  ```

- **Перезбірка WASM:**
  Якщо ти вносиш зміни до файлу `core/src/lib.rs`, просто відкрий другий термінал у папці `core` і запусти `wasm-pack build --target web` ще раз. Vite в папці `app` автоматично підхопить новий `.wasm` файл і оновить сторінку!
````
