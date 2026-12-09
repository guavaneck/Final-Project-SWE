// Business logic for user accounts and profiles. Knows nothing about HTTP (no req/res).
// Belongs here: e.g. the rules for usernames and passwords, and the profile shape the API returns.

import { mediaView } from "./mediaService.js";

export const USERNAME = /^[a-z0-9_]{3,32}$/;
export const USERNAME_RULE = "username must be 3-32 lowercase letters, numbers, or underscores";
export const DISPLAY_NAME_MAX_LENGTH = 80;
export const BIO_MAX_LENGTH = 500;

// Avatars are still images; videos can't be avatars.
export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];

export function validPassword(value: unknown): value is string {
  return typeof value === "string" && value.length >= 8 && value.length <= 128;
}

// Reads a birthday sent as "YYYY-MM-DD". null or "" clears it. It must be a real calendar date,
// not in the future, and no earlier than 1900.
export function parseBirthday(value: unknown, today = new Date()): { birthday: Date | null } | { error: string } {
  if (value === null || value === "") return { birthday: null };
  const match = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  if (!match) return { error: "birthday must be a date like 2001-04-30" };
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return { error: "birthday must be a real date" };
  }
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  if (year < 1900 || date.getTime() > todayUtc) return { error: "birthday must be between 1900 and today" };
  return { birthday: date };
}

export function normalizeUsername(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

// What anyone sees of a private account they can't view: who it is, but none of its details.
export function lockedProfile<T extends { id: string; username: string; displayName: string; role: string; avatarMedia: Parameters<typeof mediaView>[0] | null }>(user: T) {
  const { id, username, displayName, role, avatarMedia } = user;
  return { id, username, displayName, role, avatarMedia, isPrivate: true, locked: true };
}

// A user's profile, with a temporary URL for their avatar.
export async function profileView<T extends { avatarMedia: Parameters<typeof mediaView>[0] | null }>(user: T) {
  const { avatarMedia, ...profile } = user;
  return { ...profile, avatar: avatarMedia ? await mediaView(avatarMedia) : null };
}
