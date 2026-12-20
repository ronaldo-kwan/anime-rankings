export function fakeFetch(routes: (url: URL) => Response | Promise<Response>) {
  const calls: URL[] = [];
  const headers: Headers[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    calls.push(url);
    headers.push(new Headers(init?.headers));
    return routes(url);
  }) as typeof globalThis.fetch;
  return { fetch, calls, headers };
}

export function apiNode(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id, title: `Anime ${id}`,
    main_picture: { medium: `https://cdn.example/${id}.jpg`, large: `https://cdn.example/${id}l.jpg` },
    alternative_titles: { en: `English ${id}` },
    mean: 8.1, rank: id, popularity: id + 5, num_list_users: 100000 + id,
    media_type: "tv", start_season: { year: 2009, season: "spring" },
    ...overrides,
  };
}

export function rankingPage(nodes: object[], next?: boolean) {
  return {
    data: nodes.map((node, i) => ({ node, ranking: { rank: 9000 + i } })),
    paging: next ? { next: "https://api.myanimelist.net/v2/anime/ranking?offset=later" } : {},
  };
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
