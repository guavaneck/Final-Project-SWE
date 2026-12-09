import { createCipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { prisma } from "../db/client.js";
import { Prisma } from "../generated/prisma/client.js";

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const CHANNELS_URL = "https://www.googleapis.com/youtube/v3/channels";
const SCOPES = ["openid", "email", "profile", "https://www.googleapis.com/auth/yt-analytics.readonly", "https://www.googleapis.com/auth/youtube.readonly"];
const LIFETIME_MS = 10 * 60 * 1000;

export class GoogleLoginError extends Error {
  constructor(message: string, readonly status = 502) { super(message); }
}

function config() {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_LOGIN_REDIRECT_URI ?? "http://localhost:3000/api/auth/google/callback";
  const appUrl = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  if (!clientId || !clientSecret) throw new GoogleLoginError("Google sign-in is not configured yet.", 503);
  return { clientId, clientSecret, redirectUri, appUrl };
}

function digest(value: string) { return createHash("sha256").update(value).digest("hex"); }

function encryptionKey() {
  const value = process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY;
  const key = value ? Buffer.from(value, "base64") : null;
  if (!key || key.length !== 32) throw new GoogleLoginError("Google sign-in is missing its token encryption key.", 503);
  return key;
}

function encrypt(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const content = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), content.toString("base64url")].join(".");
}

async function googleJson(url: string, init: RequestInit, message: string) {
  const response = await fetch(url, init);
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new GoogleLoginError(message, 502);
  return data;
}

async function uniqueUsername(email: string) {
  const base = email.split("@")[0]!.toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/^_+|_+$/g, "").slice(0, 24) || "google_user";
  for (let attempt = 0; attempt < 20; attempt++) {
    const suffix = attempt ? `_${randomBytes(3).toString("hex")}` : "";
    const username = `${base.slice(0, 32 - suffix.length)}${suffix}`.padEnd(3, "0");
    if (!await prisma.user.findUnique({ where: { username }, select: { id: true } })) return username;
  }
  throw new GoogleLoginError("Could not create a unique username. Try again.", 409);
}

// Thrown when a Google account's email already belongs to a password account. The callback
// turns `reason` into a query parameter so the frontend can explain what happened.
export class GoogleEmailInUseError extends GoogleLoginError {
  readonly reason = "email_in_use";
  constructor() { super("An account with this email already exists. Log in with your username and password.", 409); }
}

// Thrown when the Google account is linked to a user who has turned Google sign-in off in their settings.
export class GoogleSignInDisabledError extends GoogleLoginError {
  readonly reason = "google_disabled";
  constructor() { super("Google sign-in is turned off for this account. Log in with your username and password.", 403); }
}

// Links a Google account to a signed-in user, from their settings. Returns the outcome for the settings page:
// "linked", "taken" (that Google account belongs to another user), or "already_linked" (the user has a
// different Google account linked; they unlink it first).
export async function linkGoogleAccount(userId: string, profile: { sub: string; email: string }) {
  const [bySub, byUser] = await Promise.all([
    prisma.googleIdentity.findUnique({ where: { googleSub: profile.sub }, select: { userId: true } }),
    prisma.googleIdentity.findUnique({ where: { userId }, select: { googleSub: true } }),
  ]);
  if (bySub && bySub.userId !== userId) return "taken";
  if (byUser && byUser.googleSub !== profile.sub) return "already_linked";
  try {
    await prisma.$transaction([
      prisma.googleIdentity.upsert({
        where: { userId },
        create: { userId, googleSub: profile.sub, email: profile.email },
        update: { email: profile.email },
      }),
      prisma.user.update({ where: { id: userId }, data: { googleSignInEnabled: true, updatedAt: new Date() } }),
    ]);
  } catch (error) {
    // Someone else linked this Google account at the same moment.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "taken";
    throw error;
  }
  return "linked";
}

// Signs in the account linked to this Google ID, or creates a new Google-only account.
// It never links to an existing account by email: registration doesn't verify emails, so
// anyone could register someone else's address first and receive their Google sign-in.
export async function findOrCreateGoogleUser(profile: { sub: string; email: string; name: string }) {
  const identity = await prisma.googleIdentity.findUnique({ where: { googleSub: profile.sub }, include: { user: true } });
  if (identity) return identity.user;

  const email = profile.email.trim().toLowerCase();
  const existing = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } });
  if (existing) throw new GoogleEmailInUseError();

  try {
    // One write, so a failure can't leave an unlinked user that blocks this email later.
    return await prisma.user.create({
      data: {
        id: randomUUID(),
        email,
        username: await uniqueUsername(email),
        displayName: profile.name.slice(0, 80) || "Google user",
        passwordHash: `oauth:google:${profile.sub}`,
        googleIdentity: { create: { googleSub: profile.sub, email } },
      },
    });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    // Another request won the race. If it was this same Google account, use what it created.
    const linked = await prisma.googleIdentity.findUnique({ where: { googleSub: profile.sub }, include: { user: true } });
    if (linked) return linked.user;
    throw new GoogleEmailInUseError();
  }
}

