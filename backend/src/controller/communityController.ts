import type { Request, Response } from "express";
import { Prisma } from "../generated/prisma/client.js";
import * as db from "../db/index.js";
import { authenticatedUser } from "../middleware/auth.js";
import { isUuid } from "../services/postService.js";
import { mediaView, purgeMedia } from "../services/mediaService.js";
import { AVATAR_TYPES } from "../services/userService.js";

const SLUG = /^[a-z0-9_]{3,32}$/;
const SLUG_RULE = "Community name must be 3-32 lowercase letters, numbers, or underscores";
// Looking a community up by name is looser than SLUG: names made outside the create form (the demo seed's
// "creator-lab") can have hyphens.
const SLUG_LOOKUP = /^[a-z0-9_-]{1,64}$/;

type StoredCommunity = {
  logoMedia: Parameters<typeof mediaView>[0] | null;
  bannerMedia: Parameters<typeof mediaView>[0] | null;
};

// The client-facing community: logo and banner as viewable media (or null for the default look).
async function communityView<T extends StoredCommunity>(community: T) {
  const { logoMedia, bannerMedia, ...rest } = community;
  return {
    ...rest,
    logo: logoMedia ? await mediaView(logoMedia) : null,
    banner: bannerMedia ? await mediaView(bannerMedia) : null,
  };
}
const VISIBILITIES = ["public", "private"] as const;
const BAN_REASON_MAX_LENGTH = 500;

function nameError(name: string): string | null {
  return !name || name.length > 100 ? "Display name must be 1-100 characters" : null;
}

function descriptionError(description: string): string | null {
  return description.length > 750 ? "Description must be at most 750 characters" : null;
}

// For routes with :userId. Sends a 400 or 404 and returns null if there's no such user.
async function findUser(req: Request<{ communityId: string; userId: string }>, res: Response) {
  const { userId } = req.params;
  if (!isUuid(userId)) {
    res.status(400).json({ error: "userId must be a user ID" });
    return null;
  }
  const user = await db.getUserById(userId);
  if (!user) res.status(404).json({ error: "User not found" });
  return user;
}

//GET /api/communities
export async function listCommunities(req: Request, res: Response) {
  const viewerId = req.auth?.user.id;
  const [communities, joinedIds] = await Promise.all([
    db.listPublicCommunities(),
    viewerId ? db.listJoinedCommunityIds(viewerId) : [],
  ]);
  const joined = new Set(joinedIds);
  res.json(await Promise.all(communities.map(async (c) => ({ ...(await communityView(c)), viewerJoined: joined.has(c.id) }))));
}

//GET /api/communities/slug-available?slug=
// For the create form: whether a community name is free. reason is "invalid" (doesn't fit the name rule)
// or "taken" when it isn't. Names are matched in any letter case, as they are when creating.
export async function checkSlugAvailable(req: Request, res: Response) {
  const slug = typeof req.query.slug === "string" ? req.query.slug.trim().toLowerCase() : "";
  if (!SLUG.test(slug)) {
    return res.json({ slug, available: false, reason: "invalid", error: SLUG_RULE });
  }
  if (await db.isCommunitySlugTaken(slug)) {
    return res.json({ slug, available: false, reason: "taken", error: "That community name is already taken" });
  }
  res.json({ slug, available: true });
}

//GET /api/communities/:communityId
// :communityId may also be the community's name (its slug), as in /c/<name>, in any letter case.
// Includes the moderators, and whether the viewer (if logged in) moderates or is banned from the community.
export async function getCommunity(req: Request<{ communityId: string }>, res: Response) {
  const key = req.params.communityId;
  const slug = key.toLowerCase();
  const community = isUuid(key)
    ? await db.getCommunityById(key)
    : SLUG_LOOKUP.test(slug) ? await db.getCommunityBySlug(slug) : null;
  if (!community) {
    return res.status(404).json({ error: "Community not found" });
  }
  const communityId = community.id;
  const viewerId = req.auth?.user.id;
  const [moderators, isModerator, isBanned] = await Promise.all([
    db.listModerators(communityId),
    viewerId ? db.isModerator(communityId, viewerId) : false,
    viewerId ? db.isBanned(communityId, viewerId) : false,
  ]);
  res.json({ ...(await communityView(community)), moderators, viewer: { isModerator, isBanned } });
}

