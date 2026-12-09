'use strict';
// A tiny router: maps "METHOD /path/:param" to a handler.
//
//   router.post('/api/cases/:id/book', ({ req, res, params }) => { ... params.id ... })
//
// Replaces the old chain of 30 `if (pathname.match(...) && method === ...)`
// checks inside one giant function. Each route is now registered once, in the
// file for its area (routes/auth.js, routes/cases.js, ...).

class Router {
  constructor() {
    this.routes = [];
  }

  add(method, pattern, handler) {
    const keys = [];
    // '/api/cases/:id/book' -> /^\/api\/cases\/([^/]+)\/book$/ with keys ['id']
    const source = pattern
      .split('/')
      .map(segment => {
        if (segment.startsWith(':')) {
          keys.push(segment.slice(1));
          return '([^/]+)';
        }
        return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('\\/');
    this.routes.push({ method, pattern, regex: new RegExp(`^${source}$`), keys, handler });
    return this;
  }

  get(pattern, handler) { return this.add('GET', pattern, handler); }
  post(pattern, handler) { return this.add('POST', pattern, handler); }

  // -> { handler, params }           a route matches
  // -> { allowed: ['GET', ...] }     the path exists, but not for this method (405)
  // -> null                          no such path (404)
  match(method, pathname) {
    const allowed = [];
    for (const route of this.routes) {
      const m = route.regex.exec(pathname);
      if (!m) continue;
      if (route.method !== method) {
        allowed.push(route.method);
        continue;
      }
      const params = {};
      try {
        route.keys.forEach((key, i) => { params[key] = decodeURIComponent(m[i + 1]); });
      } catch (_) {
        return null; // broken %-encoding in the URL: treat as not found
      }
      return { handler: route.handler, params };
    }
    return allowed.length ? { allowed: [...new Set(allowed)] } : null;
  }

  list() {
    return this.routes.map(r => `${r.method} ${r.pattern}`);
  }
}

module.exports = { Router };
