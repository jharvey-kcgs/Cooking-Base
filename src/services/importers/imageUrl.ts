// Finds the main photo address on a recipe page. Pure text work, no network.
// Recipe sites list a photo in their schema.org "Recipe" data (the `image` field)
// and in the social-sharing tags (og:image); both are tried.

const ENTITY = /&(amp|quot|#39|#x27|lt|gt);/gi;

function unescapeAttr(s: string): string {
  return s.replace(ENTITY, (_m, code: string) => {
    switch (code.toLowerCase()) {
      case 'amp':
        return '&';
      case 'quot':
        return '"';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      default:
        return "'";
    }
  });
}

// Turns whatever the page gave (relative, protocol-less, http) into a safe https address.
export function resolveImageUrl(raw: string, pageUrl: string | null): string | null {
  const text = raw.trim();
  if (!text || text.startsWith('data:')) return null;
  try {
    const url = pageUrl ? new URL(text, pageUrl) : new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.protocol = 'https:'; // iOS blocks plain http, and nearly every site serves https
    return url.toString();
  } catch {
    return null;
  }
}

// schema.org allows a string, an ImageObject ({ url }), or a list of either.
export function imageFromJsonLd(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value.trim() || null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = imageFromJsonLd(item);
      if (found) return found;
    }
    return null;
  }
  if (typeof value === 'object') {
    const node = value as Record<string, unknown>;
    return imageFromJsonLd(node.url) ?? imageFromJsonLd(node.contentUrl);
  }
  return null;
}

// og:image / twitter:image meta tags, in either attribute order.
export function imageFromMetaTags(html: string): string | null {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  const wanted = ['og:image:secure_url', 'og:image', 'twitter:image'];
  const found = new Map<string, string>();
  for (const tag of tags) {
    const key = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    const content = /content\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (key && content && wanted.includes(key) && !found.has(key)) found.set(key, unescapeAttr(content));
  }
  for (const key of wanted) {
    const hit = found.get(key);
    if (hit) return hit;
  }
  return null;
}

// Best photo address for a page: the recipe's own image first, then the sharing tags.
export function findPhotoUrl(
  html: string,
  pageUrl: string | null,
  recipeImage?: unknown,
): string | null {
  const candidates = [imageFromJsonLd(recipeImage), imageFromMetaTags(html)];
  for (const raw of candidates) {
    if (!raw) continue;
    const resolved = resolveImageUrl(unescapeAttr(raw), pageUrl);
    if (resolved) return resolved;
  }
  return null;
}
