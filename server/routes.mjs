// Clean page addresses. Used by the local server; vercel.json carries the same list as rewrites.
export const ROUTES = {
  '/login': '/auth.html', '/signup': '/auth.html', '/forgot-password': '/auth.html', '/reset-password': '/auth.html', '/auth/callback': '/auth.html',
  '/app': '/app.html',
};
