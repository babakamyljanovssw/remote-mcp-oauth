import type { FetchLike } from '../src/hn/client.js';

/** Fake fetch that serves fixtures by URL and records what was requested. */
export function fakeFetch(routes: Record<string, unknown>) {
  const calls: string[] = [];
  const fn: FetchLike = async url => {
    calls.push(url);
    const key = Object.keys(routes).find(k => url.startsWith(k));
    if (!key) return new Response('not found', { status: 404 });
    return Response.json(routes[key]);
  };
  return { fn, calls };
}
