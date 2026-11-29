---
name: merge-and-build
description: >-
  Use this skill whenever the user asks to merge a branch into main (or commit
  and merge) in CraftUServer. It verifies TypeScript types and unit tests,
  merges the branch into main, cleans up the merged branch, and automatically
  compiles the Tauri v2 desktop application and Windows NSIS installer.
---

# Merge and Build (CraftUServer)

Procedimiento obligatorio cada vez que se integra una rama hacia `main` en CraftUServer: ningún merge se considera terminado hasta que la aplicación Tauri v2 y su instalador Windows NSIS queden compilados y verificados.

## Pasos

1. **Revisar estado y alcance del árbol de trabajo**
   - Ejecuta `git status --short --branch`.
   - Asegúrate de no incluir archivos temporales/de laboratorio (`overworld-animations-lab.html`, `panel-designs-showcase.html`) ni artefactos ignorados (`dist/`, `src-tauri/target/`, `src-tauri/binaries/*.exe`, `src-tauri/resources/*.msi`).
   - Si hay cambios pendientes en la rama actual y el usuario pidió commit + merge, haz el commit con mensaje convencional (`feat:`, `fix:`, `chore:`, `refactor:`).

2. **Validar tipos y pruebas antes del merge**
   - Ejecuta:
     ```powershell
     bun run typecheck; bun test
     ```
   - Si falla cualquier prueba o error de TypeScript, detén el merge y corrige antes de continuar.

3. **Integrar en `main`**
   - Cambia a `main` y haz el merge de la rama de trabajo:
     ```powershell
     git checkout main; git merge <rama>
     ```
   - Si el merge quedó limpio, elimina la rama local integrada:
     ```powershell
     git branch -d <rama>
     ```
   - **No ejecutes `git push`** salvo instrucción explícita del usuario.

4. **Compilar la aplicación Tauri v2 + instalador NSIS**
   - Verifica que `craftuserver.exe` no esté abierto (para evitar bloqueo de archivo al compilar):
     ```powershell
     Get-Process craftuserver* -ErrorAction SilentlyContinue
     ```
     Si está abierto, avisa al usuario antes de sobreescribir o compilar.
   - Ejecuta la compilación completa:
     ```powershell
     bun run tauri:build
     ```
     Este comando compila el sidecar Bun (`craftuserver-backend-x86_64-pc-windows-msvc.exe`), asegura `playit-windows-x86_64-signed.msi`, construye el frontend Vite, compila `craftuserver.exe` y genera el instalador NSIS en `src-tauri/target/release/bundle/nsis/`.

5. **Verificación final**
   - Confirma que existen y se actualizaron:
     - `src-tauri/target/release/craftuserver.exe`
     - `src-tauri/target/release/bundle/nsis/CraftUServer_*_x64-setup.exe`
   - Confirma con `git status --short --branch` que `main` quedó limpio tras la compilación.
   - Reporta al usuario el hash del commit integrado y la ruta/tamaño del instalador NSIS generado.
