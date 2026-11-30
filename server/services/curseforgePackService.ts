import fs from "node:fs";
import path from "node:path";
import yauzl from "yauzl";
import type { CurseForgeInspectResult, ModpackEngine } from "../../shared/types";
import { resolveSafeChildPath } from "../utils/paths";
import { isZipMagicBytes } from "../utils/zip";
import { neoforgeToMcVersion } from "./providers/neoforgeProvider";

const MAX_ZIP_ENTRIES = 25_000;
const MAX_UNCOMPRESSED_BYTES = 4 * 1024 * 1024 * 1024; // 4 GiB zip-bomb ceiling
const MAX_METADATA_READ_BYTES = 512 * 1024; // 512 KiB max per metadata text file

const OS_SCRIPT_OR_BIN_EXTENSIONS = new Set([
  ".bat",
  ".cmd",
  ".sh",
  ".ps1",
  ".psm1",
  ".command",
  ".exe",
  ".msi",
  ".vbs",
  ".vbe",
  ".wsf",
  ".com",
  ".scr",
  ".appimage",
]);

const SKIPPED_TOP_LEVEL_DIRS = new Set([
  "libraries",
  "versions",
  "logs",
  "crash-reports",
  ".fabric",
  ".mixin.out",
  "cache",
  "bundler",
]);

const SKIPPED_ROOT_FILES = new Set([
  "eula.txt",
  "manifest.json",
  "modlist.html",
  "variables.txt",
  "user_jvm_args.txt",
  "server-setup-config.yaml",
  "server-setup-config.yml",
  "startserver.bat",
  "startserver.sh",
  "start.bat",
  "start.sh",
  "run.bat",
  "run.sh",
  "launch.bat",
  "launch.sh",
  "launchserver.bat",
  "launchserver.sh",
  "install.bat",
  "install.sh",
  "ops.json",
  "whitelist.json",
  "banned-ips.json",
  "banned-players.json",
  "usercache.json",
  ".craftdock-launch.json",
  ".ds_store",
  "thumbs.db",
]);

const METADATA_TEXT_EXTENSIONS = new Set([
  ".json",
  ".txt",
  ".md",
  ".yaml",
  ".yml",
  ".toml",
  ".bat",
  ".cmd",
  ".sh",
  ".ps1",
  ".properties",
  ".cfg",
]);

export interface ZipEntryMeta {
  rawName: string;
  normalized: string;
  isDir: boolean;
  uncompressedSize: number;
}

export function isDangerousOsScript(relPath: string): boolean {
  const lower = relPath.toLowerCase();
  const ext = path.posix.extname(lower);
  return OS_SCRIPT_OR_BIN_EXTENSIONS.has(ext);
}

export function validateZipEntryPathSafety(rawFileName: string): string {
  if (!rawFileName || rawFileName.includes("\0")) {
    throw new Error(`Entrada ZIP inválida detectada: ${rawFileName}`);
  }
  const normalized = rawFileName.replace(/\\/g, "/");
  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error(`Archivo ZIP rechazado por seguridad (ruta absoluta): ${rawFileName}`);
  }
  const segments = normalized.split("/");
  if (segments.some((seg) => seg === "..")) {
    throw new Error(`Archivo ZIP rechazado por seguridad (Zip-Slip): ${rawFileName}`);
  }
  return normalized;
}

function isMacOsMetadataPath(normalized: string): boolean {
  const lower = normalized.toLowerCase();
  return (
    lower.startsWith("__macosx/") ||
    lower === "__macosx" ||
    lower.endsWith("/.ds_store") ||
    lower === ".ds_store"
  );
}

function detectRootPrefix(entries: ZipEntryMeta[]): string {
  const topSegments = new Set<string>();
  let hasRootFiles = false;

  for (const e of entries) {
    if (isMacOsMetadataPath(e.normalized)) continue;
    const trimmed = e.normalized.replace(/\/+$/, "");
    if (!trimmed) continue;
    const slashIdx = trimmed.indexOf("/");
    if (slashIdx === -1) {
      if (!e.isDir) {
        hasRootFiles = true;
        break;
      }
      topSegments.add(trimmed);
    } else {
      topSegments.add(trimmed.slice(0, slashIdx));
    }
  }

  if (hasRootFiles || topSegments.size !== 1) {
    return "";
  }

  const [singleRoot] = Array.from(topSegments);
  // Don't strip if the single root folder is itself a standard server subfolder like "mods" or "config"
  const standardServerDirs = new Set([
    "mods",
    "config",
    "defaultconfigs",
    "kubejs",
    "scripts",
    "overrides",
    "datapacks",
    "libraries",
  ]);
  if (standardServerDirs.has(singleRoot.toLowerCase())) {
    return "";
  }

  return `${singleRoot}/`;
}

