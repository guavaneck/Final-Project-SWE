import assert from "node:assert/strict";
import { after, test } from "node:test";
import {
  closeDatabase,
  createComment,
  createCommunity,
  createPost,
  createUser,
  deleteComment,
  deletePost,
  followUser,
  getPostVoteSummary,
  getPostVotes,
  getPostById,
  getPostByPublicId,
  getCommentVoteSummary,
  getMembershipSummary,
  joinCommunity,
  leaveCommunity,
  listCommunityPosts,
  listHomeFeed,
  listJoinedCommunityIds,
  prisma,
  setPostVote,
  setCommentVote,
  updateComment,
  updatePost,
  creatorAnalytics,
  recordPostView,
  recordPostShare,
  addModerator,
  banUser,
  canRemoveContent,
  findModeratorPairs,
  isBanned,
  isModerator,
  listBans,
  listModerators,
  listPinnedPosts,
  MAX_PINNED_POSTS,
  pinPost,
  removeModerator,
  unbanUser,
  unpinPost,
  updateCommunity,
  changePassword,
  completeMedia,
  createPendingMedia,
  createSession,
  getActiveSessionByTokenHash,
  getPasswordHash,
  getProfile,
  getPublicProfile,
  getUserIdByUsername,
  listFollowers,
  listFollowing,
  listUserPosts,
  deleteUser,
  setAvatar,
  setUserRole,
  updateProfile,
  setCommunityImage,
  resetCommunityImages,
  getCommunityById,
  findAbandonedMedia,
  deleteUnusedMedia,
} from "../src/db/index.js";
import type { FeedOptions, PageCursor } from "../src/db/index.js";
import { findOrCreateGoogleUser, GoogleEmailInUseError, linkGoogleAccount } from "../src/services/googleLoginService.js";
import {
  approveFollowRequest,
  canViewProfile,
  declineFollowRequest,
  getRelationship,
  getSettings,
  listFollowRequests,
  listSentFollowRequestIds,
  requestFollow,
  unfollowUser,
  unlinkGoogle,
  updateSettings,
} from "../src/db/index.js";

const createdUserIds: string[] = [];
const createdCommunityIds: string[] = [];

