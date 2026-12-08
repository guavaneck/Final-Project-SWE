// Business logic and database access for posts. Knows nothing about HTTP (no req/res), so it's easy to test and reuse.
// Belongs here: e.g. createPost saves a new post with score 0 and commentCount 0, and votePost updates a post's score.

import * as db from "../db/index.js";

export const TITLE_MAX_LENGTH = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Prisma throws on a malformed uuid instead of finding nothing, so check IDs from clients first.
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export interface PostContent {
  title: string;
  body: string | null;
  externalUrl: string | null;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

// Checks a post's content against the rules for its type, the same ones the posts table enforces.
// Returns an error message, or null if the content is valid.
export function validatePostContent(postType: db.PostType, content: PostContent): string | null {
  const title = content.title.trim();
  if (title === "" || title.length > TITLE_MAX_LENGTH) {
    return `title must be 1-${TITLE_MAX_LENGTH} characters`;
  }
  if (content.externalUrl !== null && !isHttpUrl(content.externalUrl)) {
    return "externalUrl must be an http or https URL";
  }
  if (postType === "text") {
    if (content.body === null) return "Text posts require a body";
    if (content.externalUrl !== null) return "Text posts can't have an externalUrl";
  }
  if (postType === "link" && content.externalUrl === null) {
    return "Link posts require an externalUrl";
  }
  return null;
}

export const FEED_SORTS = ["hot", "new", "top"] as const;

const TOP_RANGE_HOURS: Record<string, number | null> = {
  hour: 1,
  day: 24,
  week: 24 * 7,
  month: 24 * 30,
  year: 24 * 365,
  all: null,
};

function isFeedSort(value: unknown): value is db.FeedSort {
  return FEED_SORTS.includes(value as db.FeedSort);
}

export function parseFeedSort(
  sort: unknown = "hot",
  t: unknown = "all",
  now = Date.now(),
): { sort: db.FeedSort; since?: Date } | { error: string } {
  if (!isFeedSort(sort)) {
    return { error: `sort must be one of: ${FEED_SORTS.join(", ")}` };
  }
  if (typeof t !== "string" || !Object.hasOwn(TOP_RANGE_HOURS, t)) {
    return { error: `t must be one of: ${Object.keys(TOP_RANGE_HOURS).join(", ")}` };
  }
  const hours = TOP_RANGE_HOURS[t];
  return sort === "top" && hours ? { sort, since: new Date(now - hours * 60 * 60 * 1000) } : { sort };
}

// Feed cursors are opaque to clients: the createdAt, id, score, and hotRank of the last post on the previous page.
export function encodeCursor(post: db.PageCursor): string {
  const position = [post.createdAt.toISOString(), post.id, post.score, post.hotRank];
  return Buffer.from(JSON.stringify(position)).toString("base64url");
}

export function decodeCursor(cursor: string): db.PageCursor | null {
  try {
    const [createdAt, id, score, hotRank] = JSON.parse(Buffer.from(cursor, "base64url").toString());
    const date = new Date(createdAt);
    if (!isUuid(id) || Number.isNaN(date.getTime())) return null;
    if (!Number.isInteger(score) || !Number.isFinite(hotRank)) return null;
    return { createdAt: date, id, score, hotRank };
  } catch {
    return null;
  }
}

// Wraps one page of posts for the response. A full page means there may be more, so it gets a nextCursor.
export function postPage<T extends db.PageCursor>(posts: T[], limit: number) {
  const last = posts.at(-1);
  return { posts, nextCursor: posts.length === limit && last ? encodeCursor(last) : null };
}

export function isVote(value: unknown): value is 1 | -1 {
  return value === 1 || value === -1;
}

// Adds viewerVote (1, -1, or 0) to each post. Anonymous viewers get 0 everywhere.
export async function withViewerVotes<T extends { id: string }>(posts: T[], viewerId?: string) {
  const votes = viewerId ? await db.getPostVotes(viewerId, posts.map((p) => p.id)) : new Map<string, number>();
  return posts.map((post) => ({ ...post, viewerVote: votes.get(post.id) ?? 0 }));
}

// Adds author.isModerator: whether each author moderates the community the post or comment is in,
// so clients can badge moderators there and nowhere else. (author.role marks admins everywhere.)
export async function withAuthorBadges<T extends { authorId: string; author: object }>(
  items: T[],
  communityOf: (item: T) => string,
) {
  const moderators = await db.findModeratorPairs(items.map((item) => ({ communityId: communityOf(item), userId: item.authorId })));
  return items.map((item) => ({
    ...item,
    author: { ...item.author, isModerator: moderators.has(`${communityOf(item)}:${item.authorId}`) },
  }));
}

type Comment = Awaited<ReturnType<typeof db.listComments>>[number];
export type CommentThread = Comment & { viewerVote: number; author: Comment["author"] & { isModerator: boolean }; replies: CommentThread[] };

// Returns a post's comments as a tree: top-level comments, each with its replies nested under `replies`.
// Siblings stay oldest first, the order listComments returns them in.
export async function listCommentThreads(postId: string, communityId: string, viewerId?: string): Promise<CommentThread[]> {
  const comments = await withAuthorBadges(await db.listComments(postId), () => communityId);
  const votes = viewerId
    ? await db.getCommentVotes(viewerId, comments.map((c) => c.id))
    : new Map<string, number>();
  const byId = new Map<string, CommentThread>();
  for (const comment of comments) {
    byId.set(comment.id, { ...comment, viewerVote: votes.get(comment.id) ?? 0, replies: [] });
  }

  const roots: CommentThread[] = [];
  for (const thread of byId.values()) {
    const parent = thread.parentId ? byId.get(thread.parentId) : undefined;
    (parent ? parent.replies : roots).push(thread);
  }
  return roots;
}
