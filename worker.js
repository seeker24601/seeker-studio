// Edge routing for Seeker Studio:
// 1. Canonical 301 redirects (http -> https, www -> apex, legacy .html -> clean URLs, directory trailing slashes).
// 2. Agent content negotiation (Accept: text/markdown or application/json) and RFC 8288 Link discovery headers.

const CANONICAL_HOST = 'seeker-studio.games';

const REDIRECTS = new Map([
  ['/index.html', '/'],
  ['/games.html', '/games'],
  ['/tools.html', '/tools'],
  ['/companions.html', '/companions'],
  ['/plugins.html', '/plugins'],
  ['/art.html', '/art'],
  ['/animation.html', '/animation'],
  ['/studio.html', '/studio'],
  ['/support.html', '/support'],
  ['/ackshually.html', '/ackshually'],
  ['/sword-sorcery.html', '/sword-sorcery'],
  ['/lockbox.html', '/lockbox/'],
  ['/lockbox', '/lockbox/'],
  ['/atelier', '/atelier/'],
  ['/ai-connections', '/ai-connections/'],
  ['/ai-connections/install', '/ai-connections/install/'],
  ['/vaultkeeper', '/vaultkeeper/'],
  ['/markshot', '/markshot/'],
]);

const MARKDOWN_ROUTES = new Map([
  ['/', '/llms.txt'],
  ['/games', '/llms-full.txt'],
  ['/tools', '/llms-full.txt'],
  ['/companions', '/llms-full.txt'],
  ['/plugins', '/llms-full.txt'],
  ['/art', '/llms-full.txt'],
  ['/animation', '/llms-full.txt'],
  ['/studio', '/llms-full.txt'],
  ['/support', '/llms-full.txt'],
  ['/ackshually', '/llms-full.txt'],
  ['/sword-sorcery', '/llms-full.txt'],
  ['/atelier/', '/llms-full.txt'],
  ['/lockbox/', '/llms-full.txt'],
  ['/vaultkeeper/', '/llms-full.txt'],
  ['/markshot/', '/llms-full.txt'],
  ['/ai-connections/', '/ai-connections/llms.txt'],
  ['/ai-connections/install/', '/ai-connections/llms.txt'],
]);

const JSON_ROUTES = new Set(['/', '/games', '/tools', '/companions', '/plugins']);

const DEFAULT_LINK = [
  '</llms.txt>; rel="describedby"; type="text/markdown"',
  '</llms-full.txt>; rel="alternate"; type="text/markdown"',
  '</catalog.json>; rel="alternate"; type="application/json"',
  '</sitemap.xml>; rel="sitemap"; type="application/xml"',
].join(', ');

const AI_CONNECTIONS_LINK = [
  '</ai-connections/llms.txt>; rel="describedby"; type="text/markdown"',
  '</llms.txt>; rel="alternate"; type="text/markdown"',
  '</catalog.json>; rel="alternate"; type="application/json"',
  '</sitemap.xml>; rel="sitemap"; type="application/xml"',
].join(', ');

function wantsMarkdown(accept) {
  if (!accept) return false;
  const lower = accept.toLowerCase();
  if (lower.includes('text/markdown')) return true;
  return lower.includes('text/plain') && !lower.includes('text/html');
}

function wantsJson(accept) {
  if (!accept) return false;
  const lower = accept.toLowerCase();
  return lower.includes('application/json') && !lower.includes('text/html') && !lower.includes('text/markdown');
}

function discoveryLink(pathname) {
  return pathname.startsWith('/ai-connections/') ? AI_CONNECTIONS_LINK : DEFAULT_LINK;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const mappedPath = REDIRECTS.get(url.pathname) ?? url.pathname;
    const wrongHost = url.hostname === `www.${CANONICAL_HOST}`;
    // Plain HTTP goes to HTTPS. Cloudflare's edge names the visitor's scheme in X-Forwarded-Proto;
    // `wrangler dev` sends no such header, so local previews over http are left alone.
    const insecure = request.headers.get('x-forwarded-proto') === 'http';

    if (wrongHost || insecure || mappedPath !== url.pathname) {
      const target = new URL(request.url);
      target.protocol = 'https:';
      target.hostname = CANONICAL_HOST;
      target.pathname = mappedPath;
      return Response.redirect(target.toString(), 301);
    }

    const isRead = request.method === 'GET' || request.method === 'HEAD';
    const accept = request.headers.get('accept') || '';

    if (isRead && MARKDOWN_ROUTES.has(url.pathname) && wantsMarkdown(accept)) {
      const docUrl = new URL(MARKDOWN_ROUTES.get(url.pathname), url.origin);
      const asset = await env.ASSETS.fetch(new Request(docUrl.toString(), { method: request.method }));
      if (asset.ok) {
        const headers = new Headers(asset.headers);
        headers.set('Content-Type', 'text/markdown; charset=utf-8');
        headers.set('Vary', 'Accept');
        headers.set('Link', discoveryLink(url.pathname));
        headers.set('Access-Control-Allow-Origin', '*');
        return new Response(request.method === 'HEAD' ? null : asset.body, { status: asset.status, headers });
      }
    }

    if (isRead && JSON_ROUTES.has(url.pathname) && wantsJson(accept)) {
      const jsonUrl = new URL('/catalog.json', url.origin);
      const asset = await env.ASSETS.fetch(new Request(jsonUrl.toString(), { method: request.method }));
      if (asset.ok) {
        const headers = new Headers(asset.headers);
        headers.set('Content-Type', 'application/json; charset=utf-8');
        headers.set('Vary', 'Accept');
        headers.set('Link', discoveryLink(url.pathname));
        headers.set('Access-Control-Allow-Origin', '*');
        return new Response(request.method === 'HEAD' ? null : asset.body, { status: asset.status, headers });
      }
    }

    const response = await env.ASSETS.fetch(request);
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('text/html')) return response;

    const headers = new Headers(response.headers);
    headers.set('Link', discoveryLink(url.pathname));
    headers.append('Vary', 'Accept');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    return new Response(request.method === 'HEAD' ? null : response.body, { status: response.status, headers });
  },
};
