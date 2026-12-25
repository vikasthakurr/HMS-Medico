// Query parsing helpers that keep user input as plain strings and bounded numbers.
export const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const queryString = (value) =>
  typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;

const positiveInt = (value, fallback, max) => {
  if (typeof value !== 'string' && typeof value !== 'number') return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
};

export const parsePagination = (query = {}) => {
  const page = positiveInt(query.page, 1, 1_000_000);
  const limit = positiveInt(query.limit, 10, 100);
  return { page, limit, skip: (page - 1) * limit };
};
