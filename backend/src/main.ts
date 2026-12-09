// Entry point for the backend: creates the app, plugs in the routers from routes/, and starts the server.
// Belongs here: app setup and listen(), e.g. registering the posts router under /api/posts. No business logic.

import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import postsRouter from "./routes/posts.js";
import authRouter from "./routes/auth.js";
import communitiesRouter from "./routes/communities.js";
import mediaRouter from "./routes/media.js";
import usersRouter from "./routes/users.js";
import analyticsRouter from "./routes/analytics.js";
import gameAssetsRouter from "./routes/gameAssets.js";
import youtubeRouter from "./routes/youtube.js";
import searchRouter from "./routes/search.js";
import { cleanUpAbandonedMedia } from "./services/mediaService.js";
import { deleteExpiredSearches } from "./db/search.js";

const app = express();
const port = Number(process.env.PORT ?? 3000);
const frontendDir = path.resolve(import.meta.dirname, "../../frontend/src");

app.use("/api/posts", postsRouter);
app.use(express.json());
app.use("/frontend/src", express.static(frontendDir));
app.get("/", (_req, res) => {
  res.sendFile(path.join(frontendDir, "index.html"));
});
app.get("/privacy", (_req, res) => {
  res.sendFile(path.join(frontendDir, "privacy.html"));
});
app.get("/game-dev", (_req, res) => {
  res.sendFile(path.join(frontendDir, "index.html"));
});
app.get("/analytics", (_req, res) => {
  res.sendFile(path.join(frontendDir, "index.html"));
});
app.get("/analytics/posts/:postId", (_req, res) => {
  res.sendFile(path.join(frontendDir, "index.html"));
});
app.get("/posts/:postId", (_req, res) => {
  res.sendFile(path.join(frontendDir, "index.html"));
});
app.get(["/popular", "/profile", "/settings", "/search", "/communities/:communityId", "/c/:slug", "/u/:username", "/u/:username/followers", "/u/:username/following"], (_req, res) => {
  res.sendFile(path.join(frontendDir, "index.html"));
});

app.use("/api/auth", authRouter);
app.use("/api/communities", communitiesRouter);
app.use("/api/media", mediaRouter);
app.use("/api/users", usersRouter);
app.use("/api/analytics", analyticsRouter);
app.use("/api/game-assets", gameAssetsRouter);
app.use("/api/youtube", youtubeRouter);
app.use("/api/search", searchRouter);

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

// Express 5 forwards errors thrown in async handlers here.
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  // express.json() reports bad request bodies (malformed JSON, too large, unsupported charset) with a 4xx status.
  // Those are the client's mistake, so pass the status through instead of a 500.
  const { status, type } = err as { status?: unknown; type?: unknown };
  if (typeof status === "number" && status >= 400 && status < 500) {
    const error =
      type === "entity.parse.failed" ? "Request body must be valid JSON"
      : type === "entity.too.large" ? "Request body is too large"
      : "Request body could not be read";
    return res.status(status).json({ error });
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});

const cleanUpSearches = () => deleteExpiredSearches().catch((err) => console.error("Search cleanup failed", err));
cleanUpSearches();
setInterval(cleanUpSearches, 24 * 60 * 60_000).unref();

// Regularly deletes abandoned uploads. MEDIA_CLEANUP_INTERVAL_MINUTES=0 turns this off,
// e.g. when several servers share a database and `npm run media:cleanup` runs from cron instead.
const cleanupMinutes = Number(process.env.MEDIA_CLEANUP_INTERVAL_MINUTES ?? 15);
if (cleanupMinutes > 0) {
  const cleanUp = () =>
    cleanUpAbandonedMedia()
      .then((count) => count && console.log(`Cleaned up ${count} abandoned upload(s)`))
      .catch((err) => console.error("Media cleanup failed", err));
  setTimeout(cleanUp, 10_000).unref();
  setInterval(cleanUp, cleanupMinutes * 60_000).unref();
}
