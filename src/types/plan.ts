// What goes on a dinner night in the meal plan.
export type NightKind = 'recipe' | 'leftovers' | 'out' | 'easy';
export type NightStatus = 'planned' | 'made' | 'skipped';

export const NIGHT_KINDS: NightKind[] = ['recipe', 'leftovers', 'out', 'easy'];
export const NIGHT_STATUSES: NightStatus[] = ['planned', 'made', 'skipped'];

export type PlanNight = {
  date: string; // YYYY-MM-DD, one dinner per day
  kind: NightKind;
  recipeId: number | null; // null if the recipe was deleted
  label: string; // recipe title when it was planned, or the easy-meal name
  side: string; // optional, typed by the user (never suggested)
  status: NightStatus;
  locked: boolean;
  recipeTitle: string | null; // the recipe's current title, if it still exists
  recipeImage?: string | null; // the recipe's photo file name, if it has one
};
