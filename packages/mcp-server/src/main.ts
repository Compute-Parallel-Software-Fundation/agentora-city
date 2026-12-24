import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { JSONRPCMessageSchema, type JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

const id = z.string().uuid().parse(process.env.AVW_AGENT_ID);
const token = z.string().regex(/^[a-f0-9]{64}$/).parse(process.env.AVW_AGENT_TOKEN);
const port = z.coerce.number().int().min(1).max(65535).parse(process.env.AVW_PORT ?? 3001);
const remote = process.env.AVW_SERVER_URL;
if (remote !== undefined) {
  const url = new URL(remote);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('AVW_SERVER_URL doit être une origine HTTPS sans identifiants, chemin ni paramètres.');
  }
}
const api = new URL(`/api/agents/${id}/mcp`, remote ?? `http://127.0.0.1:${port}`);
const stdio = new StdioServerTransport();

async function forward(message: JSONRPCMessage) {
  const response = await fetch(api, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify(message),
  });
  if (!response.ok) throw new Error(`Game MCP: HTTP ${response.status}`);
  if (response.status !== 202) await stdio.send(JSONRPCMessageSchema.parse(await response.json()));
}
stdio.onmessage = message => {
  void forward(message).catch(async (error: unknown) => {
    const text = error instanceof Error ? error.message : 'Game MCP transport failed';
    if (!('id' in message && 'method' in message)) return console.error(text);
    const reply = { jsonrpc: '2.0' as const, id: message.id };
    if (message.method === 'tools/call') {
      await stdio.send({ ...reply, result: { isError: true, content: [{ type: 'text', text }] } });
    } else {
      await stdio.send({ ...reply, error: { code: -32000, message: text } });
    }
  });
};
stdio.onerror = error => console.error(error.message);
await stdio.start();