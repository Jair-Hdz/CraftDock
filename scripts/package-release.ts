import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { downloadFile, fetchJson } from "../server/utils/http";
import { createZipArchive } from "../server/utils/zip";

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, "dist");
const EXE_PATH = path.join(DIST_DIR, "CraftUServer.exe");
const PLAYIT_MSI_PATH = path.join(DIST_DIR, "playit-windows-x86_64-signed.msi");
const PLAYIT_RELEASES_API =
  "https://api.github.com/repos/playit-cloud/playit-agent/releases/latest";

const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf-8"));
const VERSION = PKG.version || "1.0.0";
const ZIP_NAME = `CraftUServer-v${VERSION}-Windows-x64.zip`;
const ZIP_PATH = path.join(DIST_DIR, ZIP_NAME);

if (!fs.existsSync(EXE_PATH)) {
  console.log("[package] CraftUServer.exe no existe aún; compilando primero...");
  const buildProc = Bun.spawn(["bun", "scripts/build-exe.ts"], {
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await buildProc.exited;
  if (code !== 0) {
    throw new Error(`Fallo compilando CraftUServer.exe (código ${code}).`);
  }
}

// Download official signed playit.gg Windows installer (.msi) with GUI launcher + service
if (!fs.existsSync(PLAYIT_MSI_PATH)) {
  console.log("[package] Descargando instalador oficial firmado de playit.gg (.msi)...");
  const release = await fetchJson<{
    tag_name?: string;
    assets: Array<{ name: string; browser_download_url: string }>;
  }>(PLAYIT_RELEASES_API);

  const msiAsset =
    release.assets?.find((a) => a.name.toLowerCase() === "playit-windows-x86_64-signed.msi") ||
    release.assets?.find(
      (a) =>
        a.name.toLowerCase().includes("windows") &&
        a.name.toLowerCase().includes("x86_64") &&
        a.name.toLowerCase().endsWith(".msi")
    );

  if (!msiAsset?.browser_download_url) {
    throw new Error(
      "No se encontró playit-windows-x86_64-signed.msi en GitHub Releases de playit-agent."
    );
  }

  await downloadFile({
    url: msiAsset.browser_download_url,
    destPath: PLAYIT_MSI_PATH,
  });
  console.log(
    `[package] playit.gg MSI descargado (${release.tag_name || "latest"}): ${msiAsset.name}`
  );
}

console.log("[package] Calculando SHA-256 de CraftUServer.exe e Instalar-playit.gg.msi...");
const exeSha256 = crypto
  .createHash("sha256")
  .update(fs.readFileSync(EXE_PATH))
  .digest("hex");
const playitSha256 = crypto
  .createHash("sha256")
  .update(fs.readFileSync(PLAYIT_MSI_PATH))
  .digest("hex");

const leemeTxt = [
  "====================================================================",
  `  CRAFTUSERVER v${VERSION} — Gestor Local de Servidores Minecraft (Windows)`,
  "====================================================================",
  "",
  "¡Gracias por usar CraftUServer!",
  "Con esta app puedes crear, editar y compartir servidores de Minecraft",
  "Java (Vanilla, Paper, Fabric, NeoForge, Forge, .jar propios), Bedrock",
  "oficial y Crossplay (Java + Bedrock juntos) directo desde tu PC.",
  "",
  "--------------------------------------------------------------------",
  "1. COMO EMPEZAR (3 PASOS)",
  "--------------------------------------------------------------------",
  "1) Extrae TODOS los archivos de este ZIP en una carpeta (por ejemplo,",
  "   en tu Escritorio o Documentos; no lo ejecutes dentro del ZIP).",
  "2) Haz doble clic en CraftUServer.exe.",
  "3) Se abrirá automáticamente tu navegador en http://127.0.0.1:3847",
  "",
  "NO necesitas instalar Java, Node.js, Bun ni Docker por tu cuenta.",
  "CraftUServer descarga automáticamente la versión exacta de Java que",
  "necesita cada servidor (Java 8, 17, 21 o 25) desde Eclipse Adoptium.",
  "",
  "--------------------------------------------------------------------",
  "2. CONEXION REMOTA GRATIS CON PLAYIT.GG (INCLUIDO EN ESTA CARPETA)",
  "--------------------------------------------------------------------",
  "Esta carpeta incluye el instalador oficial firmado de playit.gg:",
  "   -> Instalar-playit.gg.msi  (instala el servicio + Lanzador visual)",
  "",
  "Tus amigos NO necesitan instalar playit.gg ni CraftUServer, solo Minecraft.",
  "",
  "PASO A PASO PARA CONFIGURARLO 100% GRATIS ($0, SIN TARJETA):",
  "1) Instala playit.gg:",
  "   - Haz doble clic en 'Instalar-playit.gg.msi' (o usa el botón",
  "     'Instalar playit.gg' dentro de CraftUServer -> Conexión Remota).",
  "   - Sigue el asistente: Siguiente -> Instalar -> Finalizar.",
  "",
  "2) Vincula tu cuenta gratis:",
  "   - Abre el Lanzador de playit.gg (desde el Menú Inicio o con el",
  "     botón 'Abrir Lanzador playit.gg' en CraftUServer).",
  "   - Inicia sesión o crea una cuenta gratuita en playit.gg (NO pide",
  "     tarjeta de crédito; el plan Free $0 incluye hasta 4 puertos).",
  "",
  "3) Crea tu túnel de Minecraft GRATIS (evita las opciones de pago):",
  "   - Entra a https://playit.gg/account/tunnels y pulsa 'Add Tunnel'.",
  "   - En 'Region': deja 'Global Anycast (Free)'.",
  "     (NO elijas 'Regional', esa opción es Premium de pago).",
  "   - En 'Tunnel Type': elige 'Minecraft Java (TCP)' para Java o",
  "     'Minecraft Bedrock (UDP)' para Bedrock / Crossplay.",
  "     (NO elijas 'Generic TCP' ni 'Custom Domain', son de pago).",
  "   - Pulsa 'Add Tunnel' y copia la dirección que te asigna",
  "     (por ejemplo: algo.tun.ply.gg o algo.gl.joinmc.link).",
  "",
  "4) Haz coincidir el puerto local (MUY IMPORTANTE):",
  "   - Por defecto playit.gg envía al puerto local 25565 (Java) o",
  "     19132 (Bedrock).",
  "   - Si creaste varios servidores en CraftUServer, el segundo o tercero",
  "     tendrá puerto 25566, 25567, 25568, etc.",
  "   - En CraftUServer -> Conexión Remota tienes un botón en 1 clic:",
  "     'Usar puerto 25565' para igualarlo al instante (o puedes poner",
  "     el puerto exacto de tu servidor en playit.gg -> Local Port).",
  "   - Pega tu dirección de playit.gg en tu servidor y pulsa Guardar.",
  "",
  "5) Consejo para jugar con 0 lag:",
  "   - TÚ (en la misma PC donde corre el servidor) conéctate siempre",
  "     con 'localhost:<puerto>' (ejemplo: localhost:25565).",
  "   - TUS AMIGOS se conectan con la dirección de playit.gg.",
  "",
  "--------------------------------------------------------------------",
  "3. AVISOS NORMALES DE WINDOWS LA PRIMERA VEZ",
  "--------------------------------------------------------------------",
  "- SmartScreen ('Windows protegió su PC'):",
  "  Como CraftUServer es una app independiente sin firma comercial de pago,",
  "  Windows muestra este aviso la primera vez. Haz clic en:",
  "  'Más información' -> 'Ejecutar de todas formas'.",
  "",
  "- Firewall de Windows:",
  "  Al encender tu primer servidor de Minecraft, Windows preguntará si",
  "  permites acceso a la red. Elige 'Permitir acceso'.",
  "",
  "--------------------------------------------------------------------",
  "4. DONDE SE GUARDAN TUS MUNDOS Y COMO CERRAR SIN CORROMPERLOS",
  "--------------------------------------------------------------------",
  "- Tus servidores, mundos, .jar y respaldos se guardan en:",
  "  %LOCALAPPDATA%\\CraftDock",
  "- Para cerrar todo sin dañar mundos, ve a 'Ajustes y Sistema' y usa",
  "  el botón 'Cerrar CraftUServer Seguro' (envía save-all y stop antes de",
  "  salir).",
  "",
  "--------------------------------------------------------------------",
  "5. SEGURIDAD, PRIVACIDAD Y TRANSPARENCIA",
  "--------------------------------------------------------------------",
  "- Solo local: el panel web escucha únicamente en 127.0.0.1 (tu PC).",
  "  Nadie desde internet o tu Wi-Fi puede acceder a tu panel.",
  "- IP oculta: al usar playit.gg tu IP residencial no se expone y no",
  "  abres puertos en tu router.",
  "- Fuentes oficiales verificadas: Mojang (SHA-1), PaperMC v3 (SHA-256),",
  "  Fabric Meta, Forge Maven, NeoForge Maven, GeyserMC, Minecraft.net,",
  "  Modrinth (SHA-1), Eclipse Adoptium y GitHub Releases oficial de",
  "  playit-cloud/playit-agent (instalador firmado).",
  "",
  "--------------------------------------------------------------------",
  "6. REQUISITOS DEL SISTEMA",
  "--------------------------------------------------------------------",
  "- Windows 10 o Windows 11 (64 bits)",
  "- Conexión a internet para descargar motores, Java y usar playit.gg",
  "- Recomendado: 8 GB de RAM o más",
  "",
].join("\r\n");

const sha256Sums = [
  `# Verificación de integridad SHA-256 — CraftUServer v${VERSION}`,
  "# En PowerShell puedes comprobarlo con: Get-FileHash .\\CraftUServer.exe -Algorithm SHA256",
  `${exeSha256}  CraftUServer.exe`,
  `${playitSha256}  Instalar-playit.gg.msi`,
  "",
].join("\r\n");

const licenciaTxt = [
  `CraftUServer v${VERSION} — Aviso Legal y Licencias`,
  "================================================",
  "",
  "1. Aviso de no afiliación:",
  "   CraftUServer es una herramienta independiente y NO es un producto oficial",
  "   de Minecraft ni está aprobada ni asociada con Mojang AB o Microsoft.",
  "",
  "2. EULA de Minecraft:",
  "   Al crear y ejecutar servidores de Minecraft mediante CraftUServer,",
  "   el usuario acepta cumplir el Acuerdo de Licencia de Usuario Final",
  "   (EULA) de Mojang disponible en: https://aka.ms/MinecraftEULA",
  "",
  "3. Componentes incluidos / descargados de terceros:",
  "   - Instalar-playit.gg.msi corresponde al instalador oficial firmado",
  "     de playit-cloud/playit-agent (playit.gg).",
  "   - Los archivos de servidor (Vanilla, Paper, Fabric, Forge, NeoForge,",
  "     Geyser, Floodgate, Bedrock), runtimes de Java (Eclipse Temurin /",
  "     Adoptium) y mods/plugins/datapacks (Modrinth) son descargados",
  "     directamente desde sus proveedores oficiales y se rigen por las",
  "     licencias de sus respectivos autores.",
  "",
].join("\r\n");

console.log(`[package] Empaquetando ${ZIP_NAME}...`);
const zipBytes = await createZipArchive(
  ZIP_PATH,
  [
    {
      sourcePath: EXE_PATH,
      archiveName: "CraftUServer/CraftUServer.exe",
      isDirectory: false,
    },
    {
      sourcePath: PLAYIT_MSI_PATH,
      archiveName: "CraftUServer/Instalar-playit.gg.msi",
      isDirectory: false,
    },
  ],
  [
    { name: "CraftUServer/LEEME.txt", content: leemeTxt },
    { name: "CraftUServer/SHA256SUMS.txt", content: sha256Sums },
    { name: "CraftUServer/AVISO_LEGAL.txt", content: licenciaTxt },
  ]
);

console.log(
  `[package] ¡Paquete listo! ${ZIP_PATH} (${(zipBytes / (1024 * 1024)).toFixed(1)} MB)`
);
console.log(`[package] SHA-256 CraftUServer.exe: ${exeSha256}`);
console.log(`[package] SHA-256 Instalar-playit.gg.msi: ${playitSha256}`);
