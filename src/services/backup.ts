import type { SQLiteDatabase } from 'expo-sqlite';

import { clearRecentlyViewed } from '../db/recent';
import { isISODate } from './dates';
import { NIGHT_KINDS, NIGHT_STATUSES, type NightKind, type NightStatus } from '../types/plan';

export const BACKUP_APP = 'cooking-base';
export const BACKUP_FORMAT_VERSION = 3;

export type BackupIngredient = {
  quantity: number | null;
  unit: string | null;
  name: string;
  rawText: string;
};

export type BackupCategory = {
  id: number;
  name: string;
  sortOrder: number;
  isDefault: boolean;
};

export type BackupRecipe = {
  id: number;
  categoryId: number;
  title: string;
  servings: number;
  ingredients: BackupIngredient[];
  instructions: string[];
  notes: string;
  sourceUrl: string | null;
  isFavorite: boolean;
  isTemp: boolean;
  parentId: number | null;
  tags: string[];
  photo: string | null; // the recipe photo as base64 JPEG (absent in version 1 and 2 files)
  createdAt: number;
  updatedAt: number;
};

export type BackupNight = {
  date: string;
  kind: NightKind;
  recipeId: number | null; // id inside this backup file
  label: string;
  side: string;
  status: NightStatus;
  locked: boolean;
};

export type Backup = {
  app: typeof BACKUP_APP;
  formatVersion: number;
  exportedAt: number;
  categories: BackupCategory[];
  recipes: BackupRecipe[];
  mealPlan: BackupNight[]; // absent in version 1 files
};

export type DataStats = {
  recipes: number;
  categories: number;
  favorites: number;
  temp: number;
};

export async function getDataStats(db: SQLiteDatabase): Promise<DataStats> {
  const row = await db.getFirstAsync<DataStats>(
    `SELECT
       (SELECT COUNT(*) FROM recipes) AS recipes,
       (SELECT COUNT(*) FROM categories) AS categories,
       (SELECT COUNT(*) FROM recipes WHERE isFavorite = 1) AS favorites,
       (SELECT COUNT(*) FROM recipes WHERE isTemp = 1) AS temp`,
  );
  return row ?? { recipes: 0, categories: 0, favorites: 0, temp: 0 };
}

export async function deleteTempRecipes(db: SQLiteDatabase): Promise<number> {
  const result = await db.runAsync('DELETE FROM recipes WHERE isTemp = 1');
  return result.changes;
}

// Removes every recipe (ingredients and tag links cascade). Categories stay.
export async function deleteAllRecipes(db: SQLiteDatabase): Promise<number> {
  const result = await db.runAsync('DELETE FROM recipes');
  await db.runAsync('DELETE FROM tags');
  await clearRecentlyViewed(db);
  return result.changes;
}

