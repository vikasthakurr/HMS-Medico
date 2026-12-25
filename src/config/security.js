// Security-sensitive runtime configuration helpers.
export const isLabModeEnabled = (env = process.env) => {
  if (env.LAB_MODE !== 'true') return false;
  const production = env.NODE_ENV === 'production' || Boolean(env.VERCEL);
  return !production || env.ALLOW_LAB_MODE === 'true';
};
