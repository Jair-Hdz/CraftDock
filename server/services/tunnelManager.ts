import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { TunnelStatus } from "../../shared/types";
import type { CraftDockDB } from "../db/database";
import { eventBus } from "../utils/eventBus";
import { downloadFile, fetchJson } from "../utils/http";

const PLAYIT_RELEASES_API =
  "https://api.github.com/repos/playit-cloud/playit-agent/releases/latest";

const OFFICIAL_PLAYIT_DIRS = [
  "C:\\Program Files\\playit_gg\\bin",
  "C:\\Program Files (x86)\\playit_gg\\bin",
];

const PLAYITD_LOG_PATH = "C:\\ProgramData\\playit_gg\\logs\\playitd.log";

interface PlayitReleaseAsset {
  name: string;
  browser_download_url: string;
}

/**
 * Extracts playit.gg public addresses from a log line, including `.tun.ply.gg` and `.gl.joinmc.link`.
 */
export function extractPlayitAddresses(line: string): string[] {
  const matches = line.match(
    /[a-zA-Z0-9-]+\.(?:(?:gl|tun|at)\.(?:joinmc\.link|ply\.gg|at\.ply\.gg)|gl\.at\.ply\.gg|joinmc\.link|ply\.gg|auto\.playit\.gg)(?::\d+)?/g
  );
  if (!matches) return [];
  return Array.from(new Set(matches));
}

/**
 * Parses playitd.log text to extract active tunnel count, verification state,
 * configured local ports (origin_addr), and any public domains.
 */
export function parsePlayitDaemonLog(logText: string): {
  tunnelCount: number;
  verified: boolean;
  detectedLocalPorts: number[];
  detectedAddresses: string[];
} {
  let tunnelCount = 0;
  let verified = false;
  const ports = new Set<number>();
  const addrs = new Set<string>();

  const lines = logText.split(/\r?\n/);
  for (const line of lines) {
    const tcMatch = line.match(/tunnel_count=(\d+)/);
    if (tcMatch) {
      tunnelCount = Number(tcMatch[1]);
    }
    if (/account_status="verified"/i.test(line)) {
      verified = true;
    }
    const originMatch = line.match(/origin_addr=(?:127\.0\.0\.1|localhost):(\d+)/i);
    if (originMatch) {
      const p = Number(originMatch[1]);
      if (p > 0 && p <= 65535) ports.add(p);
    }
    for (const addr of extractPlayitAddresses(line)) {
      addrs.add(addr);
    }
  }

  return {
    tunnelCount,
    verified,
    detectedLocalPorts: Array.from(ports).sort((a, b) => a - b),
    detectedAddresses: Array.from(addrs),
  };
}

export class TunnelManager {
  private proc: ReturnType<typeof Bun.spawn> | null = null;
  private status: TunnelStatus;
  private readonly fallbackCliPath: string;
  private readonly fallbackGuiPath: string;
  private readonly secretPath: string;

  constructor(private readonly db: CraftDockDB) {
    const linuxArch = process.arch === "arm64" ? "aarch64" : "amd64";
    this.fallbackCliPath =
      process.platform === "win32"
        ? path.join(db.paths.binDir, "playit-windows-x86_64.exe")
        : path.join(db.paths.binDir, `playit-linux-${linuxArch}`);
    this.fallbackGuiPath = path.join(db.paths.binDir, "playit-gui-windows-x86_64.exe");
    this.secretPath = path.join(db.paths.playitDir, "playit.toml");

    const cli = this.findCliBinary();
    const gui = this.findGuiBinary();
    const installed = Boolean(cli || gui);

    this.status = {
      installed,
      serviceInstalled: Boolean(this.findOfficialServiceExe()),
      guiInstalled: Boolean(gui),
      secretConfigured:
        process.platform !== "win32" &&
        fs.existsSync(this.secretPath) &&
        fs.statSync(this.secretPath).size > 0,
      tunnelCount: 0,
      running: false,
      state: installed ? "stopped" : "not_installed",
      claimUrl: null,
      detectedAddresses: [],
      detectedLocalPorts: [],
      recentLogs: [],
      errorMessage: null,
    };

    if (installed) {
      void this.refreshStatus();
    }
  }

  private hasLinuxSecretFile(): boolean {
    const candidates = [
      this.secretPath,
      path.join(this.db.paths.playitDir, "playit", "playit.toml"),
      path.join(this.db.paths.playitDir, ".config", "playit", "playit.toml"),
    ];
    return candidates.some((p) => {
      try {
        return fs.existsSync(p) && fs.statSync(p).size > 0;
      } catch {
        return false;
      }
    });
  }

