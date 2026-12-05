import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "./client.js";

type CommunityMatch = { id: string; slug: string; name: string };
type PostMatch = { id: string; title: string; excerpt: string; community: string };

export async function searchForum(query: string, limit: number) {
  const words = query.match(/[\p{L}\p{M}\p{N}_]+/gu) ?? [];
  const lastWord = words.pop();
  if (!lastWord) return { posts: [], communities: [] };

  // Parse complete words normally and allow the last word to be a prefix.
  const match = Prisma.sql`to_tsquery('simple', ${[...words, lastWord + ":*"].join(" & ")})`;
  const postDocument = Prisma.sql`setweight(to_tsvector('simple', p.title), 'A') || setweight(to_tsvector('simple', coalesce(p.body, '')), 'D')`;
  const communityDocument = Prisma.sql`to_tsvector('simple', c.slug || ' ' || c.name)`;
  const [posts, communities] = await Promise.all([
    prisma.$queryRaw<PostMatch[]>`
      SELECT p.public_id AS id, p.title, left(coalesce(p.body, ''), 160) AS excerpt, c.slug AS community
      FROM posts p JOIN communities c ON c.id = p.community_id
      WHERE p.deleted_at IS NULL AND c.visibility = 'public' AND (${postDocument}) @@ (${match})
      ORDER BY ts_rank(${postDocument}, ${match}) DESC, p.score DESC, p.created_at DESC, p.id
      LIMIT ${limit}
    `,
    prisma.$queryRaw<CommunityMatch[]>`
      SELECT c.id, c.slug, c.name FROM communities c
      WHERE c.visibility = 'public' AND ${communityDocument} @@ (${match})
      ORDER BY ts_rank(${communityDocument}, ${match}) DESC, c.slug
      LIMIT ${Math.min(limit, 10)}
    `,
  ]);
  return { posts, communities };
}

export function recordSearch(query: string, userId: string) {
  return prisma.$executeRaw`
    INSERT INTO search_queries (query, user_id) VALUES (${query}, ${userId}::uuid)
    ON CONFLICT (query, user_id) DO UPDATE SET searched_at = greatest(search_queries.searched_at, excluded.searched_at)
  `;
}

export function listTrendingSearches() {
  return prisma.$queryRaw<{ query: string }[]>`
    SELECT s.query FROM search_queries s JOIN users u ON u.id = s.user_id
    WHERE s.searched_at >= now() - interval '7 days' AND u.account_status = 'active' AND u.deleted_at IS NULL
    GROUP BY s.query HAVING count(*) >= 3
    ORDER BY count(*) DESC, max(s.searched_at) DESC, s.query
    LIMIT 6
  `;
}

export function listPopularSearchCommunities() {
  return prisma.$queryRaw<CommunityMatch[]>`
    SELECT c.id, c.slug, c.name
    FROM communities c LEFT JOIN community_memberships m ON m.community_id = c.id
    WHERE c.visibility = 'public'
    GROUP BY c.id
    ORDER BY count(m.user_id) DESC, c.slug
    LIMIT 3
  `;
}

export function deleteExpiredSearches() {
  return prisma.$executeRaw`DELETE FROM search_queries WHERE searched_at < now() - interval '7 days'`;
}
