/**
 * Real Browser Project Persistence (IndexedDB + localStorage)
 * Preserves projects, transcripts, 5 edited reels, status, and usage metrics across refreshes.
 * Zero fake projects or dummy metrics.
 */

const DB_NAME = 'ai_video_editor_db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const USAGE_KEY = 'ai_video_editor_usage_v1';
const AUTH_KEY = 'ai_video_editor_user_v1';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listProjects() {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).getAll();
      req.onsuccess = () => {
        const items = (req.result || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getProject(id) {
  if (!id) return null;
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveProject(project) {
  const clean = {
    ...project,
    updatedAt: Date.now(),
    createdAt: project.createdAt || Date.now(),
    // Strip volatile blob URLs before persisting
    mediaUrl: null,
  };
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).put(clean);
    tx.oncomplete = () => resolve(clean);
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteProject(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function getRealUsage() {
  const defaults = { minutesProcessed: 0, clipsGenerated: 0, exportsCompleted: 0 };
  try {
    const raw = localStorage.getItem(USAGE_KEY);
    return raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
  } catch {
    return defaults;
  }
}

export function recordUsage({ minutes = 0, clips = 0, exports = 0 }) {
  const cur = getRealUsage();
  const next = {
    minutesProcessed: Number((cur.minutesProcessed + minutes).toFixed(1)),
    clipsGenerated: cur.clipsGenerated + clips,
    exportsCompleted: cur.exportsCompleted + exports,
  };
  try {
    localStorage.setItem(USAGE_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function getLocalUser() {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    return raw ? JSON.parse(raw) : { name: 'Creator Studio', email: 'local@studio.app', signedIn: false };
  } catch {
    return { name: 'Creator Studio', email: 'local@studio.app', signedIn: false };
  }
}

export function saveLocalUser(user) {
  try {
    localStorage.setItem(AUTH_KEY, JSON.stringify(user));
  } catch {}
  return user;
}
