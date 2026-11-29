import fs from "node:fs";
import path from "node:path";
import { downloadFile, fetchJson } from "../server/utils/http";

const ROOT = process.cwd();
const SIDECAR_DIR = path.join(ROOT, "src-tauri", "binaries");
const SIDECAR_OUT = path.join(
  SIDECAR_DIR,
  "craftuserver-backend-x86_64-pc-windows-msvc.exe"
);
const RESOURCES_DIR = path.join(ROOT, "src-tauri", "resources");
const RESOURCE_MSI = path.join(RESOURCES_DIR, "playit-windows-x86_64-signed.msi");
const DIST_MSI = path.join(ROOT, "dist", "playit-windows-x86_64-signed.msi");
const PLAYIT_RELEASES_API =
  "https://api.github.com/repos/playit-cloud/playit-agent/releases/latest";

const ifMissing = process.argv.includes("--if-missing");

async function run(cmd: string[]) {
  const proc = Bun.spawn(cmd, { stdout: "inherit", stderr: "inherit" });
  const code = await proc.exited;
  if (code !== 0) {
    throw new Error(`Comando fallo (${code}): ${cmd.join(" ")}`);
  }
}

async function ensureSidecar() {
  fs.mkdirSync(SIDECAR_DIR, { recursive: true });
  if (ifMissing && fs.existsSync(SIDECAR_OUT)) {
    console.log(`[prepare-tauri] Sidecar ya existe: ${SIDECAR_OUT}`);
    return;
  }

  console.log("[prepare-tauri] Compilando sidecar backend (Bun -> Windows x64)...");
  await run([
    "bun",
    "build",
    "--compile",
    "--target=bun-windows-x64",
    "server/index.ts",
    "--outfile",
    SIDECAR_OUT,
  ]);
  const stat = fs.statSync(SIDECAR_OUT);
  console.log(
    `[prepare-tauri] Sidecar listo: ${SIDECAR_OUT} (${(stat.size / (1024 * 1024)).toFixed(1)} MB)`
  );
}

async function ensurePlayitMsi() {
  fs.mkdirSync(RESOURCES_DIR, { recursive: true });
  if (fs.existsSync(RESOURCE_MSI)) {
    console.log(`[prepare-tauri] playit.gg MSI ya presente: ${RESOURCE_MSI}`);
    return;
  }

  if (fs.existsSync(DIST_MSI)) {
    console.log("[prepare-tauri] Copiando playit.gg MSI desde dist/...");
    fs.copyFileSync(DIST_MSI, RESOURCE_MSI);
    return;
  }

  console.log("[prepare-tauri] Descargando instalador oficial firmado de playit.gg (.msi)...");
  const release = await fetchJson<{
    tag_name?: string;
    assets: Array<{ name: string; browser_download_url: string }>;
  }>(PLAYIT_RELEASES_API);

  const msiAsset =
    release.assets?.find((a) => a.name.toLowerCase() === "playit-windows-x86_64-signed.msi") ||
    release.assets?.find(
      (a) =>
        a.name.toLowerCase().includes("windows") &&
        a.name.toLowerCase().includes("x86_64") &&
        a.name.toLowerCase().endsWith(".msi")
    );

  if (!msiAsset?.browser_download_url) {
    throw new Error(
      "No se encontro playit-windows-x86_64-signed.msi en GitHub Releases de playit-agent."
    );
  }

  await downloadFile({
    url: msiAsset.browser_download_url,
    destPath: RESOURCE_MSI,
  });
  console.log(
    `[prepare-tauri] playit.gg MSI descargado (${release.tag_name || "latest"}): ${RESOURCE_MSI}`
  );
}

await ensureSidecar();
await ensurePlayitMsi();
