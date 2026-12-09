const state = {
    view: 'home',
    communityId: null,
    communitySlug: null,  // the open community's name, for its /c/<name> URL
    postId: null,
    username: null,
    userList: null,
    feedSort: 'hot',
    feedRange: 'all',
    communities: [],
    following: new Set(),
    requested: new Set(),   // private accounts the user has asked to follow, still waiting on
    user: null,
    shellLoaded: false,
    authMode: 'login',
    notice: null,
    success: null,
    replyTo: null,
    commentDraft: '',
    replyDrafts: {},
    draftPostId: null,
  analyticsRange: '30d',
    analyticsPostId: null,
    gameDraft: null,
    nativeTileOverrides: null
};
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const js = (s) => esc(JSON.stringify(String(s)));

const FEED_SORTS = [['hot', 'Hot'], ['new', 'New'], ['top', 'Top']];
const TOP_RANGES = [['hour', 'Past hour'], ['day', 'Today'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year'], ['all', 'All time']];

function timeAgo(t) {
    const mins = Math.floor((Date.now() - t) / 6e4);
    if (mins < 1) return 'now';
    if (mins < 60) return mins + 'm ago';
    const hours = Math.floor(mins / 60);
    if (hours < 24) return hours + 'h ago';
    const days = Math.floor(hours / 24);
    if (days < 30) return days + 'd ago';
    const months = Math.floor(days / 30.4) || 1;
    if (months < 12) return months + 'mo ago';
    return Math.floor(days / 365) + 'y ago';
}



const communityName = (id) =>
    (state.communities.find((c) => c.id === id) || {}).name || String(id).slice(0, 8);

// Badges after a username. admin: site admins, everywhere their name shows.
// modOf: the community name, only when they moderate the community the post or comment is in.
const MOD_SHIELD = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 1 2.5 3v4.2c0 3.4 2.3 6.4 5.5 7.8 3.2-1.4 5.5-4.4 5.5-7.8V3L8 1Z"/></svg>';
function userBadges({ admin = false, modOf = null } = {}) {
    return (admin ? '<span class="user-badge admin-badge" title="Site admin">Admin</span>' : '')
        + (modOf ? `<span class="user-badge mod-badge" role="img" aria-label="Moderator of c/${esc(modOf)}" title="Moderator of c/${esc(modOf)}">${MOD_SHIELD}</span>` : '');
}

const userLink = (name, badges) =>
    `<a class="user-link" href="/u/${esc(encodeURIComponent(name))}" onclick="event.preventDefault(); go('user',{username:${js(name)}})">u/${esc(name)}</a>${userBadges(badges)}`;

// Badges for the author of a post or comment in communityId.
const authorBadges = (badges, communityId) =>
    ({ admin: badges.admin, modOf: badges.mod ? communityName(communityId) : null });

// A community's page: /c/<name>, or by ID when its name isn't known.
const slugFor = (id) => state.communities.find((c) => c.id === id)?.name ?? null;
const communityPath = (id, slug = slugFor(id)) =>
    slug ? `/c/${encodeURIComponent(slug)}` : `/communities/${encodeURIComponent(id)}`;

const communityLink = (id, slug = slugFor(id)) =>
    `<a class="tag" href="${esc(communityPath(id, slug))}" onclick="event.preventDefault(); go('home',{communityId:${js(id)},communitySlug:${js(slug ?? null)}})">c/${esc(slug ?? communityName(id))}</a>`;

function go(view, extra = {}) {
    closeShellMenus();
    if (state.view === 'gameDev' && view !== 'gameDev') stopGame();
    clearUploads();
    resetFeed();
    const next = { view, communityId: null, communitySlug: null, postId: null, postType: null, username: null, userList: null, replyTo: null, analyticsPostId: null, searchQuery: '', searchSubmitted: false, ...extra };
    const path = pathFor(next);
    if (location.pathname + location.search !== path) {
        history.pushState({ inApp: true }, '', path);
        window.scrollTo(0, 0);
    }
    Object.assign(state, next);
    $('q').value = state.searchQuery;
    render();
}

function feedQuery() {
    const params = new URLSearchParams();
    if (state.feedSort !== 'hot') params.set('sort', state.feedSort);
    if (state.feedSort === 'top' && state.feedRange !== 'all') params.set('t', state.feedRange);
    const query = params.toString();
    return query ? '?' + query : '';
}

function pathFor(next) {
    if (next.view === 'search') return `/search?${new URLSearchParams({ q: next.searchQuery })}`;
    if (next.view === 'gameDev') return '/game-dev';
    if (next.view === 'post' && next.postId) return `/posts/${encodeURIComponent(next.postId)}`;
    if (next.view === 'analytics' && next.analyticsPostId) return `/analytics/posts/${encodeURIComponent(next.analyticsPostId)}`;
    if (next.view === 'analytics') return '/analytics';
    if (next.view === 'popular') return '/popular';
    if (next.view === 'profile') return '/profile';
    if (next.view === 'settings') return '/settings';
    if (next.view === 'user' && next.username) return `/u/${encodeURIComponent(next.username)}${next.userList ? '/' + next.userList : ''}`;
    if (next.view === 'newPost') return '/posts/new' + (next.postType === 'pico8' ? '?type=pico8' : '');
    if (next.view === 'newCommunity') return '/communities/new';
    if (next.view === 'home') {
        const slug = next.communitySlug || slugFor(next.communityId);
        if (!next.communityId && !slug) return '/' + feedQuery();
        return communityPath(next.communityId, slug) + feedQuery();
    }
    return '/';
}

function stateFromPath(pathname) {
    if (pathname === '/search') return { view: 'search', communityId: null, postId: null };
    if (pathname === '/') return { view: 'home', communityId: null, postId: null };
    if (pathname === '/game-dev') return { view: 'gameDev', communityId: null, postId: null };
    if (pathname === '/analytics') return { view: 'analytics', communityId: null, postId: null, analyticsPostId: null };
    if (pathname === '/popular') return { view: 'popular', communityId: null, postId: null };
    if (pathname === '/profile') return { view: 'profile', communityId: null, postId: null };
    if (pathname === '/settings') return { view: 'settings', communityId: null, postId: null };
    if (pathname === '/posts/new') return { view: 'newPost', communityId: null, postId: null };
    if (pathname === '/communities/new') return { view: 'newCommunity', communityId: null, postId: null };
    const post = /^\/posts\/([0-9A-HJKMNP-TV-Z]{12})$/i.exec(pathname);
    if (post) return { view: 'post', communityId: null, postId: post[1] };
    const analyticsPost = /^\/analytics\/posts\/([0-9A-HJKMNP-TV-Z]{12})$/i.exec(pathname);
    if (analyticsPost) return { view: 'analytics', communityId: null, postId: null, analyticsPostId: analyticsPost[1] };
    // /c/<name> is the readable address. Old /communities/<id> links still work and are rewritten to it.
    const named = /^\/c\/([a-z0-9_-]{1,64})$/i.exec(pathname);
    if (named) return { view: 'home', communityId: null, communitySlug: named[1].toLowerCase(), postId: null };
    const community = /^\/communities\/([0-9a-f-]{36})$/i.exec(pathname);
    if (community) return { view: 'home', communityId: community[1], postId: null };
    const user = /^\/u\/([a-z0-9_]{3,32})(?:\/(followers|following))?$/i.exec(pathname);
    if (user) return { view: 'user', communityId: null, postId: null, username: user[1].toLowerCase(), userList: user[2]?.toLowerCase() ?? null };
    return null;
}

function syncStateFromLocation() {
    const route = stateFromPath(location.pathname);
    if (!route) {
        history.replaceState({}, '', '/');
        Object.assign(state, { view: 'home', communityId: null, postId: null, replyTo: null });
        return;
    }
    const searchQuery = route.view === 'search' ? (new URLSearchParams(location.search).get('q') ?? '').slice(0, 120).trim() : '';
    const postType = route.view === 'newPost' && new URLSearchParams(location.search).get('type') === 'pico8' ? 'pico8' : null;
    Object.assign(state, { communitySlug: null }, route, { replyTo: null, postType, searchQuery, searchSubmitted: false });
    $('q').value = searchQuery;
    if (route.view === 'home') {
        const params = new URLSearchParams(location.search);
        const pick = (options, value, fallback) => options.some(([v]) => v === value) ? value : fallback;
        state.feedSort = pick(FEED_SORTS, params.get('sort'), 'hot');
        state.feedRange = pick(TOP_RANGES, params.get('t'), 'all');
    }
    if (route.view === 'settings') {
        // Coming back from linking Google in settings.
        const outcome = new URLSearchParams(location.search).get('google');
        if (outcome) {
            if (outcome === 'linked') state.success = 'Google account linked. You can now sign in with Google.';
            else state.notice = outcome === 'taken' ? 'That Google account is already linked to a different user.'
                : outcome === 'already_linked' ? 'A different Google account is already linked. Unlink it first.'
                : 'Google could not be linked. Try again.';
            history.replaceState({}, '', pathFor(route));
        }
    }
    if (route.view === 'analytics') {
        const outcome = new URLSearchParams(location.search).get('youtube');
        if (outcome) {
            state.notice = outcome === 'connected' ? 'YouTube channel connected.'
                : outcome === 'denied' ? 'YouTube connection was cancelled.'
                : 'YouTube could not be connected. Check the server configuration and try again.';
            history.replaceState({}, '', pathFor(route));
        }
    }
}

async function finishGoogleLogin() {
    const params = new URLSearchParams(location.search);
    const code = params.get('google_login');
    if (!code) return;
    history.replaceState({}, '', location.pathname);
    if (code === 'failed') {
        const reason = params.get('reason');
        state.notice = reason === 'email_in_use'
            ? 'An account with this email already exists. Log in with your username and password instead.'
            : reason === 'google_disabled'
            ? 'Google sign-in is turned off for this account. Log in with your username and password.'
            : 'Google sign-in could not be completed. Try again.';
        return;
    }
    try {
        state.user = await api.exchangeGoogleLogin(code);
        const youtube = params.get('youtube');
        state.notice = youtube === 'connected' ? 'Signed in with Google and connected your YouTube channel.' : 'Signed in with Google. No eligible YouTube channel was connected.';
    } catch (err) {
        state.notice = err.message;
    }
}

function noticeView() {
    const msg = state.notice;
    const success = state.success;
    state.notice = null;
    state.success = null;
    return (msg ? `<div class="card error">${esc(msg)}</div>` : '')
        + (success ? `<div class="card success">${esc(success)}</div>` : '');
}

function fail(err) {
    state.notice = err.message;
    render();
}

// A community page is addressed by name (/c/<name>) but loads by ID. Looks up whichever is missing:
// the ID for a /c/<name> address, or the name for an old /communities/<id> one, whose address is then
// rewritten to the readable form. An unknown name goes back home with a notice.
async function resolveCommunityRoute() {
    if (state.view !== 'home') return;
    const slug = state.communitySlug;
    if (slug && !state.communityId) {
        let id = state.communities.find((c) => c.name === slug)?.id;
        if (!id) {
            try { id = (await api.getCommunity(slug)).id; }
            catch (err) { if (err.status !== 404) throw err; }
        }
        if (!id) {
            state.notice = `There's no community called c/${slug}.`;
            state.communitySlug = null;
            history.replaceState({}, '', '/');
            return;
        }
        state.communityId = id;
    } else if (state.communityId && !slug) {
        const found = slugFor(state.communityId)
            ?? (await api.getCommunity(state.communityId).catch(() => null))?.slug;
        if (!found) return;
        state.communitySlug = found;
        history.replaceState(history.state, '', pathFor(state) + location.hash);
    }
}

// Main
let renderCount = 0;
let shownPage = null;

function replaceMain(html) {
    const main = $('main');
    const sortControl = main.querySelector('.feed-sort :focus')?.id;
    main.innerHTML = html;
    if (sortControl) $(sortControl)?.focus({ preventScroll: true });
}

async function render() {
    const current = ++renderCount;
    const main = $('main');
    const loggedIn = api.isLoggedIn();
    updateShell(loggedIn);
    if (!loggedIn) {
        state.user = null;
        state.shellLoaded = false;
        if (state.view !== 'gameDev') {
            shownPage = null;
            main.innerHTML = noticeView() + authView();
            return;
        }
    }

    const pageKey = () => state.view === 'home' ? feedKey() : [state.view, state.communityId, state.postId, state.username, state.searchQuery].join('|');
    let page = pageKey();
    if (page !== shownPage) {
        const heading = state.view === 'home' ? feedHeadingView() : '';
        replaceMain(heading + '<div class="empty" role="status">Loading…</div>');
    }

    try {
        if (loggedIn && (!state.user || !state.shellLoaded)) {
            const [user, communities, following, requested] = await Promise.all([
                state.user || api.getUser(), api.listCommunities(), api.listFollowing(), api.listSentFollowRequests()
            ]);
            if (current !== renderCount) return;
            Object.assign(state, {user, communities, following, requested, shellLoaded: true});
            updateShell(true);
        }
        await resolveCommunityRoute();
        if (current !== renderCount) return;
        page = pageKey();
        const html = await pageView(state.user);
        if (current !== renderCount) return;
        shownPage = page;
        replaceMain(noticeView() + html);
        watchFeedEnd();
    } catch (err) {
        if (current !== renderCount) return;
        shownPage = null;
        if (err.status === 401) {
            state.notice = 'Your session has expired. Please log in again.';
            return render();
        }
        main.innerHTML = noticeView() + `<div class="card error">${esc(err.message)}</div>
        <button class="link" onclick="go('home')">← Back to home</button>`;
    }
}

async function pageView(user) {
    switch (state.view) {
        case 'popular':
        case 'home':         return feedView();
        case 'search':       return searchResultsView();
        case 'post':         return postView(user);
        case 'newPost':      return newPostView();
        case 'newCommunity': return newCommunityView();
        case 'profile':      return profileView(user);
        case 'settings':     return settingsView();
        case 'user':         return userView(user);
        case 'analytics':    return analyticsView();
        case 'gameDev':      return pico8GameDevView();
    }
    return '';
}

// Login and register
function authView() {
    if (state.authMode === 'register') return `
    <div class="card">
    <h2 class="flush">Create an account</h2>
    <label for="regUsername">Username</label>
    <input type="text" id="regUsername" placeholder="3-32 lowercase letters, numbers, or _">
    <label for="regDisplayName">Display name</label>
    <input type="text" id="regDisplayName">
    <label for="regEmail">Email</label>
    <input type="email" id="regEmail">
    <label for="regPassword">Password</label>
    <input type="password" id="regPassword" placeholder="At least 8 characters">
    <div class="row top-gap">
    <button class="primary" onclick="submitRegister()">Register</button>
    <button class="link" onclick="setAuthMode('login')">Already have an account? Log in</button>
    </div>
    <div class="oauth-divider"><span>or</span></div>
    <button class="google-login" onclick="startGoogleLogin()"><span aria-hidden="true">G</span> Continue with Google</button>
    </div>`;
    return `
    <div class="card">
    <h2 class="flush">Log in</h2>
    <label for="loginName">Username or email</label>
    <input type="text" id="loginName">
    <label for="loginPassword">Password</label>
    <input type="password" id="loginPassword">
    <div class="row top-gap">
    <button class="primary" onclick="submitLogin()">Log in</button>
    <button class="link" onclick="setAuthMode('register')">Need an account? Register</button>
    </div>
    <div class="oauth-divider"><span>or</span></div>
    <button class="google-login" onclick="startGoogleLogin()"><span aria-hidden="true">G</span> Continue with Google</button>
    </div>`;
}

function setAuthMode(mode) {
    state.authMode = mode;
    render();
}

async function submitLogin() {
    try {
        await api.login($('loginName').value.trim(), $('loginPassword').value);
        state.user = null;
        render();
    } catch (err) { fail(err); }
}

async function submitRegister() {
    try {
        await api.register({
            username: $('regUsername').value.trim(),
            displayName: $('regDisplayName').value.trim(),
            email: $('regEmail').value.trim(),
            password: $('regPassword').value
        });
        state.user = null;
        render();
    } catch (err) { fail(err); }
}

async function startGoogleLogin() {
    try {
        const {authorizationUrl} = await api.startGoogleLogin();
        location.assign(authorizationUrl);
    } catch (err) { fail(err); }
}

async function logout() {
    try { await api.logout(); } catch (err) { state.notice = err.message; }
    state.user = null;
    state.communities = [];
    state.following = new Set();
    state.requested = new Set();
    go('home');
}
// Feed Area
// The feed loads one page at a time. Loaded pages are kept while you stay on the same feed,
// so re-renders (following, joining, notices) don't throw you back to the first page.
let feed = { key: null, posts: [], nextCursor: null, loading: false, error: null };
let feedObserver = null;
let followList = { key: null, users: [], nextCursor: null };
// The open community's images and whether the viewer moderates it. Kept until the feed resets,
// which also keeps the temporary image URLs fresh.
let communityInfo = null;
let editingCommunityId = null;

const feedKey = () => state.view === 'home'
    ? [state.view, state.communityId, state.feedSort, state.feedSort === 'top' ? state.feedRange : ''].join('|')
    : [state.view, state.username, state.userList].join('|');
const feedOrder = () => ({ sort: state.feedSort, t: state.feedRange });
function loadFeedPage(cursor) {
    if (state.view === 'gameDev') return api.listPico8Posts(cursor);
    if (state.view === 'user') return api.listUserPosts(state.username, cursor);
    return api.listPosts(state.communityId, { ...feedOrder(), cursor });
}

function resetFeed() {
    feedObserver?.disconnect();
    feedObserver = null;
    feed = { key: null, posts: [], nextCursor: null, loading: false, error: null };
    followList = { key: null, users: [], nextCursor: null };
    communityInfo = null;
}

async function feedView(emptyMessage = 'No posts yet.') {
    const key = feedKey();
    const home = state.view === 'home';
    if (feed.key !== key) {
        const current = renderCount;
        const page = state.view === 'popular' ? await api.popularPosts() : await loadFeedPage();
        if (current !== renderCount) return '';
        feed = { key, posts: page.posts, nextCursor: page.nextCursor, loading: false, error: null };
    }
    const empty = home && state.feedSort === 'top' && state.feedRange !== 'all'
        ? 'No posts in this time range.'
        : emptyMessage;
    const list = feed.posts.map((p) => postCard(p)).join('') || `<div class="empty">${empty}</div>`;
    const heading = home ? feedHeadingView(await loadCommunityInfo()) : '';
    return heading + `<div id="feedPosts">${list}</div><div id="feedMore">${feedMoreView()}</div>`;
}

async function loadCommunityInfo() {
    const id = state.communityId;
    if (!id) return null;
    if (communityInfo?.id !== id) {
        try {
            communityInfo = await api.getCommunity(id);
        } catch {
            communityInfo = { id, isModerator: false, logoUrl: null, bannerUrl: null };
        }
    }
    return communityInfo;
}

function feedHeadingView(info) {
    const c = state.communities.find((x) => x.id === state.communityId);
    if (!c) return feedSortView();
    const { logoUrl, bannerUrl } = info ?? c;
    const isModerator = Boolean(info?.isModerator);
    const canReset = Boolean(state.user?.isAdmin && (logoUrl || bannerUrl));
    const header = `<header class="community-banner">
      <div class="community-banner-art${bannerUrl ? ' has-image' : ''}">
        ${bannerUrl ? `<img src="${esc(bannerUrl)}" alt="c/${esc(c.name)} banner">` : ''}
      </div>
      <div class="community-banner-body">
        <div class="community-banner-identity">
          ${logoUrl
            ? `<img class="avatar community-banner-avatar" src="${esc(logoUrl)}" alt="c/${esc(c.name)} logo">`
            : `<span class="avatar community-banner-avatar" aria-hidden="true">${esc(c.name.charAt(0).toUpperCase())}</span>`}
          <h1>${esc(c.title)}</h1>
        </div>
        <div class="row community-banner-actions">
          <button onclick="go('newPost',{communityId:${js(c.id)}})">+ Create post</button>
          <button class="${c.joined ? '' : 'primary'}" onclick="toggleMembership(${js(c.id)})">${c.joined ? 'Leave community' : 'Join community'}</button>
          ${isModerator ? `<button aria-expanded="${editingCommunityId === c.id}" onclick="toggleCommunityEditor()">Edit community</button>` : ''}
          ${canReset ? '<button class="danger" onclick="resetCommunityAppearance()">Reset to default</button>' : ''}
        </div>
      </div>
      ${c.desc ? `<p class="meta">${esc(c.desc)}</p>` : ''}
      ${isModerator && editingCommunityId === c.id ? communityEditorView(logoUrl, bannerUrl) : ''}
    </header>`;
    return header + feedSortView();
}

const COMMUNITY_IMAGE_TYPES = 'image/jpeg,image/png,image/gif,image/webp';

function communityEditorView(logoUrl, bannerUrl) {
    const field = (image, label, url, hint) => `
      <div class="community-editor-field">
        <div><b>${label}</b><div class="meta">${hint}</div></div>
        <div class="row">
          <label class="button" for="community-${image}-file">${url ? `Change ${image}` : `Upload ${image}`}</label>
          <input type="file" id="community-${image}-file" accept="${COMMUNITY_IMAGE_TYPES}" hidden onchange="changeCommunityImage(this, '${image}')">
          ${url ? `<button class="link danger" onclick="removeCommunityImage('${image}')">Remove ${image}</button>` : ''}
        </div>
      </div>`;
    return `<section class="card community-editor" aria-label="Edit community">
      <h3>Edit community</h3>
      ${field('logo', 'Logo', logoUrl, 'Square image, shown beside the community name.')}
      ${field('banner', 'Background banner', bannerUrl, 'Wide image, about 1200 × 200, shown across the top.')}
      <div class="row top-gap">
        <span class="meta" id="communityEditorStatus" role="status"></span>
        <span class="spacer"></span>
        <button onclick="toggleCommunityEditor()">Done</button>
      </div>
    </section>`;
}

function toggleCommunityEditor() {
    editingCommunityId = editingCommunityId === state.communityId ? null : state.communityId;
    render();
}

// Shows new images in the header and the sidebar.
function applyCommunityImages(id, images) {
    if (communityInfo?.id === id) Object.assign(communityInfo, images);
    const c = state.communities.find((x) => x.id === id);
    if (c) Object.assign(c, images);
    render();
}

async function changeCommunityImage(input, image) {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    const id = state.communityId;
    $('communityEditorStatus').textContent = 'Uploading…';
    try {
        const images = await api.setCommunityImage(id, image, file);
        state.success = image === 'logo' ? 'Logo updated.' : 'Banner updated.';
        applyCommunityImages(id, images);
    } catch (err) { fail(err); }
}

async function removeCommunityImage(image) {
    const id = state.communityId;
    try {
        const images = await api.removeCommunityImage(id, image);
        state.success = image === 'logo' ? 'Logo removed.' : 'Banner removed.';
        applyCommunityImages(id, images);
    } catch (err) { fail(err); }
}

async function resetCommunityAppearance() {
    const id = state.communityId;
    if (!confirm('Reset this community to the default look? Its logo and banner will be deleted.')) return;
    try {
        const images = await api.resetCommunityAppearance(id);
        state.success = 'Community reset to the default look.';
        applyCommunityImages(id, images);
    } catch (err) { fail(err); }
}

function feedSortView() {
    const buttons = FEED_SORTS.map(([value, label]) =>
        `<button id="feed-sort-${value}" type="button" aria-pressed="${value === state.feedSort}" onclick="setFeedSort('${value}')">${label}</button>`).join('');
    const range = state.feedSort === 'top'
        ? `<select id="feed-range" aria-label="Top posts from" onchange="setFeedSort('top', this.value)">
            ${TOP_RANGES.map(([value, label]) => `<option value="${value}"${value === state.feedRange ? ' selected' : ''}>${label}</option>`).join('')}
          </select>`
        : '';
    return `<div class="row feed-sort" role="group" aria-label="Sort posts">${buttons}${range}</div>`;
}

function setFeedSort(sort, range = state.feedRange) {
    if (sort === state.feedSort && range === state.feedRange) return;
    state.feedSort = sort;
    state.feedRange = range;
    const path = pathFor(state);
    if (location.pathname + location.search !== path) history.pushState({}, '', path);
    resetFeed();
    render();
}

// What sits under the posts: a button to load more, a loading line, an error with a retry, or the end.
function feedMoreView() {
    if (feed.loading) return '<div class="empty">Loading more posts…</div>';
    if (feed.error) return `<div class="card error">${esc(feed.error)}</div><button onclick="loadMorePosts()">Try again</button>`;
    if (feed.nextCursor) return '<button class="load-more" onclick="loadMorePosts()">Load more posts</button>';
    return feed.posts.length ? '<p class="meta feed-end">You’ve reached the end.</p>' : '';
}

async function loadMorePosts() {
    if (feed.key !== feedKey() || feed.loading || !feed.nextCursor) return;
    const current = feed;
    feed.loading = true;
    feed.error = null;
    if ($('feedMore')) $('feedMore').innerHTML = feedMoreView();
    try {
        const page = await loadFeedPage(feed.nextCursor);
        if (feed !== current) return;
        const seen = new Set(feed.posts.map((p) => p.id));
        const added = page.posts.filter((p) => !seen.has(p.id));
        feed.posts.push(...added);
        feed.nextCursor = page.nextCursor;
        // Append instead of re-rendering, so the scroll position stays put.
        $('feedPosts')?.insertAdjacentHTML('beforeend', added.map((p) => postCard(p)).join(''));
    } catch (err) {
        if (feed !== current) return;
        feed.error = err.message;
    } finally {
        if (feed === current) {
            feed.loading = false;
            if ($('feedMore')) $('feedMore').innerHTML = feedMoreView();
            watchFeedEnd();
        }
    }
}

// Loads the next page when the bottom of the feed comes within a screen of view.
function watchFeedEnd() {
    feedObserver?.disconnect();
    feedObserver = null;
    const sentinel = $('feedMore');
    if (!sentinel || !feed.nextCursor || feed.error || !('IntersectionObserver' in window)) return;
    feedObserver = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMorePosts();
    }, { rootMargin: '0px 0px 100% 0px' });
    feedObserver.observe(sentinel);
}

