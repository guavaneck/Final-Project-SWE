import assert from "node:assert/strict";
import { test } from "node:test";

// postService imports the database client, which needs a URL to load. These tests never query it.
process.env.DATABASE_URL ??= "postgresql://unused@localhost/unused";
const { decodeCursor, encodeCursor, isUuid, parseFeedSort, postPage, validatePostContent } = await import(
  "../src/services/postService.js"
);

const content = { title: "Hello", body: null, externalUrl: null };

test("post content follows the rules for its type", () => {
  assert.equal(validatePostContent("text", { ...content, body: "Hi" }), null);
  assert.equal(validatePostContent("text", content), "Text posts require a body");
  assert.equal(
    validatePostContent("text", { ...content, body: "Hi", externalUrl: "https://example.com" }),
    "Text posts can't have an externalUrl",
  );

  assert.equal(validatePostContent("link", { ...content, externalUrl: "https://example.com" }), null);
  assert.equal(validatePostContent("link", content), "Link posts require an externalUrl");
  assert.equal(
    validatePostContent("link", { ...content, externalUrl: "javascript:alert(1)" }),
    "externalUrl must be an http or https URL",
  );

  assert.equal(validatePostContent("media", content), null);
  assert.match(validatePostContent("media", { ...content, title: "   " }) ?? "", /^title must be/);
  assert.match(validatePostContent("media", { ...content, title: "x".repeat(301) }) ?? "", /^title must be/);
});

test("feed cursors round-trip and reject tampering", () => {
  const post = {
    createdAt: new Date("2026-10-31T12:00:00.000Z"),
    id: "6f1c2a4e-1b2c-4d3e-8f90-123456789abc",
    score: -3,
    hotRank: 39268.12345678901,
  };
  assert.deepEqual(decodeCursor(encodeCursor(post)), post);

  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  assert.equal(decodeCursor("not-a-cursor"), null);
  assert.equal(decodeCursor(encode(["2026-10-31", "not-a-uuid", 0, 0])), null);
  assert.equal(decodeCursor(encode(["yesterday", post.id, 0, 0])), null);
  assert.equal(decodeCursor(encode(["2026-10-31", post.id])), null);
  assert.equal(decodeCursor(encode(["2026-10-31", post.id, 1.5, 0])), null);
  assert.equal(decodeCursor(encode(["2026-10-31", post.id, 1, "hot"])), null);
});

test("feeds sort by hot by default, and only top uses the time range", () => {
  const now = Date.parse("2026-12-03T12:00:00.000Z");
  assert.deepEqual(parseFeedSort(undefined, undefined, now), { sort: "hot" });
  assert.deepEqual(parseFeedSort("new", "week", now), { sort: "new" });
  assert.deepEqual(parseFeedSort("top", undefined, now), { sort: "top" });
  assert.deepEqual(parseFeedSort("top", "all", now), { sort: "top" });
  assert.deepEqual(parseFeedSort("top", "day", now), { sort: "top", since: new Date("2026-12-02T12:00:00.000Z") });
  assert.deepEqual(parseFeedSort("top", "week", now), { sort: "top", since: new Date("2026-11-26T12:00:00.000Z") });

  const badSort = { error: "sort must be one of: hot, new, top" };
  assert.deepEqual(parseFeedSort("best"), badSort);
  assert.deepEqual(parseFeedSort(["top", "new"]), badSort);
  const badRange = { error: "t must be one of: hour, day, week, month, year, all" };
  assert.deepEqual(parseFeedSort("top", "decade"), badRange);
  assert.deepEqual(parseFeedSort("top", "constructor"), badRange);
  assert.deepEqual(parseFeedSort("hot", "decade"), badRange);
});

test("a page gets a nextCursor only when it's full", () => {
  const posts = [
    { createdAt: new Date("2026-10-31T12:00:00.000Z"), id: "6f1c2a4e-1b2c-4d3e-8f90-123456789abc", score: 2, hotRank: 1 },
    { createdAt: new Date("2026-10-30T12:00:00.000Z"), id: "7f1c2a4e-1b2c-4d3e-8f90-123456789abc", score: 1, hotRank: 0 },
  ];
  assert.equal(postPage(posts, 2).nextCursor, encodeCursor(posts[1]!));
  assert.equal(postPage(posts, 3).nextCursor, null);
  assert.equal(postPage([], 20).nextCursor, null);
});

test("isUuid accepts only well-formed UUIDs", () => {
  assert.equal(isUuid("6f1c2a4e-1b2c-4d3e-8f90-123456789abc"), true);
  assert.equal(isUuid("6f1c2a4e"), false);
  assert.equal(isUuid(42), false);
  assert.equal(isUuid(undefined), false);
});

test("widgetPlaysInline tells embeddable PICO-8 widgets from link-out ones", async () => {
  const { widgetPlaysInline } = await import("../src/services/pico8Service.js");
  const inline = `<img style="cursor:pointer" onClick="activate_p8_player('/play/pico8_0207.js', 'celeste_classic_2-5', '/bbs/cposts/ce/celeste_classic_2-5.p8.png');" src="/gfx/play80.png"/>`;
  const linkOut = `<a target="cart_home" href="https://www.lexaloffle.com/bbs/?pid=kod8demo"><img src="/gfx/play80.png"/></a>
    <script>function activate_p8_player(player_url, cart_lid) {}</script>`;
  assert.equal(widgetPlaysInline(inline), true);
  assert.equal(widgetPlaysInline(linkOut), false);
  assert.equal(widgetPlaysInline(""), false);
});
