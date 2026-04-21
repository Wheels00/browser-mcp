import { zodToJsonSchema } from "zod-to-json-schema";

import { mcpConfig } from "@/config";
import { GetConsoleLogsTool, HealthTool, ScreenshotTool } from "@/tool-schemas";

import { Tool } from "./tool";

export const getConsoleLogs: Tool = {
  schema: {
    name: GetConsoleLogsTool.shape.name.value,
    description: GetConsoleLogsTool.shape.description.value,
    inputSchema: zodToJsonSchema(GetConsoleLogsTool.shape.arguments),
  },
  handle: async (context, _params) => {
    const consoleLogs = await context.sendSocketMessage<unknown[]>(
      "browser_get_console_logs",
      {},
    );
    const text: string = consoleLogs
      .map((log) => JSON.stringify(log))
      .join("\n");
    return {
      content: [{ type: "text", text }],
    };
  },
};

export const screenshot: Tool = {
  schema: {
    name: ScreenshotTool.shape.name.value,
    description: ScreenshotTool.shape.description.value,
    inputSchema: zodToJsonSchema(ScreenshotTool.shape.arguments),
  },
  handle: async (context, _params) => {
    const screenshot = await context.sendSocketMessage<string>(
      "browser_screenshot",
      {},
    );
    return {
      content: [
        {
          type: "image",
          data: screenshot,
          mimeType: "image/png",
        },
      ],
    };
  },
};

async function readChromeHealth() {
  const cdpBase = process.env.BROWSER_MCP_CDP_BASE ?? "http://127.0.0.1:9223";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1000);
  try {
    const response = await fetch(`${cdpBase}/json/version`, {
      signal: controller.signal,
    });
    if (!response.ok) {
      return {
        reachable: false,
        cdpBase,
        status: response.status,
      };
    }

    const details = (await response.json()) as {
      Browser?: string;
      "Protocol-Version"?: string;
      webSocketDebuggerUrl?: string;
    };

    return {
      reachable: true,
      cdpBase,
      browser: details.Browser ?? null,
      protocolVersion: details["Protocol-Version"] ?? null,
      hasDebuggerWebSocket: Boolean(details.webSocketDebuggerUrl),
    };
  } catch (error) {
    return {
      reachable: false,
      cdpBase,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timeout);
  }
}

export const health: Tool = {
  schema: {
    name: HealthTool.shape.name.value,
    description: HealthTool.shape.description.value,
    inputSchema: zodToJsonSchema(HealthTool.shape.arguments),
  },
  handle: async (context, _params) => {
    const health = {
      server: {
        pid: process.pid,
        uptimeSeconds: Math.round(process.uptime()),
        wsPort: mcpConfig.defaultWsPort,
        extensionConnected: context.hasWs(),
      },
      chrome: await readChromeHealth(),
      diagnostics: {
        logFile:
          process.env.BROWSER_MCP_LOG_FILE ??
          `${process.env.BROWSER_MCP_ROOT ?? process.cwd()}/.chrome-mcp/codex-mcp.log`,
      },
    };

    return {
      content: [{ type: "text", text: JSON.stringify(health, null, 2) }],
    };
  },
};
