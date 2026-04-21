#!/usr/bin/env node

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { WebSocket } from "ws";

const execFileAsync = promisify(execFile);
const cdpBase = process.env.BROWSER_MCP_CDP_BASE ?? "http://127.0.0.1:9223";
const mcpWsUrl = process.env.BROWSER_MCP_WS_URL ?? "ws://127.0.0.1:9009";
const targetUrl = process.env.BROWSER_MCP_SMOKE_URL ?? "https://example.org/";
const clickTargetUrl =
  process.env.BROWSER_MCP_SMOKE_CLICK_URL ??
  "https://www.iana.org/help/example-domains";
const shouldTestRecovery = process.env.BROWSER_MCP_SMOKE_RECOVERY !== "0";
const serverCommand =
  process.env.BROWSER_MCP_SMOKE_SERVER_COMMAND ??
  "./scripts/run-codex-browser-mcp.sh";

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
}

async function waitForPageUrl(expectedUrl) {
  const deadline = Date.now() + 15000;
  let lastUrl = "";
  while (Date.now() < deadline) {
    const targets = await fetchJson(`${cdpBase}/json/list`);
    const page = targets.find((target) => target.type === "page");
    lastUrl = page?.url ?? "";
    if (lastUrl === expectedUrl) return page;
    await sleep(500);
  }
  throw new Error(`Timed out waiting for ${expectedUrl}; last URL was ${lastUrl}`);
}

async function waitForPageUrlPrefix(expectedUrlPrefix) {
  const deadline = Date.now() + 15000;
  let lastUrl = "";
  while (Date.now() < deadline) {
    const targets = await fetchJson(`${cdpBase}/json/list`);
    const page = targets.find((target) => target.type === "page");
    lastUrl = page?.url ?? "";
    if (lastUrl.startsWith(expectedUrlPrefix)) return page;
    await sleep(500);
  }
  throw new Error(
    `Timed out waiting for URL prefix ${expectedUrlPrefix}; last URL was ${lastUrl}`,
  );
}

function toolErrorText(result) {
  if (!result?.isError) return null;
  const textParts =
    result.content
      ?.filter((item) => item.type === "text")
      .map((item) => item.text) ?? [];
  return textParts.join("\n") || "Tool returned an error";
}

async function callToolUntilConnected(
  client,
  params,
  { deadlineMs = 70000, timeoutMs = 60000 } = {},
) {
  const deadline = Date.now() + deadlineMs;
  let lastError = "";
  while (Date.now() < deadline) {
    const result = await client.callTool(params, undefined, { timeout: timeoutMs });
    const errorText = toolErrorText(result);
    if (!errorText) return result;
    lastError = errorText;
    if (!/No connection|No connected|disconnected|No tab is connected/i.test(errorText)) {
      throw new Error(errorText);
    }
    await sleep(1000);
  }
  throw new Error(`Timed out waiting for Browser MCP extension connection: ${lastError}`);
}

