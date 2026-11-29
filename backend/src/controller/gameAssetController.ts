import type { Request, Response } from "express";
import * as db from "../db/index.js";
import { authenticatedUser } from "../middleware/auth.js";

const BUILT_IN_TILES = new Set([
  "tile_grass", "tile_dirt", "tile_brick", "tile_stone", "tile_wood",
  "tile_water", "tile_spikes", "tile_cloud", "tile_moss", "tile_metal",
]);
const ROW = /^[.0-9a-f]{8}$/;

export async function listNativeTiles(_req: Request, res: Response) {
  const tiles = await db.listNativeTileOverrides();
  res.json(Object.fromEntries(tiles.map((tile) => [tile.name, tile.rows])));
}

export async function saveNativeTile(req: Request<{ name: string }>, res: Response) {
  const user = authenticatedUser(req);
  if (!user.isDeveloper) return res.status(403).json({ error: "A developer account is required" });
  if (!BUILT_IN_TILES.has(req.params.name)) return res.status(404).json({ error: "Unknown built-in tile" });
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || rows.length !== 8 || !rows.every((row) => typeof row === "string" && ROW.test(row))) {
    return res.status(400).json({ error: "rows must be eight 8-pixel palette strings" });
  }
  res.json(await db.saveNativeTileOverride(req.params.name, rows, user.id));
}

export async function resetNativeTile(req: Request<{ name: string }>, res: Response) {
  const user = authenticatedUser(req);
  if (!user.isDeveloper) return res.status(403).json({ error: "A developer account is required" });
  if (!BUILT_IN_TILES.has(req.params.name)) return res.status(404).json({ error: "Unknown built-in tile" });
  await db.deleteNativeTileOverride(req.params.name);
  res.status(204).end();
}
