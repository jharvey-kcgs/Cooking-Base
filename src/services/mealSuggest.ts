import { daysBetween, weekdayIndex } from './dates';

// What the suggestion engine knows about one recipe.
export type Candidate = {
  id: number;
  title: string;
  isFavorite: boolean;
  lastMade: string | null; // last night marked "made", YYYY-MM-DD
  skippedRecently: boolean; // planned and skipped since it was last made
};

export type SuggestedNight =
  | { date: string; kind: 'recipe'; recipeId: number; title: string }
  | { date: string; kind: 'out' };

export type SuggestInput = {
  windowStart: string;
  dates: string[]; // the nights to fill, any order
  candidates: Candidate[];
  usedRecipeIds: number[]; // recipes already planned elsewhere in this window
  existingOutByDate: string[]; // 'out' nights that are staying (locked or kept)
  outPerWeek: number; // 0-3
  rng?: () => number;
};

// Eating-out nights prefer Friday, then Saturday, then Thursday...
const OUT_WEEKDAY_ORDER = [5, 6, 4, 0, 3, 2, 1];

function shuffle<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Lower group = comes first.
//   0: skipped since last made (you wanted it but didn't get to it)
//   1: never made
//   2: made before, oldest first
function rankKey(c: Candidate): [number, string] {
  if (c.skippedRecently) return [0, c.lastMade ?? ''];
  if (c.lastMade === null) return [1, ''];
  return [2, c.lastMade];
}

export function rankCandidates(candidates: Candidate[], rng: () => number): Candidate[] {
  // Shuffle first so ties come out in a different order each time, then stable-sort.
  return shuffle(candidates, rng).sort((a, b) => {
    const [ga, da] = rankKey(a);
    const [gb, db] = rankKey(b);
    if (ga !== gb) return ga - gb;
    if (da !== db) return da < db ? -1 : 1;
    if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
    return 0;
  });
}

// Picks recipes that haven't been made for the longest time (looking at all
// history), gives each week its eating-out night(s), and never repeats a recipe
// within the window unless there are not enough recipes to go around.
export function suggestNights(input: SuggestInput): SuggestedNight[] {
  const rng = input.rng ?? Math.random;
  const outPerWeek = Math.max(0, Math.min(3, Math.round(input.outPerWeek)));
  const dates = [...input.dates].sort();
  const result: SuggestedNight[] = [];
  const outDates = new Set<string>();

  // 1. Eating-out nights, week by week (weeks counted from the window start).
  if (outPerWeek > 0) {
    const weeks = new Map<number, string[]>();
    for (const date of dates) {
      const week = Math.floor(daysBetween(input.windowStart, date) / 7);
      weeks.set(week, [...(weeks.get(week) ?? []), date]);
    }
    for (const [week, weekDates] of weeks) {
      const alreadyOut = input.existingOutByDate.filter(
        (d) => Math.floor(daysBetween(input.windowStart, d) / 7) === week,
      ).length;
      const need = outPerWeek - alreadyOut;
      // Don't turn a nearly-full week into eating out; need at least a few open nights.
      if (need <= 0 || weekDates.length <= need + 1) continue;
      const preferred = [...weekDates].sort(
        (a, b) => OUT_WEEKDAY_ORDER.indexOf(weekdayIndex(a)) - OUT_WEEKDAY_ORDER.indexOf(weekdayIndex(b)),
      );
      for (const date of preferred.slice(0, need)) outDates.add(date);
    }
  }
  for (const date of dates) if (outDates.has(date)) result.push({ date, kind: 'out' });

  // 2. Recipes for everything else.
  const recipeDates = dates.filter((d) => !outDates.has(d));
  if (recipeDates.length > 0 && input.candidates.length > 0) {
    const used = new Set(input.usedRecipeIds);
    const fresh = rankCandidates(input.candidates.filter((c) => !used.has(c.id)), rng);
    const reused = rankCandidates(input.candidates.filter((c) => used.has(c.id)), rng);
    const pool = [...fresh, ...reused];
    const chosen: Candidate[] = [];
    for (let i = 0; i < recipeDates.length; i++) chosen.push(pool[i % pool.length]);
    // Which night gets which recipe is random; which recipes get picked is not.
    const order = shuffle(chosen, rng);
    // Avoid the same recipe on back-to-back nights when it can be helped.
    for (let i = 1; i < order.length; i++) {
      if (order[i].id === order[i - 1].id) {
        const swap = order.findIndex((c, j) => j > i && c.id !== order[i].id);
        if (swap > -1) [order[i], order[swap]] = [order[swap], order[i]];
      }
    }
    recipeDates.forEach((date, i) =>
      result.push({ date, kind: 'recipe', recipeId: order[i].id, title: order[i].title }),
    );
  }

  return result.sort((a, b) => (a.date < b.date ? -1 : 1));
}

