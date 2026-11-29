export {};

async function run(cmd: string[]) {
  const proc = Bun.spawn(cmd, { stdout: "inherit", stderr: "inherit" });
  const code = await proc.exited;
  if (code !== 0) {
    throw new Error(`Comando fallo (${code}): ${cmd.join(" ")}`);
  }
}

await run(["bun", "scripts/prepare-tauri.ts"]);
await run(["bunx", "tauri", "build"]);
