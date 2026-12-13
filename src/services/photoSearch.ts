// "Find a photo online": the address of an image search for a recipe, opened in the
// phone's browser. The app itself sends nothing; the person picks and saves a picture there.
export function photoSearchUrl(title: string): string {
  const name = title.replace(/\s*\(TEMP\)\s*$/, '').replace(/\s+/g, ' ').trim();
  return `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(`${name} recipe`.trim())}`;
}