async function connectMockExtension() {
  return await new Promise((resolve, reject) => {
    const ws = new WebSocket(mcpWsUrl);
    const timeout = setTimeout(() => {
      ws.close();
      reject(new Error(`Timed out connecting mock extension to ${mcpWsUrl}`));
    }, 5000);

    ws.once("open", () => {
      clearTimeout(timeout);
      resolve(ws);
    });
    ws.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

async function assertToolsStillAvailable(client, requiredTools) {
  const tools = await client.listTools();
  const toolNames = tools.tools.map((tool) => tool.name);
  for (const requiredTool of requiredTools) {
    if (!toolNames.includes(requiredTool)) {
      throw new Error(`Missing expected tool after disconnect: ${requiredTool}`);
    }
  }
}

async function assertMcpTransportSurvivesInFlightBrowserDisconnect(
  client,
  requiredTools,
) {
  const mockWs = await connectMockExtension();
  let sawToolRequest = false;

  mockWs.on("message", () => {
    sawToolRequest = true;
    mockWs.terminate();
  });

  await sleep(100);

  let result;
  try {
    result = await client.callTool(
      {
        name: "browser_snapshot",
        arguments: {},
      },
      undefined,
      { timeout: 20000 },
    );
  } catch (error) {
    throw new Error(
      `MCP transport closed instead of returning a structured tool error: ${error}`,
    );
  }

  if (!sawToolRequest) {
    throw new Error("Mock extension did not receive the in-flight tool request");
  }

  const errorText = toolErrorText(result);
  if (!errorText) {
    throw new Error("Expected structured tool error after mock extension closed");
  }
  if (!/Browser session disconnected|No connected browser session/i.test(errorText)) {
    throw new Error(`Unexpected structured tool error: ${errorText}`);
  }

  await assertToolsStillAvailable(client, requiredTools);
}

function textContent(result) {
  return (
    result.content
      ?.filter((item) => item.type === "text")
      .map((item) => item.text)
      .join("\n") ?? ""
  );
}

function findLearnMoreRef(snapshotText) {
  const match =
    snapshotText.match(/-\s+link\s+"Learn more"\s+\[ref=([^\]]+)\]/) ??
    snapshotText.match(/-\s+link\s+"More information\.\.\."\s+\[ref=([^\]]+)\]/) ??
    snapshotText.match(/-\s+link\s+"More information[^"]*"\s+\[ref=([^\]]+)\]/) ??
    snapshotText.match(/-\s+\[ref=([^\]]+)\][^\n]*(Learn more|More information)/i) ??
    snapshotText.match(/(Learn more|More information)[^\n]*\[ref=([^\]]+)\]/i);
  if (match?.[1] && !/Learn more|More information/i.test(match[1])) {
    return match[1];
  }
  return match?.[2];
}

const transport = new StdioClientTransport({
  command: serverCommand,
  args: [],
  cwd: process.cwd(),
  stderr: "pipe",
});

const stderrChunks = [];
transport.stderr?.on("data", (chunk) => {
  stderrChunks.push(chunk.toString());
});

const client = new Client({ name: "browser-mcp-smoke", version: "0.0.1" });

try {
  await client.connect(transport);

  const tools = await client.listTools();
  const toolNames = tools.tools.map((tool) => tool.name);
  const requiredTools = [
    "browser_navigate",
    "browser_snapshot",
    "browser_click",
    "browser_health",
  ];
  for (const requiredTool of requiredTools) {
    if (!toolNames.includes(requiredTool)) {
      throw new Error(`Missing expected tool: ${requiredTool}`);
    }
  }

  await callToolUntilConnected(client, {
    name: "browser_navigate",
    arguments: { url: targetUrl },
  });

  await waitForPageUrl(targetUrl);

  const snapshot = await callToolUntilConnected(client, {
    name: "browser_snapshot",
    arguments: {},
  });
  const ref = findLearnMoreRef(textContent(snapshot));
  if (!ref) {
    throw new Error(
      `Unable to find the Learn more link ref in snapshot:\n${textContent(snapshot)}`,
    );
  }

  await callToolUntilConnected(client, {
    name: "browser_click",
    arguments: {
      element: "Learn more link",
      ref,
    },
  });

  await waitForPageUrlPrefix(clickTargetUrl);

  await assertMcpTransportSurvivesInFlightBrowserDisconnect(
    client,
    requiredTools,
  );

  await callToolUntilConnected(client, {
    name: "browser_navigate",
    arguments: { url: targetUrl },
  });

  await waitForPageUrl(targetUrl);

  if (shouldTestRecovery) {
    await execFileAsync("./scripts/quit-browser-mcp-chrome.sh", {
      cwd: process.cwd(),
    });

    await callToolUntilConnected(client, {
      name: "browser_navigate",
      arguments: { url: targetUrl },
    });

    await waitForPageUrl(targetUrl);
  }

  console.log(
    `MCP smoke passed: browser_navigate reached ${targetUrl}; browser_click reached ${clickTargetUrl}; transportSurvival=true; recovery=${shouldTestRecovery}`,
  );
} catch (error) {
  if (stderrChunks.length) {
    console.error(stderrChunks.join(""));
  }
  throw error;
} finally {
  await client.close();
}
