import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword, verifyPassword } from "../src/auth/password.js";
import { createSessionToken, hashSessionToken } from "../src/auth/session.js";

test("passwords are salted, hashed, and verified", async () => {
  const first = await hashPassword("correct horse battery staple");
  const second = await hashPassword("correct horse battery staple");

  assert.notEqual(first, second);
  assert.equal(await verifyPassword("correct horse battery staple", first), true);
  assert.equal(await verifyPassword("wrong password", first), false);
  assert.equal(await verifyPassword("anything", "not-a-valid-hash"), false);
});

test("session tokens are random and stored only as deterministic hashes", () => {
  const first = createSessionToken();
  const second = createSessionToken();

  assert.notEqual(first, second);
  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(hashSessionToken(first), hashSessionToken(first));
  assert.notEqual(hashSessionToken(first), first);
  assert.notEqual(hashSessionToken(first), hashSessionToken(second));
});

test("birthdays must be real dates between 1900 and today", async () => {
  // userService imports the database client, which needs a URL to load. This test never queries it.
  process.env.DATABASE_URL ??= "postgresql://unused@localhost/unused";
  const { parseBirthday } = await import("../src/services/userService.js");
  const today = new Date("2026-12-10T15:00:00Z");
  assert.deepEqual(parseBirthday("2001-04-30", today), { birthday: new Date("2001-04-30T00:00:00Z") });
  assert.deepEqual(parseBirthday("2000-02-29", today), { birthday: new Date("2000-02-29T00:00:00Z") }, "leap day");
  assert.deepEqual(parseBirthday("2026-12-10", today), { birthday: new Date("2026-12-10T00:00:00Z") }, "today");
  assert.deepEqual(parseBirthday(null, today), { birthday: null });
  assert.deepEqual(parseBirthday("", today), { birthday: null });

  for (const bad of ["2001-02-30", "2001-13-01", "1999-02-29"]) {
    assert.deepEqual(parseBirthday(bad, today), { error: "birthday must be a real date" }, bad);
  }
  for (const bad of ["2026-12-11", "1899-12-31"]) {
    assert.deepEqual(parseBirthday(bad, today), { error: "birthday must be between 1900 and today" }, bad);
  }
  for (const bad of ["04/30/2001", "2001-4-30", 20010430, true, "2001-04-30T00:00:00Z"]) {
    assert.ok("error" in parseBirthday(bad, today), String(bad));
  }
});
