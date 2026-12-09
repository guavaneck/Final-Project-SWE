import { randomUUID } from "node:crypto";
import type { Visibility } from "../generated/prisma/enums.js";
import { prisma } from "./client.js";
import { storedMedia } from "./users.js";

// A community's logo and banner, ready for mediaView.
const withImages = {
  logoMedia: { select: storedMedia },
  bannerMedia: { select: storedMedia },
} as const;

export type CommunityImage = "logo" | "banner";
const IMAGE_COLUMN = { logo: "logoMediaId", banner: "bannerMediaId" } as const;
const IMAGE_RELATION = { logo: "logoMedia", banner: "bannerMedia" } as const;
type StoredImage = { id: string; objectKey: string };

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
  return prisma.community.update({ where: { id }, data: { ...changes, updatedAt: new Date() }, include: withImages });
}

// Sets (or with null, clears) a community's logo or banner. A new image must be the uploader's own finished
// upload of one of mimeTypes, not on a post. Returns false if it isn't; otherwise the image it replaced, so
// that can be deleted.
export async function setCommunityImage(
  communityId: string,
  image: CommunityImage,
  mediaId: string | null,
  uploaderId: string,
  mimeTypes: string[],
): Promise<false | { previous: StoredImage | null }> {
  return prisma.$transaction(async (transaction) => {
    if (mediaId) {
      const media = await transaction.mediaObject.findFirst({
        where: { id: mediaId, ownerId: uploaderId, uploadStatus: "ready", mimeType: { in: mimeTypes }, postMedia: null },
        select: { id: true },
      });
      if (!media) return false;
    }
    const before = await transaction.community.findUniqueOrThrow({
      where: { id: communityId },
      select: { logoMedia: { select: { id: true, objectKey: true } }, bannerMedia: { select: { id: true, objectKey: true } } },
    });
    await transaction.community.update({
      where: { id: communityId },
      data: { [IMAGE_COLUMN[image]]: mediaId, updatedAt: new Date() },
    });
    const previous = before[IMAGE_RELATION[image]];
    return { previous: previous && previous.id !== mediaId ? previous : null };
  });
}

// Clears the logo and banner, back to the default look. Returns the removed images so they can be deleted.
export async function resetCommunityImages(communityId: string): Promise<StoredImage[]> {
  return prisma.$transaction(async (transaction) => {
    const before = await transaction.community.findUniqueOrThrow({
      where: { id: communityId },
      select: { logoMedia: { select: { id: true, objectKey: true } }, bannerMedia: { select: { id: true, objectKey: true } } },
    });
    await transaction.community.update({
      where: { id: communityId },
      data: { logoMediaId: null, bannerMediaId: null, updatedAt: new Date() },
    });
    return [before.logoMedia, before.bannerMedia].filter((media): media is StoredImage => media !== null);
  });
}

export function listPublicCommunities() {
  return prisma.community.findMany({
    where: { visibility: "public" },
    include: { _count: { select: { memberships: true } }, ...withImages },
    orderBy: { name: "asc" },
  });
}

export function getCommunityById(id: string) {
  return prisma.community.findUnique({ where: { id }, include: withImages });
}

// slug is the community's unique name, as in /c/<slug>.
export function getCommunityBySlug(slug: string) {
  return prisma.community.findUnique({ where: { slug }, include: withImages });
}

export async function isCommunitySlugTaken(slug: string): Promise<boolean> {
  return (await prisma.community.count({ where: { slug } })) > 0;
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
