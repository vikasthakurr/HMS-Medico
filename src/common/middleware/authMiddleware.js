import jwt from 'jsonwebtoken';
import AppError from '../utils/appError.js';
import User from '../../modules/auth/models/User.js';

// checks if user has valid, current access token
export const verifyToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new AppError('No token provided', 401));
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.type !== 'access') {
      return next(new AppError('Invalid token', 401));
    }

    // Explicit training-mode tokens have no database account; startup config
    // blocks lab mode in production unless the operator opts in.
    if (decoded.labMode === true) {
      if (decoded.id !== '000000000000000000000001' || decoded.role !== 'admin') {
        return next(new AppError('Invalid token', 401));
      }
      req.user = { id: decoded.id, email: decoded.email, role: 'admin' };
      return next();
    }

    if (!Number.isInteger(decoded.tokenVersion)) {
      return next(new AppError('Invalid token', 401));
    }

    const user = await User.findById(decoded.id)
      .select('email role isActive tokenVersion')
      .lean();
    if (!user || !user.isActive) {
      return next(new AppError('Invalid token', 401));
    }

    const currentVersion = Number(user.tokenVersion ?? 0);
    if (decoded.tokenVersion !== currentVersion) {
      return next(new AppError('Invalid token', 401));
    }

    req.user = {
      id: String(user._id),
      email: user.email,
      role: user.role,
      tokenVersion: currentVersion,
    };
    next();
  } catch (error) {
    return next(new AppError('Invalid token', 401));
  }
};

// checks if user has the required role
export const authorize = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return next(new AppError('Not authorized', 403));
    }
    next();
  };
};
