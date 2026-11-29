import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { prisma } from "../db/client.js";

const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const YOUTUBE_DATA_URL = "https://www.googleapis.com/youtube/v3";
const YOUTUBE_ANALYTICS_URL = "https://youtubeanalytics.googleapis.com/v2/reports";
const SCOPES = [
  "https://www.googleapis.com/auth/yt-analytics.readonly",
  "https://www.googleapis.com/auth/youtube.readonly",
];
const STATE_LIFETIME_MS = 10 * 60 * 1000;

export class YouTubeServiceError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

function requiredConfig() {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI ?? "http://localhost:3000/api/youtube/callback";
  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  if (!clientId || !clientSecret) {
    throw new YouTubeServiceError("YouTube is not configured. Set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET.", 503);
  }
  try {
    new URL(redirectUri);
    new URL(appUrl);
  } catch {
    throw new YouTubeServiceError("GOOGLE_OAUTH_REDIRECT_URI and APP_URL must be valid URLs.", 503);
  }
  return { clientId, clientSecret, redirectUri, appUrl: appUrl.replace(/\/$/, "") };
}

function tokenKey(): Buffer {
  const encoded = process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY;
  if (!encoded) throw new YouTubeServiceError("YouTube is not configured. Set YOUTUBE_TOKEN_ENCRYPTION_KEY.", 503);
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new YouTubeServiceError("YOUTUBE_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.", 503);
  return key;
}

function encryptToken(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
}

function decryptToken(value: string): string {
  const [version, encodedIv, encodedTag, encodedCiphertext] = value.split(".");
  if (version !== "v1" || !encodedIv || !encodedTag || !encodedCiphertext) throw new YouTubeServiceError("Stored YouTube credentials are invalid. Reconnect your channel.", 409);
  try {
    const decipher = createDecipheriv("aes-256-gcm", tokenKey(), Buffer.from(encodedIv, "base64url"));
    decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(encodedCiphertext, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new YouTubeServiceError("Stored YouTube credentials could not be decrypted. Reconnect your channel.", 409);
  }
}

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

async function googleJson(url: string, init: RequestInit, errorMessage: string) {
  const response = await fetch(url, init);
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const googleError = typeof body.error === "string" ? body.error : "";
    throw new YouTubeServiceError(googleError === "invalid_grant" ? "Your YouTube permission expired. Reconnect your channel." : errorMessage, googleError === "invalid_grant" ? 401 : 502);
  }
  return body;
}

async function exchangeAuthorizationCode(code: string) {
  const config = requiredConfig();
  const body = new URLSearchParams({ code, client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: config.redirectUri, grant_type: "authorization_code" });
  return googleJson(GOOGLE_TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body }, "Google could not exchange the authorization code.");
}

async function refreshAccessToken(refreshToken: string) {
  const config = requiredConfig();
  const body = new URLSearchParams({ refresh_token: refreshToken, client_id: config.clientId, client_secret: config.clientSecret, grant_type: "refresh_token" });
  const data = await googleJson(GOOGLE_TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body }, "Google could not refresh the YouTube permission.");
  if (typeof data.access_token !== "string") throw new YouTubeServiceError("Google did not return an access token.");
  return data.access_token;
}

async function googleApi(url: URL, accessToken: string) {
  return googleJson(url.toString(), { headers: { authorization: `Bearer ${accessToken}` } }, "YouTube Analytics could not be loaded.");
}

function rowsToObjects(report: Record<string, unknown>) {
  const headers = Array.isArray(report.columnHeaders) ? report.columnHeaders : [];
  const keys = headers.map((header) => typeof header === "object" && header && typeof (header as Record<string, unknown>).name === "string" ? (header as Record<string, string>).name : "");
  const rows = Array.isArray(report.rows) ? report.rows : [];
  return rows.map((row) => {
    const cells = Array.isArray(row) ? row : [];
    return Object.fromEntries(keys.map((key, index) => [key, cells[index] ?? null]));
  });
}

