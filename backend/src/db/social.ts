import { prisma } from "./client.js";
import { randomUUID } from "node:crypto";
import { storedMedia } from "./users.js";

export type VoteValue = -1 | 0 | 1;

export async function followUser(followerId: string, followedId: string): Promise<void> {
  await prisma.userFollow.upsert({
    where: { followerId_followedId: { followerId, followedId } },
    create: { followerId, followedId },
    update: {},
  });
}

// Unfollows, and also cancels a pending follow request. Returns whether there was anything to remove.
export async function unfollowUser(followerId: string, followedId: string): Promise<boolean> {
  const [follows, requests] = await prisma.$transaction([
    prisma.userFollow.deleteMany({ where: { followerId, followedId } }),
    prisma.followRequest.deleteMany({ where: { requesterId: followerId, targetId: followedId } }),
  ]);
  return follows.count + requests.count > 0;
}

// Asks to follow a private account. Does nothing if the request is already pending.
export async function requestFollow(requesterId: string, targetId: string): Promise<void> {
  await prisma.followRequest.upsert({
    where: { requesterId_targetId: { requesterId, targetId } },
    create: { requesterId, targetId },
    update: {},
  });
}

// How the viewer and another user are connected.
export async function getRelationship(viewerId: string, otherId: string) {
  const [following, followsYou, requested] = await prisma.$transaction([
    prisma.userFollow.count({ where: { followerId: viewerId, followedId: otherId } }),
    prisma.userFollow.count({ where: { followerId: otherId, followedId: viewerId } }),
    prisma.followRequest.count({ where: { requesterId: viewerId, targetId: otherId } }),
  ]);
  return { following: following > 0, followsYou: followsYou > 0, requested: requested > 0 };
}

// Whether the viewer may see the user's post history, followers, and profile details. Public accounts are
// open to everyone; private ones only to the owner and mutual connections (they follow each other).
export async function canViewProfile(viewerId: string | undefined, user: { id: string; isPrivate: boolean }) {
  if (!user.isPrivate || viewerId === user.id) return true;
  if (!viewerId) return false;
  const { following, followsYou } = await getRelationship(viewerId, user.id);
  return following && followsYou;
}

// People waiting for the user to approve their follow requests, oldest first.
export function listFollowRequests(targetId: string) {
  return prisma.followRequest.findMany({
    where: { targetId, requester: { deletedAt: null } },
    orderBy: { createdAt: "asc" },
    select: {
      createdAt: true,
      requester: {
        select: {
          id: true,
          username: true,
          displayName: true,
          role: true,
          avatarMedia: { select: storedMedia },
        },
      },
    },
  });
}

// Accounts the user has asked to follow and is still waiting on.
export async function listSentFollowRequestIds(requesterId: string): Promise<string[]> {
  const requests = await prisma.followRequest.findMany({ where: { requesterId }, select: { targetId: true } });
  return requests.map((r) => r.targetId);
}

// Approving turns the request into a follow. Returns false if there was no such request.
export async function approveFollowRequest(targetId: string, requesterId: string): Promise<boolean> {
  return prisma.$transaction(async (transaction) => {
    const removed = await transaction.followRequest.deleteMany({ where: { requesterId, targetId } });
    if (removed.count === 0) return false;
    await transaction.userFollow.upsert({
      where: { followerId_followedId: { followerId: requesterId, followedId: targetId } },
      create: { followerId: requesterId, followedId: targetId },
      update: {},
    });
    return true;
  });
}

// Returns false if there was no such request.
export async function declineFollowRequest(targetId: string, requesterId: string): Promise<boolean> {
  const result = await prisma.followRequest.deleteMany({ where: { requesterId, targetId } });
  return result.count === 1;
}

export async function listFollowingIds(followerId: string): Promise<string[]> {
  const follows = await prisma.userFollow.findMany({
    where: { followerId },
    select: { followedId: true },
  });
  return follows.map((f) => f.followedId);
}

// 0 removes the user's vote.
export async function setPostVote(postId: string, userId: string, value: VoteValue): Promise<void> {
  await prisma.$transaction(async (transaction) => {
    const existing = await transaction.postVote.findUnique({
      where: { postId_userId: { postId, userId } }, select: { value: true },
    });
    const oldValue = (existing?.value ?? 0) as VoteValue;
    if (oldValue === value) return;
    if (value === 0) {
      await transaction.postVote.deleteMany({ where: { postId, userId } });
    } else {
      await transaction.postVote.upsert({
        where: { postId_userId: { postId, userId } },
        create: { postId, userId, value }, update: { value },
      });
    }
    await transaction.postVoteEvent.create({
      data: { id: randomUUID(), postId, userId, oldValue, newValue: value },
    });
  });
}

export async function getPostVoteSummary(postId: string, userId: string) {
  const [post, vote] = await prisma.$transaction([
    prisma.post.findUniqueOrThrow({ where: { id: postId }, select: { score: true } }),
    prisma.postVote.findUnique({
      where: { postId_userId: { postId, userId } },
      select: { value: true },
    }),
  ]);
  return { score: post.score, viewerVote: vote?.value ?? 0 };
}

export async function getPostVotes(userId: string, postIds: string[]): Promise<Map<string, number>> {
  const votes = await prisma.postVote.findMany({
    where: { userId, postId: { in: postIds } },
    select: { postId: true, value: true },
  });
  return new Map(votes.map((v) => [v.postId, v.value]));
}

export async function setCommentVote(
  commentId: string,
  userId: string,
  value: VoteValue,
): Promise<void> {
  if (value === 0) {
    await prisma.commentVote.deleteMany({ where: { commentId, userId } });
  } else {
    await prisma.commentVote.upsert({
      where: { commentId_userId: { commentId, userId } },
      create: { commentId, userId, value },
      update: { value },
    });
  }
}

export async function getCommentVoteSummary(commentId: string, userId: string) {
  const [comment, vote] = await prisma.$transaction([
    prisma.comment.findUniqueOrThrow({ where: { id: commentId }, select: { score: true } }),
    prisma.commentVote.findUnique({
      where: { commentId_userId: { commentId, userId } },
      select: { value: true },
    }),
  ]);
  return { score: comment.score, viewerVote: vote?.value ?? 0 };
}

export async function getCommentVotes(
  userId: string,
  commentIds: string[],
): Promise<Map<string, number>> {
  const votes = await prisma.commentVote.findMany({
    where: { userId, commentId: { in: commentIds } },
    select: { commentId: true, value: true },
  });
  return new Map(votes.map((v) => [v.commentId, v.value]));
}
