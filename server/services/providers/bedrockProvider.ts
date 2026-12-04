import type { RemoteVersionOption } from "../../../shared/types";
import { fetchJson } from "../../utils/http";

const ENDSTONE_VERSIONS_URL =
  "https://raw.githubusercontent.com/EndstoneMC/bedrock-server-data/main/versions.json";
const KITTIZZ_DOWNLOADS_URL =
  "https://raw.githubusercontent.com/kittizz/bedrock-server-downloads/main/bedrock-server-downloads.json";

let cachedBedrock: { data: RemoteVersionOption[]; fetchedAt: number; platform: string } | null = null;

export function parseBedrockVersionIndex(
  payload: any,
  platform: NodeJS.Platform = process.platform
): RemoteVersionOption[] {
  const isWin = platform === "win32";
  const platformKey = isWin ? "windows" : "linux";
  const binFolder = isWin ? "bin-win" : "bin-linux";
  const options: RemoteVersionOption[] = [];

  // Format 1: kittizz { release: { "1.21.x": { windows: { url }, linux: { url } } } }
  if (payload?.release && typeof payload.release === "object") {
    for (const [ver, info] of Object.entries<any>(payload.release)) {
      const platformInfo = info?.[platformKey];
      const downloadUrl =
        platformInfo?.url ||
        (typeof platformInfo === "string" ? platformInfo : null) ||
        `https://www.minecraft.net/bedrockdedicatedserver/${binFolder}/bedrock-server-${ver}.zip`;
      options.push({
        mcVersion: ver,
        releaseType: "release",
        downloadUrl,
      });
    }
  } else if (Array.isArray(payload?.versions)) {
    // Format 2: EndstoneMC { versions: ["1.21.50.10", ...] }
    for (const item of payload.versions) {
      const ver = typeof item === "string" ? item : item?.version;
      if (!ver) continue;
      options.push({
        mcVersion: String(ver),
        releaseType: "release",
        downloadUrl: `https://www.minecraft.net/bedrockdedicatedserver/${binFolder}/bedrock-server-${ver}.zip`,
      });
    }
  } else if (payload && typeof payload === "object") {
    // Format 3: flat map { "1.21.x": { windows: ..., linux: ... } }
    for (const [ver, info] of Object.entries<any>(payload)) {
      if (!/^\d+\.\d+/.test(ver)) continue;
      const platformInfo = info?.[platformKey];
      const downloadUrl =
        platformInfo?.url ||
        (typeof platformInfo === "string" ? platformInfo : null) ||
        `https://www.minecraft.net/bedrockdedicatedserver/${binFolder}/bedrock-server-${ver}.zip`;
      options.push({
        mcVersion: ver,
        releaseType: "release",
        downloadUrl,
      });
    }
  }

  options.sort((a, b) => compareVersionDesc(a.mcVersion, b.mcVersion));
  return options;
}

function compareVersionDesc(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number(n) || 0);
  const pb = b.split(".").map((n) => Number(n) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return b.localeCompare(a);
}

export async function listBedrockVersions(
  platform: NodeJS.Platform = process.platform
): Promise<RemoteVersionOption[]> {
  if (
    cachedBedrock &&
    cachedBedrock.platform === platform &&
    Date.now() - cachedBedrock.fetchedAt < 10 * 60_000
  ) {
    return cachedBedrock.data;
  }

  let options: RemoteVersionOption[] = [];
  try {
    const kittizz = await fetchJson<any>(KITTIZZ_DOWNLOADS_URL);
    options = parseBedrockVersionIndex(kittizz, platform);
  } catch {
    // fallback below
  }

  if (options.length === 0) {
    try {
      const endstone = await fetchJson<any>(ENDSTONE_VERSIONS_URL);
      options = parseBedrockVersionIndex(endstone, platform);
    } catch {
      // fallback below
    }
  }

  const sliced = options.slice(0, 40);
  if (sliced.length > 0) {
    cachedBedrock = { data: sliced, fetchedAt: Date.now(), platform };
  }
  return sliced;
}

export async function resolveBedrockDownload(
  mcVersion: string,
  platform: NodeJS.Platform = process.platform
): Promise<{
  url: string;
  build: string;
  fileName: string;
}> {
  const isWin = platform === "win32";
  const binFolder = isWin ? "bin-win" : "bin-linux";
  const versions = await listBedrockVersions(platform);
  const match = versions.find((v) => v.mcVersion === mcVersion);
  const url =
    match?.downloadUrl ||
    `https://www.minecraft.net/bedrockdedicatedserver/${binFolder}/bedrock-server-${mcVersion}.zip`;

  return {
    url,
    build: isWin ? "win64" : "linux64",
    fileName: `bedrock-server-${mcVersion}.zip`,
  };
}