async function saveYoutubeChannel(userId: string, accessToken: string, refreshToken: string | null, scope: string | null) {
  const url = new URL(CHANNELS_URL);
  url.search = new URLSearchParams({ part: "snippet", mine: "true" }).toString();
  const data = await googleJson(url.toString(), { headers: { authorization: `Bearer ${accessToken}` } }, "Could not read the YouTube channel.");
  const item = Array.isArray(data.items) ? data.items[0] as Record<string, unknown> | undefined : undefined;
  const snippet = item?.snippet as Record<string, unknown> | undefined;
  if (!item || typeof item.id !== "string" || !snippet || typeof snippet.title !== "string") return false;
  const thumbnails = snippet.thumbnails as Record<string, Record<string, unknown>> | undefined;
  const thumbnail = thumbnails?.high ?? thumbnails?.medium ?? thumbnails?.default;
  const current = await prisma.youtubeConnection.findUnique({ where: { userId } });
  if (!refreshToken && !current) return false;
  const channelId = item.id;
  const channelTitle = snippet.title;
  const channelThumbnailUrl = typeof thumbnail?.url === "string" ? thumbnail.url : null;
  const refreshTokenEncrypted = refreshToken ? encrypt(refreshToken) : current!.refreshTokenEncrypted;
  const grantedScopes = scope ?? SCOPES.join(" ");
  await prisma.$transaction(async (tx) => {
    const previousOwner = await tx.youtubeConnection.findUnique({ where: { channelId } });
    if (previousOwner && previousOwner.userId !== userId) {
      await tx.youtubeConnection.delete({ where: { userId: previousOwner.userId } });
    }
    await tx.youtubeConnection.upsert({
      where: { userId },
      create: { userId, channelId, channelTitle, channelThumbnailUrl, refreshTokenEncrypted, grantedScopes },
      update: { channelId, channelTitle, channelThumbnailUrl, refreshTokenEncrypted, grantedScopes, connectedAt: new Date() },
    });
  });
  return true;
}

// Returns Google's consent URL. With linkUserId, finishing it links Google to that signed-in user instead of
// signing in.
export async function startGoogleLogin(linkUserId?: string) {
  const { clientId, redirectUri } = config();
  encryptionKey();
  const state = randomBytes(32).toString("base64url");
  const now = new Date();
  await prisma.googleLoginOAuthState.deleteMany({ where: { expiresAt: { lte: now } } });
  await prisma.googleLoginOAuthState.create({
    data: { id: randomUUID(), stateHash: digest(state), linkUserId: linkUserId ?? null, expiresAt: new Date(now.getTime() + LIFETIME_MS) },
  });
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: SCOPES.join(" "), access_type: "offline", prompt: "consent", include_granted_scopes: "true", state }).toString();
  return url.toString();
}

// Whether this OAuth state came from linking in settings (so errors can send the user back there).
export async function isLinkState(state: string): Promise<boolean> {
  const record = await prisma.googleLoginOAuthState.findUnique({ where: { stateHash: digest(state) }, select: { linkUserId: true } });
  return Boolean(record?.linkUserId);
}

export async function completeGoogleLogin(code: string, state: string) {
  const record = await prisma.googleLoginOAuthState.findUnique({ where: { stateHash: digest(state) } });
  if (!record || record.expiresAt <= new Date()) throw new GoogleLoginError("Google sign-in request expired. Try again.", 400);
  await prisma.googleLoginOAuthState.delete({ where: { id: record.id } });
  const { clientId, clientSecret, redirectUri, appUrl } = config();
  const token = await googleJson(TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }) }, "Google could not complete sign-in.");
  if (typeof token.access_token !== "string") throw new GoogleLoginError("Google did not return an access token.");
  const rawProfile = await googleJson(USERINFO_URL, { headers: { authorization: `Bearer ${token.access_token}` } }, "Google could not verify the signed-in account.");
  if (typeof rawProfile.sub !== "string" || typeof rawProfile.email !== "string" || rawProfile.email_verified !== true) throw new GoogleLoginError("A verified Google email is required.", 403);

  if (record.linkUserId) {
    const outcome = await linkGoogleAccount(record.linkUserId, { sub: rawProfile.sub, email: rawProfile.email.toLowerCase() });
    if (outcome === "linked") {
      try { await saveYoutubeChannel(record.linkUserId, token.access_token, typeof token.refresh_token === "string" ? token.refresh_token : null, typeof token.scope === "string" ? token.scope : null); }
      catch (error) { console.error("Google linked without YouTube connection", error); }
    }
    return settingsRedirect(outcome);
  }

  const user = await findOrCreateGoogleUser({ sub: rawProfile.sub, email: rawProfile.email.toLowerCase(), name: typeof rawProfile.name === "string" ? rawProfile.name : rawProfile.email });
  if (!user.googleSignInEnabled) throw new GoogleSignInDisabledError();
  let youtubeConnected = false;
  try { youtubeConnected = await saveYoutubeChannel(user.id, token.access_token, typeof token.refresh_token === "string" ? token.refresh_token : null, typeof token.scope === "string" ? token.scope : null); }
  catch (error) { console.error("Google sign-in completed without YouTube connection", error); }
  const handoff = randomBytes(32).toString("base64url");
  await prisma.googleLoginCode.create({ data: { id: randomUUID(), codeHash: digest(handoff), userId: user.id, expiresAt: new Date(Date.now() + LIFETIME_MS) } });
  const redirect = new URL("/", appUrl);
  redirect.searchParams.set("google_login", handoff);
  redirect.searchParams.set("youtube", youtubeConnected ? "connected" : "unavailable");
  return redirect.toString();
}

export async function consumeGoogleLoginCode(code: string) {
  const record = await prisma.googleLoginCode.findUnique({ where: { codeHash: digest(code) }, include: { user: true } });
  if (!record || record.expiresAt <= new Date()) throw new GoogleLoginError("Google sign-in has expired. Try again.", 400);
  await prisma.googleLoginCode.delete({ where: { id: record.id } });
  return record.user;
}

// Where linking from the settings page ends up: /settings?google=<outcome>.
export function settingsRedirect(outcome: string) {
  const url = new URL("/settings", config().appUrl);
  url.searchParams.set("google", outcome);
  return url.toString();
}

export function failedLoginRedirect(reason?: string) {
  const url = new URL("/?google_login=failed", config().appUrl);
  if (reason) url.searchParams.set("reason", reason);
  return url.toString();
}
