import AppError from './appError.js';

// Escape a user-supplied term before it is used inside a regular expression so
// the search is matched literally instead of being executed as a pattern.
export const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Normalise page/limit query values and cap the page size so a single request
// cannot ask the database for an unbounded result set.
export const parsePagination = (query = {}, { defaultLimit = 10, maxLimit = 100 } = {}) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const requested = Number.parseInt(query.limit, 10);
  const limit = Math.min(Math.max(Number.isNaN(requested) ? defaultLimit : requested, 1), maxLimit);
  return { page, limit, skip: (page - 1) * limit };
};

// Keep money values on two decimals so sums cannot drift.
export const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

export const assert = (condition, message, statusCode = 400) => {
  if (!condition) throw new AppError(message, statusCode);
};

// Keep only the fields a caller is allowed to change, so a request body cannot
// set fields the endpoint does not own.
export const pickFields = (body = {}, fields = []) =>
  Object.fromEntries(fields.filter((field) => body[field] !== undefined).map((field) => [field, body[field]]));
