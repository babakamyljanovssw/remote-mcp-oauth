import { describe, expect, it } from 'vitest';
import { HackerNewsClient, HackerNewsError, htmlToText, truncate } from '../src/hn/client.js';
import { fakeFetch } from './helpers.js';

const FB = 'https://hacker-news.firebaseio.com/v0';
const AL = 'https://hn.algolia.com/api/v1';

describe('HackerNewsClient', () => {
  it('lists stories in ranking order and skips dead or deleted items', async () => {
    const { fn } = fakeFetch({
      [`${FB}/topstories.json`]: [3, 1, 2],
      [`${FB}/item/3.json`]: { id: 3, type: 'story', by: 'pg', time: 1_700_000_000, title: 'Third', url: 'https://a.example', score: 50, descendants: 4 },
      [`${FB}/item/1.json`]: { id: 1, type: 'story', deleted: true, time: 1_700_000_000 },
      [`${FB}/item/2.json`]: { id: 2, type: 'story', by: 'dang', time: 1_700_000_000, title: 'Ask HN: Second', score: 10 }
    });
    const stories = await new HackerNewsClient(fn).listStories('top', 3);

    expect(stories.map(s => s.id)).toEqual([3, 2]);
    expect(stories[0]).toMatchObject({
      title: 'Third',
      url: 'https://a.example',
      hnUrl: 'https://news.ycombinator.com/item?id=3',
      author: 'pg',
      points: 50,
      comments: 4,
      createdAt: '2023-11-14T22:13:20.000Z'
    });
    expect(stories[1]).toMatchObject({ url: null, comments: 0 });
  });

  it('respects the limit', async () => {
    const { fn, calls } = fakeFetch({ [`${FB}/newstories.json`]: [1, 2, 3, 4], [`${FB}/item/`]: { id: 1, type: 'story', time: 0, title: 'x' } });
    await new HackerNewsClient(fn).listStories('new', 2);
    expect(calls.filter(c => c.includes('/item/'))).toHaveLength(2);
  });

  it('searches by date with the right endpoint and parameters', async () => {
    const { fn, calls } = fakeFetch({
      [`${AL}/search_by_date`]: {
        hits: [{ objectID: '42', title: 'MCP is here', url: null, author: 'alice', points: 7, num_comments: 2, created_at: '2026-12-01T00:00:00Z' }]
      }
    });
    const hits = await new HackerNewsClient(fn).search('model context protocol', { sort: 'date', limit: 5, type: 'story' });

    const url = new URL(calls[0]!);
    expect(url.pathname).toBe('/api/v1/search_by_date');
    expect(Object.fromEntries(url.searchParams)).toEqual({ query: 'model context protocol', tags: 'story', hitsPerPage: '5' });
    expect(hits[0]).toMatchObject({ id: 42, title: 'MCP is here', hnUrl: 'https://news.ycombinator.com/item?id=42' });
  });

  it('links comment hits to their story and adds a plain-text excerpt', async () => {
    const { fn } = fakeFetch({
      [`${AL}/search`]: {
        hits: [{ objectID: '9', story_id: 5, story_title: 'Parent', author: 'bob', created_at: '2026-12-01T00:00:00Z', comment_text: 'I <i>love</i> this &amp; that' }]
      }
    });
    const [hit] = await new HackerNewsClient(fn).search('love', { sort: 'relevance', limit: 1, type: 'comment' });
    expect(hit).toMatchObject({ title: 'Parent', hnUrl: 'https://news.ycombinator.com/item?id=5', excerpt: 'I love this & that' });
  });

  it('returns a story with a bounded, cleaned comment tree', async () => {
    const reply = (id: number, children: unknown[] = []) => ({ id, type: 'comment', author: `u${id}`, text: `<p>c${id}</p>`, created_at: 't', children });
    const { fn } = fakeFetch({
      [`${AL}/items/1`]: {
        id: 1, type: 'story', author: 'pg', title: 'Story', url: 'https://s.example', text: null, points: 99, created_at: '2026-01-01T00:00:00Z',
        children: [
          reply(2, [reply(3, [reply(4)])]),
          { id: 5, type: 'comment', author: null, text: null, created_at: 't', children: [] }, // deleted
          reply(6)
        ]
      }
    });
    const story = await new HackerNewsClient(fn).getStory(1, { maxComments: 10, maxDepth: 2 });

    expect(story.comments).toBe(4); // deleted one not counted
    expect(story.topComments.map(c => c.id)).toEqual([2, 6]);
    expect(story.topComments[0]!.text).toBe('c2');
    expect(story.topComments[0]!.replies.map(c => c.id)).toEqual([3]);
    expect(story.topComments[0]!.replies[0]!.replies).toEqual([]); // depth 2 stops here

    const capped = await new HackerNewsClient(fn).getStory(1, { maxComments: 2, maxDepth: 5 });
    expect(capped.topComments.map(c => c.id)).toEqual([2]);
    expect(capped.topComments[0]!.replies.map(c => c.id)).toEqual([3]);
  });

  it('reports missing items and users as tool-friendly errors', async () => {
    const client = new HackerNewsClient(fakeFetch({}).fn);
    await expect(client.getStory(123, { maxComments: 1, maxDepth: 1 })).rejects.toThrow(HackerNewsError);
    await expect(client.getUser('nobody')).rejects.toThrow('User "nobody" not found');
  });

  it('turns upstream failures into HackerNewsError', async () => {
    const down = new HackerNewsClient(async () => new Response('', { status: 503 }));
    await expect(down.listStories('top', 1)).rejects.toThrow('Hacker News API returned 503');
    const offline = new HackerNewsClient(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(offline.getUser('pg')).rejects.toThrow('Hacker News API unreachable');
  });

  it('maps users', async () => {
    const { fn } = fakeFetch({ [`${FB}/user/pg.json`]: { id: 'pg', karma: 157_000, created: 1_160_418_092, about: 'Bug fixer.' } });
    expect(await new HackerNewsClient(fn).getUser('pg')).toEqual({
      username: 'pg',
      karma: 157_000,
      createdAt: '2006-10-09T18:21:32.000Z',
      about: 'Bug fixer.',
      profileUrl: 'https://news.ycombinator.com/user?id=pg'
    });
  });
});

describe('text helpers', () => {
  it('converts HN HTML to plain text', () => {
    expect(htmlToText('First<p>Second &amp; <i>third</i>&#x27;s <a href="https:&#x2F;&#x2F;x.dev&#x2F;a" rel="nofollow">x.dev</a>')).toBe(
      "First\n\nSecond & third's https://x.dev/a"
    );
  });

  it('truncates long text with an ellipsis', () => {
    expect(truncate('abcdef', 4)).toBe('abc…');
    expect(truncate('abc', 4)).toBe('abc');
  });
});
