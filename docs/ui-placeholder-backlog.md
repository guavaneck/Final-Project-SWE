# Forum UI placeholder backlog

Replace temporary visuals and prototype screens with real user data and working controls. Keep intentional defaults for accounts and communities that skip optional images.

## 1. Community pictures and banners

- [ ] Add optional **Community picture** and **Banner** uploads to **Create community**. Show a circular picture preview and a wide banner preview. Let people replace or remove either image before submitting. Keep the name, description, and image choices if creation fails.
- [ ] Save both images with the community. Reuse the existing media upload and validation flow. Accept only ready image uploads owned by the uploader, and let only moderators replace or remove images on an existing community. Update media cleanup so attached community images stay available and replaced images can be collected when unused.
- [ ] Use the saved picture in the community header, left sidebar, and Popular Communities list. Use the saved banner on the community page. Keep one consistent fallback picture and banner treatment for existing communities and for people who create one without images.
- [ ] Add **Edit community** for moderators. Let them update the display name, description, picture, and banner from the community page. The existing moderator-only update route already supports text fields.

**Done when** a moderator can create a community with both images, reload and see them in all the right places, then replace or remove either image.

## 2. Account picture and Settings

- [ ] Show the saved profile picture in the top-right account preview. Profile already supports uploading, changing, and removing an avatar. Reuse that data in the header and keep initials as the fallback. Update the header immediately after a change.
- [ ] Replace the disabled **Settings · Coming soon** item with a working Settings page. Reuse the existing username, display name, bio, avatar, and password forms. Keep one place to edit each setting, with links from Profile where useful.

**Done when** Settings opens from the account menu and changing or removing a picture updates both Profile and the header.

## 3. PICO-8 games

- [ ] Replace the hard-coded test cartridge and prototype copy on the **PICO-8 games** page with real game posts. Let creators publish supported cartridge links through the existing post composer and show each post's actual title, author, and community.
- [ ] Give the player explicit states for play, an unavailable cartridge, and an empty games page. Keep the test cartridge in demo data if it is useful for development.

**Done when** a newly published cartridge appears in the games feed and can be opened and played without a code change or a hard-coded URL.

## 4. Temporary copy and unfinished behavior

- [ ] Search currently filters the posts already loaded in the current feed. Either label it **Search this feed** or add server-side search with paginated results before presenting it as site-wide search.
- [ ] Review loading, empty, and error states on feeds, Analytics, and Popular Communities with both empty and populated accounts. Keep accurate messages such as **No views recorded in this date range**. The all-time analytics range already shows totals and explains which ranges support a daily chart.
- [ ] Check the launch build for demo names, prototype labels, disabled destinations, and broken media. Keep useful input examples and initial-based avatars as deliberate interface states.