  private findOfficialServiceExe(): string | null {
    if (process.platform !== "win32") return null;
    for (const dir of OFFICIAL_PLAYIT_DIRS) {
      const candidate = path.join(dir, "playitd.exe");
      if (fs.existsSync(candidate)) return candidate;
    }
    return null;
  }

  private findCliBinary(): string | null {
    if (process.platform === "win32") {
      for (const dir of OFFICIAL_PLAYIT_DIRS) {
        const candidate = path.join(dir, "playit.exe");
        if (fs.existsSync(candidate)) return candidate;
      }
      if (fs.existsSync(this.fallbackCliPath)) return this.fallbackCliPath;
      return null;
    }

    if (fs.existsSync(this.fallbackCliPath)) return this.fallbackCliPath;
    for (const candidate of ["/usr/local/bin/playit", "/usr/bin/playit"]) {
      if (fs.existsSync(candidate)) return candidate;
    }
    return null;
  }

  private findGuiBinary(): string | null {
    if (process.platform !== "win32") return null;
    for (const dir of OFFICIAL_PLAYIT_DIRS) {
      const candidate = path.join(dir, "playit-gui.exe");
      if (fs.existsSync(candidate)) return candidate;
    }
    if (fs.existsSync(this.fallbackGuiPath)) return this.fallbackGuiPath;
    return null;
  }

