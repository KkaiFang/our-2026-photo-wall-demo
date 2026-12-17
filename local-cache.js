// IndexedDB keeps personal photos and audio in this browser. No network requests.
window.PhotoWallCache = (() => {
  let database;
  function open() {
    if (!database) database = new Promise((resolve, reject) => {
      const request = indexedDB.open('our-2026-personal-wall-v2', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('photos', { keyPath: 'id' });
        request.result.createObjectStore('settings', { keyPath: 'key' });
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => { request.result.close(); database = null; };
        resolve(request.result);
      };
      request.onerror = () => { database = null; reject(request.error); };
      request.onblocked = () => { database = null; reject(new Error('请关闭其他照片墙页面后重试')); };
    });
    return database;
  }
  async function transact(stores, mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(stores, mode);
      const requests = action(transaction);
      transaction.oncomplete = () => resolve(requests.map(request => request.result));
      transaction.onabort = transaction.onerror = () => reject(transaction.error || new Error('浏览器存储不可用'));
    });
  }
  async function thumbnailSource(photo) {
    if (!photo.src.startsWith('data:')) return photo.src;
    // Keep a fingerprint instead of storing another copy of a personal photo.
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(photo.src));
    return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
  }
  return {
    async loadWallThumbnail(photo) {
      const [entry] = await transact(['settings'], 'readonly', tx => [tx.objectStore('settings').get('wall-thumb:' + photo.id)]);
      return entry?.source === await thumbnailSource(photo) ? entry.src : null;
    },
    async saveWallThumbnail(photo, src) {
      const entry = { key: 'wall-thumb:' + photo.id, source: await thumbnailSource(photo), src };
      return transact(['settings'], 'readwrite', tx => [tx.objectStore('settings').put(entry)]);
    },
    async load() {
      const [photos, music] = await transact(['photos', 'settings'], 'readonly', tx => [tx.objectStore('photos').getAll(), tx.objectStore('settings').get('music')]);
      return { photos: photos.sort((a, b) => b.createdAt - a.createdAt), music };
    },
    savePhoto: photo => transact(['photos'], 'readwrite', tx => [tx.objectStore('photos').put(photo)]),
    removePhoto: id => transact(['photos', 'settings'], 'readwrite', tx => [tx.objectStore('photos').delete(id), tx.objectStore('settings').delete('wall-thumb:' + id)]),
    saveMusic: (blob, title) => transact(['settings'], 'readwrite', tx => [tx.objectStore('settings').put({ key: 'music', blob, title })]),
    clear: () => transact(['photos', 'settings'], 'readwrite', tx => [tx.objectStore('photos').clear(), tx.objectStore('settings').clear()])
  };
})();
