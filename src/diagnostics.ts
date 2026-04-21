import { mcpConfig } from "@/config";

export const staleClientRoutingMessage = `If your MCP client shows this tool in its available tools but calls still fail, it may be using stale client routing: the client has cached an old server/tool list or is dispatching to a closed connection. Restart the MCP client, make sure only one Browser MCP server is listening on port ${mcpConfig.defaultWsPort}, then reconnect.`;
