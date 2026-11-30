import { Router } from "express";
import * as youtube from "../controller/youtubeController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.get("/connect", requireAuth, youtube.connect);
router.get("/callback", youtube.callback);
router.get("/status", requireAuth, youtube.status);
router.get("/analytics", requireAuth, youtube.analytics);
router.delete("/connection", requireAuth, youtube.disconnect);

export default router;