function dateRange(days: number | "all") {
  const today = new Date();
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 1));
  const start = days === "all" ? new Date("2005-02-14T00:00:00.000Z") : new Date(end);
  if (days !== "all") start.setUTCDate(start.getUTCDate() - days + 1);
  return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
}

function reportUrl(params: Record<string, string>) {
  const url = new URL(YOUTUBE_ANALYTICS_URL);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url;
}

async function videoTitles(videoRows: Record<string, unknown>[], accessToken: string) {
  const ids = [...new Set(videoRows.map((row) => row.video).filter((id): id is string => typeof id === "string"))];
  if (!ids.length) return new Map<string, string>();
  const url = new URL(`${YOUTUBE_DATA_URL}/videos`);
  url.search = new URLSearchParams({ part: "snippet", id: ids.join(",") }).toString();
  const data = await googleApi(url, accessToken);
  const items = Array.isArray(data.items) ? data.items : [];
  return new Map(items.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const value = item as Record<string, unknown>;
    const snippet = value.snippet as Record<string, unknown> | undefined;
    return typeof value.id === "string" && typeof snippet?.title === "string" ? [[value.id, snippet.title] as const] : [];
  }));
}

export async function startYouTubeAuthorization(userId: string) {
  const config = requiredConfig();
  // Validate this before sending the user to Google, so a server missing its
  // encryption key never accepts a permission it cannot safely persist.
  tokenKey();
  const state = randomBytes(32).toString("base64url");
  const now = new Date();
  await prisma.youtubeOAuthState.deleteMany({ where: { OR: [{ userId }, { expiresAt: { lte: now } }] } });
  await prisma.youtubeOAuthState.create({ data: { id: randomUUID(), stateHash: digest(state), userId, expiresAt: new Date(now.getTime() + STATE_LIFETIME_MS) } });
  const url = new URL(GOOGLE_AUTHORIZE_URL);
  url.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code", scope: SCOPES.join(" "), access_type: "offline", prompt: "consent", include_granted_scopes: "true", state }).toString();
  return url.toString();
}

export async function completeYouTubeAuthorization(code: string, state: string) {
  const oauthState = await prisma.youtubeOAuthState.findUnique({ where: { stateHash: digest(state) } });
  if (!oauthState || oauthState.expiresAt <= new Date()) {
    if (oauthState) await prisma.youtubeOAuthState.delete({ where: { id: oauthState.id } });
    throw new YouTubeServiceError("This YouTube connection request has expired. Start again from Creator analytics.", 400);
  }
  await prisma.youtubeOAuthState.delete({ where: { id: oauthState.id } });
  const token = await exchangeAuthorizationCode(code);
  if (typeof token.access_token !== "string") throw new YouTubeServiceError("Google did not return an access token.");
  const channelUrl = new URL(`${YOUTUBE_DATA_URL}/channels`);
  channelUrl.search = new URLSearchParams({ part: "snippet", mine: "true" }).toString();
  const channels = await googleApi(channelUrl, token.access_token);
  const channel = Array.isArray(channels.items) ? channels.items[0] as Record<string, unknown> | undefined : undefined;
  const snippet = channel?.snippet as Record<string, unknown> | undefined;
  const thumbnails = snippet?.thumbnails as Record<string, Record<string, unknown>> | undefined;
  const thumbnail = thumbnails?.high ?? thumbnails?.medium ?? thumbnails?.default;
  if (!channel || typeof channel.id !== "string" || !snippet || typeof snippet.title !== "string") throw new YouTubeServiceError("No YouTube channel is available for this Google account.", 422);
  const previous = await prisma.youtubeConnection.findUnique({ where: { userId: oauthState.userId } });
  const refreshToken = typeof token.refresh_token === "string" ? token.refresh_token : previous ? decryptToken(previous.refreshTokenEncrypted) : null;
  if (!refreshToken) throw new YouTubeServiceError("Google did not return a refresh token. Revoke this app in Google and try again.", 502);
  const channelId = channel.id;
  const channelTitle = snippet.title;
  const channelThumbnailUrl = typeof thumbnail?.url === "string" ? thumbnail.url : null;
  const refreshTokenEncrypted = encryptToken(refreshToken);
  const grantedScopes = typeof token.scope === "string" ? token.scope : SCOPES.join(" ");
  await prisma.$transaction(async (tx) => {
    // A fresh Google authorization proves control of this channel. If it was
    // previously linked to another local account (for example via Google
    // sign-in), move the single channel connection to the account that asked
    // to connect it now.
    const previousOwner = await tx.youtubeConnection.findUnique({ where: { channelId } });
    if (previousOwner && previousOwner.userId !== oauthState.userId) {
      await tx.youtubeConnection.delete({ where: { userId: previousOwner.userId } });
    }
    await tx.youtubeConnection.upsert({
      where: { userId: oauthState.userId },
      create: { userId: oauthState.userId, channelId, channelTitle, channelThumbnailUrl, refreshTokenEncrypted, grantedScopes },
      update: { channelId, channelTitle, channelThumbnailUrl, refreshTokenEncrypted, grantedScopes, connectedAt: new Date() },
    });
  });
}

