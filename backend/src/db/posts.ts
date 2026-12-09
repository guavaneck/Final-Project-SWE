import { randomUUID } from "node:crypto";
import type { PostType } from "../generated/prisma/enums.js";
import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "./client.js";
import { findAttachableMediaIds } from "./media.js";
import { generatePublicId } from "./publicId.js";

const withPostDetails = {
  author: { select: { username: true, role: true } },
  community: { select: { slug: true } },
  media: {
    orderBy: { position: "asc" },
    select: {
      position: true,
      media: {
        select: {
          id: true,
          objectKey: true,
          mimeType: true,
          sizeBytes: true,
          width: true,
          height: true,
          durationSeconds: true,
        },
      },
    },
  },
} as const;

// Thrown by createPost when a media ID can't be attached, e.g. another post claimed it first.
export class MediaUnavailableError extends Error {
  constructor() {
    super("Media is not available to attach");
  }
}

const withCommentDetails = {
  author: { select: { username: true, role: true } },
} as const;

export type FeedSort = "hot" | "new" | "top";

export interface PageCursor {
  createdAt: Date;
  id: string;
  score: number;
  hotRank: number;
}

export interface FeedOptions {
  limit?: number;
  cursor?: PageCursor;
  sort?: FeedSort;
  since?: Date;
}

export interface CreatePostInput {
  authorId: string;
  communityId: string;
  postType: PostType;
  title: string;
  body?: string;
  externalUrl?: string;
  // Ready media owned by the author, in display order.
  mediaIds?: string[];
  gameFiles?: { name: string; content: Uint8Array<ArrayBuffer> }[];
}

const feedOrder: Record<FeedSort, Prisma.PostOrderByWithRelationInput[]> = {
  new: [{ createdAt: "desc" }, { id: "desc" }],
  top: [{ score: "desc" }, { createdAt: "desc" }, { id: "desc" }],
  hot: [{ hotRank: "desc" }, { id: "desc" }],
};

function afterCursor(sort: FeedSort, cursor?: PageCursor): Prisma.PostWhereInput {
  if (!cursor) return {};
  const older: Prisma.PostWhereInput[] = [
    { createdAt: { lt: cursor.createdAt } },
    { createdAt: cursor.createdAt, id: { lt: cursor.id } },
  ];
  if (sort === "new") return { OR: older };
  if (sort === "top") {
    return { OR: [{ score: { lt: cursor.score } }, ...older.map((where) => ({ score: cursor.score, ...where }))] };
  }
  return { OR: [{ hotRank: { lt: cursor.hotRank } }, { hotRank: cursor.hotRank, id: { lt: cursor.id } }] };
}

function listFeed(filter: Prisma.PostWhereInput, { limit = 20, cursor, sort = "new", since }: FeedOptions) {
  return prisma.post.findMany({
    where: {
      deletedAt: null,
      ...(since && { createdAt: { gte: since } }),
      AND: [filter, afterCursor(sort, cursor)],
    },
    orderBy: feedOrder[sort],
    take: Math.min(Math.max(limit, 1), 100),
    include: withPostDetails,
  });
}

// The post and its media links are written together, so a post never ends up half-attached.
// Throws MediaUnavailableError if a media ID can't be attached.
export async function createPost(input: CreatePostInput) {
  const { mediaIds = [], gameFiles = [], ...post } = input;
  // A public ID collision is astronomically unlikely, but retry on one rather than fail the request.
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.post.create({
        data: {
          id: randomUUID(),
          publicId: generatePublicId(),
          ...post,
          media: { create: mediaIds.map((mediaId, position) => ({ mediaId, position })) },
          gameFiles: { create: gameFiles },
        },
        include: withPostDetails,
      });
    } catch (err) {
      const code = err instanceof Prisma.PrismaClientKnownRequestError ? err.code : undefined;
      // P2002 is a duplicate key, P2003 a missing foreign key row.
      if (code !== "P2002" && code !== "P2003") throw err;
      // Either can come from post_media: media that another post just claimed, or that cleanup just deleted.
      if (mediaIds.length && (await findAttachableMediaIds(mediaIds, post.authorId)).size < mediaIds.length) {
        throw new MediaUnavailableError();
      }
      if (code !== "P2002" || attempt === 3) throw err;
    }
  }
}

export function getPostById(id: string) {
  return prisma.post.findFirst({ where: { id, deletedAt: null }, include: withPostDetails });
}

export function getPostByPublicId(publicId: string) {
  return prisma.post.findFirst({ where: { publicId, deletedAt: null }, include: withPostDetails });
}

