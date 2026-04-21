import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const defaultAutoLaunch = "1";

function repoRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "..");
}

function isDisabled(value: string | undefined): boolean {
  return value === "0" || value === "false" || value === "no";
}

export async function ensureBrowserReady(): Promise<void> {
  const autoLaunch = process.env.BROWSER_MCP_AUTO_LAUNCH ?? defaultAutoLaunch;
  if (isDisabled(autoLaunch)) {
    return;
  }

  const root = process.env.BROWSER_MCP_ROOT ?? repoRoot();
  const script = resolve(root, "scripts/launch-browser-mcp-chrome.sh");

  await new Promise<void>((resolvePromise, rejectPromise) => {
    const child = spawn(script, {
      cwd: root,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", rejectPromise);
    child.on("close", (code) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      rejectPromise(
        new Error(
          `Browser MCP Chrome launcher exited with code ${code}: ${stderr.trim()}`,
        ),
      );
    });
  });
}
