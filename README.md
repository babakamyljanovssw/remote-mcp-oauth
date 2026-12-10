# Remote MCP server with OAuth 2.1

A remote [Model Context Protocol](https://modelcontextprotocol.io) server that lets Claude (or any MCP client) read Hacker News, protected by a standards-compliant OAuth 2.1 authorization server.

It is a small, complete reference for the part most MCP tutorials skip: **putting a remote MCP server behind real authorization** so that Claude Desktop, Claude Code and other clients can discover it, register, ask the user for consent and connect, with no API keys pasted anywhere.

<p align="center"><img src="docs/consent.png" alt="Consent screen shown when Claude connects" width="480"></p>

## Try it live

A running instance is at **`https://remote-mcp-oauth-demo.azurewebsites.net/mcp`**.

- **Claude Desktop or claude.ai:** Settings → Connectors → Add custom connector, paste the URL, then click **Allow** on the consent screen.
- **Claude Code:** `claude mcp add --transport http hacker-news https://remote-mcp-oauth-demo.azurewebsites.net/mcp`, then run `/mcp` to sign in.
- **Terminal:** `npm run demo:client -- https://remote-mcp-oauth-demo.azurewebsites.net/mcp`

It runs on a free hosting tier, so the first request after a quiet spell can take a few seconds while it wakes up. Tokens are kept in memory (see [Taking it to production](#taking-it-to-production)), so after a restart Claude simply asks you to connect again.

## What it shows

- **Streamable HTTP transport**, stateless: any instance can serve any request, so it scales horizontally.
- **OAuth 2.1 authorization code flow with PKCE (S256)** and a consent screen.
- **Discovery** with zero client configuration: a `401` points to Protected Resource Metadata (RFC 9728), which points to Authorization Server Metadata (RFC 8414).
- **Dynamic Client Registration** (RFC 7591), so new clients register themselves.
- **Resource indicators** (RFC 8707): tokens are bound to this server's `/mcp` URL and refused anywhere else.
- **Rotating refresh tokens**, token revocation, scope checks (a refresh can narrow scopes, never widen them).
- **Hardening**: tokens and codes stored only as SHA-256 hashes, single-use codes and consent requests, short TTLs, rate limiting, Host header validation against DNS rebinding, a strict CSP and anti-framing headers on the consent page, and HTML escaping of client-supplied names.
- **5 tools** with zod-validated inputs and read-only annotations.
- **35 tests**, including a full end-to-end run with the official MCP TypeScript client.

## Tools

| Tool | What it does |
| --- | --- |
| `hn_list_stories` | Front page, newest, best, Ask HN or Show HN, in ranking order |
| `hn_search` | Full-text search over stories or comments, by relevance or date |
| `hn_get_story` | One story with its discussion as a bounded, plain-text comment tree |
| `hn_get_user` | Karma, account age and "about" text for a user |
| `whoami` | The client, scopes and token expiry of the current connection |

Try asking Claude: *"What is Hacker News saying about MCP this week? Summarise the top discussion."*

## How the connection works

```mermaid
sequenceDiagram
    participant C as MCP client (Claude)
    participant S as This server
    participant U as User
    C->>S: POST /mcp (no token)
    S-->>C: 401 + WWW-Authenticate: resource_metadata=...
    C->>S: GET /.well-known/oauth-protected-resource/mcp
    C->>S: GET /.well-known/oauth-authorization-server
    C->>S: POST /register (Dynamic Client Registration)
    C->>U: open /authorize (PKCE challenge, resource=/mcp)
    U->>S: Allow on the consent screen
    S-->>C: redirect with one-time code
    C->>S: POST /token (code + PKCE verifier)
    S-->>C: access token (1 h) + refresh token (rotating)
    C->>S: POST /mcp with Bearer token -> tools/list, tools/call
```

One origin plays both roles:

```
src/
  app.ts            Express app: auth router, consent endpoint, bearer auth, /mcp
  auth/provider.ts  OAuth 2.1 authorization server (codes, tokens, PKCE, RFC 8707)
  auth/consent.ts   Consent page (escaped, CSP-locked)
  mcp/server.ts     MCP tools
  hn/client.ts      Hacker News client (Firebase + Algolia APIs) with timeouts and clean errors
```

## Run it

Requires Node.js 20+.

```bash
npm install
npm run dev
```

The server listens on `http://localhost:3000` and the MCP endpoint is `http://localhost:3000/mcp`.

### See the whole flow from the terminal

```bash
npm run demo:client
```

This uses the official MCP client: it hits `401`, discovers the authorization server, registers, opens the consent page in your browser, exchanges the code and calls the tools. Add `-- --auto-approve` to click Allow headlessly.

### Connect Claude Code

```bash
claude mcp add --transport http hacker-news http://localhost:3000/mcp
```

Then run `/mcp` in Claude Code and choose **Authenticate**; the consent page opens in your browser.

### Connect Claude Desktop or claude.ai

Deploy the server to a public HTTPS address (below), then add it under **Settings → Connectors → Add custom connector** with the URL `https://your-host/mcp`. Claude registers itself and shows the consent screen.

### Inspect it

```bash
npx @modelcontextprotocol/inspector
```

Choose *Streamable HTTP*, enter the `/mcp` URL and use the OAuth settings to walk through each step.

## Deploy

```bash
docker build -t hn-mcp .
docker run -p 3000:3000 -e PUBLIC_URL=https://hn-mcp.example.com hn-mcp
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `PUBLIC_URL` | `http://localhost:$PORT` | The address clients use. Must be `https` anywhere but localhost. Also used for Host header validation. |
| `PORT` | `3000` | Listen port |
| `HOST` | `127.0.0.1` (`0.0.0.0` in Docker) | Listen address |

Runs on any container host (Fly.io, Render, Railway, Cloud Run, Azure Container Apps) behind its TLS proxy.

## Taking it to production

The demo keeps everything in memory and approves with a single click, to stay self-contained. For real use:

- **Storage**: replace the `Map`s in `McpOAuthProvider` with Redis or a database so tokens survive restarts and are shared across instances.
- **User login**: put real sign-in in front of the consent screen, or delegate to an existing identity provider (Entra ID, Auth0, Okta, Google) with the SDK's `ProxyOAuthServerProvider`, and keep the per-user identity in `AuthInfo` so tools can act as that user.
- **Scopes**: split read and write tools into separate scopes and check them per tool.
- **Observability**: log tool calls with client id and latency; alert on token errors and upstream failures.

## Tests

```bash
npm test          # 35 tests
npm run typecheck
```

The OAuth suite starts the real app on a random port and covers discovery, the full flow with the official SDK client, consent denial, invalid resources and scopes, PKCE mismatch, code reuse, client binding, refresh rotation, scope widening, revocation, Host header rejection and consent-page escaping. A landing-page suite checks that browsers get the HTML page while MCP clients still get the OAuth challenge. Hacker News is faked, so tests run offline.

## License

MIT
