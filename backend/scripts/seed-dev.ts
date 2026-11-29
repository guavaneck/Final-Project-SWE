// Creates or promotes one local developer account without changing other demo data.
// Set DEV_ACCOUNT_PASSWORD in .env to override the local-only default.
import { hashPassword } from "../src/auth/password.js";
import { closeDatabase, createUser, prisma } from "../src/db/index.js";

const username = (process.env.DEV_ACCOUNT_USERNAME ?? "game_dev").trim().toLowerCase();
const email = (process.env.DEV_ACCOUNT_EMAIL ?? "game_dev@example.com").trim().toLowerCase();
const password = process.env.DEV_ACCOUNT_PASSWORD ?? "dev-password";

if (process.env.NODE_ENV === "production" && !process.env.DEV_ACCOUNT_PASSWORD) {
  throw new Error("DEV_ACCOUNT_PASSWORD is required in production");
}
if (!/^[a-z0-9_]{3,32}$/.test(username)) throw new Error("DEV_ACCOUNT_USERNAME is invalid");
if (password.length < 8 || password.length > 128) throw new Error("DEV_ACCOUNT_PASSWORD must be 8-128 characters");

const passwordHash = await hashPassword(password);
const existing = await prisma.user.findUnique({ where: { username }, select: { id: true } });
const user = existing ?? await createUser({ username, email, displayName: "Game Developer", passwordHash });
await prisma.user.update({
  where: { id: user.id },
  data: { email, displayName: "Game Developer", passwordHash, isDeveloper: true, accountStatus: "active", deletedAt: null },
});

console.log(`Developer account ready: ${username}`);
if (!process.env.DEV_ACCOUNT_PASSWORD) console.log("Local password: dev-password");
await closeDatabase();