const countComments = (comments) =>
    comments.reduce((n, c) => n + 1 + countComments(c.replies), 0);

function postCard(p, full = false) {
    const open = `go('post',{postId:${js(p.id)}})`;
    const comments = p.comments ? `${countComments(p.comments)} comments` : 'Comments';
    const body = full ? p.body : p.body.slice(0, 200);
    const game = p.postType === 'pico8';
    const link = p.externalUrl && !game
    ? `<div><a href="${esc(p.externalUrl)}" target="_blank" rel="noopener noreferrer">${esc(p.externalUrl)}</a></div>` : '';
    return `
    <div class="card post${game ? ' pico8-post' : ''}">
    <div class="votes" data-post-vote="${esc(p.id)}" data-vote="${p.vote}">${state.user ? voteButtons(p, `vote(${js(p.id)},`) : `<b>${p.score}</b>`}</div>
    <div class="post-content">
    <div class="meta">
    ${communityLink(p.communityId, p.communitySlug)}
    ${userLink(p.author, authorBadges(p.authorBadges, p.communityId))} ${followButton(p.authorId)}· ${timeAgo(p.created)}
    </div>
    <h2 onclick="${open}">${esc(p.title)}</h2>
    ${link}
    ${game ? pico8PlayerView(p) : ''}
    ${mediaView(p.media)}
    <div>${esc(body)}</div>
    <div class="meta">
    <button class="link" onclick="${open}">💬 ${comments}</button>
    </div>
    </div>
    </div>`;
}

// A post's images and videos, in display order. width/height let the browser reserve space before loading.
function mediaView(media) {
    if (!media || !media.length) return '';
    const items = media.map((m) => {
        const size = m.width && m.height ? ` width="${m.width}" height="${m.height}"` : '';
        return m.kind === 'video'
            ? `<video src="${esc(m.url)}"${size} controls playsinline preload="metadata"></video>`
            : `<a href="${esc(m.url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(m.url)}"${size} alt="" loading="lazy"></a>`;
    }).join('');
    return `<div class="media-grid count-${media.length}">${items}</div>`;
}

function voteButtons(item, call) {
    return `
    <button class="up ${item.vote === 1 ? 'on' : ''}" onclick="${call}${item.vote === 1 ? 0 : 1})" aria-label="Upvote">▲</button>
    <b class="${item.vote === 1 ? 'up' : item.vote === -1 ? 'down' : ''}">${item.score}</b>
    <button class="down ${item.vote === -1 ? 'on' : ''}" onclick="${call}${item.vote === -1 ? 0 : -1})" aria-label="Downvote">▼</button>`;
}

// Follow, Following, or Requested (waiting on a private account to approve). Clicking either of the last two
// undoes it. large: a full-size button for profiles and user lists; otherwise a compact one for bylines.
function followButton(authorId, { large = false } = {}) {
    if (!authorId || !state.user || authorId === state.user.id) return '';
    const on = state.following.has(authorId);
    const requested = !on && state.requested.has(authorId);
    const label = on ? 'Following' : requested ? 'Requested' : 'Follow';
    const title = requested ? ' title="Waiting for approval. Click to cancel the request." aria-label="Requested. Click to cancel."' : '';
    const classes = ['follow', large ? 'follow-lg' : 'follow-sm', on || requested ? 'on' : large ? 'primary' : ''].join(' ');
    const button = `<button type="button" class="${classes}"${title} onclick="toggleFollow(${js(authorId)})">${label}</button>`;
    return large ? button : `· ${button} `;
}

async function toggleFollow(userId) {
    try {
        if (state.following.has(userId) || state.requested.has(userId)) {
            await api.unfollowUser(userId);
            state.following.delete(userId);
            state.requested.delete(userId);
        } else {
            const status = await api.followUser(userId);
            (status === 'requested' ? state.requested : state.following).add(userId);
            if (status === 'requested') state.success = 'Follow request sent.';
        }
        render();
    } catch (err) { fail(err); }
}

async function toggleMembership(communityId) {
    const c = state.communities.find((x) => x.id === communityId);
    if (!c) return;
    try {
        const summary = await (c.joined ? api.leaveCommunity(c.id) : api.joinCommunity(c.id));
        c.joined = summary.viewerJoined;
        c.members = summary.memberCount;
        render();
    } catch (error) { fail(error); }
}

async function vote(id, value) {
    try {
        const summary = await api.votePost(id, value);
        document.querySelectorAll(`[data-post-vote="${id}"]`).forEach((container) =>
            updateVoteDisplay(container, summary, (next) => vote(id, next))
        );
    } catch (err) { fail(err); }
}

async function voteComment(commentId, value) {
    try {
        const summary = await api.voteComment(state.postId, commentId, value);
        document.querySelectorAll(`[data-comment-vote="${commentId}"]`).forEach((container) =>
            updateVoteDisplay(container, summary, (next) => voteComment(commentId, next))
        );
    } catch (err) { fail(err); }
}

function updateVoteDisplay(container, summary, submitVote) {
    const vote = summary.viewerVote ?? 0;
    const up = container.querySelector('button.up');
    const down = container.querySelector('button.down');
    const score = container.querySelector('b');
    container.dataset.vote = vote;
    up.classList.toggle('on', vote === 1);
    down.classList.toggle('on', vote === -1);
    score.classList.toggle('up', vote === 1);
    score.classList.toggle('down', vote === -1);
    score.textContent = summary.score;
    up.onclick = () => submitVote(vote === 1 ? 0 : 1);
    down.onclick = () => submitVote(vote === -1 ? 0 : -1);
}

// Post and comments
async function postView(user) {
    const p = await api.getPost(state.postId);
    if (state.draftPostId !== p.id) {
        state.draftPostId = p.id;
        state.commentDraft = '';
        state.replyDrafts = {};
    }
    api.recordPostView(state.postId).catch(() => {});
    // Authors can delete their own post; admins and the community's moderators can remove anyone's.
    const mine = p.authorId === user.id;
    const authorTools = mine || p.canRemove
    ? `<div class="card meta">
    ${mine ? `<button class="link" onclick="go('analytics',{analyticsPostId:${js(p.id)}})">View post analytics</button>` : ''}
    <button class="link danger" onclick="removePost(${js(p.id)}, ${mine})">${mine ? 'Delete post' : 'Remove post'}</button>
    </div>` : '';
    const comments = p.comments.map((c) => commentView(c, p.canRemove, p.communityId)).join('') || '<div class="empty">Be the first to comment.</div>';
    return `
    <button class="link" onclick="history.state?.inApp ? history.back() : go('home')">← Back</button>
    ${postCard(p, true)}
    <div class="card meta"><button class="link" onclick="shareCurrentPost()">↗ Share post</button></div>
    ${authorTools}
    <div class="card">
    <label for="commentBody">Add a comment</label>
    <textarea id="commentBody" oninput="state.commentDraft=this.value">${esc(state.commentDraft)}</textarea>
    <div class="row top-gap"><button class="primary" onclick="submitComment()">Comment</button></div>
    </div>
    <div class="card"><h3>Comments</h3>${comments}</div>`;
}

async function shareCurrentPost() {
    try {
        const url = `${location.origin}/posts/${encodeURIComponent(state.postId)}`;
        await navigator.clipboard?.writeText(url);
        await api.sharePost(state.postId);
        state.notice = 'Post link copied.';
        render();
    } catch (err) { fail(err); }
}

function analyticsChart(post) {
    if (!post.series.length) return '<div class="empty">Daily forum-vote history is not charted for the all-time range.</div>';
    const width = 720, height = 260, middle = 130, pad = 28;
    const max = Math.max(1, ...post.series.flatMap((p) => [p.upvotes, p.downvotes]));
    const scale = (middle - pad) / max;
    const groupWidth = (width - pad * 2) / post.series.length;
    const barWidth = Math.max(1, Math.min(9, groupWidth * .32));
    const bars = post.series.map((point, index) => {
      const center = pad + groupWidth * index + groupWidth / 2;
      const upHeight = point.upvotes * scale;
      const downHeight = point.downvotes * scale;
      return `<rect class="chart-up" x="${center-barWidth-1}" y="${middle-upHeight}" width="${barWidth}" height="${upHeight}"></rect>
        <rect class="chart-down" x="${center+1}" y="${middle}" width="${barWidth}" height="${downHeight}"></rect>`;
    }).join('');
    return `<div class="analytics-chart" role="img" aria-label="Upvotes above zero and downvotes below zero over time">
      <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
        <line class="chart-axis" x1="${pad}" y1="${middle}" x2="${width-pad}" y2="${middle}"></line>
        ${bars}
      </svg>
      <div class="chart-legend"><span class="up-dot"></span> Upvotes <span class="down-dot"></span> Downvotes</div>
    </div>`;
}

function viewsOverTime(posts, range) {
    const dailyViews = new Map();
    for (const post of posts) {
        for (const {date, views} of post.series) {
            dailyViews.set(date, (dailyViews.get(date) || 0) + views);
        }
    }
    const days = [...dailyViews].sort(([a], [b]) => a.localeCompare(b));
    const peak = Math.max(0, ...dailyViews.values());
    let chart;
    if (range === 'all') {
        chart = '<p class="empty">Choose a 7, 30, or 90 day range to see daily views.</p>';
    } else if (!peak) {
        chart = '<p class="empty">No views recorded in this date range.</p>';
    } else {
        const width = 800;
        const height = 250;
        const points = days.map(([, count], index) =>
            `${width * index / Math.max(1, days.length - 1)},${height * (1 - count / peak)}`
        ).join(' ');
        const formatDay = new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric', timeZone: 'UTC'});
        const first = formatDay.format(new Date(days[0][0]));
        const last = formatDay.format(new Date(days.at(-1)[0]));
        chart = `<div class="views-plot" role="img" aria-label="Daily post views from ${esc(first)} to ${esc(last)}. Peak: ${peak.toLocaleString()} views.">
          <span class="views-scale" aria-hidden="true"><span>${peak.toLocaleString()}</span><span>0</span></span>
          <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
            <polyline class="views-line" points="${points}"></polyline>
          </svg>
          <div class="views-dates" aria-hidden="true"><span>${esc(first)}</span><span>${esc(last)}</span></div>
        </div>`;
    }
    return `<section class="card views-chart">
      <h2>Views over time</h2>
      <div class="views-chart-body">${chart}</div>
    </section>`;
}

async function analyticsView() {
    const [data, youtubeStatus] = await Promise.all([
        api.getCreatorAnalytics(state.analyticsRange), api.getYouTubeStatus()
    ]);
    let youtubeAnalytics = null;
    let youtubeError = null;
    if (youtubeStatus.connected) {
        try { youtubeAnalytics = await api.getYouTubeAnalytics(state.analyticsRange); }
        catch (err) { youtubeError = err.message; }
    }
    const selected = state.analyticsPostId
      ? data.posts.find((post) => post.id === state.analyticsPostId)
      : null;
    const cards = [
      ['Views', data.totals.views], ['Upvotes', data.totals.upvotes],
      ['Downvotes', data.totals.downvotes], ['Shares', data.totals.shares], ['Net score', data.totals.score]
    ].map(([label, value]) => `<div class="metric-card"><span>${esc(label)}</span><strong>${value}</strong></div>`).join('');
    const rows = data.posts.map((post) => `<tr class="${selected?.id === post.id ? 'selected' : ''}" onclick="selectAnalyticsPost(${js(post.id)})" title="View analytics for this post">
      <td><b>${esc(post.title)}</b><div class="meta">c/${esc(post.community)}</div></td>
      <td>${post.views}</td><td class="up-text">${post.upvotes}</td><td class="down-text">${post.downvotes}</td>
      <td>${post.shares}</td><td>${post.score}</td>
    </tr>`).join('');
    const youtubePanel = youtubeAnalytics ? youtubeAnalyticsView(youtubeAnalytics, youtubeStatus)
      : youtubeStatus.connected ? `<div class="card youtube-card"><div class="youtube-heading"><div><h2>YouTube analytics</h2><p class="meta">${esc(youtubeStatus.channel.title)}</p></div><button class="link danger" onclick="disconnectYouTube()">Disconnect</button></div><p class="error-text">${esc(youtubeError || 'YouTube analytics are currently unavailable.')}</p></div>`
      : `<div class="card youtube-card"><div class="youtube-heading"><div><h2>YouTube analytics</h2><p class="meta">Connect your channel to see verified YouTube data here. It is kept separate from forum-post analytics until you choose to merge them.</p></div><button class="primary" onclick="connectYouTube()">Connect YouTube</button></div></div>`;
    return `<section class="analytics-page">
      ${selected ? `<nav class="analytics-breadcrumb" aria-label="Analytics navigation">
        <button class="link" onclick="showAllAnalytics()">← All posts</button><span>/</span><span>${esc(selected.title)}</span>
      </nav>` : ''}
      <div class="analytics-heading"><div><h1>${selected ? 'Post analytics' : 'Creator analytics'}</h1><p class="meta">${selected ? esc(selected.title) : 'Performance for all your published posts'}</p></div>
        <select aria-label="Analytics date range" onchange="setAnalyticsRange(this.value)">
          ${['7d','30d','90d','all'].map((range) => `<option value="${range}"${range === state.analyticsRange ? ' selected' : ''}>${range === 'all' ? 'All time' : `Last ${range.slice(0,-1)} days`}</option>`).join('')}
        </select>
      </div>
      ${selected ? '' : viewsOverTime(data.posts, data.range ?? state.analyticsRange)}
      <div class="metric-grid">${cards}</div>
      ${youtubePanel}
      ${selected ? `<div class="analytics-detail-actions row">
        <button onclick="showAllAnalytics()">← All posts analytics</button>
        <button onclick="go('post',{postId:${js(selected.id)}})">Open post</button>
      </div>
      <div class="card"><h2>Vote direction</h2><p class="meta">Daily vote totals: upvotes rise above zero and downvotes fall below it</p>${analyticsChart(selected)}</div>` : ''}
      <div class="card analytics-table-card"><h2>${selected ? 'Switch post' : 'Your posts'}</h2>
        ${rows ? `<div class="table-scroll"><table class="analytics-table"><thead><tr><th>Post</th><th>Views</th><th>Up</th><th>Down</th><th>Shares</th><th>Score</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="empty">Publish a post to start seeing analytics.</div>'}
      </div>
    </section>`;
}

function youtubeMetric(value) {
    if (typeof value === 'number') return value.toLocaleString();
    if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value)) return Number(value).toLocaleString(undefined, {maximumFractionDigits: 1});
    return value == null ? '—' : String(value);
}

function youtubeRows(rows, label, value) {
    if (!rows || !rows.length) return '<p class="meta">No data is available for this period.</p>';
    return `<div class="table-scroll"><table class="analytics-table youtube-table"><tbody>${rows.map((row) => `<tr><td>${esc(row[label] || 'Unknown')}</td><td>${youtubeMetric(row[value])}</td></tr>`).join('')}</tbody></table></div>`;
}

function youtubeAnalyticsView(data, status) {
    const o = data.overview || {};
    const metrics = [
      ['Views', o.views], ['Watch time (min)', o.estimatedMinutesWatched], ['Avg. view duration', o.averageViewDuration],
      ['Likes', o.likes], ['Subscribers gained', o.subscribersGained], ['Subscribers lost', o.subscribersLost]
    ].map(([label, value]) => `<div class="metric-card"><span>${esc(label)}</span><strong>${youtubeMetric(value)}</strong></div>`).join('');
    const videoRows = (data.videos || []).map((row) => `<tr><td><b>${esc(row.title || row.video || 'Unavailable video')}</b>${row.title ? `<div class="meta youtube-video-id">${esc(row.video)}</div>` : ''}</td><td>${youtubeMetric(row.views)}</td><td>${youtubeMetric(row.likes)}</td><td>${youtubeMetric(row.estimatedMinutesWatched)}</td></tr>`).join('');
    return `<section class="youtube-section card">
      <div class="youtube-heading"><div class="youtube-channel">${status.channel.thumbnailUrl ? `<img src="${esc(status.channel.thumbnailUrl)}" alt="">` : ''}<div><h2>YouTube analytics</h2><p class="meta">${esc(data.channel.title)} · ${esc(data.range.startDate)}–${esc(data.range.endDate)} · Google-reported data</p></div></div><button class="link danger" onclick="disconnectYouTube()">Disconnect</button></div>
      <div class="metric-grid youtube-metrics">${metrics}</div>
      <div class="youtube-breakdown"><div><h3>Top traffic sources</h3>${youtubeRows(data.trafficSources, 'insightTrafficSourceType', 'views')}</div><div><h3>Top countries</h3>${youtubeRows(data.geography, 'country', 'views')}</div></div>
      <h3>Top videos</h3>${videoRows ? `<div class="table-scroll"><table class="analytics-table youtube-table"><thead><tr><th>Video</th><th>Views</th><th>Likes</th><th>Watch time (min)</th></tr></thead><tbody>${videoRows}</tbody></table></div>` : '<p class="meta">No video performance data is available for this period.</p>'}
    </section>`;
}

async function connectYouTube() {
    try {
        const { authorizationUrl } = await api.startYouTubeConnect();
        location.assign(authorizationUrl);
    } catch (err) { fail(err); }
}

async function disconnectYouTube() {
    if (!confirm('Disconnect YouTube? This removes the saved Google permission and token.')) return;
    try {
        await api.disconnectYouTube();
        state.notice = 'YouTube channel disconnected.';
        shownPage = null;
        render();
    } catch (err) { fail(err); }
}

function setAnalyticsRange(range) { state.analyticsRange = range; shownPage = null; render(); }
function showAllAnalytics() { go('analytics'); }
function selectAnalyticsPost(id) {
    state.analyticsPostId = id;
    history.pushState({}, '', `/analytics/posts/${encodeURIComponent(id)}`);
    shownPage = null;
    render();
}

// canRemove: the viewer is an admin or moderates this post's community, so they can remove any comment.
function commentView(c, canRemove = false, communityId = null) {
    const mine = c.authorId === state.user?.id;
    const replyForm = state.replyTo === c.id ? `
    <label for="replyBody">Reply to u/${esc(c.author)}</label>
    <textarea id="replyBody" oninput="state.replyDrafts[${js(c.id)}]=this.value">${esc(state.replyDrafts[c.id] || '')}</textarea>
    <div class="row top-gap">
    <button class="primary" onclick="submitComment(${js(c.id)})">Reply</button>
    <button onclick="setReplyTo(null)">Cancel</button>
    </div>` : '';
    return `<div class="comment">
    <div class="meta">${userLink(c.author, c.deleted ? undefined : authorBadges(c.authorBadges, communityId))} ${c.deleted ? '' : followButton(c.authorId)}· ${timeAgo(c.created)}</div>
    ${esc(c.body)}
    ${c.deleted ? '' : `<div class="meta row">
    <span class="votes inline" data-comment-vote="${esc(c.id)}" data-vote="${c.vote}">${voteButtons(c, `voteComment(${js(c.id)},`)}</span>
    <button class="link" onclick="setReplyTo(${js(c.id)})">Reply</button>
    ${mine || canRemove ? `<button class="link danger" onclick="removeComment(${js(c.id)}, ${mine})">${mine ? 'Delete' : 'Remove'}</button>` : ''}
    </div>`}
    ${replyForm}
    ${c.replies.map((r) => commentView(r, canRemove, communityId)).join('')}
    </div>`;
}

function setReplyTo(commentId) {
    state.replyTo = commentId;
    render();
}

async function submitComment(parentId) {
    const body = $(parentId ? 'replyBody' : 'commentBody').value.trim();
    if (!body) return;
    try {
        await api.addComment(state.postId, body, parentId);
        if (parentId) delete state.replyDrafts[parentId];
        else state.commentDraft = '';
        state.replyTo = null;
        render();
    } catch (err) { fail(err); }
}

async function removePost(id, mine = true) {
    if (!confirm(mine ? 'Delete this post? This can’t be undone.' : 'Remove this post for everyone? This can’t be undone.')) return;
    try {
        await api.deletePost(id);
        go('home');
    } catch (err) { fail(err); }
}

async function removeComment(id, mine = true) {
    if (!confirm(mine ? 'Delete this comment?' : 'Remove this comment for everyone?')) return;
    try {
        await api.deleteComment(state.postId, id);
        render();
    } catch (err) { fail(err); }
}

function newPostView() {
    if (!state.communities.length) return `
    <div class="card">
    <h2 class="flush">Create post</h2>
    <p class="meta">There are no communities to post in yet.</p>
    <button onclick="go('home')">Back</button>
    </div>`;
    const options = state.communities
    .map((c) => `<option value="${esc(c.id)}"${c.id === state.communityId ? ' selected' : ''}>c/${esc(c.name)}</option>`).join('');
    const game = state.postType === 'pico8';
    return `
    <div class="card">
    <h2 class="flush">Create post</h2>
    <label for="postCommunity">Community</label>
    <select id="postCommunity">${options}</select>
    <label for="postType">Type</label>
    <select id="postType" onchange="setPostType(this.value)">
    <option value="text">Text</option>
    <option value="link">Link</option>
    <option value="media">Image / Video</option>
    <option value="pico8"${game ? ' selected' : ''}>PICO-8 game</option>
    </select>
    <label for="postTitle">Title</label>
    <input type="text" id="postTitle">
    <div id="postUrlField" hidden>
    <label for="postUrl">Link URL</label>
    <input type="text" id="postUrl" placeholder="https://…">
    </div>
    <div id="postMediaField" hidden>
    <label for="postFiles">Images and videos (up to ${MAX_UPLOADS})</label>
    <input type="file" id="postFiles" multiple accept="${UPLOAD_TYPES.join(',')}" onchange="addUploads(this)">
    <p class="meta">JPEG, PNG, GIF, or WebP up to 20 MB. MP4, WebM, or MOV up to 500 MB.</p>
    <div id="uploadList"></div>
    </div>
    <div id="postGameField"${game ? '' : ' hidden'}>
    <label for="postGameSource">Game source</label>
    <select id="postGameSource" onchange="setGameSource(this.value)">
      <option value="upload">Upload web export</option>
      <option value="bbs">Lexaloffle BBS link</option>
    </select>
    <div id="postGameFilesField">
      <label for="postGameFiles">PICO-8 web export files</label>
      <input type="file" id="postGameFiles" multiple accept=".html,.js,.wasm" aria-describedby="postGameFilesHelp">
      <p id="postGameFilesHelp" class="meta">Run <code>EXPORT MYGAME.HTML</code> in PICO-8. Select the exported HTML and JavaScript together, including any WASM files. Maximum 8 MB total.</p>
    </div>
    <div id="postGameLinkField" hidden>
      <label for="postGameLink">Lexaloffle BBS post or widget URL</label>
      <input type="url" id="postGameLink" placeholder="https://www.lexaloffle.com/bbs/?pid=…">
    </div>
    </div>
    <label for="postBody" id="postBodyLabel">Body${game ? ' (optional)' : ''}</label>
    <textarea id="postBody"></textarea>
    <div id="postError" class="error top-gap" hidden></div>
    <div class="row top-gap">
    <button id="publishPost" class="primary" onclick="submitPost()">Publish</button>
    <button onclick="go('home')">Cancel</button>
    </div>
    </div>`;
}

function setPostType(type) {
    $('postUrlField').hidden = type !== 'link';
    $('postMediaField').hidden = type !== 'media';
    $('postGameField').hidden = type !== 'pico8';
    $('postBodyLabel').textContent = type === 'text' ? 'Body' : 'Body (optional)';
}

function setGameSource(source) {
    $('postGameFilesField').hidden = source !== 'upload';
    $('postGameLinkField').hidden = source !== 'bbs';
}

function encodeGameFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({ name: file.name, data: reader.result.split(',')[1] });
        reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
        reader.readAsDataURL(file);
    });
}

// Shows a problem with the post form without re-rendering it, so what's been typed and uploaded stays.
function postFormError(message) {
    const el = $('postError');
    el.textContent = message || '';
    el.hidden = !message;
}

async function submitPost() {
    const publish = $('publishPost');
    if (publish.disabled) return;
    const title = $('postTitle').value.trim();
    if (!title) return postFormError('Title required');
    const postType = $('postType').value;
    const communityId = $('postCommunity').value;
    const body = $('postBody').value;
    let externalUrl = postType === 'link' ? $('postUrl').value.trim() : undefined;
    let mediaIds;
    let files;
    if (postType === 'media') {
        if (uploads.some((u) => u.status === 'uploading')) return postFormError('Wait for your uploads to finish.');
        mediaIds = uploads.filter((u) => u.status === 'ready').map((u) => u.media.id);
        if (!mediaIds.length) return postFormError('Add at least one image or video.');
    }
    if (postType === 'pico8') {
        if ($('postGameSource').value === 'bbs') {
            externalUrl = $('postGameLink').value.trim();
            if (!externalUrl) return postFormError('Enter a Lexaloffle BBS post or widget URL.');
        } else {
            files = [...$('postGameFiles').files];
            if (files.filter((f) => /\.html$/i.test(f.name)).length !== 1 || !files.some((f) => /\.js$/i.test(f.name))) {
                return postFormError('Select one exported HTML file and its JavaScript file.');
            }
            if (files.length > 8 || files.reduce((total, file) => total + file.size, 0) > 8 * 1024 * 1024) {
                return postFormError('Select up to 8 game files, 8 MB or less in total.');
            }
        }
    }
    postFormError(null);
    publish.disabled = true;
    publish.textContent = 'Publishing…';
    try {
        const gameFiles = files ? await Promise.all(files.map(encodeGameFile)) : undefined;
        if (!publish.isConnected) return;
        const post = await api.createPost({
            communityId, postType, title, body, externalUrl, mediaIds, gameFiles
        });
        if (!publish.isConnected) return;
        history.replaceState(history.state, '', `/posts/${encodeURIComponent(post.id)}`);
        window.scrollTo(0, 0);
        go('post', { postId: post.id });
    } catch (err) {
        if (err.status === 401) return fail(err);
        if (publish.isConnected) postFormError(err.message);
    } finally {
        publish.disabled = false;
        publish.textContent = 'Publish';
    }
}

// Uploads for the post being written. Each starts as soon as it's picked, so the
// API's verdict (wrong type, too big, not really a video…) shows before publishing.
const MAX_UPLOADS = 4;
const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'];
let uploads = [];
let uploadKey = 0;

function clearUploads() {
    for (const u of uploads) {
        u.controller.abort();
        URL.revokeObjectURL(u.preview);
    }
    uploads = [];
}

function addUploads(input) {
    const files = [...input.files];
    input.value = '';
    const room = MAX_UPLOADS - uploads.filter((u) => u.status !== 'failed').length;
    for (const [i, file] of files.entries()) {
        const u = {
            key: ++uploadKey,
            name: file.name,
            kind: file.type.startsWith('video/') ? 'video' : 'image',
            preview: URL.createObjectURL(file),
            controller: new AbortController(),
            progress: 0,
            status: 'uploading',
            error: null,
            media: null
        };
        uploads.push(u);
        if (i >= room) {
            u.status = 'failed';
            u.error = `A post can have at most ${MAX_UPLOADS} images or videos.`;
            continue;
        }
        startUpload(u, file);
    }
    renderUploads();
}

async function startUpload(u, file) {
    try {
        u.media = await api.uploadMedia(file, {
            signal: u.controller.signal,
            onProgress: (fraction) => {
                u.progress = fraction;
                const el = $('upload-status-' + u.key);
                if (el) el.innerHTML = uploadStatus(u);
            }
        });
        u.status = 'ready';
    } catch (err) {
        if (err.cancelled) return;
        u.status = 'failed';
        u.error = err.message;
    }
    renderUploads();
}

function removeUpload(key) {
    const u = uploads.find((x) => x.key === key);
    if (!u) return;
    u.controller.abort();
    URL.revokeObjectURL(u.preview);
    uploads = uploads.filter((x) => x !== u);
    renderUploads();
}

function uploadStatus(u) {
    if (u.status === 'ready') return '<span class="meta">Ready</span>';
    if (u.status === 'failed') return `<span class="error">${esc(u.error)}</span>`;
    if (u.progress < 1) return `<progress max="1" value="${u.progress}"></progress> <span class="meta">${Math.round(u.progress * 100)}%</span>`;
    return '<span class="meta">Checking file…</span>';
}

function renderUploads() {
    const list = $('uploadList');
    if (!list) return;
    list.innerHTML = uploads.map((u) => {
        const thumb = u.kind === 'video'
            ? `<video src="${esc(u.preview)}" muted preload="metadata"></video>`
            : `<img src="${esc(u.preview)}" alt="" onerror="this.style.visibility='hidden'">`;
        return `<div class="upload ${u.status}">
        ${thumb}
        <div class="upload-info">
        <div class="upload-name">${esc(u.name)}</div>
        <div id="upload-status-${u.key}">${uploadStatus(u)}</div>
        </div>
        <button class="link danger" onclick="removeUpload(${u.key})" aria-label="Remove ${esc(u.name)}">✕</button>
        </div>`;
    }).join('');
}

// Creating a community
function newCommunityView() {
    return `
    <div class="card">
    <h2 class="flush">Create community</h2>
    <label for="communitySlug">Name</label>
    <input type="text" id="communitySlug" placeholder="3-32 lowercase letters, numbers, or _" maxlength="32"
      autocomplete="off" spellcheck="false" aria-describedby="communitySlugStatus" oninput="checkCommunitySlug(this.value)">
    <div class="field-status meta" id="communitySlugStatus" role="status" aria-live="polite"></div>
    <label for="communityName">Display name</label>
    <input type="text" id="communityName" maxlength="100">
    <label for="communityDesc">Description</label>
    <textarea id="communityDesc" maxlength="1000" placeholder="Optional"></textarea>
    <div class="row top-gap">
    <button class="primary" onclick="submitCommunity()">Create</button>
    <button onclick="go('home')">Back</button>
    </div>
    </div>`;
}

// Checks the new community's name while it's typed: first its format, then (after a short pause)
// whether it's taken. Only the latest check updates the message.
const COMMUNITY_SLUG = /^[a-z0-9_]{3,32}$/;
let slugCheck = { timer: null, controller: null };

function setSlugStatus(text, tone = '') {
    const status = $('communitySlugStatus');
    if (!status) return;
    status.textContent = text;
    status.className = `field-status meta${tone ? ' ' + tone : ''}`;
}

function checkCommunitySlug(value) {
    clearTimeout(slugCheck.timer);
    slugCheck.controller?.abort();
    const slug = value.trim().toLowerCase();
    if (!slug) return setSlugStatus('');
    if (!COMMUNITY_SLUG.test(slug)) {
        return setSlugStatus(slug.length < 3
            ? 'Name must be at least 3 characters.'
            : 'Use only lowercase letters, numbers, or underscores.', 'error');
    }
    setSlugStatus('Checking…');
    slugCheck.timer = setTimeout(async () => {
        const controller = new AbortController();
        slugCheck.controller = controller;
        try {
            const result = await api.checkCommunitySlug(slug, controller.signal);
            if (controller.signal.aborted) return;
            if (result.available) setSlugStatus(`c/${slug} is available.`, 'ok');
            else setSlugStatus(result.reason === 'taken' ? `c/${slug} is already taken.` : result.error, 'error');
        } catch (err) {
            if (!controller.signal.aborted) setSlugStatus('');
        }
    }, 300);
}

async function submitCommunity() {
    try {
        const c = await api.createCommunity({
            slug: $('communitySlug').value.trim(),
            name: $('communityName').value.trim(),
            description: $('communityDesc').value.trim()
        });
        state.communities = await api.listCommunities();
        go('home', { communityId: c.id, communitySlug: c.slug });
    } catch (err) { fail(err); }
}

// Profile page: shows the profile and edits it
function avatarView(u, size = '') {
    return u.avatarUrl
        ? `<img class="avatar ${size}" src="${esc(u.avatarUrl)}" alt="u/${esc(u.name)}'s avatar">`
        : `<span class="avatar ${size}">${esc(u.name[0] || '?').toUpperCase()}</span>`;
}

const LOCK_ICON = `<svg class="lock-icon" role="img" aria-label="Private account" viewBox="0 0 16 16" width="16" height="16">
    <title>Private account</title>
    <path fill="currentColor" d="M8 1a3.5 3.5 0 0 0-3.5 3.5V6H4a1.5 1.5 0 0 0-1.5 1.5v6A1.5 1.5 0 0 0 4 15h8a1.5 1.5 0 0 0 1.5-1.5v-6A1.5 1.5 0 0 0 12 6h-.5V4.5A3.5 3.5 0 0 0 8 1Zm2 5H6V4.5a2 2 0 1 1 4 0V6Z"/>
  </svg>`;

// A private account the viewer can't see into: just who it is, and how to request access.
function lockedUserView(u) {
    const requested = state.requested.has(u.id);
    const hint = requested
        ? 'Your follow request is waiting for approval.'
        : `Follow u/${esc(u.name)} to send a request. Once you follow each other, you can see their posts and profile.`;
    return `
    <div class="card private-profile">
    <div class="row">
    ${avatarView(u, 'lg')}
    <div>
    <h2 class="flush">u/${esc(u.name)} ${LOCK_ICON}${userBadges({ admin: u.isAdmin })}</h2>
    <div class="meta">${esc(u.displayName)}</div>
    </div>
    <span class="spacer"></span>
    ${followButton(u.id, { large: true })}
    </div>
    </div>
    <div class="card private-notice">
    <div class="private-notice-icon" aria-hidden="true">${LOCK_ICON}</div>
    <h3 class="flush">This account is private</h3>
    <p class="meta">Only people who follow each other with u/${esc(u.name)} can see their posts, followers, and profile details.</p>
    <p class="meta">${hint}</p>
    </div>`;
}

async function userView(viewer) {
    const u = await api.getPublicUser(state.username);
    if (u.viewer) {
        // Keep the follow button in step with what the server says, e.g. after a request was approved.
        if (u.viewer.following) state.following.add(u.id); else state.following.delete(u.id);
        if (u.viewer.requested) state.requested.add(u.id); else state.requested.delete(u.id);
    }
    if (u.locked) return lockedUserView(u);
    const content = state.userList ? await followListView() : await feedView();
    const joined = u.joined
        ? ` · Joined ${new Date(u.joined).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}` : '';
    const tab = (list, label) =>
        `<button id="user-tab-${list || 'posts'}" type="button" aria-pressed="${state.userList === list}" onclick="go('user',{username:${js(u.name)}${list ? `,userList:'${list}'` : ''}})">${label}</button>`;
    return `
    <div class="card">
    <div class="row">
    ${avatarView(u, 'lg')}
    <div>
    <h2 class="flush">u/${esc(u.name)}${u.isPrivate ? ` ${LOCK_ICON}` : ''}${userBadges({ admin: u.isAdmin })}</h2>
    <div class="meta">${esc(u.displayName)}${joined}</div>
    </div>
    <span class="spacer"></span>
    ${followButton(u.id, { large: true })}
    </div>
    ${u.bio ? `<p>${esc(u.bio)}</p>` : ''}
    ${u.id === viewer.id ? `<div class="row top-gap"><button onclick="go('profile')">Edit profile</button>${u.isPrivate ? '<span class="meta">Your account is private. Only mutual followers see your posts.</span>' : ''}</div>` : ''}
    </div>
    <div class="row feed-sort" role="group" aria-label="Profile sections">
    ${tab(null, 'Posts')}
    ${tab('followers', `${u.followerCount.toLocaleString()} ${u.followerCount === 1 ? 'Follower' : 'Followers'}`)}
    ${tab('following', `${u.followingCount.toLocaleString()} Following`)}
    </div>
    ${content}`;
}

async function followListView() {
    const key = feedKey();
    if (followList.key !== key) {
        const current = renderCount;
        const page = await api.listFollows(state.username, state.userList);
        if (current !== renderCount) return '';
        followList = { key, ...page };
    }
    const rows = followList.users.map((u) =>
        `<li class="row">${avatarView(u)}<div>${userLink(u.name, { admin: u.isAdmin })}<div class="meta">${esc(u.displayName)}</div></div><span class="spacer"></span>${followButton(u.id, { large: true })}</li>`).join('');
    if (!rows) return `<div class="empty">${state.userList === 'followers' ? 'No followers yet.' : 'Not following anyone yet.'}</div>`;
    const more = followList.nextCursor ? '<button class="load-more" onclick="loadMoreFollows()">Load more</button>' : '';
    return `<div class="card"><ul class="user-list">${rows}</ul></div>${more}`;
}

async function loadMoreFollows() {
    const current = followList;
    try {
        const page = await api.listFollows(state.username, state.userList, current.nextCursor);
        if (followList !== current) return;
        followList = { ...current, users: [...current.users, ...page.users], nextCursor: page.nextCursor };
        render();
    } catch (err) { fail(err); }
}

function profileView(u) {
    const joined = u.joined
        ? ` · Joined ${new Date(u.joined).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}` : '';
    return `
    <div class="card">
    <div class="row">
    ${avatarView(u, 'lg')}
    <div>
    <h2 class="flush">u/${esc(u.name)}${u.isPrivate ? ` ${LOCK_ICON}` : ''}${userBadges({ admin: u.isAdmin })}</h2>
    <div class="meta">${esc(u.displayName)} · ${esc(u.email)}${joined}</div>
    </div>
    <span class="spacer"></span>
    <button class="link" onclick="go('user',{username:${js(u.name)}})">View public profile</button>
    </div>
    ${u.bio ? `<p>${esc(u.bio)}</p>` : ''}
    <div class="row top-gap">
    <label class="button" for="avatarFile">${u.avatarUrl ? 'Change avatar' : 'Upload avatar'}</label>
    <input type="file" id="avatarFile" accept="image/jpeg,image/png,image/gif,image/webp" hidden onchange="changeAvatar(this)">
    ${u.avatarUrl ? '<button class="link danger" onclick="removeAvatar()">Remove avatar</button>' : ''}
    <span class="meta" id="avatarStatus"></span>
    </div>
    </div>

    <div class="card">
    <h3>Edit profile</h3>
    <label for="profileName">Username</label>
    <input type="text" id="profileName" value="${esc(u.name)}" maxlength="32" placeholder="3-32 lowercase letters, numbers, or _">
    <label for="profileDisplayName">Display name</label>
    <input type="text" id="profileDisplayName" value="${esc(u.displayName)}" maxlength="80">
    <label for="profileBio">Bio</label>
    <textarea id="profileBio" maxlength="500" placeholder="Tell people about yourself">${esc(u.bio)}</textarea>
    <div class="row top-gap">
    <button class="primary" onclick="saveProfile()">Save profile</button>
    </div>
    </div>

    <div class="card row">
    <span class="meta">Password, birthday, privacy, and Google sign-in are in Settings.</span>
    <span class="spacer"></span>
    <button onclick="go('settings')">Open settings</button>
    </div>`;
}

// Settings
async function settingsView() {
    const settings = await api.getSettings();
    const requests = settings.isPrivate || settings.pendingFollowRequests ? await api.listFollowRequests() : [];
    const today = new Date().toISOString().slice(0, 10);
    const { google } = settings;

    const requestRows = requests.map((r) => `
      <li class="row">${avatarView(r)}<div>${userLink(r.name, { admin: r.isAdmin })}<div class="meta">${esc(r.displayName)}</div></div>
        <span class="spacer"></span>
        <button class="primary" onclick="answerFollowRequest(${js(r.id)}, true)">Approve</button>
        <button onclick="answerFollowRequest(${js(r.id)}, false)">Decline</button>
      </li>`).join('');

    const googleBody = google.linked
        ? `<p class="meta">Linked to ${esc(google.email)}.</p>
          <label class="check">
            <input type="checkbox" id="settingsGoogleSignIn" ${google.signInEnabled ? 'checked' : ''}
              ${!settings.hasPassword ? 'disabled' : ''} onchange="saveGoogleSignIn(this)">
            Allow signing in with Google
          </label>
          <div class="row top-gap">
            <button class="danger" onclick="unlinkGoogle()" ${!settings.hasPassword ? 'disabled' : ''}>Unlink Google</button>
          </div>
          ${!settings.hasPassword ? '<p class="meta">Your account was created with Google. Set a password below before turning off or unlinking Google, so you can still log in.</p>' : ''}`
        : `<p class="meta">Link a Google account to sign in with Google and connect YouTube analytics.</p>
          <div class="row"><button class="primary" onclick="linkGoogle()">Link Google account</button></div>`;

    return `
    <h2 class="page-title">Settings</h2>

    <div class="card">
    <h3>Birthday</h3>
    <p class="meta">Only you can see your birthday.</p>
    <label for="settingsBirthday">Date of birth</label>
    <input type="date" id="settingsBirthday" value="${esc(settings.birthday ?? '')}" min="1900-01-01" max="${today}">
    <div class="row top-gap">
    <button class="primary" onclick="saveBirthday()">Save birthday</button>
    ${settings.birthday ? '<button class="link danger" onclick="clearBirthday()">Remove birthday</button>' : ''}
    </div>
    </div>

    <div class="card">
    <h3>Privacy</h3>
    <label class="check">
      <input type="checkbox" id="settingsPrivate" ${settings.isPrivate ? 'checked' : ''} onchange="savePrivacy(this)">
      Private account ${LOCK_ICON}
    </label>
    <p class="meta">When your account is private, people must send a request to follow you, and only people who follow each other with you can see your post history, followers, and profile details. People who already follow you stay. Posts you make in communities are still visible there.</p>
    </div>

    ${settings.isPrivate || requests.length ? `<div class="card">
    <h3>Follow requests${requests.length ? ` <span class="count-badge">${requests.length}</span>` : ''}</h3>
    ${requestRows ? `<ul class="user-list">${requestRows}</ul>` : '<p class="meta">No pending requests.</p>'}
    </div>` : ''}

    <div class="card">
    <h3>Sign in with Google</h3>
    ${googleBody}
    </div>

    <div class="card">
    <h3>${settings.hasPassword ? 'Change password' : 'Set a password'}</h3>
    ${settings.hasPassword ? `<label for="currentPassword">Current password</label>
    <input type="password" id="currentPassword" autocomplete="current-password">` : '<p class="meta">Your account was created with Google. Add a password to also log in with your username or email.</p>'}
    <label for="newPassword">New password</label>
    <input type="password" id="newPassword" autocomplete="new-password" placeholder="At least 8 characters">
    <label for="confirmPassword">Confirm new password</label>
    <input type="password" id="confirmPassword" autocomplete="new-password">
    <div class="row top-gap">
    <button class="primary" onclick="savePassword()">${settings.hasPassword ? 'Change password' : 'Set password'}</button>
    <span class="meta">This logs you out everywhere else.</span>
    </div>
    </div>`;
}

async function saveSettings(changes, message) {
    try {
        await api.updateSettings(changes);
        state.success = message;
        render();
    } catch (err) { fail(err); }
}

function saveBirthday() {
    const value = $('settingsBirthday').value;
    if (!value) return fail(new Error('Choose a date, or use Remove birthday.'));
    saveSettings({ birthday: value }, 'Birthday saved.');
}

function clearBirthday() {
    saveSettings({ birthday: null }, 'Birthday removed.');
}

function savePrivacy(input) {
    state.user.isPrivate = input.checked;
    saveSettings({ isPrivate: input.checked }, input.checked
        ? 'Your account is now private. New followers will need your approval.'
        : 'Your account is now public. Any pending follow requests were approved.');
}

function saveGoogleSignIn(input) {
    saveSettings({ googleSignInEnabled: input.checked },
        input.checked ? 'Google sign-in turned on.' : 'Google sign-in turned off. Log in with your password instead.');
}

async function linkGoogle() {
    try { location.href = await api.startGoogleLink(); } catch (err) { fail(err); }
}

async function unlinkGoogle() {
    if (!confirm('Unlink your Google account? You will no longer be able to sign in with Google.')) return;
    try {
        await api.unlinkGoogle();
        state.success = 'Google account unlinked.';
        render();
    } catch (err) { fail(err); }
}

async function answerFollowRequest(userId, approve) {
    try {
        await (approve ? api.approveFollowRequest(userId) : api.declineFollowRequest(userId));
        state.success = approve ? 'Follow request approved.' : 'Follow request declined.';
        render();
    } catch (err) { fail(err); }
}

async function saveProfile() {
    try {
        state.user = await api.updateUser({
            username: $('profileName').value.trim(),
            displayName: $('profileDisplayName').value.trim(),
            bio: $('profileBio').value.trim()
        });
        state.success = 'Profile saved.';
        render();
    } catch (err) { fail(err); }
}

async function savePassword() {
    // Accounts made with Google may not have a password yet, so there's no current-password field.
    const current = $('currentPassword')?.value ?? '';
    const next = $('newPassword').value;
    if (next !== $('confirmPassword').value) return fail(new Error('The new passwords don’t match.'));
    try {
        await api.changePassword(current, next);
        state.success = 'Password changed.';
        render();
    } catch (err) { fail(err); }
}

async function changeAvatar(input) {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    $('avatarStatus').textContent = 'Uploading…';
    try {
        state.user = await api.setAvatar(file);
        state.success = 'Avatar updated.';
        render();
    } catch (err) { fail(err); }
}

async function removeAvatar() {
    try {
        state.user = await api.removeAvatar();
        state.success = 'Avatar removed.';
        render();
    } catch (err) { fail(err); }
}

async function pico8GameDevView() {
    const games = await feedView('No PICO-8 games have been posted yet.');
    return `
    <section class="pico8-page">
      <header class="pico8-hero">
        <div>
          <h1>PICO-8 games</h1>
          <p>Play games from the community or share your own PICO-8 web export.</p>
        </div>
        <a class="pico8-cta" href="/posts/new?type=pico8" onclick="event.preventDefault(); go('newPost',{postType:'pico8'})">Post a game</a>
      </header>
      ${games}
    </section>`;
}

function pico8PlayerView(post) {
    const src = post.externalUrl || `/api/posts/${encodeURIComponent(post.id)}/game/index.html`;
    return `
    <div class="pico8-player" data-player-src="${esc(src)}" data-player-title="${esc(post.title)}">
      <div class="row pico8-player-controls">
        <button type="button" onclick="togglePico8Player(this)" aria-expanded="false">Play game</button>
        <span class="meta">${post.externalUrl ? 'Lexaloffle BBS' : 'PICO-8 web export'}</span>
      </div>
      <div class="pico8-embed-wrap ${post.externalUrl ? 'pico8-embed-bbs' : 'pico8-embed-export'}" hidden></div>
    </div>`;
}

function togglePico8Player(button) {
    const player = button.closest('.pico8-player');
    const wrap = player.querySelector('.pico8-embed-wrap');
    const open = wrap.hidden;
    if (open) {
        const iframe = document.createElement('iframe');
        const src = player.dataset.playerSrc;
        const bbs = /^https:\/\/www\.lexaloffle\.com\/bbs\/widget\.php\?pid=[a-z0-9_-]+$/i.test(src);
        iframe.className = 'pico8-embed';
        iframe.title = player.dataset.playerTitle;
        iframe.setAttribute('sandbox', 'allow-scripts allow-pointer-lock' + (bbs ? ' allow-same-origin' : ''));
        iframe.allow = 'autoplay *; fullscreen *; gamepad *';
        iframe.referrerPolicy = 'no-referrer';
        iframe.scrolling = 'no';
        iframe.src = src;
        wrap.append(iframe);
    } else {
        wrap.replaceChildren();
    }
    wrap.hidden = !open;
    button.textContent = open ? 'Stop game' : 'Play game';
    button.setAttribute('aria-expanded', String(open));
}

// Legacy game workshop code is retained temporarily for draft compatibility, but is no longer mounted or reachable.
const GAME_MAX_LINES = 128;
const GAME_MAX_CHARS = 6000;
const GAME_MAX_CUSTOM_PIXELS = 16 * 16 * 8;
const GAME_PALETTE = ['#000000','#1d2b53','#7e2553','#008751','#ab5236','#5f574f','#c2c3c7','#fff1e8','#ff004d','#ffa300','#ffec27','#00e436','#29adff','#83769c','#ff77a8','#ffccaa'];
const GAME_STARTER = `// TINY QUEST — a complete pocket platformer
const level = [
  '................................................................',
  '................................................................',
  '............................................................G...',
  '......................C.................................C.......',
  '...........###..................###.............................',
  '.....C.................................C...................###..',
  '...####...........C.......####........####.......C..............',
  '.........................................................###....',
  '........#####........................................K..........',
  '.....................####.........C.......####..................',
  '................................................................',
  '#####......#####...........#####.......#####......#####.........',
  '................................................................',
  '################################################################',
  '################################################################',
  '################################################################'
]

const player = body(20, 80, 8, 8)
const slimes = [enemy(145, 70), enemy(274, 70), enemy(390, 70)]
let score = 0
let hearts = 3
let hasKey = false
let hurt = 0
let won = false

function enemy(x, y) {
  const e = body(x, y, 10, 8)
  e.dir = -1
  e.alive = true
  e.startX = x
  e.startY = y
  return e
}

function init() {
  tilemap(level, {
    '#': { sprite: 'tile_grass', solid: true },
    'C': { sprite: 'tile_metal' },
    'K': { sprite: 'tile_wood' },
    'G': { sprite: 'tile_cloud' }
  })
}

function update() {
  if (won) return
  player.vx = axis('left', 'right') * 1.2
  if (pressed('a') && player.onGround) player.vy = -3.4
  physics(player, { gravity: .18, maxFall: 3.5 })
  follow(player, 42, 0, .12)

  const hit = collect(player, 'C')
  if (hit) score += hit.length
  if (collect(player, 'K').length) hasKey = true
  if (hasKey && collect(player, 'G').length) won = true
  if (hurt) hurt--

  for (const slime of slimes) {
    if (!slime.alive) continue
    slime.vx = slime.dir * .35
    physics(slime, { gravity: .18, maxFall: 3 })
    const ahead = slime.x + (slime.dir < 0 ? -1 : slime.w + 1)
    if (solidAt(ahead, slime.y + 3) || !solidAt(ahead, slime.y + slime.h + 2)) slime.dir *= -1
    if (overlap(player, slime) && !hurt) {
      if (player.vy > 0 && player.y + player.h < slime.y + 6) {
        slime.alive = false
        player.vy = -2.4
        score += 5
      } else {
        hearts--
        hurt = 60
        resetBody(player, Math.max(8, player.x - 20), 70)
      }
    }
  }
  if (player.y > 140 || hearts < 1) restart()
}

function restart() {
  hearts = 3
  score = Math.max(0, score - 5)
  resetBody(player, 20, 80)
  for (const slime of slimes) {
    resetBody(slime, slime.startX, slime.startY)
    slime.alive = true
  }
}

function draw() {
  cls('#29adff')
  drawMap()
  for (const slime of slimes) if (slime.alive) {
    rect(slime.x, slime.y + 2, slime.w, slime.h - 2, '#00e436')
    rect(slime.x + 2, slime.y + 3, 1, 1, '#1d2b53')
    rect(slime.x + 7, slime.y + 3, 1, 1, '#1d2b53')
  }
  if (!hurt || Math.floor(hurt / 5) % 2) {
    sprite('tile_dirt', player.x, player.y, player.vx < 0)
  }
  screenRect(3, 3, 83, 12, '#1d2b53')
  screenText('COINS ' + score, 6, 5, '#ffec27')
  screenText('HP ' + hearts, 50, 5, '#ff77a8')
  if (hasKey) screenText('KEY', 70, 5, '#ffec27')
  if (won) {
    screenRect(19, 46, 90, 30, '#1d2b53')
    screenText('TINY QUEST CLEAR!', 31, 54, '#ffec27')
    screenText('SCORE ' + score, 47, 65, '#fff1e8')
  }
}`;

let gamePixels = Array(256).fill('');
let gameSpriteSize = 16;
let gameColor = '#ff004d';
let gameDrawing = false;
let gamePixelHistory = [];
let gameRuntimeUrl = null;
let tilemapDrawing = false;
let selectedTileName = null;
let tilemapHistory = [];
let devTileDrawing = false;
let devTilePixels = Array(64).fill('.');
let devTileColor = 'b';
let editingDevTile = null;
let devTileHistory = [];

const TILE_SYMBOLS = ['#','D','B','S','W','~','^','_','M','X'];
const NON_SOLID_TILES = new Set(['tile_water','tile_cloud']);

function blankGameDraft() {
    return { code: GAME_STARTER, sprites: [], activeSprite: null, tilemap: null, devTiles: {} };
}

function loadGameDraft() {
    if (state.gameDraft) return state.gameDraft;
    try {
        const saved = JSON.parse(localStorage.getItem('forum-game-draft'));
        state.gameDraft = saved && typeof saved.code === 'string' && Array.isArray(saved.sprites) ? saved : blankGameDraft();
    } catch (_) { state.gameDraft = blankGameDraft(); }
    if (!state.gameDraft.devTiles || Array.isArray(state.gameDraft.devTiles)) state.gameDraft.devTiles = {};
    state.gameDraft.sprites = state.gameDraft.sprites.map((sprite) => ({ ...sprite, size: sprite.size || Math.sqrt(sprite.pixels.length) || 16 }));
    if (!state.gameDraft.tilemap) state.gameDraft.tilemap = newTilemapDraft();
    return state.gameDraft;
}

function newTilemapDraft() {
    return {
        width: 32,
        height: 16,
        cells: Array(32 * 16).fill(''),
        assignments: Object.fromEntries(Object.keys(NATIVE_SPRITES).map((name, i) => [name, TILE_SYMBOLS[i]]))
    };
}

function isDeveloperAccount() { return state.user?.isDeveloper === true; }
function availableTiles() {
    const customTiles = Object.fromEntries(Object.entries(loadGameDraft().devTiles).filter(([name]) => !NATIVE_SPRITES[name]));
    return { ...NATIVE_SPRITES, ...(state.nativeTileOverrides || {}), ...customTiles };
}
async function migrateLocalNativeTileEdits() {
    const draft = loadGameDraft();
    const localOverrides = Object.entries(draft.devTiles).filter(([name]) => NATIVE_SPRITES[name]);
    if (!localOverrides.length) return;
    for (const [name, rows] of localOverrides) {
        await api.saveNativeTile(name, rows);
        state.nativeTileOverrides[name] = rows;
        delete draft.devTiles[name];
    }
    saveGameDraft();
}
function customPixelUsage(draft = loadGameDraft()) {
    const spritePixels = draft.sprites.reduce((total, sprite) => total + (sprite.size || 16) ** 2, 0);
    const customTilePixels = Object.keys(draft.devTiles).filter((name) => !NATIVE_SPRITES[name]).length * 64;
    return spritePixels + customTilePixels;
}
function pixelBudgetLabel() { return `${customPixelUsage()} / ${GAME_MAX_CUSTOM_PIXELS} custom pixels`; }

function gameDevView() {
    const draft = loadGameDraft();
    return `<section class="game-workshop">
      <div class="game-heading">
        <div><span class="game-kicker">EXPERIMENTAL POST TYPE</span><h1>Tiny Game Lab</h1><p>Make a playable 128 × 128 game with a pocket-sized API.</p></div>
          <div class="game-actions"><span id="gameSaveState" class="meta">Draft saved locally</span><button onclick="loadPlatformerDemo()">Load platformer</button><button onclick="resetGameDraft()">Reset</button><button class="primary game-play" onclick="runGame()">▶ Play</button></div>
      </div>
      <div class="game-limits" aria-label="Game limits">
        <span><b>128</b> lines max</span><span><b>6 KB</b> code max</span><span><b>2,048</b> custom pixels</span><span><b>4 / 8 / 16</b> sprite sizes</span>
      </div>
      <div class="game-grid">
        <div class="game-panel code-panel">
          <div class="game-panel-title"><span>CODE.JS</span><span id="gameCodeCount">0 / ${GAME_MAX_LINES} lines</span></div>
          <div class="code-wrap"><pre id="gameLineNumbers" aria-hidden="true"></pre><textarea id="gameCode" spellcheck="false" maxlength="${GAME_MAX_CHARS}" oninput="updateGameCode()" onscroll="syncGameCodeScroll()">${esc(draft.code)}</textarea></div>
          <div class="game-api"><b>Draw</b><code>cls</code><code>rect / circ</code><code>text</code><code>sprite</code><code>drawMap</code><b>Input</b><code>btn / pressed</code><code>axis</code><b>World</b><code>camera / follow</code><code>tilemap</code><code>body / physics</code><code>overlap / collect</code></div>
        </div>
        <div class="game-panel preview-panel">
          <div class="game-panel-title"><span>PREVIEW</span><span>128 × 128</span></div>
          <div id="gameScreen" class="game-screen-placeholder"><button class="game-big-play" onclick="runGame()" aria-label="Play game">▶</button><span>Click play to run</span></div>
          <div class="game-controls" aria-label="Game controls">
            <button onpointerdown="setGameControl('arrowleft',true)" onpointerup="setGameControl('arrowleft',false)" onpointerleave="setGameControl('arrowleft',false)">◀</button>
            <button onpointerdown="setGameControl('arrowright',true)" onpointerup="setGameControl('arrowright',false)" onpointerleave="setGameControl('arrowright',false)">▶</button>
            <button class="jump" onpointerdown="setGameControl('z',true)" onpointerup="setGameControl('z',false)" onpointerleave="setGameControl('z',false)">JUMP</button>
          </div>
          <p class="game-help">Arrow keys / WASD · Game runs in a sandbox</p>
          <div id="gameError" class="game-runtime-error" hidden></div>
        </div>
        <div class="game-panel asset-panel">
          <div class="game-panel-title"><span>ASSETS</span><span>Built in, zero bytes</span></div>
          <p class="game-section-label">NATIVE SPRITES</p>
          <div class="native-assets">
            ${Object.keys(availableTiles()).map((name) => `<button class="native-asset" onclick="insertSprite(${js(name)})"><canvas data-native-sprite="${name}" width="16" height="16"></canvas><span>${name.replace('tile_','')}</span></button>`).join('')}
          </div>
          <div class="custom-asset-heading"><p class="game-section-label">CUSTOM SPRITES</p><span id="spriteCount">${pixelBudgetLabel()}</span></div>
          <div id="customSprites" class="custom-sprites"></div>
          <button class="full" onclick="newGameSprite()">+ New 16 × 16 sprite</button>
        </div>
        <div class="game-panel pixel-panel">
          <div class="game-panel-title"><span>PIXEL EDITOR</span><span id="pixelSpriteName">UNSAVED</span></div>
          <div class="pixel-editor-layout"><canvas id="pixelCanvas" width="256" height="256" aria-label="16 by 16 pixel editor"></canvas>
            <div class="pixel-tools"><label>Canvas size<select id="spriteSize" onchange="setGameSpriteSize(Number(this.value))"><option value="4">4 × 4</option><option value="8">8 × 8</option><option value="16" selected>16 × 16</option></select></label><div id="pixelPalette" class="pixel-palette"></div><label class="color-picker-label">Custom color<input id="pixelColor" type="color" value="${gameColor}" onchange="gameColor=this.value;renderPixelPalette()"></label><button onclick="undoGamePixels()">↶ Undo</button><button onclick="clearGameSprite()">Clear</button></div>
          </div>
          <div class="row top-gap"><input id="spriteName" type="text" maxlength="12" placeholder="sprite_name"><button class="primary" onclick="saveGameSprite()">Save sprite</button></div>
          <p class="meta">Click or drag to paint. Right-click to erase.</p>
        </div>
      </div>
      <div class="game-panel tilemap-panel">
        <div class="game-panel-title"><span>TILEMAP EDITOR</span><span>32 × 16 ASCII LEVEL</span></div>
        <div class="tilemap-toolbar">
          <div id="tilemapPalette" class="tilemap-palette"></div>
          <div class="tilemap-actions"><button onclick="undoTilemap()">↶ Undo</button><button onclick="clearTilemap()">Clear map</button><button class="primary" onclick="insertTilemapCode()">Insert level into code</button></div>
        </div>
        <div class="tilemap-scroll"><canvas id="tilemapCanvas" width="512" height="256" aria-label="ASCII tilemap editor"></canvas></div>
        <div class="tilemap-footer"><span id="tilemapSelection">Selected: empty (.)</span><span>Paint by dragging · Right-click erases · Each character is one 8 × 8 tile</span></div>
      </div>
      <div class="game-panel dev-tile-panel">
        <div class="game-panel-title"><span>CUSTOM TILE CREATOR</span><span id="tilePixelBudget">${pixelBudgetLabel()}</span></div>
        <div class="dev-access-warning"><b>BUILT-IN EDITING IS DEV-ONLY</b><span>Anyone may create custom tiles; they consume 64 custom pixels each. Editing original built-in tiles requires a server-verified developer account because it affects every game.</span></div>
        <div class="dev-tile-layout">
          <canvas id="devTileCanvas" width="256" height="256" aria-label="8 by 8 developer tile editor"></canvas>
          <div class="dev-tile-tools"><div id="devTilePalette" class="pixel-palette"></div><label>Tile name<input id="devTileName" type="text" maxlength="20" placeholder="lava"></label><div class="row"><button onclick="newDevTile()">New</button><button onclick="undoDevTile()">↶ Undo</button><button onclick="clearDevTile()">Clear</button><button class="primary" onclick="saveDevTile()">Save tile</button></div><p class="meta">Saved tiles appear in the ASCII tilemap palette and game runtime immediately.</p></div>
          <div><p class="game-section-label">NATIVE TILE ARRAYS</p><div id="devTileList" class="dev-tile-list"></div></div>
        </div>
        <details class="tile-source"><summary>Generated NATIVE_SPRITES code</summary><textarea id="devTileSource" readonly spellcheck="false"></textarea></details>
      </div>
    </section>`;
}

function mountGameDev() {
    const code = $('gameCode');
    if (!code) return;
    try {
        updateGameCode(false);
        renderNativeSprites();
        renderCustomSprites();
        renderPixelPalette();
        mountPixelCanvas();
        mountTilemapEditor();
        mountDevTileEditor();
        renderAssetBudgets();
    } catch (error) {
        console.error('Game workshop failed to initialize', error);
        const message = document.createElement('div');
        message.className = 'card error game-init-error';
        message.textContent = `Game workshop failed to initialize: ${error.message}`;
        $('main').prepend(message);
    }
}

function updateGameCode(save = true) {
    const el = $('gameCode'); if (!el) return;
    const lines = el.value.split('\n').length;
    const tooLong = lines > GAME_MAX_LINES || el.value.length > GAME_MAX_CHARS;
    $('gameCodeCount').textContent = `${lines} / ${GAME_MAX_LINES} lines · ${el.value.length} / ${GAME_MAX_CHARS} chars`;
    $('gameCodeCount').classList.toggle('over-limit', tooLong);
    $('gameLineNumbers').textContent = Array.from({length: lines}, (_, i) => i + 1).join('\n');
    if (save) {
        loadGameDraft().code = el.value;
        saveGameDraft();
    }
}

function syncGameCodeScroll() { $('gameLineNumbers').scrollTop = $('gameCode').scrollTop; }
function saveGameDraft() {
    localStorage.setItem('forum-game-draft', JSON.stringify(loadGameDraft()));
    const el = $('gameSaveState');
    if (el) { el.textContent = 'Saved just now'; setTimeout(() => { if (el) el.textContent = 'Draft saved locally'; }, 1200); }
}

function resetGameDraft() {
    if (!confirm('Reset your game code and custom sprites?')) return;
    stopGame(); state.gameDraft = blankGameDraft(); gamePixels = Array(256).fill(''); saveGameDraft(); render();
}

function loadPlatformerDemo() {
    const current = $('gameCode')?.value || '';
    if (current.trim() && current !== GAME_STARTER && !confirm('Replace the current code with the platformer demo?')) return;
    stopGame(); loadGameDraft().code = GAME_STARTER; saveGameDraft(); render();
}

const NATIVE_SPRITES = {
    tile_grass: ['bbbbbbbb','33333333','33433343','33333333','34333433','33343333','43333343','33334333'],
    tile_dirt: ['44444444','45444454','44454444','54444445','44544444','44444544','45444454','44454444'],
    tile_brick: ['99999999','94499449','99999999','49944994','99999999','94499449','99999999','49944994'],
    tile_stone: ['66666666','65555556','65666556','65655556','65556656','65555556','66666666','55555555'],
    tile_wood: ['44444444','45544554','44544544','44455444','45544554','44544544','44455444','44444444'],
    tile_water: ['cccccccc','cdddccdd','dddddddd','ddccddcc','cccccccc','cdddccdd','dddddddd','ddccddcc'],
    tile_spikes: ['........','........','........','........','...6....','.6.6.6..','6666666.','55555555'],
    tile_cloud: ['........','........','..777...','.77777..','7777777.','........','........','........'],
    tile_moss: ['bbbbbbbb','3b3b33b3','33333333','56556655','65665566','56655665','65566556','56655665'],
    tile_metal: ['66666666','65555556','65cccc56','65c66c56','65c66c56','65cccc56','65555556','66666666']
};

function drawSpriteData(ctx, rows, scale = 1) {
    ctx.clearRect(0, 0, 16 * scale, 16 * scale);
    rows.forEach((row, y) => [...row].forEach((v, x) => { if (v !== '.') { ctx.fillStyle = GAME_PALETTE[parseInt(v, 16)]; ctx.fillRect(x * scale, y * scale, scale, scale); } }));
}
function renderNativeSprites() { document.querySelectorAll('[data-native-sprite]').forEach((c) => drawSpriteData(c.getContext('2d'), availableTiles()[c.dataset.nativeSprite], 2)); }
function insertSprite(name) { const el = $('gameCode'); const text = `sprite('${name}', 56, 56)`; el.setRangeText(text, el.selectionStart, el.selectionEnd, 'end'); el.focus(); updateGameCode(); }

function renderPixelPalette() {
    const el = $('pixelPalette'); if (!el) return;
    el.innerHTML = GAME_PALETTE.map((c) => `<button style="--swatch:${c}" class="pixel-swatch ${gameColor === c ? 'selected' : ''}" onclick="gameColor='${c}';renderPixelPalette()" aria-label="Use ${c}"></button>`).join('');
}
function mountPixelCanvas() {
    const c = $('pixelCanvas'); if (!c) return;
    $('spriteSize').value = String(gameSpriteSize);
    c.oncontextmenu = (e) => e.preventDefault();
    const paint = (e) => { const r=c.getBoundingClientRect(),px=Math.floor((e.clientX-r.left)*gameSpriteSize/r.width),py=Math.floor((e.clientY-r.top)*gameSpriteSize/r.height);gamePixels[py*gameSpriteSize+px]=e.buttons===2||e.button===2?'':gameColor;drawPixelCanvas(); };
    c.onpointerdown = (e) => { gamePixelHistory.push([...gamePixels]);if(gamePixelHistory.length>50)gamePixelHistory.shift();gameDrawing=true;c.setPointerCapture(e.pointerId);paint(e); };
    c.onpointermove = (e) => { if (gameDrawing) paint(e); };
    c.onpointerup = () => { gameDrawing = false; };
    drawPixelCanvas();
}
function drawPixelCanvas() {
    const c = $('pixelCanvas'); if (!c) return; const ctx = c.getContext('2d');
    const cell=256/gameSpriteSize;
    ctx.clearRect(0,0,256,256); ctx.fillStyle='#101116'; ctx.fillRect(0,0,256,256);
    gamePixels.forEach((color,i) => { if (color) { ctx.fillStyle=color;ctx.fillRect((i%gameSpriteSize)*cell,Math.floor(i/gameSpriteSize)*cell,cell,cell); } });
    ctx.strokeStyle='rgba(255,255,255,.08)'; ctx.lineWidth=1;
    for(let i=0;i<=gameSpriteSize;i++){ctx.beginPath();ctx.moveTo(i*cell+.5,0);ctx.lineTo(i*cell+.5,256);ctx.stroke();ctx.beginPath();ctx.moveTo(0,i*cell+.5);ctx.lineTo(256,i*cell+.5);ctx.stroke();}
}
function setGameSpriteSize(size){if(![4,8,16].includes(size)||size===gameSpriteSize)return;if(gamePixels.some(Boolean)&&!confirm('Changing size clears the current canvas.')){$('spriteSize').value=String(gameSpriteSize);return;}gamePixelHistory.push([...gamePixels]);gameSpriteSize=size;gamePixels=Array(size*size).fill('');drawPixelCanvas();}
function undoGamePixels(){const previous=gamePixelHistory.pop();if(!previous)return;gamePixels=previous;const size=Math.sqrt(previous.length);if([4,8,16].includes(size)){gameSpriteSize=size;$('spriteSize').value=String(size);}drawPixelCanvas();}
function clearGameSprite() { gamePixelHistory.push([...gamePixels]);gamePixels=Array(gameSpriteSize*gameSpriteSize).fill('');drawPixelCanvas(); }
function newGameSprite() { loadGameDraft().activeSprite=null;gameSpriteSize=16;gamePixels=Array(256).fill('');gamePixelHistory=[];$('spriteName').value='';$('spriteSize').value='16';$('pixelSpriteName').textContent='UNSAVED';drawPixelCanvas(); }
function editGameSprite(index) { const s=loadGameDraft().sprites[index];if(!s)return;loadGameDraft().activeSprite=index;gameSpriteSize=s.size||16;gamePixels=[...s.pixels];gamePixelHistory=[];$('spriteName').value=s.name;$('spriteSize').value=String(gameSpriteSize);$('pixelSpriteName').textContent=s.name.toUpperCase();drawPixelCanvas(); }
function saveGameSprite() {
    const draft=loadGameDraft(), active=draft.activeSprite, name=$('spriteName').value.trim().toLowerCase().replace(/[^a-z0-9_]/g,'_');
    if(!name) return alert('Give your sprite a name.');
    const oldPixels=active==null?0:(draft.sprites[active].size||16)**2;
    if(customPixelUsage(draft)-oldPixels+gameSpriteSize**2>GAME_MAX_CUSTOM_PIXELS)return alert(`This exceeds the ${GAME_MAX_CUSTOM_PIXELS}-pixel custom asset budget.`);
    const existing=draft.sprites.findIndex((s,i)=>s.name===name && i!==active); if(existing>=0) return alert('Sprite names must be unique.');
    const sprite={name,size:gameSpriteSize,pixels:[...gamePixels]};if(active==null){draft.sprites.push(sprite);draft.activeSprite=draft.sprites.length-1;}else draft.sprites[active]=sprite;
    $('pixelSpriteName').textContent=name.toUpperCase();saveGameDraft();renderCustomSprites();renderAssetBudgets();
}
function deleteGameSprite(index) { const d=loadGameDraft();d.sprites.splice(index,1);d.activeSprite=null;saveGameDraft();newGameSprite();renderCustomSprites();renderAssetBudgets(); }
function renderCustomSprites() {
    const el=$('customSprites'); if(!el)return; const d=loadGameDraft();$('spriteCount').textContent=pixelBudgetLabel();
    el.innerHTML=d.sprites.map((s,i)=>`<div class="custom-sprite"><button onclick="insertSprite(${js(s.name)})" title="Insert ${esc(s.name)} into code"><canvas data-custom-sprite="${i}" width="32" height="32"></canvas><span>${esc(s.name)} · ${s.size||16}×${s.size||16}</span></button><button class="link" onclick="editGameSprite(${i})" aria-label="Edit ${esc(s.name)}" title="Edit sprite">✎</button><button class="link danger" onclick="deleteGameSprite(${i})" aria-label="Delete ${esc(s.name)}" title="Delete sprite">×</button></div>`).join('') || '<p class="meta">No custom sprites yet.</p>';
    el.querySelectorAll('[data-custom-sprite]').forEach(c=>{const ctx=c.getContext('2d'),s=d.sprites[+c.dataset.customSprite],size=s.size||16,scale=32/size;s.pixels.forEach((color,i)=>{if(color){ctx.fillStyle=color;ctx.fillRect((i%size)*scale,Math.floor(i/size)*scale,scale,scale);}});});
}

function mountTilemapEditor() {
    const canvas = $('tilemapCanvas');
    if (!canvas) return;
    const map = loadGameDraft().tilemap;
    if (!selectedTileName || !availableTiles()[selectedTileName]) selectedTileName = Object.keys(availableTiles())[0];
    renderTilemapPalette();
    drawTilemapEditor();
    canvas.oncontextmenu = (event) => event.preventDefault();
    const paint = (event) => {
        const bounds = canvas.getBoundingClientRect();
        const tx = Math.floor((event.clientX - bounds.left) * map.width / bounds.width);
        const ty = Math.floor((event.clientY - bounds.top) * map.height / bounds.height);
        if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return;
        map.cells[ty * map.width + tx] = event.buttons === 2 || event.button === 2 ? '' : selectedTileName;
        drawTilemapEditor();
        saveGameDraft();
    };
    canvas.onpointerdown = (event) => { tilemapHistory.push([...map.cells]);if(tilemapHistory.length>50)tilemapHistory.shift();tilemapDrawing=true;canvas.setPointerCapture(event.pointerId);paint(event); };
    canvas.onpointermove = (event) => { if (tilemapDrawing) paint(event); };
    canvas.onpointerup = () => { tilemapDrawing = false; };
}

function renderTilemapPalette() {
    const el = $('tilemapPalette');
    if (!el) return;
    const map = loadGameDraft().tilemap;
    el.innerHTML = `<button class="tile-choice empty ${selectedTileName === null ? 'selected' : ''}" onclick="selectMapTile(null)"><span class="tile-thumb">×</span><span>empty</span><code>.</code></button>` +
        Object.keys(availableTiles()).map((name) => `<div class="tile-choice ${selectedTileName === name ? 'selected' : ''}">
          <button onclick="selectMapTile(${js(name)})"><canvas data-map-tile="${name}" width="16" height="16"></canvas><span>${name.replace('tile_','')}</span></button>
          <input value="${esc(map.assignments[name] || '')}" maxlength="1" aria-label="ASCII character for ${esc(name)}" onchange="assignTileCharacter(${js(name)},this.value)">
        </div>`).join('');
    el.querySelectorAll('[data-map-tile]').forEach((canvas) => drawSpriteData(canvas.getContext('2d'), availableTiles()[canvas.dataset.mapTile], 2));
    const symbol = selectedTileName ? map.assignments[selectedTileName] : '.';
    $('tilemapSelection').textContent = `Selected: ${selectedTileName ? selectedTileName.replace('tile_','') : 'empty'} (${symbol || '?'})`;
}

function selectMapTile(name) { selectedTileName = name; renderTilemapPalette(); }
function assignTileCharacter(name, value) {
    const map = loadGameDraft().tilemap;
    let symbol = [...String(value || '')][0] || '';
    if (symbol === '.' || symbol === "'" || symbol === '\\') { alert('Choose a character other than dot, quote, or backslash.'); return renderTilemapPalette(); }
    for (const [other, assigned] of Object.entries(map.assignments)) if (other !== name && assigned === symbol) map.assignments[other] = '';
    map.assignments[name] = symbol;
    saveGameDraft(); renderTilemapPalette();
}

function drawTilemapEditor() {
    const canvas = $('tilemapCanvas'); if (!canvas) return;
    const map = loadGameDraft().tilemap, ctx = canvas.getContext('2d');
    ctx.fillStyle = '#101116'; ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 1;
    for(let i=0;i<=map.width;i++){ctx.beginPath();ctx.moveTo(i*16,0);ctx.lineTo(i*16,canvas.height);ctx.stroke();}
    for(let i=0;i<=map.height;i++){ctx.beginPath();ctx.moveTo(0,i*16);ctx.lineTo(canvas.width,i*16);ctx.stroke();}
    map.cells.forEach((name, index) => {
        if (!name || !availableTiles()[name]) return;
        const tx = index % map.width, ty = Math.floor(index / map.width);
        drawTileAt(ctx, availableTiles()[name], tx * 16, ty * 16, 2);
    });
}

function drawTileAt(ctx, rows, x, y, scale) {
    rows.forEach((row, py) => [...row].forEach((value, px) => {
        if (value !== '.') { ctx.fillStyle = GAME_PALETTE[parseInt(value,16)]; ctx.fillRect(x+px*scale,y+py*scale,scale,scale); }
    }));
}

function clearTilemap() {
    if (!confirm('Clear every tile from this map?')) return;
    tilemapHistory.push([...loadGameDraft().tilemap.cells]);loadGameDraft().tilemap.cells.fill('');saveGameDraft();drawTilemapEditor();
}
function undoTilemap(){const previous=tilemapHistory.pop();if(!previous)return;loadGameDraft().tilemap.cells=previous;saveGameDraft();drawTilemapEditor();}

function replaceFunctionCall(source, functionName, replacement) {
    const start = source.indexOf(functionName + '(');
    if (start < 0) return null;
    let depth = 0, quote = '', escaped = false;
    for (let i = start + functionName.length; i < source.length; i++) {
        const ch = source[i];
        if (quote) { if (escaped) escaped=false; else if (ch==='\\') escaped=true; else if (ch===quote) quote=''; continue; }
        if (ch==='"' || ch==="'" || ch==='`') { quote=ch; continue; }
        if (ch==='(') depth++;
        if (ch===')' && --depth===0) return source.slice(0,start)+replacement+source.slice(i+1);
    }
    return null;
}

function insertTilemapCode() {
    const map = loadGameDraft().tilemap, symbols = map.assignments;
    const rows = Array.from({length: map.height}, (_, y) => Array.from({length: map.width}, (_, x) => symbols[map.cells[y*map.width+x]] || '.').join(''));
    const levelCode = `const level = [\n${rows.map(row => `  '${row}'`).join(',\n')}\n]`;
    const used = [...new Set(map.cells.filter(Boolean))];
    const legendLines = used.map((name) => {
        const symbol = symbols[name];
        return symbol ? `    '${symbol}': { sprite: '${name}', solid: ${!NON_SOLID_TILES.has(name)} }` : null;
    }).filter(Boolean);
    const tilemapCall = `tilemap(level, {\n${legendLines.join(',\n')}\n  })`;
    let code = $('gameCode').value;
    const levelPattern = /const\s+level\s*=\s*\[[\s\S]*?\n\s*\]/;
    code = levelPattern.test(code) ? code.replace(levelPattern, levelCode) : levelCode + '\n\n' + code;
    const replaced = replaceFunctionCall(code, 'tilemap', tilemapCall);
    if (replaced) code = replaced;
    else if (/function\s+init\s*\(\s*\)\s*\{/.test(code)) code = code.replace(/function\s+init\s*\(\s*\)\s*\{/, (match) => match + '\n  ' + tilemapCall);
    else code += `\n\nfunction init() {\n  ${tilemapCall}\n}`;
    $('gameCode').value = code;
    updateGameCode();
    $('gameCode').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// DEV-ACCOUNT TODO: replace local persistence here with a server-authorized tile-library
// endpoint. The server must verify a developer role; hiding this panel in the client is not security.
function mountDevTileEditor() {
    const canvas = $('devTileCanvas'); if (!canvas) return;
    renderDevTilePalette(); renderDevTileList(); drawDevTileEditor();
    canvas.oncontextmenu = (event) => event.preventDefault();
    const paint = (event) => {
        const bounds=canvas.getBoundingClientRect(),px=Math.floor((event.clientX-bounds.left)*8/bounds.width),py=Math.floor((event.clientY-bounds.top)*8/bounds.height);
        if(px<0||py<0||px>7||py>7)return;
        devTilePixels[py*8+px]=event.buttons===2||event.button===2?'.':devTileColor;
        drawDevTileEditor();
    };
    canvas.onpointerdown=(event)=>{devTileHistory.push([...devTilePixels]);if(devTileHistory.length>50)devTileHistory.shift();devTileDrawing=true;canvas.setPointerCapture(event.pointerId);paint(event);};
    canvas.onpointermove=(event)=>{if(devTileDrawing)paint(event);};
    canvas.onpointerup=()=>{devTileDrawing=false;};
}

function renderDevTilePalette() {
    const el=$('devTilePalette');if(!el)return;
    el.innerHTML=GAME_PALETTE.map((color,index)=>{const key=index.toString(16);return `<button style="--swatch:${color}" class="pixel-swatch ${devTileColor===key?'selected':''}" onclick="devTileColor='${key}';renderDevTilePalette()" aria-label="Use ${color}"></button>`;}).join('');
}
function drawDevTileEditor() {
    const canvas=$('devTileCanvas');if(!canvas)return;const ctx=canvas.getContext('2d');
    ctx.fillStyle='#101116';ctx.fillRect(0,0,256,256);
    devTilePixels.forEach((value,index)=>{if(value!=='.'){ctx.fillStyle=GAME_PALETTE[parseInt(value,16)];ctx.fillRect((index%8)*32,Math.floor(index/8)*32,32,32);}});
    ctx.strokeStyle='rgba(255,255,255,.1)';ctx.lineWidth=1;
    for(let i=0;i<=8;i++){ctx.beginPath();ctx.moveTo(i*32,0);ctx.lineTo(i*32,256);ctx.stroke();ctx.beginPath();ctx.moveTo(0,i*32);ctx.lineTo(256,i*32);ctx.stroke();}
}
function newDevTile(){editingDevTile=null;devTilePixels=Array(64).fill('.');devTileHistory=[];if($('devTileName'))$('devTileName').value='';drawDevTileEditor();}
function undoDevTile(){const previous=devTileHistory.pop();if(previous){devTilePixels=previous;drawDevTileEditor();}}
function clearDevTile(){devTileHistory.push([...devTilePixels]);devTilePixels=Array(64).fill('.');drawDevTileEditor();}
function editDevTile(name){const builtIn=!!NATIVE_SPRITES[name];if(builtIn&&!isDeveloperAccount())return alert('Editing original tiles requires a verified developer account.');const rows=availableTiles()[name];if(!rows)return;editingDevTile=name;devTilePixels=rows.flatMap(row=>[...row]);devTileHistory=[];$('devTileName').value=name.replace(/^tile_/,'');drawDevTileEditor();}
async function saveDevTile(){
    const draft=loadGameDraft(),raw=$('devTileName').value.trim().toLowerCase().replace(/[^a-z0-9_]/g,'_').replace(/^_+|_+$/g,'');
    if(!raw)return alert('Give the tile a name.');
    const name='tile_'+raw;
    const editingBuiltIn=!!NATIVE_SPRITES[editingDevTile],targetBuiltIn=!!NATIVE_SPRITES[name];
    if((editingBuiltIn||targetBuiltIn)&&!isDeveloperAccount())return alert('Editing original tiles requires a verified developer account. Choose a new custom tile name instead.');
    if(draft.devTiles[name]&&editingDevTile!==name)return alert('A custom tile already uses that name.');
    const editingCustom=editingDevTile&&!NATIVE_SPRITES[editingDevTile];
    const projected=customPixelUsage(draft)-(editingCustom?64:0)+(targetBuiltIn?0:64);
    if(projected>GAME_MAX_CUSTOM_PIXELS)return alert(`This exceeds the ${GAME_MAX_CUSTOM_PIXELS}-pixel custom asset budget.`);
    if(editingDevTile&&editingDevTile!==name&&!NATIVE_SPRITES[editingDevTile]){delete draft.devTiles[editingDevTile];delete draft.tilemap.assignments[editingDevTile];draft.tilemap.cells=draft.tilemap.cells.map(cell=>cell===editingDevTile?name:cell);}
    const rows=Array.from({length:8},(_,y)=>devTilePixels.slice(y*8,y*8+8).join(''));
    if(targetBuiltIn){
        try { await api.saveNativeTile(name,rows); }
        catch(error){ return alert(`Could not save the built-in tile: ${error.message}`); }
        state.nativeTileOverrides[name]=rows;
        delete draft.devTiles[name];
    } else draft.devTiles[name]=rows;
    if(!draft.tilemap.assignments[name]){const used=new Set(Object.values(draft.tilemap.assignments));draft.tilemap.assignments[name]=[...'123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ@$%&+=?'].find(ch=>!used.has(ch))||'';}
    editingDevTile=name;saveGameDraft();renderDevTileList();renderTilemapPalette();renderNativeSprites();drawTilemapEditor();renderAssetBudgets();
}
async function deleteDevTile(name){
    const builtIn=!!NATIVE_SPRITES[name],action=builtIn?'Reset':'Delete';
    if(!confirm(`${action} ${name.replace('tile_','')}?`))return;
    const draft=loadGameDraft();
    if(builtIn){try{await api.resetNativeTile(name);}catch(error){return alert(`Could not reset the built-in tile: ${error.message}`);}delete state.nativeTileOverrides[name];}
    delete draft.devTiles[name];
    if(!builtIn){delete draft.tilemap.assignments[name];draft.tilemap.cells=draft.tilemap.cells.map(cell=>cell===name?'':cell);if(selectedTileName===name)selectedTileName=null;}
    if(editingDevTile===name)newDevTile();saveGameDraft();renderDevTileList();renderTilemapPalette();renderNativeSprites();drawTilemapEditor();renderAssetBudgets();
}
function renderDevTileList(){
    const el=$('devTileList');if(!el)return;const draft=loadGameDraft(),entries=Object.entries(availableTiles());
    el.innerHTML=entries.map(([name])=>{const builtIn=!!NATIVE_SPRITES[name],overridden=builtIn?!!state.nativeTileOverrides?.[name]:!!draft.devTiles[name],locked=builtIn&&!isDeveloperAccount();return `<div class="dev-tile-item ${overridden?'overridden':''} ${locked?'locked':''}"><button onclick="editDevTile(${js(name)})" ${locked?'disabled':''}><canvas data-dev-tile="${name}" width="32" height="32"></canvas><span>${esc(name.replace('tile_',''))}</span><small>${builtIn?(locked?'built-in · dev only':overridden?'built-in · edited':'built-in'):'custom · 64 px'}</small></button>${(overridden||!builtIn)&&!locked?`<button class="link danger" onclick="deleteDevTile(${js(name)})" aria-label="${builtIn?'Reset':'Delete'} ${esc(name)}">${builtIn?'↺':'×'}</button>`:''}</div>`;}).join('');
    el.querySelectorAll('[data-dev-tile]').forEach(canvas=>drawSpriteData(canvas.getContext('2d'),availableTiles()[canvas.dataset.devTile],4));
    const source=$('devTileSource');if(source)source.value='const NATIVE_SPRITES = '+JSON.stringify(availableTiles(),null,2).replace(/\n\s{6}/g,' ');
}
function renderAssetBudgets(){const label=pixelBudgetLabel();if($('spriteCount'))$('spriteCount').textContent=label;if($('tilePixelBudget'))$('tilePixelBudget').textContent=label;}

function stopGame() { if(gameRuntimeUrl){URL.revokeObjectURL(gameRuntimeUrl);gameRuntimeUrl=null;} }
function runGame() {
    const code=$('gameCode').value, lines=code.split('\n').length, error=$('gameError');
    if(lines>GAME_MAX_LINES || code.length>GAME_MAX_CHARS){error.hidden=false;error.textContent='Game exceeds the code limit. Trim it before playing.';return;}
    stopGame();error.hidden=true;const sprites=Object.fromEntries(loadGameDraft().sprites.map(s=>[s.name,{pixels:s.pixels,size:s.size||16}]));const runtimeTiles=availableTiles();
    const gameApi = `
const previousKeys = {}, cam = { x: 0, y: 0 };
let mapRows = [], mapLegend = {}, mapTileSize = 8;
const keyNames = n => ({left:['arrowleft','a'],right:['arrowright','d'],up:['arrowup','w'],down:['arrowdown','s'],a:['z',' '],b:['x']}[n] || [n]);
function btn(n) { return keyNames(n).some(k => keys[k]); }
function pressed(n) { return keyNames(n).some(k => keys[k] && !previousKeys[k]); }
function axis(negative, positive) { return (btn(positive) ? 1 : 0) - (btn(negative) ? 1 : 0); }
function camera(a=0,b=0) { cam.x=Math.round(a); cam.y=Math.round(b); }
function follow(o,anchorX=64,anchorY=64,ease=1) {
  const maxX=Math.max(0,(mapRows[0]?.length||16)*mapTileSize-128), maxY=Math.max(0,mapRows.length*mapTileSize-128);
  cam.x=Math.round(Math.max(0,Math.min(maxX,cam.x+(o.x-anchorX-cam.x)*ease)));
  cam.y=Math.round(Math.max(0,Math.min(maxY,cam.y+(o.y-anchorY-cam.y)*ease)));
}
function cls(color='#000') { x.fillStyle=color; x.fillRect(0,0,128,128); }
function rect(a,b,w,h,color='#fff') { x.fillStyle=color; x.fillRect(Math.round(a-cam.x),Math.round(b-cam.y),Math.round(w),Math.round(h)); }
function screenRect(a,b,w,h,color='#fff') { x.fillStyle=color; x.fillRect(Math.round(a),Math.round(b),Math.round(w),Math.round(h)); }
function circ(a,b,r,color='#fff') { a=Math.round(a-cam.x);b=Math.round(b-cam.y);r=Math.round(r);x.fillStyle=color;for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++)if(i*i+j*j<=r*r)x.fillRect(a+i,b+j,1,1); }
function drawText(s,a,b,color,world) { a=Math.round(a-(world?cam.x:0));b=Math.round(b-(world?cam.y:0));x.fillStyle=color;[...String(s).toUpperCase()].forEach((ch,n)=>{const g=font[ch];if(g)for(let i=0;i<15;i++)if(g[i]==='1')x.fillRect(a+n*4+i%3,b+Math.floor(i/3),1,1)}); }
function text(s,a,b,color='#fff') { drawText(s,a,b,color,true); }
function screenText(s,a,b,color='#fff') { drawText(s,a,b,color,false); }
function sprite(n,a,b,flip=false) { a=Math.round(a-cam.x);b=Math.round(b-cam.y);const rows=native[n];if(rows){const width=rows[0].length;rows.forEach((row,j)=>[...row].forEach((v,i)=>{if(v!=='.'){x.fillStyle=palette[parseInt(v,16)];x.fillRect(a+(flip?width-1-i:i),b+j,1,1)}}))}else if(custom[n]){const asset=custom[n],size=asset.size||16;asset.pixels.forEach((v,i)=>{if(v){x.fillStyle=v;x.fillRect(a+(flip?size-1-i%size:i%size),b+Math.floor(i/size),1,1)}})}else throw new Error('Unknown sprite: '+n); }
function screenSprite(n,a,b,flip=false) { const ox=cam.x,oy=cam.y;cam.x=0;cam.y=0;sprite(n,a,b,flip);cam.x=ox;cam.y=oy; }
function tilemap(rows,legend={},size=8) { mapRows=rows.map(r=>r.split('')); mapLegend=legend; mapTileSize=size; }
function tile(tx,ty) { return mapRows[ty]?.[tx] || '.'; }
function solidAt(px,py) { const ch=tile(Math.floor(px/mapTileSize),Math.floor(py/mapTileSize)); return !!mapLegend[ch]?.solid; }
function drawMap() { const s=mapTileSize,minX=Math.max(0,Math.floor(cam.x/s)),maxX=Math.min(mapRows[0]?.length||0,Math.ceil((cam.x+128)/s)+1),minY=Math.max(0,Math.floor(cam.y/s)),maxY=Math.min(mapRows.length,Math.ceil((cam.y+128)/s)+1);for(let ty=minY;ty<maxY;ty++)for(let tx=minX;tx<maxX;tx++){const def=mapLegend[tile(tx,ty)];if(!def)continue;const px=tx*s,py=ty*s;if(def.color){rect(px,py,s,s,def.color);if(def.top)rect(px,py,s,2,def.top)}if(def.sprite)sprite(def.sprite,px,py);} }
function body(a,b,w=8,h=8) { return {x:a,y:b,w,h,vx:0,vy:0,onGround:false}; }
function overlap(a,b) { return a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y; }
function hitsWorld(o) { const left=Math.floor(o.x/mapTileSize),right=Math.floor((o.x+o.w-.01)/mapTileSize),top=Math.floor(o.y/mapTileSize),bottom=Math.floor((o.y+o.h-.01)/mapTileSize);for(let ty=top;ty<=bottom;ty++)for(let tx=left;tx<=right;tx++)if(mapLegend[tile(tx,ty)]?.solid)return true;return false; }
function moveAxis(o,amount,key) { const steps=Math.max(1,Math.ceil(Math.abs(amount))),step=amount/steps;for(let i=0;i<steps;i++){o[key]+=step;if(hitsWorld(o)){o[key]-=step;if(key==='y'&&amount>0)o.onGround=true;o[key==='x'?'vx':'vy']=0;return false;}}return true; }
function physics(o,options={}) { for(let i=0;hitsWorld(o)&&i<mapTileSize*2;i++)o.y-=1;o.vy=Math.min(options.maxFall??4,o.vy+(options.gravity??.2));o.onGround=false;moveAxis(o,o.vx,'x');moveAxis(o,o.vy,'y');return o; }
function resetBody(o,a,b) { o.x=a;o.y=b;o.vx=0;o.vy=0;o.onGround=false;camera(0,0); }
function collect(o,ch) { const found=[];for(let ty=Math.floor(o.y/mapTileSize);ty<=Math.floor((o.y+o.h-.01)/mapTileSize);ty++)for(let tx=Math.floor(o.x/mapTileSize);tx<=Math.floor((o.x+o.w-.01)/mapTileSize);tx++)if(tile(tx,ty)===ch){found.push({x:tx,y:ty});mapRows[ty][tx]='.';}return found; }
function rememberKeys() { for(const k in keys) previousKeys[k]=keys[k]; }
`;
    const runtime=`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"><style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;display:grid;place-items:center;background:#050507;overflow:hidden}canvas{width:100%;height:100%;outline:0;image-rendering:pixelated;image-rendering:crisp-edges}#err{position:fixed;inset:auto 5px 5px;max-height:45%;overflow:auto;background:#5b1725;color:#fff;padding:7px;font:6px/1.4 monospace;white-space:pre-wrap}</style><canvas width="128" height="128" tabindex="0" autofocus></canvas><div id="err" hidden></div><script>'use strict';const c=document.querySelector('canvas'),x=c.getContext('2d',{alpha:false}),errorBox=document.querySelector('#err');x.imageSmoothingEnabled=false;c.focus();c.addEventListener('pointerdown',()=>c.focus());const showError=e=>{errorBox.hidden=false;errorBox.textContent=e.stack||e.message||String(e)};const keys={};const eventKey=e=>({ArrowLeft:'arrowleft',ArrowRight:'arrowright',ArrowUp:'arrowup',ArrowDown:'arrowdown',KeyA:'a',KeyD:'d',KeyW:'w',KeyS:'s',KeyZ:'z',KeyX:'x',Space:' '}[e.code]||e.key.toLowerCase());addEventListener('keydown',e=>{keys[eventKey(e)]=1;e.preventDefault()},{capture:true});addEventListener('keyup',e=>{keys[eventKey(e)]=0;e.preventDefault()},{capture:true});addEventListener('blur',()=>{for(const k in keys)keys[k]=0});addEventListener('error',e=>showError(e.error||e.message));addEventListener('unhandledrejection',e=>showError(e.reason));addEventListener('message',e=>{if(e.data?.type==='game-key')keys[e.data.key]=e.data.down});const palette=${JSON.stringify(GAME_PALETTE)},native=${JSON.stringify(runtimeTiles)},custom=${JSON.stringify(sprites)},font={A:'010101111101101',B:'110101110101110',C:'011100100100011',D:'110101101101110',E:'111100110100111',F:'111100110100100',G:'011100101101011',H:'101101111101101',I:'111010010010111',J:'001001001101010',K:'101101110101101',L:'100100100100111',M:'101111111101101',N:'101111111111101',O:'010101101101010',P:'110101110100100',Q:'010101101111011',R:'110101110101101',S:'011100010001110',T:'111010010010010',U:'101101101101111',V:'101101101101010',W:'101101111111101',X:'101101010101101',Y:'101101010010010',Z:'111001010100111',0:'111101101101111',1:'010110010010111',2:'110001111100111',3:'110001011001110',4:'101101111001001',5:'111100110001110',6:'011100111101111',7:'111001010010010',8:'111101111101111',9:'111101111001110','!':'010010010000010','?':'110001010000010','.':'000000000000010',':':'000010000010000','-':'000000111000000','/':'001001010100100'};${gameApi}try{${code.replace(/<\/script/gi,'<\\/script')}\nif(typeof init==='function')init();let last=0,stopped=false;function loop(t){if(stopped)return;try{if(t-last>16){last=t;if(typeof update==='function')update();if(typeof draw==='function')draw();rememberKeys()}}catch(e){stopped=true;showError(e);return}requestAnimationFrame(loop)}requestAnimationFrame(loop)}catch(e){showError(e)}<\/script>`;
    const blob=new Blob([runtime],{type:'text/html'}); gameRuntimeUrl=URL.createObjectURL(blob); $('gameScreen').outerHTML=`<iframe id="gameScreen" class="game-screen" sandbox="allow-scripts" src="${gameRuntimeUrl}" title="Game preview" tabindex="0"></iframe>`;
    requestAnimationFrame(() => $('gameScreen')?.focus());
}

function forwardGameKey(event, down) {
    if (state.view !== 'gameDev') return;
    if (event.target?.matches?.('textarea,input')) return;
    const key = event.key.toLowerCase();
    if (!['arrowleft','arrowright','arrowup','arrowdown','a','d','w','s','z','x',' '].includes(key)) return;
    $('gameScreen')?.contentWindow?.postMessage({ type: 'game-key', key, down }, '*');
    event.preventDefault();
}
function setGameControl(key, down) {
    $('gameScreen')?.contentWindow?.postMessage({ type: 'game-key', key, down }, '*');
}
syncStateFromLocation();
addEventListener('keydown', (event) => forwardGameKey(event, true));
addEventListener('keyup', (event) => forwardGameKey(event, false));
addEventListener('popstate', () => {
    closeShellMenus();
    const previousFeed = feedKey();
    syncStateFromLocation();
    if (previousFeed !== feedKey()) resetFeed();
    shownPage = null;
    render();
});
finishGoogleLogin().finally(render);
