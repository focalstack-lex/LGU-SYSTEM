// =============================================
// server/lib/asyncRoutes.js
// Express 4 ignores the promise an async handler returns, so a throw inside
// one becomes an unhandled rejection and Node exits: one bad request takes
// the whole server down. These helpers send the error to next() instead.
// =============================================
function wrapHandler(fn) {
  if (typeof fn !== 'function' || fn.length > 3 || fn.handle) return fn; // error handlers and sub-routers
  return function asyncSafe(req, res, next) {
    try {
      const result = fn(req, res, next);
      if (result && typeof result.catch === 'function') result.catch(next);
    } catch (err) {
      next(err);
    }
  };
}

// Wraps every handler already registered on a router. Call it at mount time.
function catchAsync(router) {
  for (const layer of router.stack) {
    if (layer.route) layer.route.stack.forEach((l) => { l.handle = wrapHandler(l.handle); });
    else layer.handle = wrapHandler(layer.handle);
  }
  return router;
}

module.exports = { wrapHandler, catchAsync };
