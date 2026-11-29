import { Router } from "express";
import { listNativeTiles, resetNativeTile, saveNativeTile } from "../controller/gameAssetController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.get("/tiles", listNativeTiles);
router.put("/tiles/:name", requireAuth, saveNativeTile);
router.delete("/tiles/:name", requireAuth, resetNativeTile);
export default router;
