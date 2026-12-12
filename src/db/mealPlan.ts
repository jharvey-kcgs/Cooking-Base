import type { SQLiteDatabase } from 'expo-sqlite';

import { addDays, daysBetween, isISODate, nextSunday, windowDates } from '../services/dates';
import { suggestNights, type Candidate } from '../services/mealSuggest';
import {
  NIGHT_KINDS,
  NIGHT_STATUSES,
  type NightKind,
  type NightStatus,
  type PlanNight,
} from '../types/plan';
import { getSetting, setSetting } from './settings';

export const PLAN_DAYS = 14;
const START_KEY = 'planStart';
const CATEGORY_KEY = 'planCategoryId';
const OUT_KEY = 'planOutPerWeek';
const EASY_KEY = 'planEasyMeals';

type Row = {
  date: string;
  kind: string;
  recipeId: number | null;
  label: string;
  side: string;
  status: string;
  locked: number;
  recipeTitle: string | null;
  recipeImage: string | null;
};

function toNight(r: Row): PlanNight {
  return {
    date: r.date,
    kind: NIGHT_KINDS.includes(r.kind as NightKind) ? (r.kind as NightKind) : 'easy',
    recipeId: r.recipeId,
    label: r.label,
    side: r.side,
    status: NIGHT_STATUSES.includes(r.status as NightStatus) ? (r.status as NightStatus) : 'planned',
    locked: r.locked === 1,
    recipeTitle: r.recipeTitle,
    recipeImage: r.recipeImage,
  };
}

// ---- Window ----

// If the saved two weeks are over, roll forward in 14-day steps so the plan
// always shows the window that contains today (or the next one).
export function rollWindowStart(saved: string, today: string): string {
  if (daysBetween(saved, today) < PLAN_DAYS) return saved;
  const steps = Math.floor(daysBetween(saved, today) / PLAN_DAYS);
  return addDays(saved, steps * PLAN_DAYS);
}

export async function getPlanStart(db: SQLiteDatabase, today: string): Promise<string> {
  const saved = await getSetting(db, START_KEY);
  if (isISODate(saved)) return rollWindowStart(saved, today);
  return nextSunday(today);
}

export function setPlanStart(db: SQLiteDatabase, start: string): Promise<void> {
  return setSetting(db, START_KEY, start);
}

// ---- Settings ----

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

// The saved category if it still exists, else the one that looks like "Entrée", else null (= all).
export async function getPlanCategoryId(db: SQLiteDatabase): Promise<number | null> {
  const cats = await db.getAllAsync<{ id: number; name: string }>(
    'SELECT id, name FROM categories ORDER BY sortOrder, id',
  );
  const saved = await getSetting(db, CATEGORY_KEY);
  if (saved === 'all') return null;
  const savedId = saved === null ? NaN : Number(saved);
  if (cats.some((c) => c.id === savedId)) return savedId;
  return cats.find((c) => normalize(c.name).startsWith('entr'))?.id ?? null;
}

export function setPlanCategoryId(db: SQLiteDatabase, id: number | null): Promise<void> {
  return setSetting(db, CATEGORY_KEY, id === null ? 'all' : String(id));
}

export async function getOutPerWeek(db: SQLiteDatabase): Promise<number> {
  const saved = await getSetting(db, OUT_KEY);
  const n = saved === null ? NaN : Number(saved);
  return Number.isInteger(n) && n >= 0 && n <= 3 ? n : 1;
}

export function setOutPerWeek(db: SQLiteDatabase, n: number): Promise<void> {
  return setSetting(db, OUT_KEY, String(Math.max(0, Math.min(3, Math.round(n)))));
}

// ---- Easy meals (remembered, reusable, unlimited) ----

