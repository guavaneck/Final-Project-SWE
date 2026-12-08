// Makes a user an admin, or back to a regular user:
//   npm run user:set-role -- <username> <admin|user>
// Admins can remove posts and comments in every community. There's no API for this, so nobody can
// promote themselves; it takes access to the server's database.

import { closeDatabase, setUserRole, UserRole } from "../src/db/index.js";
import { normalizeUsername } from "../src/services/userService.js";

const [rawUsername, role] = process.argv.slice(2);
const roles = Object.values(UserRole);

if (!rawUsername || !roles.includes(role as UserRole)) {
  console.error(`Usage: npm run user:set-role -- <username> <${roles.join("|")}>`);
  process.exitCode = 1;
} else {
  const username = normalizeUsername(rawUsername);
  if (await setUserRole(username, role as UserRole)) {
    console.log(`u/${username} is now ${role === "admin" ? "an admin" : "a regular user"}.`);
    console.log("Their current sessions pick this up on their next request.");
  } else {
    console.error(`No user named u/${username}.`);
    process.exitCode = 1;
  }
}
await closeDatabase();
