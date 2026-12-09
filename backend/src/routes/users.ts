// Maps /api/users URLs to controller functions. Only says which URL + HTTP method runs which function.
// Belongs here: e.g. "GET /api/users/:userId runs getUser from a user controller". No logic or database calls.
import { Router } from "express";
import * as posts from "../controller/postController.js";
import * as users from "../controller/userController.js";
import { optionalAuth, requireAuth } from "../middleware/auth.js";

const router = Router();

router.patch("/me", requireAuth, users.updateMe);
router.put("/me/password", requireAuth, users.changePassword);
router.put("/me/avatar", requireAuth, users.setAvatar);
router.delete("/me/avatar", requireAuth, users.removeAvatar);
router.get("/me/following", requireAuth, users.listFollowing);
router.get("/me/settings", requireAuth, users.getSettings);
router.patch("/me/settings", requireAuth, users.updateSettings);
router.delete("/me/google", requireAuth, users.unlinkGoogle);
router.get("/me/follow-requests", requireAuth, users.listFollowRequests);
router.get("/me/follow-requests/sent", requireAuth, users.listSentFollowRequests);
router.put("/me/follow-requests/:userId", requireAuth, users.approveFollowRequest);
router.delete("/me/follow-requests/:userId", requireAuth, users.declineFollowRequest);
router.get("/:username", optionalAuth, users.getPublicProfile);
router.get("/:username/posts", optionalAuth, posts.userFeed);
router.get("/:username/followers", optionalAuth, users.getFollowers);
router.get("/:username/following", optionalAuth, users.getFollowing);
router.put("/:userId/follow", requireAuth, users.follow);
router.delete("/:userId/follow", requireAuth, users.unfollow);

export default router;
