# Архитектура DEADBLOCK

```text
src/protocol/  ──(ES2022 pure)──▶  src/sim/  ──(ES2022 pure)──┐
     │                                                          ▼
     ├──────────────────────────▶  src/client/  (Canvas2D 480x270, WebAudio, Loopback / WS)
     │                                  ▲
     └──────────────────────────▶  src/electron/ (Main HTTP+WS+UDP, userData SaveStore, Logs)
```

## Ключевые инженерные решения

- **Строгая изоляция симуляции (`tsconfig.sim.json`):** `src/protocol` и `src/sim` компилируются с `"lib": ["ES2022"], "types": []` — импорт `DOM`, `Node` или `Electron` блокируется на уровне компилятора.
- **Один код для Solo и LAN Co-op:**
  - На GitHub Pages (`SOLO_WEB`) `LocalLoopbackTransport` вызывает те же `RaidEngine` и `BaseEngine` на фиксированном шаге `20 Гц` (`50 ms`) и хранит `SaveEnvelope` в `localStorage`.
  - В `.exe` (`ELECTRON`) главный процесс запускает `LanHostServer` (HTTP + WebSocket на одном TCP-порту `7777..7785` + пер-интерфейсные UDP-маяки `47800`) и сохраняет `save.v1.json` в `app.getPath('userData')` с 3-кратным ретраем `renameSync` и резервной копией `.bak`.
- **Same-Origin LAN для браузеров:** хост раздаёт `dist-web/` прямо из предзагруженной `Map` в RAM (`Cache-Control: no-store` на `index.html`), поэтому у друзей браузер открывает `http://<ip>:7777` → `ws://<ip>:7777` без HTTPS Mixed Content.
- **Освещение и рендер (`480×270`):** Canvas 2D без `imageSmoothing`, целочисленное масштабирование `physScale` с учётом `devicePixelRatio`, 72-лучевой Grid DDA фонарик с `28 px` базовым кольцом видимости и плавным скрытием крыш зданий за `150 ms`.
- **Авторитарный бой и защита от лагов:** выстрелы — мгновенный хитскан с проверкой по `viewTick` (кольцевой буфер истории врагов на `8` тиков), клиентское предсказание движения на `20 Гц`, буфер интерполяции `80–100 ms` для удалённых сущностей, токен-бакет на входных пакетах, сброс промежуточных снапшотов при `ws.bufferedAmount > 64 KB` и немедленная фиксация `RaidOutcomeDelta` в сейве.
