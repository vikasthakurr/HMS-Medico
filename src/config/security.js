// Security-sensitive runtime configuration helpers.
const JWT_SECRET_PLACEHOLDERS = [
  /^your[_-]?jwt[_-]?secret/i,
  /^replace[-_ ]?with/i,
  /^your[_-].*here$/i,
  /^(changeme|change[-_ ]?me|secret|jwt[-_ ]?secret|development|test|password|default)$/i,
];

export const validateJwtSecret = (secret = process.env.JWT_SECRET) => {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new Error('JWT_SECRET is required; set a unique secret of at least 32 characters.');
  }
  if (secret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters long.');
  }
  if (
    secret !== secret.trim() ||
    JWT_SECRET_PLACEHOLDERS.some((pattern) => pattern.test(secret)) ||
    /^(.)\1+$/.test(secret) ||
    /^(.{1,16})\1+$/.test(secret) ||
    new Set(secret).size < 12
  ) {
    throw new Error('JWT_SECRET must not use a placeholder or weak, low-entropy value.');
  }
  return secret;
};

export const isLabModeEnabled = (env = process.env) => {
  if (env.LAB_MODE !== 'true') return false;
  const production = env.NODE_ENV === 'production' || Boolean(env.VERCEL);
  return !production || env.ALLOW_LAB_MODE === 'true';
};
