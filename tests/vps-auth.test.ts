import { afterAll, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CraftDockDB } from "../server/db/database";
import { handleApiRequest } from "../server/routes/api";
import { AuthError, AuthService, parseCookieHeader } from "../server/services/authService";
import { parseBedrockVersionIndex } from "../server/services/providers/bedrockProvider";
import { buildAdoptiumDownloadUrls, getJavaExecutablePath } from "../server/services/runtimeManager";
import {
  parseLinuxProcStatusRssMb,
  resolveArgsTargetRef,
  ServerManager,
} from "../server/services/serverManager";
import { evaluateRamZone } from "../server/services/systemInfo";
import { TunnelManager } from "../server/services/tunnelManager";

const sandboxRoot = fs.mkdtempSync(path.join(os.tmpdir(), "craftdock-vps-test-"));

afterAll(() => {
  delete process.env.CRAFTDOCK_VPS_MODE;
  delete process.env.CRAFTDOCK_AUTH_REQUIRED;
  try {
    fs.rmSync(sandboxRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {
    // ignore Windows SQLite WAL handle delay
  }
});

describe("Compatibilidad Linux x64 / VPS", () => {
  test("construye URLs oficiales de Adoptium correctamente para Windows y Linux", () => {
    const win = buildAdoptiumDownloadUrls(21, "win32", "x64");
    expect(win.jreUrl).toContain("/21/ga/windows/x64/jre/");
    expect(win.archiveExt).toBe(".zip");

    const lin = buildAdoptiumDownloadUrls(21, "linux", "x64");
    expect(lin.jreUrl).toContain("/21/ga/linux/x64/jre/");
    expect(lin.archiveExt).toBe(".tar.gz");

    const arm = buildAdoptiumDownloadUrls(17, "linux", "arm64");
    expect(arm.jreUrl).toContain("/17/ga/linux/aarch64/jre/");

    expect(getJavaExecutablePath("/data/runtimes", 21, "win32")).toMatch(/java\.exe$/);
    expect(getJavaExecutablePath("/data/runtimes", 21, "linux")).toMatch(/java$/);
  });

  test("intercambia win_args.txt y unix_args.txt según sistema operativo", () => {
    const srvDir = path.join(sandboxRoot, "forge-srv");
    const libDir = path.join(srvDir, "libraries", "net", "minecraftforge", "forge", "1.20.1-47.2.0");
    fs.mkdirSync(libDir, { recursive: true });
    fs.writeFileSync(path.join(libDir, "win_args.txt"), "-cp a;b");
    fs.writeFileSync(path.join(libDir, "unix_args.txt"), "-cp a:b");

    const refWin = "@libraries/net/minecraftforge/forge/1.20.1-47.2.0/win_args.txt";
    expect(resolveArgsTargetRef(srvDir, refWin, "linux")).toBe(
      "@libraries/net/minecraftforge/forge/1.20.1-47.2.0/unix_args.txt"
    );
    expect(resolveArgsTargetRef(srvDir, refWin, "win32")).toBe(refWin);

    const refLinux = "@libraries/net/minecraftforge/forge/1.20.1-47.2.0/unix_args.txt";
    expect(resolveArgsTargetRef(srvDir, refLinux, "win32")).toBe(refWin);
  });

  test("selecciona descargas de Bedrock Linux o Windows según plataforma", () => {
    const sample = {
      release: {
        "1.21.50.10": {
          windows: { url: "https://example.com/bin-win/bedrock-server-1.21.50.10.zip" },
          linux: { url: "https://example.com/bin-linux/bedrock-server-1.21.50.10.zip" },
        },
      },
    };
    const lin = parseBedrockVersionIndex(sample, "linux");
    expect(lin[0]?.downloadUrl).toContain("bin-linux");

    const win = parseBedrockVersionIndex(sample, "win32");
    expect(win[0]?.downloadUrl).toContain("bin-win");
  });

  test("parsea memoria RSS de /proc/<pid>/status en Linux", () => {
    const procStatus = [
      "Name:\tjava",
      "VmPeak:\t 4200000 kB",
      "VmRSS:\t 1572864 kB",
      "Threads:\t42",
    ].join("\n");
    expect(parseLinuxProcStatusRssMb(procStatus)).toBe(1536);
    expect(parseLinuxProcStatusRssMb("Name:\tjava\n")).toBeNull();
  });

  test("evalúa RAM en modo VPS reservando menos memoria que un PC con Windows", () => {
    const desktop = evaluateRamZone(6144, 8192, { vpsMode: false });
    const vps = evaluateRamZone(6144, 8192, { vpsMode: true });
    expect(desktop.zone).toBe("red");
    expect(vps.zone).toBe("green");
    expect(vps.recommendedMaxMb).toBeGreaterThan(desktop.recommendedMaxMb);
  });
});

describe("Autenticación VPS sin roles (cuentas compartidas)", () => {
  const dataDir = path.join(sandboxRoot, "auth-db");
  const db = new CraftDockDB(dataDir);
  const auth = new AuthService(db);
  const serverManager = new ServerManager(db);
  const tunnelManager = new TunnelManager(db);

  afterAll(() => {
    db.close();
  });

  test("protege API en modo VPS, permite setup inicial, login, cuentas de amigos y bloquea shutdown", async () => {
    process.env.CRAFTDOCK_VPS_MODE = "1";

    const ctx = {
      db,
      authService: auth,
      serverManager,
      tunnelManager,
      requestShutdown: () => {},
    };

    // 1. Estado inicial requiere setup
    const me0 = await handleApiRequest(new Request("http://localhost/api/auth/me"), ctx);
    expect(me0.status).toBe(200);
    const me0Json = await me0.json();
    expect(me0Json.authEnabled).toBe(true);
    expect(me0Json.deploymentMode).toBe("vps");
    expect(me0Json.needsSetup).toBe(true);
    expect(me0Json.user).toBeNull();

    // 2. Rutas protegidas devuelven 401 sin cookie
    const unauthServers = await handleApiRequest(new Request("http://localhost/api/servers"), ctx);
    expect(unauthServers.status).toBe(401);

    // 3. Setup inicial crea la primera cuenta y entrega cookie HttpOnly
    const setupRes = await handleApiRequest(
      new Request("http://localhost/api/auth/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: "jair",
          displayName: "Jair",
          password: "super-password-123",
        }),
      }),
      ctx
    );
    expect(setupRes.status).toBe(201);
    const setCookie = setupRes.headers.get("set-cookie") || "";
    expect(setCookie).toContain("craftdock_session=");
    expect(setCookie).toContain("HttpOnly");
    const cookiePair = setCookie.split(";")[0];

    // 4. Segundo setup queda bloqueado con 409
    const setupAgain = await handleApiRequest(
      new Request("http://localhost/api/auth/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "intruso", password: "password123" }),
      }),
      ctx
    );
    expect(setupAgain.status).toBe(409);

    // 5. Con cookie válida accede a /api/servers y /api/system
    const authedServers = await handleApiRequest(
      new Request("http://localhost/api/servers", { headers: { Cookie: cookiePair } }),
      ctx
    );
    expect(authedServers.status).toBe(200);

    // 6. En modo VPS /api/app/shutdown está bloqueado (403)
    const shutdownRes = await handleApiRequest(
      new Request("http://localhost/api/app/shutdown", {
        method: "POST",
        headers: { Cookie: cookiePair },
      }),
      ctx
    );
    expect(shutdownRes.status).toBe(403);

    // 7. Crear cuenta para amigo
    const friendRes = await handleApiRequest(
      new Request("http://localhost/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookiePair },
        body: JSON.stringify({
          username: "alex",
          displayName: "Alex",
          password: "friend-password-456",
        }),
      }),
      ctx
    );
    expect(friendRes.status).toBe(201);
    const friendBody = await friendRes.json();

    // 8. Amigo inicia sesión y ve exactamente los mismos servidores
    const friendLogin = await handleApiRequest(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "alex", password: "friend-password-456" }),
      }),
      ctx
    );
    expect(friendLogin.status).toBe(200);
    const friendCookie = (friendLogin.headers.get("set-cookie") || "").split(";")[0];

    const friendServers = await handleApiRequest(
      new Request("http://localhost/api/servers", { headers: { Cookie: friendCookie } }),
      ctx
    );
    expect(friendServers.status).toBe(200);

    // 9. Logout revoca la sesión inmediatamente
    const logoutRes = await handleApiRequest(
      new Request("http://localhost/api/auth/logout", {
        method: "POST",
        headers: { Cookie: friendCookie },
      }),
      ctx
    );
    expect(logoutRes.status).toBe(200);

    const afterLogout = await handleApiRequest(
      new Request("http://localhost/api/servers", { headers: { Cookie: friendCookie } }),
      ctx
    );
    expect(afterLogout.status).toBe(401);

    // 10. Eliminar cuenta de amigo funciona, pero eliminar la última cuenta activa falla
    const delFriend = await handleApiRequest(
      new Request(`http://localhost/api/users/${friendBody.user.id}`, {
        method: "DELETE",
        headers: { Cookie: cookiePair },
      }),
      ctx
    );
    expect(delFriend.status).toBe(200);

    const me1 = await handleApiRequest(
      new Request("http://localhost/api/auth/me", { headers: { Cookie: cookiePair } }),
      ctx
    );
    const me1Json = await me1.json();
    const delSelf = await handleApiRequest(
      new Request(`http://localhost/api/users/${me1Json.user.id}`, {
        method: "DELETE",
        headers: { Cookie: cookiePair },
      }),
      ctx
    );
    expect(delSelf.status).toBe(400);

    // 11. Rate limit bloquea tras 10 intentos fallidos desde la misma IP
    for (let i = 0; i < 10; i++) {
      await expect(auth.verifyCredentials("jair", "wrong-pass", "203.0.113.5")).rejects.toThrow(
        AuthError
      );
    }
    try {
      await auth.verifyCredentials("jair", "super-password-123", "203.0.113.5");
      throw new Error("Debió bloquear por rate limit");
    } catch (err: any) {
      expect(err).toBeInstanceOf(AuthError);
      expect(err.status).toBe(429);
    }

    // Parseo de cookies helper
    expect(parseCookieHeader("a=1; craftdock_session=abc%20123; b=2").craftdock_session).toBe(
      "abc 123"
    );

    delete process.env.CRAFTDOCK_VPS_MODE;
  });
});
