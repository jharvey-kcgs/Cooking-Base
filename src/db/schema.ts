import type { SQLiteDatabase } from 'expo-sqlite';

export const DB_NAME = 'cooking-base.db';

// Bump this and add an `if (version === N)` block in migrateDb for every schema change.
const DATABASE_VERSION = 3;

export const DEFAULT_CATEGORIES = [
  'Breakfast',
  'Dessert',
  'Entrée',
  'Vegetables',
  'Marinade/Sauce',
];

export const SCHEMA_V1 = `
CREATE TABLE categories (
  id INTEGER PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  sortOrder INTEGER NOT NULL DEFAULT 0,
  isDefault INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE recipes (
  id INTEGER PRIMARY KEY NOT NULL,
  categoryId INTEGER NOT NULL REFERENCES categories(id),
  title TEXT NOT NULL,
  servings INTEGER NOT NULL DEFAULT 4,
  instructions TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  sourceUrl TEXT,
  isFavorite INTEGER NOT NULL DEFAULT 0,
  isTemp INTEGER NOT NULL DEFAULT 0,
  parentId INTEGER REFERENCES recipes(id) ON DELETE SET NULL,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL
);
CREATE INDEX idx_recipes_category ON recipes(categoryId);

CREATE TABLE ingredients (
  id INTEGER PRIMARY KEY NOT NULL,
  recipeId INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  quantity REAL,
  unit TEXT,
  name TEXT NOT NULL,
  rawText TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_ingredients_recipe ON ingredients(recipeId);

CREATE TABLE tags (
  id INTEGER PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE recipe_tags (
  recipeId INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  tagId INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (recipeId, tagId)
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);
`;

// v2: dinner meal plan. One row per planned night (date is the primary key).
// recipeId goes NULL if the recipe is deleted; label keeps the title so the plan still reads.
export const SCHEMA_V2 = `
CREATE TABLE meal_plan (
  date TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  recipeId INTEGER REFERENCES recipes(id) ON DELETE SET NULL,
  label TEXT NOT NULL DEFAULT '',
  side TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'planned',
  locked INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_meal_plan_recipe ON meal_plan(recipeId);
`;

// v3: one optional photo per recipe. Only the file name is stored (the file lives in
// the app's "photos" folder), because the app's folder path can change between updates.
export const SCHEMA_V3 = `
ALTER TABLE recipes ADD COLUMN imageFile TEXT;
`;

export async function migrateDb(db: SQLiteDatabase): Promise<void> {
  // Foreign keys are a per-connection setting, so this runs on every launch.
  await db.execAsync('PRAGMA foreign_keys = ON;');

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  if (version >= DATABASE_VERSION) return;

  if (version === 0) {
    await db.execAsync("PRAGMA journal_mode = 'wal';");
    await db.withExclusiveTransactionAsync(async (txn) => {
      await txn.execAsync(SCHEMA_V1);
      for (const [index, name] of DEFAULT_CATEGORIES.entries()) {
        await txn.runAsync(
          'INSERT INTO categories (name, sortOrder, isDefault) VALUES (?, ?, 1)',
          name,
          index,
        );
      }
    });
    version = 1;
  }

  if (version === 1) {
    await db.withExclusiveTransactionAsync(async (txn) => {
      await txn.execAsync(SCHEMA_V2);
    });
    version = 2;
  }

  if (version === 2) {
    await db.withExclusiveTransactionAsync(async (txn) => {
      await txn.execAsync(SCHEMA_V3);
    });
    version = 3;
  }

  await db.execAsync(`PRAGMA user_version = ${DATABASE_VERSION}`);
}
