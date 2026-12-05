import type { Request, Response } from "express";
import { listPopularSearchCommunities, listTrendingSearches, recordSearch, searchForum } from "../db/search.js";
import { authenticatedUser } from "../middleware/auth.js";

function normalizeQuery(query: string) {
  return query.normalize("NFC").trim().replace(/\s+/gu, " ");
}

function readQuery(raw: unknown, res: Response): string | null {
  if (typeof raw === "string" && raw.length <= 120 && !raw.includes("\0")) {
    return normalizeQuery(raw);
  }
  res.status(400).json({ error: "Enter a search of up to 120 characters." });
  return null;
}

export async function suggestions(req: Request, res: Response) {
  const query = readQuery(req.query.q ?? "", res);
  if (query === null) return;
  if (query) return res.json({ ...await searchForum(query, 4), trending: [] });

  const [trending, communities] = await Promise.all([listTrendingSearches(), listPopularSearchCommunities()]);
  res.json({ posts: [], communities, trending: trending.map(({ query }) => query) });
}

export async function results(req: Request, res: Response) {
  const submitted = req.method === "POST";
  const query = readQuery(submitted ? req.body?.q : req.query.q, res);
  if (query === null) return;
  const results = await searchForum(query, 25);

  if (submitted && query) {
    const normalized = query.toLowerCase();
    const labels = [...results.posts.map((post) => post.title), ...results.communities.flatMap(({ name, slug }) => [name, slug])];
    // Only collect phrases already visible in public titles or community names.
    if (normalized.length <= 120 && labels.some((label) => normalizeQuery(label).toLowerCase().includes(normalized))) {
      await recordSearch(normalized, authenticatedUser(req).id);
    }
  }
  res.json(results);
}
