import type { Request, Response } from "express";
import * as google from "../services/googleLoginService.js";
import { createSessionToken, hashSessionToken, SESSION_LIFETIME_MS } from "../auth/session.js";
import * as db from "../db/index.js";

function publicUser(user: { id: string; username: string; email: string; displayName: string; isDeveloper: boolean; role: string }) {
  return { id: user.id, username: user.username, email: user.email, displayName: user.displayName, isDeveloper: user.isDeveloper, role: user.role };
}

export async function start(req: Request, res: Response) {
  try { res.json({ authorizationUrl: await google.startGoogleLogin() }); }
  catch (error) { if (error instanceof google.GoogleLoginError) return res.status(error.status).json({ error: error.message }); throw error; }
}

export async function callback(req: Request, res: Response) {
  const code = typeof req.query.code === "string" ? req.query.code : null;
  const state = typeof req.query.state === "string" ? req.query.state : null;
  try {
    if (!code || !state || req.query.error) return res.redirect(302, google.failedLoginRedirect());
    return res.redirect(302, await google.completeGoogleLogin(code, state));
  } catch (error) {
    if (error instanceof google.GoogleEmailInUseError) return res.redirect(302, google.failedLoginRedirect(error.reason));
    console.error("Google sign-in callback failed", error);
    return res.redirect(302, google.failedLoginRedirect());
  }
}

export async function exchange(req: Request, res: Response) {
  const code = typeof req.body?.code === "string" ? req.body.code : "";
  if (!code) return res.status(400).json({ error: "Google sign-in code is required" });
  try {
    const user = await google.consumeGoogleLoginCode(code);
    if (user.accountStatus !== "active" || user.deletedAt) return res.status(401).json({ error: "This account is unavailable" });
    const token = createSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS);
    await db.createSession(user.id, hashSessionToken(token), expiresAt, "Google sign-in");
    res.json({ user: publicUser(user), token, expiresAt });
  } catch (error) { if (error instanceof google.GoogleLoginError) return res.status(error.status).json({ error: error.message }); throw error; }
}
