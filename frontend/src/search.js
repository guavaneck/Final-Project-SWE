const forumSearch = document.getElementById('forumSearch');
const searchInput = forumSearch.elements.q;
const searchPanel = document.getElementById('searchPanel');
const searchOptions = document.getElementById('searchOptions');
const searchStatus = document.getElementById('searchStatus');
const searchSubmit = forumSearch.querySelector('.search-submit');
const trendIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" focusable="false">
    <path d="M3 17l6-6 4 4 8-8m-6 0h6v6"/>
</svg>`;
let searchRequest;
let searchTimer;
let activeSuggestion = -1;
let searchChoices = [];

function updateSearchSelection(index) {
    searchOptions.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
    activeSuggestion = index;
    const option = document.getElementById(`search-option-${index}`);
    if (option) {
        option.setAttribute('aria-selected', 'true');
        searchInput.setAttribute('aria-activedescendant', option.id);
        option.scrollIntoView({block: 'nearest'});
    } else {
        searchInput.removeAttribute('aria-activedescendant');
    }
}

function closeForumSearch() {
    clearTimeout(searchTimer);
    searchRequest?.abort();
    searchInput.setAttribute('aria-expanded', 'false');
    forumSearch.classList.remove('is-open');
    searchPanel.hidden = true;
    searchSubmit.hidden = true;
    updateSearchSelection(-1);
}

function showSearchStatus(message) {
    searchStatus.hidden = !message;
    searchStatus.textContent = message;
}

function showSearchSuggestions(query, {trending, communities, posts}) {
    const groups = [
        ['Trending searches', trending.map((term) => ({title: term, term}))],
        [query ? 'Communities' : 'Popular communities', communities.map((c) => ({title: `c/${c.slug}`, detail: c.name, href: `/c/${encodeURIComponent(c.slug)}`, icon: c.slug.charAt(0).toUpperCase()}))],
        ['Posts', posts.map((post) => ({title: post.title, detail: `c/${post.community}`, href: `/posts/${post.id}`, icon: '≡'}))]
    ];
    searchOptions.innerHTML = groups.filter(([, items]) => items.length).map(([label, items]) => `
      <div role="group" aria-label="${label}">
        <div class="search-group-label" aria-hidden="true">${label}</div>
        ${items.map((item) => {
            const index = searchChoices.push(item) - 1;
            return `<div class="search-option" id="search-option-${index}" data-index="${index}" role="option" aria-selected="false">
              <span class="search-option-icon" aria-hidden="true">${item.term ? trendIcon : esc(item.icon)}</span>
              <span class="search-option-text"><strong>${esc(item.title)}</strong>${item.detail ? `<small>${esc(item.detail)}</small>` : ''}</span>
            </div>`;
        }).join('')}
      </div>`).join('');
    showSearchStatus(searchChoices.length ? '' : query ? 'No suggestions found.' : 'No trending searches yet.');
}

function openForumSearch() {
    clearTimeout(searchTimer);
    searchRequest?.abort();
    searchInput.setAttribute('aria-expanded', 'true');
    forumSearch.classList.add('is-open');
    accountMenu.open = false;
    searchPanel.hidden = false;
    searchSubmit.hidden = false;
    const query = searchInput.value.trim();
    searchSubmit.disabled = !query;
    updateSearchSelection(-1);
    searchOptions.replaceChildren();
    searchChoices = [];
    showSearchStatus('Loading suggestions…');

    const request = new AbortController();
    searchRequest = request;
    searchTimer = setTimeout(async () => {
        try {
            const suggestions = await api.searchSuggestions(query, request.signal);
            if (!request.signal.aborted) showSearchSuggestions(query, suggestions);
        } catch (error) {
            if (request.signal.aborted) return;
            if (error.status === 401) render();
            else showSearchStatus('Suggestions are unavailable. You can still submit a search.');
        }
    }, query ? 160 : 0);
}

function submitForumSearch(term) {
    const searchQuery = term.trim().replace(/\s+/g, ' ');
    if (!searchQuery) return;
    go('search', {searchQuery, searchSubmitted: true});
}

function chooseSearchSuggestion(index) {
    const {href, term} = searchChoices[index];
    if (term) return submitForumSearch(term);
    const route = stateFromPath(href);
    go(route.view, route);
}

searchInput.addEventListener('focus', openForumSearch);
searchInput.addEventListener('input', openForumSearch);
searchInput.addEventListener('click', () => {
    if (searchPanel.hidden) openForumSearch();
});
searchInput.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape' && !searchPanel.hidden) {
        event.preventDefault();
        event.stopPropagation();
        closeForumSearch();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (searchPanel.hidden) return openForumSearch();
        const last = searchChoices.length - 1;
        if (last < 0) return;
        const next = event.key === 'ArrowDown' ? activeSuggestion + 1 : activeSuggestion - 1;
        updateSearchSelection(next > last ? 0 : next < 0 ? last : next);
    } else if (event.key === 'Enter' && !searchPanel.hidden && activeSuggestion >= 0) {
        event.preventDefault();
        chooseSearchSuggestion(activeSuggestion);
    }
});
forumSearch.addEventListener('submit', (event) => {
    event.preventDefault();
    submitForumSearch(searchInput.value);
});
searchOptions.addEventListener('mousedown', (event) => event.preventDefault());
searchOptions.addEventListener('click', (event) => {
    const option = event.target.closest('[data-index]');
    if (option) chooseSearchSuggestion(Number(option.dataset.index));
});
document.addEventListener('pointerdown', (event) => {
    if (!searchPanel.hidden && !forumSearch.contains(event.target)) closeForumSearch();
});
forumSearch.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !forumSearch.contains(event.relatedTarget)) closeForumSearch();
});

async function searchResultsView() {
    const {searchQuery, searchSubmitted} = state;
    state.searchSubmitted = false;
    if (!searchQuery) return '<div class="empty">Enter a search to find posts and communities.</div>';
    const {communities, posts} = await api.searchForum(searchQuery, searchSubmitted);
    const sections = [
        ['Communities', communities.map((c) => ({href: `/c/${encodeURIComponent(c.slug)}`, title: `c/${c.slug}`, detail: c.name}))],
        ['Posts', posts.map((p) => ({href: `/posts/${p.id}`, title: p.title, detail: `c/${p.community}`, excerpt: p.excerpt}))]
    ];
    return `<h1 class="search-results-title">Results for “${esc(searchQuery)}”</h1>` + (sections.map(([title, items]) => items.length ? `
      <section class="search-results-section">
        <h2>${title}</h2>
        <ul>${items.map((item) => `<li><a class="card search-result" href="${esc(item.href)}">
          <strong>${esc(item.title)}</strong><small class="meta">${esc(item.detail)}</small>
          ${item.excerpt ? `<span>${esc(item.excerpt)}</span>` : ''}
        </a></li>`).join('')}</ul>
      </section>` : '').join('') || '<div class="empty">No posts or communities found.</div>');
}
