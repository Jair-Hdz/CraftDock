import React, { useCallback, useEffect, useState } from "react";
import {
  Plus,
  Menu,
  X,
  Volume2,
  VolumeX,
  LogOut,
  User,
} from "lucide-react";
import type {
  AuthStateResponse,
  AuthUser,
  GlobalSettings,
  JarLibraryItem,
  ServerView,
  SystemInfo,
  TaskProgress,
  TunnelStatus,
  WsEvent,
} from "../shared/types";
import { CreateServerModal } from "./components/CreateServerModal";
import { JarLibraryView } from "./components/JarLibraryView";
import { LoginView } from "./components/LoginView";
import { ServerDetailView } from "./components/server/ServerDetailView";
import { ServersDashboard } from "./components/ServersDashboard";
import { SystemSettingsView } from "./components/SystemSettingsView";
import { TunnelView } from "./components/TunnelView";
import {
  PixelChest,
  PixelEnderPearl,
  PixelGrassBlock,
  PixelPickaxe,
  PixelRedstone,
} from "./components/ui/PixelIcons";
import {
  Button,
  ProgressOverlay,
  ToastContainer,
  type ToastItem,
} from "./components/ui/Primitives";
import { api, setUnauthorizedHandler } from "./lib/api";
import { playMcSound, useMcSoundEnabled } from "./lib/mcSound";
import { useCraftDockWs } from "./lib/useCraftDockWs";

type NavSection = "servers" | "jars" | "tunnel" | "settings";

