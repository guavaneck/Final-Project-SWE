import { randomUUID } from "node:crypto";
import type { Visibility } from "../generated/prisma/enums.js";
import { prisma } from "./client.js";

export interface CreateCommunityInput {
  creatorId: string;
  slug: string;
  name: string;
  description?: string;
  visibility?: Visibility;
}

export function createCommunity(input: CreateCommunityInput) {
  const { creatorId, ...community } = input;
  return prisma.community.create({
    data: {
      id: randomUUID(),
      creatorId,
      ...community,
      memberships: { create: { userId: creatorId } },
      moderators: { create: { userId: creatorId } },
    },
  });
}

export function updateCommunity(
  id: string,
  // Omitted fields are left as they are; null clears the description.
  changes: { name?: string; description?: string | null; visibility?: Visibility },
) {
  return prisma.community.update({ where: { id }, data: { ...changes, updatedAt: new Date() } });
}

export function listPublicCommunities() {
  return prisma.community.findMany({
    where: { visibility: "public" },
    include: { _count: { select: { memberships: true } } },
    orderBy: { name: "asc" },
  });
}

export function getCommunityById(id: string) {
  return prisma.community.findUnique({ where: { id } });
}

export async function joinCommunity(communityId: string, userId: string): Promise<void> {
  await prisma.communityMembership.upsert({
    where: { communityId_userId: { communityId, userId } },
    create: { communityId, userId },
    update: {},
  });
}

export async function leaveCommunity(communityId: string, userId: string): Promise<boolean> {
  const result = await prisma.communityMembership.deleteMany({ where: { communityId, userId } });
  return result.count === 1;
}

export async function getMembershipSummary(communityId: string, userId: string) {
  const [memberCount, membership] = await prisma.$transaction([
    prisma.communityMembership.count({ where: { communityId } }),
    prisma.communityMembership.findUnique({
      where: { communityId_userId: { communityId, userId } },
      select: { userId: true },
    }),
  ]);
  return { memberCount, viewerJoined: membership !== null };
}

export async function listJoinedCommunityIds(userId: string): Promise<string[]> {
  const memberships = await prisma.communityMembership.findMany({
    where: { userId },
    select: { communityId: true },
  });
  return memberships.map((m) => m.communityId);
}

export async function listJoinedCommunities(userId: string) {
  const memberships = await prisma.communityMembership.findMany({
    where: { userId },
    include: { community: true },
    orderBy: { joinedAt: "desc" },
  });
  return memberships.map(({ community }) => community);
}
