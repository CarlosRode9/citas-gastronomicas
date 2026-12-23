import { APP_CONFIG } from './config.js';
import { localDB, compressImageFile, compressAvatarFile } from './db-local.js';
import {
  cloudDB,
  getSavedCloudConfig,
  saveCloudConfig,
  clearCloudConfig,
} from './db-cloud.js';
import {
  MapController,
  PIN_STYLES,
  renderPinHtml,
  parseGoogleMapsUrl,
} from './map.js';

const ACCOUNT_COLORS = [
  { hex: '#E05A47', label: 'Coral cita' },
  { hex: '#F4A261', label: 'Ámbar cálido' },
  { hex: '#2B1E1A', label: 'Café espresso' },
  { hex: '#DF6A8A', label: 'Rosa pastel' },
  { hex: '#569E82', label: 'Menta pastel' },
  { hex: '#8E7CC3', label: 'Lavanda pastel' },
];

const UI_THEME_KEY = 'citas_ui_theme_v1';
const UI_THEMES = [
  {
    id: 'calido',
    label: 'Cálido',
    metaColor: '#FAF5F0',
    swatches: ['#FAF5F0', '#E05A47', '#2B1E1A'],
  },
  {
    id: 'oscuro',
    label: 'Oscuro',
    metaColor: '#161210',
    swatches: ['#161210', '#EB6854', '#4F9D78'],
  },
  {
    id: 'pastel',
    label: 'Pasteles',
    metaColor: '#F6F4FA',
    swatches: ['#F6F4FA', '#DF6A8A', '#569E82'],
  },
];

function getCurrentUiTheme() {
  const saved = localStorage.getItem(UI_THEME_KEY);
  return UI_THEMES.some((t) => t.id === saved) ? saved : 'calido';
}

function renderThemeIcon(themeId) {
  const svg = document.getElementById('theme-icon-svg');
  if (!svg) return;
  if (themeId === 'oscuro') {
    svg.innerHTML =
      '<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>';
  } else if (themeId === 'pastel') {
    svg.innerHTML =
      '<path d="M12 3a9 9 0 0 0 0 18c1.66 0 3-1.34 3-3 0-.78-.3-1.48-.78-2.01-.45-.5-.72-1.15-.72-1.82 0-1.48 1.2-2.67 2.67-2.67H18a3 3 0 0 0 3-3c0-3.04-4.03-5.5-9-5.5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="8" cy="10" r="1.2" fill="currentColor"/><circle cx="11.5" cy="7.5" r="1.2" fill="currentColor"/><circle cx="15.5" cy="9" r="1.2" fill="currentColor"/>';
  } else {
    svg.innerHTML =
      '<circle cx="12" cy="12" r="4.2" stroke="currentColor" stroke-width="1.8"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';
  }
}

function syncMapStyleButtonsUi() {
  if (!app.map) return;
  document.querySelectorAll('.map-style-btn').forEach((btn) => {
    const active = btn.dataset.mapStyle === app.map.currentStyle;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

function applyUiTheme(themeId, announce = false) {
  const found = UI_THEMES.find((t) => t.id === themeId) || UI_THEMES[0];
  document.documentElement.setAttribute('data-theme', found.id);
  localStorage.setItem(UI_THEME_KEY, found.id);

  const meta = document.getElementById('meta-theme-color');
  if (meta) meta.setAttribute('content', found.metaColor);

  renderThemeIcon(found.id);

  if (app.map) {
    app.map.setUiTheme(found.id);
    syncMapStyleButtonsUi();
  }
  if (app.state) {
    renderAll();
  }
  if (announce) {
    showToast(`Tema aplicado: ${found.label}`);
  }
}

function getAvatarInk(bgHex) {
  return bgHex && bgHex.toUpperCase() === '#F4A261' ? '#2B1E1A' : '#FFFDFB';
}

const dateFormatter = new Intl.DateTimeFormat(navigator.language || 'es-AR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const app = {
  mode: 'local', // 'local' | 'cloud'
  cloudSession: null,
  state: null,
  photosById: new Map(),
  ui: {
    tab: 'lugares',
    detailTab: 'ficha',
    statusFilter: 'todos',
    categoryFilter: 'todas',
    searchQuery: '',
    selectedPlaceId: null,
    mobileView: 'map',
    unsavedDirty: false,
  },
  map: null,
  pendingConfirmAction: null,
  deferredInstallPrompt: null,
  swRegistration: null,
  unsubscribeRealtime: null,
};

const timeFormatter = new Intl.DateTimeFormat(navigator.language || 'es-AR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function isStandaloneApp() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function isIosDevice() {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function detectDeviceLabel() {
  const ua = navigator.userAgent || '';
  if (/SM-|Samsung|SAMSUNG/i.test(ua)) return 'Samsung';
  if (isIosDevice()) return 'iPhone';
  if (/Android/i.test(ua)) return 'Android';
  return 'Navegador';
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function getGroupNotifications() {
  const group = getActiveGroup();
  if (!group) return [];
  return (app.state?.notifications || []).filter((n) => n.groupId === group.id);
}

function getSeenNotifTimestamp(groupId) {
  if (!groupId) return 0;
  const raw = localStorage.getItem(`citas_notif_seen_${groupId}`);
  return raw ? Number(raw) || 0 : 0;
}

function markGroupNotificationsSeen() {
  const group = getActiveGroup();
  if (!group) return;
  localStorage.setItem(`citas_notif_seen_${group.id}`, String(Date.now()));
  renderNotificationBadge();
}

function renderNotificationBadge() {
  const badge = document.getElementById('notif-unread-badge');
  if (!badge || !app.state) return;
  const group = getActiveGroup();
  const activeUser = getActiveUser();
  const seenTs = getSeenNotifTimestamp(group?.id);
  const unread = getGroupNotifications().filter((n) => {
    const ts = new Date(n.createdAt).getTime();
    return ts > seenTs && (!activeUser || n.actorId !== activeUser.id);
  }).length;

  if (unread > 0) {
    badge.textContent = unread > 9 ? '9+' : String(unread);
    badge.hidden = false;
  } else {
    badge.hidden = true;
  }
}

async function showLocalSystemNotification({ title, body, placeId = null }) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    if (app.swRegistration) {
      await app.swRegistration.showNotification(title, {
        body,
        icon: './assets/icon-192.png',
        badge: './assets/icon-192.png',
        tag: placeId ? `place-${placeId}` : 'citas-alert',
        vibrate: [160, 80, 160],
        data: {
          url: placeId ? `./?place=${encodeURIComponent(placeId)}` : './',
          placeId,
        },
      });
    } else {
      new Notification(title, { body, icon: './assets/icon-192.png' });
    }
  } catch {
    // Ignore notification display errors on restricted contexts
  }
}

async function emitGroupActivity({ kind, placeId = null, title, body = '' }) {
  const group = getActiveGroup();
  const activeUser = getActiveUser();
  if (!group || !activeUser) return;

  const localEntry = {
    id: localDB.generateId('ntf'),
    groupId: group.id,
    actorId: activeUser.id,
    placeId,
    kind,
    title,
    body,
    createdAt: new Date().toISOString(),
  };

  app.state.notifications = app.state.notifications || [];
  if (app.mode === 'cloud') {
    try {
      const saved = await cloudDB.recordNotification({
        groupId: group.id,
        actorId: activeUser.id,
        placeId,
        kind,
        title,
        body,
      });
      app.state.notifications.unshift(saved || localEntry);
    } catch {
      app.state.notifications.unshift(localEntry);
    }
  } else {
    app.state.notifications.unshift(localEntry);
    app.state.notifications = app.state.notifications.slice(0, 40);
    await persistLocalState();
  }
  renderNotificationBadge();
}

async function syncRealtimeSubscription() {
  if (app.unsubscribeRealtime) {
    app.unsubscribeRealtime();
    app.unsubscribeRealtime = null;
  }
  if (app.mode !== 'cloud' || !app.cloudSession) return;
  const group = getActiveGroup();
  if (!group) return;

  app.unsubscribeRealtime = await cloudDB.subscribeToGroupRealtime(
    group.id,
    async (incoming) => {
      const activeUser = getActiveUser();
      if (activeUser && incoming.actorId === activeUser.id) return;

      app.state.notifications = app.state.notifications || [];
      if (!app.state.notifications.some((n) => n.id === incoming.id)) {
        app.state.notifications.unshift(incoming);
      }
      renderNotificationBadge();
      showToast(incoming.title);
      await showLocalSystemNotification({
        title: incoming.title,
        body: incoming.body,
        placeId: incoming.placeId,
      });

      // Refresh workspace quietly so new place/photo/review appears live on screen
      try {
        const { state, photos } = await cloudDB.fetchWorkspace(app.cloudSession.user);
        const keepSelected = app.ui.selectedPlaceId;
        const keepGroup = app.state.activeGroupId;
        app.state = state;
        if (keepGroup && state.groups.some((g) => g.id === keepGroup)) {
          app.state.activeGroupId = keepGroup;
        }
        app.ui.selectedPlaceId = keepSelected;
        app.photosById = new Map(photos.map((p) => [p.id, p]));
        renderAll();
      } catch {
        // Ignore transient background refresh errors
      }
    }
  );
}

function showToast(message, isError = false) {
  const region = document.getElementById('toast-region');
  const toast = document.createElement('div');
  toast.className = `toast${isError ? ' is-error' : ''}`;
  toast.textContent = message;
  region.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3600);
}

function getUsersMap() {
  return new Map((app.state?.users || []).map((u) => [u.id, u]));
}

function getActiveUser() {
  const users = app.state?.users || [];
  return users.find((u) => u.id === app.state.activeUserId) || users[0] || null;
}

function getActiveGroup() {
  const groups = app.state?.groups || [];
  return groups.find((g) => g.id === app.state.activeGroupId) || groups[0] || null;
}

function getGroupPlaces() {
  const group = getActiveGroup();
  if (!group) return [];
  return (app.state.places || []).filter((p) => p.groupId === group.id);
}

function getPlacePhotos(place) {
  return (place.photoIds || [])
    .map((id) => app.photosById.get(id))
    .filter(Boolean);
}

function getAverageRating(place) {
  const reviews = place.reviews || [];
  if (reviews.length === 0) return null;
  const sum = reviews.reduce((acc, r) => acc + Number(r.rating || 0), 0);
  return (sum / reviews.length).toFixed(1);
}

function syncUrlState() {
  const params = new URLSearchParams(window.location.search);
  params.set('tab', app.ui.tab);
  if (app.ui.statusFilter !== 'todos') {
    params.set('status', app.ui.statusFilter);
  } else {
    params.delete('status');
  }
  if (app.ui.selectedPlaceId) {
    params.set('place', app.ui.selectedPlaceId);
  } else {
    params.delete('place');
  }
  const nextUrl = `${window.location.pathname}?${params.toString()}`;
  window.history.replaceState(null, '', nextUrl);
}

function readUrlState() {
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  if (tab === 'lugares' || tab === 'fotos') {
    app.ui.tab = tab;
  }
  const status = params.get('status');
  if (['todos', 'por_ir', 'visitado', 'favoritos', 'mios', 'con_resena', 'sin_resena'].includes(status)) {
    app.ui.statusFilter = status;
  }
  const placeId = params.get('place');
  if (placeId) {
    app.ui.selectedPlaceId = placeId;
  }
}

async function persistLocalState() {
  if (app.mode === 'local') {
    await localDB.saveState(app.state);
  }
}

function openDialog(id) {
  const dialog = document.getElementById(id);
  if (dialog && !dialog.open) {
    dialog.showModal();
  }
}

function closeDialog(id) {
  const dialog = document.getElementById(id);
  if (dialog && dialog.open) {
    dialog.close();
  }
  if (id === 'modal-place') {
    app.ui.unsavedDirty = false;
  }
}

function askConfirm(title, message, actionLabel, onConfirm) {
  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-message').textContent = message;
  document.getElementById('btn-confirm-accept').textContent = actionLabel;
  app.pendingConfirmAction = onConfirm;
  openDialog('modal-confirm');
}

function syncMobileNavHighlight() {
  const activeKey = app.ui.mobileView === 'map' ? 'map' : app.ui.tab;
  document.querySelectorAll('.mobile-switch-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.mobileNav === activeKey);
  });
}

function setMobileView(view) {
  app.ui.mobileView = view;
  document.body.setAttribute('data-mobile-view', view);
  const ws = document.getElementById('main-workspace');
  ws.setAttribute('data-mobile-view', view);
  syncMobileNavHighlight();
  if (view === 'map' && app.map) {
    app.map.invalidateSize();
  }
}

function setMobileNav(navTarget) {
  if (navTarget === 'map') {
    setMobileView('map');
    return;
  }
  app.ui.tab = navTarget === 'fotos' ? 'fotos' : 'lugares';
  app.ui.selectedPlaceId = null;
  setMobileView('panel');
  renderAll();
}

