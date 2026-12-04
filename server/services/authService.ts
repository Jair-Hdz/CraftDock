import crypto from "node:crypto";
import type { AuthUser, DeploymentMode } from "../../shared/types";
import type { CraftDockDB, UserRecord } from "../db/database";

export const SESSION_COOKIE_NAME = "craftdock_session";
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

const LOGIN_RATE_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_RATE_MAX_ATTEMPTS = 10;

export class AuthError extends Error {
  constructor(
    message: string,
    public readonly status: number = 400
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export function isVpsMode(): boolean {
  const raw = (process.env.CRAFTDOCK_VPS_MODE || "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

export function isAuthEnabled(): boolean {
  if (isVpsMode()) return true;
  const raw = (process.env.CRAFTDOCK_AUTH_REQUIRED || "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

export function getDeploymentMode(): DeploymentMode {
  return isVpsMode() ? "vps" : "desktop";
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function validateUsername(username: string): string {
  const clean = username.trim();
  if (clean.length < 3 || clean.length > 32) {
    throw new AuthError("El usuario debe tener entre 3 y 32 caracteres.", 400);
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(clean)) {
    throw new AuthError(
      "El usuario solo puede usar letras, números, puntos, guiones y guion bajo.",
      400
    );
  }
  return clean;
}

function validatePassword(password: string): void {
  if (!password || password.length < 6) {
    throw new AuthError("La contraseña debe tener al menos 6 caracteres.", 400);
  }
  if (password.length > 128) {
    throw new AuthError("La contraseña es demasiado larga.", 400);
  }
}

export class AuthService {
  private readonly failedAttempts = new Map<string, number[]>();

  constructor(private readonly db: CraftDockDB) {}

  toPublicUser(user: UserRecord): AuthUser {
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      disabled: user.disabled,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  needsSetup(): boolean {
    return isAuthEnabled() && this.db.countUsers() === 0;
  }

  async bootstrapFromEnv(): Promise<void> {
    if (this.db.countUsers() > 0) return;
    const envUser = (process.env.CRAFTDOCK_ADMIN_USER || "").trim();
    const envPass = process.env.CRAFTDOCK_ADMIN_PASSWORD || "";
    if (!envUser || !envPass) return;

    try {
      await this.createUser({
        username: envUser,
        displayName: envUser,
        password: envPass,
      });
      console.log(`[CraftUServer] Cuenta inicial "${envUser}" creada desde variables de entorno.`);
    } catch (err: any) {
      console.warn(
        `[CraftUServer] No se pudo crear cuenta inicial desde entorno: ${err?.message || err}`
      );
    }
  }

  async setupInitialAccount(input: {
    username: string;
    displayName?: string;
    password: string;
  }): Promise<AuthUser> {
    if (this.db.countUsers() > 0) {
      throw new AuthError("La configuración inicial ya fue completada. Inicia sesión.", 409);
    }
    return this.createUser(input);
  }

  listUsers(): AuthUser[] {
    return this.db.listUsers().map((u) => this.toPublicUser(u));
  }

  async createUser(input: {
    username: string;
    displayName?: string;
    password: string;
  }): Promise<AuthUser> {
    const username = validateUsername(input.username);
    validatePassword(input.password);
    const displayName = (input.displayName || username).trim().slice(0, 60) || username;

    if (this.db.getUserByUsername(username)) {
      throw new AuthError(`El usuario "${username}" ya existe.`, 409);
    }

    const passwordHash = await Bun.password.hash(input.password, {
      algorithm: "argon2id",
    });
    const now = new Date().toISOString();
    const record: UserRecord = {
      id: crypto.randomUUID(),
      username,
      displayName,
      passwordHash,
      disabled: false,
      createdAt: now,
      updatedAt: now,
    };
    this.db.insertUser(record);
    return this.toPublicUser(record);
  }

  async updateUser(
    id: string,
    currentUserId: string | null,
    patch: { displayName?: string; password?: string; disabled?: boolean }
  ): Promise<AuthUser> {
    const existing = this.db.getUserById(id);
    if (!existing) {
      throw new AuthError("Usuario no encontrado.", 404);
    }

    if (patch.disabled === true) {
      if (currentUserId && currentUserId === id) {
        throw new AuthError("No puedes desactivar tu propia cuenta mientras estás conectado.", 400);
      }
      if (!existing.disabled && this.db.countEnabledUsers() <= 1) {
        throw new AuthError("Debe quedar al menos una cuenta activa para acceder al panel.", 400);
      }
    }

    let passwordHash: string | undefined;
    if (typeof patch.password === "string" && patch.password.length > 0) {
      validatePassword(patch.password);
      passwordHash = await Bun.password.hash(patch.password, { algorithm: "argon2id" });
    }

    const updated = this.db.updateUser(id, {
      displayName:
        typeof patch.displayName === "string" && patch.displayName.trim()
          ? patch.displayName.trim().slice(0, 60)
          : undefined,
      passwordHash,
      disabled: typeof patch.disabled === "boolean" ? patch.disabled : undefined,
    });

    if (!updated) {
      throw new AuthError("No se pudo actualizar el usuario.", 400);
    }

    if (patch.disabled === true || passwordHash) {
      this.db.deleteSessionsForUser(id);
    }

    return this.toPublicUser(updated);
  }

  deleteUser(id: string, currentUserId: string | null): void {
    const existing = this.db.getUserById(id);
    if (!existing) {
      throw new AuthError("Usuario no encontrado.", 404);
    }
    if (currentUserId && currentUserId === id) {
      throw new AuthError("No puedes eliminar tu propia cuenta mientras estás conectado.", 400);
    }
    if (!existing.disabled && this.db.countEnabledUsers() <= 1) {
      throw new AuthError("No puedes eliminar la última cuenta activa del panel.", 400);
    }
    this.db.deleteSessionsForUser(id);
    this.db.deleteUser(id);
  }

  async changeOwnPassword(
    userId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    const user = this.db.getUserById(userId);
    if (!user) {
      throw new AuthError("Usuario no encontrado.", 404);
    }
    const valid = await Bun.password.verify(currentPassword || "", user.passwordHash);
    if (!valid) {
      throw new AuthError("La contraseña actual es incorrecta.", 401);
    }
    validatePassword(newPassword);
    const nextHash = await Bun.password.hash(newPassword, { algorithm: "argon2id" });
    this.db.updateUser(userId, { passwordHash: nextHash });
  }

  getClientIpKey(req: Request): string {
    const forwarded = req.headers.get("x-forwarded-for");
    if (forwarded) {
      const first = forwarded.split(",")[0]?.trim();
      if (first) return first;
    }
    const realIp = req.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp;
    return "local";
  }

  private checkRateLimit(clientKey: string): void {
    const now = Date.now();
    const history = (this.failedAttempts.get(clientKey) || []).filter(
      (ts) => now - ts < LOGIN_RATE_WINDOW_MS
    );
    if (history.length >= LOGIN_RATE_MAX_ATTEMPTS) {
      this.failedAttempts.set(clientKey, history);
      throw new AuthError(
        "Demasiados intentos fallidos. Espera 15 minutos antes de volver a intentarlo.",
        429
      );
    }
    if (history.length > 0) {
      this.failedAttempts.set(clientKey, history);
    } else {
      this.failedAttempts.delete(clientKey);
    }
  }

  private recordFailedAttempt(clientKey: string): void {
    const now = Date.now();
    const history = (this.failedAttempts.get(clientKey) || []).filter(
      (ts) => now - ts < LOGIN_RATE_WINDOW_MS
    );
    history.push(now);
    this.failedAttempts.set(clientKey, history);
  }

  async verifyCredentials(
    username: string,
    password: string,
    clientKey: string
  ): Promise<UserRecord> {
    this.checkRateLimit(clientKey);

    const user = this.db.getUserByUsername(username || "");
    if (!user) {
      this.recordFailedAttempt(clientKey);
      throw new AuthError("Usuario o contraseña incorrectos.", 401);
    }

    if (user.disabled) {
      this.recordFailedAttempt(clientKey);
      throw new AuthError("Esta cuenta está deshabilitada.", 403);
    }

    const valid = await Bun.password.verify(password || "", user.passwordHash);
    if (!valid) {
      this.recordFailedAttempt(clientKey);
      throw new AuthError("Usuario o contraseña incorrectos.", 401);
    }

    this.failedAttempts.delete(clientKey);
    return user;
  }

  createSession(
    userId: string,
    userAgent = "",
    ttlSeconds = SESSION_TTL_SECONDS
  ): { rawToken: string; expiresAt: string } {
    this.db.deleteExpiredSessions();
    const rawToken = crypto.randomBytes(32).toString("base64url");
    const tokenHash = hashSessionToken(rawToken);
    const now = Date.now();
    const expiresAt = new Date(now + ttlSeconds * 1000).toISOString();

    this.db.insertSession({
      tokenHash,
      userId,
      expiresAt,
      createdAt: new Date(now).toISOString(),
      userAgent: userAgent.slice(0, 200),
    });

    return { rawToken, expiresAt };
  }

  authenticateToken(rawToken: string | undefined): AuthUser | null {
    if (!rawToken) return null;
    const tokenHash = hashSessionToken(rawToken);
    const session = this.db.getSession(tokenHash);
    if (!session) return null;

    if (Date.parse(session.expiresAt) <= Date.now()) {
      this.db.deleteSession(tokenHash);
      return null;
    }

    const user = this.db.getUserById(session.userId);
    if (!user || user.disabled) {
      this.db.deleteSession(tokenHash);
      return null;
    }

    return this.toPublicUser(user);
  }

  authenticateRequest(req: Request): AuthUser | null {
    const cookies = parseCookieHeader(req.headers.get("cookie"));
    return this.authenticateToken(cookies[SESSION_COOKIE_NAME]);
  }

  revokeSessionFromRequest(req: Request): void {
    const cookies = parseCookieHeader(req.headers.get("cookie"));
    const rawToken = cookies[SESSION_COOKIE_NAME];
    if (!rawToken) return;
    this.db.deleteSession(hashSessionToken(rawToken));
  }

  private isSecureRequest(req: Request): boolean {
    const proto = req.headers.get("x-forwarded-proto");
    if (proto) {
      return proto.split(",")[0]?.trim().toLowerCase() === "https";
    }
    try {
      return new URL(req.url).protocol === "https:";
    } catch {
      return false;
    }
  }

  buildSessionCookie(req: Request, rawToken: string): string {
    const parts = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      `Max-Age=${SESSION_TTL_SECONDS}`,
    ];
    if (this.isSecureRequest(req)) {
      parts.push("Secure");
    }
    return parts.join("; ");
  }

  buildClearSessionCookie(req: Request): string {
    const parts = [
      `${SESSION_COOKIE_NAME}=`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      "Max-Age=0",
    ];
    if (this.isSecureRequest(req)) {
      parts.push("Secure");
    }
    return parts.join("; ");
  }
}
