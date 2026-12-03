const errorHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  let statusCode = err.statusCode || err.status || 500;
  let message = err.message || 'Something went wrong';
  let fields = err.fields;
  if (err.name === 'CastError') { statusCode = 400; message = 'Invalid record identifier or field value.'; }
  if (err.name === 'ValidationError') {
    statusCode = 400; message = 'Please check the submitted fields.';
    fields = Object.values(err.errors).map(issue => ({ path: issue.path.split('.'), message: issue.message }));
  }
  if (err.code === 11000) { statusCode = 409; message = 'A record with these details already exists.'; }
  if (err.type === 'entity.parse.failed') { statusCode = 400; message = 'Request body must contain valid JSON.'; }
  if (statusCode >= 500) {
    console.error(JSON.stringify({ requestId: req.requestId, error: err.name, message: err.message }));
    if (process.env.NODE_ENV !== 'development') message = 'The service could not complete this request. Please try again.';
  }

  res.status(statusCode).json({
    status: 'error',
    message: message,
    ...(fields && { fields }),
    ...(req.requestId && { requestId: req.requestId }),
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
};

export default errorHandler;
