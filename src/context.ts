import { WebSocket } from "ws";

import { mcpConfig } from "@/config";
import { staleClientRoutingMessage } from "@/diagnostics";
import { sendSocketMessage } from "@/messaging";

const noConnectionMessage = `No connection to browser extension. Browser MCP should auto-launch the dedicated Chrome profile and connect a tab on server startup. If this keeps failing, run the Browser MCP smoke test or relaunch the dedicated profile, then retry. ${staleClientRoutingMessage}`;
const connectionTimeoutMs = 10_000;

type Options = {
  recoverBrowserConnection?: () => Promise<void>;
};

export class Context {
  private _ws: WebSocket | undefined;
  private readonly recoverBrowserConnection?: () => Promise<void>;
  private waiters: Array<{
    resolve: (ws: WebSocket) => void;
    reject: (error: Error) => void;
    timeout: NodeJS.Timeout;
  }> = [];

  constructor(options: Options = {}) {
    this.recoverBrowserConnection = options.recoverBrowserConnection;
  }

  get ws(): WebSocket {
    if (!this.isConnected(this._ws)) {
      throw new Error(noConnectionMessage);
    }
    return this._ws;
  }

  set ws(ws: WebSocket) {
    this._ws = ws;
    ws.once("close", () => {
      if (this._ws === ws) {
        this._ws = undefined;
      }
    });

    const waiters = this.waiters;
    this.waiters = [];
    for (const waiter of waiters) {
      clearTimeout(waiter.timeout);
      waiter.resolve(ws);
    }
  }

  hasWs(): boolean {
    return this.isConnected(this._ws);
  }

  async sendSocketMessage<T = unknown>(
    type: string,
    payload?: unknown,
    options: { timeoutMs?: number } = { timeoutMs: 30000 },
  ) {
    await this.ensureConnected();

    try {
      return await sendSocketMessage<T>(this.ws, type, payload, options);
    } catch (e) {
      if (e instanceof Error && e.message === mcpConfig.errors.noConnectedTab) {
        throw new Error(noConnectionMessage);
      }
      throw e;
    }
  }

  private isConnected(ws: WebSocket | undefined): ws is WebSocket {
    return ws?.readyState === WebSocket.OPEN;
  }

  private async ensureConnected(): Promise<void> {
    if (this.isConnected(this._ws)) {
      return;
    }

    if (this.recoverBrowserConnection) {
      await this.recoverBrowserConnection();
    }

    if (this.isConnected(this._ws)) {
      return;
    }

    await this.waitForConnection();
  }

  private async waitForConnection(): Promise<WebSocket> {
    return await new Promise<WebSocket>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.waiters = this.waiters.filter(
          (waiter) => waiter.timeout !== timeout,
        );
        reject(new Error(noConnectionMessage));
      }, connectionTimeoutMs);

      this.waiters.push({ resolve, reject, timeout });
    });
  }

  async close() {
    if (!this._ws) {
      return;
    }
    const ws = this._ws;
    this._ws = undefined;
    await ws.close();
  }
}
