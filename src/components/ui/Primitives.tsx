import React, { useEffect } from "react";
import { X, Loader2 } from "lucide-react";
import type { ServerEngine, ServerStatus, SystemInfo, TaskProgress } from "../../../shared/types";
import { getRamZoneClient } from "../../lib/api";
import { playMcSound } from "../../lib/mcSound";
import { PixelEmerald, PixelEnderPearl, PixelTnt } from "./PixelIcons";

export interface ToastItem {
  id: string;
  kind: "success" | "error" | "info";
  message: string;
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  enchant = false,
  silent = false,
  className = "",
  disabled,
  onClick,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  enchant?: boolean;
  silent?: boolean;
}) {
  const base =
    "inline-flex items-center justify-center gap-2 shrink-0 font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-mc/80 disabled:opacity-50 disabled:pointer-events-none select-none";
  const variants = {
    primary: "mc-btn-3d mc-btn-primary",
    secondary: "mc-btn-3d mc-btn-secondary",
    danger: "mc-btn-3d mc-btn-danger",
    ghost: "mc-btn-ghost transition-colors duration-100",
  };
  const sizes = {
    sm: "text-[13px] px-3 py-1.5",
    md: "text-sm px-4 py-2",
    lg: "text-sm px-5 py-2.5",
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!silent && !disabled && !loading) {
      playMcSound("click");
    }
    onClick?.(e);
  };

  return (
    <button
      className={`${base} ${variants[variant]} ${sizes[size]} ${enchant ? "mc-btn-enchant" : ""} ${className}`}
      disabled={disabled || loading}
      onClick={handleClick}
      {...rest}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  );
}

export function StatusBadge({ status }: { status: ServerStatus }) {
  const cfg: Record<
    ServerStatus,
    { label: string; dot: string; bg: string; text: string; pulse?: boolean }
  > = {
    running: {
      label: "En línea",
      dot: "bg-[#6EE034]",
      bg: "bg-[#1c3318] border-[#44a834]",
      text: "text-[#9bff75]",
      pulse: true,
    },
    starting: {
      label: "Iniciando",
      dot: "bg-amber-400",
      bg: "bg-amber-500/15 border-amber-400/50",
      text: "text-amber-200",
      pulse: true,
    },
    stopping: {
      label: "Apagando",
      dot: "bg-amber-400",
      bg: "bg-amber-500/15 border-amber-400/50",
      text: "text-amber-200",
    },
    crashed: {
      label: "Error",
      dot: "bg-red-400",
      bg: "bg-red-950/70 border-red-500/60",
      text: "text-red-200",
    },
    stopped: {
      label: "Apagado",
      dot: "bg-slate-400",
      bg: "bg-[#141518] border-[#3d414d]",
      text: "text-text-secondary",
    },
  };
  const item = cfg[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-bold tracking-wide border ${item.bg} ${item.text}`}
    >
      <span className="relative flex h-2 w-2">
        {item.pulse && (
          <span
            className={`absolute inline-flex h-full w-full ${item.dot} animate-pulse-ring`}
          />
        )}
        <span className={`relative inline-flex h-2 w-2 ${item.dot}`} />
      </span>
      {item.label}
    </span>
  );
}

export function EngineBadge({
  engine,
  crossplay = false,
}: {
  engine: ServerEngine;
  crossplay?: boolean;
}) {
  const styles: Record<ServerEngine, { label: string; cls: string }> = {
    vanilla: { label: "Java Vanilla", cls: "bg-[#1a2e18] text-[#96f277] border-[#3d7a2d]" },
    paper: {
      label: crossplay ? "Paper + Crossplay" : "Paper",
      cls: crossplay
        ? "bg-sky-950/70 text-sky-200 border-sky-400/50"
        : "bg-teal-950/70 text-teal-200 border-teal-400/50",
    },
    fabric: { label: "Fabric", cls: "bg-yellow-950/60 text-yellow-200 border-yellow-400/45" },
    forge: { label: "Forge", cls: "bg-orange-950/60 text-orange-200 border-orange-400/45" },
    neoforge: { label: "NeoForge", cls: "bg-amber-950/60 text-amber-200 border-amber-400/45" },
    bedrock: { label: "Bedrock", cls: "bg-sky-950/70 text-sky-200 border-sky-400/45" },
    custom: { label: ".JAR Propio", cls: "bg-[#141518] text-slate-200 border-[#4e5361]" },
  };
  const s = styles[engine];
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-xs font-bold border ${s.cls}`}>
      {s.label}
    </span>
  );
}

