class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
  static badRequest(msg, d) { return new ApiError(400, msg, d); }
  static unauthorized(msg = 'Authentication required') { return new ApiError(401, msg); }
  static forbidden(msg = 'You do not have permission to do this') { return new ApiError(403, msg); }
  static notFound(msg = 'Not found') { return new ApiError(404, msg); }
  static conflict(msg, d) { return new ApiError(409, msg, d); }
  static unprocessable(msg, d) { return new ApiError(422, msg, d); }
}

/** Wrap an async route handler so rejections reach the error middleware. */
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** Validate `data` with a zod schema; throws a 422 ApiError on failure. */
function parse(schema, data) {
  const r = schema.safeParse(data);
  if (!r.success) {
    const issues = r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    // Lead with the first problem in plain words (e.g. "Enter your mobile number")
    const first = issues[0];
    const generic = /^(Required|Invalid|Expected|String must|Number must)/.test(first.message);
    throw ApiError.unprocessable(generic && first.field ? `${first.field.replace(/_/g, ' ')}: ${first.message}` : first.message, issues);
  }
  return r.data;
}

module.exports = { ApiError, ah, parse };
