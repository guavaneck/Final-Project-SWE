const TOKEN_KEY = 'token';

const getToken = () => localStorage.getItem(TOKEN_KEY);
const setToken = (token) => token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY);

async function request(method, path, body, signal) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = getToken();
  if (token) headers['Authorization'] = 'Bearer ' + token;

  const res = await fetch('/api' + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal
  });

  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) setToken(null);
    const error = new Error(data.error || `Request failed (${res.status})`);
    error.status = res.status;
    throw error;
  }
  return data;
}

// Login and register return only the basics; GET /auth/me adds bio, avatar, and createdAt.
const toUser = (u) => ({
  id: u.id,
  name: u.username,
  displayName: u.displayName,
  email: u.email,
  isDeveloper: Boolean(u.isDeveloper),
  isAdmin: u.role === 'admin',
  isPrivate: Boolean(u.isPrivate),
  bio: u.bio ?? '',
  joined: u.createdAt ? Date.parse(u.createdAt) : null,
  avatarUrl: u.avatar ? u.avatar.url : null
});

// A community's custom images; null means the default look.
const toCommunityImages = (c) => ({logoUrl: c.logo?.url ?? null, bannerUrl: c.banner?.url ?? null});

// admin: a site admin (shown everywhere). mod: moderates the community this post or comment is in.
const toBadges = (author) => ({admin: author?.role === 'admin', mod: Boolean(author?.isModerator)});

const toComment = (c) => ({
  id: c.id,
  author: c.author ? c.author.username : '[deleted]',
  authorId: c.authorId,
  authorBadges: toBadges(c.author),
  body: c.body ?? '[deleted]',
  deleted: Boolean(c.deletedAt),
  created: Date.parse(c.createdAt),
  score: c.score ?? 0,
  vote: c.viewerVote ?? 0,
  replies: (c.replies || []).map(toComment)
});

// Only media with a URL can be shown; the API leaves url null until an upload is ready.
const toMedia = (m) => ({
  id: m.id,
  kind: m.mimeType.startsWith('video/') ? 'video' : 'image',
  mimeType: m.mimeType,
  url: m.url,
  width: m.width,
  height: m.height,
  durationSeconds: m.durationSeconds
});

// Uploads straight to storage with the signed request from POST /api/media.
// XHR rather than fetch so large videos can report progress.
function putFile(upload, file, onProgress, signal) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(upload.method, upload.url);
    for (const [name, value] of Object.entries(upload.headers || {})) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress && onProgress(e.loaded / e.total);
    xhr.onload = () => xhr.status >= 200 && xhr.status < 300
      ? resolve()
      : reject(new Error(`Upload to storage failed (${xhr.status})`));
    xhr.onerror = () => reject(new Error('Upload to storage failed. Check your connection and try again.'));
    xhr.onabort = () => reject(Object.assign(new Error('Upload cancelled'), {cancelled: true}));
    if (signal) signal.addEventListener('abort', () => xhr.abort());
    xhr.send(file);
  });
}

const toPost = (p, comments = null) => ({
  id: p.publicId,
  communityId: p.communityId,
  communitySlug: p.community?.slug,
  author: p.author.username,
  authorId: p.authorId,
  authorBadges: toBadges(p.author),
  postType: p.postType,
  title: p.title,
  body: p.body ?? '',
  externalUrl: p.externalUrl,
  media: (p.media || []).filter((m) => m.url).map(toMedia),
  score: p.score,
  vote: p.viewerVote ?? 0,
  created: Date.parse(p.createdAt),
  // Only on a single post: whether the viewer can remove others' posts and comments here (admin or moderator).
  canRemove: Boolean(p.viewerCanRemove),
  comments
});

