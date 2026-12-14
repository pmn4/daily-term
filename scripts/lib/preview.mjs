/** Shared `astro preview` lifecycle for Playwright gates (used by demo-gate). */
import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";

export function assertPortFree(host, port) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", (err) => {
      if (/** @type {NodeJS.ErrnoException} */ (err).code === "EADDRINUSE") {
        reject(new Error(`Port ${port} on ${host} is already in use — stop the other preview first`));
        return;
      }
      reject(err);
    });
    probe.listen(port, host, () => probe.close(() => resolve()));
  });
}

export function startPreview(root, host, port) {
  const astroJs = path.join(root, "node_modules", "astro", "astro.js");
  const child = spawn(
    process.execPath,
    [astroJs, "preview", "--host", host, "--port", String(port), "--base", "/daily-term/"],
    { cwd: root, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, FORCE_COLOR: "0", CI: "1" } }
  );
  const tail = [];
  const push = (chunk) => {
    tail.push(String(chunk));
    if (tail.length > 40) tail.shift();
  };
  child.stdout?.on("data", push);
  child.stderr?.on("data", push);
  child.__logTail = tail;
  return child;
}

export async function waitForPreview(url, proc, timeoutMs) {
  const base = url.replace(/\/$/, "");
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(base + "/", { signal: AbortSignal.timeout(3000) });
      if (res.ok || res.status === 304) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Preview did not become ready: ${url}\n${proc?.__logTail?.join("").slice(-1200) ?? ""}`);
}
