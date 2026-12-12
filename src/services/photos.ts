import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { SQLiteDatabase } from 'expo-sqlite';

import { listUsedImageFiles } from '../db/recipes';
import { extractPhotoUrlFromHtml } from './importers/fromUrl';

// Recipe photos live in the app's own "photos" folder and are shrunk when added
// (about 1000 px wide, JPEG) so 100+ recipes stay light on storage and in backups.
// The database stores only the file name, never the full path.
const PHOTO_WIDTH = 1000;
const PHOTO_QUALITY = 0.75;
const NETWORK_TIMEOUT_MS = 20000;

const USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

function photosDir(): Directory {
  const dir = new Directory(Paths.document, 'photos');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export function photoFile(name: string): File {
  return new File(photosDir(), name);
}

// Address to hand to <Image>, or null if the file is gone.
export function photoUri(name: string | null | undefined): string | null {
  if (!name) return null;
  const file = photoFile(name);
  return file.exists ? file.uri : null;
}

function newPhotoName(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}.jpg`;
}

function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    work.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

// Shrinks any image (library, camera, or downloaded; JPEG, PNG, HEIC, WebP) to a small JPEG
// and stores it in the photos folder. Returns the new file name.
export async function savePhotoFromUri(sourceUri: string): Promise<string> {
  let ref = await ImageManipulator.manipulate(sourceUri).renderAsync();
  if (ref.width > PHOTO_WIDTH) {
    ref = await ImageManipulator.manipulate(ref).resize({ width: PHOTO_WIDTH }).renderAsync();
  }
  const saved = await ref.saveAsync({ compress: PHOTO_QUALITY, format: SaveFormat.JPEG });
  const temp = new File(saved.uri);
  const target = photoFile(newPhotoName());
  temp.copy(target);
  try {
    temp.delete();
  } catch {
    // The cache is cleaned up by the system anyway.
  }
  return target.name;
}

// ---- Getting a photo from the person ----

// Photo library picker. Returns the stored file name, or null if cancelled.
export async function choosePhotoFromLibrary(): Promise<string | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [16, 10],
    quality: 1,
  });
  if (result.canceled || result.assets.length === 0) return null;
  return savePhotoFromUri(result.assets[0].uri);
}

export class CameraDeniedError extends Error {
  constructor() {
    super('Camera access is off for Cooking Base. You can turn it on in the iPhone Settings app.');
  }
}

// Camera. Returns the stored file name, or null if cancelled.
export async function takePhotoWithCamera(): Promise<string | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) throw new CameraDeniedError();
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [16, 10],
    quality: 1,
  });
  if (result.canceled || result.assets.length === 0) return null;
  return savePhotoFromUri(result.assets[0].uri);
}

// ---- Getting a photo from a recipe web page ----

// Downloads a photo address and stores it. Returns null on any failure (a missing photo is not an error).
export async function downloadPhoto(url: string): Promise<string | null> {
  const temp = new File(Paths.cache, `dl-${Date.now().toString(36)}.img`);
  try {
    await withTimeout(
      File.downloadFileAsync(url, temp, { headers: { 'User-Agent': USER_AGENT, Accept: 'image/*' } }),
      NETWORK_TIMEOUT_MS,
      'The photo took too long to download.',
    );
    return await savePhotoFromUri(temp.uri);
  } catch {
    return null;
  } finally {
    try {
      if (temp.exists) temp.delete();
    } catch {
      // ignore
    }
  }
}

// Opens a recipe page, finds its main photo and stores it. Null if the page has none.
export async function fetchPhotoFromPage(pageUrl: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NETWORK_TIMEOUT_MS);
  try {
    const response = await fetch(pageUrl, {
      signal: controller.signal,
      headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': USER_AGENT },
    });
    if (!response.ok) return null;
    const html = await response.text();
    const photoUrl = extractPhotoUrlFromHtml(html, response.url || pageUrl);
    return photoUrl ? await downloadPhoto(photoUrl) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ---- Backup, sharing and clean-up helpers ----

export async function readPhotoBase64(name: string | null): Promise<string | null> {
  if (!name) return null;
  try {
    const file = photoFile(name);
    return file.exists ? await file.base64() : null;
  } catch {
    return null;
  }
}

// Stores a photo that came out of a backup file. Returns its new file name.
export function writePhotoFromBase64(base64: string): string | null {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const file = photoFile(newPhotoName());
    file.create({ overwrite: true });
    file.write(bytes);
    return file.name;
  } catch {
    return null;
  }
}

// A data: address so a photo can be embedded in the PDF / print page.
export async function photoDataUri(name: string | null): Promise<string | null> {
  const base64 = await readPhotoBase64(name);
  return base64 ? `data:image/jpeg;base64,${base64}` : null;
}

// Deletes photo files no recipe points to any more (cancelled forms, deleted recipes,
// replaced photos). Safe to run any time nothing is half-saved, so it runs at app start.
// File names start with their creation time, so a photo that was just added (and may not be
// saved to a recipe yet, e.g. while a form is open) is left alone unless minAgeMs is 0.
export function photoAgeMs(name: string, now = Date.now()): number {
  const created = parseInt(name.slice(1, 9), 36);
  return Number.isFinite(created) && created > 0 ? now - created : Number.POSITIVE_INFINITY;
}

export async function sweepOrphanPhotos(db: SQLiteDatabase, minAgeMs = 60 * 60 * 1000): Promise<number> {
  try {
    const used = await listUsedImageFiles(db);
    let removed = 0;
    for (const entry of photosDir().list()) {
      if (entry instanceof File && !used.has(entry.name) && photoAgeMs(entry.name) >= minAgeMs) {
        entry.delete();
        removed += 1;
      }
    }
    return removed;
  } catch {
    return 0;
  }
}