//POST /api/communities
// The creator becomes the community's first moderator.
export async function createCommunity(req: Request, res: Response) {
  const raw = req.body ?? {};
  const slug = typeof raw.slug === "string" ? raw.slug.trim().toLowerCase() : "";
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (raw.description !== undefined && raw.description !== null && typeof raw.description !== "string") {
    return res.status(400).json({ error: "Description must be a string" });
  }
  const description = typeof raw.description === "string" ? raw.description.trim() : "";

  if (!SLUG.test(slug)) {
    return res.status(400).json({ error: SLUG_RULE });
  }
  const error = nameError(name) ?? descriptionError(description);
  if (error) {
    return res.status(400).json({ error });
  }

  try {
    const community = await db.createCommunity({
      creatorId: authenticatedUser(req).id,
      slug,
      name,
      description: description || undefined,
    });
    return res.status(201).json(community);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ error: "That community name is already taken" });
    }
    throw error;
  }
}

//PUT /api/communities/:communityId/membership
export async function joinCommunity(req: Request<{ communityId: string }>, res: Response) {
  const userId = authenticatedUser(req).id;
  const { communityId } = req.params;
  const community = isUuid(communityId) ? await db.getCommunityById(communityId) : null;
  if (!community) {
    return res.status(404).json({ error: "Could not find community" });
  }
  if (community.visibility !== "public") {
    return res.status(403).json({ error: "This community is private" });
  }
  if (await db.isBanned(communityId, userId)) {
    return res.status(403).json({ error: "You are banned from this community!" });
  }
  await db.joinCommunity(communityId, userId);
  res.json(await db.getMembershipSummary(communityId, userId));
}

//DELETE /api/communities/:communityId/membership
// Moderators can leave too and  they will keep their moderator role.
export async function leaveCommunity(req: Request<{ communityId: string }>, res: Response) {
  const userId = authenticatedUser(req).id;
  const { communityId } = req.params;
  if (!isUuid(communityId) || !(await db.getCommunityById(communityId))) {
    return res.status(404).json({ error: "Could not find Community" });
  }
  await db.leaveCommunity(communityId, userId);
  res.json(await db.getMembershipSummary(communityId, userId));
}

//PATCH /api/communities/:communityId (moderators)
// Every field is optional; send null or "" to clear the description. The slug can't change.
export async function updateCommunity(req: Request<{ communityId: string }>, res: Response) {
  const { name, description, visibility } = req.body ?? {};
  if (name !== undefined && typeof name !== "string") {
    return res.status(400).json({ error: "Display name must be a string" });
  }
  if (description !== undefined && description !== null && typeof description !== "string") {
    return res.status(400).json({ error: "Description must be a string" });
  }
  if (visibility !== undefined && !VISIBILITIES.includes(visibility)) {
    return res.status(400).json({ error: `visibility must be one of: ${VISIBILITIES.join(", ")}` });
  }
  if (name === undefined && description === undefined && visibility === undefined) {
    return res.status(400).json({ error: "Send at least one of name, description, or visibility" });
  }

  const changes = {
    name: name?.trim(),
    description: description === undefined ? undefined : description?.trim() || null,
    visibility,
  };
  const error = (changes.name !== undefined ? nameError(changes.name) : null) ?? descriptionError(changes.description ?? "");
  if (error) {
    return res.status(400).json({ error });
  }
  res.json(await communityView(await db.updateCommunity(req.params.communityId, changes)));
}

// Sets or clears the logo or banner, deletes the image it replaced, and sends the updated community.
async function replaceCommunityImage(
  req: Request<{ communityId: string }>,
  res: Response,
  image: db.CommunityImage,
  mediaId: string | null,
) {
  const { communityId } = req.params;
  const result = await db.setCommunityImage(communityId, image, mediaId, authenticatedUser(req).id, AVATAR_TYPES);
  if (!result) {
    return res.status(409).json({
      error: `That media can't be the ${image}. It must be an image you uploaded that has finished and isn't on a post.`,
    });
  }
  if (result.previous) await purgeMedia([result.previous]);
  res.json(await communityView((await db.getCommunityById(communityId))!));
}

