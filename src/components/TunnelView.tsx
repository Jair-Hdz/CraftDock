import React, { useState } from "react";
import {
  Globe,
  Play,
  Square,
  Download,
  ExternalLink,
  Copy,
  CheckCircle2,
  Terminal,
  Info,
  RefreshCw,
  AppWindow,
  AlertTriangle,
  Share2,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import type { ServerView, SystemInfo, TunnelStatus } from "../../shared/types";
import { api } from "../lib/api";
import { Button, EngineBadge, StatusBadge } from "./ui/Primitives";

export function TunnelView({
  tunnel,
  servers,
  system,
  onRefresh,
  onCopyInvite,
  onToast,
}: {
  tunnel: TunnelStatus | null;
  servers: ServerView[];
  system?: SystemInfo | null;
  onRefresh: () => Promise<void>;
  onCopyInvite: (serverId: string) => void;
  onToast: (kind: "success" | "error" | "info", msg: string) => void;
}) {
  const isLinuxHost = Boolean(system?.osPlatform && system.osPlatform !== "win32");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [savingServerId, setSavingServerId] = useState<string | null>(null);
  const [portFixingId, setPortFixingId] = useState<string | null>(null);
  const [draftAddrs, setDraftAddrs] = useState<
    Record<string, { java: string; bedrock: string }>
  >({});

  const runAction = async (key: string, fn: () => Promise<unknown>, okMsg: string) => {
    setBusyKey(key);
    try {
      await fn();
      onToast("success", okMsg);
      await onRefresh();
    } catch (err: any) {
      onToast("error", err.message);
    } finally {
      setBusyKey(null);
    }
  };

  const copyText = async (txt: string, label = "Copiado al portapapeles") => {
    await navigator.clipboard.writeText(txt);
    onToast("success", label);
  };

  const saveServerTunnel = async (srv: ServerView, overrideJava?: string) => {
    const draft = draftAddrs[srv.id] || {
      java: srv.tunnelAddress,
      bedrock: srv.tunnelBedrockAddress,
    };
    const javaAddr = overrideJava !== undefined ? overrideJava : draft.java;
    setSavingServerId(srv.id);
    try {
      await api.updateServer(srv.id, {
        tunnelAddress: javaAddr,
        tunnelBedrockAddress: draft.bedrock,
      });
      onToast("success", `Direcciones remotas guardadas para "${srv.name}".`);
      await onRefresh();
    } catch (err: any) {
      onToast("error", err.message);
    } finally {
      setSavingServerId(null);
    }
  };

  const handleSetPort = async (srv: ServerView, targetPort: number) => {
    if (srv.status === "running" || srv.status === "starting") {
      onToast(
        "error",
        `Apaga primero "${srv.name}" en Mis Servidores para poder cambiarle el puerto al ${targetPort}.`
      );
      return;
    }
    setPortFixingId(srv.id);
    try {
      await api.updateServer(srv.id, { port: targetPort });
      onToast(
        "success",
        `Puerto de "${srv.name}" actualizado al ${targetPort}. Ya coincide con playit.gg.`
      );
      await onRefresh();
    } catch (err: any) {
      onToast("error", err.message);
    } finally {
      setPortFixingId(null);
    }
  };

  const stateLabel: Record<TunnelStatus["state"], { text: string; cls: string }> = {
    not_installed: { text: "No instalado", cls: "text-text-secondary" },
    stopped: { text: "Detenido", cls: "text-text-secondary" },
    starting: { text: "Conectando...", cls: "text-amber-400" },
    unclaimed: { text: "Falta vincular cuenta gratis", cls: "text-amber-300" },
    connected: { text: "Activo y conectado", cls: "text-emerald-400" },
    error: { text: "Error del agente", cls: "text-red-400" },
  };
  const st = stateLabel[tunnel?.state || "not_installed"];

  const step1Done = isLinuxHost
    ? Boolean(tunnel?.installed)
    : Boolean(tunnel?.installed && (tunnel?.serviceInstalled || tunnel?.guiInstalled));
  const step2Done = Boolean(tunnel?.secretConfigured && tunnel?.state === "connected");
  const step3Done = Boolean((tunnel?.tunnelCount || 0) > 0 || (tunnel?.detectedAddresses.length || 0) > 0);
  const step4Done = servers.some((s) => Boolean(s.tunnelAddress));

  const playitPorts = tunnel?.detectedLocalPorts || [];
  const defaultPlayitPort = playitPorts[0] || 25565;

  // Detect if a running Java server is on a different port than what playit.gg is forwarding to
  const mismatchedRunningServers = servers.filter(
    (s) =>
      (s.status === "running" || s.status === "starting") &&
      s.engine !== "bedrock" &&
      playitPorts.length > 0 &&
      !playitPorts.includes(s.port)
  );

  return (
    <div className="space-y-6 animate-fade-slide-up">
      {/* Header + Action Buttons */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">Conexión Remota (playit.gg)</h1>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <ShieldCheck className="w-3.5 h-3.5" />
              Plan Gratis $0 · Sin tarjeta
            </span>
          </div>
          <p className="text-sm text-text-secondary mt-1">
            Comparte tus servidores de Minecraft Java, Bedrock y Crossplay con amigos de cualquier
            parte <strong>sin abrir puertos del router</strong> y sin que ellos instalen nada.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!tunnel?.installed ? (
            <Button
              loading={busyKey === "install"}
              onClick={() =>
                runAction(
                  "install",
                  () => api.installTunnel(),
                  isLinuxHost
                    ? "Agente playit.gg para Linux instalado."
                    : "Asistente oficial de playit.gg finalizado."
                )
              }
            >
              <Download className="w-4 h-4" />
              {isLinuxHost
                ? "Instalar agente playit.gg (Linux)"
                : "Instalar playit.gg (Instalador + Lanzador)"}
            </Button>
          ) : (
            <>
              {!isLinuxHost && (
                <Button
                  variant="secondary"
                  loading={busyKey === "gui"}
                  onClick={() =>
                    runAction(
                      "gui",
                      () => api.launchPlayitGui(),
                      "Lanzador visual de playit.gg abierto."
                    )
                  }
                >
                  <AppWindow className="w-4 h-4" />
                  Abrir Lanzador playit.gg
                </Button>
              )}

              {tunnel.running ? (
                <Button
                  variant="danger"
                  loading={busyKey === "stop"}
                  onClick={() => runAction("stop", () => api.stopTunnel(), "Agente detenido.")}
                >
                  <Square className="w-4 h-4" />
                  Detener
                </Button>
              ) : (
                <Button
                  loading={busyKey === "start"}
                  onClick={() =>
                    runAction("start", () => api.startTunnel(), "Agente playit.gg encendido.")
                  }
                >
                  <Play className="w-4 h-4" />
                  Encender Agente
                </Button>
              )}

              <Button
                variant="ghost"
                size="sm"
                loading={busyKey === "refresh"}
                onClick={() =>
                  runAction("refresh", () => api.refreshTunnel(), "Estado de playit.gg actualizado.")
                }
                title="Volver a comprobar el servicio de playit.gg"
              >
                <RefreshCw className="w-4 h-4" />
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Live Status Summary Bar */}
      <div className="bg-surface border border-border-subtle rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                tunnel?.state === "connected"
                  ? "bg-emerald-500/15 text-emerald-400"
                  : "bg-elevated text-text-secondary"
              }`}
            >
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-text-secondary">Estado del agente playit.gg</p>
              <div className="flex flex-wrap items-center gap-2">
                <p className={`text-base font-semibold ${st.cls}`}>{st.text}</p>
                {tunnel && tunnel.tunnelCount > 0 && (
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    {tunnel.tunnelCount}{" "}
                    {tunnel.tunnelCount === 1 ? "túnel en tu cuenta" : "túneles en tu cuenta"}
                  </span>
                )}
                {playitPorts.length > 0 && (
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-sky-500/12 text-sky-300 border border-sky-500/25">
                    playit apunta al puerto local: {playitPorts.join(", ")}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!isLinuxHost && !tunnel?.serviceInstalled && tunnel?.installed && (
              <Button
                size="sm"
                variant="secondary"
                loading={busyKey === "install-msi"}
                onClick={() =>
                  runAction(
                    "install-msi",
                    () => api.installTunnel(),
                    "Instalador oficial de playit.gg completado."
                  )
                }
              >
                <Download className="w-3.5 h-3.5" />
                Instalar servicio + lanzador oficial (.msi)
              </Button>
            )}
            <a
              href="https://playit.gg/account/tunnels"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:underline"
            >
              Abrir mis túneles en playit.gg
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        {/* Automatic Port Mismatch Warning */}
        {mismatchedRunningServers.length > 0 && (
          <div className="p-4 rounded-xl bg-amber-500/12 border border-amber-500/35 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-100 space-y-1.5 flex-1">
              <p className="text-sm font-semibold text-amber-200">
                ¡Atención! El puerto de tu servidor no coincide con el de playit.gg
              </p>
              {mismatchedRunningServers.map((srv) => (
                <p key={srv.id}>
                  <strong>{srv.name}</strong> está encendido en el puerto{" "}
                  <code className="font-mono text-amber-200 font-bold">{srv.port}</code>, pero tu
                  túnel en playit.gg está enviando el tráfico al puerto{" "}
                  <code className="font-mono text-amber-200 font-bold">
                    {playitPorts.join(", ")}
                  </code>
                  . Por eso tus amigos no podrán entrar hasta que ambos números coincidan: o cambia{" "}
                  <strong>Local Port</strong> a{" "}
                  <code className="font-mono text-amber-200">{srv.port}</code> en{" "}
                  <a
                    href="https://playit.gg/account/tunnels"
                    target="_blank"
                    rel="noreferrer"
                    className="underline font-semibold"
                  >
                    playit.gg/account/tunnels
                  </a>
                  , o apaga el servidor y haz clic abajo en{" "}
                  <strong>Usar puerto {defaultPlayitPort}</strong>.
                </p>
              ))}
            </div>
          </div>
        )}

        {/* Claim URL Banner */}
        {tunnel?.claimUrl && (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-amber-200">
                Paso único: vincula {isLinuxHost ? "esta VPS" : "esta PC"} con tu cuenta gratis de
                playit.gg
              </p>
              <p className="text-xs text-amber-100/80 mt-0.5">
                Haz clic en el botón, inicia sesión (o crea una cuenta gratis sin tarjeta) para
                autorizar este equipo.
              </p>
            </div>
            <a
              href={tunnel.claimUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-amber-400 text-[#1A1200] font-semibold text-sm hover:bg-amber-300 shrink-0"
            >
              Vincular Cuenta Gratis
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        )}

        {/* Detected addresses */}
        {tunnel?.detectedAddresses && tunnel.detectedAddresses.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-text-secondary">
              Direcciones detectadas automáticamente (clic para copiar):
            </p>
            <div className="flex flex-wrap gap-2">
              {tunnel.detectedAddresses.map((addr) => (
                <button
                  key={addr}
                  onClick={() => copyText(addr, `Dirección ${addr} copiada`)}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-500/12 border border-emerald-500/30 text-emerald-300 font-mono text-xs hover:bg-emerald-500/20"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {addr}
                  <Copy className="w-3 h-3 opacity-70" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Concrete 4-step Guided Checklist */}
        <div className="pt-1">
          <h2 className="text-sm font-semibold text-text-primary mb-3">
            Guía paso a paso para configurarlo GRATIS (sin pagar ni tarjeta)
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Step 1 */}
            <div
              className={`bg-canvas border rounded-lg p-3.5 text-xs space-y-1.5 ${
                step1Done ? "border-emerald-500/40" : "border-border-subtle"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-semibold text-sm text-text-primary">
                  <span
                    className={`inline-flex items-center justify-center w-5 h-5 rounded-full font-mono text-xs font-bold ${
                      step1Done
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-elevated text-text-secondary"
                    }`}
                  >
                    1
                  </span>
                  Instala playit.gg (Servicio + Lanzador)
                </span>
                {step1Done && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
              </div>
              <p className="text-text-secondary leading-relaxed">
                {step1Done
                  ? "Instalado correctamente en tu PC. Puedes abrir el lanzador visual cuando quieras con el botón superior."
                  : 'Haz clic en "Instalar playit.gg" arriba (o ejecuta Instalar-playit.gg.msi incluido en la carpeta de CraftUServer) y sigue el asistente (Siguiente → Instalar).'}
              </p>
            </div>

            {/* Step 2 */}
            <div
              className={`bg-canvas border rounded-lg p-3.5 text-xs space-y-1.5 ${
                step2Done ? "border-emerald-500/40" : "border-border-subtle"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-semibold text-sm text-text-primary">
                  <span
                    className={`inline-flex items-center justify-center w-5 h-5 rounded-full font-mono text-xs font-bold ${
                      step2Done
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-elevated text-text-secondary"
                    }`}
                  >
                    2
                  </span>
                  Vincula tu cuenta gratis ($0)
                </span>
                {step2Done && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
              </div>
              <p className="text-text-secondary leading-relaxed">
                {step2Done
                  ? "Cuenta vinculada y agente activo en segundo plano."
                  : 'Haz clic en "Abrir Lanzador playit.gg" arriba. En el lanzador haz clic en el enlace para iniciar sesión o crear tu cuenta gratuita (no pide tarjeta).'}
              </p>
            </div>

            {/* Step 3 */}
            <div
              className={`bg-canvas border rounded-lg p-3.5 text-xs space-y-1.5 ${
                step3Done ? "border-emerald-500/40" : "border-border-subtle"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-semibold text-sm text-text-primary">
                  <span
                    className={`inline-flex items-center justify-center w-5 h-5 rounded-full font-mono text-xs font-bold ${
                      step3Done
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-elevated text-text-secondary"
                    }`}
                  >
                    3
                  </span>
                  Crea tu túnel Minecraft (¡Gratis!)
                </span>
                {step3Done && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
              </div>
              <ul className="text-text-secondary leading-relaxed space-y-1 list-disc list-inside">
                <li>
                  Ve a{" "}
                  <a
                    href="https://playit.gg/account/tunnels"
                    target="_blank"
                    rel="noreferrer"
                    className="text-emerald-400 underline"
                  >
                    playit.gg/account/tunnels
                  </a>{" "}
                  → <strong>Add Tunnel</strong>.
                </li>
                <li>
                  <strong>Region:</strong> deja <strong>Global Anycast (Free)</strong>{" "}
                  <em>(NO elijas Regional, eso cuesta $3/mes)</em>.
                </li>
                <li>
                  <strong>Tunnel Type:</strong> elige <strong>Minecraft Java (TCP)</strong> o{" "}
                  <strong>Minecraft Bedrock (UDP)</strong>{" "}
                  <em>(NO elijas Generic TCP ni Custom Domain)</em>.
                </li>
                <li>
                  Pulsa <strong>Add Tunnel</strong> y copia la dirección que te genera (ej.{" "}
                  <code className="font-mono text-emerald-300">algo.tun.ply.gg</code>).
                </li>
              </ul>
            </div>

            {/* Step 4 */}
            <div
              className={`bg-canvas border rounded-lg p-3.5 text-xs space-y-1.5 ${
                step4Done ? "border-emerald-500/40" : "border-border-subtle"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-semibold text-sm text-text-primary">
                  <span
                    className={`inline-flex items-center justify-center w-5 h-5 rounded-full font-mono text-xs font-bold ${
                      step4Done
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-elevated text-text-secondary"
                    }`}
                  >
                    4
                  </span>
                  Asegura el mismo puerto y comparte
                </span>
                {step4Done && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
              </div>
              <p className="text-text-secondary leading-relaxed">
                Por defecto playit.gg envía al puerto{" "}
                <code className="font-mono text-emerald-300">25565</code>. Abajo puedes poner tu
                servidor en el puerto <code className="font-mono text-emerald-300">25565</code> en 1
                clic (o poner el puerto exacto de tu servidor en playit.gg). Pega tu dirección abajo
                y usa <strong>Invitar</strong>.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Assign public addresses & auto-match ports per server */}
      {servers.length > 0 && (
        <div className="bg-surface border border-border-subtle rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">
                Tus servidores: puerto local e IP de playit.gg
              </h2>
              <p className="text-xs text-text-secondary mt-0.5">
                Para jugar con <strong>0 lag</strong>, tú (en esta PC) entra siempre por{" "}
                <code className="font-mono text-emerald-300">localhost:&lt;puerto&gt;</code> y pasa
                la IP de playit.gg a tus amigos.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {servers.map((srv) => {
              const draft = draftAddrs[srv.id] || {
                java: srv.tunnelAddress,
                bedrock: srv.tunnelBedrockAddress,
              };
              const isBedrock = srv.engine === "bedrock";
              const targetPort = isBedrock ? 19132 : defaultPlayitPort;
              const portDiffers = srv.port !== targetPort;

              return (
                <div
                  key={srv.id}
                  className="bg-canvas border border-border-subtle rounded-lg p-3.5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-text-primary">{srv.name}</span>
                      <EngineBadge engine={srv.engine} crossplay={srv.crossplayEnabled} />
                      <StatusBadge status={srv.status} />
                      <span
                        className={`text-xs font-mono px-2 py-0.5 rounded border ${
                          portDiffers
                            ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                            : "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                        }`}
                      >
                        Local Port: {srv.port}
                        {srv.bedrockPort ? ` / UDP ${srv.bedrockPort}` : ""}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {portDiffers && (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={portFixingId === srv.id}
                          onClick={() => handleSetPort(srv, targetPort)}
                          title={`Cambiar puerto de este servidor al ${targetPort} para que coincida con playit.gg sin tocar la web`}
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          Usar puerto {targetPort}
                        </Button>
                      )}
                      <button
                        onClick={() =>
                          copyText(
                            `localhost:${srv.port}`,
                            `IP local localhost:${srv.port} copiada (0 ms para ti)`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-elevated hover:bg-surface border border-border-subtle text-xs font-mono text-text-secondary hover:text-text-primary"
                        title="Copiar tu IP local de 0 ms"
                      >
                        <Copy className="w-3 h-3" />
                        localhost:{srv.port}
                      </button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => onCopyInvite(srv.id)}
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        Invitar
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-col lg:flex-row lg:items-end gap-2.5">
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-text-secondary mb-1">
                          {isBedrock
                            ? "Dirección Bedrock de playit.gg (ej. algo.gl.at.ply.gg:12345)"
                            : "Dirección Java de playit.gg (ej. ejemplo.tun.ply.gg o .gl.joinmc.link)"}
                        </label>
                        <input
                          type="text"
                          value={draft.java}
                          onChange={(e) =>
                            setDraftAddrs((prev) => ({
                              ...prev,
                              [srv.id]: { ...draft, java: e.target.value },
                            }))
                          }
                          placeholder="mi-server.tun.ply.gg"
                          className="w-full bg-surface border border-border-strong rounded-lg px-3 py-1.5 text-xs font-mono text-text-primary"
                        />
                      </div>
                      {srv.crossplayEnabled && (
                        <div>
                          <label className="block text-[11px] text-text-secondary mb-1">
                            Dirección Bedrock Crossplay (UDP)
                          </label>
                          <input
                            type="text"
                            value={draft.bedrock}
                            onChange={(e) =>
                              setDraftAddrs((prev) => ({
                                ...prev,
                                [srv.id]: { ...draft, bedrock: e.target.value },
                              }))
                            }
                            placeholder="mi-server.gl.at.ply.gg:19132"
                            className="w-full bg-surface border border-border-strong rounded-lg px-3 py-1.5 text-xs font-mono text-text-primary"
                          />
                        </div>
                      )}
                    </div>

                    <Button
                      size="sm"
                      variant="secondary"
                      loading={savingServerId === srv.id}
                      onClick={() => saveServerTunnel(srv)}
                    >
                      Guardar IP
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Windows Bedrock loopback tip */}
      <div className="bg-surface border border-border-subtle rounded-xl p-4 flex items-start gap-3">
        <Info className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
        <div className="text-xs text-text-secondary space-y-1.5 flex-1">
          <p className="text-sm font-semibold text-text-primary">
            ¿Juegas Minecraft Bedrock en la misma PC donde corre el servidor?
          </p>
          <p>
            Tus amigos desde internet o celulares se conectan sin hacer nada. Si tú entras desde
            Minecraft Bedrock en esta misma PC y Windows bloquea{" "}
            <code className="font-mono text-sky-300">127.0.0.1</code>, ejecuta este comando oficial
            una sola vez en PowerShell como Administrador:
          </p>
          <div className="flex items-center gap-2 bg-terminal border border-border-subtle rounded-lg px-3 py-2 font-mono text-[11px] text-sky-200">
            <span className="truncate flex-1">
              CheckNetIsolation LoopbackExempt -a -n=&quot;Microsoft.MinecraftUWP_8wekyb3d8bbwe&quot;
            </span>
            <button
              onClick={() =>
                copyText(
                  'CheckNetIsolation LoopbackExempt -a -n="Microsoft.MinecraftUWP_8wekyb3d8bbwe"',
                  "Comando copiado"
                )
              }
              className="text-text-secondary hover:text-text-primary shrink-0"
              title="Copiar comando"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Live agent logs */}
      {tunnel && tunnel.recentLogs.length > 0 && (
        <div className="bg-terminal border border-border-subtle rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-text-secondary mb-2">
            <Terminal className="w-3.5 h-3.5" />
            Registro en vivo de playit.gg
          </div>
          <pre className="text-[11px] font-mono text-slate-300 max-h-48 overflow-y-auto whitespace-pre-wrap">
            {tunnel.recentLogs.join("\n")}
          </pre>
        </div>
      )}
    </div>
  );
}
