import { Router } from "express";
import * as auth from "../controller/authController.js";
import * as google from "../controller/googleAuthController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.post("/register", auth.register);
router.post("/login", auth.login);
router.get("/google/start", google.start);
router.post("/google/link", requireAuth, google.startLink);
router.get("/google/callback", google.callback);
router.post("/google/exchange", google.exchange);
router.get("/me", requireAuth, auth.me);
router.post("/logout", requireAuth, auth.logout);

export default router;