  private findBundledMsi(): string | null {
    const candidates = [
      path.join(path.dirname(process.execPath), "Instalar-playit.gg.msi"),
      path.join(path.dirname(process.execPath), "playit-windows-x86_64-signed.msi"),
      path.join(process.cwd(), "Instalar-playit.gg.msi"),
      path.join(process.cwd(), "dist", "playit-windows-x86_64-signed.msi"),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return null;
  }

  private pushLog(line: string): void {
    const clean = line.trim();
    if (!clean) return;
    const stamp = new Date().toLocaleTimeString("es-MX", { hour12: false });
    this.status.recentLogs.push(`[${stamp}] ${clean}`);
    if (this.status.recentLogs.length > 100) {
      this.status.recentLogs.shift();
    }
  }

  getStatus(): TunnelStatus {
    const cli = this.findCliBinary();
    const gui = this.findGuiBinary();
    const installed = Boolean(cli || gui);
    return {
      ...this.status,
      installed,
      serviceInstalled: Boolean(this.findOfficialServiceExe()) || this.status.serviceInstalled,
      guiInstalled: Boolean(gui),
      detectedAddresses: [...this.status.detectedAddresses],
      detectedLocalPorts: [...this.status.detectedLocalPorts],
      recentLogs: [...this.status.recentLogs],
    };
  }

  private broadcast(): void {
    eventBus.emit({ type: "tunnel_status", tunnel: this.getStatus() });
  }

  private async runCli(
    cliPath: string,
    args: string[],
    timeoutMs = 4500
  ): Promise<{ exitCode: number; output: string }> {
    const proc = Bun.spawn([cliPath, ...args], {
      cwd: this.db.paths.playitDir,
      stdout: "pipe",
      stderr: "pipe",
    });
    const exitCode = await Promise.race([
      proc.exited,
      Bun.sleep(timeoutMs).then(() => {
        try {
          proc.kill();
        } catch {
          // ignore
        }
        return -1;
      }),
    ]);
    const [stdout, stderr] = await Promise.all([
      proc.stdout ? new Response(proc.stdout).text().catch(() => "") : Promise.resolve(""),
      proc.stderr ? new Response(proc.stderr).text().catch(() => "") : Promise.resolve(""),
    ]);
    return { exitCode, output: `${stdout}\n${stderr}`.trim() };
  }

  private async isPlayitV2(cliPath: string): Promise<boolean> {
    try {
      const ver = await this.runCli(cliPath, ["version"], 2500);
      if (ver.exitCode === 0 && /^\s*2\./m.test(ver.output)) return true;
      const help = await this.runCli(cliPath, ["--help"], 2500);
      return /\battach\b/i.test(help.output) && !help.output.includes("--secret_path");
    } catch {
      return false;
    }
  }

  private readDaemonLogHints(): void {
    try {
      if (!fs.existsSync(PLAYITD_LOG_PATH)) return;
      const stat = fs.statSync(PLAYITD_LOG_PATH);
      // Read up to last 64 KB for speed
      const readSize = Math.min(stat.size, 65536);
      const fd = fs.openSync(PLAYITD_LOG_PATH, "r");
      const buf = Buffer.alloc(readSize);
      fs.readSync(fd, buf, 0, readSize, Math.max(0, stat.size - readSize));
      fs.closeSync(fd);

      const parsed = parsePlayitDaemonLog(buf.toString("utf-8"));
      if (parsed.tunnelCount > 0) {
        this.status.tunnelCount = parsed.tunnelCount;
      }
      if (parsed.verified) {
        this.status.secretConfigured = true;
      }
      for (const p of parsed.detectedLocalPorts) {
        if (!this.status.detectedLocalPorts.includes(p)) {
          this.status.detectedLocalPorts.push(p);
        }
      }
      for (const addr of parsed.detectedAddresses) {
        if (!this.status.detectedAddresses.includes(addr)) {
          this.status.detectedAddresses.push(addr);
        }
      }
    } catch {
      // non-fatal if log file is missing or locked
    }
  }

  async refreshStatus(): Promise<TunnelStatus> {
    const cli = this.findCliBinary();
    const gui = this.findGuiBinary();
    this.status.installed = Boolean(cli || gui);
    this.status.guiInstalled = Boolean(gui);
    this.status.serviceInstalled = Boolean(this.findOfficialServiceExe());

    if (process.platform !== "win32") {
      this.status.secretConfigured =
        this.status.secretConfigured || this.hasLinuxSecretFile();
      if (!cli) {
        this.status.running = false;
        this.status.state = "not_installed";
      } else if (!this.proc) {
        this.status.running = false;
        this.status.state = "stopped";
      }
      this.broadcast();
      return this.getStatus();
    }

    this.readDaemonLogHints();

    if (!cli) {
      this.status.running = false;
      this.status.state = this.status.installed ? "stopped" : "not_installed";
      this.broadcast();
      return this.getStatus();
    }

    if (await this.isPlayitV2(cli)) {
      const res = await this.runCli(cli, ["status"], 3500);
      const reachable = res.exitCode === 0 && /Phase:/i.test(res.output);
      const running = /Phase:\s*running/i.test(res.output);
      const secretConfigured = /Secret configured:\s*true/i.test(res.output);

      if (reachable) {
        this.status.serviceInstalled = true;
        this.status.secretConfigured = secretConfigured;
        this.status.running = running;
        if (running) {
          this.status.state = secretConfigured ? "connected" : "unclaimed";
          this.status.errorMessage = null;
          if (secretConfigured) {
            this.status.claimUrl = null;
          }
        } else {
          this.status.state = "stopped";
        }
      }
    }

    this.broadcast();
    return this.getStatus();
  }

  private async fetchPlayitReleaseAssets(): Promise<PlayitReleaseAsset[]> {
    const release = await fetchJson<{ assets: PlayitReleaseAsset[] }>(PLAYIT_RELEASES_API);
    return release.assets || [];
  }

  private async installLinuxBinary(): Promise<TunnelStatus> {
    const taskId = `playit-linux-${crypto.randomUUID().slice(0, 6)}`;
    const archToken = process.arch === "arm64" ? "aarch64" : "amd64";

    try {
      eventBus.emitProgress({
        taskId,
        scope: "tunnel",
        title: "Descargando agente playit.gg (Linux)",
        detail: "Consultando GitHub Releases oficial de playit-cloud/playit-agent...",
        percent: 12,
        status: "running",
      });

      const assets = await this.fetchPlayitReleaseAssets();
      const linuxAsset =
        assets.find((a) => a.name.toLowerCase() === `playit-linux-${archToken}`) ||
        assets.find(
          (a) =>
            a.name.toLowerCase().includes("linux") &&
            (a.name.toLowerCase().includes(archToken) ||
              (archToken === "amd64" && a.name.toLowerCase().includes("x86_64"))) &&
            !a.name.toLowerCase().endsWith(".deb") &&
            !a.name.toLowerCase().endsWith(".rpm") &&
            !a.name.toLowerCase().endsWith(".sha256")
        );

      if (!linuxAsset?.browser_download_url) {
        throw new Error(
          `No se encontró el binario Linux (${archToken}) en las releases oficiales de playit-agent.`
        );
      }

      fs.mkdirSync(this.db.paths.binDir, { recursive: true });
      await downloadFile({
        url: linuxAsset.browser_download_url,
        destPath: this.fallbackCliPath,
        onProgress: (_dl, _t, pct) => {
          eventBus.emitProgress({
            taskId,
            scope: "tunnel",
            title: "Descargando agente playit.gg (Linux)",
            detail: `${linuxAsset.name} (${pct}%)`,
            percent: Math.max(15, Math.min(95, pct)),
            status: "running",
          });
        },
      });

      fs.chmodSync(this.fallbackCliPath, 0o755);
      this.pushLog(`Agente playit.gg para Linux instalado (${linuxAsset.name}).`);
      await this.refreshStatus();

      eventBus.emitProgress({
        taskId,
        scope: "tunnel",
        title: "playit.gg listo para Linux",
        detail: "Ya puedes encender el agente y vincular tu cuenta.",
        percent: 100,
        status: "done",
      });

      return this.getStatus();
    } catch (err: any) {
      this.status.errorMessage = err?.message || "No se pudo descargar playit.gg para Linux.";
      eventBus.emitProgress({
        taskId,
        scope: "tunnel",
        title: "Error instalando playit.gg (Linux)",
        detail: this.status.errorMessage || "Error",
        percent: 0,
        status: "error",
      });
      this.broadcast();
      throw err;
    }
  }

  /**
   * Installs playit.gg officially:
   * - Windows: signed MSI installer (service + GUI + CLI)
   * - Linux: official playit-linux-amd64/aarch64 binary into data/bin
   */
  async installOfficialInstaller(): Promise<TunnelStatus> {
    if (process.platform !== "win32") {
      return this.installLinuxBinary();
    }
    const taskId = `playit-msi-${crypto.randomUUID().slice(0, 6)}`;
    let msiPath = this.findBundledMsi();

    try {
      if (!msiPath) {
        eventBus.emitProgress({
          taskId,
          scope: "tunnel",
          title: "Descargando instalador oficial de playit.gg",
          detail: "Consultando GitHub Releases oficial de playit-cloud/playit-agent...",
          percent: 10,
          status: "running",
        });

        const assets = await this.fetchPlayitReleaseAssets();
        const msiAsset =
          assets.find((a) => a.name.toLowerCase() === "playit-windows-x86_64-signed.msi") ||
          assets.find(
            (a) =>
              a.name.toLowerCase().includes("windows") &&
              a.name.toLowerCase().includes("x86_64") &&
              a.name.toLowerCase().endsWith(".msi")
          );

        if (!msiAsset?.browser_download_url) {
          throw new Error(
            "No se encontró el instalador oficial (.msi) de Windows en playit-agent."
          );
        }

        fs.mkdirSync(this.db.paths.tmpDir, { recursive: true });
        msiPath = path.join(this.db.paths.tmpDir, "playit-windows-x86_64-signed.msi");

        await downloadFile({
          url: msiAsset.browser_download_url,
          destPath: msiPath,
          onProgress: (_dl, _t, pct) => {
            eventBus.emitProgress({
              taskId,
              scope: "tunnel",
              title: "Descargando instalador oficial de playit.gg",
              detail: `${msiAsset.name} (${pct}%)`,
              percent: Math.max(15, Math.min(90, pct)),
              status: "running",
            });
          },
        });
      }

      eventBus.emitProgress({
        taskId,
        scope: "tunnel",
        title: "Abriendo instalador oficial de playit.gg",
        detail: "Completa el asistente de Windows (Siguiente -> Instalar)...",
        percent: 95,
        status: "running",
      });

      this.pushLog(`Ejecutando instalador oficial de playit.gg: ${path.basename(msiPath)}`);
      this.broadcast();

      if (process.platform === "win32") {
        // Launch Windows Installer UI (handles UAC prompt automatically)
        const installer = Bun.spawn(["msiexec", "/i", msiPath], {
          stdout: "ignore",
          stderr: "ignore",
        });
        await installer.exited;
      }

      await this.refreshStatus();

      eventBus.emitProgress({
        taskId,
        scope: "tunnel",
        title: this.status.installed
          ? "playit.gg instalado correctamente"
          : "Instalador de playit.gg cerrado",
        detail: this.status.installed
          ? "Servicio y lanzador de playit.gg listos."
          : "Si cancelaste el asistente, puedes volver a intentarlo en cualquier momento.",
        percent: 100,
        status: "done",
      });

      return this.getStatus();
    } catch (err: any) {
      this.status.errorMessage = err?.message || "No se pudo instalar playit.gg.";
      eventBus.emitProgress({
        taskId,
        scope: "tunnel",
        title: "Error instalando playit.gg",
        detail: this.status.errorMessage || "Error",
        percent: 0,
        status: "error",
      });
      this.broadcast();
      throw err;
    }
  }

  /**
   * Opens the official playit.gg visual launcher (playit-gui.exe).
   * If not installed via MSI yet, downloads the official signed GUI executable automatically.
   */
  async launchGui(): Promise<TunnelStatus> {
    if (process.platform !== "win32") {
      throw new Error(
        "En Linux/VPS no existe lanzador gráfico; usa 'Encender Agente' y abre el enlace de vinculación en tu navegador."
      );
    }
    let guiPath = this.findGuiBinary();

    if (!guiPath) {
      const taskId = `playit-gui-${crypto.randomUUID().slice(0, 6)}`;
      eventBus.emitProgress({
        taskId,
        scope: "tunnel",
        title: "Descargando Lanzador oficial de playit.gg",
        detail: "Consultando GitHub Releases de playit-cloud/playit-agent...",
        percent: 15,
        status: "running",
      });

      try {
        const assets = await this.fetchPlayitReleaseAssets();
        const guiAsset =
          assets.find((a) => a.name.toLowerCase() === "playit-gui-windows-x86_64-signed.exe") ||
          assets.find(
            (a) =>
              a.name.toLowerCase().includes("gui") &&
              a.name.toLowerCase().includes("windows") &&
              a.name.toLowerCase().includes("x86_64") &&
              a.name.toLowerCase().endsWith(".exe")
          );

        if (!guiAsset?.browser_download_url) {
          throw new Error("No se encontró el lanzador visual de playit.gg para Windows.");
        }

        await downloadFile({
          url: guiAsset.browser_download_url,
          destPath: this.fallbackGuiPath,
          onProgress: (_dl, _t, pct) => {
            eventBus.emitProgress({
              taskId,
              scope: "tunnel",
              title: "Descargando Lanzador oficial de playit.gg",
              detail: `${guiAsset.name} (${pct}%)`,
              percent: Math.max(20, pct),
              status: "running",
            });
          },
        });
        guiPath = this.fallbackGuiPath;

        eventBus.emitProgress({
          taskId,
          scope: "tunnel",
          title: "Lanzador de playit.gg listo",
          detail: "Abriendo ventana de playit.gg...",
          percent: 100,
          status: "done",
        });
      } catch (err: any) {
        eventBus.emitProgress({
          taskId,
          scope: "tunnel",
          title: "Error descargando Lanzador playit.gg",
          detail: err?.message || "Error",
          percent: 0,
          status: "error",
        });
        throw err;
      }
    }

    if (process.platform === "win32") {
      Bun.spawn(["cmd", "/c", "start", "", guiPath], {
        stdout: "ignore",
        stderr: "ignore",
      });
    }
    this.pushLog(`Lanzador visual de playit.gg abierto (${path.basename(guiPath)}).`);
    await this.refreshStatus();
    return this.getStatus();
  }

  /**
   * Starts the playit.gg agent/service and attaches a live log stream.
   */
  async start(): Promise<TunnelStatus> {
    if (this.proc) return this.getStatus();

    let cli = this.findCliBinary();
    if (!cli) {
      await this.installOfficialInstaller();
      cli = this.findCliBinary();
      if (!cli) {
        throw new Error(
          "Completa primero el instalador oficial de playit.gg para encender el agente."
        );
      }
    }

    fs.mkdirSync(this.db.paths.playitDir, { recursive: true });
    this.status.running = true;
    this.status.state = "starting";
    this.status.errorMessage = null;
    this.pushLog("Iniciando agente playit.gg...");
    this.broadcast();

    const isV2 = await this.isPlayitV2(cli);
    let spawnArgs: string[];

    if (process.platform !== "win32") {
      const help = await this.runCli(cli, ["--help"], 2500);
      if (help.output.includes("--secret_path")) {
        spawnArgs = ["--secret_path", this.secretPath, "--stdout"];
      } else if (help.output.includes("--secret-path")) {
        spawnArgs = ["--secret-path", this.secretPath, "--stdout"];
      } else {
        spawnArgs = ["--stdout"];
      }
    } else if (isV2) {
      let res = await this.runCli(cli, ["status"], 3500);
      let reachable = res.exitCode === 0 && /Phase:/i.test(res.output);
      let running = /Phase:\s*running/i.test(res.output);
      let secretConfigured = /Secret configured:\s*true/i.test(res.output);

      if (reachable && !running) {
        this.pushLog("Iniciando servicio playitd de Windows...");
        await this.runCli(cli, ["start"], 5000);
        await Bun.sleep(1500);
        res = await this.runCli(cli, ["status"], 3500);
        reachable = res.exitCode === 0 && /Phase:/i.test(res.output);
        running = /Phase:\s*running/i.test(res.output);
        secretConfigured = /Secret configured:\s*true/i.test(res.output);
      }

      if (reachable && running) {
        this.status.serviceInstalled = true;
        this.status.secretConfigured = secretConfigured;
        this.readDaemonLogHints();
        this.pushLog("Conectado al servicio playitd v2 en ejecución.");

        if (secretConfigured) {
          this.status.state = "connected";
          this.status.claimUrl = null;
        } else {
          this.status.state = "unclaimed";
          this.pushLog(
            "El servicio playitd está encendido pero falta vincular tu cuenta gratis en el Lanzador o navegador."
          );
        }
        this.broadcast();
        spawnArgs = ["attach", "--stdout"];
      } else {
        spawnArgs = ["--stdout"];
      }
    } else {
      spawnArgs = ["--stdout", "--secret_path", this.secretPath];
    }

    const spawnEnv =
      process.platform !== "win32"
        ? {
            ...process.env,
            HOME: this.db.paths.playitDir,
            XDG_CONFIG_HOME: this.db.paths.playitDir,
          }
        : undefined;

    const proc = Bun.spawn([cli, ...spawnArgs], {
      cwd: this.db.paths.playitDir,
      env: spawnEnv,
      stdout: "pipe",
      stderr: "pipe",
    });
    this.proc = proc;

    const consume = async (stream: ReadableStream<Uint8Array> | null) => {
      if (!stream) return;
      const decoder = new TextDecoder();
      const reader = stream.getReader();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split(/\r?\n/);
        buffer = parts.pop() || "";
        for (const raw of parts) {
          this.handleLogLine(raw);
        }
      }
      if (buffer.trim()) this.handleLogLine(buffer);
    };

    void consume(proc.stdout);
    void consume(proc.stderr);

    proc.exited.then((code) => {
      if (this.proc === proc) {
        this.proc = null;
        this.status.running = false;
        if (this.status.state !== "stopped") {
          this.status.state = code === 0 ? "stopped" : "error";
          if (code !== 0) {
            this.status.errorMessage = `El agente playit.gg se detuvo (código ${code}).`;
          }
        }
        this.broadcast();
      }
    });

    return this.getStatus();
  }

