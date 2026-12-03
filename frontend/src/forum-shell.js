// Shared navigation for every route rendered inside the forum layout.
const accountMenu = document.getElementById('accountMenu');
const browseButton = document.querySelector('.nav-toggle');

function closeShellMenus() {
    accountMenu.open = false;
    browseButton.setAttribute('aria-expanded', 'false');
    $('forumNav').classList.remove('is-open');
}

browseButton.addEventListener('click', () => {
    const open = $('forumNav').classList.toggle('is-open');
    browseButton.setAttribute('aria-expanded', String(open));
    accountMenu.open = false;
});

document.addEventListener('click', (event) => {
    if (!accountMenu.contains(event.target)) accountMenu.open = false;
    const link = event.target.closest('.forum-bar a, .forum-nav a');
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

function updateShell(loggedIn) {
    const user = loggedIn && state.user;
    const community = loggedIn && state.communities.find((c) => c.id === state.communityId);
    document.body.classList.toggle('signed-out', !loggedIn);
    for (const id of ['q', 'newPostBtn', 'popularLink', 'communityNav']) $(id).hidden = !loggedIn;
    accountMenu.hidden = !user;
    if (!user) accountMenu.open = false;
    $('accountName').textContent = user ? user.name : '';
    $('accountEmail').textContent = user ? user.email : '';
    $('accountAvatar').textContent = user ? user.name.charAt(0).toUpperCase() : '';
    $('aboutText').textContent = community
        ? `c/${community.name} · ${community.members} ${community.members === 1 ? 'member' : 'members'}`
        : 'Community-run forum.';
    $('communities').innerHTML = loggedIn ? [...state.communities]
        .sort((a, b) => Number(b.joined) - Number(a.joined))
        .map((c) => `<a class="navitem" href="/communities/${esc(encodeURIComponent(c.id))}">
            <img src="/frontend/src/community-avatar.svg" alt=""><span>c/${esc(c.name)}</span>
        </a>`).join('') : '';
    for (const link of document.querySelectorAll('.forum-nav a, .account-panel a')) {
        if (link.pathname === location.pathname) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
    }
}
