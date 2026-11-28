import { addDays, formatDay, formatRange, weekdayShort } from './dates';
import type { PlanNight } from '../types/plan';

// What a night is called on screen and in shared text.
export function nightTitle(n: PlanNight | undefined): string {
  if (!n) return '';
  switch (n.kind) {
    case 'leftovers':
      return 'Leftovers';
    case 'out':
      return 'Eating out';
    case 'easy':
      return n.label || 'Easy dinner';
    case 'recipe':
      return (n.recipeTitle ?? n.label).replace(/\s*\(TEMP\)\s*$/, '') || 'Recipe';
  }
}

export function isRecipeDeleted(n: PlanNight): boolean {
  return n.kind === 'recipe' && n.recipeId === null;
}

function line(n: PlanNight | undefined): string {
  if (!n) return '—';
  const side = n.side.trim() ? ` (with ${n.side.trim()})` : '';
  return `${nightTitle(n)}${side}`;
}

export function planHeading(start: string, days = 14): string {
  return `Dinner plan: ${formatRange(start, addDays(start, days - 1))}`;
}

// Plain text for Messages / email.
export function buildPlanText(start: string, nights: Map<string, PlanNight>, days = 14): string {
  const out: string[] = [planHeading(start, days)];
  for (let i = 0; i < days; i++) {
    if (i % 7 === 0) out.push('', `WEEK ${i / 7 + 1}`);
    const date = addDays(start, i);
    out.push(`${formatDay(date)}: ${line(nights.get(date))}`);
  }
  out.push('', 'Shared from Cooking Base');
  return out.join('\n');
}

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Printer-friendly page for Print and PDF.
export function buildPlanHtml(start: string, nights: Map<string, PlanNight>, days = 14): string {
  const weeks: string[] = [];
  for (let w = 0; w * 7 < days; w++) {
    const rows: string[] = [];
    for (let i = w * 7; i < Math.min(days, w * 7 + 7); i++) {
      const date = addDays(start, i);
      const n = nights.get(date);
      const side = n && n.side.trim() ? `<span class="side">with ${esc(n.side.trim())}</span>` : '';
      rows.push(
        `<tr><td class="day">${esc(weekdayShort(date))}</td><td class="date">${esc(
          formatDay(date).slice(4),
        )}</td><td class="meal">${n ? esc(nightTitle(n)) : '&mdash;'}${side}</td></tr>`,
      );
    }
    weeks.push(`<h2>WEEK ${w + 1}</h2><table>${rows.join('')}</table>`);
  }
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
  body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #2B211B; margin: 36px; line-height: 1.4; }
  h1 { font-size: 26px; margin: 0 0 4px; }
  h2 { font-size: 13px; letter-spacing: 1px; color: #D9622B; margin: 24px 0 6px; border-bottom: 1px solid #EADBCB; padding-bottom: 4px; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 8px 6px; border-bottom: 1px solid #F1E6D8; font-size: 16px; vertical-align: top; }
  .day { width: 50px; font-weight: 700; }
  .date { width: 80px; color: #7A6A5F; }
  .side { display: block; color: #7A6A5F; font-size: 13px; }
  .footer { margin-top: 30px; color: #7A6A5F; font-size: 12px; }
</style></head><body>
<h1>${esc(planHeading(start, days))}</h1>
${weeks.join('')}
<div class="footer">Shared from Cooking Base</div>
</body></html>`;
}

export function planPdfFileName(start: string): string {
  return `Dinner Plan ${start}.pdf`;
}
