import jwt from 'jsonwebtoken';
import AppError from '../utils/appError.js';

// Only access tokens may be presented as a bearer credential. Access and
// refresh tokens are signed with the same secret, so without an explicit type
// check a long-lived refresh token would also work as an access token.
const ACCESS_TOKEN_TYPE = 'access';

export const verifyToken = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new AppError('No token provided', 401));
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    // Tokens issued before the type claim existed carry no `typ`; treat those
    // as access tokens so a deployment is not signed out by this change.
    if (decoded.typ && decoded.typ !== ACCESS_TOKEN_TYPE) {
      return next(new AppError('Invalid token', 401));
    }
    req.user = decoded;
    next();
  } catch (error) {
    return next(new AppError('Invalid token', 401));
  }
};

// checks if user has the required role
export const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new AppError('Not authorized', 403));
    }
    next();
  };
};