//PUT /api/communities/:communityId/logo and /banner (moderators)
// Takes mediaId: an image uploaded with POST /api/media and completed.
export function setCommunityImage(image: db.CommunityImage) {
  return async (req: Request<{ communityId: string }>, res: Response) => {
    const { mediaId } = req.body ?? {};
    if (!isUuid(mediaId)) {
      return res.status(400).json({ error: "mediaId must be a media ID" });
    }
    await replaceCommunityImage(req, res, image, mediaId);
  };
}

//DELETE /api/communities/:communityId/logo and /banner (moderators)
export function removeCommunityImage(image: db.CommunityImage) {
  return (req: Request<{ communityId: string }>, res: Response) => replaceCommunityImage(req, res, image, null);
}

//DELETE /api/communities/:communityId/appearance (admins)
// Puts the community back to the default look by removing its logo and banner, e.g. when they break the rules.
export async function resetCommunityAppearance(req: Request<{ communityId: string }>, res: Response) {
  const { communityId } = req.params;
  if (!isUuid(communityId) || !(await db.getCommunityById(communityId))) {
    return res.status(404).json({ error: "Community not found" });
  }
  await purgeMedia(await db.resetCommunityImages(communityId));
  res.json(await communityView((await db.getCommunityById(communityId))!));
}

//GET /api/communities/:communityId/moderators
export async function listModerators(req: Request<{ communityId: string }>, res: Response) {
  const { communityId } = req.params;
  if (!isUuid(communityId) || !(await db.getCommunityById(communityId))) {
    return res.status(404).json({ error: "Community not found" });
  }
  res.json(await db.listModerators(communityId));
}

//PUT /api/communities/:communityId/moderators/:userId (moderators)
export async function addModerator(req: Request<{ communityId: string; userId: string }>, res: Response) {
  const user = await findUser(req, res);
  if (!user) return;
  const { communityId } = req.params;
  if (await db.isBanned(communityId, user.id)) {
    return res.status(409).json({ error: "That user is banned from this community; unban them first" });
  }
  await db.addModerator(communityId, user.id, authenticatedUser(req).id);
  res.status(204).end();
}

//DELETE /api/communities/:communityId/moderators/:userId (moderators)
// Moderators can remove themselves, but not the community's last moderator.
export async function removeModerator(req: Request<{ communityId: string; userId: string }>, res: Response) {
  const { communityId, userId } = req.params;
  if (!isUuid(userId)) {
    return res.status(400).json({ error: "userId must be a user ID" });
  }
  const result = await db.removeModerator(communityId, userId);
  if (result === "missing") {
    return res.status(404).json({ error: "That user is not a moderator of this community" });
  }
  if (result === "last") {
    return res.status(409).json({ error: "A community needs at least one moderator" });
  }
  res.status(204).end();
}

//GET /api/communities/:communityId/bans (moderators)
export async function listBans(req: Request<{ communityId: string }>, res: Response) {
  res.json(await db.listBans(req.params.communityId));
}

//PUT /api/communities/:communityId/bans/:userId (moderators)
// Takes an optional reason. Banning also removes the user from the community's members.
export async function banUser(req: Request<{ communityId: string; userId: string }>, res: Response) {
  const { reason } = req.body ?? {};
  if (reason !== undefined && reason !== null && typeof reason !== "string") {
    return res.status(400).json({ error: "reason must be a string" });
  }
  const trimmedReason = typeof reason === "string" ? reason.trim() : "";
  if (trimmedReason.length > BAN_REASON_MAX_LENGTH) {
    return res.status(400).json({ error: `reason must be at most ${BAN_REASON_MAX_LENGTH} characters` });
  }

  const user = await findUser(req, res);
  if (!user) return;
  const { communityId } = req.params;
  if (await db.isModerator(communityId, user.id)) {
    return res.status(409).json({ error: "Moderators can't be banned; remove them as a moderator first" });
  }
  await db.banUser(communityId, user.id, authenticatedUser(req).id, trimmedReason || undefined);
  res.status(204).end();
}

//DELETE /api/communities/:communityId/bans/:userId (moderators)
export async function unbanUser(req: Request<{ communityId: string; userId: string }>, res: Response) {
  const { communityId, userId } = req.params;
  if (!isUuid(userId)) {
    return res.status(400).json({ error: "userId must be a user ID" });
  }
  if (!(await db.unbanUser(communityId, userId))) {
    return res.status(404).json({ error: "That user is not banned from this community" });
  }
  res.status(204).end();
}
