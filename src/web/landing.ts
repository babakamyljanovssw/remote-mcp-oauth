import { escapeHtml } from '../auth/consent.js';

const REPO = 'https://github.com/babakamyljanovssw/remote-mcp-oauth';

const TOOLS: [string, string][] = [
  ['hn_list_stories', 'Front page, newest, best, Ask HN or Show HN, in ranking order'],
  ['hn_search', 'Full-text search over stories or comments, by relevance or date'],
  ['hn_get_story', 'One story with its discussion as a bounded comment tree'],
  ['hn_get_user', 'Karma, account age and "about" text for a user'],
  ['whoami', 'Who signed in, plus the client, scopes and token expiry of the connection']
];

const FEATURES = [
  'OAuth 2.1 authorization code flow with PKCE (S256) and a consent screen',
  'Real sign-in with GitHub (or Microsoft Entra ID) before consent; the GitHub token is revoked right after',
  'Zero-config discovery: Protected Resource Metadata (RFC 9728) and Authorization Server Metadata (RFC 8414)',
  'Dynamic Client Registration (RFC 7591), so Claude registers itself',
  'Tokens bound to this server with resource indicators (RFC 8707), rotating refresh tokens, revocation',
  'Stateless Streamable HTTP transport that scales horizontally',
  'Hashed tokens, single-use codes, rate limiting, DNS-rebinding protection, strict CSP',
  '54 automated tests, including an end-to-end run with the official MCP client'
];

/** Headers for the landing page: no scripts, no framing, nothing loaded from elsewhere. */
export const LANDING_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'public, max-age=300',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer'
} as const;

/** The page a person sees when they open the server's address in a browser. */
export function renderLandingPage(mcpUrl: URL, signInWith?: string): string {
  const url = escapeHtml(mcpUrl.href);
  const provider = signInWith ? escapeHtml(signInWith) : undefined;
  const signInStep = provider ? `sign in with ${provider}, then click <strong>Allow</strong>` : 'then click <strong>Allow</strong> on the consent screen';
  const signInNote =
    provider === 'GitHub'
      ? '<p class="hint">Sign-in only reads your public GitHub profile and email, nothing from your repositories.</p>'
      : provider
        ? `<p class="hint">Sign-in with ${provider} only reads your name and email.</p>`
        : '';
  const tools = TOOLS.map(([name, text]) => `<tr><td><code>${name}</code></td><td>${escapeHtml(text)}</td></tr>`).join('');
  const features = FEATURES.map(f => `<li>${escapeHtml(f)}</li>`).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hacker News MCP server with OAuth 2.1</title>
<meta name="description" content="A remote MCP server that lets Claude read Hacker News, protected by OAuth 2.1. Add it to Claude as a custom connector.">
<style>
  :root { color-scheme: light dark; --accent: #ff6600; --bg: #f6f6ef; --card: #fff; --text: #1d1d1f; --muted: #6e6e73; --soft: #f5f5f7; --line: #e5e5ea; }
  @media (prefers-color-scheme: dark) { :root { --bg: #1c1c1e; --card: #2c2c2e; --text: #f5f5f7; --muted: #aeaeb2; --soft: #3a3a3c; --line: #48484a; } }
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background: var(--bg); color: var(--text); margin: 0; line-height: 1.55; }
  header { background: var(--accent); color: #fff; }
  .wrap { max-width: 760px; margin: 0 auto; padding: 0 20px; }
  header .wrap { padding-top: 40px; padding-bottom: 36px; }
  .badge { display: inline-block; font-size: 12px; font-weight: 600; letter-spacing: .3px; background: rgba(255,255,255,.2); padding: 3px 10px; border-radius: 99px; }
  h1 { font-size: 30px; line-height: 1.2; margin: 14px 0 10px; }
  header p { margin: 0; font-size: 17px; opacity: .95; max-width: 620px; }
  main .wrap { padding-top: 28px; padding-bottom: 48px; }
  section { background: var(--card); border-radius: 14px; box-shadow: 0 6px 24px rgba(0,0,0,.06); padding: 22px 24px; margin-bottom: 20px; }
  h2 { font-size: 18px; margin: 0 0 12px; }
  .url { display: block; font: 600 15px ui-monospace, SFMono-Regular, Menlo, monospace; background: var(--soft); border: 1px solid var(--line); border-radius: 9px; padding: 12px 14px; word-break: break-all; user-select: all; }
  .hint { font-size: 13px; color: var(--muted); margin: 8px 0 0; }
  ol, ul { padding-left: 22px; margin: 0; }
  li { margin: 6px 0; }
  code { font: 13px ui-monospace, SFMono-Regular, Menlo, monospace; background: var(--soft); padding: 2px 6px; border-radius: 6px; }
  pre { background: var(--soft); border: 1px solid var(--line); border-radius: 9px; padding: 12px 14px; overflow-x: auto; margin: 8px 0 0; }
  pre code { background: none; padding: 0; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  td { padding: 8px 6px; border-top: 1px solid var(--line); vertical-align: top; }
  tr:first-child td { border-top: 0; }
  td:first-child { white-space: nowrap; padding-right: 14px; }
  .try { font-style: italic; color: var(--muted); margin: 14px 0 0; }
  a { color: var(--accent); font-weight: 600; }
  footer { text-align: center; font-size: 13px; color: var(--muted); padding-bottom: 36px; }
</style>
</head>
<body>
<header>
  <div class="wrap">
    <span class="badge">Remote MCP server &middot; OAuth 2.1</span>
    <h1>Let Claude read Hacker News, with real sign-in</h1>
    <p>A live reference server for the part most MCP tutorials skip: putting a remote MCP server behind standards-compliant authorization, with no API keys pasted anywhere.</p>
  </div>
</header>
<main>
  <div class="wrap">
    <section>
      <h2>Connect in 30 seconds</h2>
      <span class="url">${url}</span>
      <p class="hint">This address is for MCP clients such as Claude. Opening it in a browser brings you to this page.</p>
      <h2 style="margin-top:20px">Claude Desktop or claude.ai</h2>
      <ol>
        <li>Open <strong>Settings &rarr; Connectors &rarr; Add custom connector</strong>.</li>
        <li>Paste the address above and click <strong>Add</strong>.</li>
        <li>Click <strong>Connect</strong>, ${signInStep}.</li>
      </ol>
      <h2 style="margin-top:20px">Claude Code</h2>
      <pre><code>claude mcp add --transport http hacker-news ${url}</code></pre>
      <p class="hint">Then run <code>/mcp</code> and choose Authenticate.</p>
      ${signInNote}
      <p class="try">Then ask: &ldquo;What is Hacker News saying about MCP this week? Summarise the top discussion.&rdquo;</p>
    </section>
    <section>
      <h2>Tools</h2>
      <table>${tools}</table>
    </section>
    <section>
      <h2>What it demonstrates</h2>
      <ul>${features}</ul>
    </section>
    <section>
      <h2>Source code</h2>
      <p style="margin:0">TypeScript, the official MCP SDK and Express, MIT licensed: <a href="${REPO}">${REPO.replace('https://', '')}</a></p>
      <p class="hint">Runs on a free hosting tier, so the first request after a quiet spell may take a few seconds.</p>
    </section>
  </div>
</main>
<footer>Built by Babanazar Kamyljanov</footer>
</body>
</html>`;
}

/** True for a person's browser opening the page, false for MCP clients, scripts and curl. */
export function wantsHtml(accept: string | undefined): boolean {
  if (!accept) return false;
  return accept.includes('text/html') && !accept.includes('text/event-stream');
}
