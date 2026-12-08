/**
 * Restores the original `/api/...` Express path when Vercel routes `/api/(.*)`
 * through `/api/index?__route=$1`, preserving all other query parameters.
 */
export function normalizeVercelApiRequestUrl(rawUrl: string | undefined): string {
  const input = rawUrl && rawUrl.length > 0 ? rawUrl : '/api';
  const parsed = new URL(input, 'http://localhost');
  const routeSegment = parsed.searchParams.get('__route');

  if (routeSegment !== null) {
    parsed.searchParams.delete('__route');
    const cleanRoute = routeSegment.replace(/^\/+/, '');
    const qs = parsed.searchParams.toString();
    return cleanRoute ? `/api/${cleanRoute}${qs ? `?${qs}` : ''}` : `/api${qs ? `?${qs}` : ''}`;
  }

  if (parsed.pathname === '/api/index') {
    const qs = parsed.searchParams.toString();
    return `/api${qs ? `?${qs}` : ''}`;
  }

  return `${parsed.pathname}${parsed.search}`;
}
