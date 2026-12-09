# Share Square

Share Square is a community forum. People join communities, post text, links, images, videos, and playable PICO-8 games, and vote and comment on each other's posts. Creators get analytics for their posts and their YouTube channel.

**Version 1.0.0.** Release notes are on the [Releases](https://github.com/guavaneck/Final-Project-SWE/releases) page.

## Features

- **Accounts:** register with a username and password or with Google, a profile picture and bio, and a Settings page for the password, birthday, privacy, and Google sign-in.
- **Profiles and following:** public profiles at `/u/<username>` with a user's posts, followers, and following. Private accounts approve follow requests, and only mutual connections see their details.
- **Communities:** create, join, and leave communities at `/c/<name>`. Moderators can pin posts, ban users, and set a logo and banner.
- **Posts:** text, link, image and video, and PICO-8 game posts, with threaded comments and voting.
- **Feeds:** a home feed, community feeds, and profile feeds, sorted by Hot, New, or Top and loaded as you scroll.
- **Search:** search posts and communities, with suggestions while typing and trending searches.
- **Moderation:** per-community moderators and site-wide admins, marked with badges next to their names.
- **Creator analytics:** views, shares, and votes for your posts over time, plus YouTube channel analytics.

To run it on your own computer, follow [Local database](#local-database). To put it online, see [Deploying to Render](#deploying-to-render).

## Local database

The local stack uses PostgreSQL for application data and SeaweedFS for S3-compatible media storage.

1. Create the environment file:

   ```sh
   cp .env.example .env
   ```

2. Replace the example passwords in `.env`.

3. Install the backend dependencies:

   ```sh
   npm --prefix backend install
   ```

4. Start PostgreSQL and object storage:

   ```sh
   docker compose up -d
   ```

5. Apply the database migration:

   ```sh
   npm --prefix backend run db:migrate
   ```

PostgreSQL uses `POSTGRES_PORT`, and the S3-compatible media API uses `S3_PORT`. Their defaults are `5432` and `8333`. The configured `S3_BUCKET` is created automatically.

Prisma owns the schema, generated TypeScript client, and migrations. After changing `backend/prisma/schema.prisma`, create a development migration from the `backend` directory:

```sh
npx prisma migrate dev --name describe_the_change
```

Production and shared environments apply committed migrations with `npm --prefix backend run db:migrate`.

Application database functions are exported from `backend/src/db/index.ts`. API code can import only the operations it needs:

```ts
import { createPost, listHomeFeed } from "./db/index.js";
```

Open Prisma Studio to inspect local data:

```sh
npm --prefix backend run db:studio
```

Run the database integration test while PostgreSQL is running:

```sh
npm --prefix backend run test:db
```

Run the authentication unit tests (no database required):

```sh
npm --prefix backend run test:auth
```

## Deploying to Render

The API server also serves the frontend, so production is one web service plus a PostgreSQL database and an S3-compatible bucket. [`render.yaml`](render.yaml) describes the web service and database for [Render](https://render.com). Media goes to a bucket outside Render; these steps use Cloudflare R2.

1. **Create the bucket.** In Cloudflare, create an R2 bucket and an R2 API token with Object Read & Write access to it. Note the bucket name, access key ID, secret access key, and the S3 endpoint `https://<account-id>.r2.cloudflarestorage.com`.

2. **Allow browser uploads.** Browsers upload straight to the bucket with signed URLs, so the bucket needs a CORS policy (R2 → bucket → Settings → CORS policy). Put in your site's address:

   ```json
   [
     {
       "AllowedOrigins": ["https://share-square.onrender.com"],
       "AllowedMethods": ["GET", "PUT"],
       "AllowedHeaders": ["content-type", "content-length"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

3. **Create the Blueprint.** In Render, choose **New → Blueprint**, connect this repository, and pick the `main` branch. Render reads `render.yaml` and asks for the values marked `sync: false`:

   | Variable | Value |
   |---|---|
   | `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` |
   | `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | From step 1 |
   | `APP_URL` | The site's address, such as `https://share-square.onrender.com` |
   | `GOOGLE_*` | Leave blank to turn off Google login and YouTube, or see below |

   The web service's address is `https://<service-name>.onrender.com`. If Render adds a suffix because the name is taken, update `APP_URL` and the bucket's CORS origin to match.

4. **Deploy.** Every deploy runs `npm --prefix backend ci && npm --prefix backend run build`, then applies migrations with `db:migrate` before starting the server. Pushing to `main` deploys again.

5. **Make an admin.** Sign up on the live site. In Render, open the database's **Connect** menu and copy the **External Database URL**. Then run this from your own checkout (free web services have no Render shell):

   ```sh
   DATABASE_URL='<external-database-url>?sslmode=require' npm --prefix backend run user:set-role -- <username> admin
   ```

   A `DATABASE_URL` set on the command line overrides the one in `.env`.

**Google login and YouTube.** Add `https://<your-domain>/api/auth/google/callback` and `https://<your-domain>/api/youtube/callback` as authorized redirect URIs on the Google Cloud OAuth client, and set them as `GOOGLE_LOGIN_REDIRECT_URI` and `GOOGLE_OAUTH_REDIRECT_URI` along with the client ID and secret. Render generates `YOUTUBE_TOKEN_ENCRYPTION_KEY`; don't change it, or connected accounts must reconnect. While the Google consent screen is in testing, only the test users listed there can sign in with Google.

**Free plan limits.**

- The free web service sleeps after about 15 minutes without traffic, so the first visit afterward takes 30 seconds or more.
- Render's free database expires 30 days after it's created and holds 1 GB. Uploaded PICO-8 games are stored in the database (up to 8 MB each). For a site that needs to last, change the database `plan` in `render.yaml` to a paid one.
- To use another Postgres host, such as Neon, replace the `DATABASE_URL` entry in `render.yaml` with `sync: false` and paste that host's connection string.

**Custom domain.** Add it under the web service's **Settings → Custom Domains**; Render issues the HTTPS certificate. Then update `APP_URL`, the Google redirect URIs, and the bucket's CORS origin.

## YouTube Analytics connection

Creator analytics can connect one YouTube channel per site account using Google's server-side OAuth authorization-code flow. The server requests only `yt-analytics.readonly` and `youtube.readonly`; refresh tokens are AES-256-GCM encrypted at rest and are never returned by the API.

Before using **Connect YouTube**, create a Google Cloud OAuth client of type **Web application**, enable **YouTube Data API v3** and **YouTube Analytics API**, and set the following values in `.env`:

```sh
GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
GOOGLE_OAUTH_REDIRECT_URI=http://localhost:3000/api/youtube/callback
GOOGLE_LOGIN_REDIRECT_URI=http://localhost:3000/api/auth/google/callback
APP_URL=http://localhost:3000
YOUTUBE_TOKEN_ENCRYPTION_KEY=$(openssl rand -base64 32)
```

The redirect URI must be registered exactly in Google Cloud. The Analytics page shows channel-level views, watch time, average view duration, likes, subscriber gains/losses, top videos, traffic sources, and countries. Disconnecting revokes the Google token when possible and always deletes the locally stored encrypted token. Do not use production OAuth until the consent screen, privacy policy, and Google verification requirements are complete.

## API authentication

Authentication uses opaque 30-day sessions. The raw token is returned once by registration or login; the database stores only its SHA-256 hash. Send it on protected requests as `Authorization: Bearer <token>`.

- `POST /api/auth/register` accepts `username`, `email`, `displayName`, `password`, and optional `deviceName`.
- `POST /api/auth/login` accepts `login` (username or email), `password`, and optional `deviceName`.
- `GET /api/auth/me` returns the current user's profile: `id`, `username`, `email`, `displayName`, `bio`, `createdAt`, and `avatar` (an uploaded image with a temporary `url`, or `null`).
- `POST /api/auth/logout` revokes the current session.

## Profile settings

These all act on the current user, and the ones that change the profile return it in the same shape as `GET /api/auth/me`.

- `PATCH /api/users/me` accepts any of `username`, `displayName` (1-80 characters), and `bio` (up to 500 characters). Omitted fields stay the same; `null` or `""` clears `bio`. A taken username returns `409`.
- `PUT /api/users/me/password` accepts `currentPassword` and `newPassword` (8-128 characters). A wrong current password returns `403`. Changing the password logs out every other session; the one making the request stays logged in. Accounts created with Google have no password yet: they set one by sending only `newPassword`.
- `PUT /api/users/me/avatar` accepts `mediaId`: a JPEG, PNG, GIF, or WebP uploaded with `POST /api/media` and completed, and not on a post. Anything else returns `409`. The previous avatar's file is deleted.
- `DELETE /api/users/me/avatar` removes the avatar and deletes its file.

## Account settings

The **Settings** page (`/settings`, in the account menu) holds the password, birthday, privacy, and Google sign-in.

- `GET /api/users/me/settings` returns `birthday` (`"YYYY-MM-DD"` or `null`), `isPrivate`, `hasPassword`, `google: { linked, email, signInEnabled }`, and `pendingFollowRequests`.
- `PATCH /api/users/me/settings` accepts any of `birthday` (`"YYYY-MM-DD"` between 1900 and today, or `null` to clear), `isPrivate`, and `googleSignInEnabled`, and returns the settings. The birthday is never shown to anyone else. Making an account public approves its pending follow requests. Turning Google sign-in off returns `409` if the account has no password, so nobody locks themselves out.
- `POST /api/auth/google/link` returns `{ authorizationUrl }` for Google's consent page. Finishing it links that Google account to the signed-in user and lands on `/settings?google=linked`, or `taken` (linked to another user), `already_linked` (unlink the current one first), or `failed`. When Google sign-in is turned off, signing in with that Google account is refused (`/?google_login=failed&reason=google_disabled`); it never creates a new account.
- `DELETE /api/users/me/google` unlinks Google. It returns `409` if the account has no password, and `404` if nothing is linked.

### Private accounts

A private account's post history, followers, following, bio, join date, and counts are visible only to the owner and to mutual connections (they follow each other). Everyone else gets a locked profile with just the name and avatar, and the app shows a lock icon. Posts the user makes in communities stay visible in those communities, and a private account's posts reach a follower's home feed only when they follow each other.

- `PUT /api/users/:userId/follow` returns `{ "status": "following" }`, or `{ "status": "requested" }` for a private account, which sends a follow request instead. `DELETE` on the same path unfollows or cancels a pending request.
- `GET /api/users/me/follow-requests` lists incoming requests, oldest first, as `{ user, requestedAt }`. `PUT /api/users/me/follow-requests/:userId` approves one (it becomes a follow) and `DELETE` declines it; either returns `404` if there's no such request.
- `GET /api/users/me/follow-requests/sent` returns the IDs of accounts the user is waiting on.

## Public profiles

- `GET /api/users/:username` returns a user's profile, with no login needed: `id`, `username`, `displayName`, `bio`, `createdAt`, `avatar`, `isPrivate`, `locked`, and the follower and following counts as `_count.followers` and `_count.following`. It never includes `email` or the birthday. For a private account the viewer can't see, `locked` is `true` and only `id`, `username`, `displayName`, `role`, `avatar`, and `isPrivate` are sent. `viewer: { following, followsYou, requested }` says how the logged-in user is connected (`null` when logged out or on your own profile). Usernames are matched in any letter case, and random or deleted users return `404`. Deleted accounts aren't counted.
- `GET /api/users/:username/followers` lists the people who follow a user, and `GET /api/users/:username/following` lists the people they follow, with no login needed. Both return `{ "users": [...], "nextCursor": string | null }`: up to 50 users sorted by username, each with `id`, `username`, `displayName`, and `avatar`. For the next page, pass `?cursor=` set to the previous page's `nextCursor`. Deleted accounts are left out, and random or deleted users return `404`. Locked private accounts return `403` with `locked: true`, as does `GET /api/users/:username/posts`.

Creating, editing, or deleting posts and creating comments requires a bearer token. The authenticated user's ID is always used as the author; client-supplied author IDs are ignored. Post responses include both the stable `authorId` ownership key and `author.username` for display.

Post likes are authenticated and idempotent:

- `PUT /api/posts/:postId/like` likes a post.
- `DELETE /api/posts/:postId/like` removes the current user's like.

Both endpoints return `{ "liked": boolean, "likeCount": number }`. Post responses also include the total as `_count.likes`.

Comment likes follow the same authenticated, idempotent contract:

- `PUT /api/posts/:postId/comments/:commentId/like` likes a comment.
- `DELETE /api/posts/:postId/comments/:commentId/like` removes the current user's like.

Both return `{ "liked": boolean, "likeCount": number }`. Comment responses include the total as `_count.likes`.

## Managing posts and comments

Only the author can edit a post or comment. The author, an admin, or a moderator of its community can delete it (see [Moderation](#moderation)). Anyone else gets `403`.

- `POST /api/posts` accepts `communityId`, `postType` (`text`, `link`, `media`, or `pico8`), `title` (1-300 characters), `body`, and `externalUrl`. Text posts need a `body` and can't have an `externalUrl`; link posts need an `http` or `https` `externalUrl`. For playable posts, see [PICO-8 game posts](#pico-8-game-posts).
- `PATCH /api/posts/:postId` accepts any of `title`, `body`, and `externalUrl`. Omitted fields stay the same; `null` or `""` clears `body` or `externalUrl`. The result must still follow the rules for the post's type.
- `DELETE /api/posts/:postId` deletes a post.
- `PATCH /api/posts/:postId/comments/:commentId` accepts `body` and edits a comment. A comment whose `updatedAt` is later than its `createdAt` has been edited.
- `DELETE /api/posts/:postId/comments/:commentId` deletes a comment. It stays in the thread with a `null` body so its replies keep their place, and it can't be replied to.

## Feeds

All three feeds return `{ "posts": [...], "nextCursor": string | null }`. Pass `?limit=` (1-100, default 20) and, for the next page, `?cursor=` set to the previous page's `nextCursor`. `nextCursor` is `null` when there are no more posts.

All three feeds also take `?sort=`:

- `hot` ranks posts by score and age together, using this formula: `hotRank = sign(score) × log10(max(|score|, 1)) + createdAt in seconds / 45000`. A post 12.5 hours newer ranks as high as one with 10 times its score. Post responses include `hotRank`, and the database updates it on every vote.
- `new` lists the newest posts first.
- `top` lists the highest-scoring posts first, and the newest first among ties. Add `?t=` to only include posts from the past `hour`, `day`, `week`, `month`, or `year`, or `all` (the default). Other sorts ignore `t`.

Any other `sort` or `t` returns `400`. Send the same `sort` and `t` with each `cursor`. Votes cast between pages can move a post, so it may show up on two pages or on neither; the frontend skips posts it has already shown.

- `GET /api/posts/feed` (authenticated) lists posts by the current user, by people they follow, and in communities they've joined.
- `GET /api/communities/:communityId/posts` lists a community's posts. The first page (no `cursor`) also has `pinned`: the community's pinned posts, oldest pin first. Pinned posts stay in `posts` too, in their usual place.
- `GET /api/users/:username/posts` lists a user's posts in public communities. Random or deleted users return `404`.

## Communities

- `GET /api/communities` lists public communities with their member counts as `_count.memberships`. When a token is sent, each community also has `viewerJoined` (`true` if the current user is a member); anonymous requests get `false`.
- `POST /api/communities` authenticated accepts `slug`, `name`, and optional `description`. The creator joins automatically and becomes its first moderator.
- `GET /api/communities/slug-available?slug=` says whether a name is free for a new community: `{ slug, available }`, plus `reason` (`invalid` or `taken`) and `error` when it isn't. Names are compared in any letter case. The create form uses it to check the name as it's typed.
- In the app, a community's page is `/c/<slug>` (for example `/c/picotest`). Old `/communities/<id>` links still open and switch to the `/c/` address.
- `PUT /api/communities/:communityId/membership` authenticated joins a community. Private communities and banned users get `403`.
- `DELETE /api/communities/:communityId/membership` (authenticated) leaves a community. Moderators can leave and keep their moderator role.

Joining and leaving are repeatable. Both return `{ "memberCount": number, "viewerJoined": boolean }`, and an unknown community returns `404`.

## Search

Search covers post titles and bodies, and community names, in public communities only. Each word must match, and the last word can be the start of a word, so results appear while typing. All search endpoints need a login.

- `GET /api/search/suggestions?q=` returns up to 4 matching `posts` and `communities` for the search box. With an empty `q`, it returns `trending` (up to 6 searches made by at least 3 people in the past 7 days) and the 3 public communities with the most members.
- `GET /api/search?q=` returns up to 25 matching `posts` (each with `id`, `title`, an `excerpt` of the body, and its `community` name) and up to 10 `communities`, best matches first.
- `POST /api/search` with `{ "q": "..." }` returns the same results and counts the search toward trending. Only searches that appear in a matching post title or community name are counted, and they're forgotten after 7 days.

Searches are up to 120 characters; longer ones return `400`. In the app, results are at `/search`.

## Moderation

There are two kinds of moderation:

- **Admins** are a site-wide role. They can remove any post or comment in every community, including ones they don't belong to. They don't moderate communities otherwise: editing, bans, pins, and moderator lists stay with each community's moderators.
- **Moderators** are per community. They can remove posts and comments only in the communities they moderate, plus everything else below.

Every account's `role` is `user` or `admin`, and login, register, and `GET /api/auth/me` return it. New accounts are `user`. There's no API for changing a role, so nobody can make themselves an admin. From the `backend` directory, run:

```sh
npm run user:set-role -- <username> admin   # or: user, to take it away
```

The change applies on the user's next request; they don't need to log in again.

Each community has one or more moderators. Its creator is the first. There is one moderator level: any moderator can do everything below, including adding and removing other moderators, but a community can't lose its last moderator. Moderator-only endpoints return `403` to everyone else.

- `GET /api/communities/:communityId` (`:communityId` can also be the slug, in any letter case) returns the community, its `moderators`, and `viewer: { isModerator, isBanned }` for the logged-in user (both `false` when logged out).
- `PATCH /api/communities/:communityId` (moderators) accepts any of `name`, `description`, and `visibility` (`public` or `private`). `null` or `""` clears `description`. The slug can't change.
- `PUT /api/communities/:communityId/logo` and `PUT /api/communities/:communityId/banner` (moderators) take a `mediaId`: an image (JPEG, PNG, GIF, or WebP) the moderator uploaded with `POST /api/media` and completed, and not on a post. The replaced image is deleted. `DELETE` on the same paths removes the image. Community responses include `logo` and `banner` (an image with a temporary `url`, or `null` for the default look).
- `DELETE /api/communities/:communityId/appearance` (admins only) resets a community to the default look by deleting its logo and banner, for example when they break the rules. In the app, moderators use **Edit community** on the community page, and admins see **Reset to default** there when a community has custom images.
- `GET /api/communities/:communityId/moderators` lists the moderators.
- `PUT /api/communities/:communityId/moderators/:userId` (moderators) makes a user a moderator. Banned users can't be.
- `DELETE /api/communities/:communityId/moderators/:userId` (moderators) removes a moderator, including yourself. Removing the last one returns `409`.
- `GET /api/communities/:communityId/bans` (moderators) lists banned users, with the `reason` and who banned them.
- `PUT /api/communities/:communityId/bans/:userId` (moderators) bans a user, with an optional `reason` (up to 500 characters). Banned users can't post, comment, or edit their posts and comments in the community, and banning removes them from its members. Moderators can't be banned; remove them as a moderator first.
- `DELETE /api/communities/:communityId/bans/:userId` (moderators) lifts a ban.
- `PUT /api/posts/:postId/pin` and `DELETE /api/posts/:postId/pin` (moderators of the post's community) pin and unpin a post. A community can have up to 3 pinned posts; pinning a fourth returns `409`. Post responses include `pinnedAt`, and deleting a post unpins it.
- `DELETE /api/posts/:postId` and `DELETE /api/posts/:postId/comments/:commentId` also work for admins and moderators of the post's community.
- `GET /api/posts/:postId` includes `viewerCanRemove`: `true` if the logged-in user is an admin or moderates the post's community, so a client can offer to remove other people's posts and comments. It's `false` when logged out.

Run the post validation unit tests (no database required):

```sh
npm --prefix backend run test:posts
```

## PICO-8 game posts

Open **PICO-8 games → Post a game**, or choose **PICO-8 game** in the post composer. Select a community and either upload a web export or paste a Lexaloffle BBS post or widget URL containing `pid`. Lexaloffle decides per cart whether its widget can play inside an embed; links to carts that only play on the BBS are rejected when posting or editing, so every linked game is playable here.

For uploads, run `EXPORT MYGAME.HTML` in PICO-8 and select the generated HTML and JavaScript files together. If you exported with `-W`, include the generated WASM file. Multi-cartridge games can bundle their extra cartridges in the export. The uploader accepts up to 8 files and 8 MB total, with all files at the same folder level. Raw `.p8` and `.p8.png` cartridges need to be exported first. [PICO-8 export manual](https://www.lexaloffle.com/dl/docs/pico-8_manual.html#Web_Applications_)

Games run when a reader selects **Play game**. Uploaded players run in a sandboxed frame, so exports that depend on remote assets or browser storage have limited functionality. Public community game posts also appear at `/game-dev`.

- `POST /api/posts` accepts `postType: "pico8"` with a BBS link in `externalUrl`.
- `POST /api/posts/pico8` accepts an uploaded export with `postType: "pico8"` and `gameFiles`, an array of objects with a filename in `name` and base64 file contents in `data`.
- `GET /api/posts/pico8` lists game posts from public communities and uses the same pagination as other feeds. It defaults to newest first.

## Media uploads

Videos and images are uploaded straight to object storage, not through the API. Uploading is three requests, all authenticated except the `PUT`:

1. `POST /api/media` with `mimeType` and `sizeBytes`. Allowed types are `video/mp4`, `video/webm`, and `video/quicktime` (up to 500 MB), and `image/jpeg`, `image/png`, `image/gif`, and `image/webp` (up to 20 MB). The response has the new `media` (status `pending`) and an `upload` object with a `url`, `method`, and `headers`.
2. `PUT` the file to `upload.url` with the given `Content-Type` header. The URL expires after 15 minutes and only accepts a file of the declared type and size.
3. `POST /api/media/:mediaId/complete`. The API checks the stored file and marks the media `ready`. If the file isn't there yet it returns `409`, and the client can retry. If the file fails a check it returns `422` with the reason, deletes the file, and marks the media `failed`.

The checks on step 3 don't trust the client:

- The stored size and type must match what was declared.
- The contents are read with [ffprobe](https://ffmpeg.org/ffprobe.html) to confirm the file really is the declared type. For example, a PNG renamed to `.mp4`, an MKV declared as WebM, or an MP4 with only audio is rejected.
- Videos and images can be at most 7680x4320 (8K, either orientation), and videos at most 2 hours long.
- ffprobe also provides `width`, `height`, and `durationSeconds`. Rotated phone videos report the size people see.

ffprobe comes with the `@ffprobe-installer/ffprobe` package. Set `FFPROBE_PATH` to use a different one. Animated WebP is checked from its file header, because the bundled ffprobe can't decode it. A video that doesn't state its length (some browser recordings) is accepted with a `null` duration.

`GET /api/media/:mediaId` returns your own upload, including its `uploadStatus` and the `postId` it's attached to.

To post media, create a post with `postType: "media"` and `mediaIds`: 1-4 of your `ready` media IDs, in display order. Each media item can be on only one post. Other post types can't have media.

Post and feed responses include `media`: an array of `{ id, mimeType, sizeBytes, width, height, durationSeconds, url }`. Each `url` is a signed link to the file that expires after an hour, so fetch the post again for a fresh one.

Deleting a post also deletes its media files from storage.

### Cleaning up abandoned uploads

The API server deletes abandoned uploads every 15 minutes (`MEDIA_CLEANUP_INTERVAL_MINUTES`, `0` to turn it off). This covers:

- uploads that were never completed, after an hour
- failed uploads, after an hour
- completed uploads that never went on a post, after a day

Media used as an avatar is never removed. To run the cleanup once, for example from cron:

```sh
npm --prefix backend run media:cleanup
```

Storage settings come from `.env`. `S3_ENDPOINT` is where the API reaches storage, and `S3_PUBLIC_ENDPOINT` is the address browsers use for upload and view URLs. Both default to `http://localhost:$S3_PORT`.

Run the upload validation unit tests (no database, storage, or ffprobe required):

```sh
npm --prefix backend run test:media
```

Stop the services without deleting their data:

```sh
docker compose down
```
