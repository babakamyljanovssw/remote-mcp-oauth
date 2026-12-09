import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const publicUrl = new URL(process.env.PUBLIC_URL ?? `http://localhost:${port}`);

const { app, mcpUrl } = createApp({ publicUrl });

const server = app.listen(port, host, () => {
  console.log(`Hacker News MCP server listening on ${host}:${port}`);
  console.log(`MCP endpoint: ${mcpUrl.href}`);
  console.log(`Add it to Claude Code: claude mcp add --transport http hacker-news ${mcpUrl.href}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
