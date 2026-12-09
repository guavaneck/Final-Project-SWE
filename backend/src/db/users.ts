import { randomUUID } from "node:crypto";
import type { Prisma, UserRole } from "../generated/prisma/client.js";
import { prisma } from "./client.js";

const publicUser = {
  id: true,
  username: true,
  email: true,
  displayName: true,
  bio: true,
  accountStatus: true,
  isDeveloper: true,
  role: true,
  isPrivate: true,
  avatarMediaId: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
} as const;

export interface CreateUserInput {
  username: string;
  email: string;
  passwordHash: string;
  displayName: string;
  bio?: string;
}

export function createUser(input: CreateUserInput) {
  return prisma.user.create({
    data: { id: randomUUID(), ...input },
    select: publicUser,
  });
}

export function getUserById(id: string) {
  return prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: publicUser,
  });
}

export const storedMedia = {
  id: true,
  objectKey: true,
  mimeType: true,
  sizeBytes: true,
  width: true,
  height: true,
  durationSeconds: true,
} as const;

// What a user sees and edits on their own profile page.
export function getProfile(id: string) {
  return prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: {
      id: true,
      username: true,
      email: true,
      displayName: true,
      isDeveloper: true,
      role: true,
      isPrivate: true,
      bio: true,
      createdAt: true,
      avatarMedia: { select: storedMedia },
    },
  });
}

export function getPublicProfile(username: string) {
  return prisma.user.findFirst({
    where: { username, deletedAt: null },
    select: {
      id: true,
      username: true,
      displayName: true,
      role: true,
      isPrivate: true,
      bio: true,
      createdAt: true,
      avatarMedia: { select: storedMedia },
      _count: {
        select: {
          followers: { where: { follower: { deletedAt: null } } },
          following: { where: { followed: { deletedAt: null } } },
        },
      },
    },
  });
}

export function getUserIdByUsername(username: string) {
  return prisma.user.findFirst({ where: { username, deletedAt: null }, select: { id: true, isPrivate: true } });
}

// Google-only accounts are created with a placeholder instead of a password hash.
export const hasPassword = (passwordHash: string) => !passwordHash.startsWith("oauth:");

// What the user sees and changes on their settings page.
export async function getSettings(id: string) {
  const user = await prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: {
      birthday: true,
      isPrivate: true,
      googleSignInEnabled: true,
      passwordHash: true,
      googleIdentity: { select: { email: true } },
      _count: { select: { followRequestsReceived: true } },
    },
  });
  if (!user) return null;
  return {
    birthday: user.birthday ? user.birthday.toISOString().slice(0, 10) : null,
    isPrivate: user.isPrivate,
    hasPassword: hasPassword(user.passwordHash),
    google: {
      linked: user.googleIdentity !== null,
      email: user.googleIdentity?.email ?? null,
      signInEnabled: user.googleSignInEnabled,
    },
    pendingFollowRequests: user._count.followRequestsReceived,
  };
}

// Omitted fields are left as they are; a null birthday clears it. Making an account public approves every
// pending follow request, since anyone can now follow it without asking.
export async function updateSettings(
  id: string,
  changes: { birthday?: Date | null; isPrivate?: boolean; googleSignInEnabled?: boolean },
): Promise<void> {
  await prisma.$transaction(async (transaction) => {
    await transaction.user.update({ where: { id }, data: { ...changes, updatedAt: new Date() } });
    if (changes.isPrivate !== false) return;
    const pending = await transaction.followRequest.findMany({ where: { targetId: id }, select: { requesterId: true } });
    if (!pending.length) return;
    await transaction.userFollow.createMany({
      data: pending.map(({ requesterId }) => ({ followerId: requesterId, followedId: id })),
      skipDuplicates: true,
    });
    await transaction.followRequest.deleteMany({ where: { targetId: id } });
  });
}

// Removes the user's linked Google account. Returns false if none was linked.
export async function unlinkGoogle(userId: string): Promise<boolean> {
  const result = await prisma.googleIdentity.deleteMany({ where: { userId } });
  return result.count === 1;
}

export interface UserPage {
  limit: number;
  after?: string;
}

export function listFollowers(userId: string, page: UserPage) {
  return listUsers({ following: { some: { followedId: userId } } }, page);
}

export function listFollowing(userId: string, page: UserPage) {
  return listUsers({ followers: { some: { followerId: userId } } }, page);
}

