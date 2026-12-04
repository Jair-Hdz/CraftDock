import React, { useState } from "react";
import { KeyRound, LogIn, ShieldCheck, UserPlus } from "lucide-react";
import type { AuthUser } from "../../shared/types";
import { api } from "../lib/api";
import { PixelGrassBlock } from "./ui/PixelIcons";
import { Button } from "./ui/Primitives";

export function LoginView({
  needsSetup,
  onAuthenticated,
}: {
  needsSetup: boolean;
  onAuthenticated: (user: AuthUser) => void;
}) {
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (needsSetup) {
      if (password !== confirmPassword) {
        setError("Las contraseñas no coinciden.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = needsSetup
        ? await api.setupInitialAccount({
            username: username.trim(),
            displayName: displayName.trim() || username.trim(),
            password,
          })
        : await api.login(username.trim(), password);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err?.message || "No se pudo iniciar sesión.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-text-primary flex items-center justify-center p-5">
      <div className="w-full max-w-md bg-surface border-2 border-border-subtle rounded-xl p-6 sm:p-7 space-y-6 shadow-2xl">
        <div className="flex items-center gap-3.5 pb-4 border-b-2 border-border-subtle">
          <div
            className="w-12 h-12 bg-[#141518] border-2 border-[#0d0e11] flex items-center justify-center shrink-0"
            style={{
              boxShadow:
                "inset 2px 2px 0 rgba(255,255,255,0.16), inset -2px -2px 0 rgba(0,0,0,0.5)",
            }}
          >
            <PixelGrassBlock className="w-8 h-8" />
          </div>
          <div>
            <h1
              className="font-mc font-bold text-xl tracking-tight text-text-primary leading-none"
              style={{ textShadow: "2px 2px 0 #0d0e11" }}
            >
              CraftUServer
            </h1>
            <p className="text-xs text-text-secondary font-mono mt-1">
              {needsSetup ? "Configuración Inicial · VPS" : "Panel Web · Acceso Privado"}
            </p>
          </div>
        </div>

        {needsSetup ? (
          <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <p>
              Crea la <strong>primera cuenta</strong> para proteger tu panel en la VPS. Después
              podrás agregar cuentas para tus amigos desde <strong>Ajustes y Sistema</strong>.
            </p>
          </div>
        ) : (
          <p className="text-xs text-text-secondary">
            Inicia sesión con tu cuenta para ver y administrar los servidores activos de Minecraft.
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-text-secondary mb-1.5">
              Usuario
            </label>
            <input
              type="text"
              autoComplete="username"
              required
              minLength={3}
              maxLength={32}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="ej. jair"
              className="w-full px-3 py-2.5 rounded-lg bg-canvas border border-border-subtle text-sm text-text-primary focus:outline-none focus:border-emerald-500"
            />
          </div>

          {needsSetup && (
            <div>
              <label className="block text-xs font-semibold text-text-secondary mb-1.5">
                Nombre visible (opcional)
              </label>
              <input
                type="text"
                maxLength={60}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="ej. Jair"
                className="w-full px-3 py-2.5 rounded-lg bg-canvas border border-border-subtle text-sm text-text-primary focus:outline-none focus:border-emerald-500"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-text-secondary mb-1.5">
              Contraseña
            </label>
            <input
              type="password"
              autoComplete={needsSetup ? "new-password" : "current-password"}
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={needsSetup ? "Mínimo 6 caracteres" : "Tu contraseña"}
              className="w-full px-3 py-2.5 rounded-lg bg-canvas border border-border-subtle text-sm text-text-primary focus:outline-none focus:border-emerald-500"
            />
          </div>

          {needsSetup && (
            <div>
              <label className="block text-xs font-semibold text-text-secondary mb-1.5">
                Confirmar contraseña
              </label>
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repite tu contraseña"
                className="w-full px-3 py-2.5 rounded-lg bg-canvas border border-border-subtle text-sm text-text-primary focus:outline-none focus:border-emerald-500"
              />
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-500/12 border border-red-500/35 text-xs text-red-200 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-red-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <Button type="submit" className="w-full" enchant loading={submitting}>
            {needsSetup ? (
              <>
                <UserPlus className="w-4 h-4" />
                Crear Cuenta y Entrar
              </>
            ) : (
              <>
                <LogIn className="w-4 h-4" />
                Entrar al Panel
              </>
            )}
          </Button>
        </form>
      </div>
    </div>
  );
}
