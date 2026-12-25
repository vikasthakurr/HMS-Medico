// Small test helpers for invoking route handlers without a live database.
export const callHandler = (handler, {
  user = { id: 'user-1', role: 'admin' },
  body = {},
  params = {},
  query = {},
  headers = {},
} = {}) =>
  new Promise((resolve, reject) => {
    const req = { user, body, params, query, headers };
    const out = { status: 200, body: undefined, headers: {} };
    const res = {
      status(code) {
        out.status = code;
        return this;
      },
      json(payload) {
        out.body = payload;
        resolve(out);
        return this;
      },
      set(name, value) {
        out.headers[name] = value;
        return this;
      },
    };
    const next = (err) => {
      if (!err) return reject(new Error('next() called without an error'));
      resolve({
        ...out,
        status: err.statusCode || 500,
        body: {
          status: 'error',
          message: err.message,
          ...(err.fields && { fields: err.fields }),
        },
        error: err,
      });
    };
    try {
      Promise.resolve(handler(req, res, next)).catch(next);
    } catch (err) {
      next(err);
    }
  });

// Minimal thenable mimicking the Mongoose query methods used by the controllers.
export const queryChain = (result, capture = {}) => {
  const chain = {
    sort(value) {
      capture.sort = value;
      return chain;
    },
    skip(value) {
      capture.skip = value;
      return chain;
    },
    limit(value) {
      capture.limit = value;
      return chain;
    },
    select(value) {
      capture.select = value;
      return chain;
    },
    lean() {
      return chain;
    },
    then(resolve, reject) {
      try {
        resolve(typeof result === 'function' ? result(capture) : result);
      } catch (err) {
        reject(err);
      }
    },
  };
  return chain;
};
