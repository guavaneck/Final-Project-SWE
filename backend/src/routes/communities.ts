// Maps /api/communities URLs to controller functions. Only says which URL + HTTP method runs which function.
// Belongs here: e.g. "GET /api/communities/:communityId/posts runs communityFeed from postController". No logic or database calls.

import { Router } from "express";
import * as posts from "../controller/postController.js";
import * as communities from "../controller/communityController.js";
import { optionalAuth, requireAuth } from "../middleware/auth.js";
import { requireAdmin, requireModerator } from "../middleware/moderation.js";

const router = Router();

router.get("/", optionalAuth, communities.listCommunities);
router.post("/", requireAuth, communities.createCommunity);
// Before /:communityId, which would otherwise match "slug-available".
router.get("/slug-available", communities.checkSlugAvailable);
router.get("/:communityId", optionalAuth, communities.getCommunity);
router.patch("/:communityId", requireAuth, requireModerator, communities.updateCommunity);
router.get("/:communityId/posts", optionalAuth, posts.communityFeed);
router.delete("/:communityId/appearance", requireAuth, requireAdmin, communities.resetCommunityAppearance);
for (const image of ["logo", "banner"] as const) {
  router.put(`/:communityId/${image}`, requireAuth, requireModerator, communities.setCommunityImage(image));
  router.delete(`/:communityId/${image}`, requireAuth, requireModerator, communities.removeCommunityImage(image));
}
router.put("/:communityId/membership", requireAuth, communities.joinCommunity);
router.delete("/:communityId/membership", requireAuth, communities.leaveCommunity);

router.get("/:communityId/moderators", communities.listModerators);
router.put("/:communityId/moderators/:userId", requireAuth, requireModerator, communities.addModerator);
router.delete("/:communityId/moderators/:userId", requireAuth, requireModerator, communities.removeModerator);

router.get("/:communityId/bans", requireAuth, requireModerator, communities.listBans);
router.put("/:communityId/bans/:userId", requireAuth, requireModerator, communities.banUser);
router.delete("/:communityId/bans/:userId", requireAuth, requireModerator, communities.unbanUser);

export default router;
