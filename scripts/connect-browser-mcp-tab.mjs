#!/usr/bin/env node

const cdpBase = process.env.BROWSER_MCP_CDP_BASE ?? "http://127.0.0.1:9223";
const extensionId =
  process.env.BROWSER_MCP_EXTENSION_ID ?? "bjfgambnhccakkhmkepdoekmckoijdlc";
const connectUrl = process.env.BROWSER_MCP_CONNECT_URL ?? "https://example.com/";

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} returned ${response.status}`);
  }
  return response.json();
}

async function openExtensionPage() {
  const url = `chrome-extension://${extensionId}/popup.html`;
  const response = await fetch(`${cdpBase}/json/new?${encodeURIComponent(url)}`, {
    method: "PUT",
  });
  if (!response.ok) {
    throw new Error(`Unable to open extension page: ${response.status}`);
  }
  return response.json();
}

async function waitForTargets() {
  const deadline = Date.now() + 15000;
  let lastError;
  let openedExtensionTargetId = null;
  while (Date.now() < deadline) {
    try {
      const targets = await fetchJson(`${cdpBase}/json/list`);
      const extensionTarget = targets.find(
        (target) =>
          (target.type === "service_worker" || target.type === "page") &&
          target.url.startsWith(`chrome-extension://${extensionId}/`),
      );
      if (extensionTarget?.webSocketDebuggerUrl) {
        return {
          wsUrl: extensionTarget.webSocketDebuggerUrl,
          openedExtensionTargetId,
        };
      }
      if (!openedExtensionTargetId) {
        const target = await openExtensionPage();
        openedExtensionTargetId = target.id;
      }
    } catch (error) {
      lastError = error;
    }
    await sleep(500);
  }
  throw lastError ?? new Error("Timed out waiting for Browser MCP service worker");
}

function createCdpClient(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let nextId = 1;
  const pending = new Map();

  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.error) {
      entry.reject(new Error(message.error.message));
    } else {
      entry.resolve(message.result);
    }
  });

  return new Promise((resolve, reject) => {
    ws.addEventListener("open", () => {
      resolve({
        call(method, params = {}) {
          const id = nextId++;
          ws.send(JSON.stringify({ id, method, params }));
          return new Promise((resolveCall, rejectCall) => {
            pending.set(id, { resolve: resolveCall, reject: rejectCall });
          });
        },
        close() {
          ws.close();
        },
      });
    });
    ws.addEventListener("error", reject);
  });
}

const expression = `
  (async () => {
    const tabs = await chrome.tabs.query({ currentWindow: true });
    const tab =
      tabs.find((candidate) =>
        candidate.active &&
        candidate.id &&
        !candidate.url?.startsWith("chrome-extension://")
      ) ??
      tabs.find((candidate) =>
        candidate.id &&
        !candidate.url?.startsWith("chrome-extension://")
      );
    if (!tab?.id) throw new Error("No tab available for Browser MCP");

    await chrome.tabs.update(tab.id, { active: true, url: ${JSON.stringify(connectUrl)} });
    await chrome.storage.local.set({ selectedTabId: tab.id });
    return { selectedTabId: tab.id };
  })()
`;

async function closeTarget(targetId) {
  if (!targetId) return;
  await fetch(`${cdpBase}/json/close/${targetId}`).catch(() => {});
}

const { wsUrl, openedExtensionTargetId } = await waitForTargets();
const cdp = await createCdpClient(wsUrl);
try {
  const result = await cdp.call("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text);
  }
  console.log(`Browser MCP selected tab ${result.result.value.selectedTabId}`);
} finally {
  cdp.close();
  await closeTarget(openedExtensionTargetId);
}
