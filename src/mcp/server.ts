import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { HackerNewsClient, HackerNewsError, STORY_LISTS } from '../hn/client.js';

const readOnly = { readOnlyHint: true, openWorldHint: true } as const;

/**
 * Builds the MCP server. A new instance is created per request (stateless
 * Streamable HTTP), so nothing here may hold per-user state.
 */
export function createMcpServer(hn: HackerNewsClient): McpServer {
  const server = new McpServer({ name: 'hacker-news', title: 'Hacker News', version: '1.0.0' });

  server.registerTool(
    'hn_list_stories',
    {
      title: 'List Hacker News stories',
      description:
        'Get the current front-page ranking of Hacker News stories. Use "top" for the front page, "new" for newest, "best" for highest-voted recent stories, "ask" for Ask HN and "show" for Show HN.',
      inputSchema: {
        list: z.enum(STORY_LISTS).default('top').describe('Which ranking to read'),
        limit: z.number().int().min(1).max(30).default(10).describe('How many stories to return (1-30)')
      },
      annotations: { title: 'List stories', ...readOnly }
    },
    async ({ list, limit }) => run(() => hn.listStories(list, limit))
  );

  server.registerTool(
    'hn_search',
    {
      title: 'Search Hacker News',
      description:
        'Full-text search across all Hacker News stories or comments. Sort by relevance, or by date to find the latest discussion of a topic.',
      inputSchema: {
        query: z.string().min(1).max(200).describe('Search terms, e.g. "model context protocol"'),
        type: z.enum(['story', 'comment']).default('story').describe('Search stories or comments'),
        sort: z.enum(['relevance', 'date']).default('relevance'),
        limit: z.number().int().min(1).max(30).default(10)
      },
      annotations: { title: 'Search', ...readOnly }
    },
    async ({ query, type, sort, limit }) => run(() => hn.search(query, { type, sort, limit }))
  );

  server.registerTool(
    'hn_get_story',
    {
      title: 'Read a story and its discussion',
      description:
        'Get one Hacker News item by id with its discussion: the top comments and their replies as plain text. Use it to summarise what people are saying about a story.',
      inputSchema: {
        id: z.number().int().positive().describe('Hacker News item id (the number in news.ycombinator.com/item?id=...)'),
        maxComments: z.number().int().min(0).max(100).default(30).describe('Total comments to include across all levels'),
        maxDepth: z.number().int().min(1).max(5).default(2).describe('How many reply levels to include')
      },
      annotations: { title: 'Get story', ...readOnly }
    },
    async ({ id, maxComments, maxDepth }) => run(() => hn.getStory(id, { maxComments, maxDepth }))
  );

  server.registerTool(
    'hn_get_user',
    {
      title: 'Get a Hacker News user',
      description: 'Get a Hacker News user profile: karma, account age and the "about" text.',
      inputSchema: {
        username: z
          .string()
          .regex(/^[A-Za-z0-9_-]{2,15}$/, 'Hacker News usernames are 2-15 letters, digits, - or _')
          .describe('Hacker News username')
      },
      annotations: { title: 'Get user', ...readOnly }
    },
    async ({ username }) => run(() => hn.getUser(username))
  );

  server.registerTool(
    'whoami',
    {
      title: 'Show the current OAuth session',
      description:
        'Show who is signed in (when the server uses GitHub or Microsoft sign-in), which OAuth client and scopes this MCP session is authorized with, and when the access token expires.',
      annotations: { title: 'Who am I', readOnlyHint: true, openWorldHint: false }
    },
    async extra => {
      const auth = extra.authInfo;
      if (!auth) return text({ authenticated: false });
      const user = auth.extra?.user as { name: string; email?: string; username?: string; provider: string } | undefined;
      return text({
        authenticated: true,
        user: user ? { name: user.name, username: user.username ?? null, email: user.email ?? null, signedInWith: user.provider } : null,
        clientId: auth.clientId,
        clientName: (auth.extra?.clientName as string | undefined) ?? null,
        scopes: auth.scopes,
        resource: auth.resource?.href ?? null,
        expiresAt: auth.expiresAt ? new Date(auth.expiresAt * 1000).toISOString() : null
      });
    }
  );

  return server;
}

async function run(fn: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return text(await fn());
  } catch (err) {
    const message = err instanceof HackerNewsError ? err.message : 'Unexpected error while calling Hacker News';
    if (!(err instanceof HackerNewsError)) console.error(err);
    return { isError: true, content: [{ type: 'text', text: message }] };
  }
}

function text(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}
