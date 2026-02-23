'use strict';

/**
 * Central error handler. Always returns JSON with a consistent shape.
 */
function errorHandler(err, req, res, _next) {
  const status = err.status || err.statusCode || 500;
  const message = err.message || 'Internal server error';

  if (status >= 500) {
    console.error(`[ERROR] ${req.method} ${req.path}`, err);
  }

  res.status(status).json({
    error: message,
    path: req.path,
    ...(process.env.NODE_ENV !== 'production' && err.stack
      ? { stack: err.stack.split('\n').slice(0, 5) }
      : {}),
  });
}

module.exports = errorHandler;