export async function listEasyMeals(db: SQLiteDatabase): Promise<string[]> {
  try {
    const parsed: unknown = JSON.parse((await getSetting(db, EASY_KEY)) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

export async function rememberEasyMeal(db: SQLiteDatabase, name: string): Promise<void> {
  const clean = name.trim();
  if (!clean) return;
  const rest = (await listEasyMeals(db)).filter((m) => m.toLowerCase() !== clean.toLowerCase());
  await setSetting(db, EASY_KEY, JSON.stringify([clean, ...rest].slice(0, 30)));
}

export async function forgetEasyMeal(db: SQLiteDatabase, name: string): Promise<void> {
  const rest = (await listEasyMeals(db)).filter((m) => m !== name);
  await setSetting(db, EASY_KEY, JSON.stringify(rest));
}

// ---- Nights ----

export async function getPlanRange(
  db: SQLiteDatabase,
  start: string,
  days = PLAN_DAYS,
): Promise<Map<string, PlanNight>> {
  const end = addDays(start, days - 1);
  const rows = await db.getAllAsync<Row>(
    `SELECT m.date, m.kind, m.recipeId, m.label, m.side, m.status, m.locked, r.title AS recipeTitle, r.imageFile AS recipeImage
       FROM meal_plan m LEFT JOIN recipes r ON r.id = m.recipeId
      WHERE m.date >= ? AND m.date <= ? ORDER BY m.date`,
    start,
    end,
  );
  return new Map(rows.map((r) => [r.date, toNight(r)]));
}

export type NightChoice =
  | { kind: 'recipe'; recipeId: number; title: string }
  | { kind: 'leftovers' }
  | { kind: 'out' }
  | { kind: 'easy'; label: string };

// Puts a meal on a night. A new meal starts as "planned" with no side; lock is kept.
export async function setNight(db: SQLiteDatabase, date: string, choice: NightChoice): Promise<void> {
  const recipeId = choice.kind === 'recipe' ? choice.recipeId : null;
  const label = choice.kind === 'recipe' ? choice.title : choice.kind === 'easy' ? choice.label.trim() : '';
  await db.runAsync(
    `INSERT INTO meal_plan (date, kind, recipeId, label, side, status, locked)
     VALUES (?, ?, ?, ?, '', 'planned', 0)
     ON CONFLICT(date) DO UPDATE SET kind = excluded.kind, recipeId = excluded.recipeId,
       label = excluded.label, side = '', status = 'planned'`,
    date,
    choice.kind,
    recipeId,
    label,
  );
  if (choice.kind === 'easy') await rememberEasyMeal(db, label);
}

export async function clearNight(db: SQLiteDatabase, date: string): Promise<void> {
  await db.runAsync('DELETE FROM meal_plan WHERE date = ?', date);
}

export async function setSide(db: SQLiteDatabase, date: string, side: string): Promise<void> {
  await db.runAsync('UPDATE meal_plan SET side = ? WHERE date = ?', side.trim(), date);
}

export async function setStatus(db: SQLiteDatabase, date: string, status: NightStatus): Promise<void> {
  await db.runAsync('UPDATE meal_plan SET status = ? WHERE date = ?', status, date);
}

export async function setLocked(db: SQLiteDatabase, date: string, locked: boolean): Promise<void> {
  await db.runAsync('UPDATE meal_plan SET locked = ? WHERE date = ?', locked ? 1 : 0, date);
}

// ---- Last made ----

// recipeId -> most recent night marked "made".
export async function getLastMadeMap(db: SQLiteDatabase): Promise<Map<number, string>> {
  const rows = await db.getAllAsync<{ recipeId: number; last: string }>(
    `SELECT recipeId, MAX(date) AS last FROM meal_plan
      WHERE status = 'made' AND recipeId IS NOT NULL GROUP BY recipeId`,
  );
  return new Map(rows.map((r) => [r.recipeId, r.last]));
}

export async function getLastMade(db: SQLiteDatabase, recipeId: number): Promise<string | null> {
  const row = await db.getFirstAsync<{ last: string | null }>(
    "SELECT MAX(date) AS last FROM meal_plan WHERE status = 'made' AND recipeId = ?",
    recipeId,
  );
  return row?.last ?? null;
}

// ---- Suggestions ----

export type PlanFilters = {
  categoryId: number | null; // null = every category
  favoritesOnly?: boolean;
  tags?: string[]; // recipe needs at least one of these
};

export async function listPlanCandidates(db: SQLiteDatabase, filters: PlanFilters): Promise<Candidate[]> {
  const where = ['r.isTemp = 0'];
  const args: (string | number)[] = [];
  if (filters.categoryId !== null) {
    where.push('r.categoryId = ?');
    args.push(filters.categoryId);
  }
  if (filters.favoritesOnly) where.push('r.isFavorite = 1');
  const tags = (filters.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean);
  if (tags.length > 0) {
    where.push(
      `r.id IN (SELECT rt.recipeId FROM recipe_tags rt JOIN tags t ON t.id = rt.tagId
                 WHERE lower(t.name) IN (${tags.map(() => '?').join(',')}))`,
    );
    args.push(...tags);
  }
  const rows = await db.getAllAsync<{ id: number; title: string; isFavorite: number }>(
    `SELECT r.id, r.title, r.isFavorite FROM recipes r WHERE ${where.join(' AND ')}`,
    ...args,
  );
  const made = await getLastMadeMap(db);
  const skipped = await db.getAllAsync<{ recipeId: number; last: string }>(
    `SELECT recipeId, MAX(date) AS last FROM meal_plan
      WHERE status = 'skipped' AND recipeId IS NOT NULL GROUP BY recipeId`,
  );
  const skippedMap = new Map(skipped.map((s) => [s.recipeId, s.last]));
  return rows.map((r) => {
    const lastMade = made.get(r.id) ?? null;
    const lastSkipped = skippedMap.get(r.id);
    return {
      id: r.id,
      title: r.title,
      isFavorite: r.isFavorite === 1,
      lastMade,
      skippedRecently: lastSkipped !== undefined && (lastMade === null || lastSkipped > lastMade),
    };
  });
}

export type ApplyOptions = {
  start: string;
  today: string;
  mode: 'fill' | 'redo'; // fill = empty nights only; redo = also replace unlocked planned nights
  filters: PlanFilters;
  outPerWeek: number;
  rng?: () => number;
};

// Fills the window with suggestions. Never touches past nights, locked nights,
// or nights already marked made/skipped. Returns how many nights were written.
export async function applySuggestions(db: SQLiteDatabase, opts: ApplyOptions): Promise<number> {
  const all = windowDates(opts.start, PLAN_DAYS);
  const existing = await getPlanRange(db, opts.start);
  const open = all.filter((d) => {
    if (d < opts.today) return false;
    const n = existing.get(d);
    if (!n) return true;
    return opts.mode === 'redo' && !n.locked && n.status === 'planned';
  });
  if (open.length === 0) return 0;

  const openSet = new Set(open);
  const staying = [...existing.values()].filter((n) => !openSet.has(n.date));
  const candidates = await listPlanCandidates(db, opts.filters);
  const picks = suggestNights({
    windowStart: opts.start,
    dates: open,
    candidates,
    usedRecipeIds: staying.flatMap((n) => (n.recipeId === null ? [] : [n.recipeId])),
    existingOutByDate: staying.filter((n) => n.kind === 'out').map((n) => n.date),
    outPerWeek: opts.outPerWeek,
    rng: opts.rng,
  });

  await db.withExclusiveTransactionAsync(async (txn) => {
    for (const d of open) await txn.runAsync('DELETE FROM meal_plan WHERE date = ?', d);
    for (const p of picks) {
      await txn.runAsync(
        `INSERT INTO meal_plan (date, kind, recipeId, label, side, status, locked)
         VALUES (?, ?, ?, ?, '', 'planned', 0)`,
        p.date,
        p.kind,
        p.kind === 'recipe' ? p.recipeId : null,
        p.kind === 'recipe' ? p.title : '',
      );
    }
  });
  return picks.length;
}