function parseSteps(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

// readPhoto turns a photo file name into base64 (null if the file is missing).
// Scaled TEMP copies share their parent's photo, so they don't repeat it in the file.
export async function buildBackup(
  db: SQLiteDatabase,
  readPhoto?: (file: string) => Promise<string | null>,
): Promise<Backup> {
  const categories = await db.getAllAsync<{
    id: number;
    name: string;
    sortOrder: number;
    isDefault: number;
  }>('SELECT id, name, sortOrder, isDefault FROM categories ORDER BY sortOrder, id');

  const recipeRows = await db.getAllAsync<{
    id: number;
    categoryId: number;
    title: string;
    servings: number;
    instructions: string;
    notes: string;
    sourceUrl: string | null;
    imageFile: string | null;
    isFavorite: number;
    isTemp: number;
    parentId: number | null;
    createdAt: number;
    updatedAt: number;
  }>('SELECT * FROM recipes ORDER BY id');

  const photos = new Map<number, string>();
  if (readPhoto) {
    for (const r of recipeRows) {
      if (!r.imageFile || r.isTemp === 1) continue;
      const data = await readPhoto(r.imageFile);
      if (data) photos.set(r.id, data);
    }
  }

  const ingredientRows = await db.getAllAsync<{
    recipeId: number;
    quantity: number | null;
    unit: string | null;
    name: string;
    rawText: string;
  }>('SELECT recipeId, quantity, unit, name, rawText FROM ingredients ORDER BY recipeId, position');

  const tagRows = await db.getAllAsync<{ recipeId: number; name: string }>(
    `SELECT rt.recipeId AS recipeId, t.name AS name
     FROM recipe_tags rt JOIN tags t ON t.id = rt.tagId ORDER BY rt.recipeId, t.name`,
  );

  const ingredientsByRecipe = new Map<number, BackupIngredient[]>();
  for (const { recipeId, ...ing } of ingredientRows) {
    const list = ingredientsByRecipe.get(recipeId) ?? [];
    list.push(ing);
    ingredientsByRecipe.set(recipeId, list);
  }
  const tagsByRecipe = new Map<number, string[]>();
  for (const { recipeId, name } of tagRows) {
    const list = tagsByRecipe.get(recipeId) ?? [];
    list.push(name);
    tagsByRecipe.set(recipeId, list);
  }

  const planRows = await db.getAllAsync<{
    date: string;
    kind: string;
    recipeId: number | null;
    label: string;
    side: string;
    status: string;
    locked: number;
  }>('SELECT date, kind, recipeId, label, side, status, locked FROM meal_plan ORDER BY date');

  return {
    app: BACKUP_APP,
    formatVersion: BACKUP_FORMAT_VERSION,
    exportedAt: Date.now(),
    mealPlan: planRows.map((n) => ({
      date: n.date,
      kind: n.kind as NightKind,
      recipeId: n.recipeId,
      label: n.label,
      side: n.side,
      status: n.status as NightStatus,
      locked: n.locked === 1,
    })),
    categories: categories.map((c) => ({ ...c, isDefault: c.isDefault === 1 })),
    recipes: recipeRows.map((r) => ({
      id: r.id,
      categoryId: r.categoryId,
      title: r.title,
      servings: r.servings,
      ingredients: ingredientsByRecipe.get(r.id) ?? [],
      instructions: parseSteps(r.instructions),
      notes: r.notes,
      sourceUrl: r.sourceUrl,
      isFavorite: r.isFavorite === 1,
      isTemp: r.isTemp === 1,
      parentId: r.parentId,
      tags: tagsByRecipe.get(r.id) ?? [],
      photo: photos.get(r.id) ?? null,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    })),
  };
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

// Parses and checks backup text. Throws an Error with a user-readable message.
export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That file is not a valid Cooking Base backup.');
  }
  if (!isObj(data) || data.app !== BACKUP_APP) {
    throw new Error('That file is not a Cooking Base backup.');
  }
  if (!isNum(data.formatVersion) || data.formatVersion > BACKUP_FORMAT_VERSION) {
    throw new Error('This backup was made by a newer version of Cooking Base. Update the app first.');
  }
  if (!Array.isArray(data.categories) || !Array.isArray(data.recipes)) {
    throw new Error('The backup is missing its recipes or categories.');
  }
  if (data.categories.length === 0) {
    throw new Error('The backup has no categories.');
  }

  const categoryIds = new Set<number>();
  const categoryNames = new Set<string>();
  const categories: BackupCategory[] = data.categories.map((c: unknown, i: number) => {
    if (!isObj(c) || !isNum(c.id) || !isStr(c.name) || c.name.trim() === '') {
      throw new Error(`Category #${i + 1} in the backup is damaged.`);
    }
    const key = c.name.trim().toLowerCase();
    if (categoryIds.has(c.id) || categoryNames.has(key)) {
      throw new Error(`The backup has a duplicate category: ${c.name}.`);
    }
    categoryIds.add(c.id);
    categoryNames.add(key);
    return {
      id: c.id,
      name: c.name.trim(),
      sortOrder: isNum(c.sortOrder) ? c.sortOrder : i,
      isDefault: c.isDefault === true,
    };
  });

  const recipeIds = new Set<number>();
  const recipes: BackupRecipe[] = data.recipes.map((r: unknown, i: number) => {
    if (!isObj(r) || !isNum(r.id) || !isStr(r.title) || !isNum(r.categoryId)) {
      throw new Error(`Recipe #${i + 1} in the backup is damaged.`);
    }
    if (recipeIds.has(r.id)) throw new Error(`The backup has a duplicate recipe id (${r.id}).`);
    recipeIds.add(r.id);
    if (!categoryIds.has(r.categoryId)) {
      throw new Error(`"${r.title}" points to a category that is not in the backup.`);
    }
    const ingredients: BackupIngredient[] = (Array.isArray(r.ingredients) ? r.ingredients : [])
      .filter(isObj)
      .map((ing) => ({
        quantity: isNum(ing.quantity) ? ing.quantity : null,
        unit: isStr(ing.unit) ? ing.unit : null,
        name: isStr(ing.name) ? ing.name : '',
        rawText: isStr(ing.rawText) ? ing.rawText : '',
      }));
    const now = Date.now();
    return {
      id: r.id,
      categoryId: r.categoryId,
      title: r.title,
      servings: isNum(r.servings) && r.servings > 0 ? Math.round(r.servings) : 4,
      ingredients,
      instructions: Array.isArray(r.instructions) ? r.instructions.filter(isStr) : [],
      notes: isStr(r.notes) ? r.notes : '',
      sourceUrl: isStr(r.sourceUrl) ? r.sourceUrl : null,
      isFavorite: r.isFavorite === true,
      isTemp: r.isTemp === true,
      parentId: isNum(r.parentId) ? r.parentId : null,
      tags: Array.isArray(r.tags) ? r.tags.filter(isStr) : [],
      photo: isStr(r.photo) && r.photo.length > 0 ? r.photo : null,
      createdAt: isNum(r.createdAt) ? r.createdAt : now,
      updatedAt: isNum(r.updatedAt) ? r.updatedAt : now,
    };
  });

  // Version 1 backups have no meal plan. Bad plan rows are skipped rather than failing the restore.
  const recipeIdSet = new Set(recipes.map((r) => r.id));
  const seenDates = new Set<string>();
  const mealPlan: BackupNight[] = [];
  if (Array.isArray(data.mealPlan)) {
    for (const n of data.mealPlan as unknown[]) {
      if (!isObj(n) || !isISODate(n.date) || seenDates.has(n.date)) continue;
      if (!NIGHT_KINDS.includes(n.kind as NightKind)) continue;
      seenDates.add(n.date);
      mealPlan.push({
        date: n.date,
        kind: n.kind as NightKind,
        recipeId: isNum(n.recipeId) && recipeIdSet.has(n.recipeId) ? n.recipeId : null,
        label: isStr(n.label) ? n.label : '',
        side: isStr(n.side) ? n.side : '',
        status: NIGHT_STATUSES.includes(n.status as NightStatus) ? (n.status as NightStatus) : 'planned',
        locked: n.locked === true,
      });
    }
  }

  return {
    app: BACKUP_APP,
    formatVersion: data.formatVersion,
    exportedAt: isNum(data.exportedAt) ? data.exportedAt : Date.now(),
    categories,
    recipes,
    mealPlan,
  };
}

