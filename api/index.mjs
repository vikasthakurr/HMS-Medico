// Vercel serverless entry: the whole monolith runs as one function.
process.env.LAZY_DB = "true";

const { default: app } = await import("../src/app.js");

export default app;