export function RamSelector({
  valueMb,
  onChange,
  system,
}: {
  valueMb: number;
  onChange: (nextMb: number) => void;
  system: SystemInfo | null;
}) {
  const totalMb = system?.totalRamMb || 8192;
  const maxSlider = Math.max(2048, Math.min(totalMb - 1024, 32768));
  const clamped = Math.min(valueMb, maxSlider);
  const pct = Math.min(100, Math.max(6, Math.round((clamped / totalMb) * 100)));
  const zone = getRamZoneClient(valueMb, system);

  const zoneInfo = {
    green: {
      color: "text-[#89f55b]",
      xpFill: "mc-xp-green",
      bg: "bg-[#172615] border-[#3a752b]",
      label: "Zona segura para tu PC",
    },
    yellow: {
      color: "text-amber-300",
      xpFill: "mc-xp-amber",
      bg: "bg-amber-950/40 border-amber-500/45",
      label: "Zona justa — cierra navegadores o juegos pesados al hostear",
    },
    red: {
      color: "text-red-300",
      xpFill: "mc-xp-red",
      bg: "bg-red-950/50 border-red-500/50",
      label: "Riesgo alto — podría trabar Windows o tu Minecraft",
    },
  }[zone];

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span className="font-bold text-text-primary">Memoria RAM máxima</span>
        <span
          className={`font-mc text-sm ${zoneInfo.color}`}
          style={{ textShadow: "1px 1px 0 #090b08" }}
        >
          {(valueMb / 1024).toFixed(1)} GB ({valueMb} MB)
        </span>
      </div>
      <input
        type="range"
        min={1024}
        max={maxSlider}
        step={512}
        value={clamped}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[#55C542] cursor-pointer"
      />
      {/* Segmented Minecraft XP Bar */}
      <div className="mc-xp-track" aria-hidden="true">
        <div
          className={`mc-xp-fill mc-xp-shimmer ${zoneInfo.xpFill}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className={`flex items-center justify-between text-xs px-3 py-2 border ${zoneInfo.bg}`}>
        <span className={`font-semibold ${zoneInfo.color}`}>{zoneInfo.label}</span>
        <span className="text-text-secondary font-mono">
          PC: {(totalMb / 1024).toFixed(0)} GB total
        </span>
      </div>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = "max-w-2xl",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-[2px] animate-fade-slide-up"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full ${maxWidth} bg-surface border-2 border-[#0d0e11] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col`}
        style={{
          boxShadow:
            "inset 2px 2px 0 #4e5361, inset -2px -2px 0 #17181d, 0 12px 32px rgba(0,0,0,0.75)",
        }}
      >
        <div className="flex items-start justify-between px-6 py-4 border-b-2 border-border-subtle bg-sidebar">
          <div>
            <h2 className="text-lg font-bold text-text-primary">{title}</h2>
            {subtitle && <p className="text-xs text-text-secondary mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={() => {
              playMcSound("click");
              onClose();
            }}
            aria-label="Cerrar"
            className="p-1.5 text-text-secondary hover:text-text-primary hover:bg-elevated border border-transparent hover:border-[#0d0e11] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  const meta = {
    success: {
      kicker: "¡Logro Completado!",
      kickerColor: "text-[#f2c94c]",
      barColor: "bg-[#55c542]",
      icon: <PixelEmerald className="w-5 h-5" />,
    },
    info: {
      kicker: "CraftUServer",
      kickerColor: "text-[#55d6e8]",
      barColor: "bg-[#55d6e8]",
      icon: <PixelEnderPearl className="w-5 h-5" />,
    },
    error: {
      kicker: "Alerta del Servidor",
      kickerColor: "text-[#ff7b7b]",
      barColor: "bg-[#ef4444]",
      icon: <PixelTnt className="w-5 h-5" />,
    },
  };

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none">
      {toasts.map((t) => {
        const m = meta[t.kind];
        return (
          <div
            key={t.id}
            className="pointer-events-auto relative overflow-hidden flex items-center gap-3 bg-[#23252c] border-2 border-[#0b0c0e] px-3.5 py-3 shadow-2xl animate-adv-slide-in"
            style={{
              boxShadow:
                "inset 2px 2px 0 #555b6c, inset -2px -2px 0 #14151a, 0 8px 20px rgba(0,0,0,0.65)",
            }}
          >
            <div
              className="w-9 h-9 bg-[#141518] border-2 border-[#0b0c0e] flex items-center justify-center shrink-0"
              style={{
                boxShadow: "inset 2px 2px 0 #090a0d, inset -2px -2px 0 #3a3f4d",
              }}
            >
              {m.icon}
            </div>
            <div className="flex-1 min-w-0">
              <div className={`text-[11px] font-bold uppercase tracking-wider ${m.kickerColor}`}>
                {m.kicker}
              </div>
              <p className="text-sm text-white leading-snug mt-0.5">{t.message}</p>
            </div>
            <button
              onClick={() => {
                playMcSound("click");
                onDismiss(t.id);
              }}
              className="text-text-muted hover:text-white p-1 self-start"
              aria-label="Cerrar notificación"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            <div className={`absolute left-0 bottom-0 h-[3px] ${m.barColor} mc-toast-timer`} />
          </div>
        );
      })}
    </div>
  );
}

