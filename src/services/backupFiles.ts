import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { SQLiteDatabase } from 'expo-sqlite';

import { buildBackup, parseBackup, restoreBackup as restoreData, type Backup, type RestoreResult } from './backup';
import { readPhotoBase64, sweepOrphanPhotos, writePhotoFromBase64 } from './photos';

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Writes the backup to a temp file and opens the share sheet (Save to Files, AirDrop, email...).
// Returns false if sharing isn't available on this device.
export async function exportBackup(db: SQLiteDatabase): Promise<boolean> {
  if (!(await Sharing.isAvailableAsync())) return false;
  const backup = await buildBackup(db, readPhotoBase64); // photos are included
  const file = new File(Paths.cache, `cooking-base-backup-${stamp()}.json`);
  file.create({ overwrite: true });
  file.write(JSON.stringify(backup));
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/json',
    UTI: 'public.json',
    dialogTitle: 'Save Cooking Base backup',
  });
  return true;
}

// Lets the user pick a backup file and validates it. Returns null if they cancel.
export async function pickBackup() {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain'],
    copyToCacheDirectory: true,
  });
  if (result.canceled || result.assets.length === 0) return null;
  const text = await new File(result.assets[0].uri).text();
  return parseBackup(text);
}

// Restores recipes, the meal plan and photos, then removes photo files nothing points to.
export async function restoreBackup(db: SQLiteDatabase, backup: Backup): Promise<RestoreResult> {
  const result = await restoreData(db, backup, writePhotoFromBase64);
  await sweepOrphanPhotos(db, 0); // everything is saved now, so clean up right away
  return result;
}

export type { RestoreResult };
