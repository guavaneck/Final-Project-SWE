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

export function normalizeUsername(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

// A user's profile, with a temporary URL for their avatar.
export async function profileView<T extends { avatarMedia: Parameters<typeof mediaView>[0] | null }>(user: T) {
  const { avatarMedia, ...profile } = user;
  return { ...profile, avatar: avatarMedia ? await mediaView(avatarMedia) : null };
}
