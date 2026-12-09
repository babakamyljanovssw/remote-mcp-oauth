/**
 * End-to-end demo with the official MCP TypeScript client:
 * discovery -> dynamic registration -> browser consent (PKCE) -> token -> tool calls.
 *
 *   npm run demo:client                       # opens the consent page in your browser
 *   npm run demo:client -- --auto-approve     # headless: clicks "Allow" for you (CI / smoke test)
 *   npm run demo:client -- https://your-host/mcp
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';

const args = process.argv.slice(2);
const autoApprove = args.includes('--auto-approve');
const serverUrl = new URL(args.find(a => !a.startsWith('--')) ?? 'http://localhost:3000/mcp');
const CALLBACK_PORT = 53682;
const redirectUrl = `http://localhost:${CALLBACK_PORT}/callback`;

let resolveCode!: (code: string) => void;
let rejectCode!: (err: Error) => void;
const codeReceived = new Promise<string>((res, rej) => ((resolveCode = res), (rejectCode = rej)));

const callback = createServer((req, res) => {
  const url = new URL(req.url ?? '/', redirectUrl);
  if (url.pathname !== '/callback') return void res.writeHead(404).end();
  const code = url.searchParams.get('code');
  res.writeHead(200, { 'content-type': 'text/html' }).end(
    code ? '<h2>Connected. You can close this tab.</h2>' : `<h2>Authorization failed: ${url.searchParams.get('error')}</h2>`
  );
  code ? resolveCode(code) : rejectCode(new Error(url.searchParams.get('error') ?? 'no code'));
});

class DemoProvider implements OAuthClientProvider {
  private info?: OAuthClientInformationMixed;
  private saved?: OAuthTokens;
  private verifier = '';
  readonly redirectUrl = redirectUrl;
  readonly clientMetadata = {
    client_name: 'MCP demo client',
    redirect_uris: [redirectUrl],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none'
  };
  clientInformation = () => this.info;
  saveClientInformation = (i: OAuthClientInformationMixed) => void (this.info = i);
  tokens = () => this.saved;
  saveTokens = (t: OAuthTokens) => void (this.saved = t);
  saveCodeVerifier = (v: string) => void (this.verifier = v);
  codeVerifier = () => this.verifier;

  async redirectToAuthorization(url: URL) {
    if (autoApprove) return approveHeadlessly(url);
    console.log(`\nOpening the consent page:\n${url.href}\n`);
    const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
    spawn(opener, [url.href], { stdio: 'ignore', detached: true }).unref();
  }
}

async function approveHeadlessly(url: URL) {
  const html = await (await fetch(url)).text();
  const requestId = /name="request_id" value="([^"]+)"/.exec(html)?.[1];
  if (!requestId) throw new Error('Consent page not found');
  const res = await fetch(new URL('consent', url), {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ request_id: requestId, decision: 'allow' })
  });
  await fetch(res.headers.get('location')!); // deliver the code to our callback server
}

const connect = (provider: OAuthClientProvider) =>
  new StreamableHTTPClientTransport(serverUrl, { authProvider: provider });

async function main() {
  await new Promise<void>(resolve => callback.listen(CALLBACK_PORT, 'localhost', resolve));
  const provider = new DemoProvider();
  const client = new Client({ name: 'mcp-demo-client', version: '1.0.0' });

  try {
    await client.connect(connect(provider));
  } catch (err) {
    if (!(err instanceof UnauthorizedError)) throw err;
    console.log('Server answered 401 -> discovered the authorization server, registered, waiting for consent...');
    const transport = connect(provider);
    await transport.finishAuth(await codeReceived);
    console.log('Got an access token. Reconnecting...');
    await client.connect(connect(provider));
  }

  const { tools } = await client.listTools();
  console.log(`\nTools: ${tools.map(t => t.name).join(', ')}`);

  const show = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { type: string; text: string }[])[0]?.text ?? '';
    console.log(`\n> ${name} ${JSON.stringify(args)}`);
    return JSON.parse(text);
  };

  console.log(await show('whoami'));
  const top = (await show('hn_list_stories', { list: 'top', limit: 5 })) as { title: string; points: number }[];
  top.forEach((s, i) => console.log(`${i + 1}. ${s.title} (${s.points} points)`));
  const found = (await show('hn_search', { query: 'model context protocol', limit: 3 })) as { title: string; hnUrl: string }[];
  found.forEach(s => console.log(`- ${s.title} ${s.hnUrl}`));

  await client.close();
  callback.close();
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
