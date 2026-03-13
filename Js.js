
    let _jsonpId = 0;
    function deezerFetch(path) {
        return new Promise((resolve, reject) => {
            const cbName = '__dz_cb_' + (++_jsonpId);
            const script = document.createElement('script');
            const sep = path.includes('?') ? '&' : '?';
            script.src = `https://api.deezer.com${path}${sep}callback=${cbName}&output=jsonp`;
            const timer = setTimeout(() => {
                delete window[cbName]; document.body.removeChild(script);
                reject(new Error('Deezer request timed out'));
            }, 10000);
            window[cbName] = (data) => {
                clearTimeout(timer); delete window[cbName]; document.body.removeChild(script);
                if (data.error) reject(new Error(data.error.message || 'Deezer error'));
                else resolve(data);
            };
            script.onerror = () => {
                clearTimeout(timer); delete window[cbName]; document.body.removeChild(script);
                reject(new Error('Failed to load Deezer script'));
            };
            document.body.appendChild(script);
        });
    }

    let currentSearchType = 'track';
    let currentAudio = null;
    let isPlaying = false;
    let currentTrack = null;
    let currentQueue = [];
    let currentTrackIndex = -1;
    let isShuffled = false;
    let repeatMode = 0;
    let playlists = JSON.parse(localStorage.getItem('playlists') || 'null') || [];
    let recentTracks = JSON.parse(localStorage.getItem('recentTracks') || '[]');
    let currentTrackForPlaylist = null;

    if (playlists.length === 0) {
        playlists = [
            { id: 'favorites', name: 'Favorites', tracks: [], icon: 'fas fa-heart', createdAt: new Date().toISOString() },
            { id: 'recent', name: 'Recently Played', tracks: recentTracks, icon: 'fas fa-history', createdAt: new Date().toISOString() }
        ];
        localStorage.setItem('playlists', JSON.stringify(playlists));
    }

    function setSearchType(type) {
        currentSearchType = type;
        document.querySelectorAll('.chip').forEach(b => b.classList.remove('active'));
        document.querySelector(`[data-type="${type}"]`).classList.add('active');
        const q = document.getElementById('searchInput').value.trim();
        if (!q) loadHomePage();
    }

    function showError(msg) {
        const el = document.getElementById('errorAlert');
        document.getElementById('errorMessage').textContent = msg;
        el.style.display = 'flex';
        setTimeout(() => el.style.display = 'none', 6000);
    }

    async function performSearch() {
        const q = document.getElementById('searchInput').value.trim();
        if (!q) { loadHomePage(); return; }
        const rc = document.getElementById('resultsContainer');
        rc.innerHTML = `<div class="loading"><div class="loading-spinner"></div><p>Searching for "${q}"…</p></div>`;
        try {
            const data = await deezerFetch(`/search?q=${encodeURIComponent(q)}&type=${currentSearchType}&limit=30`);
            const results = data.data || [];
            if (!results.length) {
                document.getElementById('resultsTitle').textContent = 'No Results';
                document.getElementById('resultsCount').textContent = '0 results';
                rc.innerHTML = `<div class="empty-state"><div class="empty-icon"><i class="fas fa-search"></i></div><h3>No matches found</h3><p>Try different keywords</p></div>`;
                return;
            }
            displayResults(results, q);
        } catch(e) {
            showError('Could not reach Deezer. Check your connection.');
            rc.innerHTML = `<div class="empty-state"><div class="empty-icon"><i class="fas fa-exclamation-triangle"></i></div><h3>Connection Failed</h3><p>${e.message}</p></div>`;
        }
    }

    function displayResults(results, query) {
        const rc = document.getElementById('resultsContainer');
        const label = currentSearchType === 'track' ? 'Songs' : 'Albums';
        document.getElementById('resultsTitle').textContent = query ? `${label} — "${query}"` : `Recommended ${label}`;
        document.getElementById('resultsCount').textContent = `${results.length} results`;
        if (currentSearchType === 'track') {
            currentQueue = results;
            rc.innerHTML = `<div class="results-grid">${results.map((item, i) => createCard(item, i)).join('')}</div>`;
        } else {
            rc.innerHTML = `<div class="results-grid">${results.map((item, i) => createAlbumCard(item, i)).join('')}</div>`;
        }
        animateCards();
    }

    function createCard(item, index) {
        if (currentSearchType === 'track') {
            const fav = isTrackInPlaylist(item, 'favorites');
            return `<div class="card" data-index="${index}">
                <div class="card-content">
                    <div class="card-header">
                        <div class="card-image-wrapper">
                            ${item.album?.cover_medium
                                ? `<img src="${item.album.cover_medium}" alt="" class="card-image">`
                                : `<div class="card-icon"><i class="fas fa-music"></i></div>`}
                            <div style="min-width:0;">
                                <div class="card-title">${escapeHtml(item.title||'Unknown')}</div>
                                <div class="card-subtitle">${escapeHtml(item.artist?.name||'Unknown')}</div>
                            </div>
                        </div>
                        <div class="card-actions">
                            <button class="favorite-btn ${fav?'active':''}" onclick="toggleFavorite(this,${JSON.stringify(item).replace(/"/g,'&quot;')})">
                                <i class="${fav?'fas':'far'} fa-heart"></i>
                            </button>
                        </div>
                    </div>
                    ${item.album?.title ? `<div class="card-subtitle"><i class="fas fa-compact-disc"></i> ${escapeHtml(item.album.title)}</div>` : ''}
                    <div class="card-meta">
                        ${item.duration ? `<span class="meta-badge primary"><i class="fas fa-clock"></i> ${formatDuration(item.duration)}</span>` : ''}
                        ${item.rank ? `<span class="meta-badge accent"><i class="fas fa-fire"></i> ${item.rank.toLocaleString()}</span>` : ''}
                    </div>
                    ${item.preview ? `<div class="preview-player">
                        <button class="search-btn" style="padding:10px 20px;font-size:14px;" onclick="playTrack(${index})">
                            <span>Play Preview</span>
                        </button>
                    </div>` : ''}
                </div>
            </div>`;
        } else {
            const cover = item.cover_medium || item.cover || item.cover_small || item.cover_big
                || (item.md5_image ? `https://e-cdns-images.dzcdn.net/images/cover/${item.md5_image}/250x250-000000-80-0-0.jpg` : null);
            const metaJson = JSON.stringify({title:item.title||'Unknown',artist:item.artist?.name||'Unknown'}).replace(/'/g,'&apos;');
            return `<div class="card" data-index="${index}" onclick="loadAlbumTracks(${item.id}, ${metaJson})">
                <div class="card-content">
                    <div class="card-header">
                        <div class="card-image-wrapper">
                            ${cover ? `<img src="${cover}" alt="" class="card-image" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">` : ''}
                            <div class="card-icon" style="${cover ? 'display:none' : ''}"><i class="fas fa-compact-disc"></i></div>
                            <div style="min-width:0;">
                                <div class="card-title">${escapeHtml(item.title||'Unknown')}</div>
                                <div class="card-subtitle">${escapeHtml(item.artist?.name||'Unknown')}</div>
                                <div class="card-subtitle" style="color:var(--primary-light);font-size:0.8em;margin-top:4px;"><i class="fas fa-play-circle"></i> Click to view tracks</div>
                            </div>
                        </div>
                    </div>
                    <div class="card-meta">
                        ${item.release_date ? `<span class="meta-badge primary"><i class="fas fa-calendar"></i> ${item.release_date}</span>` : ''}
                        ${item.nb_tracks ? `<span class="meta-badge accent"><i class="fas fa-music"></i> ${item.nb_tracks} tracks</span>` : ''}
                    </div>
                </div>
            </div>`;
        }
    }

    function createAlbumCard(item, index) {
        const cover = item.cover_medium || item.cover || item.cover_small || item.cover_big
            || (item.md5_image ? `https://e-cdns-images.dzcdn.net/images/cover/${item.md5_image}/250x250-000000-80-0-0.jpg` : null);
        const metaJson = JSON.stringify({title: item.title||'Unknown', artist: item.artist?.name||'Unknown'}).replace(/'/g,'&apos;');
        return `<div class="card" data-index="${index}" onclick="loadAlbumTracks(${item.id}, ${metaJson})">
            <div class="card-content">
                <div class="card-header">
                    <div class="card-image-wrapper">
                        ${cover ? `<img src="${cover}" alt="" class="card-image" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">` : ''}
                        <div class="card-icon" style="${cover ? 'display:none' : ''}"><i class="fas fa-compact-disc"></i></div>
                        <div style="min-width:0;">
                            <div class="card-title">${escapeHtml(item.title||'Unknown')}</div>
                            <div class="card-subtitle">${escapeHtml(item.artist?.name||'Unknown')}</div>
                            <div class="card-subtitle" style="color:var(--primary-light);font-size:0.8em;margin-top:4px;"><i class="fas fa-play-circle"></i> Click to view tracks</div>
                        </div>
                    </div>
                </div>
                <div class="card-meta">
                    ${item.release_date ? `<span class="meta-badge primary"><i class="fas fa-calendar"></i> ${item.release_date}</span>` : ''}
                    ${item.nb_tracks ? `<span class="meta-badge accent"><i class="fas fa-music"></i> ${item.nb_tracks} tracks</span>` : ''}
                </div>
            </div>
        </div>`;
    }

    async function loadAlbumTracks(albumId, meta) {
        const prevType = currentSearchType;
        const rc = document.getElementById('resultsContainer');
        const albumTitle = (typeof meta === 'object' ? meta.title : null) || 'Album';
        const artistName = (typeof meta === 'object' ? meta.artist : null) || 'Unknown';
        rc.innerHTML = `<div class="loading"><div class="loading-spinner"></div><p>Loading album tracks…</p></div>`;
        document.getElementById('resultsTitle').textContent = albumTitle;
        document.getElementById('resultsCount').textContent = 'Loading…';
        try {
            const [albumData, tracksData] = await Promise.all([
                deezerFetch('/album/' + albumId),
                deezerFetch('/album/' + albumId + '/tracks?limit=50')
            ]);
            const tracks = tracksData.data || [];
            if (!tracks.length) { rc.innerHTML = `<div class="empty-state"><div class="empty-icon"><i class="fas fa-music"></i></div><h3>No tracks found</h3></div>`; return; }
            const cover = albumData.cover_medium || null;
            tracks.forEach(t => {
                if (!t.album) t.album = { title: albumTitle, cover_medium: cover, cover_small: albumData.cover_small, cover_big: albumData.cover_big };
                if (!t.artist) t.artist = { name: albumData.artist?.name || artistName };
            });
            currentQueue = tracks;
            currentSearchType = 'track';
            document.getElementById('resultsCount').textContent = tracks.length + ' tracks';
            const coverBig = albumData.cover_big || albumData.cover_medium || albumData.cover_small
                || (albumData.md5_image ? `https://e-cdns-images.dzcdn.net/images/cover/${albumData.md5_image}/500x500-000000-80-0-0.jpg` : null);
            const releaseYear = albumData.release_date ? albumData.release_date.substring(0,4) : null;
            const genreLabel = albumData.genres?.data?.[0]?.name || null;
            rc.innerHTML = `
                <button class="action-btn" style="margin-bottom:20px;" onclick="restoreSearch('${prevType}')">
                    <i class="fas fa-arrow-left"></i> Back to Albums
                </button>
                <div class="album-hero">
                    ${coverBig
                        ? `<img src="${coverBig}" alt="${albumTitle}" class="album-hero-cover">`
                        : `<div class="album-hero-cover-placeholder"><i class="fas fa-compact-disc"></i></div>`}
                    <div class="album-hero-info">
                        <div class="album-hero-label">Album</div>
                        <div class="album-hero-title">${albumTitle}</div>
                        <div class="album-hero-artist">${albumData.artist?.name || artistName}</div>
                        <div class="album-hero-meta">
                            ${releaseYear ? `<span class="meta-badge primary"><i class="fas fa-calendar"></i> ${releaseYear}</span>` : ''}
                            <span class="meta-badge accent"><i class="fas fa-music"></i> ${tracks.length} tracks</span>
                            ${genreLabel ? `<span class="meta-badge"><i class="fas fa-tag"></i> ${genreLabel}</span>` : ''}
                        </div>
                    </div>
                </div>
                <div class="results-grid">${tracks.map((t,i) => createCard(t,i)).join('')}</div>`;
            currentSearchType = prevType;
            animateCards();
        } catch(e) {
            rc.innerHTML = `<div class="empty-state"><div class="empty-icon"><i class="fas fa-exclamation-triangle"></i></div><h3>Failed to load</h3><p>${e.message}</p></div>`;
        }
    }

    function restoreSearch(type) {
        currentSearchType = type;
        document.querySelectorAll('.chip').forEach(b => b.classList.remove('active'));
        const chip = document.querySelector('[data-type="' + type + '"]');
        if (chip) chip.classList.add('active');
        const q = document.getElementById('searchInput').value.trim();
        if (q) performSearch(); else loadHomePage();
    }

    function animateCards() {
        setTimeout(() => document.querySelectorAll('.card').forEach((c,i) => {
            c.classList.add('fade-in');
            c.style.animationDelay = (i*0.05) + 's';
        }), 100);
    }

    function playTrack(index) {
        if (!currentQueue.length) { showError('No tracks available'); return; }
        const track = currentQueue[index];
        if (!track?.preview) { showError('No preview available for this track'); return; }
        currentTrackIndex = index;
        playPreview(track.preview, track);
        addToRecentlyPlayed(track);
    }

    function playPreview(url, track) {
        if (currentAudio) currentAudio.pause();
        currentTrack = track;
        currentAudio = new Audio(url);
        currentAudio.playbackRate = parseFloat(document.getElementById('playbackRate').value);
        currentAudio.volume = parseFloat(document.getElementById('volumeSlider').value);
        updateNowPlaying(track);
        document.getElementById('nowPlaying').classList.add('active');
        currentAudio.addEventListener('loadedmetadata', () => {
            document.getElementById('totalTime').textContent = formatTime(currentAudio.duration);
        });
        currentAudio.addEventListener('timeupdate', () => {
            const p = (currentAudio.currentTime / currentAudio.duration) * 100;
            document.getElementById('progressFill').style.width = p + '%';
            document.getElementById('currentTime').textContent = formatTime(currentAudio.currentTime);
            if (document.getElementById('nowPlayingModal').classList.contains('active')) {
                document.getElementById('modalProgressFill').style.width = p + '%';
                document.getElementById('modalCurrentTime').textContent = formatTime(currentAudio.currentTime);
            }
        });
        currentAudio.addEventListener('ended', () => {
            if (repeatMode === 2) { currentAudio.currentTime = 0; currentAudio.play(); }
            else playNextTrack();
        });
        currentAudio.play();
        isPlaying = true;
        document.getElementById('playBtn').innerHTML = '<i class="fas fa-pause"></i>';
        document.getElementById('modalPlayBtn').innerHTML = '<i class="fas fa-pause"></i>';
    }

    function updateNowPlaying(track) {
        const npImg = document.getElementById('nowPlayingImage');
        const mImg  = document.getElementById('modalImage');
        if (track.album?.cover_small) {
            npImg.innerHTML = '';
            npImg.style.backgroundImage = `url(${track.album.cover_small})`;
            npImg.style.backgroundSize = 'cover';
        } else {
            npImg.innerHTML = '<i class="fas fa-music"></i>';
            npImg.style.backgroundImage = 'none';
        }
        if (track.album?.cover_big || track.album?.cover_medium) {
            mImg.innerHTML = '';
            mImg.style.backgroundImage = `url(${track.album.cover_big||track.album.cover_medium})`;
            mImg.style.backgroundSize = 'cover';
        } else {
            mImg.innerHTML = '<i class="fas fa-music"></i>';
            mImg.style.backgroundImage = 'none';
        }
        document.getElementById('nowPlayingTitle').textContent = track.title || 'Unknown';
        document.getElementById('nowPlayingArtist').textContent = track.artist?.name || 'Unknown';
        const fav = isTrackInPlaylist(track, 'favorites');
        document.getElementById('favoriteBtn').innerHTML = fav ? '<i class="fas fa-heart"></i>' : '<i class="far fa-heart"></i>';
        document.getElementById('favoriteBtn').classList.toggle('active', fav);
        document.getElementById('modalFavoriteBtn').innerHTML = fav ? '<i class="fas fa-heart"></i> Favorited' : '<i class="far fa-heart"></i> Favorite';
        document.getElementById('modalFavoriteBtn').classList.toggle('active', fav);
        if (document.getElementById('nowPlayingModal').classList.contains('active')) {
            document.getElementById('modalTitle').textContent = track.title || 'Unknown';
            document.getElementById('modalArtist').textContent = track.artist?.name || 'Unknown';
            document.getElementById('modalAlbum').textContent = track.album?.title || 'Unknown';
            document.getElementById('modalDeezerLink').href = track.link || '#';
            document.getElementById('modalTotalTime').textContent = formatTime(currentAudio?.duration || 0);
        }
    }

    function togglePlay() {
        if (!currentAudio) return;
        if (isPlaying) {
            currentAudio.pause();
            document.getElementById('playBtn').innerHTML = '<i class="fas fa-play"></i>';
            document.getElementById('modalPlayBtn').innerHTML = '<i class="fas fa-play"></i>';
        } else {
            currentAudio.play();
            document.getElementById('playBtn').innerHTML = '<i class="fas fa-pause"></i>';
            document.getElementById('modalPlayBtn').innerHTML = '<i class="fas fa-pause"></i>';
        }
        isPlaying = !isPlaying;
    }

    function playNextTrack() {
        if (!currentQueue.length) return;
        const ni = isShuffled ? Math.floor(Math.random() * currentQueue.length) : (currentTrackIndex + 1) % currentQueue.length;
        playTrack(ni);
    }

    function playPreviousTrack() {
        if (!currentQueue.length) return;
        const pi = isShuffled ? Math.floor(Math.random() * currentQueue.length) : (currentTrackIndex - 1 + currentQueue.length) % currentQueue.length;
        playTrack(pi);
    }

    function rewind()      { if (currentAudio) currentAudio.currentTime = Math.max(0, currentAudio.currentTime - 10); }
    function fastForward() { if (currentAudio) currentAudio.currentTime = Math.min(currentAudio.duration, currentAudio.currentTime + 10); }

    function toggleShuffle() {
        isShuffled = !isShuffled;
        const c = isShuffled ? 'var(--primary)' : 'var(--text-primary)';
        document.getElementById('shuffleBtn').style.color = c;
        document.getElementById('modalShuffleBtn').style.color = c;
    }

    function toggleRepeat() {
        repeatMode = (repeatMode + 1) % 3;
        const icon = repeatMode === 2
            ? '<i class="fas fa-redo"></i><span style="font-size:0.7em;position:absolute;top:-2px;right:-2px;">1</span>'
            : '<i class="fas fa-redo"></i>';
        const col = repeatMode > 0 ? 'var(--primary)' : 'var(--text-primary)';
        document.getElementById('repeatBtn').innerHTML = icon;
        document.getElementById('repeatBtn').style.color = col;
        document.getElementById('modalRepeatBtn').innerHTML = icon;
        document.getElementById('modalRepeatBtn').style.color = col;
    }

    function addToRecentlyPlayed(track) {
        recentTracks = recentTracks.filter(t => t.id !== track.id);
        recentTracks.unshift({ ...track, timestamp: new Date().toISOString() });
        if (recentTracks.length > 12) recentTracks = recentTracks.slice(0, 12);
        localStorage.setItem('recentTracks', JSON.stringify(recentTracks));
        const rp = playlists.find(p => p.id === 'recent');
        if (rp) {
            rp.tracks = rp.tracks.filter(t => t.id !== track.id);
            rp.tracks.unshift(track);
            if (rp.tracks.length > 12) rp.tracks = rp.tracks.slice(0, 12);
            localStorage.setItem('playlists', JSON.stringify(playlists));
        }
    }

    function toggleFavorite(btn, track) {
        if (isTrackInPlaylist(track, 'favorites')) {
            removeFromPlaylist(track, 'favorites');
            btn.innerHTML = '<i class="far fa-heart"></i>';
            btn.classList.remove('active');
        } else {
            addToPlaylist(track, 'favorites');
            btn.innerHTML = '<i class="fas fa-heart"></i>';
            btn.classList.add('active');
        }
        if (currentTrack && currentTrack.id === track.id) {
            const f = isTrackInPlaylist(track, 'favorites');
            document.getElementById('favoriteBtn').innerHTML = f ? '<i class="fas fa-heart"></i>' : '<i class="far fa-heart"></i>';
            document.getElementById('favoriteBtn').classList.toggle('active', f);
            document.getElementById('modalFavoriteBtn').innerHTML = f ? '<i class="fas fa-heart"></i> Favorited' : '<i class="far fa-heart"></i> Favorite';
            document.getElementById('modalFavoriteBtn').classList.toggle('active', f);
        }
    }

    function addToPlaylist(track, playlistId = null) {
        if (playlistId) {
            const pl = playlists.find(p => p.id === playlistId);
            if (pl && !pl.tracks.some(t => t.id === track.id)) {
                pl.tracks.push(track);
                localStorage.setItem('playlists', JSON.stringify(playlists));
            }
        } else {
            currentTrackForPlaylist = track;
            showPlaylistModal();
        }
    }

    function removeFromPlaylist(track, playlistId) {
        const pl = playlists.find(p => p.id === playlistId);
        if (pl) { pl.tracks = pl.tracks.filter(t => t.id !== track.id); localStorage.setItem('playlists', JSON.stringify(playlists)); }
    }

    function isTrackInPlaylist(track, playlistId) {
        const pl = playlists.find(p => p.id === playlistId);
        return pl ? pl.tracks.some(t => t.id === track.id) : false;
    }

    function showPlaylistModal() {
        const list = document.getElementById('playlistList');
        list.innerHTML = playlists.map(pl => `
            <div class="playlist-item" onclick="addTrackToPlaylist('${pl.id}')">
                <div class="playlist-info">
                    <div class="playlist-icon"><i class="${pl.icon}"></i></div>
                    <div>
                        <div class="playlist-name">${pl.name}</div>
                        <div class="playlist-track-count">${pl.tracks.length} tracks</div>
                    </div>
                </div>
                ${isTrackInPlaylist(currentTrackForPlaylist, pl.id) ? '<i class="fas fa-check"></i>' : ''}
            </div>`).join('');
        document.getElementById('playlistModal').classList.add('active');
    }

    function closePlaylistModal() {
        document.getElementById('playlistModal').classList.remove('active');
        currentTrackForPlaylist = null;
    }

    function addTrackToPlaylist(pid) {
        if (!currentTrackForPlaylist) return;
        addToPlaylist(currentTrackForPlaylist, pid);
        closePlaylistModal();
        const pl = playlists.find(p => p.id === pid);
        if (pl) showError(`Added to ${pl.name}`);
    }

    function addToPlaylistFromModal() {
        if (currentTrack) { currentTrackForPlaylist = currentTrack; showPlaylistModal(); }
    }

    function createPlaylistFromModal() {
        const inp = document.getElementById('newPlaylistName');
        const name = inp.value.trim();
        if (name) { createPlaylist(name); inp.value = ''; showPlaylistModal(); }
    }

    function createPlaylist(name) {
        const np = { id: 'playlist-' + Date.now(), name, tracks: [], icon: 'fas fa-list', createdAt: new Date().toISOString() };
        playlists.push(np);
        localStorage.setItem('playlists', JSON.stringify(playlists));
        if (document.getElementById('playlistSection').style.display !== 'none') displayPlaylists();
        return np;
    }

    function showPlaylistsSection() {
        document.getElementById('playlistSection').style.display = 'block';
        document.getElementById('favoritesSection').style.display = 'none';
        document.getElementById('recentSection').style.display = 'none';
        document.getElementById('resultsSection').style.display = 'none';
        displayPlaylists();
    }
    function showFavoritesSection() {
        document.getElementById('playlistSection').style.display = 'none';
        document.getElementById('favoritesSection').style.display = 'block';
        document.getElementById('recentSection').style.display = 'none';
        document.getElementById('resultsSection').style.display = 'none';
        displayFavorites();
    }
    function showRecentSection() {
        document.getElementById('playlistSection').style.display = 'none';
        document.getElementById('favoritesSection').style.display = 'none';
        document.getElementById('recentSection').style.display = 'block';
        document.getElementById('resultsSection').style.display = 'none';
        displayRecent();
    }
    function showSearchSection() {
        document.getElementById('playlistSection').style.display = 'none';
        document.getElementById('favoritesSection').style.display = 'none';
        document.getElementById('recentSection').style.display = 'none';
        document.getElementById('resultsSection').style.display = 'block';
        loadHomePage();
    }

    function displayPlaylists() {
        const g = document.getElementById('playlistGrid');
        if (!playlists.length) { g.innerHTML = `<div class="empty-state"><div class="empty-icon"><i class="fas fa-list"></i></div><h3>No Playlists Yet</h3></div>`; return; }
        g.innerHTML = playlists.map(pl => {
            const click = pl.id === 'recent' ? "showRecentSection()" : `viewPlaylist('${pl.id}')`;
            return `<div class="playlist-card" onclick="${click}">
                <div class="playlist-card-content">
                    <div class="playlist-card-icon"><i class="${pl.icon}"></i></div>
                    <div class="playlist-card-title">${pl.name}</div>
                    <div class="playlist-card-subtitle">${pl.tracks.length} tracks</div>
                </div>
            </div>`;
        }).join('');
    }

    function displayFavorites() {
        const g = document.getElementById('favoritesGrid');
        const fp = playlists.find(p => p.id === 'favorites');
        if (!fp || !fp.tracks.length) {
            g.innerHTML = `<div class="empty-state"><div class="empty-icon"><i class="fas fa-heart"></i></div><h3>No Favorites Yet</h3><p>Click the heart on any song</p></div>`;
            return;
        }
        currentQueue = fp.tracks;
        g.innerHTML = `<div class="results-grid">${fp.tracks.map((t, i) => createPlaylistTrackCard(t, i, 'favorites')).join('')}</div>`;
    }

    function displayRecent() {
        const g = document.getElementById('recentGrid');
        const sorted = [...recentTracks].sort((a, b) => new Date(b.timestamp||0) - new Date(a.timestamp||0));
        if (!sorted.length) {
            g.innerHTML = `<div class="empty-state"><div class="empty-icon"><i class="fas fa-history"></i></div><h3>No Recent Tracks</h3><p>Play a song to see it here</p></div>`;
            return;
        }
        currentQueue = sorted;
        g.innerHTML = `<div class="results-grid">${sorted.map((t, i) => createRecentTrackCard(t, i)).join('')}</div>`;
        setTimeout(() => document.querySelectorAll('#recentGrid .card').forEach((c,i) => { c.classList.add('fade-in'); c.style.animationDelay = `${i*0.05}s`; }), 100);
    }

    function createRecentTrackCard(track, index) {
        const fav = isTrackInPlaylist(track, 'favorites');
        return `<div class="card" data-index="${index}">
            <div class="card-content">
                <div class="card-header">
                    <div class="card-image-wrapper">
                        ${track.album?.cover_medium ? `<img src="${track.album.cover_medium}" alt="" class="card-image">` : `<div class="card-icon"><i class="fas fa-music"></i></div>`}
                        <div style="min-width:0;">
                            <div class="card-title">${escapeHtml(track.title||'Untitled')}</div>
                            <div class="card-subtitle">${escapeHtml(track.artist?.name||'Unknown')}</div>
                        </div>
                    </div>
                </div>
                ${track.album?.title ? `<div class="card-subtitle"><i class="fas fa-compact-disc"></i> ${escapeHtml(track.album.title)}</div>` : ''}
                <div class="card-meta">
                    ${track.duration ? `<span class="meta-badge primary"><i class="fas fa-clock"></i> ${formatDuration(track.duration)}</span>` : ''}
                    <button class="favorite-btn ${fav?'active':''}" onclick="toggleFavorite(this,${JSON.stringify(track).replace(/"/g,'&quot;')})">
                        <i class="${fav?'fas':'far'} fa-heart"></i>
                    </button>
                    ${track.timestamp ? `<span class="meta-badge" style="font-size:0.7em;"><i class="fas fa-clock"></i> ${formatTimeAgo(track.timestamp)}</span>` : ''}
                </div>
                ${track.preview ? `<div class="preview-player"><button class="search-btn" style="padding:10px 20px;font-size:14px;" onclick="playTrack(${index})"><span>Play Preview</span></button></div>` : ''}
            </div>
        </div>`;
    }

    function viewPlaylist(pid) {
        const pl = playlists.find(p => p.id === pid);
        if (!pl) return;
        currentQueue = pl.tracks;
        document.getElementById('playlistSection').style.display = 'none';
        document.getElementById('resultsSection').style.display = 'block';
        document.getElementById('resultsTitle').textContent = pl.name;
        document.getElementById('resultsCount').textContent = `${pl.tracks.length} tracks`;
        document.getElementById('resultsContainer').innerHTML = `<div class="results-grid">${pl.tracks.map((t, i) => createPlaylistTrackCard(t, i, pid)).join('')}</div>`;
    }

    function createPlaylistTrackCard(track, index, pid) {
        return `<div class="card" data-index="${index}">
            <div class="card-content">
                <div class="card-header">
                    <div class="card-image-wrapper">
                        ${track.album?.cover_medium ? `<img src="${track.album.cover_medium}" alt="" class="card-image">` : `<div class="card-icon"><i class="fas fa-music"></i></div>`}
                        <div style="min-width:0;">
                            <div class="card-title">${escapeHtml(track.title||'Untitled')}</div>
                            <div class="card-subtitle">${escapeHtml(track.artist?.name||'Unknown')}</div>
                        </div>
                    </div>
                    <div class="card-actions">
                        <button class="favorite-btn ${isTrackInPlaylist(track,'favorites')?'active':''}" onclick="toggleFavorite(this,${JSON.stringify(track).replace(/"/g,'&quot;')})">
                            <i class="${isTrackInPlaylist(track,'favorites')?'fas':'far'} fa-heart"></i>
                        </button>
                        ${pid !== 'favorites' && pid !== 'recent' ? `<button class="card-action" style="opacity:1;transform:scale(1);" onclick="removeFromPlaylist(${JSON.stringify(track).replace(/"/g,'&quot;')},'${pid}');viewPlaylist('${pid}')"><i class="fas fa-minus"></i></button>` : ''}
                    </div>
                </div>
                ${track.album?.title ? `<div class="card-subtitle"><i class="fas fa-compact-disc"></i> ${escapeHtml(track.album.title)}</div>` : ''}
                <div class="card-meta">
                    ${track.duration ? `<span class="meta-badge primary"><i class="fas fa-clock"></i> ${formatDuration(track.duration)}</span>` : ''}
                    ${track.rank ? `<span class="meta-badge accent"><i class="fas fa-fire"></i> ${track.rank.toLocaleString()}</span>` : ''}
                </div>
                ${track.preview ? `<div class="preview-player"><button class="search-btn" style="padding:10px 20px;font-size:14px;" onclick="playTrack(${index})"><span>Play Preview</span></button></div>` : ''}
            </div>
        </div>`;
    }

    function createNewPlaylist() {
        const name = prompt('Enter playlist name:');
        if (name) createPlaylist(name);
    }

    function showNowPlayingModal() {
        if (!currentTrack) return;
        document.getElementById('nowPlayingModal').classList.add('active');
        document.getElementById('modalTitle').textContent = currentTrack.title || 'Unknown';
        document.getElementById('modalArtist').textContent = currentTrack.artist?.name || 'Unknown';
        document.getElementById('modalAlbum').textContent = currentTrack.album?.title || 'Unknown';
        document.getElementById('modalDeezerLink').href = currentTrack.link || '#';
        if (currentAudio) {
            const p = (currentAudio.currentTime / currentAudio.duration) * 100;
            document.getElementById('modalProgressFill').style.width = p + '%';
            document.getElementById('modalCurrentTime').textContent = formatTime(currentAudio.currentTime);
            document.getElementById('modalTotalTime').textContent = formatTime(currentAudio.duration);
        }
        document.getElementById('modalPlayBtn').innerHTML = isPlaying ? '<i class="fas fa-pause"></i>' : '<i class="fas fa-play"></i>';
        // sync volume & speed into modal controls
        const vol = currentAudio ? currentAudio.volume : parseFloat(document.getElementById('volumeSlider').value);
        document.getElementById('modalVolumeSlider').value = vol;
        updateVolumeUI(vol);
        document.getElementById('modalSpeedSelect').value = document.getElementById('playbackRate').value;
    }

    function closeNowPlayingModal() { document.getElementById('nowPlayingModal').classList.remove('active'); }

    async function loadHomePage() {
        const rc = document.getElementById('resultsContainer');
        rc.innerHTML = `<div class="loading"><div class="loading-spinner"></div><p>Loading charts…</p></div>`;
        try {
            let path, title;
            if (currentSearchType === 'track') { path = '/chart/0/tracks?limit=24'; title = 'Top Charts'; }
            else                               { path = '/chart/0/albums?limit=24';  title = 'Popular Albums'; }
            const data = await deezerFetch(path);
            const results = data.data || [];
            if (!results.length) throw new Error('No data');
            document.getElementById('resultsTitle').textContent = title;
            document.getElementById('resultsCount').textContent = `${results.length} results`;
            if (currentSearchType === 'track') {
                currentQueue = results;
                displayResults(results, '');
            } else {
                rc.innerHTML = `<div class="results-grid">${results.map((item,i) => createAlbumCard(item,i)).join('')}</div>`;
                animateCards();
            }
        } catch(e) {
            document.getElementById('resultsTitle').textContent = 'Discover Music';
            document.getElementById('resultsCount').textContent = '0 results';
            rc.innerHTML = `<div class="empty-state"><div class="empty-icon"><i class="fas fa-headphones"></i></div><h3>Discover Music from Deezer</h3><p>Search for songs, artists, or albums to get started</p></div>`;
        }
    }

    function formatDuration(s) { if (!s) return '0:00'; return `${Math.floor(s/60)}:${(s%60).toString().padStart(2,'0')}`; }
    function formatTime(s) { if (!s) return '0:00'; return `${Math.floor(s/60)}:${Math.floor(s%60).toString().padStart(2,'0')}`; }
    function formatTimeAgo(ts) {
        const d = Math.floor((Date.now() - new Date(ts)) / 1000);
        if (d < 60) return 'just now';
        if (d < 3600) return `${Math.floor(d/60)}m ago`;
        if (d < 86400) return `${Math.floor(d/3600)}h ago`;
        return `${Math.floor(d/86400)}d ago`;
    }
    function escapeHtml(t) { const d = document.createElement('div'); d.textContent = t; return d.innerHTML; }

    document.getElementById('playBtn').addEventListener('click', togglePlay);
    document.getElementById('prevBtn').addEventListener('click', playPreviousTrack);
    document.getElementById('nextBtn').addEventListener('click', playNextTrack);
    document.getElementById('rewindBtn').addEventListener('click', rewind);
    document.getElementById('fastForwardBtn').addEventListener('click', fastForward);
    document.getElementById('shuffleBtn').addEventListener('click', toggleShuffle);
    document.getElementById('repeatBtn').addEventListener('click', toggleRepeat);
    document.getElementById('favoriteBtn').addEventListener('click', function() { if (currentTrack) toggleFavorite(this, currentTrack); });
    document.getElementById('modalPlayBtn').addEventListener('click', togglePlay);
    document.getElementById('modalPrevBtn').addEventListener('click', playPreviousTrack);
    document.getElementById('modalNextBtn').addEventListener('click', playNextTrack);
    document.getElementById('modalRewindBtn').addEventListener('click', rewind);
    document.getElementById('modalFastForwardBtn').addEventListener('click', fastForward);
    document.getElementById('modalShuffleBtn').addEventListener('click', toggleShuffle);
    document.getElementById('modalRepeatBtn').addEventListener('click', toggleRepeat);
    document.getElementById('modalFavoriteBtn').addEventListener('click', function() { if (currentTrack) toggleFavorite(this, currentTrack); });
    document.getElementById('volumeSlider').addEventListener('input', function() {
        const v = parseFloat(this.value);
        if (currentAudio) currentAudio.volume = v;
        updateVolumeUI(v);
    });
    document.getElementById('modalVolumeSlider').addEventListener('input', function() {
        const v = parseFloat(this.value);
        if (currentAudio) currentAudio.volume = v;
        document.getElementById('volumeSlider').value = v;
        updateVolumeUI(v);
    });
    document.getElementById('playbackRate').addEventListener('change', function() {
        if (currentAudio) currentAudio.playbackRate = parseFloat(this.value);
        document.getElementById('modalSpeedSelect').value = this.value;
    });
    document.getElementById('modalSpeedSelect').addEventListener('change', function() {
        if (currentAudio) currentAudio.playbackRate = parseFloat(this.value);
        document.getElementById('playbackRate').value = this.value;
    });

    function updateVolumeUI(v) {
        const pct = Math.round(v * 100);
        document.getElementById('modalVolumeSlider').style.background =
            'linear-gradient(90deg, var(--primary) ' + pct + '%, var(--surface-light) ' + pct + '%)';
        const btn = document.getElementById('volumeBtn');
        if (btn) btn.innerHTML = v == 0
            ? '<i class="fas fa-volume-mute"></i>'
            : v < 0.5 ? '<i class="fas fa-volume-down"></i>'
            : '<i class="fas fa-volume-up"></i>';
    }
    document.getElementById('progressBar').addEventListener('click', function(e) {
        if (!currentAudio) return;
        currentAudio.currentTime = ((e.clientX - this.getBoundingClientRect().left) / this.offsetWidth) * currentAudio.duration;
    });
    document.getElementById('modalProgressBar').addEventListener('click', function(e) {
        if (!currentAudio) return;
        currentAudio.currentTime = ((e.clientX - this.getBoundingClientRect().left) / this.offsetWidth) * currentAudio.duration;
    });
    document.getElementById('nowPlayingModal').addEventListener('click', e => { if (e.target === e.currentTarget) closeNowPlayingModal(); });
    document.getElementById('playlistModal').addEventListener('click', e => { if (e.target === e.currentTarget) closePlaylistModal(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeNowPlayingModal(); closePlaylistModal(); } });

    window.addEventListener('load', loadHomePage);
 