import type { Request, Response } from "express";
import { Prisma } from "../generated/prisma/client.js";
import * as db from "../db/index.js";
import { isUuid } from "../services/postService.js";
import * as userService from "../services/userService.js";
import { purgeMedia } from "../services/mediaService.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { authenticatedUser } from "../middleware/auth.js";

const FOLLOW_PAGE_SIZE = 50;

// Sends the signed-in user's profile, or a 404 if their account is gone.
export async function sendProfile(res: Response, userId: string) {
  const user = await db.getProfile(userId);
  if (!user) return res.status(404).json({ error: "User not found" });
  res.json({ user: await userService.profileView(user) });
}

export async function findUser(req: Request<{ username: string }>, res: Response) {
  const username = userService.normalizeUsername(req.params.username);
  const user = userService.USERNAME.test(username) ? await db.getUserIdByUsername(username) : null;
  if (!user) res.status(404).json({ error: "User not found" });
  return user;
}

//GET /api/users/:username
export async function getPublicProfile(req: Request<{ username: string }>, res: Response) {
  const username = userService.normalizeUsername(req.params.username);
  const user = userService.USERNAME.test(username) ? await db.getPublicProfile(username) : null;
  if (!user) return res.status(404).json({ error: "User not found" });
  res.json({ user: await userService.profileView(user) });
}

async function sendFollows(req: Request<{ username: string }>, res: Response, list: typeof db.listFollowers) {
  const user = await findUser(req, res);
  if (!user) return;
  const { cursor } = req.query;
  if (cursor !== undefined && (typeof cursor !== "string" || !userService.USERNAME.test(cursor))) {
    return res.status(400).json({ error: "cursor is invalid" });
  }
  const users = await list(user.id, { limit: FOLLOW_PAGE_SIZE, after: cursor });
  const last = users.at(-1);
  res.json({
    users: await Promise.all(users.map((u) => userService.profileView(u))),
    nextCursor: users.length === FOLLOW_PAGE_SIZE && last ? last.username : null,
  });
}

//GET /api/users/:username/followers
export async function getFollowers(req: Request<{ username: string }>, res: Response) {
  await sendFollows(req, res, db.listFollowers);
}

//GET /api/users/:username/following
export async function getFollowing(req: Request<{ username: string }>, res: Response) {
  await sendFollows(req, res, db.listFollowing);
}

//PATCH /api/users/me
// Accepts any of username, displayName, and bio. Omitted fields stay the same; null or "" clears the bio.
export async function updateMe(req: Request, res: Response) {
  const { username, displayName, bio } = req.body ?? {};
  if (username !== undefined && typeof username !== "string") {
    return res.status(400).json({ error: "username must be a string" });
  }
  if (displayName !== undefined && typeof displayName !== "string") {
    return res.status(400).json({ error: "displayName must be a string" });
  }
  if (bio !== undefined && bio !== null && typeof bio !== "string") {
    return res.status(400).json({ error: "bio must be a string or null" });
  }
  if (username === undefined && displayName === undefined && bio === undefined) {
    return res.status(400).json({ error: "Send at least one of username, displayName, or bio" });
  }

  const changes = {
    username: username === undefined ? undefined : userService.normalizeUsername(username),
    displayName: displayName?.trim(),
    bio: bio === undefined ? undefined : bio?.trim() || null,
  };
  if (changes.username !== undefined && !userService.USERNAME.test(changes.username)) {
    return res.status(400).json({ error: userService.USERNAME_RULE });
  }
  if (changes.displayName !== undefined && (!changes.displayName || changes.displayName.length > userService.DISPLAY_NAME_MAX_LENGTH)) {
    return res.status(400).json({ error: `displayName must be 1-${userService.DISPLAY_NAME_MAX_LENGTH} characters` });
  }
  if (changes.bio && changes.bio.length > userService.BIO_MAX_LENGTH) {
    return res.status(400).json({ error: `bio must be at most ${userService.BIO_MAX_LENGTH} characters` });
  }

  const userId = authenticatedUser(req).id;
  try {
    await db.updateProfile(userId, changes);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ error: "That username is taken" });
    }
    throw error;
  }
  await sendProfile(res, userId);
}

//PUT /api/users/me/password
// Takes currentPassword and newPassword. Signs out the user's other sessions; this one stays signed in.
export async function changePassword(req: Request, res: Response) {
  const { currentPassword, newPassword } = req.body ?? {};
  if (typeof currentPassword !== "string" || !currentPassword) {
    return res.status(400).json({ error: "currentPassword is required" });
  }
  if (!userService.validPassword(newPassword)) {
    return res.status(400).json({ error: "newPassword must be 8-128 characters" });
  }

  const userId = authenticatedUser(req).id;
  const user = await db.getPasswordHash(userId);
  if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
    return res.status(403).json({ error: "Current password is incorrect" });
  }
  await db.changePassword(userId, await hashPassword(newPassword), req.auth!.sessionId);
  res.status(204).end();
}

// Sets or clears the avatar, then deletes the old one's file.
async function replaceAvatar(req: Request, res: Response, mediaId: string | null) {
  const userId = authenticatedUser(req).id;
  const result = await db.setAvatar(userId, mediaId, userService.AVATAR_TYPES);
  if (!result) {
    return res.status(409).json({
      error: "That media can't be your avatar. It must be an image you uploaded that has finished and isn't on a post.",
    });
  }
  if (result.previous) await purgeMedia([result.previous]);
  await sendProfile(res, userId);
}

//PUT /api/users/me/avatar
// Takes mediaId: an image uploaded with POST /api/media and completed.
export async function setAvatar(req: Request, res: Response) {
  const { mediaId } = req.body ?? {};
  if (!isUuid(mediaId)) {
    return res.status(400).json({ error: "mediaId must be a media ID" });
  }
  await replaceAvatar(req, res, mediaId);
}

//DELETE /api/users/me/avatar
export async function removeAvatar(req: Request, res: Response) {
  await replaceAvatar(req, res, null);
}

//GET /api/users/me/following
export async function listFollowing(req: Request, res: Response) {
  res.json(await db.listFollowingIds(authenticatedUser(req).id));
}

//PUT /api/users/:userId/follow
export async function follow(req: Request<{ userId: string }>, res: Response) {
  const me = authenticatedUser(req).id;
  const { userId } = req.params;
  if (!isUuid(userId)) return res.status(400).json({ error: "userId must be a user ID" });
  if (userId === me) return res.status(400).json({ error: "You cannot follow yourself" });
  if (!(await db.getUserById(userId))) return res.status(404).json({ error: "User not found" });

  await db.followUser(me, userId);
  res.status(204).end();
}

//DELETE /api/users/:userId/follow
export async function unfollow(req: Request<{ userId: string }>, res: Response) {
  const { userId } = req.params;
  if (!isUuid(userId)) return res.status(400).json({ error: "userId must be a user ID" });

  await db.unfollowUser(authenticatedUser(req).id, userId);
  res.status(204).end();
}
