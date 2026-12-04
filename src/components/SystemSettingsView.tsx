import React, { useCallback, useEffect, useState } from "react";
import {
  Cpu,
  HardDrive,
  FolderOpen,
  Download,
  CheckCircle2,
  Power,
  Users,
  UserPlus,
  Trash2,
  KeyRound,
  ShieldCheck,
} from "lucide-react";
import type { AuthUser, GlobalSettings, SystemInfo } from "../../shared/types";
import { api } from "../lib/api";
import { isTauriRuntime, triggerTauriSafeExit } from "../lib/backend";
import { useMcSoundEnabled } from "../lib/mcSound";
import { Button } from "./ui/Primitives";

const JAVA_VERSIONS = [
  { major: 8, note: "Para Minecraft 1.16.5 y anteriores" },
  { major: 17, note: "Para Minecraft 1.17 – 1.20.4" },
  { major: 21, note: "Para Minecraft 1.20.5 – 1.21.x" },
  { major: 25, note: "Para Minecraft 26.x+" },
];

export function SystemSettingsView({
  system,
  settings,
  authEnabled = false,
  currentUser = null,
  onRefresh,
  onToast,
}: {
  system: SystemInfo | null;
  settings: GlobalSettings | null;
  authEnabled?: boolean;
  currentUser?: AuthUser | null;
  onRefresh: () => Promise<void>;
  onToast: (kind: "success" | "error" | "info", msg: string) => void;
}) {
  const [installingJava, setInstallingJava] = useState<number | null>(null);
  const [shuttingDown, setShuttingDown] = useState(false);
  const [soundEnabled, setSoundEnabled] = useMcSoundEnabled();

  // Accounts management state (VPS/Auth mode)
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [newUsername, setNewUsername] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [creatingUser, setCreatingUser] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [resetPwdUserId, setResetPwdUserId] = useState<string | null>(null);
  const [resetPwdValue, setResetPwdValue] = useState("");

  // Own password change
  const [currentPwd, setCurrentPwd] = useState("");
  const [nextPwd, setNextPwd] = useState("");
  const [changingOwnPwd, setChangingOwnPwd] = useState(false);

  const isVps = system?.deploymentMode === "vps";

  const loadUsers = useCallback(async () => {
    if (!authEnabled) return;
    try {
      const res = await api.listUsers();
      setUsers(res.users);
    } catch (err: any) {
      onToast("error", err.message || "No se pudo cargar la lista de cuentas.");
    }
  }, [authEnabled, onToast]);

  useEffect(() => {
    if (authEnabled) {
      void loadUsers();
    }
  }, [authEnabled, loadUsers]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingUser(true);
    try {
      await api.createUser({
        username: newUsername.trim(),
        displayName: newDisplayName.trim() || newUsername.trim(),
        password: newPassword,
      });
      setNewUsername("");
      setNewDisplayName("");
      setNewPassword("");
      onToast("success", "Cuenta creada. Ya puede iniciar sesión y ver todos los servidores.");
      await loadUsers();
    } catch (err: any) {
      onToast("error", err.message);
    } finally {
      setCreatingUser(false);
    }
  };

  const handleToggleDisabled = async (u: AuthUser) => {
    setBusyUserId(u.id);
    try {
      await api.updateUser(u.id, { disabled: !u.disabled });
      onToast("success", u.disabled ? `Cuenta "${u.username}" reactivada.` : `Cuenta "${u.username}" pausada.`);
      await loadUsers();
    } catch (err: any) {
      onToast("error", err.message);
    } finally {
      setBusyUserId(null);
    }
  };

  const handleResetUserPassword = async (u: AuthUser) => {
    if (!resetPwdValue || resetPwdValue.length < 6) {
      onToast("error", "La nueva contraseña debe tener al menos 6 caracteres.");
      return;
    }
    setBusyUserId(u.id);
    try {
      await api.updateUser(u.id, { password: resetPwdValue });
      setResetPwdUserId(null);
      setResetPwdValue("");
      onToast("success", `Contraseña actualizada para "${u.username}".`);
    } catch (err: any) {
      onToast("error", err.message);
    } finally {
      setBusyUserId(null);
    }
  };

  const handleDeleteUser = async (u: AuthUser) => {
    setBusyUserId(u.id);
    try {
      await api.deleteUser(u.id);
      onToast("success", `Cuenta "${u.username}" eliminada.`);
      await loadUsers();
    } catch (err: any) {
      onToast("error", err.message);
    } finally {
      setBusyUserId(null);
    }
  };

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangingOwnPwd(true);
    try {
      await api.changePassword(currentPwd, nextPwd);
      setCurrentPwd("");
      setNextPwd("");
      onToast("success", "Tu contraseña ha sido actualizada.");
    } catch (err: any) {
      onToast("error", err.message);
    } finally {
      setChangingOwnPwd(false);
    }
  };

  const handleInstallJava = async (major: number) => {
    setInstallingJava(major);
    try {
      await api.installJava(major);
      onToast("success", `Java ${major} (Adoptium Temurin) listo.`);
      await onRefresh();
    } catch (err: any) {
      onToast("error", err.message);
    } finally {
      setInstallingJava(null);
    }
  };

  const handleToggleAutoOpen = async (next: boolean) => {
    try {
      await api.updateSettings({ autoOpenBrowser: next });
      onToast("success", "Preferencia guardada.");
      await onRefresh();
    } catch (err: any) {
      onToast("error", err.message);
    }
  };

  const handleSafeShutdown = async () => {
    setShuttingDown(true);
    try {
      if (isTauriRuntime()) {
        onToast(
          "info",
          "Guardando todos los mundos y cerrando CraftUServer de forma segura..."
        );
        await triggerTauriSafeExit();
        return;
      }
      await api.shutdownApp();
      onToast(
        "info",
        "Guardando todos los mundos y cerrando CraftUServer de forma segura. Ya puedes cerrar esta pestaña."
      );
    } catch (err: any) {
      onToast("error", err.message);
      setShuttingDown(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-slide-up max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Ajustes y Sistema</h1>
        <p className="text-sm text-text-secondary mt-0.5">
          Información de tu PC, versiones portables de Java y cierre seguro de servidores.
        </p>
      </div>

      {/* Hardware specs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-surface border border-border-subtle rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs text-text-secondary mb-1">
            <HardDrive className="w-4 h-4 text-emerald-400" />
            Memoria RAM del equipo
          </div>
          <p className="text-lg font-bold font-mono">
            {system ? `${(system.totalRamMb / 1024).toFixed(1)} GB` : "..."}
          </p>
          <p className="text-xs text-text-muted mt-0.5">
            Máximo seguro sugerido:{" "}
            <span className="font-mono text-emerald-400">
              {system ? `${(system.recommendedMaxRamMb / 1024).toFixed(1)} GB` : "-"}
            </span>
          </p>
        </div>

        <div className="bg-surface border border-border-subtle rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs text-text-secondary mb-1">
            <Cpu className="w-4 h-4 text-sky-400" />
            Procesador
          </div>
          <p className="text-lg font-bold font-mono">{system ? `${system.cpuCount} hilos` : "..."}</p>
          <p className="text-xs text-text-muted mt-0.5 truncate">{system?.cpuModel}</p>
        </div>

        <div className="bg-surface border border-border-subtle rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs text-text-secondary mb-1">
            <FolderOpen className="w-4 h-4 text-amber-400" />
            Red local (LAN)
          </div>
          <p className="text-lg font-bold font-mono">{system?.lanIp || "127.0.0.1"}</p>
          <p className="text-xs text-text-muted mt-0.5">{system?.platform}</p>
        </div>
      </div>

      {/* Java Runtimes */}
      <div className="bg-surface border border-border-subtle rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold">Motores Java Portables (Adoptium Temurin)</h2>
          <p className="text-xs text-text-secondary mt-0.5">
            CraftUServer descarga Java automáticamente cuando creas o enciendes un servidor, pero
            también puedes pre-instalar cualquier versión aquí.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {JAVA_VERSIONS.map((jv) => {
            const installed = system?.installedJavaVersions.includes(jv.major) ?? false;
            return (
              <div
                key={jv.major}
                className="bg-canvas border border-border-subtle rounded-lg p-3.5 flex items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-semibold font-mono text-text-primary">
                    Java {jv.major}
                  </p>
                  <p className="text-xs text-text-secondary mt-0.5">{jv.note}</p>
                </div>
                {installed ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 bg-emerald-500/12 border border-emerald-500/25 px-2.5 py-1 rounded-full">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Instalado
                  </span>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={installingJava === jv.major}
                    onClick={() => handleInstallJava(jv.major)}
                  >
                    <Download className="w-3.5 h-3.5" />
                    Instalar
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Data Dir & Preferences */}
      <div className="bg-surface border border-border-subtle rounded-xl p-5 space-y-4">
        <h2 className="text-base font-semibold">Almacenamiento y Comportamiento</h2>

        <div>
          <p className="text-xs text-text-secondary mb-1">
            Carpeta actual de datos (servidores, mundos, .jar y respaldos):
          </p>
          <div className="bg-canvas border border-border-subtle rounded-lg px-3 py-2 text-xs font-mono text-text-primary break-all">
            {system?.dataDir || settings?.dataDir}
          </div>
          <p className="text-[11px] text-text-muted mt-1">
            También puedes definir la variable de entorno{" "}
            <code className="font-mono">CRAFTDOCK_DATA_DIR</code> si deseas usar una unidad externa.
          </p>
        </div>

        {!isTauriRuntime() && !isVps && (
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={settings?.autoOpenBrowser ?? true}
              onChange={(e) => handleToggleAutoOpen(e.target.checked)}
              className="accent-[#55C542] w-4 h-4"
            />
            <span className="text-sm text-text-primary">
              Abrir automáticamente el navegador al iniciar CraftUServer.exe
            </span>
          </label>
        )}

        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={soundEnabled}
            onChange={(e) => setSoundEnabled(e.target.checked)}
            className="accent-[#55C542] w-4 h-4"
          />
          <span className="text-sm text-text-primary">
            Activar efectos de sonido estilo Minecraft (clic de botones, XP y logros)
          </span>
        </label>
      </div>

      {/* Accounts with Access (VPS / Auth Mode) */}
      {authEnabled && currentUser && (
        <div className="bg-surface border border-border-subtle rounded-xl p-5 space-y-5">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-semibold">Cuentas con Acceso al Panel</h2>
              <p className="text-xs text-text-secondary mt-0.5">
                Todos los usuarios que inicien sesión ven y administran los mismos servidores
                activos. Crea cuentas únicamente para amigos de confianza.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleCreateUser}
            className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 bg-canvas border border-border-subtle rounded-lg p-3.5"
          >
            <input
              type="text"
              required
              minLength={3}
              maxLength={32}
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="Usuario (ej. alex)"
              className="px-3 py-2 rounded-lg bg-surface border border-border-subtle text-xs text-text-primary"
            />
            <input
              type="text"
              maxLength={60}
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
              placeholder="Nombre visible (opcional)"
              className="px-3 py-2 rounded-lg bg-surface border border-border-subtle text-xs text-text-primary"
            />
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Contraseña (mín. 6)"
              className="px-3 py-2 rounded-lg bg-surface border border-border-subtle text-xs text-text-primary"
            />
            <Button type="submit" size="sm" loading={creatingUser}>
              <UserPlus className="w-3.5 h-3.5" />
              Agregar Cuenta
            </Button>
          </form>

          <div className="space-y-2">
            {users.map((u) => {
              const isSelf = u.id === currentUser.id;
              return (
                <div
                  key={u.id}
                  className="bg-canvas border border-border-subtle rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-text-primary">
                        {u.displayName}
                      </span>
                      <span className="text-xs font-mono text-text-muted">@{u.username}</span>
                      {isSelf && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          Tú
                        </span>
                      )}
                      {u.disabled && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          Desactivada
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {resetPwdUserId === u.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="password"
                          minLength={6}
                          value={resetPwdValue}
                          onChange={(e) => setResetPwdValue(e.target.value)}
                          placeholder="Nueva contraseña"
                          className="px-2.5 py-1 rounded bg-surface border border-border-subtle text-xs text-text-primary w-36"
                        />
                        <Button
                          size="sm"
                          loading={busyUserId === u.id}
                          onClick={() => void handleResetUserPassword(u)}
                        >
                          Guardar
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setResetPwdUserId(null);
                            setResetPwdValue("");
                          }}
                        >
                          Cancelar
                        </Button>
                      </div>
                    ) : (
                      <>
                        {!isSelf && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setResetPwdUserId(u.id);
                              setResetPwdValue("");
                            }}
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            Clave
                          </Button>
                        )}
                        {!isSelf && (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={busyUserId === u.id}
                            onClick={() => void handleToggleDisabled(u)}
                          >
                            {u.disabled ? "Reactivar" : "Pausar"}
                          </Button>
                        )}
                        {!isSelf && (
                          <Button
                            size="sm"
                            variant="danger"
                            loading={busyUserId === u.id}
                            onClick={() => void handleDeleteUser(u)}
                            title="Eliminar cuenta"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <form
            onSubmit={handleChangeOwnPassword}
            className="pt-4 border-t border-border-subtle space-y-3"
          >
            <p className="text-xs font-semibold text-text-secondary flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Cambiar tu contraseña ({currentUser.username})
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="password"
                required
                value={currentPwd}
                onChange={(e) => setCurrentPwd(e.target.value)}
                placeholder="Contraseña actual"
                className="px-3 py-2 rounded-lg bg-canvas border border-border-subtle text-xs text-text-primary"
              />
              <input
                type="password"
                required
                minLength={6}
                value={nextPwd}
                onChange={(e) => setNextPwd(e.target.value)}
                placeholder="Nueva contraseña (mín. 6)"
                className="px-3 py-2 rounded-lg bg-canvas border border-border-subtle text-xs text-text-primary"
              />
              <Button type="submit" size="sm" variant="secondary" loading={changingOwnPwd}>
                Actualizar mi contraseña
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Safe Shutdown (Desktop only; Docker manages lifecycle in VPS mode) */}
      {isVps ? (
        <div className="bg-surface border border-border-subtle rounded-xl p-4 text-xs text-text-secondary">
          <strong className="text-text-primary">Modo VPS activo:</strong> al reiniciar o detener el
          contenedor Docker (<code className="font-mono">docker compose down</code> /{" "}
          <code className="font-mono">restart</code>), CraftUServer envía automáticamente{" "}
          <code className="font-mono">save-all</code> y <code className="font-mono">stop</code> a
          todos los servidores encendidos antes de salir.
        </div>
      ) : (
        <div className="bg-red-500/8 border border-red-500/25 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-red-200">Cierre Seguro de CraftUServer</h2>
            <p className="text-xs text-red-200/80 mt-0.5">
              Envía <code className="font-mono">save-all</code> y{" "}
              <code className="font-mono">stop</code> a todos los servidores encendidos y apaga los
              túneles remotos antes de salir, evitando mundos corruptos.
            </p>
          </div>
          <Button variant="danger" loading={shuttingDown} onClick={handleSafeShutdown}>
            <Power className="w-4 h-4" />
            Cerrar CraftUServer Seguro
          </Button>
        </div>
      )}
    </div>
  );
}