after(async () => {
  await prisma.post.deleteMany({ where: { communityId: { in: createdCommunityIds } } });
  await prisma.community.deleteMany({ where: { id: { in: createdCommunityIds } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await closeDatabase();
});

test("core social database functions", async () => {
  const suffix = Date.now().toString();
  const alice = await createUser({
    username: `alice_${suffix}`,
    email: `alice_${suffix}@example.com`,
    passwordHash: "test-hash",
    displayName: "Alice",
  });
  const bob = await createUser({
    username: `bob_${suffix}`,
    email: `bob_${suffix}@example.com`,
    passwordHash: "test-hash",
    displayName: "Bob",
  });
  createdUserIds.push(alice.id, bob.id);

  const community = await createCommunity({
    creatorId: alice.id,
    slug: `general-${suffix}`,
    name: "General",
  });
  createdCommunityIds.push(community.id);

  await joinCommunity(community.id, bob.id);
  await followUser(bob.id, alice.id);

  const post = await createPost({
    authorId: alice.id,
    communityId: community.id,
    postType: "text",
    title: "Hello",
    body: "First post",
  });
  assert.match(post.publicId, /^[0-9A-HJKMNP-TV-Z]{12}$/);
  assert.equal((await getPostByPublicId(post.publicId))?.id, post.id);

  const comment = await createComment(post.id, bob.id, "First reply");
  assert.equal(comment?.depth, 0);
  assert.ok(comment);
  await setCommentVote(comment.id, alice.id, 1);
  assert.deepEqual(await getCommentVoteSummary(comment.id, alice.id), { score: 1, viewerVote: 1 });
  await setCommentVote(comment.id, bob.id, -1);
  await setCommentVote(comment.id, alice.id, -1);
  assert.deepEqual(await getCommentVoteSummary(comment.id, alice.id), { score: -2, viewerVote: -1 });
  await setCommentVote(comment.id, alice.id, 0);
  await setCommentVote(comment.id, bob.id, 0);
  assert.deepEqual(await getCommentVoteSummary(comment.id, alice.id), { score: 0, viewerVote: 0 });
  const reply = await createComment(post.id, alice.id, "Reply to reply", comment?.id);
  assert.equal(reply?.depth, 1);
  assert.ok(reply);

  assert.equal(await updateComment(reply.id, bob.id, "Not mine"), null);
  assert.equal((await updateComment(reply.id, alice.id, "Edited reply"))?.body, "Edited reply");
  assert.equal(await deleteComment(reply.id, bob.id), false);
  assert.equal(await deleteComment(reply.id, alice.id), true);
  assert.equal(await updateComment(reply.id, alice.id, "Too late"), null);
  assert.equal(await createComment(post.id, bob.id, "Reply to deleted", reply.id), null);

  assert.equal(await updatePost(post.id, bob.id, { title: "Not mine" }), null);
  const edited = await updatePost(post.id, alice.id, { body: "Edited body" });
  assert.equal(edited?.title, "Hello");
  assert.equal(edited?.body, "Edited body");

  const second = await createPost({
    authorId: bob.id,
    communityId: community.id,
    postType: "link",
    title: "A link",
    externalUrl: "https://example.com",
  });
  const firstPage = await listCommunityPosts(community.id, { limit: 1 });
  assert.deepEqual(firstPage.map((p) => p.id), [second.id]);
  const secondPage = await listCommunityPosts(community.id, { limit: 1, cursor: firstPage[0] });
  assert.deepEqual(secondPage.map((p) => p.id), [post.id]);
  await deletePost(second.id, bob.id);

  await setPostVote(post.id, bob.id, 1);
  await setPostVote(post.id, bob.id, 1);
  assert.deepEqual(await getPostVoteSummary(post.id, bob.id), { score: 1, viewerVote: 1 });
  await setPostVote(post.id, alice.id, -1);
  assert.deepEqual(await getPostVoteSummary(post.id, alice.id), { score: 0, viewerVote: -1 });
  await setPostVote(post.id, alice.id, 0);
  assert.deepEqual(await getPostVoteSummary(post.id, alice.id), { score: 1, viewerVote: 0 });
  assert.deepEqual(await getPostVotes(bob.id, [post.id]), new Map([[post.id, 1]]));

  assert.equal(await recordPostView(post.id, alice.id), false, "authors do not count as their own views");
  assert.equal(await recordPostView(post.id, bob.id), true);
  assert.equal(await recordPostView(post.id, bob.id), false, "a viewer counts once per UTC day");
  assert.equal(await recordPostShare(post.id, bob.id), true);
  const analytics = await creatorAnalytics(alice.id, 7);
  const postAnalytics = analytics.posts.find((item) => item.id === post.publicId);
  assert.equal(postAnalytics?.views, 1);
  assert.equal(postAnalytics?.shares, 1);
  assert.equal(postAnalytics?.upvotes, 1);
  assert.equal(postAnalytics?.downvotes, 0);
  assert.equal(postAnalytics?.series.length, 7);

  const feed = await listHomeFeed(bob.id);
  assert.equal(feed[0]?.id, post.id);
  assert.equal(await deletePost(post.id, bob.id), false);
  assert.equal(await deletePost(post.id, alice.id), true);
  assert.equal(await getPostById(post.id), null);
});

test("feed sorting", async () => {
  const suffix = `${Date.now()}`;
  const [author, ...voters] = await Promise.all(
    ["writer", "voter1", "voter2", "voter3"].map((name) =>
      createUser({
        username: `${name}_${suffix}`,
        email: `${name}_${suffix}@example.com`,
        passwordHash: "test-hash",
        displayName: name,
      }),
    ),
  );
  createdUserIds.push(author!.id, ...voters.map((v) => v.id));

  const community = await createCommunity({ creatorId: author!.id, slug: `sorted-${suffix}`, name: "Sorted" });
  createdCommunityIds.push(community.id);

  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000);
  const addPost = async (title: string, createdAt: Date, score: number) => {
    const post = await createPost({ authorId: author!.id, communityId: community.id, postType: "text", title, body: "x" });
    await prisma.post.update({ where: { id: post.id }, data: { createdAt } });
    for (const voter of voters.slice(0, score)) await setPostVote(post.id, voter.id, 1);
    return post.id;
  };
  const old = await addPost("Old", hoursAgo(72), 3);
  const mid = await addPost("Mid", hoursAgo(2), 2);
  const tie = await addPost("Tie", hoursAgo(5), 2);
  const fresh = await addPost("Fresh", hoursAgo(0), 0);

  const hotRank = (score: number, createdAt: Date) =>
    Math.sign(score) * Math.log10(Math.max(Math.abs(score), 1)) + createdAt.getTime() / 1000 / 45000;
  for (const post of await listCommunityPosts(community.id)) {
    assert.ok(Math.abs(post.hotRank - hotRank(post.score, post.createdAt)) < 1e-9, `hotRank of ${post.title}`);
  }

  const ids = async (options: FeedOptions) => (await listCommunityPosts(community.id, options)).map((p) => p.id);
  assert.deepEqual(await ids({ sort: "new" }), [fresh, mid, tie, old]);
  assert.deepEqual(await ids({ sort: "top" }), [old, mid, tie, fresh]);
  assert.deepEqual(await ids({ sort: "top", since: hoursAgo(24) }), [mid, tie, fresh]);
  assert.deepEqual(await ids({ sort: "hot" }), [mid, fresh, tie, old]);

  for (const sort of ["new", "top", "hot"] as const) {
    const paged: string[] = [];
    let cursor: PageCursor | undefined;
    for (;;) {
      const [post] = await listCommunityPosts(community.id, { sort, limit: 1, cursor });
      if (!post) break;
      paged.push(post.id);
      cursor = post;
    }
    assert.deepEqual(paged, await ids({ sort }), `paging through ${sort}`);
  }
});

test("community membership", async () => {
  const suffix = `${Date.now()}`;
  const [owner, joiner] = await Promise.all(
    ["owner", "joiner"].map((name) =>
      createUser({
        username: `${name}_${suffix}`,
        email: `${name}_${suffix}@example.com`,
        passwordHash: "test-hash",
        displayName: name,
      }),
    ),
  );
  createdUserIds.push(owner!.id, joiner!.id);

  const community = await createCommunity({ creatorId: owner!.id, slug: `members-${suffix}`, name: "Members" });
  createdCommunityIds.push(community.id);

  assert.deepEqual(await getMembershipSummary(community.id, owner!.id), { memberCount: 1, viewerJoined: true });
  assert.deepEqual(await getMembershipSummary(community.id, joiner!.id), { memberCount: 1, viewerJoined: false });

  await joinCommunity(community.id, joiner!.id);
  await joinCommunity(community.id, joiner!.id);
  assert.deepEqual(await getMembershipSummary(community.id, joiner!.id), { memberCount: 2, viewerJoined: true });
  assert.ok((await listJoinedCommunityIds(joiner!.id)).includes(community.id));

  assert.equal(await leaveCommunity(community.id, joiner!.id), true);
  assert.equal(await leaveCommunity(community.id, joiner!.id), false);
  assert.deepEqual(await getMembershipSummary(community.id, joiner!.id), { memberCount: 1, viewerJoined: false });
  assert.ok(!(await listJoinedCommunityIds(joiner!.id)).includes(community.id));

  // Leaving does not take away the moderator role.
  assert.equal(await leaveCommunity(community.id, owner!.id), true);
  assert.deepEqual(await getMembershipSummary(community.id, owner!.id), { memberCount: 0, viewerJoined: false });
  assert.equal(await isModerator(community.id, owner!.id), true);
});

test("community moderation", async () => {
  const suffix = `${Date.now()}`;
  const [mod, member, other] = await Promise.all(
    ["mod", "member", "other"].map((name) =>
      createUser({
        username: `${name}_${suffix}`,
        email: `${name}_${suffix}@example.com`,
        passwordHash: "test-hash",
        displayName: name,
      }),
    ),
  );
  createdUserIds.push(mod!.id, member!.id, other!.id);

  const community = await createCommunity({ creatorId: mod!.id, slug: `modded-${suffix}`, name: "Modded" });
  createdCommunityIds.push(community.id);

  // The creator is the first moderator, and the last moderator can't be removed.
  assert.equal(await isModerator(community.id, mod!.id), true);
  assert.equal(await isModerator(community.id, member!.id), false);
  assert.equal(await removeModerator(community.id, mod!.id), "last");
  assert.equal(await removeModerator(community.id, member!.id), "missing");

  await addModerator(community.id, other!.id, mod!.id);
  assert.deepEqual((await listModerators(community.id)).map((m) => m.user.id), [mod!.id, other!.id]);
  assert.equal(await removeModerator(community.id, other!.id), "removed");

  const edited = await updateCommunity(community.id, { name: "Renamed", description: "About" });
  assert.equal(edited.name, "Renamed");
  assert.equal((await updateCommunity(community.id, { description: null })).description, null);

  // Moderators can delete anyone's post or comment (authorId null skips the author check).
  const post = await createPost({
    authorId: member!.id,
    communityId: community.id,
    postType: "text",
    title: "Member post",
    body: "Hi",
  });
  const comment = await createComment(post.id, member!.id, "Member comment");
  assert.ok(comment);
  assert.equal(await deleteComment(comment.id, null), true);

  // Pins are limited, and deleting a post unpins it.
  const extra = await Promise.all(
    Array.from({ length: MAX_PINNED_POSTS }, (_, i) =>
      createPost({ authorId: mod!.id, communityId: community.id, postType: "text", title: `Pin ${i}`, body: "x" }),
    ),
  );
  for (const pinned of extra) assert.equal(await pinPost(pinned.id, community.id), true);
  assert.equal(await pinPost(extra[0]!.id, community.id), true, "re-pinning a pinned post is fine");
  assert.equal(await pinPost(post.id, community.id), false, "over the limit");
  await unpinPost(extra[0]!.id);
  assert.equal(await pinPost(post.id, community.id), true);
  assert.equal(await deletePost(post.id, null), true);
  assert.deepEqual(
    (await listPinnedPosts(community.id)).map((p) => p.id).sort(),
    [extra[1]!.id, extra[2]!.id].sort(),
  );

  // Banning removes membership; unbanning lifts the ban.
  await joinCommunity(community.id, member!.id);
  await banUser(community.id, member!.id, mod!.id, "Spam");
  assert.equal(await isBanned(community.id, member!.id), true);
  assert.equal(
    await prisma.communityMembership.count({ where: { communityId: community.id, userId: member!.id } }),
    0,
  );
  assert.deepEqual(
    (await listBans(community.id)).map((ban) => [ban.user.id, ban.reason, ban.bannedBy?.id]),
    [[member!.id, "Spam", mod!.id]],
  );
  assert.equal(await unbanUser(community.id, member!.id), true);
  assert.equal(await unbanUser(community.id, member!.id), false);
  assert.equal(await isBanned(community.id, member!.id), false);
});

test("admins remove content everywhere, moderators only in their communities", async () => {
  const suffix = `${Date.now()}`;
  const [admin, mod, member] = await Promise.all(
    ["admin", "rmod", "rmember"].map((name) =>
      createUser({
        username: `${name}_${suffix}`,
        email: `${name}_${suffix}@example.com`,
        passwordHash: "test-hash",
        displayName: name,
      }),
    ),
  );
  createdUserIds.push(admin!.id, mod!.id, member!.id);

  // Everyone starts as a regular user; only setUserRole makes an admin.
  assert.equal(admin!.role, "user");
  assert.equal(await setUserRole(admin!.username, "admin"), true);
  assert.equal(await setUserRole(`nobody_${suffix}`, "admin"), false);
  const asAdmin = { id: admin!.id, role: "admin" as const };
  const asMod = { id: mod!.id, role: "user" as const };
  const asMember = { id: member!.id, role: "user" as const };

  // The role reaches every request through the session, and the profile shows it.
  const tokenHash = `test-role-${suffix}`;
  await createSession(admin!.id, tokenHash, new Date(Date.now() + 60_000));
  assert.equal((await getActiveSessionByTokenHash(tokenHash))?.user.role, "admin");
  assert.equal((await getProfile(admin!.id))?.role, "admin");

  // mod moderates "theirs" but not "elsewhere"; the admin moderates neither.
  const theirs = await createCommunity({ creatorId: mod!.id, slug: `theirs-${suffix}`, name: "Theirs" });
  const elsewhere = await createCommunity({ creatorId: member!.id, slug: `elsewhere-${suffix}`, name: "Elsewhere" });
  createdCommunityIds.push(theirs.id, elsewhere.id);
  await removeModerator(elsewhere.id, mod!.id);

  assert.equal(await canRemoveContent(theirs.id, asMod), true);
  assert.equal(await canRemoveContent(elsewhere.id, asMod), false);
  assert.equal(await canRemoveContent(theirs.id, asAdmin), true);
  assert.equal(await canRemoveContent(elsewhere.id, asAdmin), true);
  assert.equal(await canRemoveContent(theirs.id, asMember), false);

  // Moderator badges: one lookup answers for a whole page, and only where each person moderates.
  const badges = await findModeratorPairs([
    { communityId: theirs.id, userId: mod!.id },
    { communityId: elsewhere.id, userId: mod!.id },
    { communityId: elsewhere.id, userId: member!.id },
    { communityId: theirs.id, userId: admin!.id },
  ]);
  assert.deepEqual([...badges].sort(), [`${theirs.id}:${mod!.id}`, `${elsewhere.id}:${member!.id}`].sort());
  assert.equal((await findModeratorPairs([])).size, 0);

  // Back to a regular user, the former admin can't any more.
  assert.equal(await setUserRole(admin!.username, "user"), true);
  assert.equal(await canRemoveContent(elsewhere.id, { id: admin!.id, role: (await getProfile(admin!.id))!.role }), false);
});

test("profile settings", async () => {
  const suffix = `${Date.now()}`;
  const user = await createUser({
    username: `carol_${suffix}`,
    email: `carol_${suffix}@example.com`,
    passwordHash: "old-hash",
    displayName: "Carol",
  });
  const other = await createUser({
    username: `dave_${suffix}`,
    email: `dave_${suffix}@example.com`,
    passwordHash: "test-hash",
    displayName: "Dave",
  });
  createdUserIds.push(user.id, other.id);

  // Editing the profile; omitted fields stay, null clears the bio, and taken usernames are rejected.
  await updateProfile(user.id, { displayName: "Caroline", bio: "Hello" });
  let profile = await getProfile(user.id);
  assert.equal(profile?.username, `carol_${suffix}`);
  assert.equal(profile?.displayName, "Caroline");
  assert.equal(profile?.bio, "Hello");
  await updateProfile(user.id, { username: `caroline_${suffix}`, bio: null });
  profile = await getProfile(user.id);
  assert.equal(profile?.username, `caroline_${suffix}`);
  assert.equal(profile?.bio, null);
  await assert.rejects(updateProfile(user.id, { username: other.username }), { code: "P2002" });

  // Changing the password signs out every other session.
  const future = new Date(Date.now() + 60_000);
  const current = await createSession(user.id, `current-${suffix}`, future);
  await createSession(user.id, `other-${suffix}`, future);
  await changePassword(user.id, "new-hash", current);
  assert.equal((await getPasswordHash(user.id))?.passwordHash, "new-hash");
  assert.ok(await getActiveSessionByTokenHash(`current-${suffix}`));
  assert.equal(await getActiveSessionByTokenHash(`other-${suffix}`), null);

  // Avatars must be the user's own finished image upload.
  const upload = (ownerId: string, mimeType: string) =>
    createPendingMedia({ ownerId, bucket: "test", objectKey: `test/${ownerId}/${Math.random()}`, mimeType, sizeBytes: 1 });
  const image = await upload(user.id, "image/png");
  const types = ["image/png", "image/jpeg"];
  assert.equal(await setAvatar(user.id, image.id, types), false, "not finished uploading");
  await completeMedia(image.id, user.id);
  assert.deepEqual(await setAvatar(user.id, image.id, types), { previous: null });
  assert.equal((await getProfile(user.id))?.avatarMedia?.id, image.id);

  const video = await upload(user.id, "video/mp4");
  await completeMedia(video.id, user.id);
  assert.equal(await setAvatar(user.id, video.id, types), false, "videos can't be avatars");
  const theirs = await upload(other.id, "image/png");
  await completeMedia(theirs.id, other.id);
  assert.equal(await setAvatar(user.id, theirs.id, types), false, "someone else's upload");

  // Replacing or clearing the avatar hands back the old one so it can be deleted.
  const second = await upload(user.id, "image/jpeg");
  await completeMedia(second.id, user.id);
  assert.deepEqual(await setAvatar(user.id, second.id, types), {
    previous: { id: image.id, objectKey: image.objectKey },
  });
  assert.deepEqual(await setAvatar(user.id, null, types), {
    previous: { id: second.id, objectKey: second.objectKey },
  });
  assert.equal((await getProfile(user.id))?.avatarMedia, null);

  await prisma.mediaObject.deleteMany({ where: { ownerId: { in: [user.id, other.id] } } });
});

test("community logo and banner", async () => {
  const suffix = `${Date.now()}`;
  const mod = await createUser({
    username: `erin_${suffix}`,
    email: `erin_${suffix}@example.com`,
    passwordHash: "test-hash",
    displayName: "Erin",
  });
  const other = await createUser({
    username: `finn_${suffix}`,
    email: `finn_${suffix}@example.com`,
    passwordHash: "test-hash",
    displayName: "Finn",
  });
  createdUserIds.push(mod.id, other.id);
  const community = await createCommunity({ creatorId: mod.id, slug: `brand_${suffix}`.slice(0, 32), name: "Brand" });
  createdCommunityIds.push(community.id);

  const types = ["image/png"];
  const upload = async (ownerId: string) => {
    const media = await createPendingMedia({ ownerId, bucket: "test", objectKey: `test/${ownerId}/${Math.random()}`, mimeType: "image/png", sizeBytes: 1 });
    await completeMedia(media.id, ownerId);
    return media;
  };

  // A new image must be the uploader's own finished upload.
  const logo = await upload(mod.id);
  const banner = await upload(mod.id);
  const theirs = await upload(other.id);
  assert.equal(await setCommunityImage(community.id, "logo", theirs.id, mod.id, types), false, "someone else's upload");
  assert.deepEqual(await setCommunityImage(community.id, "logo", logo.id, mod.id, types), { previous: null });
  assert.deepEqual(await setCommunityImage(community.id, "banner", banner.id, mod.id, types), { previous: null });
  let stored = await getCommunityById(community.id);
  assert.equal(stored?.logoMedia?.id, logo.id);
  assert.equal(stored?.bannerMedia?.id, banner.id);

  // Images in use are never cleaned up as abandoned uploads, or deleted.
  const farFuture = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  const abandoned = await findAbandonedMedia({ pending: farFuture, failed: farFuture, unattached: farFuture }, 10_000);
  const abandonedIds = new Set(abandoned.map((media) => media.id));
  assert.equal(abandonedIds.has(logo.id), false, "logo isn't abandoned");
  assert.equal(abandonedIds.has(banner.id), false, "banner isn't abandoned");
  assert.equal(await deleteUnusedMedia([logo.id, banner.id]), 0);

  // Replacing an image hands back the old one so it can be deleted.
  const newLogo = await upload(mod.id);
  assert.deepEqual(await setCommunityImage(community.id, "logo", newLogo.id, mod.id, types), {
    previous: { id: logo.id, objectKey: logo.objectKey },
  });

  // Resetting clears both and hands them back.
  const removed = await resetCommunityImages(community.id);
  assert.deepEqual(new Set(removed.map((media) => media.id)), new Set([newLogo.id, banner.id]));
  stored = await getCommunityById(community.id);
  assert.equal(stored?.logoMedia, null);
  assert.equal(stored?.bannerMedia, null);
  assert.deepEqual(await resetCommunityImages(community.id), [], "already at the default look");

  await prisma.mediaObject.deleteMany({ where: { ownerId: { in: [mod.id, other.id] } } });
});

test("public profiles", async () => {
  const suffix = `${Date.now()}`;
  const user = await createUser({
    username: `steve_${suffix}`,
    email: `steve_${suffix}@example.com`,
    passwordHash: "test-hash",
    displayName: "Steve",
    bio: "Hi there",
  });
  createdUserIds.push(user.id);

  assert.deepEqual(await getPublicProfile(user.username), {
    id: user.id,
    username: user.username,
    displayName: "Steve",
    bio: "Hi there",
    role: "user",
    isPrivate: false,
    createdAt: user.createdAt,
    avatarMedia: null,
    _count: { followers: 0, following: 0 },
  });
  assert.equal(await getPublicProfile(`nobody_${suffix}`), null);

  assert.equal(await deleteUser(user.id), true);
  assert.equal(await getPublicProfile(user.username), null);
});

test("followers, following, and a user's posts", async () => {
  const suffix = `${Date.now()}`;
  const user = (name: string) =>
    createUser({ username: `${name}_${suffix}`, email: `${name}_${suffix}@example.com`, passwordHash: "test-hash", displayName: name });
  const star = await user("star");
  const ann = await user("ann");
  const bob = await user("bob");
  const gone = await user("gone");
  createdUserIds.push(star.id, ann.id, bob.id, gone.id);

  for (const fan of [ann, bob, gone]) await followUser(fan.id, star.id);
  await followUser(star.id, ann.id);
  await followUser(star.id, gone.id);
  assert.equal(await deleteUser(gone.id), true);

  const names = (users: { username: string }[]) => users.map((u) => u.username);
  assert.deepEqual(names(await listFollowers(star.id, { limit: 10 })), [ann.username, bob.username]);
  assert.deepEqual(await listFollowers(star.id, { limit: 1 }), [
    { id: ann.id, username: ann.username, displayName: "ann", role: "user", avatarMedia: null },
  ]);
  assert.deepEqual(names(await listFollowers(star.id, { limit: 10, after: ann.username })), [bob.username]);
  assert.deepEqual(names(await listFollowing(star.id, { limit: 10 })), [ann.username]);
  assert.deepEqual((await getPublicProfile(star.username))?._count, { followers: 2, following: 1 });
  assert.deepEqual(await getUserIdByUsername(star.username), { id: star.id, isPrivate: false });
  assert.equal(await getUserIdByUsername(gone.username), null);

  const open = await createCommunity({ creatorId: star.id, slug: `open-${suffix}`, name: "Open" });
  const hidden = await createCommunity({ creatorId: star.id, slug: `hidden-${suffix}`, name: "Hidden", visibility: "private" });
  createdCommunityIds.push(open.id, hidden.id);
  const post = (authorId: string, communityId: string, title: string) =>
    createPost({ authorId, communityId, postType: "text", title, body: "x" });
  const older = await post(star.id, open.id, "Older");
  const newer = await post(star.id, open.id, "Newer");
  await post(star.id, hidden.id, "Private");
  await post(ann.id, open.id, "Someone else's");
  const removed = await post(star.id, open.id, "Removed");
  assert.equal(await deletePost(removed.id, star.id), true);

  assert.deepEqual((await listUserPosts(star.id)).map((p) => p.id), [newer.id, older.id]);
});

test("Google sign-in never takes over an existing account by email", async () => {
  const suffix = `${Date.now()}`;
  const sub = (name: string) => `test-sub-${name}-${suffix}`;

  // Someone registers a password account using an email they don't own.
  const squatter = await createUser({
    username: `squat_${suffix}`,
    email: `victim_${suffix}@example.com`,
    passwordHash: "test-hash",
    displayName: "Squatter",
  });
  createdUserIds.push(squatter.id);

  // The real owner then signs in with Google using that email, in any letter case.
  for (const email of [`victim_${suffix}@example.com`, `Victim_${suffix}@Example.com`]) {
    await assert.rejects(
      findOrCreateGoogleUser({ sub: sub("victim"), email, name: "Victim" }),
      (error) => error instanceof GoogleEmailInUseError && error.status === 409,
    );
  }
  assert.equal(await prisma.googleIdentity.count({ where: { googleSub: sub("victim") } }), 0, "no identity linked");
  assert.equal((await getPasswordHash(squatter.id))?.passwordHash, "test-hash", "squatter account unchanged");

  // A new email gets a new Google-only account, linked in the same write.
  const fresh = await findOrCreateGoogleUser({ sub: sub("fresh"), email: `fresh_${suffix}@example.com`, name: "Fresh" });
  createdUserIds.push(fresh.id);
  assert.notEqual(fresh.id, squatter.id);
  assert.ok(fresh.passwordHash.startsWith("oauth:google:"), "no usable password");
  const identity = await prisma.googleIdentity.findUnique({ where: { googleSub: sub("fresh") } });
  assert.equal(identity?.userId, fresh.id);

  // Signing in again with the same Google ID returns the same account, even after a rename.
  await updateProfile(fresh.id, { username: `renamed_${suffix}`.slice(0, 32) });
  assert.equal((await findOrCreateGoogleUser({ sub: sub("fresh"), email: `fresh_${suffix}@example.com`, name: "Fresh" })).id, fresh.id);

  // Two first-time sign-ins racing for the same Google ID end up on one account.
  const [a, b] = await Promise.all([0, 1].map(() =>
    findOrCreateGoogleUser({ sub: sub("race"), email: `race_${suffix}@example.com`, name: "Race" })));
  createdUserIds.push(a!.id);
  assert.equal(a!.id, b!.id);
  assert.equal(await prisma.user.count({ where: { email: `race_${suffix}@example.com` } }), 1);
});

test("private accounts: follow requests and mutual-only visibility", async () => {
  const suffix = `${Date.now()}`;
  const make = (name: string) => createUser({
    username: `${name}_${suffix}`.slice(0, 32),
    email: `${name}_${suffix}@example.com`,
    passwordHash: "test-hash",
    displayName: name,
  });
  const [owner, fan, friend, stranger] = await Promise.all([make("pv_owner"), make("pv_fan"), make("pv_friend"), make("pv_stranger")]);
  createdUserIds.push(owner.id, fan.id, friend.id, stranger.id);
  const community = await createCommunity({ creatorId: owner.id, slug: `pv_${suffix}`.slice(0, 32), name: "Private test" });
  createdCommunityIds.push(community.id);
  const post = await createPost({ authorId: owner.id, communityId: community.id, postType: "text", title: "Owner post", body: "hi" });

  // fan already follows before the account goes private, and stays.
  await followUser(fan.id, owner.id);
  await updateSettings(owner.id, { isPrivate: true, birthday: new Date("2001-04-30T00:00:00Z") });
  let settings = await getSettings(owner.id);
  assert.equal(settings?.isPrivate, true);
  assert.equal(settings?.birthday, "2001-04-30");
  assert.ok((await getRelationship(fan.id, owner.id)).following, "existing follower kept");

  // Visibility: owner and mutuals only.
  const ownerRef = { id: owner.id, isPrivate: true };
  assert.equal(await canViewProfile(owner.id, ownerRef), true, "owner");
  assert.equal(await canViewProfile(undefined, ownerRef), false, "logged out");
  assert.equal(await canViewProfile(stranger.id, ownerRef), false, "stranger");
  assert.equal(await canViewProfile(fan.id, ownerRef), false, "one-way follower");
  await followUser(owner.id, fan.id);
  assert.equal(await canViewProfile(fan.id, ownerRef), true, "mutual");
  assert.equal(await canViewProfile(stranger.id, { id: owner.id, isPrivate: false }), true, "public accounts are open");

  // Home feed: a private account's posts reach followers only when mutual.
  const homeIds = async (userId: string) => (await listHomeFeed(userId, { limit: 100 })).map((p) => p.id);
  await followUser(friend.id, owner.id);
  assert.equal((await homeIds(friend.id)).includes(post.id), false, "one-way follower doesn't see it");
  assert.equal((await homeIds(fan.id)).includes(post.id), true, "mutual sees it");

  // Requests: pending until approved or declined; unfollowing cancels one.
  await unfollowUser(friend.id, owner.id);
  await requestFollow(friend.id, owner.id);
  await requestFollow(stranger.id, owner.id);
  await requestFollow(stranger.id, owner.id); // idempotent
  assert.deepEqual((await listFollowRequests(owner.id)).map((r) => r.requester.id), [friend.id, stranger.id]);
  assert.deepEqual(await listSentFollowRequestIds(stranger.id), [owner.id]);
  assert.equal((await getSettings(owner.id))?.pendingFollowRequests, 2);
  assert.equal(await approveFollowRequest(owner.id, friend.id), true);
  assert.equal(await approveFollowRequest(owner.id, friend.id), false, "already handled");
  assert.ok((await getRelationship(friend.id, owner.id)).following);
  assert.equal(await declineFollowRequest(owner.id, stranger.id), true);
  assert.equal((await getRelationship(stranger.id, owner.id)).following, false);
  await requestFollow(stranger.id, owner.id);
  assert.equal(await unfollowUser(stranger.id, owner.id), true, "cancels the request");
  assert.deepEqual(await listSentFollowRequestIds(stranger.id), []);

  // Going public approves whatever is still pending.
  await requestFollow(stranger.id, owner.id);
  await updateSettings(owner.id, { isPrivate: false });
  assert.ok((await getRelationship(stranger.id, owner.id)).following, "pending request approved");
  assert.equal((await listFollowRequests(owner.id)).length, 0);

  // Clearing the birthday.
  await updateSettings(owner.id, { birthday: null });
  settings = await getSettings(owner.id);
  assert.equal(settings?.birthday, null);
});

test("Google linking, unlinking, and the sign-in switch", async () => {
  const suffix = `${Date.now()}`;
  const make = (name: string) => createUser({
    username: `${name}_${suffix}`.slice(0, 32),
    email: `${name}_${suffix}@example.com`,
    passwordHash: "scrypt:salt:hash",
    displayName: name,
  });
  const [alice, bob] = await Promise.all([make("gl_alice"), make("gl_bob")]);
  createdUserIds.push(alice.id, bob.id);
  const sub = (name: string) => `test-link-${name}-${suffix}`;

  assert.equal((await getSettings(alice.id))?.google.linked, false);
  assert.equal((await getSettings(alice.id))?.hasPassword, true);
  await updateSettings(alice.id, { googleSignInEnabled: false });

  // Linking turns Google sign-in back on.
  assert.equal(await linkGoogleAccount(alice.id, { sub: sub("alice"), email: "alice@gmail.example" }), "linked");
  let google = (await getSettings(alice.id))?.google;
  assert.deepEqual(google, { linked: true, email: "alice@gmail.example", signInEnabled: true });
  assert.equal(await linkGoogleAccount(alice.id, { sub: sub("alice"), email: "alice@gmail.example" }), "linked", "relinking is fine");

  // The same Google account can't go to a second user, and a user can't hold two.
  assert.equal(await linkGoogleAccount(bob.id, { sub: sub("alice"), email: "alice@gmail.example" }), "taken");
  assert.equal(await linkGoogleAccount(alice.id, { sub: sub("other"), email: "other@gmail.example" }), "already_linked");

  // Signing in with Google finds the linked account, which carries the switch.
  const signedIn = await findOrCreateGoogleUser({ sub: sub("alice"), email: "alice@gmail.example", name: "Alice" });
  assert.equal(signedIn.id, alice.id);
  await updateSettings(alice.id, { googleSignInEnabled: false });
  assert.equal((await findOrCreateGoogleUser({ sub: sub("alice"), email: "alice@gmail.example", name: "Alice" })).googleSignInEnabled, false);

  assert.equal(await unlinkGoogle(alice.id), true);
  assert.equal(await unlinkGoogle(alice.id), false);
  google = (await getSettings(alice.id))?.google;
  assert.equal(google?.linked, false);

  // Google-only accounts report no password.
  const googleOnly = await findOrCreateGoogleUser({ sub: sub("only"), email: `gonly_${suffix}@example.com`, name: "Only" });
  createdUserIds.push(googleOnly.id);
  assert.equal((await getSettings(googleOnly.id))?.hasPassword, false);
});
