import { APP_CONFIG } from './config.js';

const CLOUD_CONFIG_KEY = 'sobremesa_cloud_config_v1';
const SYNTHETIC_DOMAIN = 'citas-gastronomicas.app';

let supabaseClient = null;
let supabaseModulePromise = null;

async function loadSupabaseSdk() {
  if (!supabaseModulePromise) {
    supabaseModulePromise = import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  }
  return supabaseModulePromise;
}

export function normalizeLoginIdentifier(rawInput) {
  const clean = (rawInput || '').trim().toLowerCase();
  if (!clean) {
    throw new Error('Ingresa tu usuario o correo electrónico.');
  }
  if (clean.includes('@')) {
    return {
      email: clean,
      username: clean.split('@')[0],
      isSynthetic: false,
    };
  }
  const username = clean.replace(/^@+/, '');
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    throw new Error(
      'El usuario debe tener entre 3 y 32 caracteres (solo letras, números, punto, guion o guion bajo).'
    );
  }
  return {
    email: `${username}@${SYNTHETIC_DOMAIN}`,
    username,
    isSynthetic: true,
  };
}

export function getSavedCloudConfig() {
  const envUrl = (APP_CONFIG?.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const envKey = (APP_CONFIG?.SUPABASE_ANON_KEY || '').trim();
  if (envUrl && envKey) {
    return { url: envUrl, anonKey: envKey, source: 'config' };
  }

  try {
    const raw = localStorage.getItem(CLOUD_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.url && parsed.anonKey) {
      return { url: parsed.url, anonKey: parsed.anonKey, source: 'localStorage' };
    }
  } catch {
    return null;
  }
  return null;
}

export function saveCloudConfig(url, anonKey) {
  const clean = {
    url: url.trim().replace(/\/+$/, ''),
    anonKey: anonKey.trim(),
  };
  localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(clean));
  supabaseClient = null;
  return clean;
}

export function clearCloudConfig() {
  localStorage.removeItem(CLOUD_CONFIG_KEY);
  supabaseClient = null;
}

