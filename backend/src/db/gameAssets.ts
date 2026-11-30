import { prisma } from "./client.js";

export function listNativeTileOverrides() {
  return prisma.nativeTileOverride.findMany({
    select: { name: true, rows: true, updatedAt: true },
    orderBy: { name: "asc" },
  });
}

export function saveNativeTileOverride(name: string, rows: string[], updatedById: string) {
  return prisma.nativeTileOverride.upsert({
    where: { name },
    create: { name, rows, updatedById },
    update: { rows, updatedById },
    select: { name: true, rows: true, updatedAt: true },
  });
}

export async function deleteNativeTileOverride(name: string): Promise<boolean> {
  const result = await prisma.nativeTileOverride.deleteMany({ where: { name } });
  return result.count === 1;
}