export function listCommunityPosts(communityId: string, options: FeedOptions = {}) {
  return listFeed({ communityId }, options);
}

export function listUserPosts(authorId: string, options: FeedOptions = {}) {
  return listFeed({ authorId, community: { visibility: "public" } }, options);
}

// Oldest pin first, so a newly pinned post doesn't push the others down.
export function listPinnedPosts(communityId: string) {
  return prisma.post.findMany({
    where: { communityId, deletedAt: null, pinnedAt: { not: null } },
    orderBy: [{ pinnedAt: "asc" }, { id: "asc" }],
    include: withPostDetails,
  });
}

export function listPopularPosts() {
  return listFeed({ community: { visibility: "public" } }, { limit: 50, sort: "top" });
}

export function listPico8Posts(options: FeedOptions) {
  return listFeed({ postType: "pico8", community: { visibility: "public" } }, options);
}

export function getPostGameFile(publicId: string, name: string) {
  return prisma.postGameFile.findFirst({
    where: { name, post: { publicId, deletedAt: null, postType: "pico8", externalUrl: null } },
    select: { content: true },
  });
}

export function listHomeFeed(userId: string, options: FeedOptions = {}) {
  return listFeed(
    {
      OR: [
        { authorId: userId },
        { community: { memberships: { some: { userId } } } },
        // People they follow; a private account's posts only when the two follow each other.
        {
          author: {
            followers: { some: { followerId: userId } },
            OR: [{ isPrivate: false }, { following: { some: { followedId: userId } } }],
          },
        },
      ],
    },
    options,
  );
}

export async function updatePost(
  id: string,
  authorId: string,
  // Omitted fields are left as they are; null clears a field.
  changes: { title?: string; body?: string | null; externalUrl?: string | null },
) {
  const existing = await prisma.post.findFirst({ where: { id, authorId, deletedAt: null } });
  if (!existing) return null;
  return prisma.post.update({
    where: { id },
    data: { ...changes, updatedAt: new Date() },
    include: withPostDetails,
  });
}

// Soft-deletes the post and detaches its media, so the files can be deleted from storage.
// authorId null skips the author check, for moderators; the caller must have checked they moderate the community.
export async function deletePost(id: string, authorId: string | null): Promise<boolean> {
  return prisma.$transaction(async (transaction) => {
    const result = await transaction.post.updateMany({
      where: { id, deletedAt: null, ...(authorId !== null && { authorId }) },
      data: { body: null, externalUrl: null, pinnedAt: null, deletedAt: new Date(), updatedAt: new Date() },
    });
    if (result.count !== 1) return false;
    await transaction.postMedia.deleteMany({ where: { postId: id } });
    await transaction.postGameFile.deleteMany({ where: { postId: id } });
    return true;
  });
}

// Returns null when parentId is given but no such comment exists on this post, or it was deleted.
export async function createComment(postId: string, authorId: string, body: string, parentId?: string) {
  let depth = 0;
  if (parentId) {
    const parent = await prisma.comment.findFirst({
      where: { id: parentId, postId, deletedAt: null },
      select: { depth: true },
    });
    if (!parent) return null;
    depth = parent.depth + 1;
  }
  return prisma.comment.create({
    data: { id: randomUUID(), postId, authorId, body, parentId, depth },
    include: withCommentDetails,
  });
}

// Returns null when the comment doesn't exist, was deleted, or wasn't written by authorId.
export async function updateComment(id: string, authorId: string, body: string) {
  const existing = await prisma.comment.findFirst({ where: { id, authorId, deletedAt: null } });
  if (!existing) return null;
  return prisma.comment.update({
    where: { id },
    data: { body, updatedAt: new Date() },
    include: withCommentDetails,
  });
}

export function getCommentOnPost(commentId: string, postId: string) {
  return prisma.comment.findFirst({
    where: { id: commentId, postId, deletedAt: null },
    select: { id: true, authorId: true },
  });
}

export function listComments(postId: string) {
  return prisma.comment.findMany({
    where: { postId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: withCommentDetails,
  });
}

// authorId null skips the author check, for moderators; the caller must have checked they moderate the community.
export async function deleteComment(id: string, authorId: string | null): Promise<boolean> {
  const result = await prisma.comment.updateMany({
    where: { id, deletedAt: null, ...(authorId !== null && { authorId }) },
    data: { body: null, deletedAt: new Date(), updatedAt: new Date() },
  });
  return result.count === 1;
}
