import type { Request, Response } from "express";
import { authenticatedUser } from "../middleware/auth.js";
import * as youtube from "../services/youtubeService.js";

const ranges = { "7d": 7, "30d": 30, "90d": 90, all: "all" } as const;

export async function connect(req: Request, res: Response) {
  try {
    res.json({ authorizationUrl: await youtube.startYouTubeAuthorization(authenticatedUser(req).id) });
  } catch (err) {
    if (err instanceof youtube.YouTubeServiceError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
}

export async function callback(req: Request, res: Response) {
  const error = typeof req.query.error === "string" ? req.query.error : null;
  const code = typeof req.query.code === "string" ? req.query.code : null;
  const state = typeof req.query.state === "string" ? req.query.state : null;
  if (error === "access_denied") return res.redirect(302, youtube.youtubeCallbackRedirect("denied"));
  if (!code || !state) return res.redirect(302, youtube.youtubeCallbackRedirect("failed"));
  try {
    await youtube.completeYouTubeAuthorization(code, state);
    return res.redirect(302, youtube.youtubeCallbackRedirect("connected"));
  } catch (err) {
    console.error("YouTube OAuth callback failed", err);
    return res.redirect(302, youtube.youtubeCallbackRedirect("failed"));
  }
}

export async function status(req: Request, res: Response) {
  res.json(await youtube.getYouTubeConnectionStatus(authenticatedUser(req).id));
}

export async function analytics(req: Request, res: Response) {
  const rawRange = typeof req.query.range === "string" ? req.query.range : "30d";
  const range = ranges[rawRange as keyof typeof ranges];
  if (!range) return res.status(400).json({ error: "range must be 7d, 30d, 90d, or all" });
  try {
    res.json(await youtube.getYouTubeAnalytics(authenticatedUser(req).id, range));
  } catch (err) {
    if (err instanceof youtube.YouTubeServiceError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
}

export async function disconnect(req: Request, res: Response) {
  try {
    await youtube.disconnectYouTube(authenticatedUser(req).id);
    res.status(204).end();
  } catch (err) {
    if (err instanceof youtube.YouTubeServiceError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
}