const api = {
  // Auth
  isLoggedIn: () => Boolean(getToken()),
  register: async ({username, email, displayName, password}) => {
    const data = await request('POST', '/auth/register', {username, email, displayName, password});
    setToken(data.token);
    return toUser(data.user);
  },
  login: async (login, password) => {
    const data = await request('POST', '/auth/login', {login, password});
    setToken(data.token);
    return toUser(data.user);
  },
  startGoogleLogin: () => request('GET', '/auth/google/start'),
  exchangeGoogleLogin: async (code) => {
    const data = await request('POST', '/auth/google/exchange', {code});
    setToken(data.token);
    return toUser(data.user);
  },
  logout: async () => {
    try { await request('POST', '/auth/logout'); } finally { setToken(null); }
  },

  // Users
  getUser: async () => toUser((await request('GET', '/auth/me')).user),
  // locked: a private account the viewer can't see into; only its name and avatar come back.
  // viewer: how the logged-in user is connected to this one (null on your own profile).
  getPublicUser: async (username) => {
    const {user, viewer} = await request('GET', `/users/${encodeURIComponent(username)}`);
    return {
      ...toUser(user),
      locked: Boolean(user.locked),
      followerCount: user._count?.followers ?? null,
      followingCount: user._count?.following ?? null,
      viewer: viewer ?? null
    };
  },
  updateUser: async ({username, displayName, bio}) =>
    toUser((await request('PATCH', '/users/me', {username, displayName, bio})).user),
  // Signs out the user's other sessions; this one stays logged in. Accounts made with Google that have no
  // password yet leave currentPassword out.
  changePassword: (currentPassword, newPassword) =>
    request('PUT', '/users/me/password', currentPassword ? {currentPassword, newPassword} : {newPassword}),
  // Settings: birthday ('YYYY-MM-DD' or null), isPrivate, hasPassword, google {linked, email, signInEnabled}.
  getSettings: () => request('GET', '/users/me/settings'),
  updateSettings: (changes) => request('PATCH', '/users/me/settings', changes),
  unlinkGoogle: () => request('DELETE', '/users/me/google'),
  // Returns Google's consent page; finishing it comes back to /settings?google=<outcome>.
  startGoogleLink: async () => (await request('POST', '/auth/google/link')).authorizationUrl,
  listFollowRequests: async () => (await request('GET', '/users/me/follow-requests'))
    .map((r) => ({...toUser(r.user), requestedAt: Date.parse(r.requestedAt)})),
  listSentFollowRequests: async () => new Set(await request('GET', '/users/me/follow-requests/sent')),
  approveFollowRequest: (userId) => request('PUT', `/users/me/follow-requests/${userId}`),
  declineFollowRequest: (userId) => request('DELETE', `/users/me/follow-requests/${userId}`),
  setAvatar: async (file) => {
    const media = await api.uploadMedia(file);
    return toUser((await request('PUT', '/users/me/avatar', {mediaId: media.id})).user);
  },
  removeAvatar: async () => toUser((await request('DELETE', '/users/me/avatar')).user),
  listFollowing: async () => new Set(await request('GET', '/users/me/following')),
  // Resolves to 'following', or 'requested' for a private account (its owner must approve).
  followUser: async (id) => (await request('PUT', `/users/${id}/follow`)).status,
  // Also cancels a pending follow request.
  unfollowUser: (id) => request('DELETE', `/users/${id}/follow`),
  listFollows: async (username, list, cursor) => {
    const query = cursor ? `?${new URLSearchParams({cursor})}` : '';
    const data = await request('GET', `/users/${encodeURIComponent(username)}/${list}${query}`);
    return {users: data.users.map(toUser), nextCursor: data.nextCursor};
  },

  // Communities
  listCommunities: async () => (await request('GET', '/communities')).map((c) => ({
    id: c.id,
    name: c.slug,
    title: c.name,
    desc: c.description ?? '',
    members: c._count.memberships,
    createdAt: c.createdAt,
    joined: Boolean(c.viewerJoined),
    mods: [],
    ...toCommunityImages(c)
  })),
  // One community, by ID or by name (its slug), with whether the viewer moderates it.
  getCommunity: async (idOrSlug) => {
    const c = await request('GET', `/communities/${encodeURIComponent(idOrSlug)}`);
    return {id: c.id, slug: c.slug, isModerator: Boolean(c.viewer?.isModerator), ...toCommunityImages(c)};
  },
  // Whether a name is free for a new community: {available, reason: 'invalid' | 'taken', error}.
  checkCommunitySlug: (slug, signal) =>
    request('GET', `/communities/slug-available?${new URLSearchParams({slug})}`, undefined, signal),
  // Moderators: image is 'logo' or 'banner'. Uploads the file, then sets it. Returns the new images.
  setCommunityImage: async (id, image, file) => {
    const media = await api.uploadMedia(file);
    return toCommunityImages(await request('PUT', `/communities/${id}/${image}`, {mediaId: media.id}));
  },
  removeCommunityImage: async (id, image) => toCommunityImages(await request('DELETE', `/communities/${id}/${image}`)),
  // Admins: removes the logo and banner, back to the default look.
  resetCommunityAppearance: async (id) => toCommunityImages(await request('DELETE', `/communities/${id}/appearance`)),
  createCommunity: ({slug, name, description}) => request('POST', '/communities', {slug, name, description}),
  joinCommunity: (id) => request('PUT', `/communities/${id}/membership`),
  leaveCommunity: (id) => request('DELETE', `/communities/${id}/membership`),

  searchSuggestions: (q, signal) => request('GET', `/search/suggestions?${new URLSearchParams({q})}`, undefined, signal),
  searchForum: (q, submitted) => submitted
    ? request('POST', '/search', {q})
    : request('GET', `/search?${new URLSearchParams({q})}`),

  // Posts
  // One page of a feed, sorted by sort ('hot', 'new', or 'top'; t is the time range for 'top').
  // Pass the previous page's nextCursor to get the next one; nextCursor is null on the last page.
  listPosts: async (communityId, {cursor, sort, t} = {}) => {
    const path = communityId ? `/communities/${communityId}/posts` : '/posts/feed';
    const params = new URLSearchParams();
    if (sort) params.set('sort', sort);
    if (sort === 'top' && t) params.set('t', t);
    if (cursor) params.set('cursor', cursor);
    const query = params.toString();
    const data = await request('GET', query ? `${path}?${query}` : path);
    return {posts: data.posts.map((p) => toPost(p)), nextCursor: data.nextCursor ?? null};
  },
  popularPosts: async () => {
    const posts = await request('GET', '/posts/popular');
    return {posts: posts.map((p) => toPost(p)), nextCursor: null};
  },
  listPico8Posts: async (cursor) => {
    const query = cursor ? '?' + new URLSearchParams({cursor}) : '';
    const data = await request('GET', '/posts/pico8' + query);
    return {posts: data.posts.map((p) => toPost(p)), nextCursor: data.nextCursor ?? null};
  },
  listUserPosts: async (username, cursor) => {
    const params = new URLSearchParams({sort: 'new'});
    if (cursor) params.set('cursor', cursor);
    const data = await request('GET', `/users/${encodeURIComponent(username)}/posts?${params}`);
    return {posts: data.posts.map((p) => toPost(p)), nextCursor: data.nextCursor ?? null};
  },
  getPost: async (id) => {
    const [post, comments] = await Promise.all([
      request('GET', `/posts/${id}`),
      request('GET', `/posts/${id}/comments`)
    ]);
    return toPost(post, comments.map(toComment));
  },
  createPost: async ({communityId, title, body, postType = 'text', externalUrl, mediaIds, gameFiles}) =>
    toPost(await request('POST', gameFiles ? '/posts/pico8' : '/posts',
      {communityId, postType, title, body, externalUrl, mediaIds, gameFiles})),
  deletePost: async (id) => { await request('DELETE', `/posts/${id}`); },
  deleteComment: async (postId, commentId) => { await request('DELETE', `/posts/${postId}/comments/${commentId}`); },

  votePost: (id, value) => value
    ? request('PUT', `/posts/${id}/vote`, {value})
    : request('DELETE', `/posts/${id}/vote`),
  recordPostView: (id) => request('POST', `/posts/${id}/view`),
  sharePost: (id) => request('POST', `/posts/${id}/share`),
  getCreatorAnalytics: (range = '30d') => request('GET', `/analytics/creator?range=${encodeURIComponent(range)}`),
  getYouTubeStatus: () => request('GET', '/youtube/status'),
  getYouTubeAnalytics: (range = '30d') => request('GET', `/youtube/analytics?range=${encodeURIComponent(range)}`),
  startYouTubeConnect: () => request('GET', '/youtube/connect'),
  disconnectYouTube: () => request('DELETE', '/youtube/connection'),
  listNativeTiles: () => request('GET', '/game-assets/tiles'),
  saveNativeTile: (name, rows) => request('PUT', `/game-assets/tiles/${encodeURIComponent(name)}`, {rows}),
  resetNativeTile: (name) => request('DELETE', `/game-assets/tiles/${encodeURIComponent(name)}`),

  // Media: declare the file, PUT it to storage, then have the API check it.
  // Rejections (wrong type, too big, failed checks) throw with the API's reason as the message.
  uploadMedia: async (file, {onProgress, signal} = {}) => {
    const {media, upload} = await request('POST', '/media', {mimeType: file.type, sizeBytes: file.size});
    await putFile(upload, file, onProgress, signal);
    return toMedia(await request('POST', `/media/${media.id}/complete`));
  },

  // Comments
  addComment: async (postId, body, parentId) =>
    toComment(await request('POST', `/posts/${postId}/comments`, {body, parentId})),
  voteComment: (postId, commentId, value) => value
    ? request('PUT', `/posts/${postId}/comments/${commentId}/vote`, {value})
    : request('DELETE', `/posts/${postId}/comments/${commentId}/vote`)
};