function stripRootPrefix(normalized: string, rootPrefix: string): string {
  if (!rootPrefix) return normalized;
  if (normalized.startsWith(rootPrefix)) {
    return normalized.slice(rootPrefix.length);
  }
  return normalized;
}

function deriveSuggestedName(
  manifestName: string | null,
  rootPrefix: string,
  originalFileName: string
): string {
  const raw =
    manifestName?.trim() ||
    (rootPrefix ? rootPrefix.replace(/\/+$/, "") : "") ||
    originalFileName.replace(/\.zip$/i, "");

  const cleaned = raw
    .replace(/[-_]+/g, " ")
    .replace(/\b(server[\s_-]*pack|server[\s_-]*files)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  return (cleaned || "Servidor CurseForge").slice(0, 50);
}

function isPlausibleMcVersion(ver: string): boolean {
  return /^(1\.\d{1,2}(?:\.\d{1,2})?|2[6-9]\.\d{1,2}(?:\.\d{1,2})?)$/.test(ver.trim());
}

export function detectMetadataFromTextsAndPaths(input: {
  relPaths: string[];
  texts: Record<string, string>;
  fileNameHint?: string;
}): {
  engine: ModpackEngine | null;
  mcVersion: string | null;
  loaderVersion: string | null;
  manifestName: string | null;
  isCurseForgeManifest: boolean;
  manifestFileCount: number;
} {
  let engine: ModpackEngine | null = null;
  let mcVersion: string | null = null;
  let loaderVersion: string | null = null;
  let manifestName: string | null = null;
  let isCurseForgeManifest = false;
  let manifestFileCount = 0;

  const setIfMissing = (
    nextEngine?: ModpackEngine | null,
    nextMc?: string | null,
    nextLoader?: string | null
  ) => {
    if (!engine && nextEngine) engine = nextEngine;
    if (!mcVersion && nextMc && isPlausibleMcVersion(nextMc)) mcVersion = nextMc.trim();
    if (!loaderVersion && nextLoader && nextLoader.trim()) loaderVersion = nextLoader.trim();
  };

  // 1. CurseForge manifest.json (if bundled inside server pack or client profile)
  const manifestRaw = input.texts["manifest.json"];
  if (manifestRaw) {
    try {
      const parsed = JSON.parse(manifestRaw) as {
        manifestType?: string;
        name?: string;
        files?: unknown[];
        minecraft?: {
          version?: string;
          modLoaders?: Array<{ id?: string; primary?: boolean }>;
        };
      };
      if (parsed.manifestType === "minecraftModpack" || Array.isArray(parsed.files)) {
        isCurseForgeManifest = true;
        manifestFileCount = Array.isArray(parsed.files) ? parsed.files.length : 0;
      }
      if (typeof parsed.name === "string" && parsed.name.trim()) {
        manifestName = parsed.name.trim();
      }
      if (typeof parsed.minecraft?.version === "string") {
        setIfMissing(null, parsed.minecraft.version, null);
      }
      const loaders = parsed.minecraft?.modLoaders || [];
      const primaryLoader = loaders.find((l) => l.primary) || loaders[0];
      if (primaryLoader?.id) {
        const lid = primaryLoader.id.trim();
        const lower = lid.toLowerCase();
        if (lower.startsWith("neoforge-")) {
          setIfMissing("neoforge", null, lid.slice("neoforge-".length));
        } else if (lower.startsWith("forge-")) {
          setIfMissing("forge", null, lid.slice("forge-".length));
        } else if (lower.startsWith("fabric-")) {
          setIfMissing("fabric", null, lid.slice("fabric-".length));
        }
      }
    } catch {
      // Ignore malformed manifest.json
    }
  }

  // 2. ServerPackCreator variables.txt (very common in CurseForge Server Packs)
  const varsRaw = input.texts["variables.txt"];
  if (varsRaw) {
    const mcMatch = varsRaw.match(/^\s*MINECRAFT_VERSION\s*=\s*([^\r\n#]+)/im);
    const loaderMatch = varsRaw.match(/^\s*MODLOADER\s*=\s*([^\r\n#]+)/im);
    const loaderVerMatch = varsRaw.match(/^\s*MODLOADER_VERSION\s*=\s*([^\r\n#]+)/im);
    const parsedLoader = loaderMatch?.[1]?.trim().toLowerCase();
    const mappedEngine: ModpackEngine | null =
      parsedLoader === "neoforge"
        ? "neoforge"
        : parsedLoader === "fabric"
        ? "fabric"
        : parsedLoader === "forge"
        ? "forge"
        : null;
    setIfMissing(mappedEngine, mcMatch?.[1]?.trim() || null, loaderVerMatch?.[1]?.trim() || null);
  }

  // 3. Libraries & installer filenames inside ZIP paths
  for (const rel of input.relPaths) {
    const forgeLib = rel.match(
      /^libraries\/net\/minecraftforge\/forge\/(\d+\.\d+(?:\.\d+)?)-([0-9][0-9a-zA-Z._-]*)\//i
    );
    if (forgeLib) {
      setIfMissing("forge", forgeLib[1], forgeLib[2]);
    }

    const neoLib = rel.match(
      /^libraries\/net\/neoforged\/neoforge\/([0-9][0-9a-zA-Z._-]*)\//i
    );
    if (neoLib) {
      setIfMissing("neoforge", neoforgeToMcVersion(neoLib[1]), neoLib[1]);
    }

    const fabricLib = rel.match(
      /^libraries\/net\/fabricmc\/fabric-loader\/([0-9][0-9a-zA-Z._-]*)\//i
    );
    if (fabricLib) {
      setIfMissing("fabric", null, fabricLib[1]);
    }

    const base = path.posix.basename(rel);
    if (!rel.includes("/")) {
      const forgeJar = base.match(/^forge-(\d+\.\d+(?:\.\d+)?)-([0-9][0-9a-zA-Z._-]*?)(?:-installer|-universal|-shim)?\.jar$/i);
      if (forgeJar) {
        setIfMissing("forge", forgeJar[1], forgeJar[2]);
      }

      const neoJar = base.match(/^neoforge-([0-9][0-9a-zA-Z._-]*?)(?:-installer|-universal)?\.jar$/i);
      if (neoJar) {
        setIfMissing("neoforge", neoforgeToMcVersion(neoJar[1]), neoJar[1]);
      }

      const fabricJar = base.match(
        /^fabric-server-mc\.(\d+\.\d+(?:\.\d+)?)-loader\.([0-9.]+)/i
      );
      if (fabricJar) {
        setIfMissing("fabric", fabricJar[1], fabricJar[2]);
      } else if (/^fabric-server-launch\.jar$/i.test(base)) {
        setIfMissing("fabric", null, null);
      }
    }
  }

  // 4. Plain-text inspection of launch scripts / YAML configs (NEVER executed!)
  for (const [key, content] of Object.entries(input.texts)) {
    if (key === "manifest.json" || key === "variables.txt") continue;

    const forgeArgs = content.match(
      /libraries[\\/]net[\\/]minecraftforge[\\/]forge[\\/](\d+\.\d+(?:\.\d+)?)-([0-9][0-9a-zA-Z._-]*)[\\/]/i
    );
    if (forgeArgs) {
      setIfMissing("forge", forgeArgs[1], forgeArgs[2]);
    }

    const neoArgs = content.match(
      /libraries[\\/]net[\\/]neoforged[\\/]neoforge[\\/]([0-9][0-9a-zA-Z._-]*)[\\/]/i
    );
    if (neoArgs) {
      setIfMissing("neoforge", neoforgeToMcVersion(neoArgs[1]), neoArgs[1]);
    }

    const forgeInst = content.match(
      /forge-(\d+\.\d+(?:\.\d+)?)-([0-9][0-9a-zA-Z._-]*?)(?:-installer|-universal|-shim)?\.jar/i
    );
    if (forgeInst) {
      setIfMissing("forge", forgeInst[1], forgeInst[2]);
    }

    const neoInst = content.match(/neoforge-([0-9][0-9a-zA-Z._-]*?)(?:-installer)?\.jar/i);
    if (neoInst) {
      setIfMissing("neoforge", neoforgeToMcVersion(neoInst[1]), neoInst[1]);
    }

    const fabricInst = content.match(
      /fabric-server-mc\.(\d+\.\d+(?:\.\d+)?)-loader\.([0-9.]+)/i
    );
    if (fabricInst) {
      setIfMissing("fabric", fabricInst[1], fabricInst[2]);
    } else if (/fabric-server-launch\.jar/i.test(content)) {
      setIfMissing("fabric", null, null);
    }

    const kvMc = content.match(/(?:MC_VERSION|MINECRAFT_VERSION|mcVersion)\s*[:=]\s*["']?(\d+\.\d+(?:\.\d+)?)["']?/i);
    if (kvMc) setIfMissing(null, kvMc[1], null);

    const kvNeo = content.match(/(?:NEOFORGE_VERSION|neoforgeVersion)\s*[:=]\s*["']?([0-9][0-9a-zA-Z._-]*)["']?/i);
    if (kvNeo) setIfMissing("neoforge", neoforgeToMcVersion(kvNeo[1]), kvNeo[1]);

    const kvForge = content.match(/(?:FORGE_VERSION|forgeVersion)\s*[:=]\s*["']?([0-9][0-9a-zA-Z._-]*)["']?/i);
    if (kvForge) setIfMissing("forge", null, kvForge[1]);

    const kvFabric = content.match(/(?:FABRIC_VERSION|FABRIC_LOADER_VERSION|fabricVersion)\s*[:=]\s*["']?([0-9.]+)["']?/i);
    if (kvFabric) setIfMissing("fabric", null, kvFabric[1]);
  }

  // 5. Mod JAR filenames (consensus signal for engine/mcVersion if still missing)
  const modFiles = input.relPaths.filter(
    (p) => /^mods\/[^/]+\.jar(?:\.disabled)?$/i.test(p)
  );
  if ((!engine || !mcVersion) && modFiles.length > 0) {
    const engineVotes: Record<ModpackEngine, number> = { forge: 0, neoforge: 0, fabric: 0 };
    const mcVotes = new Map<string, number>();

    for (const modPath of modFiles) {
      const name = path.posix.basename(modPath).toLowerCase();
      if (name.includes("fabric-api") || /(?:^|[-_+])fabric(?:[-_+.]|$)/.test(name)) {
        engineVotes.fabric += name.includes("fabric-api") ? 5 : 1;
      }
      if (/(?:^|[-_+])neoforge(?:[-_+.]|$)/.test(name)) {
        engineVotes.neoforge += 2;
      } else if (/(?:^|[-_+])forge(?:[-_+.]|$)/.test(name)) {
        engineVotes.forge += 1;
      }

      const mcMatches = name.matchAll(
        /(?:^|[-_+mc.])(1\.(?:1[2-9]|2[0-5])(?:\.\d{1,2})?)(?=$|[-_+]|(?:\.jar))/g
      );
      for (const m of mcMatches) {
        const ver = m[1];
        if (isPlausibleMcVersion(ver)) {
          mcVotes.set(ver, (mcVotes.get(ver) || 0) + 1);
        }
      }
    }

    if (!engine) {
      const ranked = (Object.entries(engineVotes) as Array<[ModpackEngine, number]>).sort(
        (a, b) => b[1] - a[1]
      );
      if (ranked[0][1] >= 2 && ranked[0][1] > ranked[1][1]) {
        engine = ranked[0][0];
      }
    }

    if (!mcVersion && mcVotes.size > 0) {
      const rankedMc = Array.from(mcVotes.entries()).sort((a, b) => b[1] - a[1]);
      if (rankedMc[0][1] >= 2 || (modFiles.length === 1 && rankedMc[0][1] === 1)) {
        mcVersion = rankedMc[0][0];
      }
    }
  }

  // 6. Optional hint from ZIP filename itself if still missing
  if ((!engine || !mcVersion) && input.fileNameHint) {
    const hint = input.fileNameHint.toLowerCase();
    if (!engine) {
      if (/\bneoforge\b/.test(hint)) engine = "neoforge";
      else if (/\bfabric\b/.test(hint)) engine = "fabric";
      else if (/\bforge\b/.test(hint)) engine = "forge";
    }
    if (!mcVersion) {
      const m = hint.match(/(?:^|[^0-9.])(1\.(?:1[2-9]|2[0-5])(?:\.\d{1,2})?)(?=$|[^0-9.])/);
      if (m && isPlausibleMcVersion(m[1])) {
        mcVersion = m[1];
      }
    }
  }

  return {
    engine,
    mcVersion,
    loaderVersion,
    manifestName,
    isCurseForgeManifest,
    manifestFileCount,
  };
}

export function shouldExtractServerPackEntry(relPath: string): {
  extract: boolean;
  reason?: "script" | "runtime" | "metadata";
} {
  const clean = relPath.replace(/^\/+/, "");
  if (!clean || isMacOsMetadataPath(clean)) {
    return { extract: false, reason: "metadata" };
  }

  if (isDangerousOsScript(clean)) {
    return { extract: false, reason: "script" };
  }

  const lower = clean.toLowerCase();
  const segments = lower.split("/");
  const top = segments[0];

  if (SKIPPED_TOP_LEVEL_DIRS.has(top)) {
    return { extract: false, reason: "runtime" };
  }

  if (segments.length === 1) {
    if (SKIPPED_ROOT_FILES.has(top)) {
      return { extract: false, reason: "metadata" };
    }
    // Never extract root server/installer JARs (CraftUServer installs the official engine JAR)
    if (top.endsWith(".jar") || top.endsWith(".jar.log")) {
      return { extract: false, reason: "runtime" };
    }
  }

  // Never extract native binaries
  if (lower.endsWith(".dll") || lower.endsWith(".so") || lower.endsWith(".dylib")) {
    return { extract: false, reason: "script" };
  }

  return { extract: true };
}

async function scanZipMetadata(
  zipPath: string
): Promise<{
  entries: ZipEntryMeta[];
  totalUncompressedBytes: number;
  readSmallText: (normalizedPath: string) => Promise<string | null>;
}> {
  const entries: ZipEntryMeta[] = [];
  let totalUncompressedBytes = 0;

  await new Promise<void>((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true }, (err, zipfile) => {
      if (err || !zipfile) {
        return reject(new Error("El archivo ZIP está dañado o no es un archivo ZIP válido."));
      }

      zipfile.readEntry();
      zipfile.on("entry", (entry) => {
        if (entries.length >= MAX_ZIP_ENTRIES) {
          zipfile.close();
          return reject(
            new Error(
              `El archivo ZIP excede el límite seguro de ${MAX_ZIP_ENTRIES.toLocaleString("es")} entradas.`
            )
          );
        }

        let normalized: string;
        try {
          normalized = validateZipEntryPathSafety(entry.fileName);
        } catch (secErr) {
          zipfile.close();
          return reject(secErr);
        }

        totalUncompressedBytes += entry.uncompressedSize || 0;
        if (totalUncompressedBytes > MAX_UNCOMPRESSED_BYTES) {
          zipfile.close();
          return reject(
            new Error("El archivo ZIP excede el tamaño máximo permitido (4 GB descomprimidos).")
          );
        }

        entries.push({
          rawName: entry.fileName,
          normalized,
          isDir: /\/$/.test(normalized),
          uncompressedSize: entry.uncompressedSize || 0,
        });

        zipfile.readEntry();
      });

      zipfile.on("end", () => resolve());
      zipfile.on("error", (zErr) =>
        reject(new Error(`Archivo ZIP inválido o corrupto: ${zErr.message}`))
      );
    });
  });

  const readSmallText = (targetNormalized: string): Promise<string | null> => {
    return new Promise((resolve, reject) => {
      yauzl.open(zipPath, { lazyEntries: true }, (err, zipfile) => {
        if (err || !zipfile) return reject(err || new Error("No se pudo abrir el ZIP."));
        let found = false;
        zipfile.readEntry();
        zipfile.on("entry", (entry) => {
          const norm = entry.fileName.replace(/\\/g, "/");
          if (norm === targetNormalized && !/\/$/.test(norm)) {
            found = true;
            if ((entry.uncompressedSize || 0) > MAX_METADATA_READ_BYTES) {
              zipfile.close();
              return resolve(null);
            }
            zipfile.openReadStream(entry, (sErr, stream) => {
              if (sErr || !stream) {
                zipfile.close();
                return resolve(null);
              }
              const chunks: Buffer[] = [];
              let readBytes = 0;
              stream.on("data", (chunk) => {
                readBytes += chunk.length;
                if (readBytes <= MAX_METADATA_READ_BYTES) {
                  chunks.push(Buffer.from(chunk));
                }
              });
              stream.on("end", () => {
                zipfile.close();
                resolve(Buffer.concat(chunks).toString("utf-8"));
              });
              stream.on("error", () => {
                zipfile.close();
                resolve(null);
              });
            });
          } else {
            zipfile.readEntry();
          }
        });
        zipfile.on("end", () => {
          if (!found) resolve(null);
        });
        zipfile.on("error", () => resolve(null));
      });
    });
  };

  return { entries, totalUncompressedBytes, readSmallText };
}

export async function inspectCurseForgeZip(
  zipPath: string,
  originalFileName = "server-pack.zip"
): Promise<CurseForgeInspectResult> {
  if (!fs.existsSync(zipPath)) {
    throw new Error("El archivo ZIP temporal no existe.");
  }

  const fd = fs.openSync(zipPath, "r");
  const header = new Uint8Array(4);
  try {
    fs.readSync(fd, header, 0, 4, 0);
  } finally {
    fs.closeSync(fd);
  }

  if (!isZipMagicBytes(header)) {
    throw new Error("El archivo seleccionado no es un ZIP válido (cabecera ZIP incorrecta).");
  }

  const { entries, totalUncompressedBytes, readSmallText } = await scanZipMetadata(zipPath);

  if (entries.length === 0) {
    return {
      valid: false,
      kind: "invalid",
      error: "El archivo ZIP está vacío.",
      fileName: originalFileName,
      suggestedName: deriveSuggestedName(null, "", originalFileName),
      detectedEngine: null,
      detectedMcVersion: null,
      detectedLoaderVersion: null,
      needsEngineSelection: true,
      needsMcVersionSelection: true,
      rootPrefix: "",
      modCount: 0,
      configCount: 0,
      ignoredScriptCount: 0,
      totalEntries: 0,
      totalUncompressedBytes: 0,
      warnings: [],
    };
  }

  const rootPrefix = detectRootPrefix(entries);
  const relEntries = entries
    .filter((e) => !isMacOsMetadataPath(e.normalized))
    .map((e) => ({
      ...e,
      rel: stripRootPrefix(e.normalized, rootPrefix),
    }))
    .filter((e) => Boolean(e.rel));

  const fileEntries = relEntries.filter((e) => !e.isDir);
  const relFilePaths = fileEntries.map((e) => e.rel);

  // Read only small root metadata/script files as plain text (never executed)
  const texts: Record<string, string> = {};
  let rootTextFilesRead = 0;
  for (const e of fileEntries) {
    const lowerRel = e.rel.toLowerCase();
    const ext = path.posix.extname(lowerRel);
    if (
      !lowerRel.includes("/") &&
      METADATA_TEXT_EXTENSIONS.has(ext) &&
      e.uncompressedSize <= MAX_METADATA_READ_BYTES &&
      rootTextFilesRead < 25
    ) {
      const txt = await readSmallText(e.normalized);
      if (txt !== null) {
        texts[lowerRel] = txt;
        rootTextFilesRead++;
      }
    }
  }

  const modFiles = relFilePaths.filter((p) => /^mods\/.+\.jar(?:\.disabled)?$/i.test(p));
  const configFiles = relFilePaths.filter((p) =>
    /^(?:config|defaultconfigs|kubejs|scripts|datapacks|global_packs|openloader|paxi)\//i.test(p)
  );
  const ignoredScripts = relFilePaths.filter((p) => isDangerousOsScript(p));
  const hasModrinthIndex = relFilePaths.some((p) => p.toLowerCase() === "modrinth.index.json");
  const hasOverridesDir = relFilePaths.some((p) => p.toLowerCase().startsWith("overrides/"));

  const meta = detectMetadataFromTextsAndPaths({
    relPaths: relFilePaths,
    texts,
    fileNameHint: `${rootPrefix} ${originalFileName}`,
  });

  const suggestedName = deriveSuggestedName(meta.manifestName, rootPrefix, originalFileName);

  // Reject Modrinth .mrpack uploaded here
  if (hasModrinthIndex && modFiles.length === 0) {
    return {
      valid: false,
      kind: "mrpack",
      error:
        "Este archivo es un modpack de Modrinth (.mrpack), no un Server Pack de CurseForge (.zip). Usa la opción de Modrinth en «Modpack Directo» o importa el .mrpack dentro de un servidor.",
      fileName: originalFileName,
      suggestedName,
      detectedEngine: meta.engine,
      detectedMcVersion: meta.mcVersion,
      detectedLoaderVersion: meta.loaderVersion,
      needsEngineSelection: !meta.engine,
      needsMcVersionSelection: !meta.mcVersion,
      rootPrefix,
      modCount: 0,
      configCount: configFiles.length,
      ignoredScriptCount: ignoredScripts.length,
      totalEntries: fileEntries.length,
      totalUncompressedBytes,
      warnings: [],
    };
  }

  // Detect CurseForge Client Profile (manifest.json + overrides/ without mods/*.jar)
  if ((meta.isCurseForgeManifest || hasOverridesDir) && modFiles.length === 0) {
    return {
      valid: false,
      kind: "client_profile",
      error:
        "Este ZIP es un perfil de cliente de CurseForge, no un Server Pack (contiene manifest.json/overrides sin los mods .jar del servidor). En CurseForge abre el modpack → pestaña «Files» → elige la versión → sección «Additional Files» o «Server Packs» y descarga el archivo «Server Pack (.zip)».",
      fileName: originalFileName,
      suggestedName,
      detectedEngine: meta.engine,
      detectedMcVersion: meta.mcVersion,
      detectedLoaderVersion: meta.loaderVersion,
      needsEngineSelection: !meta.engine,
      needsMcVersionSelection: !meta.mcVersion,
      rootPrefix,
      modCount: 0,
      configCount: configFiles.length,
      ignoredScriptCount: ignoredScripts.length,
      totalEntries: fileEntries.length,
      totalUncompressedBytes,
      warnings: [],
    };
  }

  // Detect script-only server starter packs with no mods included
  if (modFiles.length === 0 && ignoredScripts.length > 0 && configFiles.length === 0) {
    return {
      valid: false,
      kind: "script_only",
      error:
        "Este ZIP solo contiene scripts instaladores sin carpeta mods/. Por seguridad, CraftUServer no ejecuta scripts externos. Descarga un Server Pack de CurseForge (.zip) que incluya directamente la carpeta mods/ y la configuración.",
      fileName: originalFileName,
      suggestedName,
      detectedEngine: meta.engine,
      detectedMcVersion: meta.mcVersion,
      detectedLoaderVersion: meta.loaderVersion,
      needsEngineSelection: !meta.engine,
      needsMcVersionSelection: !meta.mcVersion,
      rootPrefix,
      modCount: 0,
      configCount: 0,
      ignoredScriptCount: ignoredScripts.length,
      totalEntries: fileEntries.length,
      totalUncompressedBytes,
      warnings: [],
    };
  }

  // Reject unrelated ZIPs without mods or modpack configs
  if (modFiles.length === 0 && configFiles.length === 0) {
    return {
      valid: false,
      kind: "invalid",
      error:
        "Este archivo ZIP no parece ser un Server Pack de CurseForge válido: no se encontró una carpeta mods/ con archivos .jar ni carpetas de configuración (config/, defaultconfigs/, kubejs/).",
      fileName: originalFileName,
      suggestedName,
      detectedEngine: meta.engine,
      detectedMcVersion: meta.mcVersion,
      detectedLoaderVersion: meta.loaderVersion,
      needsEngineSelection: !meta.engine,
      needsMcVersionSelection: !meta.mcVersion,
      rootPrefix,
      modCount: 0,
      configCount: 0,
      ignoredScriptCount: ignoredScripts.length,
      totalEntries: fileEntries.length,
      totalUncompressedBytes,
      warnings: [],
    };
  }

  const warnings: string[] = [];
  if (ignoredScripts.length > 0) {
    warnings.push(
      `Se omitirán ${ignoredScripts.length} script(s) del paquete (.bat/.sh/.ps1) por seguridad; CraftUServer iniciará el servidor con su motor oficial.`
    );
  }
  if (modFiles.length === 0 && configFiles.length > 0) {
    warnings.push(
      "El paquete contiene configuración pero no incluye archivos .jar en mods/."
    );
  }

  return {
    valid: true,
    kind: "server_pack",
    fileName: originalFileName,
    suggestedName,
    detectedEngine: meta.engine,
    detectedMcVersion: meta.mcVersion,
    detectedLoaderVersion: meta.loaderVersion,
    needsEngineSelection: !meta.engine,
    needsMcVersionSelection: !meta.mcVersion,
    rootPrefix,
    modCount: modFiles.length,
    configCount: configFiles.length,
    ignoredScriptCount: ignoredScripts.length,
    totalEntries: fileEntries.length,
    totalUncompressedBytes,
    warnings,
  };
}

export async function extractCurseForgeServerPack(
  zipPath: string,
  serverDir: string,
  inspection: CurseForgeInspectResult,
  onProgress?: (detail: string, percent: number) => void
): Promise<{
  extractedFiles: number;
  modCount: number;
  configCount: number;
  skippedScripts: number;
  hasPackProperties: boolean;
}> {
  if (!inspection.valid || inspection.kind !== "server_pack") {
    throw new Error(inspection.error || "El archivo ZIP no es un Server Pack válido.");
  }

  fs.mkdirSync(serverDir, { recursive: true });

  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true }, (err, zipfile) => {
      if (err || !zipfile) {
        return reject(err || new Error("No se pudo abrir el Server Pack ZIP."));
      }

      let extractedFiles = 0;
      let modCount = 0;
      let configCount = 0;
      let skippedScripts = 0;
      let hasPackProperties = false;
      let writtenBytes = 0;
      let processed = 0;
      const total = Math.max(1, inspection.totalEntries);

      zipfile.readEntry();
      zipfile.on("entry", (entry) => {
        let normalized: string;
        try {
          normalized = validateZipEntryPathSafety(entry.fileName);
        } catch (secErr) {
          zipfile.close();
          return reject(secErr);
        }

        if (isMacOsMetadataPath(normalized)) {
          zipfile.readEntry();
          return;
        }

        const rel = stripRootPrefix(normalized, inspection.rootPrefix);
        if (!rel || /\/$/.test(rel)) {
          zipfile.readEntry();
          return;
        }

        processed++;
        const decision = shouldExtractServerPackEntry(rel);
        if (!decision.extract) {
          if (decision.reason === "script") skippedScripts++;
          zipfile.readEntry();
          return;
        }

        let safeTarget: string;
        try {
          safeTarget = resolveSafeChildPath(serverDir, rel);
        } catch {
          zipfile.close();
          return reject(
            new Error(`Archivo ZIP rechazado por seguridad (Zip-Slip): ${entry.fileName}`)
          );
        }

        fs.mkdirSync(path.dirname(safeTarget), { recursive: true });
        zipfile.openReadStream(entry, (streamErr, readStream) => {
          if (streamErr || !readStream) {
            zipfile.close();
            return reject(streamErr || new Error(`Error leyendo ${rel} del ZIP.`));
          }

          const writeStream = fs.createWriteStream(safeTarget);
          let aborted = false;

          readStream.on("data", (chunk: Buffer) => {
            writtenBytes += chunk.length;
            if (writtenBytes > MAX_UNCOMPRESSED_BYTES && !aborted) {
              aborted = true;
              readStream.destroy();
              writeStream.destroy();
              zipfile.close();
              reject(
                new Error(
                  "Extracción cancelada: el ZIP excede el límite seguro de 4 GB descomprimidos."
                )
              );
            }
          });

          readStream.on("error", (rErr) => {
            if (aborted) return;
            aborted = true;
            writeStream.destroy();
            zipfile.close();
            reject(rErr);
          });

          writeStream.on("error", (wErr) => {
            if (aborted) return;
            aborted = true;
            readStream.destroy();
            zipfile.close();
            reject(wErr);
          });

          writeStream.on("finish", () => {
            if (aborted) return;
            extractedFiles++;
            if (/^mods\/.+\.jar(?:\.disabled)?$/i.test(rel)) modCount++;
            if (
              /^(?:config|defaultconfigs|kubejs|scripts|datapacks|global_packs|openloader|paxi)\//i.test(
                rel
              )
            ) {
              configCount++;
            }
            if (rel.toLowerCase() === "server.properties") {
              hasPackProperties = true;
            }
            if (onProgress && (extractedFiles % 10 === 0 || processed === total)) {
              onProgress(
                `Extrayendo ${path.posix.basename(rel)} (${extractedFiles} archivos)...`,
                Math.min(95, Math.round((processed / total) * 100))
              );
            }
            zipfile.readEntry();
          });

          readStream.pipe(writeStream);
        });
      });

      zipfile.on("end", () =>
        resolve({
          extractedFiles,
          modCount,
          configCount,
          skippedScripts,
          hasPackProperties,
        })
      );
      zipfile.on("error", reject);
    });
  });
}