export function App() {
  const [nav, setNav] = useState<NavSection>("servers");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const [authLoading, setAuthLoading] = useState(true);
  const [authState, setAuthState] = useState<AuthStateResponse | null>(null);

  const [system, setSystem] = useState<SystemInfo | null>(null);
  const [settings, setSettings] = useState<GlobalSettings | null>(null);
  const [servers, setServers] = useState<ServerView[]>([]);
  const [jars, setJars] = useState<JarLibraryItem[]>([]);
  const [tunnel, setTunnel] = useState<TunnelStatus | null>(null);
  const [consoleByServer, setConsoleByServer] = useState<Record<string, string[]>>({});
  const [tasks, setTasks] = useState<TaskProgress[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [soundEnabled, setSoundEnabled] = useMcSoundEnabled();

  const canAccessPanel = !authLoading && (!authState?.authEnabled || Boolean(authState.user));

  const addToast = useCallback((kind: ToastItem["kind"], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
    playMcSound(kind === "error" ? "error" : kind === "success" ? "levelUp" : "xp");
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const me = await api.getAuthMe();
      setAuthState(me);
    } catch {
      setAuthState({
        authEnabled: false,
        deploymentMode: "desktop",
        needsSetup: false,
        user: null,
      });
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthState((prev) =>
        prev ? { ...prev, user: null } : { authEnabled: true, deploymentMode: "vps", needsSetup: false, user: null }
      );
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const refreshAll = useCallback(async () => {
    if (!canAccessPanel) return;
    try {
      const [sysRes, srvRes, jarRes, tunRes] = await Promise.all([
        api.getSystem(),
        api.listServers(),
        api.listJars(),
        api.getTunnel(),
      ]);
      setSystem(sysRes.system);
      setSettings(sysRes.settings);
      setServers(srvRes.servers);
      setJars(jarRes.jars);
      setTunnel(tunRes.tunnel);
    } catch (err: any) {
      addToast("error", err.message || "No se pudo conectar con el servidor de CraftUServer.");
    }
  }, [addToast, canAccessPanel]);

  useEffect(() => {
    if (canAccessPanel) {
      void refreshAll();
    }
  }, [canAccessPanel, refreshAll]);

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore logout error
    }
    setSelectedServerId(null);
    setServers([]);
    setConsoleByServer({});
    setAuthState((prev) => (prev ? { ...prev, user: null, needsSetup: false } : prev));
  };

  const handleAuthenticated = (user: AuthUser) => {
    setAuthState((prev) => ({
      authEnabled: prev?.authEnabled ?? true,
      deploymentMode: prev?.deploymentMode ?? "vps",
      needsSetup: false,
      user,
    }));
  };

  const handleWsEvent = useCallback((ev: WsEvent) => {
    if (ev.type === "console_snapshot") {
      setConsoleByServer((prev) => ({ ...prev, [ev.serverId]: ev.lines }));
    } else if (ev.type === "console_line") {
      setConsoleByServer((prev) => {
        const list = prev[ev.serverId] || [];
        const next = [...list, ev.line];
        if (next.length > 1000) next.splice(0, next.length - 1000);
        return { ...prev, [ev.serverId]: next };
      });
    } else if (ev.type === "server_status") {
      setServers((prev) =>
        prev.map((s) => {
          if (s.id !== ev.serverId) return s;
          if (ev.status === "running" && s.status !== "running") {
            playMcSound("xp");
          } else if (ev.status === "crashed" && s.status !== "crashed") {
            playMcSound("error");
          }
          return { ...s, status: ev.status, lastCrash: ev.lastCrash };
        })
      );
    } else if (ev.type === "server_metrics") {
      setServers((prev) =>
        prev.map((s) => (s.id === ev.serverId ? { ...s, metrics: ev.metrics } : s))
      );
    } else if (ev.type === "tunnel_status") {
      setTunnel(ev.tunnel);
    } else if (ev.type === "task_progress") {
      setTasks((prev) => {
        const others = prev.filter((t) => t.taskId !== ev.progress.taskId);
        return [...others, ev.progress];
      });
      if (ev.progress.status === "done") {
        playMcSound("levelUp");
      }
      if (ev.progress.status !== "running") {
        setTimeout(() => {
          setTasks((prev) => prev.filter((t) => t.taskId !== ev.progress.taskId));
        }, 2500);
      }
    }
  }, []);

  const { subscribeConsole } = useCraftDockWs(handleWsEvent, canAccessPanel);

  const openServerDetail = async (id: string) => {
    setSelectedServerId(id);
    setNav("servers");
    subscribeConsole(id);
    try {
      const res = await api.getServer(id);
      setServers((prev) => prev.map((s) => (s.id === id ? res.server : s)));
      setConsoleByServer((prev) => ({ ...prev, [id]: res.consoleLines }));
    } catch (err: any) {
      addToast("error", err.message);
    }
  };

  const handleCopyInvite = async (id: string) => {
    try {
      const res = await api.getInvite(id);
      await navigator.clipboard.writeText(res.text);
      addToast("success", "¡Invitación copiada! Lista para pegar en Discord o WhatsApp.");
    } catch (err: any) {
      addToast("error", err.message);
    }
  };

  const selectedServer = selectedServerId
    ? servers.find((s) => s.id === selectedServerId) || null
    : null;

  const navItems: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }>; badge?: string }> = [
    {
      id: "servers",
      label: "Mis Servidores",
      icon: PixelPickaxe,
      badge: servers.length > 0 ? String(servers.length) : undefined,
    },
    {
      id: "jars",
      label: "Biblioteca de .JAR",
      icon: PixelChest,
      badge: jars.length > 0 ? String(jars.length) : undefined,
    },
    {
      id: "tunnel",
      label: "Conexión Remota",
      icon: PixelEnderPearl,
      badge: tunnel?.state === "connected" ? "ON" : undefined,
    },
    { id: "settings", label: "Ajustes y Sistema", icon: PixelRedstone },
  ];

  const SidebarContent = (
    <div className="flex flex-col h-full">
      {/* Brand */}
      <div className="px-5 py-5 flex items-center gap-3 border-b-2 border-border-subtle">
        <div
          className="w-10 h-10 bg-[#141518] border-2 border-[#0d0e11] flex items-center justify-center shrink-0"
          style={{
            boxShadow:
              "inset 2px 2px 0 rgba(255,255,255,0.16), inset -2px -2px 0 rgba(0,0,0,0.5)",
          }}
        >
          <PixelGrassBlock className="w-7 h-7" />
        </div>
        <div>
          <span
            className="font-mc font-bold text-base tracking-tight text-text-primary block leading-none"
            style={{ textShadow: "2px 2px 0 #0d0e11" }}
          >
            CraftUServer
          </span>
          <span className="text-[11px] text-text-muted font-mono block mt-1">
            {system?.deploymentMode === "vps" || authState?.deploymentMode === "vps"
              ? "VPS Linux Host"
              : "Windows Local Host"}
          </span>
        </div>
      </div>

      {/* Primary CTA */}
      <div className="px-4 pt-4">
        <Button className="w-full" enchant onClick={() => setCreateOpen(true)}>
          <Plus className="w-4 h-4" />
          Nuevo Servidor
        </Button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = nav === item.id && (item.id !== "servers" || !selectedServer);
          const isCurrent = active || (nav === item.id && item.id === "servers" && Boolean(selectedServer));
          return (
            <button
              key={item.id}
              onClick={() => {
                playMcSound("click");
                setNav(item.id);
                setSelectedServerId(null);
                setMobileMenuOpen(false);
              }}
              className={`mc-nav-item w-full flex items-center justify-between px-3 py-2.5 text-sm font-bold transition-colors ${
                isCurrent
                  ? "mc-nav-active"
                  : "text-text-secondary hover:text-text-primary hover:bg-surface border-2 border-transparent"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon className="w-[18px] h-[18px] mc-hop-icon" />
                {item.label}
              </span>
              {item.badge && (
                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 bg-[#141518] border border-border-subtle text-text-secondary">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom System Pill */}
      <div className="p-4 border-t-2 border-border-subtle bg-[#141518] text-xs text-text-secondary space-y-1.5">
        <div className="flex justify-between font-mono">
          <span>RAM del equipo</span>
          <span className="text-text-primary font-semibold">
            {system ? `${(system.totalRamMb / 1024).toFixed(0)} GB` : "..."}
          </span>
        </div>
        <div className="flex justify-between font-mono">
          <span>Java instalados</span>
          <span className="text-[#89f55b] font-semibold">
            {system?.installedJavaVersions.length
              ? system.installedJavaVersions.join(", ")
              : "Auto"}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setSoundEnabled(!soundEnabled)}
          className="w-full mt-1 pt-2 border-t border-border-subtle/70 flex items-center justify-between font-mono text-xs text-text-secondary hover:text-text-primary transition-colors"
          title="Activar o silenciar sonidos de interfaz estilo Minecraft"
        >
          <span className="inline-flex items-center gap-1.5">
            {soundEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-[#89f55b]" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-text-muted" />
            )}
            Sonido UI
          </span>
          <span className={soundEnabled ? "text-[#89f55b] font-bold" : "text-text-muted font-bold"}>
            {soundEnabled ? "ON" : "OFF"}
          </span>
        </button>

        {authState?.authEnabled && authState.user && (
          <div className="pt-2 mt-1 border-t border-border-subtle/70 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-text-primary truncate font-mono text-[11px]">
              <User className="w-3.5 h-3.5 text-[#89f55b] shrink-0" />
              <span className="truncate">{authState.user.displayName}</span>
            </span>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1 text-[11px] font-mono text-red-300 hover:text-red-200 shrink-0"
              title="Cerrar sesión"
            >
              <LogOut className="w-3.5 h-3.5" />
              Salir
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (authLoading) {
    return (
      <div className="min-h-screen bg-canvas text-text-primary flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm font-mono text-text-secondary">
          <PixelGrassBlock className="w-6 h-6" />
          Conectando con CraftUServer...
        </div>
      </div>
    );
  }

  if (authState?.authEnabled && !authState.user) {
    return (
      <>
        <LoginView
          needsSetup={authState.needsSetup}
          onAuthenticated={handleAuthenticated}
        />
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen flex bg-canvas text-text-primary">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col bg-sidebar border-r border-border-subtle shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Header + Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="w-64 bg-sidebar border-r border-border-strong h-full">
            {SidebarContent}
          </div>
          <div
            className="flex-1 bg-black/60"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="md:hidden flex items-center justify-between px-4 py-3 bg-sidebar border-b-2 border-border-subtle">
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => {
                playMcSound("click");
                setMobileMenuOpen(!mobileMenuOpen);
              }}
              className="p-1.5 text-text-secondary hover:bg-surface"
              aria-label="Menú"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <PixelGrassBlock className="w-5 h-5" />
            <span className="font-mc font-bold text-sm">CraftUServer</span>
          </div>
          <Button size="sm" enchant onClick={() => setCreateOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            Crear
          </Button>
        </header>

        <main className="flex-1 p-5 sm:p-8 max-w-6xl w-full mx-auto">
          {nav === "servers" && selectedServer ? (
            <ServerDetailView
              server={selectedServer}
              consoleLines={consoleByServer[selectedServer.id] || []}
              system={system}
              jars={jars}
              onBack={() => setSelectedServerId(null)}
              onServerUpdated={(updated) =>
                setServers((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))
              }
              onServerDeleted={(deletedId) => {
                setServers((prev) => prev.filter((s) => s.id !== deletedId));
                setSelectedServerId(null);
              }}
              onCopyInvite={handleCopyInvite}
              onToast={addToast}
            />
          ) : nav === "servers" ? (
            <ServersDashboard
              servers={servers}
              system={system}
              tunnel={tunnel}
              onSelectServer={(id) => void openServerDetail(id)}
              onOpenCreate={() => setCreateOpen(true)}
              onStart={async (id) => {
                try {
                  const res = await api.startServer(id);
                  setServers((prev) => prev.map((s) => (s.id === id ? res.server : s)));
                  subscribeConsole(id);
                } catch (err: any) {
                  addToast("error", err.message);
                }
              }}
              onStop={async (id) => {
                try {
                  const res = await api.stopServer(id);
                  if (res.server) {
                    setServers((prev) => prev.map((s) => (s.id === id ? res.server : s)));
                  }
                } catch (err: any) {
                  addToast("error", err.message);
                }
              }}
              onCopyInvite={handleCopyInvite}
              onGoTunnel={() => setNav("tunnel")}
            />
          ) : nav === "jars" ? (
            <JarLibraryView
              jars={jars}
              onRefreshJars={async () => {
                const res = await api.listJars();
                setJars(res.jars);
              }}
              onToast={addToast}
            />
          ) : nav === "tunnel" ? (
            <TunnelView
              tunnel={tunnel}
              servers={servers}
              system={system}
              onRefresh={refreshAll}
              onCopyInvite={handleCopyInvite}
              onToast={addToast}
            />
          ) : (
            <SystemSettingsView
              system={system}
              settings={settings}
              authEnabled={authState?.authEnabled ?? false}
              currentUser={authState?.user ?? null}
              onRefresh={refreshAll}
              onToast={addToast}
            />
          )}
        </main>
      </div>

      <CreateServerModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        system={system}
        jars={jars}
        onCreated={async (newId) => {
          await refreshAll();
          await openServerDetail(newId);
        }}
        onToast={addToast}
      />

      <ProgressOverlay tasks={tasks} />
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
export default App;