function getFilteredPlaces() {
  const activeUser = getActiveUser();
  const q = app.ui.searchQuery.trim().toLowerCase();

  return getGroupPlaces().filter((place) => {
    if (app.ui.statusFilter === 'por_ir' && place.status !== 'por_ir') return false;
    if (app.ui.statusFilter === 'visitado' && place.status !== 'visitado') return false;
    if (app.ui.statusFilter === 'favoritos' && !place.favorite) return false;
    if (app.ui.statusFilter === 'mios' && activeUser && place.recommendedBy !== activeUser.id) return false;
    if (app.ui.statusFilter === 'con_resena' && activeUser) {
      const hasMyReview = (place.reviews || []).some((r) => r.userId === activeUser.id);
      if (!hasMyReview) return false;
    }
    if (app.ui.statusFilter === 'sin_resena' && activeUser) {
      const hasMyReview = (place.reviews || []).some((r) => r.userId === activeUser.id);
      if (hasMyReview) return false;
    }

    if (app.ui.categoryFilter !== 'todas' && place.category !== app.ui.categoryFilter) {
      return false;
    }

    if (q) {
      const reviewText = (place.reviews || [])
        .map((r) => `${r.dish || ''} ${r.note || ''}`)
        .join(' ');
      const haystack = `${place.name} ${place.address} ${place.neighborhood} ${place.category} ${reviewText}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

function renderTopbar() {
  const groupSelect = document.getElementById('group-select');
  groupSelect.innerHTML = '';
  for (const group of app.state.groups) {
    const opt = document.createElement('option');
    opt.value = group.id;
    opt.textContent = group.name;
    opt.selected = group.id === app.state.activeGroupId;
    groupSelect.appendChild(opt);
  }

  const activeUser = getActiveUser();
  if (activeUser) {
    const avatar = document.getElementById('active-user-avatar');
    avatar.innerHTML = '';
    if (activeUser.avatarUrl) {
      const img = document.createElement('img');
      img.src = activeUser.avatarUrl;
      img.alt = '';
      img.width = 28;
      img.height = 28;
      img.referrerPolicy = 'no-referrer';
      avatar.appendChild(img);
    } else {
      avatar.textContent = activeUser.initials || activeUser.name.slice(0, 2).toUpperCase();
    }
    avatar.style.backgroundColor = activeUser.color;
    avatar.style.color = getAvatarInk(activeUser.color);
    document.getElementById('active-user-name').textContent = activeUser.name;
  }

  const dot = document.getElementById('sync-status-dot');
  const label = document.getElementById('sync-status-label');
  const loginBtn = document.getElementById('btn-open-auth');
  const syncBtn = document.getElementById('btn-open-cloud');
  if (app.mode === 'cloud') {
    dot.classList.add('is-cloud');
    if (syncBtn) syncBtn.classList.add('is-logged-in');
    label.textContent = 'Nube activa';
    if (loginBtn) loginBtn.hidden = true;
  } else {
    dot.classList.remove('is-cloud');
    if (syncBtn) syncBtn.classList.remove('is-logged-in');
    label.textContent = 'Local';
    if (loginBtn) loginBtn.hidden = false;
  }

  const installBtn = document.getElementById('btn-open-install');
  if (installBtn) {
    installBtn.hidden = isStandaloneApp();
  }
  renderNotificationBadge();
}

function createUserMiniIcon(user, dotClass = 'author-dot') {
  if (user?.avatarUrl) {
    const img = document.createElement('img');
    img.className = 'mini-avatar';
    img.src = user.avatarUrl;
    img.alt = '';
    img.width = 18;
    img.height = 18;
    img.referrerPolicy = 'no-referrer';
    return img;
  }
  const dot = document.createElement('span');
  dot.className = dotClass;
  dot.style.backgroundColor = user?.color || '#E05A47';
  dot.setAttribute('aria-hidden', 'true');
  return dot;
}

function buildPinPicker({ currentStyle, color, avatarUrl, onSelect }) {
  const wrap = document.createElement('div');
  wrap.className = 'field';

  const lbl = document.createElement('label');
  lbl.textContent = 'Estilo de tu pin en el mapa';
  wrap.appendChild(lbl);

  const grid = document.createElement('div');
  grid.className = 'pin-picker-grid';
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Elegir diseño de pin en el mapa');

  const buttons = [];
  for (const style of PIN_STYLES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isActive = style.id === (currentStyle || 'cubiertos');
    btn.className = `pin-option${isActive ? ' is-active' : ''}`;
    btn.setAttribute('aria-pressed', String(isActive));

    const preview = renderPinHtml({
      pinStyle: style.id,
      outerColor: color || '#E05A47',
      innerColor: '#FAF5F0',
      favorite: false,
      avatarUrl: avatarUrl || '',
      sizeClass: 'pin-preview-svg',
    });

    btn.innerHTML = `${preview}<span>${style.label}</span>`;
    btn.addEventListener('click', () => {
      buttons.forEach((b) => {
        b.classList.remove('is-active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('is-active');
      btn.setAttribute('aria-pressed', 'true');
      onSelect(style.id);
    });
    buttons.push(btn);
    grid.appendChild(btn);
  }

  wrap.appendChild(grid);
  return wrap;
}

function renderQuickAccountBar() {
  const bar = document.getElementById('quick-account-bar');
  bar.innerHTML = '';

  const activeGroup = getActiveGroup();
  const groupMemberIds = new Set(activeGroup?.memberIds || []);
  const members = app.state.users.filter(
    (u) => groupMemberIds.size === 0 || groupMemberIds.has(u.id)
  );

  const label = document.createElement('span');
  label.className = 'quick-account-label';
  label.textContent = app.mode === 'local' ? 'Usando como:' : 'En este grupo:';
  bar.appendChild(label);

  for (const user of members) {
    const isActive = user.id === app.state.activeUserId;
    if (app.mode === 'local') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `quick-user-btn${isActive ? ' is-active' : ''}`;
      btn.setAttribute('aria-pressed', String(isActive));

      btn.append(createUserMiniIcon(user, 'quick-user-dot'), document.createTextNode(user.name));
      btn.addEventListener('click', async () => {
        app.state.activeUserId = user.id;
        await persistLocalState();
        renderAll();
        showToast(`Ahora estás usando la cuenta de ${user.name}.`);
      });
      bar.appendChild(btn);
    } else {
      const badge = document.createElement('span');
      badge.className = `quick-user-btn${isActive ? ' is-active' : ''}`;
      badge.append(
        createUserMiniIcon(user, 'quick-user-dot'),
        document.createTextNode(isActive ? `${user.name} (tú)` : user.name)
      );
      bar.appendChild(badge);
    }
  }
}

function renderTabs() {
  const groupPlaces = getGroupPlaces();
  const groupPhotosCount = groupPlaces.reduce(
    (acc, p) => acc + getPlacePhotos(p).length,
    0
  );

  document.getElementById('count-lugares').textContent = String(groupPlaces.length);
  document.getElementById('count-fotos').textContent = String(groupPhotosCount);
  const mLugares = document.getElementById('mobile-count-lugares');
  const mFotos = document.getElementById('mobile-count-fotos');
  if (mLugares) mLugares.textContent = String(groupPlaces.length);
  if (mFotos) mFotos.textContent = String(groupPhotosCount);
  syncMobileNavHighlight();

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === app.ui.tab;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  document.getElementById('view-lugares').hidden = app.ui.tab !== 'lugares';
  document.getElementById('view-fotos').hidden = app.ui.tab !== 'fotos';

  document.querySelectorAll('.filter-chips .chip').forEach((chip) => {
    chip.classList.toggle('is-active', chip.dataset.status === app.ui.statusFilter);
  });
}

function renderPlacesList(filteredPlaces) {
  const container = document.getElementById('places-list');
  container.innerHTML = '';
  const usersMap = getUsersMap();

  if (filteredPlaces.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    const h3 = document.createElement('h3');
    h3.textContent = 'No hay lugares con estos filtros';
    const p = document.createElement('p');
    p.textContent = 'Marca un punto nuevo en el mapa o limpia los filtros para ver todo lo guardado.';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-primary';
    btn.textContent = 'Marcar primer lugar';
    btn.addEventListener('click', () => {
      openPlaceModal(null, app.map.getCenterCoords());
    });
    empty.append(h3, p, btn);
    container.appendChild(empty);
    return;
  }

  for (const place of filteredPlaces) {
    const photos = getPlacePhotos(place);
    const author = usersMap.get(place.recommendedBy || place.createdBy);
    const avg = getAverageRating(place);

    const item = document.createElement('button');
    item.type = 'button';
    item.setAttribute('role', 'listitem');
    item.className = `place-item${app.ui.selectedPlaceId === place.id ? ' is-selected' : ''}`;

    const thumb = document.createElement('div');
    thumb.className = 'place-thumb';
    if (photos.length > 0) {
      const img = document.createElement('img');
      img.src = photos[0].dataUrl;
      img.alt = photos[0].caption || `Plato en ${place.name}`;
      img.width = 74;
      img.height = 74;
      img.loading = 'lazy';
      thumb.appendChild(img);
    } else {
      thumb.innerHTML = `
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3 11h18M5 11a7 7 0 0 1 14 0M4 15h16M6 19h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
        </svg>
      `;
    }

    const body = document.createElement('div');
    body.className = 'place-body';

    const titleRow = document.createElement('div');
    titleRow.className = 'place-title-row';

    const nameEl = document.createElement('h3');
    nameEl.className = 'place-name';
    nameEl.textContent = place.name;

    const priceEl = document.createElement('span');
    priceEl.className = 'place-price';
    priceEl.textContent = '$'.repeat(place.priceTier || 2);

    titleRow.append(nameEl, priceEl);

    const sub = document.createElement('div');
    sub.className = 'place-sub';
    sub.textContent = [place.category, place.neighborhood || place.address]
      .filter(Boolean)
      .join(', ');

    const badges = document.createElement('div');
    badges.className = 'place-badges';

    const statusBadge = document.createElement('span');
    statusBadge.className = `status-badge ${place.status === 'visitado' ? 'is-visitado' : 'is-por-ir'}`;
    statusBadge.textContent = place.status === 'visitado' ? 'Visitado' : 'Por ir';
    badges.appendChild(statusBadge);

    const activeUser = getActiveUser();
    const myReview = activeUser
      ? (place.reviews || []).find((r) => r.userId === activeUser.id)
      : null;

    if (avg) {
      const ratingEl = document.createElement('span');
      ratingEl.className = 'rating-pill';
      ratingEl.textContent = `★ ${avg}`;
      badges.appendChild(ratingEl);
    }

    if (myReview) {
      const myBadge = document.createElement('span');
      myBadge.className = 'review-match-badge';
      myBadge.textContent = `✓ Tu reseña (${myReview.rating}/5)`;
      badges.appendChild(myBadge);
    } else if (place.status === 'visitado') {
      const pendingBadge = document.createElement('span');
      pendingBadge.className = 'review-match-badge is-pending';
      pendingBadge.textContent = 'Sin tu reseña';
      badges.appendChild(pendingBadge);
    }

    if (author) {
      const authorEl = document.createElement('span');
      authorEl.className = 'author-tag';
      authorEl.append(createUserMiniIcon(author), document.createTextNode(author.name));
      badges.appendChild(authorEl);
    }

    body.append(titleRow, sub, badges);
    item.append(thumb, body);

    item.addEventListener('click', () => {
      selectPlace(place.id, true);
    });

    container.appendChild(item);
  }
}

function renderAllPhotosTab() {
  const grid = document.getElementById('all-photos-grid');
  grid.innerHTML = '';

  const groupPlaces = getGroupPlaces();
  const entries = [];
  for (const place of groupPlaces) {
    for (const photo of getPlacePhotos(place)) {
      entries.push({ photo, place });
    }
  }
  entries.sort((a, b) => new Date(b.photo.createdAt) - new Date(a.photo.createdAt));

  if (entries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.style.gridColumn = '1 / -1';
    const h3 = document.createElement('h3');
    h3.textContent = 'Todavía no hay fotos de comida';
    const p = document.createElement('p');
    p.textContent = 'Abre cualquier lugar de tu lista y sube las fotos de lo que pidieron.';
    empty.append(h3, p);
    grid.appendChild(empty);
    return;
  }

  for (const { photo, place } of entries) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'gallery-tile';

    const img = document.createElement('img');
    img.src = photo.dataUrl;
    img.alt = photo.caption || `Plato en ${place.name}`;
    img.width = 240;
    img.height = 132;
    img.loading = 'lazy';

    const meta = document.createElement('div');
    meta.className = 'gallery-tile-meta';

    const placeName = document.createElement('span');
    placeName.className = 'gallery-tile-place';
    placeName.textContent = place.name;

    const cap = document.createElement('span');
    cap.className = 'gallery-tile-caption';
    cap.textContent = photo.caption || 'Sin descripción';

    meta.append(placeName, cap);
    tile.append(img, meta);
    tile.addEventListener('click', () => {
      selectPlace(place.id, true);
    });
    grid.appendChild(tile);
  }
}

function openLightbox(photo, placeName, authorName) {
  const img = document.getElementById('lightbox-img');
  const cap = document.getElementById('lightbox-caption');
  img.src = photo.dataUrl;
  img.alt = photo.caption || `Foto de comida en ${placeName}`;
  const pieces = [placeName, photo.caption, authorName ? `Subida por ${authorName}` : ''].filter(Boolean);
  cap.textContent = pieces.join(', ');
  openDialog('modal-lightbox');
}

function renderDetailView() {
  const listView = document.getElementById('panel-list-view');
  const detailView = document.getElementById('panel-detail-view');
  const place = getGroupPlaces().find((p) => p.id === app.ui.selectedPlaceId);

  if (!place) {
    listView.hidden = false;
    detailView.hidden = true;
    return;
  }

  listView.hidden = true;
  detailView.hidden = false;

  const container = document.getElementById('detail-content');
  container.innerHTML = '';

  const usersMap = getUsersMap();
  const activeUser = getActiveUser();
  const proposer = usersMap.get(place.recommendedBy || place.createdBy);
  const photos = getPlacePhotos(place);

  // Header
  const header = document.createElement('div');
  header.className = 'detail-header-block';

  const badgesRow = document.createElement('div');
  badgesRow.className = 'place-badges';

  const statusBadge = document.createElement('span');
  statusBadge.className = `status-badge ${place.status === 'visitado' ? 'is-visitado' : 'is-por-ir'}`;
  statusBadge.textContent = place.status === 'visitado' ? 'Visitado' : 'Por ir juntos';
  badgesRow.appendChild(statusBadge);

  const catBadge = document.createElement('span');
  catBadge.className = 'author-tag';
  catBadge.textContent = `${place.category}, ${'$'.repeat(place.priceTier || 2)}`;
  badgesRow.appendChild(catBadge);

  if (proposer) {
    const propEl = document.createElement('span');
    propEl.className = 'author-tag';
    propEl.append(createUserMiniIcon(proposer), document.createTextNode(`Propuesto por ${proposer.name}`));
    badgesRow.appendChild(propEl);
  }

  const title = document.createElement('h2');
  title.className = 'detail-title';
  title.textContent = place.name;

  const address = document.createElement('p');
  address.className = 'detail-address';
  const addrParts = [];
  if (place.address) addrParts.push(place.address);
  if (
    place.neighborhood &&
    (!place.address || !place.address.toLowerCase().includes(place.neighborhood.toLowerCase()))
  ) {
    addrParts.push(place.neighborhood);
  }
  address.textContent = addrParts.join(', ') || `${place.lat}, ${place.lng}`;

  const quickActions = document.createElement('div');
  quickActions.className = 'detail-actions-row';

  const toggleStatusBtn = document.createElement('button');
  toggleStatusBtn.type = 'button';
  toggleStatusBtn.className = 'btn-secondary';
  toggleStatusBtn.textContent = place.status === 'visitado' ? 'Pasar a Por ir' : 'Marcar como visitado';
  toggleStatusBtn.addEventListener('click', () => togglePlaceStatus(place));

  const favBtn = document.createElement('button');
  favBtn.type = 'button';
  favBtn.className = 'btn-secondary';
  favBtn.textContent = place.favorite ? 'Quitar de favoritos' : 'Guardar en favoritos';
  favBtn.addEventListener('click', () => togglePlaceFavorite(place));

  quickActions.append(toggleStatusBtn, favBtn);
  header.append(badgesRow, title, address, quickActions);
  container.appendChild(header);

  // Detail sub-tabs: Nuestra ficha | Google Maps
  const detailTabs = document.createElement('div');
  detailTabs.className = 'detail-tabs';
  detailTabs.setAttribute('role', 'tablist');
  detailTabs.setAttribute('aria-label', 'Pestañas de la ficha del lugar');

  const tabFicha = document.createElement('button');
  tabFicha.type = 'button';
  tabFicha.className = `tab-btn${app.ui.detailTab === 'ficha' ? ' is-active' : ''}`;
  tabFicha.setAttribute('aria-selected', String(app.ui.detailTab === 'ficha'));
  tabFicha.textContent = 'Nuestra ficha';
  tabFicha.addEventListener('click', () => {
    app.ui.detailTab = 'ficha';
    renderDetailView();
  });

  const tabGmaps = document.createElement('button');
  tabGmaps.type = 'button';
  tabGmaps.className = `tab-btn${app.ui.detailTab === 'gmaps' ? ' is-active' : ''}`;
  tabGmaps.setAttribute('aria-selected', String(app.ui.detailTab === 'gmaps'));
  tabGmaps.textContent = 'Google Maps';
  tabGmaps.addEventListener('click', () => {
    app.ui.detailTab = 'gmaps';
    renderDetailView();
  });

  detailTabs.append(tabFicha, tabGmaps);
  container.appendChild(detailTabs);

  if (app.ui.detailTab === 'gmaps') {
    const gmapsSection = document.createElement('section');
    gmapsSection.className = 'detail-section';
    gmapsSection.setAttribute('aria-label', 'Vista y accesos de Google Maps');

    const queryText = [place.name, place.address || place.neighborhood].filter(Boolean).join(', ');
    const fallbackPlaceUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryText || `${place.lat},${place.lng}`)}`;
    const primaryUrl = place.googleMapsUrl || fallbackPlaceUrl;
    const reviewsUrl = `https://www.google.com/search?q=${encodeURIComponent(`${queryText} opiniones google maps`)}`;
    const photosUrl = place.googleMapsUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryText)}`;
    const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${place.lat},${place.lng}`)}`;

    const gHead = document.createElement('div');
    gHead.className = 'detail-section-head';
    const gH3 = document.createElement('h3');
    gH3.textContent = 'Ficha en Google Maps';
    gHead.appendChild(gH3);

    const embedWrap = document.createElement('div');
    embedWrap.className = 'gmaps-embed-wrap';
    const iframe = document.createElement('iframe');
    iframe.className = 'gmaps-embed-frame';
    iframe.title = `Mapa de Google para ${place.name}`;
    iframe.loading = 'lazy';
    iframe.referrerPolicy = 'no-referrer-when-downgrade';
    iframe.src = `https://maps.google.com/maps?q=${encodeURIComponent(queryText || `${place.lat},${place.lng}`)}&hl=es&z=16&output=embed`;
    embedWrap.appendChild(iframe);

    const linksGrid = document.createElement('div');
    linksGrid.className = 'gmaps-links-grid';

    const makeLink = (href, text) => {
      const a = document.createElement('a');
      a.className = 'btn-secondary';
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = text;
      return a;
    };

    linksGrid.append(
      makeLink(primaryUrl, 'Abrir ficha completa'),
      makeLink(photosUrl, 'Ver fotos en Maps'),
      makeLink(reviewsUrl, 'Ver reseñas y comentarios'),
      makeLink(directionsUrl, 'Cómo llegar')
    );

    const contribLink = makeLink(
      'https://www.google.com/maps/contrib/',
      'Ver mis reseñas en Google Maps'
    );
    contribLink.style.gridColumn = '1 / -1';
    linksGrid.appendChild(contribLink);

    const linkForm = document.createElement('form');
    linkForm.className = 'upload-box';

    const linkLbl = document.createElement('label');
    linkLbl.htmlFor = 'detail-gmaps-url';
    linkLbl.textContent = 'Vincular link exacto de Google Maps';
    linkLbl.style.fontSize = '0.82rem';
    linkLbl.style.fontWeight = '600';

    const linkRow = document.createElement('div');
    linkRow.className = 'upload-row';

    const linkInput = document.createElement('input');
    linkInput.id = 'detail-gmaps-url';
    linkInput.name = 'detailGoogleMapsUrl';
    linkInput.type = 'text';
    linkInput.spellcheck = false;
    linkInput.autocomplete = 'off';
    linkInput.value = place.googleMapsUrl || '';
    linkInput.placeholder = 'https://www.google.com/maps/place/…';

    const linkSaveBtn = document.createElement('button');
    linkSaveBtn.type = 'submit';
    linkSaveBtn.className = 'btn-primary';
    linkSaveBtn.textContent = 'Guardar';

    linkForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const raw = linkInput.value.trim();
      place.googleMapsUrl = raw;
      const parsed = parseGoogleMapsUrl(raw);
      if (parsed && parsed.lat !== null && parsed.lng !== null) {
        place.lat = parsed.lat;
        place.lng = parsed.lng;
      }
      place.updatedAt = new Date().toISOString();
      try {
        if (app.mode === 'cloud') {
          await cloudDB.upsertPlace(place);
        } else {
          await persistLocalState();
        }
        renderAll();
        showToast(
          parsed?.lat !== null && parsed?.lat !== undefined
            ? 'Link vinculado y ubicación sincronizada con Google Maps.'
            : 'Link de Google Maps guardado.'
        );
      } catch (err) {
        showToast(err.message || 'No se pudo guardar el link.', true);
      }
    });

    linkRow.append(linkInput, linkSaveBtn);

    const helperNote = document.createElement('p');
    helperNote.className = 'muted-note';
    helperNote.textContent =
      'Pega el enlace compartido desde Google Maps para enlazar la ficha oficial y ajustar la ubicación exacta gratis.';

    linkForm.append(linkLbl, linkRow, helperNote);
    gmapsSection.append(gHead, embedWrap, linksGrid, linkForm);
    container.appendChild(gmapsSection);
    return;
  }

  // Photos section
  const photoSection = document.createElement('section');
  photoSection.className = 'detail-section';
  photoSection.setAttribute('aria-label', 'Fotos de la comida');

  const photoHead = document.createElement('div');
  photoHead.className = 'detail-section-head';
  const photoH3 = document.createElement('h3');
  photoH3.textContent = `Fotos de la comida (${photos.length})`;
  photoHead.appendChild(photoH3);
  photoSection.appendChild(photoHead);

  if (photos.length > 0) {
    const grid = document.createElement('div');
    grid.className = 'photo-grid-detail';

    for (const photo of photos) {
      const uploader = usersMap.get(photo.userId);
      const card = document.createElement('div');
      card.className = 'photo-card';

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'photo-open-btn';
      openBtn.setAttribute('aria-label', `Ampliar foto ${photo.caption || place.name}`);

      const img = document.createElement('img');
      img.src = photo.dataUrl;
      img.alt = photo.caption || `Comida en ${place.name}`;
      img.width = 220;
      img.height = 120;
      img.loading = 'lazy';
      openBtn.appendChild(img);
      openBtn.addEventListener('click', () => {
        openLightbox(photo, place.name, uploader?.name);
      });

      const foot = document.createElement('div');
      foot.className = 'photo-card-footer';

      const textWrap = document.createElement('div');
      textWrap.className = 'photo-card-text';

      const cap = document.createElement('span');
      cap.className = 'photo-card-caption';
      cap.textContent = photo.caption || 'Foto del plato';

      const auth = document.createElement('span');
      auth.className = 'photo-card-author';
      auth.textContent = uploader ? uploader.name : 'Grupo';

      textWrap.append(cap, auth);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-danger-ghost-sm';
      delBtn.setAttribute('aria-label', 'Eliminar foto');
      delBtn.textContent = 'Quitar';
      delBtn.addEventListener('click', () => {
        askConfirm(
          'Eliminar foto',
          'Esta foto se borrará del álbum de este lugar.',
          'Eliminar foto',
          () => deletePhotoFromPlace(place, photo)
        );
      });

      foot.append(textWrap, delBtn);
      card.append(openBtn, foot);
      grid.appendChild(card);
    }

    photoSection.appendChild(grid);
  } else {
    const note = document.createElement('p');
    note.className = 'muted-note';
    note.textContent = 'Todavía no subieron fotos de platos de este lugar.';
    photoSection.appendChild(note);
  }

  // Upload control
  const uploadBox = document.createElement('div');
  uploadBox.className = 'upload-box';

  const capLabel = document.createElement('label');
  capLabel.htmlFor = 'photo-caption-input';
  capLabel.className = 'sr-only';
  capLabel.textContent = 'Nombre del plato o descripción de la foto';

  const uploadRow = document.createElement('div');
  uploadRow.className = 'upload-row';

  const capInput = document.createElement('input');
  capInput.id = 'photo-caption-input';
  capInput.type = 'text';
  capInput.name = 'photoCaption';
  capInput.autocomplete = 'off';
  capInput.placeholder = 'Plato o comentario (ej. Milanesa con papas)…';

  const fileLabel = document.createElement('label');
  fileLabel.className = 'file-trigger';
  fileLabel.textContent = 'Subir foto';

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/*';
  fileInput.multiple = true;
  fileInput.className = 'sr-only';
  fileInput.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    await uploadPhotosForPlace(place, files, capInput.value.trim());
    capInput.value = '';
    fileInput.value = '';
  });

  fileLabel.appendChild(fileInput);
  uploadRow.append(capInput, fileLabel);
  uploadBox.append(capLabel, uploadRow);
  photoSection.appendChild(uploadBox);
  container.appendChild(photoSection);

  // Recommendations & reviews per account
  const reviewSection = document.createElement('section');
  reviewSection.className = 'detail-section';
  reviewSection.setAttribute('aria-label', 'Recomendaciones de cada cuenta');

  const reviewHead = document.createElement('div');
  reviewHead.className = 'detail-section-head';
  const reviewH3 = document.createElement('h3');
  reviewH3.textContent = 'Recomendaciones del grupo';
  reviewHead.appendChild(reviewH3);
  reviewSection.appendChild(reviewHead);

  const reviewList = document.createElement('div');
  reviewList.className = 'review-list';

  const reviews = place.reviews || [];
  if (reviews.length === 0) {
    const emptyRev = document.createElement('p');
    emptyRev.className = 'muted-note';
    emptyRev.textContent = 'Ninguna cuenta dejó una recomendación todavía.';
    reviewList.appendChild(emptyRev);
  } else {
    for (const rev of reviews) {
      const reviewer = usersMap.get(rev.userId);
      const card = document.createElement('article');
      card.className = 'review-card';

      const head = document.createElement('div');
      head.className = 'review-card-head';

      const auth = document.createElement('span');
      auth.className = 'review-author';
      auth.append(createUserMiniIcon(reviewer), document.createTextNode(reviewer?.name || 'Cuenta'));

      const stars = document.createElement('span');
      stars.className = 'rating-pill';
      stars.textContent = `${'★'.repeat(rev.rating || 0)} (${rev.rating}/5)`;

      head.append(auth, stars);
      card.appendChild(head);

      if (rev.dish) {
        const dishEl = document.createElement('div');
        dishEl.className = 'review-dish';
        dishEl.textContent = `Plato recomendado: ${rev.dish}`;
        card.appendChild(dishEl);
      }

      if (rev.note) {
        const noteEl = document.createElement('p');
        noteEl.className = 'review-note';
        noteEl.textContent = rev.note;
        card.appendChild(noteEl);
      }

      if (rev.updatedAt) {
        const dateEl = document.createElement('span');
        dateEl.className = 'review-date';
        dateEl.textContent = dateFormatter.format(new Date(rev.updatedAt));
        card.appendChild(dateEl);
      }

      reviewList.appendChild(card);
    }
  }
  reviewSection.appendChild(reviewList);

  // Active user's own review form
  if (activeUser) {
    const myReview = reviews.find((r) => r.userId === activeUser.id);
    let selectedRating = myReview?.rating || 5;

    const form = document.createElement('form');
    form.className = 'review-form';

    const formTitle = document.createElement('h4');
    formTitle.textContent = `Tu opinión como ${activeUser.name}`;
    formTitle.style.margin = '0';
    formTitle.style.fontWeight = '700';
    formTitle.style.fontSize = '0.86rem';

    const starPicker = document.createElement('div');
    starPicker.className = 'star-picker';
    starPicker.setAttribute('role', 'group');
    starPicker.setAttribute('aria-label', 'Puntaje de 1 a 5');

    const starButtons = [];
    for (let n = 1; n <= 5; n += 1) {
      const sBtn = document.createElement('button');
      sBtn.type = 'button';
      sBtn.className = `star-btn${n === selectedRating ? ' is-active' : ''}`;
      sBtn.textContent = `★ ${n}`;
      sBtn.setAttribute('aria-pressed', String(n === selectedRating));
      sBtn.addEventListener('click', () => {
        selectedRating = n;
        starButtons.forEach((b, idx) => {
          const active = idx + 1 === selectedRating;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
      });
      starButtons.push(sBtn);
      starPicker.appendChild(sBtn);
    }

    const dishField = document.createElement('div');
    dishField.className = 'field';
    const dishLabel = document.createElement('label');
    dishLabel.htmlFor = 'review-dish-input';
    dishLabel.textContent = 'Plato sugerido';
    const dishInput = document.createElement('input');
    dishInput.id = 'review-dish-input';
    dishInput.type = 'text';
    dishInput.name = 'reviewDish';
    dishInput.autocomplete = 'off';
    dishInput.value = myReview?.dish || '';
    dishInput.placeholder = 'Ej. Sorrentinos de jamón y queso…';
    dishField.append(dishLabel, dishInput);

    const noteField = document.createElement('div');
    noteField.className = 'field';
    const noteLabel = document.createElement('label');
    noteLabel.htmlFor = 'review-note-input';
    noteLabel.textContent = 'Tu recomendación o comentario';
    const noteInput = document.createElement('textarea');
    noteInput.id = 'review-note-input';
    noteInput.name = 'reviewNote';
    noteInput.rows = 3;
    noteInput.value = myReview?.note || '';
    noteInput.placeholder = 'Ej. Ideal para ir de noche, reservar mesa en el patio…';
    noteField.append(noteLabel, noteInput);

    const submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.className = 'btn-primary';
    submitBtn.textContent = myReview ? 'Actualizar mi recomendación' : 'Guardar recomendación';

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      submitBtn.disabled = true;
      submitBtn.textContent = 'Guardando…';
      try {
        await saveReviewForPlace(place, {
          userId: activeUser.id,
          rating: selectedRating,
          dish: dishInput.value.trim(),
          note: noteInput.value.trim(),
        });
        showToast('Recomendación guardada.');
      } catch (err) {
        showToast(err.message || 'No se pudo guardar la recomendación.', true);
      } finally {
        submitBtn.disabled = false;
      }
    });

    form.append(formTitle, starPicker, dishField, noteField, submitBtn);
    reviewSection.appendChild(form);
  }

  container.appendChild(reviewSection);
}

function renderAll() {
  renderTopbar();
  renderQuickAccountBar();
  renderTabs();

  const filtered = getFilteredPlaces();
  renderPlacesList(filtered);
  renderAllPhotosTab();
  renderDetailView();

  if (app.map) {
    app.map.syncPlaces(filtered, getUsersMap(), app.ui.selectedPlaceId);
  }
  syncUrlState();
}

function selectPlace(placeId, focusOnMap = false) {
  if (app.ui.selectedPlaceId !== placeId) {
    app.ui.detailTab = 'ficha';
  }
  app.ui.selectedPlaceId = placeId;
  const place = getGroupPlaces().find((p) => p.id === placeId);
  renderAll();
  if (focusOnMap && place && app.map) {
    app.map.focusPlace(place);
  }
  if (window.innerWidth <= 960 && placeId) {
    setMobileView('panel');
  }
}

async function togglePlaceStatus(place) {
  place.status = place.status === 'visitado' ? 'por_ir' : 'visitado';
  place.updatedAt = new Date().toISOString();
  try {
    if (app.mode === 'cloud') {
      await cloudDB.upsertPlace(place);
    } else {
      await persistLocalState();
    }
    renderAll();
    showToast(place.status === 'visitado' ? 'Marcado como visitado.' : 'Movido a Por ir.');
    if (place.status === 'visitado') {
      const actor = getActiveUser();
      await emitGroupActivity({
        kind: 'place_visited',
        placeId: place.id,
        title: `${actor?.name || 'Alguien'} marcó “${place.name}” como visitado`,
        body: place.neighborhood || place.category,
      });
    }
  } catch (err) {
    showToast(err.message || 'No se pudo actualizar el estado.', true);
  }
}

async function togglePlaceFavorite(place) {
  place.favorite = !place.favorite;
  place.updatedAt = new Date().toISOString();
  try {
    if (app.mode === 'cloud') {
      await cloudDB.upsertPlace(place);
    } else {
      await persistLocalState();
    }
    renderAll();
    showToast(place.favorite ? 'Guardado en favoritos.' : 'Quitado de favoritos.');
  } catch (err) {
    showToast(err.message || 'No se pudo actualizar favorito.', true);
  }
}

async function saveReviewForPlace(place, reviewData) {
  const updated = {
    ...reviewData,
    updatedAt: new Date().toISOString(),
  };

  if (app.mode === 'cloud') {
    await cloudDB.upsertNote({
      placeId: place.id,
      userId: updated.userId,
      rating: updated.rating,
      dish: updated.dish,
      note: updated.note,
    });
  }

  place.reviews = place.reviews || [];
  const idx = place.reviews.findIndex((r) => r.userId === updated.userId);
  if (idx >= 0) {
    place.reviews[idx] = updated;
  } else {
    place.reviews.push(updated);
  }
  place.updatedAt = updated.updatedAt;
  await persistLocalState();
  renderAll();

  const actor = getActiveUser();
  await emitGroupActivity({
    kind: 'review_added',
    placeId: place.id,
    title: `${actor?.name || 'Alguien'} dejó una reseña (${updated.rating}★) en “${place.name}”`,
    body: updated.dish ? `Recomendó: ${updated.dish}` : updated.note.slice(0, 90),
  });
}

async function uploadPhotosForPlace(place, files, caption) {
  const activeUser = getActiveUser();
  const group = getActiveGroup();
  showToast(files.length > 1 ? `Subiendo ${files.length} fotos…` : 'Subiendo foto…');

  let uploadedCount = 0;
  for (const file of files) {
    try {
      const compressed = await compressImageFile(file);
      let photoRecord;

      if (app.mode === 'cloud') {
        photoRecord = await cloudDB.uploadPhoto({
          groupId: group.id,
          placeId: place.id,
          userId: activeUser.id,
          caption,
          dataUrl: compressed.dataUrl,
          width: compressed.width,
          height: compressed.height,
        });
      } else {
        photoRecord = {
          id: localDB.generateId('ph'),
          placeId: place.id,
          userId: activeUser.id,
          caption,
          dataUrl: compressed.dataUrl,
          width: compressed.width,
          height: compressed.height,
          createdAt: new Date().toISOString(),
        };
        await localDB.savePhoto(photoRecord);
      }

      app.photosById.set(photoRecord.id, photoRecord);
      place.photoIds = place.photoIds || [];
      place.photoIds.unshift(photoRecord.id);
      uploadedCount += 1;
    } catch (err) {
      showToast(err.message || 'Error al procesar una de las fotos.', true);
    }
  }

  if (uploadedCount > 0) {
    await persistLocalState();
    renderAll();
    showToast(
      uploadedCount === 1
        ? 'Foto agregada al lugar.'
        : `${uploadedCount} fotos agregadas al lugar.`
    );
    await emitGroupActivity({
      kind: 'photo_added',
      placeId: place.id,
      title: `${activeUser?.name || 'Alguien'} subió ${
        uploadedCount === 1 ? 'una foto' : `${uploadedCount} fotos`
      } en “${place.name}”`,
      body: caption || 'Nueva foto de comida en el álbum',
    });
  }
}

async function deletePhotoFromPlace(place, photo) {
  try {
    if (app.mode === 'cloud') {
      await cloudDB.deletePhoto(photo);
    } else {
      await localDB.deletePhoto(photo.id);
    }
    app.photosById.delete(photo.id);
    place.photoIds = (place.photoIds || []).filter((id) => id !== photo.id);
    await persistLocalState();
    renderAll();
    showToast('Foto eliminada.');
  } catch (err) {
    showToast(err.message || 'No se pudo eliminar la foto.', true);
  }
}

async function deleteSelectedPlace() {
  const place = getGroupPlaces().find((p) => p.id === app.ui.selectedPlaceId);
  if (!place) return;
  try {
    if (app.mode === 'cloud') {
      for (const ph of getPlacePhotos(place)) {
        await cloudDB.deletePhoto(ph).catch(() => {});
        app.photosById.delete(ph.id);
      }
      await cloudDB.deletePlace(place.id);
    } else {
      for (const phId of place.photoIds || []) {
        await localDB.deletePhoto(phId);
        app.photosById.delete(phId);
      }
    }
    app.state.places = app.state.places.filter((p) => p.id !== place.id);
    app.ui.selectedPlaceId = null;
    await persistLocalState();
    renderAll();
    showToast('Lugar eliminado.');
  } catch (err) {
    showToast(err.message || 'No se pudo eliminar el lugar.', true);
  }
}

// Modal: Create / Edit Place
function clearPlaceFormErrors() {
  ['error-place-name', 'error-place-lat', 'error-place-lng'].forEach((id) => {
    const el = document.getElementById(id);
    el.hidden = true;
    el.textContent = '';
  });
}

function openPlaceModal(place = null, coords = null, prefill = null) {
  clearPlaceFormErrors();
  const isEdit = Boolean(place);
  document.getElementById('modal-place-title').textContent = isEdit
    ? 'Editar lugar'
    : 'Nuevo lugar para comer';
  document.getElementById('btn-submit-place').textContent = isEdit
    ? 'Guardar cambios'
    : 'Guardar lugar';

  document.getElementById('place-id').value = place?.id || '';
  document.getElementById('place-gmaps-url').value = place?.googleMapsUrl || '';
  document.getElementById('place-name').value = place?.name || prefill?.title || '';
  document.getElementById('place-address').value = place?.address || prefill?.address || '';
  document.getElementById('place-neighborhood').value =
    place?.neighborhood || prefill?.neighborhood || '';
  document.getElementById('place-category').value = place?.category || 'Restaurante';
  document.getElementById('place-status').value = place?.status || 'por_ir';
  document.getElementById('place-price').value = String(place?.priceTier || 2);
  document.getElementById('place-lat').value =
    place?.lat ?? coords?.lat ?? app.map.getCenterCoords().lat;
  document.getElementById('place-lng').value =
    place?.lng ?? coords?.lng ?? app.map.getCenterCoords().lng;
  document.getElementById('place-favorite').checked = Boolean(place?.favorite);

  document.getElementById('initial-note-wrap').hidden = isEdit;
  document.getElementById('initial-review-wrap').hidden = isEdit;
  document.getElementById('place-initial-dish').value = '';
  document.getElementById('place-initial-note').value = '';

  app.ui.unsavedDirty = false;
  openDialog('modal-place');

  if (!isEdit && coords && !prefill) {
    app.map.reverseGeocode(coords.lat, coords.lng).then((geo) => {
      if (!geo) return;
      const addrInput = document.getElementById('place-address');
      const hoodInput = document.getElementById('place-neighborhood');
      if (!addrInput.value && geo.address) addrInput.value = geo.address;
      if (!hoodInput.value && geo.neighborhood) hoodInput.value = geo.neighborhood;
    });
  }
}

async function handlePlaceSubmit(e) {
  e.preventDefault();
  clearPlaceFormErrors();

  const id = document.getElementById('place-id').value;
  const googleMapsUrl = document.getElementById('place-gmaps-url').value.trim();
  const name = document.getElementById('place-name').value.trim();
  const address = document.getElementById('place-address').value.trim();
  const neighborhood = document.getElementById('place-neighborhood').value.trim();
  const category = document.getElementById('place-category').value;
  const status = document.getElementById('place-status').value;
  const priceTier = Number(document.getElementById('place-price').value) || 2;
  const lat = Number(document.getElementById('place-lat').value);
  const lng = Number(document.getElementById('place-lng').value);
  const favorite = document.getElementById('place-favorite').checked;
  const initialDish = document.getElementById('place-initial-dish').value.trim();
  const initialNote = document.getElementById('place-initial-note').value.trim();

  let firstInvalid = null;
  if (!name) {
    const errEl = document.getElementById('error-place-name');
    errEl.textContent = 'Escribe el nombre del lugar.';
    errEl.hidden = false;
    firstInvalid = document.getElementById('place-name');
  }
  if (Number.isNaN(lat) || lat < -90 || lat > 90) {
    const errEl = document.getElementById('error-place-lat');
    errEl.textContent = 'Ingresa una latitud válida entre -90 y 90.';
    errEl.hidden = false;
    if (!firstInvalid) firstInvalid = document.getElementById('place-lat');
  }
  if (Number.isNaN(lng) || lng < -180 || lng > 180) {
    const errEl = document.getElementById('error-place-lng');
    errEl.textContent = 'Ingresa una longitud válida entre -180 y 180.';
    errEl.hidden = false;
    if (!firstInvalid) firstInvalid = document.getElementById('place-lng');
  }

  if (firstInvalid) {
    firstInvalid.focus();
    return;
  }

  const submitBtn = document.getElementById('btn-submit-place');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Guardando…';

  try {
    const activeUser = getActiveUser();
    const activeGroup = getActiveGroup();
    const now = new Date().toISOString();

    if (id) {
      const existing = app.state.places.find((p) => p.id === id);
      if (existing) {
        Object.assign(existing, {
          name,
          address,
          neighborhood,
          category,
          status,
          priceTier,
          lat,
          lng,
          favorite,
          googleMapsUrl,
          updatedAt: now,
        });
        if (app.mode === 'cloud') {
          await cloudDB.upsertPlace(existing);
        }
      }
      await persistLocalState();
      closeDialog('modal-place');
      renderAll();
      showToast('Cambios guardados.');
    } else {
      const newPlace = {
        id: localDB.generateId('plc'),
        groupId: activeGroup.id,
        name,
        address,
        neighborhood,
        category,
        status,
        priceTier,
        lat,
        lng,
        favorite,
        googleMapsUrl,
        recommendedBy: activeUser.id,
        createdBy: activeUser.id,
        createdAt: now,
        updatedAt: now,
        reviews: [],
        photoIds: [],
      };

      if (app.mode === 'cloud') {
        const inserted = await cloudDB.upsertPlace(newPlace);
        newPlace.id = inserted.id;
      }

      if (initialDish || initialNote) {
        const firstReview = {
          userId: activeUser.id,
          rating: 5,
          dish: initialDish,
          note: initialNote,
          updatedAt: now,
        };
        if (app.mode === 'cloud') {
          await cloudDB.upsertNote({
            placeId: newPlace.id,
            userId: firstReview.userId,
            rating: firstReview.rating,
            dish: firstReview.dish,
            note: firstReview.note,
          });
        }
        newPlace.reviews.push(firstReview);
      }

      app.state.places.unshift(newPlace);
      await persistLocalState();
      closeDialog('modal-place');
      selectPlace(newPlace.id, true);
      showToast('Lugar guardado en el mapa.');

      await emitGroupActivity({
        kind: 'place_added',
        placeId: newPlace.id,
        title: `${activeUser.name} agregó “${newPlace.name}”`,
        body: `${newPlace.status === 'visitado' ? 'Visitado' : 'Para ir juntos'} · ${newPlace.category}${
          newPlace.neighborhood ? `, ${newPlace.neighborhood}` : ''
        }`,
      });
    }
  } catch (err) {
    showToast(err.message || 'No se pudo guardar el lugar.', true);
  } finally {
    submitBtn.disabled = false;
  }
}

// Modal: Accounts (Tema + Foto de perfil + Estilo de pin + Color)
function renderAccountsModal() {
  const root = document.getElementById('accounts-modal-content');
  root.innerHTML = '';

  const activeUser = getActiveUser();

  // Selector visual de Tema (Cálido / Oscuro / Pasteles)
  const themeBox = document.createElement('div');
  themeBox.className = 'surface-box';
  const tH3 = document.createElement('h3');
  tH3.textContent = 'Tema visual de la app';
  const tGrid = document.createElement('div');
  tGrid.className = 'theme-picker-grid';
  const currentTheme = getCurrentUiTheme();

  for (const t of UI_THEMES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isAct = t.id === currentTheme;
    btn.className = `theme-card-btn${isAct ? ' is-active' : ''}`;
    btn.setAttribute('aria-pressed', String(isAct));

    const swatches = document.createElement('span');
    swatches.className = 'theme-swatches';
    swatches.setAttribute('aria-hidden', 'true');
    for (const hex of t.swatches) {
      const dot = document.createElement('span');
      dot.className = 'theme-swatch-dot';
      dot.style.backgroundColor = hex;
      swatches.appendChild(dot);
    }

    const lbl = document.createElement('span');
    lbl.textContent = t.label;
    btn.append(swatches, lbl);
    btn.addEventListener('click', () => {
      applyUiTheme(t.id, true);
      renderAccountsModal();
    });
    tGrid.appendChild(btn);
  }
  themeBox.append(tH3, tGrid);
  root.appendChild(themeBox);

  if (app.mode === 'local') {
    const intro = document.createElement('p');
    intro.className = 'muted-note';
    intro.textContent =
      'Personaliza cada perfil con su nombre, foto de perfil y el diseño de su pin en el mapa.';
    root.appendChild(intro);

    const listBox = document.createElement('div');
    listBox.className = 'surface-box';
    const h3 = document.createElement('h3');
    h3.textContent = 'Perfiles activos';
    listBox.appendChild(h3);

    for (const user of app.state.users) {
      const card = document.createElement('div');
      card.className = 'account-card-full';

      const topRow = document.createElement('div');
      topRow.style.display = 'flex';
      topRow.style.alignItems = 'center';
      topRow.style.justifyContent = 'space-between';
      topRow.style.gap = '10px';
      topRow.style.flexWrap = 'wrap';

      const info = document.createElement('div');
      info.className = 'account-row-info';

      const avatarBox = document.createElement('span');
      avatarBox.className = 'avatar-preview-lg';
      avatarBox.style.backgroundColor = user.color;
      avatarBox.style.color = getAvatarInk(user.color);
      if (user.avatarUrl) {
        const img = document.createElement('img');
        img.src = user.avatarUrl;
        img.alt = `Foto de ${user.name}`;
        img.width = 52;
        img.height = 52;
        avatarBox.appendChild(img);
      } else {
        avatarBox.textContent = user.initials || user.name.slice(0, 2).toUpperCase();
      }

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.name = `accountName_${user.id}`;
      nameInput.autocomplete = 'off';
      nameInput.value = user.name;
      nameInput.setAttribute('aria-label', `Nombre de ${user.name}`);
      nameInput.style.border = '1px solid var(--border)';
      nameInput.style.borderRadius = '6px';
      nameInput.style.padding = '6px 9px';
      nameInput.style.width = '145px';

      nameInput.addEventListener('change', async () => {
        const clean = nameInput.value.trim();
        if (!clean) return;
        user.name = clean;
        user.initials = clean.slice(0, 2).toUpperCase();
        await persistLocalState();
        renderAll();
        showToast('Nombre de cuenta actualizado.');
      });

      info.append(avatarBox, nameInput);

      const useBtn = document.createElement('button');
      useBtn.type = 'button';
      useBtn.className = user.id === app.state.activeUserId ? 'btn-primary' : 'btn-secondary';
      useBtn.textContent = user.id === app.state.activeUserId ? 'Cuenta activa' : 'Usar cuenta';
      useBtn.addEventListener('click', async () => {
        app.state.activeUserId = user.id;
        await persistLocalState();
        renderAll();
        renderAccountsModal();
        showToast(`Cuenta cambiada a ${user.name}.`);
      });

      topRow.append(info, useBtn);

      // Avatar upload controls
      const avatarActions = document.createElement('div');
      avatarActions.className = 'avatar-upload-row';

      const uploadLbl = document.createElement('label');
      uploadLbl.className = 'btn-secondary-sm';
      uploadLbl.textContent = user.avatarUrl ? 'Cambiar foto de perfil' : 'Subir foto de perfil';
      uploadLbl.style.cursor = 'pointer';

      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = 'image/*';
      fileInput.className = 'sr-only';
      fileInput.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          user.avatarUrl = await compressAvatarFile(file);
          await persistLocalState();
          renderAll();
          renderAccountsModal();
          showToast(`Foto de perfil de ${user.name} actualizada.`);
        } catch (err) {
          showToast(err.message || 'No se pudo cargar la foto.', true);
        } finally {
          fileInput.value = '';
        }
      });
      uploadLbl.appendChild(fileInput);
      avatarActions.appendChild(uploadLbl);

      if (user.avatarUrl) {
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn-danger-ghost-sm';
        removeBtn.textContent = 'Quitar foto';
        removeBtn.addEventListener('click', async () => {
          user.avatarUrl = '';
          await persistLocalState();
          renderAll();
          renderAccountsModal();
          showToast('Foto de perfil quitada.');
        });
        avatarActions.appendChild(removeBtn);
      }

      // Pin style picker
      const pinPicker = buildPinPicker({
        currentStyle: user.pinStyle || 'cubiertos',
        color: user.color,
        avatarUrl: user.avatarUrl,
        onSelect: async (nextStyle) => {
          if (nextStyle === 'avatar' && !user.avatarUrl) {
            showToast('Sube una foto de perfil para mostrarla dentro del pin.');
          }
          user.pinStyle = nextStyle;
          await persistLocalState();
          renderAll();
          showToast(`Pin de ${user.name} actualizado.`);
        },
      });

      card.append(topRow, avatarActions, pinPicker);
      listBox.appendChild(card);
    }
    root.appendChild(listBox);

    // Add new local account
    let pickedColor = ACCOUNT_COLORS[2].hex;
    let pickedPin = 'cubiertos';
    const addBox = document.createElement('form');
    addBox.className = 'surface-box';
    const addH3 = document.createElement('h3');
    addH3.textContent = 'Agregar otra cuenta al grupo';

    const field = document.createElement('div');
    field.className = 'field';
    const lbl = document.createElement('label');
    lbl.htmlFor = 'new-local-account-name';
    lbl.textContent = 'Nombre';
    const input = document.createElement('input');
    input.id = 'new-local-account-name';
    input.name = 'newAccountName';
    input.type = 'text';
    input.required = true;
    input.autocomplete = 'off';
    input.placeholder = 'Ej. Sofía, Lucas…';
    field.append(lbl, input);

    const colorRow = document.createElement('div');
    colorRow.className = 'color-row';
    ACCOUNT_COLORS.forEach((c) => {
      const cBtn = document.createElement('button');
      cBtn.type = 'button';
      cBtn.className = `color-option${c.hex === pickedColor ? ' is-selected' : ''}`;
      cBtn.style.backgroundColor = c.hex;
      cBtn.setAttribute('aria-label', c.label);
      cBtn.addEventListener('click', () => {
        pickedColor = c.hex;
        colorRow.querySelectorAll('.color-option').forEach((b) => b.classList.remove('is-selected'));
        cBtn.classList.add('is-selected');
      });
      colorRow.appendChild(cBtn);
    });

    const newPinPicker = buildPinPicker({
      currentStyle: pickedPin,
      color: pickedColor,
      avatarUrl: '',
      onSelect: (nextStyle) => {
        pickedPin = nextStyle;
      },
    });

    const addSubmit = document.createElement('button');
    addSubmit.type = 'submit';
    addSubmit.className = 'btn-secondary';
    addSubmit.textContent = 'Crear perfil local';

    addBox.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      const newUser = {
        id: localDB.generateId('usr'),
        name,
        email: '',
        color: pickedColor,
        pinStyle: pickedPin,
        avatarUrl: '',
        initials: name.slice(0, 2).toUpperCase(),
      };
      app.state.users.push(newUser);
      const group = getActiveGroup();
      if (group && !group.memberIds.includes(newUser.id)) {
        group.memberIds.push(newUser.id);
      }
      await persistLocalState();
      renderAll();
      renderAccountsModal();
      showToast(`Perfil de ${name} creado.`);
    });

    addBox.append(addH3, field, colorRow, newPinPicker, addSubmit);
    root.appendChild(addBox);
  } else {
    // Cloud profile edit + avatar upload + pin style + sign out
    const box = document.createElement('form');
    box.className = 'surface-box';
    const h3 = document.createElement('h3');
    h3.textContent = 'Tu cuenta en la nube';

    const emailP = document.createElement('p');
    emailP.className = 'muted-note';
    emailP.textContent = app.cloudSession?.user?.email || '';

    // Avatar preview + upload to Supabase Storage
    const avatarRow = document.createElement('div');
    avatarRow.className = 'avatar-upload-row';

    const avatarPrev = document.createElement('span');
    avatarPrev.className = 'avatar-preview-lg';
    avatarPrev.style.backgroundColor = activeUser?.color || '#E05A47';
    avatarPrev.style.color = getAvatarInk(activeUser?.color);
    if (activeUser?.avatarUrl) {
      const img = document.createElement('img');
      img.src = activeUser.avatarUrl;
      img.alt = `Foto de ${activeUser.name}`;
      img.width = 52;
      img.height = 52;
      img.referrerPolicy = 'no-referrer';
      avatarPrev.appendChild(img);
    } else {
      avatarPrev.textContent = activeUser?.initials || 'YO';
    }

    const uploadLbl = document.createElement('label');
    uploadLbl.className = 'btn-secondary-sm';
    uploadLbl.textContent = activeUser?.avatarUrl ? 'Cambiar foto de perfil' : 'Subir foto de perfil';
    uploadLbl.style.cursor = 'pointer';

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.className = 'sr-only';
    fileInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      showToast('Subiendo foto de perfil…');
      try {
        const dataUrl = await compressAvatarFile(file);
        const publicUrl = await cloudDB.uploadAvatar({ userId: activeUser.id, dataUrl });
        activeUser.avatarUrl = publicUrl;
        renderAll();
        renderAccountsModal();
        showToast('Foto de perfil actualizada en la nube.');
      } catch (err) {
        showToast(err.message || 'No se pudo subir la foto de perfil.', true);
      } finally {
        fileInput.value = '';
      }
    });
    uploadLbl.appendChild(fileInput);
    avatarRow.append(avatarPrev, uploadLbl);

    if (activeUser?.avatarUrl) {
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'btn-danger-ghost-sm';
      rmBtn.textContent = 'Quitar foto';
      rmBtn.addEventListener('click', async () => {
        try {
          await cloudDB.updateProfile({ userId: activeUser.id, avatarUrl: '' });
          activeUser.avatarUrl = '';
          renderAll();
          renderAccountsModal();
          showToast('Foto de perfil quitada.');
        } catch (err) {
          showToast(err.message || 'No se pudo quitar la foto.', true);
        }
      });
      avatarRow.appendChild(rmBtn);
    }

    const field = document.createElement('div');
    field.className = 'field';
    const lbl = document.createElement('label');
    lbl.htmlFor = 'cloud-profile-name';
    lbl.textContent = 'Nombre visible en el grupo';
    const input = document.createElement('input');
    input.id = 'cloud-profile-name';
    input.name = 'cloudProfileName';
    input.autocomplete = 'name';
    input.type = 'text';
    input.value = activeUser?.name || '';
    field.append(lbl, input);

    let chosenColor = activeUser?.color || '#E05A47';
    let chosenPinStyle = activeUser?.pinStyle || 'cubiertos';

    const colorRow = document.createElement('div');
    colorRow.className = 'color-row';
    ACCOUNT_COLORS.forEach((c) => {
      const cBtn = document.createElement('button');
      cBtn.type = 'button';
      cBtn.className = `color-option${c.hex === chosenColor ? ' is-selected' : ''}`;
      cBtn.style.backgroundColor = c.hex;
      cBtn.setAttribute('aria-label', c.label);
      cBtn.addEventListener('click', () => {
        chosenColor = c.hex;
        colorRow.querySelectorAll('.color-option').forEach((b) => b.classList.remove('is-selected'));
        cBtn.classList.add('is-selected');
      });
      colorRow.appendChild(cBtn);
    });

    const cloudPinPicker = buildPinPicker({
      currentStyle: chosenPinStyle,
      color: chosenColor,
      avatarUrl: activeUser?.avatarUrl || '',
      onSelect: (nextStyle) => {
        chosenPinStyle = nextStyle;
        if (nextStyle === 'avatar' && !activeUser?.avatarUrl) {
          showToast('Sube una foto de perfil arriba para mostrarla dentro del pin.');
        }
      },
    });

    const saveBtn = document.createElement('button');
    saveBtn.type = 'submit';
    saveBtn.className = 'btn-primary';
    saveBtn.textContent = 'Guardar perfil y pin';

    box.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      saveBtn.disabled = true;
      saveBtn.textContent = 'Guardando…';
      try {
        await cloudDB.updateProfile({
          userId: activeUser.id,
          name,
          color: chosenColor,
          pinStyle: chosenPinStyle,
        });
        activeUser.name = name;
        activeUser.color = chosenColor;
        activeUser.pinStyle = chosenPinStyle;
        activeUser.initials = name.slice(0, 2).toUpperCase();
        renderAll();
        showToast('Perfil y diseño de pin actualizados.');
      } catch (err) {
        showToast(err.message || 'No se pudo actualizar el perfil.', true);
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Guardar perfil y pin';
      }
    });

    const signOutBtn = document.createElement('button');
    signOutBtn.type = 'button';
    signOutBtn.className = 'btn-danger-ghost-sm';
    signOutBtn.textContent = 'Cerrar sesión y volver a modo local';
    signOutBtn.addEventListener('click', async () => {
      await cloudDB.signOut();
      app.cloudSession = null;
      await loadLocalWorkspace();
      closeDialog('modal-accounts');
      showToast('Sesión cerrada. Volviste al modo local.');
    });

    box.append(h3, emailP, avatarRow, field, colorRow, cloudPinPicker, saveBtn, signOutBtn);
    root.appendChild(box);
  }
}

// Modal: Groups & Invite Code
function renderGroupsModal() {
  const root = document.getElementById('groups-modal-content');
  root.innerHTML = '';

  const activeGroup = getActiveGroup();

  if (activeGroup) {
    const inviteBox = document.createElement('div');
    inviteBox.className = 'surface-box';
    const h3 = document.createElement('h3');
    h3.textContent = `Código de invitación de “${activeGroup.name}”`;
    const desc = document.createElement('p');
    desc.className = 'muted-note';
    desc.textContent =
      app.mode === 'cloud'
        ? 'Comparte este código con tu novia para que, al entrar con su cuenta, se una a este mismo mapa compartido.'
        : 'Cuando conectes la sincronización en la nube, podrás compartir un código similar para unir cuentas desde distintos teléfonos.';

    const codeRow = document.createElement('div');
    codeRow.className = 'invite-code-box';
    const codeSpan = document.createElement('span');
    codeSpan.className = 'invite-code-value';
    codeSpan.setAttribute('translate', 'no');
    codeSpan.textContent = activeGroup.inviteCode;

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn-secondary';
    copyBtn.textContent = 'Copiar código';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(activeGroup.inviteCode);
        showToast('Código copiado.');
      } catch {
        showToast(`Código: ${activeGroup.inviteCode}`);
      }
    });

    codeRow.append(codeSpan, copyBtn);
    inviteBox.append(h3, desc, codeRow);
    root.appendChild(inviteBox);
  }

  // Create new group
  const createForm = document.createElement('form');
  createForm.className = 'surface-box';
  const createH3 = document.createElement('h3');
  createH3.textContent = 'Crear un grupo nuevo';

  const field = document.createElement('div');
  field.className = 'field';
  const lbl = document.createElement('label');
  lbl.htmlFor = 'new-group-name';
  lbl.textContent = 'Nombre del grupo';
  const input = document.createElement('input');
  input.id = 'new-group-name';
  input.name = 'newGroupName';
  input.type = 'text';
  input.required = true;
  input.autocomplete = 'off';
  input.placeholder = 'Ej. Viaje a Mendoza, Salidas con amigos…';
  field.append(lbl, input);

  const createBtn = document.createElement('button');
  createBtn.type = 'submit';
  createBtn.className = 'btn-primary';
  createBtn.textContent = 'Crear grupo';

  createForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    try {
      if (app.mode === 'cloud') {
        const created = await cloudDB.createGroup(name, app.cloudSession.user.id);
        await refreshCloudWorkspace(created.id);
      } else {
        const newGroup = {
          id: localDB.generateId('grp'),
          name,
          inviteCode: localDB.generateInviteCode(),
          memberIds: app.state.users.map((u) => u.id),
          createdAt: new Date().toISOString(),
        };
        app.state.groups.push(newGroup);
        app.state.activeGroupId = newGroup.id;
        app.ui.selectedPlaceId = null;
        await persistLocalState();
        renderAll();
      }
      renderGroupsModal();
      showToast(`Grupo “${name}” creado.`);
    } catch (err) {
      showToast(err.message || 'No se pudo crear el grupo.', true);
    }
  });

  createForm.append(createH3, field, createBtn);
  root.appendChild(createForm);

  // Join group by code (Cloud mode)
  if (app.mode === 'cloud') {
    const joinForm = document.createElement('form');
    joinForm.className = 'surface-box';
    const joinH3 = document.createElement('h3');
    joinH3.textContent = 'Unirse a un grupo con código';

    const jField = document.createElement('div');
    jField.className = 'field';
    const jLbl = document.createElement('label');
    jLbl.htmlFor = 'join-group-code';
    jLbl.textContent = 'Código de invitación';
    const jInput = document.createElement('input');
    jInput.id = 'join-group-code';
    jInput.name = 'joinGroupCode';
    jInput.type = 'text';
    jInput.required = true;
    jInput.spellcheck = false;
    jInput.autocomplete = 'off';
    jInput.placeholder = 'Ej. MESA-4821…';
    jField.append(jLbl, jInput);

    const joinBtn = document.createElement('button');
    joinBtn.type = 'submit';
    joinBtn.className = 'btn-secondary';
    joinBtn.textContent = 'Unirse al grupo';

    joinForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = jInput.value.trim();
      if (!code) return;
      try {
        const joinedGroupId = await cloudDB.joinGroupByCode(code);
        await refreshCloudWorkspace(joinedGroupId);
        const actor = getActiveUser();
        await emitGroupActivity({
          kind: 'member_joined',
          title: `${actor?.name || 'Nuevo integrante'} se unió al grupo`,
          body: 'Ya comparten el mapa, lugares y fotos.',
        });
        renderGroupsModal();
        showToast('Te uniste al grupo compartido.');
      } catch (err) {
        showToast(err.message || 'No encontramos un grupo con ese código.', true);
      }
    });

    joinForm.append(joinH3, jField, joinBtn);
    root.appendChild(joinForm);
  }
}

// Modal: Dedicated Auth (Google + Username/Password)
function renderAuthModal(initialTab = 'login') {
  const root = document.getElementById('auth-modal-content');
  root.innerHTML = '';

  const savedCfg = getSavedCloudConfig();
  let activeTab = initialTab;
  let pickedColor = ACCOUNT_COLORS[0].hex;

  const intro = document.createElement('p');
  intro.className = 'muted-note';
  intro.textContent =
    'Sincroniza tus lugares, recomendaciones y fotos en cualquier dispositivo.';
  root.appendChild(intro);

  if (!savedCfg) {
    const notice = document.createElement('div');
    notice.className = 'auth-notice';
    const noticeText = document.createElement('span');
    noticeText.textContent = 'Conecta Supabase para activar cuentas en la nube.';
    const setupBtn = document.createElement('button');
    setupBtn.type = 'button';
    setupBtn.className = 'btn-secondary-sm';
    setupBtn.textContent = 'Configurar';
    setupBtn.addEventListener('click', () => {
      closeDialog('modal-auth');
      renderCloudModal();
      openDialog('modal-cloud');
    });
    notice.append(noticeText, setupBtn);
    root.appendChild(notice);
  }

  // Google button
  const googleBtn = document.createElement('button');
  googleBtn.type = 'button';
  googleBtn.className = 'btn-google';
  googleBtn.innerHTML = `
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"/>
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3c-1.08.72-2.45 1.15-4.05 1.15-3.12 0-5.77-2.11-6.72-4.96H1.29v3.1A12 12 0 0 0 12 24Z"/>
      <path fill="#FBBC05" d="M5.28 14.28A7.22 7.22 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.99-3.1Z"/>
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.1c.95-2.85 3.6-4.97 6.72-4.97Z"/>
    </svg>
    <span>Continuar con Google</span>
  `;
  googleBtn.addEventListener('click', async () => {
    if (!getSavedCloudConfig()) {
      showToast('Primero configura Supabase para activar el acceso con Google.', true);
      return;
    }
    googleBtn.disabled = true;
    try {
      await cloudDB.signInWithGoogle();
    } catch (err) {
      const msg = String(err?.message || '');
      if (msg.toLowerCase().includes('provider is not enabled')) {
        showToast('Falta activar Google en Supabase (Authentication → Providers → Google).', true);
      } else {
        showToast(msg || 'No se pudo iniciar con Google.', true);
      }
      googleBtn.disabled = false;
    }
  });
  root.appendChild(googleBtn);

  const divider = document.createElement('div');
  divider.className = 'auth-divider';
  divider.textContent = 'o con tu usuario y contraseña';
  root.appendChild(divider);

  // Mode tabs: Login vs Register
  const tabs = document.createElement('div');
  tabs.className = 'auth-tabs';
  tabs.setAttribute('role', 'tablist');

  const tabLogin = document.createElement('button');
  tabLogin.type = 'button';
  tabLogin.className = `tab-btn${activeTab === 'login' ? ' is-active' : ''}`;
  tabLogin.textContent = 'Iniciar sesión';

  const tabRegister = document.createElement('button');
  tabRegister.type = 'button';
  tabRegister.className = `tab-btn${activeTab === 'register' ? ' is-active' : ''}`;
  tabRegister.textContent = 'Crear cuenta';

  tabs.append(tabLogin, tabRegister);
  root.appendChild(tabs);

  // Form
  const form = document.createElement('form');
  form.className = 'stack-md';
  form.noValidate = true;

  const displayField = document.createElement('div');
  displayField.className = 'field';
  displayField.hidden = activeTab !== 'register';
  const displayLbl = document.createElement('label');
  displayLbl.htmlFor = 'modal-auth-displayname';
  displayLbl.textContent = 'Tu nombre visible';
  const displayInput = document.createElement('input');
  displayInput.id = 'modal-auth-displayname';
  displayInput.name = 'displayName';
  displayInput.type = 'text';
  displayInput.autocomplete = 'name';
  displayInput.placeholder = 'Ej. Mateo o Sofía…';
  displayField.append(displayLbl, displayInput);

  const idField = document.createElement('div');
  idField.className = 'field';
  const idLbl = document.createElement('label');
  idLbl.htmlFor = 'modal-auth-identifier';
  idLbl.textContent = 'Usuario o correo electrónico';
  const idInput = document.createElement('input');
  idInput.id = 'modal-auth-identifier';
  idInput.name = 'username';
  idInput.type = 'text';
  idInput.required = true;
  idInput.spellcheck = false;
  idInput.autocomplete = 'username';
  idInput.placeholder = 'Ej. mateo o mateo@gmail.com…';
  idField.append(idLbl, idInput);

  const passField = document.createElement('div');
  passField.className = 'field';
  const passLbl = document.createElement('label');
  passLbl.htmlFor = 'modal-auth-password';
  passLbl.textContent = 'Contraseña';
  const passInput = document.createElement('input');
  passInput.id = 'modal-auth-password';
  passInput.name = 'password';
  passInput.type = 'password';
  passInput.required = true;
  passInput.autocomplete = activeTab === 'register' ? 'new-password' : 'current-password';
  passInput.placeholder = 'Mínimo 6 caracteres…';
  passField.append(passLbl, passInput);

  const colorField = document.createElement('div');
  colorField.className = 'field';
  colorField.hidden = activeTab !== 'register';
  const colorLbl = document.createElement('label');
  colorLbl.textContent = 'Tu color en el mapa';
  const colorRow = document.createElement('div');
  colorRow.className = 'color-row';
  ACCOUNT_COLORS.forEach((c) => {
    const cBtn = document.createElement('button');
    cBtn.type = 'button';
    cBtn.className = `color-option${c.hex === pickedColor ? ' is-selected' : ''}`;
    cBtn.style.backgroundColor = c.hex;
    cBtn.setAttribute('aria-label', c.label);
    cBtn.addEventListener('click', () => {
      pickedColor = c.hex;
      colorRow.querySelectorAll('.color-option').forEach((b) => b.classList.remove('is-selected'));
      cBtn.classList.add('is-selected');
    });
    colorRow.appendChild(cBtn);
  });
  colorField.append(colorLbl, colorRow);

  const formError = document.createElement('p');
  formError.className = 'field-error';
  formError.hidden = true;

  const submitBtn = document.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.className = 'btn-primary';
  submitBtn.textContent = activeTab === 'register' ? 'Crear mi cuenta' : 'Entrar';

  const switchTab = (next) => {
    activeTab = next;
    tabLogin.classList.toggle('is-active', activeTab === 'login');
    tabRegister.classList.toggle('is-active', activeTab === 'register');
    displayField.hidden = activeTab !== 'register';
    colorField.hidden = activeTab !== 'register';
    passInput.autocomplete = activeTab === 'register' ? 'new-password' : 'current-password';
    submitBtn.textContent = activeTab === 'register' ? 'Crear mi cuenta' : 'Entrar';
    formError.hidden = true;
  };

  tabLogin.addEventListener('click', () => switchTab('login'));
  tabRegister.addEventListener('click', () => switchTab('register'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError.hidden = true;

    const identifier = idInput.value.trim();
    const password = passInput.value;
    if (!identifier) {
      formError.textContent = 'Ingresa tu usuario o correo electrónico.';
      formError.hidden = false;
      idInput.focus();
      return;
    }
    if (password.length < 6) {
      formError.textContent = 'La contraseña debe tener al menos 6 caracteres.';
      formError.hidden = false;
      passInput.focus();
      return;
    }
    if (!getSavedCloudConfig()) {
      formError.textContent = 'Primero conecta Supabase para guardar cuentas en la nube.';
      formError.hidden = false;
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = activeTab === 'register' ? 'Creando cuenta…' : 'Entrando…';

    try {
      if (activeTab === 'register') {
        const res = await cloudDB.signUp({
          identifier,
          password,
          displayName: displayInput.value.trim(),
          color: pickedColor,
        });
        if (res.session) {
          app.cloudSession = res.session;
          await refreshCloudWorkspace();
          closeDialog('modal-auth');
          showToast('Cuenta creada y conectada.');
        } else if (res.isSynthetic) {
          formError.textContent =
            'Desactiva “Confirm email” en Supabase Auth > Providers > Email para entrar con usuario sin confirmar correo.';
          formError.hidden = false;
        } else {
          showToast('Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesión.');
          switchTab('login');
        }
      } else {
        const res = await cloudDB.signIn({ identifier, password });
        app.cloudSession = res.session;
        await refreshCloudWorkspace();
        closeDialog('modal-auth');
        showToast('Sesión iniciada.');
      }
    } catch (err) {
      formError.textContent = err.message || 'No se pudo completar el acceso.';
      formError.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = activeTab === 'register' ? 'Crear mi cuenta' : 'Entrar';
    }
  });

  form.append(displayField, idField, passField, colorField, formError, submitBtn);
  root.appendChild(form);

  const footerLinks = document.createElement('div');
  footerLinks.className = 'auth-footer-links';

  const localBtn = document.createElement('button');
  localBtn.type = 'button';
  localBtn.className = 'btn-ghost-sm';
  localBtn.textContent = 'Seguir en modo local sin cuenta';
  localBtn.addEventListener('click', () => closeDialog('modal-auth'));

  const cfgBtn = document.createElement('button');
  cfgBtn.type = 'button';
  cfgBtn.className = 'btn-ghost-sm';
  cfgBtn.textContent = 'Configurar Supabase';
  cfgBtn.addEventListener('click', () => {
    closeDialog('modal-auth');
    renderCloudModal();
    openDialog('modal-cloud');
  });

  footerLinks.append(localBtn, cfgBtn);
  root.appendChild(footerLinks);
}

// Modal: Cloud Sync (Supabase) + Local Backup
function renderCloudModal() {
  const root = document.getElementById('cloud-modal-content');
  root.innerHTML = '';

  // Section 1: Local Backup
  const backupBox = document.createElement('div');
  backupBox.className = 'surface-box';
  const bH3 = document.createElement('h3');
  bH3.textContent = 'Respaldo local (sin cuenta)';
  const bDesc = document.createElement('p');
  bDesc.className = 'muted-note';
  bDesc.textContent =
    'Exporta todos tus lugares, recomendaciones y fotos en un único archivo JSON o importa un respaldo en otro navegador.';

  const bActions = document.createElement('div');
  bActions.className = 'detail-actions-row';

  const exportBtn = document.createElement('button');
  exportBtn.type = 'button';
  exportBtn.className = 'btn-secondary';
  exportBtn.textContent = 'Exportar respaldo';
  exportBtn.addEventListener('click', async () => {
    const data = await localDB.exportBackup();
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `citas-gastronomicas-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Respaldo descargado.');
  });

  const importLabel = document.createElement('label');
  importLabel.className = 'btn-secondary';
  importLabel.textContent = 'Importar respaldo';
  const importInput = document.createElement('input');
  importInput.type = 'file';
  importInput.accept = 'application/json';
  importInput.className = 'sr-only';
  importInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const imported = await localDB.importBackup(parsed);
      app.mode = 'local';
      app.state = imported.state;
      app.photosById = new Map(imported.photos.map((ph) => [ph.id, ph]));
      app.ui.selectedPlaceId = null;
      renderAll();
      showToast('Respaldo importado.');
      closeDialog('modal-cloud');
    } catch (err) {
      showToast(err.message || 'No se pudo importar el archivo.', true);
    } finally {
      importInput.value = '';
    }
  });
  importLabel.appendChild(importInput);

  bActions.append(exportBtn, importLabel);
  backupBox.append(bH3, bDesc, bActions);
  root.appendChild(backupBox);

  // Section 2: Supabase Cloud Config & Auth
  const savedCfg = getSavedCloudConfig();
  const cloudBox = document.createElement('div');
  cloudBox.className = 'surface-box';
  const cH3 = document.createElement('h3');
  cH3.textContent = 'Sincronización en la nube para dos dispositivos (Supabase)';

  const cDesc = document.createElement('p');
  cDesc.className = 'muted-note';
  cDesc.textContent =
    'Para usar cuentas reales desde tu PC y el celular de tu novia, crea un proyecto gratuito en Supabase, ejecuta el archivo supabase/schema.sql y pega aquí tu URL y clave anon.';

  const cfgForm = document.createElement('form');
  cfgForm.className = 'stack-md';

  const urlField = document.createElement('div');
  urlField.className = 'field';
  const urlLbl = document.createElement('label');
  urlLbl.htmlFor = 'supabase-url';
  urlLbl.textContent = 'Project URL de Supabase';
  const urlInput = document.createElement('input');
  urlInput.id = 'supabase-url';
  urlInput.name = 'supabaseUrl';
  urlInput.type = 'url';
  urlInput.spellcheck = false;
  urlInput.autocomplete = 'off';
  urlInput.value = savedCfg?.url || '';
  urlInput.placeholder = 'https://tu-proyecto.supabase.co…';
  urlField.append(urlLbl, urlInput);

  const keyField = document.createElement('div');
  keyField.className = 'field';
  const keyLbl = document.createElement('label');
  keyLbl.htmlFor = 'supabase-key';
  keyLbl.textContent = 'Clave pública (anon key)';
  const keyInput = document.createElement('input');
  keyInput.id = 'supabase-key';
  keyInput.name = 'supabaseAnonKey';
  keyInput.type = 'text';
  keyInput.spellcheck = false;
  keyInput.autocomplete = 'off';
  keyInput.value = savedCfg?.anonKey || '';
  keyInput.placeholder = 'eyJhbGciOiJIUzI1NiIs…';
  keyField.append(keyLbl, keyInput);

  const cfgActions = document.createElement('div');
  cfgActions.className = 'detail-actions-row';

  const saveCfgBtn = document.createElement('button');
  saveCfgBtn.type = 'submit';
  saveCfgBtn.className = 'btn-primary';
  saveCfgBtn.textContent = 'Guardar conexión';
  cfgActions.appendChild(saveCfgBtn);

  if (savedCfg) {
    const disconnectBtn = document.createElement('button');
    disconnectBtn.type = 'button';
    disconnectBtn.className = 'btn-danger-ghost-sm';
    disconnectBtn.textContent = 'Desconectar nube';
    disconnectBtn.addEventListener('click', async () => {
      await cloudDB.signOut().catch(() => {});
      clearCloudConfig();
      app.cloudSession = null;
      await loadLocalWorkspace();
      renderCloudModal();
      showToast('Conexión en la nube quitada. Sigues en modo local.');
    });
    cfgActions.appendChild(disconnectBtn);
  }

  cfgForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const url = urlInput.value.trim();
    const key = keyInput.value.trim();
    if (!url || !key) {
      showToast('Completa la URL y la clave pública de Supabase.', true);
      return;
    }
    saveCloudConfig(url, key);
    renderCloudModal();
    showToast('Conexión guardada. Ahora inicia sesión o crea una cuenta.');
  });

  cfgForm.append(urlField, keyField, cfgActions);
  cloudBox.append(cH3, cDesc, cfgForm);
  root.appendChild(cloudBox);

  // Auth button if configured & not signed in
  if (savedCfg && !app.cloudSession) {
    const authBox = document.createElement('div');
    authBox.className = 'surface-box';
    const aH3 = document.createElement('h3');
    aH3.textContent = 'Acceder con tu cuenta';
    const aP = document.createElement('p');
    aP.className = 'muted-note';
    aP.textContent =
      'Conexión con Supabase lista. Entra con Google o crea tu usuario y contraseña.';
    const openAuthBtn = document.createElement('button');
    openAuthBtn.type = 'button';
    openAuthBtn.className = 'btn-primary';
    openAuthBtn.textContent = 'Abrir inicio de sesión (Google o usuario)';
    openAuthBtn.addEventListener('click', () => {
      closeDialog('modal-cloud');
      renderAuthModal('login');
      openDialog('modal-auth');
    });
    authBox.append(aH3, aP, openAuthBtn);
    root.appendChild(authBox);
  } else if (app.mode === 'cloud' && app.cloudSession) {
    const syncBox = document.createElement('div');
    syncBox.className = 'surface-box';
    const sH3 = document.createElement('h3');
    sH3.textContent = 'Sesión conectada';
    const sP = document.createElement('p');
    sP.className = 'muted-note';
    sP.textContent = `Conectado como ${app.cloudSession.user.email}. Tus cambios y fotos se guardan en Supabase.`;

    const sActions = document.createElement('div');
    sActions.className = 'detail-actions-row';

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'btn-secondary';
    refreshBtn.textContent = 'Sincronizar ahora';
    refreshBtn.addEventListener('click', async () => {
      await refreshCloudWorkspace(app.state.activeGroupId);
      showToast('Datos actualizados desde la nube.');
    });

    const migrateBtn = document.createElement('button');
    migrateBtn.type = 'button';
    migrateBtn.className = 'btn-secondary';
    migrateBtn.textContent = 'Subir lugares locales a este grupo';
    migrateBtn.addEventListener('click', async () => {
      await migrateLocalPlacesToCloud();
    });

    sActions.append(refreshBtn, migrateBtn);
    syncBox.append(sH3, sP, sActions);
    root.appendChild(syncBox);
  }
}

async function migrateLocalPlacesToCloud() {
  try {
    const localState = await localDB.loadState();
    const localPhotos = await localDB.getAllPhotos();
    const localPhotoMap = new Map(localPhotos.map((ph) => [ph.id, ph]));
    const activeGroup = getActiveGroup();
    const userId = app.cloudSession.user.id;
    let count = 0;

    showToast('Subiendo lugares locales a la nube…');
    for (const lp of localState.places || []) {
      const inserted = await cloudDB.upsertPlace({
        ...lp,
        id: undefined,
        groupId: activeGroup.id,
        recommendedBy: userId,
        createdBy: userId,
      });

      for (const rev of lp.reviews || []) {
        await cloudDB.upsertNote({
          placeId: inserted.id,
          userId,
          rating: rev.rating,
          dish: rev.dish,
          note: rev.note,
        });
      }

      for (const phId of lp.photoIds || []) {
        const ph = localPhotoMap.get(phId);
        if (ph) {
          await cloudDB.uploadPhoto({
            groupId: activeGroup.id,
            placeId: inserted.id,
            userId,
            caption: ph.caption,
            dataUrl: ph.dataUrl,
            width: ph.width,
            height: ph.height,
          });
        }
      }
      count += 1;
    }

    await refreshCloudWorkspace(activeGroup.id);
    showToast(`${count} lugares locales subidos al grupo en la nube.`);
  } catch (err) {
    showToast(err.message || 'No se pudieron migrar los lugares locales.', true);
  }
}

async function loadLocalWorkspace() {
  app.mode = 'local';
  const [state, photos] = await Promise.all([
    localDB.loadState(),
    localDB.getAllPhotos(),
  ]);
  let migrated = false;
  for (const u of state.users || []) {
    if (u.id === 'usr_principal' && u.color === '#2F5D46') {
      u.color = '#E05A47';
      migrated = true;
    } else if (u.id === 'usr_pareja' && u.color === '#8C2F4C') {
      u.color = '#F4A261';
      migrated = true;
    }
    if (!u.pinStyle) {
      u.pinStyle = u.id === 'usr_pareja' ? 'logo' : 'cubiertos';
      migrated = true;
    }
    if (u.avatarUrl === undefined) {
      u.avatarUrl = '';
      migrated = true;
    }
  }
  if (migrated) {
    await localDB.saveState(state);
  }
  app.state = state;
  app.state.notifications = app.state.notifications || [];
  app.photosById = new Map(photos.map((p) => [p.id, p]));
  await syncRealtimeSubscription();
  renderAll();
  app.map.fitAllPlaces(getGroupPlaces());
}

async function refreshCloudWorkspace(preferredGroupId = null) {
  const { state, photos } = await cloudDB.fetchWorkspace(app.cloudSession.user);
  app.mode = 'cloud';
  app.state = state;
  if (preferredGroupId && state.groups.some((g) => g.id === preferredGroupId)) {
    app.state.activeGroupId = preferredGroupId;
  }
  app.photosById = new Map(photos.map((p) => [p.id, p]));
  await syncRealtimeSubscription();
  renderAll();
  app.map.fitAllPlaces(getGroupPlaces());
}

// Modal: Notifications & Web Push (Samsung + iPhone)
async function subscribeCurrentDeviceToPush() {
  if (!('Notification' in window)) {
    throw new Error('Este navegador no soporta notificaciones del sistema.');
  }

  if (isIosDevice() && !isStandaloneApp()) {
    throw new Error(
      'En iPhone primero instala la app en tu pantalla de inicio (Compartir en Safari → Agregar a inicio) y ábrela desde ahí para activar notificaciones.'
    );
  }

  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    throw new Error('Debes permitir las notificaciones en el aviso del navegador.');
  }

  if (app.swRegistration && 'pushManager' in app.swRegistration && APP_CONFIG.VAPID_PUBLIC_KEY) {
    let sub = await app.swRegistration.pushManager.getSubscription();
    if (!sub) {
      sub = await app.swRegistration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(APP_CONFIG.VAPID_PUBLIC_KEY),
      });
    }
    if (app.mode === 'cloud' && app.cloudSession?.user && sub) {
      await cloudDB.savePushSubscription({
        userId: app.cloudSession.user.id,
        subscriptionJson: sub.toJSON(),
        deviceLabel: detectDeviceLabel(),
      });
    }
  }
}

async function renderNotificationsModal() {
  const root = document.getElementById('notifications-modal-content');
  root.innerHTML = '';

  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  let hasPushSub = false;
  if (app.swRegistration && 'pushManager' in app.swRegistration) {
    try {
      const existing = await app.swRegistration.pushManager.getSubscription();
      hasPushSub = Boolean(existing);
    } catch {
      hasPushSub = false;
    }
  }

  // Push / Device alerts card
  const settingsBox = document.createElement('div');
  settingsBox.className = 'surface-box';

  const sH3 = document.createElement('h3');
  sH3.textContent = 'Avisos en tu celular';

  const sDesc = document.createElement('p');
  sDesc.className = 'muted-note';
  if (isIosDevice() && !isStandaloneApp()) {
    sDesc.textContent =
      'En iPhone, Apple pide agregar la app a la pantalla de inicio desde Safari antes de activar las notificaciones.';
  } else if (perm === 'granted') {
    sDesc.textContent =
      app.mode === 'cloud'
        ? `Notificaciones activas en este dispositivo (${detectDeviceLabel()}). Recibirás un aviso cuando tu pareja agregue lugares, reseñas o fotos.`
        : 'Notificaciones locales activas. Inicia sesión en la nube para recibir avisos desde el celular de tu pareja.';
  } else if (perm === 'denied') {
    sDesc.textContent =
      'Las notificaciones están bloqueadas en los permisos del navegador. Habilítalas desde el candado o ajustes del sitio.';
  } else {
    sDesc.textContent =
      'Activa los avisos para enterarte al instante cuando tu pareja marque un lugar para ir a cenar o suba fotos.';
  }

  const actionsRow = document.createElement('div');
  actionsRow.className = 'detail-actions-row';

  if (isIosDevice() && !isStandaloneApp()) {
    const guideBtn = document.createElement('button');
    guideBtn.type = 'button';
    guideBtn.className = 'btn-primary';
    guideBtn.textContent = 'Cómo instalar en iPhone';
    guideBtn.addEventListener('click', () => {
      closeDialog('modal-notifications');
      renderInstallModal('iphone');
      openDialog('modal-install');
    });
    actionsRow.appendChild(guideBtn);
  } else if (perm !== 'granted' || (app.mode === 'cloud' && !hasPushSub)) {
    const enableBtn = document.createElement('button');
    enableBtn.type = 'button';
    enableBtn.className = 'btn-primary';
    enableBtn.textContent = 'Activar notificaciones';
    enableBtn.addEventListener('click', async () => {
      enableBtn.disabled = true;
      enableBtn.textContent = 'Activando…';
      try {
        await subscribeCurrentDeviceToPush();
        showToast('Notificaciones activadas en este dispositivo.');
        await renderNotificationsModal();
      } catch (err) {
        showToast(err.message || 'No se pudieron activar las notificaciones.', true);
        enableBtn.disabled = false;
        enableBtn.textContent = 'Activar notificaciones';
      }
    });
    actionsRow.appendChild(enableBtn);
  }

  if (perm === 'granted') {
    const testBtn = document.createElement('button');
    testBtn.type = 'button';
    testBtn.className = 'btn-secondary';
    testBtn.textContent = 'Probar notificación';
    testBtn.addEventListener('click', async () => {
      testBtn.disabled = true;
      try {
        const group = getActiveGroup();
        const user = getActiveUser();
        await showLocalSystemNotification({
          title: 'Citas Gastronómicas',
          body: '¡Las notificaciones funcionan en tu dispositivo!',
        });
        if (app.mode === 'cloud' && group && user) {
          await cloudDB.recordNotification({
            groupId: group.id,
            actorId: user.id,
            kind: 'test',
            title: 'Citas Gastronómicas',
            body: `Prueba enviada desde ${detectDeviceLabel()} por ${user.name}.`,
            includeSelf: true,
          });
        }
        showToast('Notificación de prueba enviada.');
      } finally {
        testBtn.disabled = false;
      }
    });
    actionsRow.appendChild(testBtn);
  }

  settingsBox.append(sH3, sDesc, actionsRow);
  root.appendChild(settingsBox);

  // Group activity feed
  const feedBox = document.createElement('div');
  feedBox.className = 'surface-box';
  const fH3 = document.createElement('h3');
  fH3.textContent = 'Actividad reciente del grupo';
  feedBox.appendChild(fH3);

  const group = getActiveGroup();
  const seenBeforeOpen = getSeenNotifTimestamp(group?.id);
  const items = getGroupNotifications();

  if (items.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'muted-note';
    empty.textContent =
      'Todavía no hay actividad registrada. Cuando alguno agregue un lugar, suba fotos o deje una reseña aparecerá aquí.';
    feedBox.appendChild(empty);
  } else {
    const list = document.createElement('div');
    list.className = 'notif-feed';
    const activeUser = getActiveUser();

    for (const item of items) {
      const ts = new Date(item.createdAt).getTime();
      const isUnread = ts > seenBeforeOpen && (!activeUser || item.actorId !== activeUser.id);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `notif-card${isUnread ? ' is-unread' : ''}`;

      const tEl = document.createElement('span');
      tEl.className = 'notif-card-title';
      tEl.textContent = item.title;
      card.appendChild(tEl);

      if (item.body) {
        const bEl = document.createElement('span');
        bEl.className = 'notif-card-body';
        bEl.textContent = item.body;
        card.appendChild(bEl);
      }

      if (item.createdAt) {
        const dEl = document.createElement('span');
        dEl.className = 'notif-card-time';
        dEl.textContent = timeFormatter.format(new Date(item.createdAt));
        card.appendChild(dEl);
      }

      card.addEventListener('click', () => {
        closeDialog('modal-notifications');
        if (item.placeId && getGroupPlaces().some((p) => p.id === item.placeId)) {
          selectPlace(item.placeId, true);
        }
      });
      list.appendChild(card);
    }
    feedBox.appendChild(list);
  }

  root.appendChild(feedBox);
  markGroupNotificationsSeen();
}

// Modal: Install on Samsung (Android) & iPhone (iOS)
function renderInstallModal(preferredTab = null) {
  const root = document.getElementById('install-modal-content');
  root.innerHTML = '';

  let activeTab = preferredTab || (isIosDevice() ? 'iphone' : 'samsung');

  if (isStandaloneApp()) {
    const doneBox = document.createElement('div');
    doneBox.className = 'surface-box';
    const h3 = document.createElement('h3');
    h3.textContent = '¡Ya tienes la app instalada!';
    const p = document.createElement('p');
    p.className = 'muted-note';
    p.textContent =
      'Estás usando Citas Gastronómicas desde tu pantalla de inicio. Puedes activar los avisos desde el ícono de la campana.';
    doneBox.append(h3, p);
    root.appendChild(doneBox);
    return;
  }

  const intro = document.createElement('p');
  intro.className = 'muted-note';
  intro.textContent =
    'Instálala como aplicación nativa en pantalla completa (sin barras del navegador y con ícono propio) tanto en Samsung como en iPhone.';
  root.appendChild(intro);

  const tabs = document.createElement('div');
  tabs.className = 'auth-tabs';
  tabs.setAttribute('role', 'tablist');

  const btnSamsung = document.createElement('button');
  btnSamsung.type = 'button';
  btnSamsung.className = `tab-btn${activeTab === 'samsung' ? ' is-active' : ''}`;
  btnSamsung.textContent = 'Samsung (Android)';

  const btnIphone = document.createElement('button');
  btnIphone.type = 'button';
  btnIphone.className = `tab-btn${activeTab === 'iphone' ? ' is-active' : ''}`;
  btnIphone.textContent = 'iPhone (Safari)';

  tabs.append(btnSamsung, btnIphone);
  root.appendChild(tabs);

  const bodyWrap = document.createElement('div');
  root.appendChild(bodyWrap);

  const renderTabBody = () => {
    bodyWrap.innerHTML = '';
    btnSamsung.classList.toggle('is-active', activeTab === 'samsung');
    btnIphone.classList.toggle('is-active', activeTab === 'iphone');

    const box = document.createElement('div');
    box.className = 'surface-box';

    if (activeTab === 'samsung') {
      const h3 = document.createElement('h3');
      h3.textContent = 'Instalar en Samsung Galaxy';
      box.appendChild(h3);

      if (app.deferredInstallPrompt) {
        const directDesc = document.createElement('p');
        directDesc.className = 'muted-note';
        directDesc.textContent = 'Tu navegador está listo para instalarla en un toque:';

        const installNowBtn = document.createElement('button');
        installNowBtn.type = 'button';
        installNowBtn.className = 'btn-primary';
        installNowBtn.textContent = 'Instalar Citas ahora';
        installNowBtn.addEventListener('click', async () => {
          if (!app.deferredInstallPrompt) return;
          app.deferredInstallPrompt.prompt();
          const choice = await app.deferredInstallPrompt.userChoice;
          if (choice?.outcome === 'accepted') {
            app.deferredInstallPrompt = null;
            closeDialog('modal-install');
            showToast('Instalando Citas Gastronómicas en tu celular…');
          }
        });
        box.append(directDesc, installNowBtn);
      }

      const steps = document.createElement('ol');
      steps.className = 'install-steps';
      steps.innerHTML = `
        <li>Abre este link en <strong>Google Chrome</strong> o <strong>Samsung Internet</strong>.</li>
        <li>En Chrome toca los tres puntos <strong>⋮</strong> arriba a la derecha y elige <strong>Instalar aplicación</strong> (en Samsung Internet toca el ícono de descarga en la barra o el menú <strong>≡ → Añadir página a → Pantalla de inicio</strong>).</li>
        <li>Confirma <strong>Instalar</strong>: quedará en tu cajón de aplicaciones como cualquier app de Play Store.</li>
      `;
      box.appendChild(steps);
    } else {
      const h3 = document.createElement('h3');
      h3.textContent = 'Instalar en iPhone';
      const steps = document.createElement('ol');
      steps.className = 'install-steps';
      steps.innerHTML = `
        <li>Abre este link desde <strong>Safari</strong> en tu iPhone.</li>
        <li>Toca el botón <strong>Compartir</strong> (el cuadrado con la flecha hacia arriba) en la barra inferior.</li>
        <li>Desliza hacia abajo y toca <strong>Agregar a inicio</strong> y luego <strong>Agregar</strong> arriba a la derecha.</li>
      `;
      const note = document.createElement('p');
      note.className = 'muted-note';
      note.textContent =
        'Al abrirla desde el ícono de tu pantalla de inicio en iPhone, también podrás activar las notificaciones desde la campana.';
      box.append(h3, steps, note);
    }

    bodyWrap.appendChild(box);
  };

  btnSamsung.addEventListener('click', () => {
    activeTab = 'samsung';
    renderTabBody();
  });
  btnIphone.addEventListener('click', () => {
    activeTab = 'iphone';
    renderTabBody();
  });

  renderTabBody();
}

// Address Search Popover
function renderSearchResults(results) {
  const popover = document.getElementById('search-results-popover');
  popover.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'search-result-head';
  const span = document.createElement('span');
  span.textContent = results.length > 0 ? 'Selecciona para marcar en el mapa' : 'Sin resultados';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn-ghost-sm';
  closeBtn.textContent = 'Cerrar';
  closeBtn.addEventListener('click', () => {
    popover.hidden = true;
  });
  head.append(span, closeBtn);
  popover.appendChild(head);

  for (const item of results) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'search-result-btn';

    const title = document.createElement('span');
    title.className = 'search-result-title';
    title.textContent = item.title;

    const sub = document.createElement('span');
    sub.className = 'search-result-sub';
    sub.textContent = item.subtitle;

    btn.append(title, sub);
    btn.addEventListener('click', () => {
      popover.hidden = true;
      app.map.flyTo(item.lat, item.lng, 16);
      openPlaceModal(null, { lat: item.lat, lng: item.lng }, item);
    });
    popover.appendChild(btn);
  }

  popover.hidden = false;
}

function bindEvents() {
  // Close dialogs via data-close-dialog
  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => closeDialog(btn.dataset.closeDialog));
  });

  // Confirm modal
  document.getElementById('btn-confirm-cancel').addEventListener('click', () => {
    app.pendingConfirmAction = null;
    closeDialog('modal-confirm');
  });
  document.getElementById('btn-confirm-accept').addEventListener('click', async () => {
    const fn = app.pendingConfirmAction;
    app.pendingConfirmAction = null;
    closeDialog('modal-confirm');
    if (fn) await fn();
  });

  // Group selector
  document.getElementById('group-select').addEventListener('change', async (e) => {
    app.state.activeGroupId = e.target.value;
    app.ui.selectedPlaceId = null;
    await persistLocalState();
    await syncRealtimeSubscription();
    renderAll();
    app.map.fitAllPlaces(getGroupPlaces());
  });

  // Open modals & quick theme toggle
  document.getElementById('btn-theme-toggle').addEventListener('click', () => {
    const curr = getCurrentUiTheme();
    const idx = UI_THEMES.findIndex((t) => t.id === curr);
    const next = UI_THEMES[(idx + 1) % UI_THEMES.length];
    applyUiTheme(next.id, true);
  });

  document.getElementById('btn-open-notifications').addEventListener('click', async () => {
    await renderNotificationsModal();
    openDialog('modal-notifications');
  });

  document.getElementById('btn-open-install').addEventListener('click', () => {
    renderInstallModal();
    openDialog('modal-install');
  });

  document.getElementById('btn-open-account').addEventListener('click', () => {
    renderAccountsModal();
    openDialog('modal-accounts');
  });

  document.getElementById('btn-open-groups').addEventListener('click', () => {
    renderGroupsModal();
    openDialog('modal-groups');
  });

  document.getElementById('btn-open-cloud').addEventListener('click', () => {
    renderCloudModal();
    openDialog('modal-cloud');
  });

  document.getElementById('btn-open-auth').addEventListener('click', () => {
    renderAuthModal('login');
    openDialog('modal-auth');
  });

  // Pin mode
  document.getElementById('btn-pin-mode').addEventListener('click', () => {
    app.map.setPinMode(!app.map.pinMode);
  });

  document.getElementById('btn-cancel-pin').addEventListener('click', () => {
    app.map.setPinMode(false);
  });

  // Geolocation (with live pulsing user location marker)
  document.getElementById('btn-locate-me').addEventListener('click', () => {
    if (!navigator.geolocation) {
      showToast('Tu navegador no soporta geolocalización.', true);
      return;
    }
    showToast('Buscando tu ubicación…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        app.map.setUserLocation(pos.coords.latitude, pos.coords.longitude);
        app.map.flyTo(pos.coords.latitude, pos.coords.longitude, 15.5);
        showToast('Tu ubicación actual está marcada en el mapa.');
      },
      () => {
        showToast('No se pudo obtener tu ubicación. Revisa el permiso del navegador.', true);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });

  document.getElementById('btn-fit-pins').addEventListener('click', () => {
    app.map.fitAllPlaces(getFilteredPlaces());
  });

  // Map style switcher (Minimalista / Detallado / Nocturno)
  syncMapStyleButtonsUi();
  document.querySelectorAll('.map-style-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.map.setMapStyle(btn.dataset.mapStyle);
      syncMapStyleButtonsUi();
    });
  });

  // Address search
  document.getElementById('address-search-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('address-search-input');
    const query = input.value.trim();
    if (!query) return;
    const btn = document.getElementById('btn-address-search');
    btn.disabled = true;
    btn.textContent = 'Buscando…';
    try {
      const results = await app.map.searchAddress(query);
      renderSearchResults(results);
    } catch (err) {
      showToast(err.message || 'No se pudo buscar esa dirección.', true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Buscar';
    }
  });

  // Tabs (top panel tabs only)
  document.querySelectorAll('.panel-tabs .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.ui.tab = btn.dataset.tab;
      renderAll();
    });
  });

  // Filters
  document.getElementById('list-filter-input').addEventListener('input', (e) => {
    app.ui.searchQuery = e.target.value;
    renderAll();
  });

  document.querySelectorAll('.filter-chips .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      app.ui.statusFilter = chip.dataset.status;
      renderAll();
    });
  });

  document.getElementById('category-filter').addEventListener('change', (e) => {
    app.ui.categoryFilter = e.target.value;
    renderAll();
  });

  document.getElementById('btn-add-place-direct').addEventListener('click', () => {
    openPlaceModal(null, app.map.getCenterCoords());
  });

  // Detail top actions
  document.getElementById('btn-back-to-list').addEventListener('click', () => {
    app.ui.selectedPlaceId = null;
    renderAll();
  });

  document.getElementById('btn-edit-place').addEventListener('click', () => {
    const place = getGroupPlaces().find((p) => p.id === app.ui.selectedPlaceId);
    if (place) openPlaceModal(place);
  });

  document.getElementById('btn-delete-place').addEventListener('click', () => {
    const place = getGroupPlaces().find((p) => p.id === app.ui.selectedPlaceId);
    if (!place) return;
    askConfirm(
      `Eliminar “${place.name}”`,
      'Se eliminará el pin, sus recomendaciones y las fotos asociadas a este lugar.',
      'Eliminar lugar',
      deleteSelectedPlace
    );
  });

  // Place form submit + Google Maps URL auto-parser + unsaved dirty tracking
  const placeForm = document.getElementById('form-place');
  placeForm.addEventListener('submit', handlePlaceSubmit);
  placeForm.addEventListener('input', () => {
    app.ui.unsavedDirty = true;
  });

  document.getElementById('place-gmaps-url').addEventListener('change', (e) => {
    const parsed = parseGoogleMapsUrl(e.target.value);
    if (!parsed) return;
    const nameInput = document.getElementById('place-name');
    const latInput = document.getElementById('place-lat');
    const lngInput = document.getElementById('place-lng');
    let filled = false;
    if (parsed.name && !nameInput.value.trim()) {
      nameInput.value = parsed.name;
      filled = true;
    }
    if (parsed.lat !== null && parsed.lng !== null) {
      latInput.value = parsed.lat;
      lngInput.value = parsed.lng;
      filled = true;
      app.map.reverseGeocode(parsed.lat, parsed.lng).then((geo) => {
        if (!geo) return;
        const addrInput = document.getElementById('place-address');
        const hoodInput = document.getElementById('place-neighborhood');
        if (!addrInput.value && geo.address) addrInput.value = geo.address;
        if (!hoodInput.value && geo.neighborhood) hoodInput.value = geo.neighborhood;
      });
    }
    if (filled) {
      showToast('Datos extraídos del link de Google Maps.');
    }
  });

  // Mobile 3-tab bottom bar (Mapa / Lugares / Fotos)
  document.querySelectorAll('.mobile-switch-btn').forEach((btn) => {
    btn.addEventListener('click', () => setMobileNav(btn.dataset.mobileNav));
  });

  // PWA install prompt capture (Samsung Chrome / Samsung Internet)
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    app.deferredInstallPrompt = e;
    const installBtn = document.getElementById('btn-open-install');
    if (installBtn) installBtn.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    app.deferredInstallPrompt = null;
    const installBtn = document.getElementById('btn-open-install');
    if (installBtn) installBtn.hidden = true;
    showToast('¡Citas Gastronómicas instalada en tu celular!');
  });

  // Keyboard Escape for pin mode
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && app.map?.pinMode) {
      app.map.setPinMode(false);
    }
  });

  // Warn before unload if unsaved edits in place form
  window.addEventListener('beforeunload', (e) => {
    const dialog = document.getElementById('modal-place');
    if (dialog?.open && app.ui.unsavedDirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

async function init() {
  readUrlState();
  renderThemeIcon(getCurrentUiTheme());
  setMobileView('map');

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        app.swRegistration = reg;
        // Re-sync existing push subscription on sign-in if already granted
      })
      .catch(() => {});

    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'OPEN_PLACE' && event.data.placeId) {
        selectPlace(event.data.placeId, true);
      }
    });
  }

  app.map = new MapController('map', {
    onMapPickLocation: (coords) => {
      openPlaceModal(null, coords);
    },
    onPinModeChange: (isPinning) => {
      const btn = document.getElementById('btn-pin-mode');
      const lbl = document.getElementById('pin-mode-label');
      const banner = document.getElementById('pin-mode-banner');
      btn.setAttribute('aria-pressed', String(isPinning));
      lbl.textContent = isPinning ? 'Toca el mapa para marcar' : 'Marcar lugar en el mapa';
      banner.hidden = !isPinning;
    },
    onSelectPlace: (placeId) => {
      selectPlace(placeId, false);
    },
  });

  bindEvents();

  // If browser geolocation permission is already granted, silently place the current-location dot
  if (navigator.permissions && navigator.geolocation) {
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((perm) => {
        if (perm.state === 'granted') {
          navigator.geolocation.getCurrentPosition(
            (pos) => app.map.setUserLocation(pos.coords.latitude, pos.coords.longitude),
            () => {}
          );
        }
      })
      .catch(() => {});
  }

  // Try resuming cloud session or handling OAuth callback (Google)
  const savedCfg = getSavedCloudConfig();
  if (savedCfg) {
    try {
      await cloudDB.onAuthStateChange(async (event, session) => {
        if (event === 'SIGNED_IN' && session && (!app.cloudSession || app.mode !== 'cloud')) {
          app.cloudSession = session;
          await refreshCloudWorkspace();
          if (window.location.hash && window.location.hash.includes('access_token')) {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
          }
          showToast('Sesión iniciada en la nube.');
        } else if (event === 'SIGNED_OUT' && app.mode === 'cloud') {
          app.cloudSession = null;
          await loadLocalWorkspace();
        }
      });

      const session = await cloudDB.getSession();
      if (session) {
        app.cloudSession = session;
        await refreshCloudWorkspace();
        return;
      }
    } catch {
      // Fall back cleanly to local workspace
    }
  }

  await loadLocalWorkspace();
}

init();
