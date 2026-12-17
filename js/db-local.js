const DB_NAME = 'sobremesa_db';
const DB_VERSION = 1;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('state')) {
        db.createObjectStore('state', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('photos')) {
        db.createObjectStore('photos', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function generateId(prefix = 'id') {
  if (crypto && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function generateInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'MESA-';
  for (let i = 0; i < 4; i += 1) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function createInitialSeed() {
  const user1Id = 'usr_principal';
  const user2Id = 'usr_pareja';
  const groupId = 'grp_juntos';
  const now = new Date().toISOString();

  return {
    activeUserId: user1Id,
    activeGroupId: groupId,
    users: [
      {
        id: user1Id,
        name: 'Yo',
        email: '',
        color: '#E05A47',
        pinStyle: 'cubiertos',
        avatarUrl: '',
        initials: 'YO',
      },
      {
        id: user2Id,
        name: 'Mi novia',
        email: '',
        color: '#F4A261',
        pinStyle: 'logo',
        avatarUrl: '',
        initials: 'MN',
      },
    ],
    groups: [
      {
        id: groupId,
        name: 'Nuestras salidas',
        inviteCode: generateInviteCode(),
        memberIds: [user1Id, user2Id],
        createdAt: now,
      },
    ],
    places: [
      {
        id: 'plc_ejemplo_1',
        groupId,
        name: 'El Preferido de Palermo',
        address: 'Jorge Luis Borges 2108, Palermo',
        neighborhood: 'Palermo',
        lat: -34.5861,
        lng: -58.4258,
        status: 'por_ir',
        category: 'Bodegón',
        priceTier: 3,
        favorite: true,
        recommendedBy: user2Id,
        createdBy: user2Id,
        createdAt: now,
        updatedAt: now,
        reviews: [
          {
            userId: user2Id,
            rating: 5,
            note: 'Dicen que la milanesa de bife de chorizo y el flan son imperdibles. Quiero ir un viernes a cenar.',
            dish: 'Milanesa y fainá',
            updatedAt: now,
          },
        ],
        photoIds: [],
      },
      {
        id: 'plc_ejemplo_2',
        groupId,
        name: 'Sarkis',
        address: 'Thames 1101, Villa Crespo',
        neighborhood: 'Villa Crespo',
        lat: -34.5939,
        lng: -58.4366,
        status: 'visitado',
        category: 'Cocina del mundo',
        priceTier: 2,
        favorite: true,
        recommendedBy: user1Id,
        createdBy: user1Id,
        createdAt: now,
        updatedAt: now,
        reviews: [
          {
            userId: user1Id,
            rating: 5,
            note: 'Conviene llegar temprano antes de las 20:00 para no hacer fila larga. Excelente relación precio-calidad.',
            dish: 'Kibbe crudo y keppe al horno',
            updatedAt: now,
          },
          {
            userId: user2Id,
            rating: 5,
            note: 'El puré de berenjenas con pan pita caliente fue lo mejor de la noche. Volvería mil veces.',
            dish: 'Puré de berenjenas y hummus',
            updatedAt: now,
          },
        ],
        photoIds: [],
      },
      {
        id: 'plc_ejemplo_3',
        groupId,
        name: 'Cuervo Café',
        address: 'Costa Rica 5801, Palermo',
        neighborhood: 'Palermo Hollywood',
        lat: -34.5812,
        lng: -58.4369,
        status: 'por_ir',
        category: 'Café y brunch',
        priceTier: 2,
        favorite: false,
        recommendedBy: user1Id,
        createdBy: user1Id,
        createdAt: now,
        updatedAt: now,
        reviews: [
          {
            userId: user1Id,
            rating: 4,
            note: 'Buena opción para un sábado a la tarde después de caminar.',
            dish: 'Flat white y budín de limón',
            updatedAt: now,
          },
        ],
        photoIds: [],
      },
    ],
  };
}

export const localDB = {
  generateId,
  generateInviteCode,

  async loadState() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('state', 'readonly');
      const store = tx.objectStore('state');
      const req = store.get('app_state');
      req.onsuccess = async () => {
        if (req.result && req.result.value) {
          resolve(req.result.value);
        } else {
          const seed = createInitialSeed();
          await this.saveState(seed);
          resolve(seed);
        }
      };
      req.onerror = () => reject(req.error);
    });
  },

  async saveState(stateValue) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('state', 'readwrite');
      tx.objectStore('state').put({ key: 'app_state', value: stateValue });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  async savePhoto(photoRecord) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('photos', 'readwrite');
      tx.objectStore('photos').put(photoRecord);
      tx.oncomplete = () => resolve(photoRecord);
      tx.onerror = () => reject(tx.error);
    });
  },

  async getAllPhotos() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('photos', 'readonly');
      const req = tx.objectStore('photos').getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  },

  async deletePhoto(photoId) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('photos', 'readwrite');
      tx.objectStore('photos').delete(photoId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  async exportBackup() {
    const state = await this.loadState();
    const photos = await this.getAllPhotos();
    return {
      app: 'Citas Gastronómicas',
      version: 1,
      exportedAt: new Date().toISOString(),
      state,
      photos,
    };
  },

  async importBackup(payload) {
    if (!payload || !payload.state || !Array.isArray(payload.state.places)) {
      throw new Error('El archivo no tiene un formato de respaldo válido de Citas Gastronómicas.');
    }
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['state', 'photos'], 'readwrite');
      tx.objectStore('state').put({ key: 'app_state', value: payload.state });
      const photoStore = tx.objectStore('photos');
      photoStore.clear();
      if (Array.isArray(payload.photos)) {
        for (const photo of payload.photos) {
          if (photo && photo.id && photo.dataUrl) {
            photoStore.put(photo);
          }
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return {
      state: payload.state,
      photos: Array.isArray(payload.photos) ? payload.photos : [],
    };
  },
};

export function compressAvatarFile(file, size = 256, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la foto de perfil.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('El archivo seleccionado no es una imagen válida.'));
      img.onload = () => {
        const minSide = Math.min(img.width, img.height);
        const sx = Math.round((img.width - minSide) / 2);
        const sy = Math.round((img.height - minSide) / 2);
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function compressImageFile(file, maxDimension = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('El archivo seleccionado no es una imagen válida.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve({ dataUrl, width, height });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