function listUsers(filter: Prisma.UserWhereInput, { limit, after }: UserPage) {
  return prisma.user.findMany({
    where: { ...filter, deletedAt: null, ...(after && { username: { gt: after } }) },
    orderBy: { username: "asc" },
    take: limit,
    select: { id: true, username: true, displayName: true, role: true, avatarMedia: { select: storedMedia } },
  });
}

// Omitted fields are left as they are; null clears the bio. Throws Prisma's P2002 if the username is taken.
export async function updateProfile(
  id: string,
  changes: { username?: string; displayName?: string; bio?: string | null },
): Promise<void> {
  await prisma.user.update({ where: { id }, data: { ...changes, updatedAt: new Date() } });
}

export function getPasswordHash(id: string) {
  return prisma.user.findFirst({ where: { id, deletedAt: null }, select: { passwordHash: true } });
}

// Sets a new password and signs out every other session, so a changed password locks out anyone else.
export async function changePassword(id: string, passwordHash: string, keepSessionId: string): Promise<void> {
  await prisma.$transaction([
    prisma.user.update({ where: { id }, data: { passwordHash, updatedAt: new Date() } }),
    prisma.session.updateMany({
      where: { userId: id, revokedAt: null, id: { not: keepSessionId } },
      data: { revokedAt: new Date() },
    }),
  ]);
}

// Sets (or with null, clears) the user's avatar. A new avatar must be their own finished upload of one of
// mimeTypes, not on a post. Returns false if it isn't; otherwise the previous avatar, so it can be deleted.
export async function setAvatar(
  userId: string,
  mediaId: string | null,
  mimeTypes: string[],
): Promise<false | { previous: { id: string; objectKey: string } | null }> {
  return prisma.$transaction(async (transaction) => {
    if (mediaId) {
      const media = await transaction.mediaObject.findFirst({
        where: { id: mediaId, ownerId: userId, uploadStatus: "ready", mimeType: { in: mimeTypes }, postMedia: null },
        select: { id: true },
      });
      if (!media) return false;
    }
    const before = await transaction.user.findUniqueOrThrow({
      where: { id: userId },
      select: { avatarMedia: { select: { id: true, objectKey: true } } },
    });
    await transaction.user.update({ where: { id: userId }, data: { avatarMediaId: mediaId, updatedAt: new Date() } });
    const previous = before.avatarMedia;
    return { previous: previous && previous.id !== mediaId ? previous : null };
  });
}

export function getPasswordHashByEmail(email: string) {
  return prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, accountStatus: "active" },
    select: { id: true, passwordHash: true },
  });
}

export function getUserCredentials(login: string) {
  return prisma.user.findFirst({
    where: {
      accountStatus: "active",
      deletedAt: null,
      OR: [
        { email: { equals: login, mode: "insensitive" } },
        { username: { equals: login, mode: "insensitive" } },
      ],
    },
    select: { id: true, username: true, email: true, displayName: true, isDeveloper: true, role: true, passwordHash: true },
  });
}

export async function deleteUser(id: string): Promise<boolean> {
  const result = await prisma.user.updateMany({
    where: { id, deletedAt: null },
    data: { accountStatus: "deleted", deletedAt: new Date(), updatedAt: new Date() },
  });
  return result.count === 1;
}

// Makes a user an admin, or back to a regular user. Returns false if there's no such user.
// There's no API for this on purpose: run `npm run user:set-role` (scripts/set-role.ts).
export async function setUserRole(username: string, role: UserRole): Promise<boolean> {
  const result = await prisma.user.updateMany({
    where: { username, deletedAt: null },
    data: { role, updatedAt: new Date() },
  });
  return result.count === 1;
}

export async function createSession(
  userId: string,
  tokenHash: string,
  expiresAt: Date,
  deviceName?: string,
): Promise<string> {
  const session = await prisma.session.create({
    data: { id: randomUUID(), userId, tokenHash, expiresAt, deviceName },
    select: { id: true },
  });
  return session.id;
}

export async function revokeSession(id: string, userId: string): Promise<boolean> {
  const result = await prisma.session.updateMany({
    where: { id, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count === 1;
}


export function getActiveSessionByTokenHash(tokenHash: string) {
  return prisma.session.findFirst({
    where: { tokenHash, revokedAt: null, expiresAt: { gt: new Date() } },
    select: {
      id: true,
      expiresAt: true,
      user: {
        select: {
          id: true,
          username: true,
          email: true,
          displayName: true,
          isDeveloper: true,
          role: true,
          accountStatus: true,
          deletedAt: true,
        },
      },
    },
  });
}

export async function revokeSessionByTokenHash(tokenHash: string): Promise<boolean> {
  const result = await prisma.session.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count === 1;
}
