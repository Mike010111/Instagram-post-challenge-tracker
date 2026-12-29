import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

async function startTestServer(port) {
  const proc = spawn(process.execPath, [path.join(REPO_ROOT, "server.js")], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      ADMIN_SECRET_NAME: "test-secret",
      APIFY_API_TOKEN: "test-token",
      UPSTASH_REDIS_REST_URL: "https://example.invalid",
      UPSTASH_REDIS_REST_TOKEN: "test-redis",
      INSTAGRAM_USERNAME: "romejkomart",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Server startup timed out")), 5000);
    let stderr = "";
    proc.stdout.on("data", (chunk) => {
      if (chunk.toString().includes("Server running on port")) {
        clearTimeout(timer);
        resolve();
      }
    });
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early (${code}): ${stderr}`));
    });
  });

  return proc;
}

test("serves / with locked Wrapped banner, /wrapped directly as programmer backdoor, and /404 for unknown routes", async () => {
  const port = 34567;
  const server = await startTestServer(port);
  try {
    const rootRes = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(rootRes.status, 200);
    const rootHtml = await rootRes.text();
    assert.ok(rootHtml.includes('id="wrapped-banner"'), "Root page must render wrapped banner");
    assert.ok(rootHtml.includes('is-locked'), "Root banner must start locked until 300/300");
    assert.ok(!rootHtml.includes('href="/wrapped"'), "Locked root HTML must not expose direct /wrapped link");

    const wrappedRes = await fetch(`http://127.0.0.1:${port}/wrapped`);
    assert.equal(wrappedRes.status, 200);
    assert.ok(
      (wrappedRes.headers.get("content-type") || "").includes("text/html"),
      "/wrapped backdoor must return text/html directly"
    );

    const missingRes = await fetch(`http://127.0.0.1:${port}/nonexistent-route-xyz`);
    assert.equal(missingRes.status, 404);
  } finally {
    server.kill("SIGTERM");
  }
});