function dataUrlToBlob(dataUrl) {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export const cloudDB = {
  async getClient() {
    if (supabaseClient) return supabaseClient;
    const cfg = getSavedCloudConfig();
    if (!cfg) return null;
    const { createClient } = await loadSupabaseSdk();
    supabaseClient = createClient(cfg.url, cfg.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
    return supabaseClient;
  },

  async getSession() {
    const client = await this.getClient();
    if (!client) return null;
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    return data.session;
  },

  async onAuthStateChange(callback) {
    const client = await this.getClient();
    if (!client) return null;
    const { data } = client.auth.onAuthStateChange((event, session) => {
      callback(event, session);
    });
    return data.subscription;
  },

  async signInWithGoogle() {
    const client = await this.getClient();
    if (!client) {
      throw new Error('Primero conecta Supabase en js/config.js o desde Sincronización.');
    }
    const redirectTo = `${window.location.origin}${window.location.pathname}`;
    const { data, error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: {
          prompt: 'select_account',
        },
      },
    });
    if (error) throw error;
    return data;
  },

  async signUp({ identifier, password, displayName, color }) {
    const client = await this.getClient();
    if (!client) {
      throw new Error('Primero conecta Supabase en js/config.js o desde Sincronización.');
    }
    const normalized = normalizeLoginIdentifier(identifier);
    const cleanName = (displayName || normalized.username).trim();

    const { data, error } = await client.auth.signUp({
      email: normalized.email,
      password,
      options: {
        data: {
          display_name: cleanName,
          username: normalized.username,
          color: color || '#E05A47',
        },
      },
    });
    if (error) throw error;

    if (data.user && data.session) {
      await client.from('profiles').upsert({
        id: data.user.id,
        display_name: cleanName,
        username: normalized.username,
        color: color || '#E05A47',
      });
    }
    return { ...data, isSynthetic: normalized.isSynthetic };
  },

  async signIn({ identifier, password }) {
    const client = await this.getClient();
    if (!client) {
      throw new Error('Primero conecta Supabase en js/config.js o desde Sincronización.');
    }
    const normalized = normalizeLoginIdentifier(identifier);
    const { data, error } = await client.auth.signInWithPassword({
      email: normalized.email,
      password,
    });
    if (error) throw error;
    return data;
  },

  async signOut() {
    const client = await this.getClient();
    if (!client) return;
    await client.auth.signOut();
  },

  async ensureProfile(user) {
    const client = await this.getClient();
    const { data } = await client
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    const meta = user.user_metadata || {};
    const googleAvatar = meta.avatar_url || meta.picture || '';

    if (data) {
      if (googleAvatar && !data.avatar_url) {
        await client
          .from('profiles')
          .update({ avatar_url: googleAvatar })
          .eq('id', user.id);
        data.avatar_url = googleAvatar;
      }
      return data;
    }

    const fallbackName =
      meta.display_name ||
      meta.full_name ||
      meta.name ||
      meta.username ||
      (user.email ? user.email.split('@')[0] : 'Cuenta');
    const fallbackUsername =
      meta.username || (user.email ? user.email.split('@')[0] : '');
    const fallbackColor = meta.color || '#E05A47';
    const fallbackPinStyle = meta.pin_style || 'cubiertos';

    const { data: inserted, error } = await client
      .from('profiles')
      .upsert({
        id: user.id,
        display_name: fallbackName,
        username: fallbackUsername,
        avatar_url: googleAvatar,
        pin_style: fallbackPinStyle,
        color: fallbackColor,
      })
      .select()
      .single();

    if (error) throw error;
    return inserted;
  },

  async createGroup(name, userId) {
    const client = await this.getClient();
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let inviteCode = 'MESA-';
    for (let i = 0; i < 4; i += 1) {
      inviteCode += chars[Math.floor(Math.random() * chars.length)];
    }

    const { data: group, error } = await client
      .from('groups')
      .insert({ name, invite_code: inviteCode, created_by: userId })
      .select()
      .single();

    if (error) throw error;

    const { error: memberError } = await client
      .from('group_members')
      .insert({ group_id: group.id, user_id: userId, role: 'owner' });

    if (memberError) throw memberError;
    return group;
  },

  async joinGroupByCode(inviteCode) {
    const client = await this.getClient();
    const { data, error } = await client.rpc('join_group_by_code', {
      code_input: inviteCode.trim().toUpperCase(),
    });
    if (error) throw error;
    return data;
  },

  async fetchWorkspace(sessionUser) {
    const client = await this.getClient();
    await this.ensureProfile(sessionUser);

    const { data: memberships, error: memErr } = await client
      .from('group_members')
      .select('group_id, groups(id, name, invite_code, created_at)')
      .eq('user_id', sessionUser.id);

    if (memErr) throw memErr;

    let groups = (memberships || [])
      .map((m) => m.groups)
      .filter(Boolean);

    if (groups.length === 0) {
      const created = await this.createGroup('Nuestras salidas', sessionUser.id);
      groups = [created];
    }

    const groupIds = groups.map((g) => g.id);

    const { data: allMembers, error: allMemErr } = await client
      .from('group_members')
      .select('group_id, user_id, profiles(id, display_name, username, avatar_url, pin_style, color)')
      .in('group_id', groupIds);

    if (allMemErr) throw allMemErr;

    const usersMap = new Map();
    const groupMembersMap = new Map();

    for (const row of allMembers || []) {
      if (!groupMembersMap.has(row.group_id)) {
        groupMembersMap.set(row.group_id, []);
      }
      groupMembersMap.get(row.group_id).push(row.user_id);

      if (row.profiles && !usersMap.has(row.profiles.id)) {
        const name = row.profiles.display_name || 'Cuenta';
        usersMap.set(row.profiles.id, {
          id: row.profiles.id,
          name,
          username: row.profiles.username || '',
          avatarUrl: row.profiles.avatar_url || '',
          pinStyle: row.profiles.pin_style || 'cubiertos',
          email: row.profiles.id === sessionUser.id ? sessionUser.email || '' : '',
          color: row.profiles.color || '#E05A47',
          initials: name.slice(0, 2).toUpperCase(),
        });
      }
    }

    const { data: placesRows, error: placesErr } = await client
      .from('places')
      .select('*')
      .in('group_id', groupIds)
      .order('created_at', { ascending: false });

    if (placesErr) throw placesErr;

    let notificationsRows = [];
    const { data: notifData } = await client
      .from('group_notifications')
      .select('*')
      .in('group_id', groupIds)
      .order('created_at', { ascending: false })
      .limit(35);
    if (notifData) {
      notificationsRows = notifData;
    }

    const placeIds = (placesRows || []).map((p) => p.id);
    let notesRows = [];
    let photosRows = [];

    if (placeIds.length > 0) {
      const [notesRes, photosRes] = await Promise.all([
        client.from('place_notes').select('*').in('place_id', placeIds),
        client
          .from('place_photos')
          .select('*')
          .in('place_id', placeIds)
          .order('created_at', { ascending: false }),
      ]);
      if (notesRes.error) throw notesRes.error;
      if (photosRes.error) throw photosRes.error;
      notesRows = notesRes.data || [];
      photosRows = photosRes.data || [];
    }

    const notesByPlace = new Map();
    for (const n of notesRows) {
      if (!notesByPlace.has(n.place_id)) notesByPlace.set(n.place_id, []);
      notesByPlace.get(n.place_id).push({
        userId: n.user_id,
        rating: n.rating,
        note: n.note || '',
        dish: n.dish || '',
        updatedAt: n.updated_at,
      });
    }

    const photosByPlace = new Map();
    const photoRecords = [];
    for (const ph of photosRows) {
      if (!photosByPlace.has(ph.place_id)) photosByPlace.set(ph.place_id, []);
      photosByPlace.get(ph.place_id).push(ph.id);
      photoRecords.push({
        id: ph.id,
        placeId: ph.place_id,
        userId: ph.uploaded_by,
        caption: ph.caption || '',
        dataUrl: ph.public_url,
        storagePath: ph.storage_path,
        width: ph.width || 800,
        height: ph.height || 600,
        createdAt: ph.created_at,
      });
    }

    const formattedGroups = groups.map((g) => ({
      id: g.id,
      name: g.name,
      inviteCode: g.invite_code,
      memberIds: groupMembersMap.get(g.id) || [sessionUser.id],
      createdAt: g.created_at,
    }));

    const formattedPlaces = (placesRows || []).map((p) => ({
      id: p.id,
      groupId: p.group_id,
      name: p.name,
      address: p.address || '',
      neighborhood: p.neighborhood || '',
      lat: Number(p.lat),
      lng: Number(p.lng),
      status: p.status || 'por_ir',
      category: p.category || 'Restaurante',
      priceTier: p.price_tier || 2,
      favorite: Boolean(p.favorite),
      googleMapsUrl: p.google_maps_url || '',
      recommendedBy: p.recommended_by || p.created_by,
      createdBy: p.created_by,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
      reviews: notesByPlace.get(p.id) || [],
      photoIds: photosByPlace.get(p.id) || [],
    }));

    const formattedNotifications = (notificationsRows || []).map((n) => ({
      id: n.id,
      groupId: n.group_id,
      actorId: n.actor_id,
      placeId: n.place_id,
      kind: n.kind || 'place_added',
      title: n.title,
      body: n.body || '',
      createdAt: n.created_at,
    }));

    return {
      state: {
        activeUserId: sessionUser.id,
        activeGroupId: formattedGroups[0].id,
        users: Array.from(usersMap.values()),
        groups: formattedGroups,
        places: formattedPlaces,
        notifications: formattedNotifications,
      },
      photos: photoRecords,
    };
  },

  async upsertPlace(place) {
    const client = await this.getClient();
    const payload = {
      group_id: place.groupId,
      name: place.name,
      address: place.address,
      neighborhood: place.neighborhood,
      lat: place.lat,
      lng: place.lng,
      status: place.status,
      category: place.category,
      price_tier: place.priceTier,
      favorite: place.favorite,
      google_maps_url: place.googleMapsUrl || '',
      recommended_by: place.recommendedBy,
      created_by: place.createdBy,
      updated_at: new Date().toISOString(),
    };
    if (place.id && /^[0-9a-f-]{36}$/i.test(place.id)) {
      payload.id = place.id;
    }
    const { data, error } = await client
      .from('places')
      .upsert(payload)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async deletePlace(placeId) {
    const client = await this.getClient();
    const { error } = await client.from('places').delete().eq('id', placeId);
    if (error) throw error;
  },

  async upsertNote({ placeId, userId, rating, note, dish }) {
    const client = await this.getClient();
    const { error } = await client.from('place_notes').upsert(
      {
        place_id: placeId,
        user_id: userId,
        rating,
        note,
        dish,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'place_id,user_id' }
    );
    if (error) throw error;
  },

  async uploadPhoto({ groupId, placeId, userId, caption, dataUrl, width, height }) {
    const client = await this.getClient();
    const blob = dataUrlToBlob(dataUrl);
    const fileName = `${groupId}/${placeId}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`;

    const { error: uploadErr } = await client.storage
      .from('food-photos')
      .upload(fileName, blob, { contentType: 'image/jpeg', upsert: false });

    if (uploadErr) throw uploadErr;

    const { data: urlData } = client.storage.from('food-photos').getPublicUrl(fileName);

    const { data: inserted, error: rowErr } = await client
      .from('place_photos')
      .insert({
        place_id: placeId,
        uploaded_by: userId,
        caption,
        storage_path: fileName,
        public_url: urlData.publicUrl,
        width,
        height,
      })
      .select()
      .single();

    if (rowErr) throw rowErr;

    return {
      id: inserted.id,
      placeId,
      userId,
      caption: inserted.caption || '',
      dataUrl: inserted.public_url,
      storagePath: inserted.storage_path,
      width: inserted.width || width,
      height: inserted.height || height,
      createdAt: inserted.created_at,
    };
  },

  async deletePhoto(photo) {
    const client = await this.getClient();
    if (photo.storagePath) {
      await client.storage.from('food-photos').remove([photo.storagePath]);
    }
    const { error } = await client.from('place_photos').delete().eq('id', photo.id);
    if (error) throw error;
  },

  async updateProfile({ userId, name, color, pinStyle, avatarUrl }) {
    const client = await this.getClient();
    const patch = {};
    if (name !== undefined) patch.display_name = name;
    if (color !== undefined) patch.color = color;
    if (pinStyle !== undefined) patch.pin_style = pinStyle;
    if (avatarUrl !== undefined) patch.avatar_url = avatarUrl;
    const { error } = await client
      .from('profiles')
      .update(patch)
      .eq('id', userId);
    if (error) throw error;
  },

  async uploadAvatar({ userId, dataUrl }) {
    const client = await this.getClient();
    const blob = dataUrlToBlob(dataUrl);
    const fileName = `${userId}/avatar_${Date.now()}.jpg`;

    const { error: uploadErr } = await client.storage
      .from('avatars')
      .upload(fileName, blob, { contentType: 'image/jpeg', upsert: true });

    if (uploadErr) throw uploadErr;

    const { data: urlData } = client.storage.from('avatars').getPublicUrl(fileName);
    await this.updateProfile({ userId, avatarUrl: urlData.publicUrl });
    return urlData.publicUrl;
  },

  async recordNotification({
    groupId,
    actorId,
    placeId = null,
    kind = 'place_added',
    title,
    body = '',
    includeSelf = false,
  }) {
    const client = await this.getClient();
    if (!client || !groupId || !title) return null;

    let insertedRow = null;
    if (kind !== 'test') {
      const { data } = await client
        .from('group_notifications')
        .insert({
          group_id: groupId,
          actor_id: actorId,
          place_id: placeId,
          kind,
          title,
          body,
        })
        .select()
        .maybeSingle();
      insertedRow = data;
    }

    // Disparar Web Push en segundo plano hacia los celulares suscritos del grupo
    client.functions
      .invoke('send-push', {
        body: {
          groupId,
          title,
          message: body,
          placeId,
          includeSelf: Boolean(includeSelf),
        },
      })
      .catch(() => {});

    return insertedRow
      ? {
          id: insertedRow.id,
          groupId: insertedRow.group_id,
          actorId: insertedRow.actor_id,
          placeId: insertedRow.place_id,
          kind: insertedRow.kind,
          title: insertedRow.title,
          body: insertedRow.body || '',
          createdAt: insertedRow.created_at,
        }
      : null;
  },

  async subscribeToGroupRealtime(groupId, onNotificationInsert) {
    const client = await this.getClient();
    if (!client || !groupId) return null;

    const channel = client
      .channel(`group-activity-${groupId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'group_notifications',
          filter: `group_id=eq.${groupId}`,
        },
        (payload) => {
          if (payload?.new) {
            onNotificationInsert({
              id: payload.new.id,
              groupId: payload.new.group_id,
              actorId: payload.new.actor_id,
              placeId: payload.new.place_id,
              kind: payload.new.kind || 'place_added',
              title: payload.new.title,
              body: payload.new.body || '',
              createdAt: payload.new.created_at,
            });
          }
        }
      )
      .subscribe();

    return () => {
      client.removeChannel(channel);
    };
  },

  async savePushSubscription({ userId, subscriptionJson, deviceLabel }) {
    const client = await this.getClient();
    if (!client || !subscriptionJson?.endpoint) return;
    const keys = subscriptionJson.keys || {};
    const { error } = await client.from('push_subscriptions').upsert(
      {
        user_id: userId,
        endpoint: subscriptionJson.endpoint,
        p256dh: keys.p256dh || '',
        auth: keys.auth || '',
        device_label: deviceLabel || '',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'endpoint' }
    );
    if (error) throw error;
  },

  async removePushSubscription(endpoint) {
    const client = await this.getClient();
    if (!client || !endpoint) return;
    await client.from('push_subscriptions').delete().eq('endpoint', endpoint);
  },
};
