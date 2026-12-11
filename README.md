# Remote MCP server with OAuth 2.1

A remote [Model Context Protocol](https://modelcontextprotocol.io) server that lets Claude (or any MCP client) read Hacker News, protected by a standards-compliant OAuth 2.1 authorization server, with sign-in through **GitHub** or **Microsoft Entra ID**.

It is a small, complete reference for the part most MCP tutorials skip: **putting a remote MCP server behind real authorization** so that Claude Desktop, Claude Code and other clients can discover it, register, ask the user for consent and connect, with no API keys pasted anywhere.

<p align="center"><img src="docs/consent.png" alt="Consent screen shown when Claude connects" width="480"></p>

## Try it live

A running instance is at **`https://remote-mcp-oauth-demo.azurewebsites.net/mcp`**.

- **Claude Desktop or claude.ai:** Settings → Connectors → Add custom connector, paste the URL, sign in with GitHub, then click **Allow** on the consent screen.
- **Claude Code:** `claude mcp add --transport http hacker-news https://remote-mcp-oauth-demo.azurewebsites.net/mcp`, then run `/mcp` to sign in.
- **Terminal:** `npm run demo:client -- https://remote-mcp-oauth-demo.azurewebsites.net/mcp`

The live instance uses GitHub sign-in and only reads your public profile and email; the GitHub token is revoked straight after. Ask Claude to run `whoami` to see who you are connected as.

It runs on a free hosting tier, so the first request after a quiet spell can take a few seconds while it wakes up. Sign-ins are saved to a small state file, so a restart or redeploy does not ask you to connect again.

## What it shows

- **Streamable HTTP transport**, stateless: any instance can serve any request, so it scales horizontally.
- **OAuth 2.1 authorization code flow with PKCE (S256)** and a consent screen.
- **Real user sign-in** delegated to **GitHub** or **Microsoft Entra ID** (OpenID Connect) before consent. Every token carries who signed in, so tools know the user. The upstream token never reaches Claude.
- **Discovery** with zero client configuration: a `401` points to Protected Resource Metadata (RFC 9728), which points to Authorization Server Metadata (RFC 8414).
- **Dynamic Client Registration** (RFC 7591), so new clients register themselves.
- **Resource indicators** (RFC 8707): tokens are bound to this server's `/mcp` URL and refused anywhere else.
- **Rotating refresh tokens**, token revocation, scope checks (a refresh can narrow scopes, never widen them).
- **Hardening**: tokens and codes stored only as SHA-256 hashes, single-use codes and consent requests, short TTLs, rate limiting, Host and `Origin` header validation against DNS rebinding (foreign origins get `403`, as the spec requires), a strict CSP and anti-framing headers on the consent page, and HTML escaping of client-supplied names.
- **5 tools** with zod-validated inputs and read-only annotations.
- **59 tests**, including a full end-to-end run with the official MCP TypeScript client.

## Tools

| Tool | What it does |
| --- | --- |
| `hn_list_stories` | Front page, newest, best, Ask HN or Show HN, in ranking order |
| `hn_search` | Full-text search over stories or comments, by relevance or date |
| `hn_get_story` | One story with its discussion as a bounded, plain-text comment tree |
| `hn_get_user` | Karma, account age and "about" text for a user |
| `whoami` | Who signed in, plus the client, scopes and token expiry of the current connection |

Try asking Claude: *"What is Hacker News saying about MCP this week? Summarise the top discussion."*

## How the connection works

```mermaid
sequenceDiagram
    participant C as MCP client (Claude)
    participant S as This server
    participant U as User
    participant G as GitHub / Microsoft Entra
    C->>S: POST /mcp (no token)
    S-->>C: 401 + WWW-Authenticate: resource_metadata=...
    C->>S: GET /.well-known/oauth-protected-resource/mcp
    C->>S: GET /.well-known/oauth-authorization-server
    C->>S: POST /register (Dynamic Client Registration)
    C->>U: open /authorize (PKCE challenge, resource=/mcp)
    U->>G: sign in with GitHub or Microsoft (PKCE, single-use state + cookie)
    G-->>S: /auth/callback: who the user is
    U->>S: Allow on the consent screen (shows who signed in)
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
  auth/identity.ts  Upstream sign-in interface (who is this person?)
  auth/github.ts    Sign-in with GitHub (OAuth app + PKCE, token revoked after use)
  auth/entra.ts     Sign-in with Microsoft Entra ID (OIDC, id_token verified with jose)
  auth/consent.ts   Consent page (escaped, CSP-locked)
  web/landing.ts    Landing page for people who open the address in a browser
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

## Sign-in

Without settings, the consent screen alone approves, which keeps local development and tests simple. Set one of these to put real sign-in in front of it:

**GitHub.** Create an OAuth app at GitHub → Settings → Developer settings → OAuth Apps with the callback URL `https://your-host/auth/callback` (add `http://localhost:3000/auth/callback` for local runs), then set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. The app asks only for `user:email`.

**Microsoft Entra ID.** Register an app (Web platform, redirect URI `https://your-host/auth/callback`), create a client secret, then set `ENTRA_CLIENT_ID` and `ENTRA_CLIENT_SECRET`. `ENTRA_TENANT` is `common` (any work, school or personal Microsoft account) by default; set your tenant id to admit only your organization. The id_token is verified locally: signature against Entra's keys, audience, per-tenant issuer, nonce and expiry.

If both are configured, `SIGN_IN_PROVIDER=github` or `entra` picks one. In both cases the sign-in has to finish in the browser that started it (single-use `state` bound to an HttpOnly cookie), and cancelling at the provider returns `access_denied` to the MCP client.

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
| `STATE_FILE` | none (memory only) | JSON file that keeps registered clients and token hashes across restarts, e.g. `/home/data/remote-mcp-oauth/state.json` on Azure App Service |
| `ALLOWED_ORIGINS` | none | Comma-separated browser origins, besides this server's own, allowed to call `/mcp` (for example the MCP Inspector). Requests with no `Origin`, like Claude's, are always allowed. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | unset | Turn on sign-in with GitHub |
| `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_TENANT` | unset, `common` | Turn on sign-in with Microsoft Entra ID |
| `SIGN_IN_PROVIDER` | inferred | `github` or `entra` when both are configured |

Runs on any container host (Fly.io, Render, Railway, Cloud Run, Azure Container Apps) behind its TLS proxy.

## Taking it to production

The demo keeps everything in memory, plus an optional state file (`STATE_FILE`) for registered clients and token hashes so sign-ins survive restarts on a single instance. For real use:

- **Storage**: replace the `Map`s and state file in `McpOAuthProvider` with Redis or a database so tokens are shared across instances.
- **Per-user data**: the signed-in user is already in `AuthInfo.extra.user`; key any user data on its `subject`.
- **Scopes**: split read and write tools into separate scopes and check them per tool.
- **Observability**: log tool calls with client id and latency; alert on token errors and upstream failures.

## Tests

```bash
npm test          # 59 tests
npm run typecheck
```

The OAuth suite starts the real app on a random port and covers discovery, the full flow with the official SDK client, consent denial, invalid resources and scopes, PKCE mismatch, code reuse, client binding, refresh rotation, scope widening, revocation, Host header rejection, foreign-`Origin` rejection, `405` for GET and DELETE on `/mcp`, and consent-page escaping. A sign-in suite runs the GitHub and Microsoft flows against fakes: state and cookie binding, single use, cancellation, the user carried through refresh, and id_token checks (audience, issuer per tenant, nonce, unknown keys, tenant pinning). A landing-page suite checks that browsers get the HTML page (with `405` on `/mcp`) while MCP clients still get the OAuth challenge. A state-file suite restarts the provider and checks that clients, tokens and refresh rotation survive, that only hashes are written (mode `600`), and that revoked, expired or other-address tokens are dropped. Hacker News is faked, so tests run offline.

## License

MIT
