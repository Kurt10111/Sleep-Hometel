const { ApiError } = require('../utils/http');

function notFound(req, _res, next) {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  // Database trigger fired (SIGNAL SQLSTATE '45000'): the last-resort double-booking guard
  if (err.errno === 1644 && /DOUBLE_BOOKING/.test(err.sqlMessage || '')) {
    return res.status(409).json({ error: 'This room is already booked for the selected dates.', code: 'DOUBLE_BOOKING' });
  }
  if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A record with that value already exists.' });
  if (err.code === 'ER_ROW_IS_REFERENCED_2') return res.status(409).json({ error: 'This record is in use and cannot be deleted.' });
  if (err.code === 'ER_CHECK_CONSTRAINT_VIOLATED') return res.status(422).json({ error: 'Invalid values (check dates and amounts).' });
  if (err.name === 'MulterError') {
    return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The image is too big. Please use one under 5 MB.' : err.message });
  }
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body.' });

  if (err instanceof ApiError) {
    return res.status(err.status).json({ error: err.message, ...(err.details ? { details: err.details } : {}) });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our side.' });
}

module.exports = { notFound, errorHandler };
