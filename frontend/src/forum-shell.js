// Shared navigation for every route rendered inside the forum layout.
const accountMenu = document.getElementById('accountMenu');
const browseButton = document.querySelector('.nav-toggle');

function closeShellMenus() {
    closeForumSearch();
    accountMenu.open = false;
    browseButton.setAttribute('aria-expanded', 'false');
    $('forumNav').classList.remove('is-open');
}

browseButton.addEventListener('click', () => {
    closeForumSearch();
    const open = $('forumNav').classList.toggle('is-open');
    browseButton.setAttribute('aria-expanded', String(open));
    accountMenu.open = false;
});

document.addEventListener('click', (event) => {
    if (!accountMenu.contains(event.target)) accountMenu.open = false;
    const link = event.target.closest('.forum-bar a, .forum-nav a, .forum-aside a, a.search-result');
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const route = stateFromPath(link.pathname);
    if (!route) return;
    event.preventDefault();
    go(route.view, route);
});

document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (accountMenu.open) accountMenu.querySelector('summary').focus();
    else if (browseButton.getAttribute('aria-expanded') === 'true') browseButton.focus();
    closeShellMenus();
});

// A community's logo, or the generic icon when it hasn't set one.
const communityIcon = (community) => community.logoUrl || '/frontend/src/community-avatar.svg';

function updatePopularCommunities(visible) {
    $('popularCommunities').hidden = !visible;
    if (!visible) return;

    const ranked = [...state.communities].sort((a, b) =>
        b.members - a.members || a.name.localeCompare(b.name)
    );
    const entries = ranked.map((community) => {
        const count = community.members;
        return `<li><a class="navitem" href="/communities/${esc(encodeURIComponent(community.id))}">
          <img class="community-icon" src="${esc(communityIcon(community))}" alt="">
          <span><strong>c/${esc(community.name)}</strong>
            <small class="meta">${count.toLocaleString()} ${count === 1 ? 'member' : 'members'}</small></span>
        </a></li>`;
    });
    $('popularCommunityList').innerHTML = entries.slice(0, 5).join('');
    $('extraCommunityList').innerHTML = entries.slice(5).join('');
    $('moreCommunities').hidden = entries.length <= 5;
    if (entries.length <= 5) $('moreCommunities').open = false;
}

function updateShell(loggedIn) {
    const user = loggedIn && state.user;
    const community = loggedIn && state.view === 'home'
        ? state.communities.find((c) => c.id === state.communityId)
        : null;
    document.body.classList.toggle('signed-out', !loggedIn);
    for (const id of ['forumSearch', 'newPostBtn', 'popularLink', 'communityNav']) $(id).hidden = !loggedIn;
    if (!loggedIn) closeForumSearch();
    accountMenu.hidden = !user;
    if (!user) accountMenu.open = false;
    $('accountName').innerHTML = user ? esc(user.name) + userBadges({ admin: user.isAdmin }) : '';
    $('accountEmail').textContent = user ? user.email : '';
    $('accountAvatar').textContent = user ? user.name.charAt(0).toUpperCase() : '';
    const showPopular = loggedIn && state.communities.length > 0
        && (state.view === 'home' || state.view === 'popular');
    $('forumRail').hidden = !community && !showPopular;
    updatePopularCommunities(showPopular);
    $('communityAbout').hidden = !community;
    if (community) {
        $('communityMembers').textContent = community.members.toLocaleString();
        $('communityCreatedRow').hidden = !community.createdAt;
        if (community.createdAt) {
            const created = $('communityCreated');
            created.dateTime = community.createdAt;
            created.textContent = new Date(community.createdAt).toLocaleDateString(undefined, {
                year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC'
            });
        }
    }
    $('communities').innerHTML = loggedIn ? [...state.communities]
        .sort((a, b) => Number(b.joined) - Number(a.joined))
        .map((c) => `<a class="navitem" href="/communities/${esc(encodeURIComponent(c.id))}">
            <img class="community-icon" src="${esc(communityIcon(c))}" alt=""><span>c/${esc(c.name)}</span>
        </a>`).join('') : '';
    for (const link of document.querySelectorAll('.forum-nav a, .account-panel a, .forum-aside a')) {
        if (link.pathname === location.pathname) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
    }
}