export async function getYouTubeConnectionStatus(userId: string) {
  const connection = await prisma.youtubeConnection.findUnique({ where: { userId }, select: { channelId: true, channelTitle: true, channelThumbnailUrl: true, connectedAt: true, lastSyncedAt: true } });
  return connection ? { connected: true, channel: connection } : { connected: false };
}

export async function disconnectYouTube(userId: string) {
  const connection = await prisma.youtubeConnection.findUnique({ where: { userId } });
  if (!connection) return false;
  try {
    await fetch(GOOGLE_REVOKE_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: decryptToken(connection.refreshTokenEncrypted) }) });
  } finally {
    await prisma.youtubeConnection.delete({ where: { userId } });
  }
  return true;
}

export async function getYouTubeAnalytics(userId: string, days: number | "all") {
  const connection = await prisma.youtubeConnection.findUnique({ where: { userId } });
  if (!connection) throw new YouTubeServiceError("Connect a YouTube channel first.", 404);
  const accessToken = await refreshAccessToken(decryptToken(connection.refreshTokenEncrypted));
  const { startDate, endDate } = dateRange(days);
  const base = { ids: "channel==MINE", startDate, endDate };
  const [overview, videos, trafficSources, geography] = await Promise.all([
    googleApi(reportUrl({ ...base, metrics: "views,estimatedMinutesWatched,averageViewDuration,likes,subscribersGained,subscribersLost" }), accessToken),
    googleApi(reportUrl({ ...base, dimensions: "video", metrics: "views,estimatedMinutesWatched,averageViewDuration,likes", sort: "-views", maxResults: "10" }), accessToken),
    googleApi(reportUrl({ ...base, dimensions: "insightTrafficSourceType", metrics: "views", sort: "-views", maxResults: "10" }), accessToken),
    googleApi(reportUrl({ ...base, dimensions: "country", metrics: "views", sort: "-views", maxResults: "10" }), accessToken),
  ]);
  const videoRows = rowsToObjects(videos);
  const titles = await videoTitles(videoRows, accessToken);
  await prisma.youtubeConnection.update({ where: { userId }, data: { lastSyncedAt: new Date() } });
  return { channel: { id: connection.channelId, title: connection.channelTitle, thumbnailUrl: connection.channelThumbnailUrl }, range: { startDate, endDate }, overview: rowsToObjects(overview)[0] ?? {}, videos: videoRows.map((row) => ({ ...row, title: typeof row.video === "string" ? titles.get(row.video) ?? null : null })), trafficSources: rowsToObjects(trafficSources), geography: rowsToObjects(geography) };
}

export function youtubeCallbackRedirect(outcome: "connected" | "denied" | "failed") {
  const { appUrl } = requiredConfig();
  const url = new URL("/analytics", appUrl);
  url.searchParams.set("youtube", outcome);
  return url.toString();
}
