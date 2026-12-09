/**
 * Small Hacker News client over the two public, key-less HN APIs:
 * - Firebase API (official): ranked story lists, items, users
 * - Algolia API: full-text search and whole comment trees in one request
 */

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const STORY_LISTS = ['top', 'new', 'best', 'ask', 'show'] as const;
export type StoryList = (typeof STORY_LISTS)[number];

export interface Story {
  id: number;
  title: string;
  url: string | null;
  hnUrl: string;
  author: string;
  points: number;
  comments: number;
  createdAt: string;
}

export interface Comment {
  id: number;
  author: string;
  text: string;
  createdAt: string;
  replies: Comment[];
}

export interface StoryWithComments extends Story {
  text: string | null;
  topComments: Comment[];
}

export interface User {
  username: string;
  karma: number;
  createdAt: string;
  about: string | null;
  profileUrl: string;
}

export class HackerNewsError extends Error {}

const FIREBASE = 'https://hacker-news.firebaseio.com/v0';
const ALGOLIA = 'https://hn.algolia.com/api/v1';

export class HackerNewsClient {
  constructor(
    private readonly fetchImpl: FetchLike = fetch,
    private readonly timeoutMs = 10_000
  ) {}

  async listStories(list: StoryList, limit: number): Promise<Story[]> {
    const ids = await this.getJson<number[]>(`${FIREBASE}/${list}stories.json`);
    const items = await Promise.all(
      (ids ?? []).slice(0, limit).map(id => this.getJson<FirebaseItem | null>(`${FIREBASE}/item/${id}.json`))
    );
    return items.filter((i): i is FirebaseItem => !!i && !i.deleted && !i.dead).map(fromFirebaseItem);
  }

  async search(query: string, opts: { sort: 'relevance' | 'date'; limit: number; type: 'story' | 'comment' }) {
    const endpoint = opts.sort === 'date' ? 'search_by_date' : 'search';
    const params = new URLSearchParams({ query, tags: opts.type, hitsPerPage: String(opts.limit) });
    const data = await this.getJson<{ hits: AlgoliaHit[] }>(`${ALGOLIA}/${endpoint}?${params}`);
    return (data?.hits ?? []).map(hit => ({
      id: Number(hit.objectID),
      type: opts.type,
      title: hit.title ?? hit.story_title ?? '',
      url: hit.url ?? null,
      hnUrl: hnItemUrl(Number(hit.story_id ?? hit.objectID)),
      author: hit.author,
      points: hit.points ?? 0,
      comments: hit.num_comments ?? 0,
      createdAt: hit.created_at,
      excerpt: hit.comment_text ? truncate(htmlToText(hit.comment_text), 280) : undefined
    }));
  }

  async getStory(id: number, opts: { maxComments: number; maxDepth: number }): Promise<StoryWithComments> {
    const item = await this.getJson<AlgoliaItem | null>(`${ALGOLIA}/items/${id}`);
    if (!item) throw new HackerNewsError(`Item ${id} not found`);
    const counter = { left: opts.maxComments };
    return {
      id: item.id,
      title: item.title ?? '(comment)',
      url: item.url ?? null,
      hnUrl: hnItemUrl(item.id),
      author: item.author ?? '[deleted]',
      points: item.points ?? 0,
      comments: countComments(item.children),
      createdAt: item.created_at,
      text: item.text ? htmlToText(item.text) : null,
      topComments: toComments(item.children, opts.maxDepth, counter)
    };
  }

  async getUser(username: string): Promise<User> {
    const user = await this.getJson<FirebaseUser | null>(`${FIREBASE}/user/${encodeURIComponent(username)}.json`);
    if (!user) throw new HackerNewsError(`User "${username}" not found`);
    return {
      username: user.id,
      karma: user.karma,
      createdAt: new Date(user.created * 1000).toISOString(),
      about: user.about ? htmlToText(user.about) : null,
      profileUrl: `https://news.ycombinator.com/user?id=${encodeURIComponent(user.id)}`
    };
  }

  private async getJson<T>(url: string): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs)
      });
    } catch (err) {
      throw new HackerNewsError(`Hacker News API unreachable: ${(err as Error).message}`);
    }
    if (res.status === 404) return null as T;
    if (!res.ok) throw new HackerNewsError(`Hacker News API returned ${res.status}`);
    return (await res.json()) as T;
  }
}

// ---- helpers -------------------------------------------------------------

interface FirebaseItem {
  id: number;
  type: string;
  by?: string;
  time: number;
  title?: string;
  url?: string;
  score?: number;
  descendants?: number;
  deleted?: boolean;
  dead?: boolean;
}

interface FirebaseUser {
  id: string;
  karma: number;
  created: number;
  about?: string;
}

interface AlgoliaHit {
  objectID: string;
  title?: string | null;
  story_title?: string | null;
  story_id?: number | null;
  url?: string | null;
  author: string;
  points?: number | null;
  num_comments?: number | null;
  created_at: string;
  comment_text?: string | null;
}

interface AlgoliaItem {
  id: number;
  type: string;
  author: string | null;
  title: string | null;
  url: string | null;
  text: string | null;
  points: number | null;
  created_at: string;
  children: AlgoliaItem[];
}

export const hnItemUrl = (id: number) => `https://news.ycombinator.com/item?id=${id}`;

function fromFirebaseItem(i: FirebaseItem): Story {
  return {
    id: i.id,
    title: i.title ?? '',
    url: i.url ?? null,
    hnUrl: hnItemUrl(i.id),
    author: i.by ?? '[deleted]',
    points: i.score ?? 0,
    comments: i.descendants ?? 0,
    createdAt: new Date(i.time * 1000).toISOString()
  };
}

function toComments(children: AlgoliaItem[], depth: number, counter: { left: number }): Comment[] {
  const out: Comment[] = [];
  for (const child of children ?? []) {
    if (counter.left <= 0) break;
    if (!child.text || !child.author) continue; // deleted or dead
    counter.left--;
    out.push({
      id: child.id,
      author: child.author,
      text: truncate(htmlToText(child.text), 1200),
      createdAt: child.created_at,
      replies: depth > 1 ? toComments(child.children, depth - 1, counter) : []
    });
  }
  return out;
}

function countComments(children: AlgoliaItem[]): number {
  return (children ?? []).reduce((n, c) => n + (c.text ? 1 : 0) + countComments(c.children), 0);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** HN returns lightly formatted HTML; turn it into readable plain text. */
export function htmlToText(html: string): string {
  return html
    .replace(/<p>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<a\s[^>]*href="([^"]*)"[^>]*>.*?<\/a>/gi, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