export type RestoreResult = { recipes: number; categories: number };

// Replaces everything in the app with the backup, all-or-nothing.
// savePhoto stores one base64 photo as a file and returns its file name (null if it can't).
export async function restoreBackup(
  db: SQLiteDatabase,
  backup: Backup,
  savePhoto?: (base64: string) => string | null,
): Promise<RestoreResult> {
  // Photo files are written first; if the restore then fails they are cleaned up at next launch.
  const photoFiles = new Map<number, string>();
  if (savePhoto) {
    for (const r of backup.recipes) {
      const name = r.photo ? savePhoto(r.photo) : null;
      if (name) photoFiles.set(r.id, name);
    }
  }

  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.runAsync('DELETE FROM meal_plan');
    await txn.runAsync('DELETE FROM recipes');
    await txn.runAsync('DELETE FROM tags');
    await txn.runAsync('DELETE FROM categories');
    await clearRecentlyViewed(txn); // ids change on restore, so old history would point at the wrong recipes

    const categoryMap = new Map<number, number>();
    for (const c of backup.categories) {
      const res = await txn.runAsync(
        'INSERT INTO categories (name, sortOrder, isDefault) VALUES (?, ?, ?)',
        c.name,
        c.sortOrder,
        c.isDefault ? 1 : 0,
      );
      categoryMap.set(c.id, res.lastInsertRowId);
    }

    const recipeMap = new Map<number, number>();
    const tagMap = new Map<string, number>();
    for (const r of backup.recipes) {
      const res = await txn.runAsync(
        `INSERT INTO recipes (categoryId, title, servings, instructions, notes, sourceUrl, imageFile,
           isFavorite, isTemp, parentId, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        categoryMap.get(r.categoryId) as number,
        r.title,
        r.servings,
        JSON.stringify(r.instructions),
        r.notes,
        r.sourceUrl,
        photoFiles.get(r.id) ?? null,
        r.isFavorite ? 1 : 0,
        r.isTemp ? 1 : 0,
        r.createdAt,
        r.updatedAt,
      );
      const newId = res.lastInsertRowId;
      recipeMap.set(r.id, newId);

      for (const [position, ing] of r.ingredients.entries()) {
        await txn.runAsync(
          'INSERT INTO ingredients (recipeId, position, quantity, unit, name, rawText) VALUES (?, ?, ?, ?, ?, ?)',
          newId,
          position,
          ing.quantity,
          ing.unit,
          ing.name,
          ing.rawText,
        );
      }

      for (const rawTag of new Set(r.tags.map((t) => t.trim()).filter(Boolean))) {
        const tagKey = rawTag.toLowerCase();
        let tagId = tagMap.get(tagKey);
        if (tagId === undefined) {
          const t = await txn.runAsync('INSERT INTO tags (name) VALUES (?)', rawTag);
          tagId = t.lastInsertRowId;
          tagMap.set(tagKey, tagId);
        }
        await txn.runAsync(
          'INSERT OR IGNORE INTO recipe_tags (recipeId, tagId) VALUES (?, ?)',
          newId,
          tagId,
        );
      }
    }

    // Second pass: parents can appear after their children.
    for (const r of backup.recipes) {
      const parent = r.parentId === null ? undefined : recipeMap.get(r.parentId);
      if (parent !== undefined) {
        await txn.runAsync(
          'UPDATE recipes SET parentId = ? WHERE id = ?',
          parent,
          recipeMap.get(r.id) as number,
        );
        // A TEMP copy shares its parent's photo.
        const inherited = r.isTemp && !photoFiles.has(r.id) ? photoFiles.get(r.parentId as number) : undefined;
        if (inherited) {
          await txn.runAsync(
            'UPDATE recipes SET imageFile = ? WHERE id = ?',
            inherited,
            recipeMap.get(r.id) as number,
          );
        }
      }
    }

    for (const n of backup.mealPlan) {
      await txn.runAsync(
        'INSERT INTO meal_plan (date, kind, recipeId, label, side, status, locked) VALUES (?, ?, ?, ?, ?, ?, ?)',
        n.date,
        n.kind,
        n.recipeId === null ? null : recipeMap.get(n.recipeId) ?? null,
        n.label,
        n.side,
        n.status,
        n.locked ? 1 : 0,
      );
    }
  });
  return { recipes: backup.recipes.length, categories: backup.categories.length };
}
