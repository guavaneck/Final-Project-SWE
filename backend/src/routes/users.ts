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
router.get("/:username", users.getPublicProfile);
router.get("/:username/posts", optionalAuth, posts.userFeed);
router.get("/:username/followers", users.getFollowers);
router.get("/:username/following", users.getFollowing);
router.put("/:userId/follow", requireAuth, users.follow);
router.delete("/:userId/follow", requireAuth, users.unfollow);

export default router;