  private handleLogLine(raw: string): void {
    const line = raw.replace(/\x1B\[[0-9;]*[a-zA-Z]/g, "").trim();
    if (!line) return;

    this.pushLog(line);

    const claimMatch = line.match(/https:\/\/playit\.gg\/claim\/[a-zA-Z0-9_-]+/);
    if (claimMatch) {
      this.status.claimUrl = claimMatch[0];
      this.status.state = "unclaimed";
    }

    const domainMatches = extractPlayitAddresses(line);
    if (domainMatches.length > 0) {
      for (const addr of domainMatches) {
        if (!this.status.detectedAddresses.includes(addr)) {
          this.status.detectedAddresses.push(addr);
        }
      }
      this.status.state = "connected";
      this.status.secretConfigured = true;
      this.status.claimUrl = null;
    }

    if (/tunnel running|agent registered|program ready|tunnels loaded/i.test(line)) {
      this.status.state = "connected";
      this.status.secretConfigured = true;
      this.status.claimUrl = null;
    }

    this.broadcast();
  }

  async stop(): Promise<TunnelStatus> {
    if (this.proc) {
      const p = this.proc;
      this.proc = null;
      try {
        p.kill();
      } catch {
        // ignore
      }
    }

    if (this.status.running) {
      if (process.platform === "win32") {
        const cli = this.findCliBinary();
        if (cli && (await this.isPlayitV2(cli))) {
          const res = await this.runCli(cli, ["stop"], 3000);
          if (res.exitCode === 0) {
            this.pushLog("Servicio playitd detenido.");
          } else {
            this.pushLog(
              "Monitor desconectado (si el servicio de Windows sigue activo, puedes pausarlo desde el Lanzador de playit.gg)."
            );
          }
        } else {
          this.pushLog("Agente playit.gg detenido.");
        }
      } else {
        this.pushLog("Agente playit.gg detenido.");
      }
      this.status.running = false;
      this.status.state = this.status.installed ? "stopped" : "not_installed";
      this.broadcast();
    }

    return this.getStatus();
  }
}
