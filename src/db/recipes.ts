import type { SQLiteDatabase } from 'expo-sqlite';

import { forgetRecipeViewed, listRecentlyViewedIds } from './recent';
import type { IngredientInput, Recipe, RecipeInput, RecipeSummary } from '../types/recipe';

type RecipeRow = {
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
};

type IngredientRow = {
  quantity: number | null;
  unit: string | null;
  name: string;
  rawText: string;
};

function parseSteps(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

async function insertIngredients(
  db: SQLiteDatabase,
  recipeId: number,
  ingredients: IngredientInput[],
): Promise<void> {
  for (const [position, ing] of ingredients.entries()) {
    await db.runAsync(
      'INSERT INTO ingredients (recipeId, position, quantity, unit, name, rawText) VALUES (?, ?, ?, ?, ?, ?)',
      recipeId,
      position,
      ing.quantity,
      ing.unit,
      ing.name,
      ing.rawText,
    );
  }
}

export type RecipeExtras = { isTemp?: boolean; parentId?: number | null };

export async function createRecipe(
  db: SQLiteDatabase,
  input: RecipeInput,
  extras: RecipeExtras = {},
): Promise<number> {
  let id = 0;
  const now = Date.now();
  await db.withExclusiveTransactionAsync(async (txn) => {
    const result = await txn.runAsync(
      `INSERT INTO recipes (categoryId, title, servings, instructions, notes, sourceUrl, imageFile, isTemp, parentId, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.categoryId,
      input.title,
      input.servings,
      JSON.stringify(input.instructions),
      input.notes,
      input.sourceUrl,
      input.imageFile ?? null,
      extras.isTemp ? 1 : 0,
      extras.parentId ?? null,
      now,
      now,
    );
    id = result.lastInsertRowId;
    await insertIngredients(txn, id, input.ingredients);
  });
  return id;
}

export async function updateRecipe(
  db: SQLiteDatabase,
  id: number,
  input: RecipeInput,
): Promise<void> {
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.runAsync(
      `UPDATE recipes SET categoryId = ?, title = ?, servings = ?, instructions = ?,
         notes = ?, sourceUrl = ?, updatedAt = ? WHERE id = ?`,
      input.categoryId,
      input.title,
      input.servings,
      JSON.stringify(input.instructions),
      input.notes,
      input.sourceUrl,
      Date.now(),
      id,
    );
    // undefined = leave the photo alone; null = remove it.
    if (input.imageFile !== undefined) {
      await txn.runAsync('UPDATE recipes SET imageFile = ? WHERE id = ?', input.imageFile, id);
    }
    await txn.runAsync('DELETE FROM ingredients WHERE recipeId = ?', id);
    await insertIngredients(txn, id, input.ingredients);
  });
}

export async function deleteRecipe(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM recipes WHERE id = ?', id);
  await forgetRecipeViewed(db, id);
}

export async function getRecipe(db: SQLiteDatabase, id: number): Promise<Recipe | null> {
  const row = await db.getFirstAsync<RecipeRow>('SELECT * FROM recipes WHERE id = ?', id);
  if (!row) return null;

  const ingredients = await db.getAllAsync<IngredientRow>(
    'SELECT quantity, unit, name, rawText FROM ingredients WHERE recipeId = ? ORDER BY position',
    id,
  );

  return {
    id: row.id,
    categoryId: row.categoryId,
    title: row.title,
    servings: row.servings,
    ingredients,
    instructions: parseSteps(row.instructions),
    notes: row.notes,
    sourceUrl: row.sourceUrl,
    imageFile: row.imageFile,
    isFavorite: row.isFavorite === 1,
    isTemp: row.isTemp === 1,
    parentId: row.parentId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function recipeKey(categoryId: number, title: string): string {
  return `${categoryId}|${title.trim().toLowerCase()}`;
}

// Every saved recipe as a "categoryId|title" key, used to skip duplicates on import.
export async function listRecipeKeys(db: SQLiteDatabase): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ categoryId: number; title: string }>(
    'SELECT categoryId, title FROM recipes',
  );
  return new Set(rows.map((r) => recipeKey(r.categoryId, r.title)));
}

export async function listRecipesByCategory(
  db: SQLiteDatabase,
  categoryId: number,
): Promise<RecipeSummary[]> {
  const rows = await db.getAllAsync<{
    id: number;
    title: string;
    servings: number;
    isFavorite: number;
    imageFile: string | null;
  }>(
    'SELECT id, title, servings, isFavorite, imageFile FROM recipes WHERE categoryId = ? ORDER BY title COLLATE NOCASE',
    categoryId,
  );
  return rows.map((r) => ({ ...r, isFavorite: r.isFavorite === 1 }));
}

export type RecipeListItem = {
  id: number;
  title: string;
  servings: number;
  isFavorite: boolean;
  imageFile: string | null;
  categoryName?: string; // left out where the list is already inside one category
};

type ListRow = Omit<RecipeListItem, 'isFavorite'> & { isFavorite: number };

const toListItem = (r: ListRow): RecipeListItem => ({ ...r, isFavorite: r.isFavorite === 1 });

export async function setFavorite(db: SQLiteDatabase, id: number, favorite: boolean): Promise<void> {
  await db.runAsync('UPDATE recipes SET isFavorite = ? WHERE id = ?', favorite ? 1 : 0, id);
}

// Newest first. Scaled TEMP copies are left out.
export async function listRecentRecipes(db: SQLiteDatabase, limit = 8): Promise<RecipeListItem[]> {
  const rows = await db.getAllAsync<ListRow>(
    `SELECT r.id, r.title, r.servings, r.isFavorite, r.imageFile, c.name AS categoryName
     FROM recipes r JOIN categories c ON c.id = r.categoryId
     WHERE r.isTemp = 0 ORDER BY r.createdAt DESC, r.id DESC LIMIT ?`,
    limit,
  );
  return rows.map(toListItem);
}

export type SearchOptions = {
  query?: string;
  favoritesOnly?: boolean;
  tags?: string[]; // recipe must have every one of these
  noPhotoOnly?: boolean; // only recipes without a photo (scaled TEMP copies are left out)
};

const likeEscape = (s: string) => `%${s.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

// Every word of the query must appear in the title, ingredients, notes, category
// or tags. Favorites and tag filters narrow the result further.
export async function searchRecipes(
  db: SQLiteDatabase,
  { query = '', favoritesOnly = false, tags = [], noPhotoOnly = false }: SearchOptions,
): Promise<RecipeListItem[]> {
  const terms = query.trim().split(/\s+/).filter(Boolean).slice(0, 8);
  const where: string[] = [];
  const params: (string | number)[] = [];

  for (const term of terms) {
    const like = likeEscape(term);
    where.push(`(
      r.title LIKE ? ESCAPE '\\' OR r.notes LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM ingredients i WHERE i.recipeId = r.id AND i.rawText LIKE ? ESCAPE '\\')
      OR EXISTS (SELECT 1 FROM recipe_tags rt JOIN tags t ON t.id = rt.tagId
                 WHERE rt.recipeId = r.id AND t.name LIKE ? ESCAPE '\\')
    )`);
    params.push(like, like, like, like, like);
  }
  if (favoritesOnly) where.push('r.isFavorite = 1');
  if (noPhotoOnly) where.push('r.imageFile IS NULL AND r.isTemp = 0');
  for (const tag of tags) {
    where.push(`EXISTS (SELECT 1 FROM recipe_tags rt JOIN tags t ON t.id = rt.tagId
                        WHERE rt.recipeId = r.id AND t.name = ? COLLATE NOCASE)`);
    params.push(tag);
  }

  // Title matches first, then alphabetical.
  const titleLike = terms.length > 0 ? likeEscape(terms[0]) : '%';
  const rows = await db.getAllAsync<ListRow>(
    `SELECT r.id, r.title, r.servings, r.isFavorite, r.imageFile, c.name AS categoryName
     FROM recipes r JOIN categories c ON c.id = r.categoryId
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY CASE WHEN r.title LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END, r.title COLLATE NOCASE
     LIMIT 200`,
    ...params,
    titleLike,
  );
  return rows.map(toListItem);
}

// Most recently opened recipes (newest first). Deleted recipes and TEMP copies are skipped.
export async function listRecentlyViewedRecipes(
  db: SQLiteDatabase,
  limit = 3,
): Promise<RecipeListItem[]> {
  const ids = await listRecentlyViewedIds(db);
  if (ids.length === 0) return [];
  const rows = await db.getAllAsync<ListRow>(
    `SELECT r.id, r.title, r.servings, r.isFavorite, r.imageFile, c.name AS categoryName
     FROM recipes r JOIN categories c ON c.id = r.categoryId
     WHERE r.isTemp = 0 AND r.id IN (${ids.map(() => '?').join(',')})`,
    ...ids,
  );
  const byId = new Map(rows.map((r) => [r.id, toListItem(r)]));
  return ids.flatMap((id) => byId.get(id) ?? []).slice(0, limit);
}

// ---- Photos ----

export async function setRecipeImage(db: SQLiteDatabase, id: number, file: string | null): Promise<void> {
  await db.runAsync('UPDATE recipes SET imageFile = ? WHERE id = ?', file, id);
}

export type PhotoCandidate = { id: number; title: string; sourceUrl: string };

// Recipes that have a saved source link but no photo yet (TEMP copies are skipped).
export async function listRecipesNeedingPhotos(db: SQLiteDatabase): Promise<PhotoCandidate[]> {
  const rows = await db.getAllAsync<{ id: number; title: string; sourceUrl: string }>(
    `SELECT id, title, sourceUrl FROM recipes
      WHERE imageFile IS NULL AND isTemp = 0 AND sourceUrl IS NOT NULL AND TRIM(sourceUrl) <> ''
      ORDER BY title COLLATE NOCASE`,
  );
  return rows;
}

export async function countRecipesWithoutPhotos(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM recipes WHERE imageFile IS NULL AND isTemp = 0',
  );
  return row?.n ?? 0;
}

// Every photo file name that some recipe still points to.
export async function listUsedImageFiles(db: SQLiteDatabase): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ imageFile: string }>(
    'SELECT DISTINCT imageFile FROM recipes WHERE imageFile IS NOT NULL',
  );
  return new Set(rows.map((r) => r.imageFile));
}