const CHUNK_WATER_CELLS = new Set([0, 1, 5, 19, 24]);
const CHUNK_SPIRAL_ORDER = [
  12, 13, 17, 16, 11, 6, 7, 8, 9, 14, 19, 24, 23, 22, 21, 20, 15, 10, 5, 0, 1, 2, 3, 4, 18,
];

function MiniChunkGrid({ percent }: { percent: number }) {
  const filledCount = Math.max(1, Math.round((Math.min(100, Math.max(0, percent)) / 100) * 25));
  const filledSet = new Set(CHUNK_SPIRAL_ORDER.slice(0, filledCount));

  return (
    <div
      className="grid grid-cols-5 gap-[2px] p-1 bg-[#0d0e11] border border-[#3f4452] shrink-0"
      aria-hidden="true"
    >
      {Array.from({ length: 25 }).map((_, idx) => {
        const isFilled = filledSet.has(idx);
        const isWater = CHUNK_WATER_CELLS.has(idx);
        return (
          <span
            key={idx}
            className={`mc-chunk-cell ${
              isFilled ? (isWater ? "mc-chunk-cell-water" : "mc-chunk-cell-active") : ""
            }`}
            style={{ animationDelay: `${(idx % 5) * 90}ms` }}
          />
        );
      })}
    </div>
  );
}

export function ProgressOverlay({ tasks }: { tasks: TaskProgress[] }) {
  const active = tasks.filter((t) => t.status === "running");
  if (active.length === 0) return null;

  return (
    <div className="fixed bottom-4 left-4 z-40 w-[340px] max-w-[calc(100vw-2rem)] space-y-2.5">
      {active.map((t) => (
        <div
          key={t.taskId}
          className="bg-surface border-2 border-[#0b0c0e] p-3.5 shadow-2xl animate-block-place flex items-center gap-3"
          style={{
            boxShadow:
              "inset 2px 2px 0 #4e5361, inset -2px -2px 0 #17181d, 0 8px 20px rgba(0,0,0,0.65)",
          }}
        >
          <MiniChunkGrid percent={t.percent} />
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-bold text-text-primary truncate pr-2">{t.title}</span>
              <span className="font-mc text-[#89f55b]">{t.percent}%</span>
            </div>
            <div className="mc-xp-track" style={{ height: "11px" }}>
              <div
                className="mc-xp-fill mc-xp-green mc-xp-shimmer"
                style={{ width: `${Math.max(5, t.percent)}%` }}
              />
            </div>
            <p className="text-[11px] text-text-secondary mt-1.5 truncate font-mono">{t.detail}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
