import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { CraftDockDB } from "../db/database";
import { eventBus } from "../utils/eventBus";
import { downloadFile } from "../utils/http";
import { extractZipArchive } from "../utils/zip";

const inFlightDownloads = new Map<number, Promise<string>>();

export function getJavaExecutablePath(
  runtimesDir: string,
  javaMajor: number,
  platform: NodeJS.Platform = process.platform
): string {
  const binName = platform === "win32" ? "java.exe" : "java";
  return path.join(runtimesDir, `jre-${javaMajor}`, "bin", binName);
}

export function buildAdoptiumDownloadUrls(
  javaMajor: number,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): { jreUrl: string; jdkUrl: string; archiveExt: ".zip" | ".tar.gz" } {
  const osParam = platform === "win32" ? "windows" : "linux";
  const archParam = arch === "arm64" ? "aarch64" : "x64";
  const archiveExt = platform === "win32" ? ".zip" : ".tar.gz";
  return {
    jreUrl: `https://api.adoptium.net/v3/binary/latest/${javaMajor}/ga/${osParam}/${archParam}/jre/hotspot/normal/eclipse`,
    jdkUrl: `https://api.adoptium.net/v3/binary/latest/${javaMajor}/ga/${osParam}/${archParam}/jdk/hotspot/normal/eclipse`,
    archiveExt,
  };
}

async function extractTarGzArchive(tarGzPath: string, targetDir: string): Promise<void> {
  fs.mkdirSync(targetDir, { recursive: true });
  const proc = Bun.spawn(["tar", "-xzf", tarGzPath, "-C", targetDir, "--strip-components=1"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const exitCode = await proc.exited;
  if (exitCode !== 0) {
    const stderr = proc.stderr ? await new Response(proc.stderr).text().catch(() => "") : "";
    throw new Error(
      `No se pudo extraer el paquete tar.gz de Java (código ${exitCode}): ${stderr.trim()}`
    );
  }
}

export async function ensureJavaRuntime(
  db: CraftDockDB,
  javaMajor: number
): Promise<string> {
  const exePath = getJavaExecutablePath(db.paths.runtimesDir, javaMajor);
  if (fs.existsSync(exePath)) {
    return exePath;
  }

  const existing = inFlightDownloads.get(javaMajor);
  if (existing) return existing;

  const task = downloadAndInstallJava(db, javaMajor).finally(() => {
    inFlightDownloads.delete(javaMajor);
  });
  inFlightDownloads.set(javaMajor, task);
  return task;
}

async function downloadAndInstallJava(
  db: CraftDockDB,
  javaMajor: number
): Promise<string> {
  const taskId = `java-${javaMajor}-${crypto.randomUUID().slice(0, 6)}`;
  const targetDir = path.join(db.paths.runtimesDir, `jre-${javaMajor}`);
  const { jreUrl, jdkUrl, archiveExt } = buildAdoptiumDownloadUrls(javaMajor);
  const tempArchive = path.join(db.paths.tmpDir, `temurin-jre-${javaMajor}-${Date.now()}${archiveExt}`);

  eventBus.emitProgress({
    taskId,
    scope: "runtime",
    title: `Instalando Java ${javaMajor} (Adoptium Temurin)`,
    detail: "Conectando con los servidores oficiales de Eclipse Adoptium...",
    percent: 2,
    status: "running",
  });

  try {
    try {
      await downloadFile({
        url: jreUrl,
        destPath: tempArchive,
        onProgress: (downloaded, total, percent) => {
          const mb = (downloaded / (1024 * 1024)).toFixed(1);
          const totalMb = total > 0 ? ` / ${(total / (1024 * 1024)).toFixed(1)} MB` : " MB";
          eventBus.emitProgress({
            taskId,
            scope: "runtime",
            title: `Descargando Java ${javaMajor} portable`,
            detail: `${mb}${totalMb}`,
            percent: Math.min(82, Math.round(percent * 0.82)),
            status: "running",
          });
        },
      });
    } catch {
      await downloadFile({
        url: jdkUrl,
        destPath: tempArchive,
        onProgress: (downloaded, total, percent) => {
          const mb = (downloaded / (1024 * 1024)).toFixed(1);
          const totalMb = total > 0 ? ` / ${(total / (1024 * 1024)).toFixed(1)} MB` : " MB";
          eventBus.emitProgress({
            taskId,
            scope: "runtime",
            title: `Descargando Java ${javaMajor} (JDK portable)`,
            detail: `${mb}${totalMb}`,
            percent: Math.min(82, Math.round(percent * 0.82)),
            status: "running",
          });
        },
      });
    }

    eventBus.emitProgress({
      taskId,
      scope: "runtime",
      title: `Extrayendo Java ${javaMajor}`,
      detail: "Descomprimiendo archivos en la carpeta de datos (runtimes)...",
      percent: 88,
      status: "running",
    });

    if (fs.existsSync(targetDir)) {
      fs.rmSync(targetDir, { recursive: true, force: true });
    }
    if (archiveExt === ".tar.gz") {
      await extractTarGzArchive(tempArchive, targetDir);
    } else {
      await extractZipArchive(tempArchive, targetDir, { stripTopLevelDir: true });
    }

    const exePath = getJavaExecutablePath(db.paths.runtimesDir, javaMajor);
    if (!fs.existsSync(exePath)) {
      throw new Error(`No se encontró ${path.basename(exePath)} tras extraer Java ${javaMajor}.`);
    }
    if (process.platform !== "win32") {
      try {
        fs.chmodSync(exePath, 0o755);
      } catch {
        // non-fatal if already executable
      }
    }

    eventBus.emitProgress({
      taskId,
      scope: "runtime",
      title: `Java ${javaMajor} listo`,
      detail: "Instalado correctamente en la carpeta de datos de CraftUServer.",
      percent: 100,
      status: "done",
    });

    return exePath;
  } catch (err: any) {
    eventBus.emitProgress({
      taskId,
      scope: "runtime",
      title: `Error instalando Java ${javaMajor}`,
      detail: err?.message || "No se pudo descargar Java.",
      percent: 0,
      status: "error",
    });
    throw err;
  } finally {
    if (fs.existsSync(tempArchive)) {
      fs.rmSync(tempArchive, { force: true });
    }
  }
}
