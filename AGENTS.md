# CraftUServer — Reglas de Trabajo para Agentes

## Arquitectura del Proyecto
- **Frontend:** React + TypeScript + Vite + Tailwind CSS (`src/`).
- **Backend:** Bun + TypeScript (`server/`, SQLite en `%LOCALAPPDATA%\CraftDock`), ejecutado como **sidecar** oculto (`craftuserver-backend`) dentro de Tauri v2.
- **App de Escritorio:** Tauri v2 para Windows 10/11 x64 (`src-tauri/`), ventana oscura nativa, instancia única (`tauri-plugin-single-instance`), cierre seguro con diálogo nativo (`save-all` + `stop`) e instalador NSIS `perMachine` que instala `playit.gg` automáticamente (`src-tauri/nsis/installer-hooks.nsh`).
- **Tipos compartidos:** `shared/types.ts`.

## Comandos Clave
- Verificación: `bun run typecheck` y `bun test`
- Desarrollo web: `bun run dev`
- Desarrollo Tauri: `bun run tauri:dev`
- Compilación completa (sidecar + Tauri + instalador NSIS con `playit.gg`): `bun run tauri:build`

## Flujo de Git y Merge (Obligatorio)
- Trabaja cambios nuevos o correcciones en una rama dedicada y luego integra en `main`.
- **No hagas `git push`** a menos que el usuario lo pida explícitamente.
- No incluyas en commits los archivos HTML de prueba en la raíz (`overworld-animations-lab.html`, `panel-designs-showcase.html`) ni binarios generados (`dist/`, `src-tauri/target/`, `src-tauri/binaries/*.exe`, `src-tauri/resources/*.msi`).
- **Regla de Merge:** Siempre que hagas `merge` hacia `main`, activa y sigue la skill [`merge-and-build`](.agents/skills/merge-and-build/SKILL.md) para validar pruebas/tipos y **compilar automáticamente la aplicación** (`bun run tauri:build`) tras el merge.

## Convenciones de UI y Compatibilidad
- Conserva el tema visual Overworld Classic 2011; no cambies estilos, títulos ni menús fuera del alcance solicitado.
- La fuente **Inter** (`font-inter`) se usa únicamente en los nombres de las tarjetas de “Mis Servidores” (`src/components/ServersDashboard.tsx`).
- Mantén `flex-shrink: 0` en `.mc-btn-3d` y evita `overflow: hidden` global en botones 3D (reservarlo solo para `.mc-btn-enchant`).
- En llamadas a API/WebSocket o URLs de recursos (`/api/...`), usa siempre `getApiUrl` / `getWsUrl` de `src/lib/backend.ts` para compatibilidad con el sidecar en Tauri.
