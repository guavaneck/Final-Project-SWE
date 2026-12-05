import { Router } from "express";
import * as search from "../controller/searchController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);
router.get("/suggestions", search.suggestions);
router.get("/", search.results);
router.post("/", search.results);

export default router;
