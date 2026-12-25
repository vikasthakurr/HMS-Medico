import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import User from '../models/User.js';
import { asyncHandler, AppError } from '../../../common/index.js';

// helper to generate tokens
const generateTokens = (user) => {
  const tokenVersion = Number(user.tokenVersion ?? 0);
  const accessToken = jwt.sign(
    { id: user._id, email: user.email, role: user.role, type: 'access', tokenVersion },
    process.env.JWT_SECRET,
    { expiresIn: '15m' }
  );
  const refreshToken = jwt.sign(
    { id: user._id, type: 'refresh', tokenVersion },
    process.env.JWT_SECRET,
    { expiresIn: '30d' }
  );
  return { accessToken, refreshToken };
};

// register new user
export const register = asyncHandler(async (req, res, next) => {
  const { firstName, lastName, email, password, phone } = req.body;

  // check if user exists
  const existing = await User.findOne({ email });
  if (existing) {
    return next(new AppError('Email already registered', 409));
  }

  // Public registration always creates a patient account.
  const user = await User.create({ firstName, lastName, email, password, phone, role: 'patient' });
  const tokens = generateTokens(user);

  // save refresh token
  user.refreshToken = tokens.refreshToken;
  await user.save({ validateBeforeSave: false });

  res.status(201).json({
    status: 'success',
    message: 'User registered',
    data: { user, ...tokens }
  });
});

// login
export const login = asyncHandler(async (req, res, next) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return next(new AppError('Email and password required', 400));
  }

  const user = await User.findOne({ email }).select('+password');
  if (!user || !(await user.comparePassword(password))) {
    return next(new AppError('Invalid email or password', 401));
  }

  if (!user.isActive) {
    return next(new AppError('Account deactivated', 403));
  }

  const tokens = generateTokens(user);
  user.lastLogin = new Date();
  user.refreshToken = tokens.refreshToken;
  await user.save({ validateBeforeSave: false });

  res.json({
    status: 'success',
    message: 'Login successful',
    data: { user, ...tokens }
  });
});

// refresh token
export const refreshToken = asyncHandler(async (req, res, next) => {
  const { refreshToken } = req.body;
  if (!refreshToken) {
    return next(new AppError('Refresh token required', 400));
  }

  try {
    const decoded = jwt.verify(refreshToken, process.env.JWT_SECRET);
    if (decoded.type !== 'refresh' || !Number.isInteger(decoded.tokenVersion)) {
      return next(new AppError('Invalid refresh token', 401));
    }
    const user = await User.findById(decoded.id).select('+refreshToken');

    if (!user || !user.isActive || user.refreshToken !== refreshToken) {
      return next(new AppError('Invalid refresh token', 401));
    }
    if (decoded.tokenVersion !== Number(user.tokenVersion ?? 0)) {
      return next(new AppError('Invalid refresh token', 401));
    }

    const tokens = generateTokens(user);
    user.refreshToken = tokens.refreshToken;
    await user.save({ validateBeforeSave: false });

    res.json({ status: 'success', data: tokens });
  } catch (err) {
    return next(new AppError('Invalid refresh token', 401));
  }
});

// logout
export const logout = asyncHandler(async (req, res) => {
  await User.findByIdAndUpdate(req.user.id, {
    refreshToken: null,
    $inc: { tokenVersion: 1 },
  });
  res.json({ status: 'success', message: 'Logged out' });
});

// get profile
export const getProfile = asyncHandler(async (req, res, next) => {
  const user = await User.findById(req.user.id);
  if (!user) return next(new AppError('User not found', 404));
  res.json({ status: 'success', data: { user } });
});

// change password
export const changePassword = asyncHandler(async (req, res, next) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user.id).select('+password');
  if (!user) return next(new AppError('User not found', 404));

  if (!(await user.comparePassword(currentPassword))) {
    return next(new AppError('Current password is wrong', 401));
  }

  user.password = newPassword;
  user.refreshToken = null;
  user.tokenVersion = Number(user.tokenVersion ?? 0) + 1;
  await user.save();

  res.json({ status: 'success', message: 'Password changed' });
});

// forgot password - generates reset token
export const forgotPassword = asyncHandler(async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email : '';
  const resetToken = crypto.randomBytes(32).toString('hex');
  const hashedToken = crypto.createHash('sha256').update(resetToken).digest('hex');
  const user = await User.findOne({ email });

  if (user) {
    user.passwordResetToken = hashedToken;
    user.passwordResetExpires = new Date(Date.now() + 10 * 60 * 1000); // 10 min
    await user.save({ validateBeforeSave: false });
    // Deliver resetToken out of band (email) in production; never return it.
  }

  res.json({
    status: 'success',
    message: 'If an account with that email exists, password reset instructions have been sent.'
  });
});

// reset password with token
export const resetPassword = asyncHandler(async (req, res, next) => {
  const { token, newPassword } = req.body;
  const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

  const user = await User.findOne({
    passwordResetToken: hashedToken,
    passwordResetExpires: { $gt: Date.now() }
  });

  if (!user) return next(new AppError('Invalid or expired token', 400));

  user.password = newPassword;
  user.passwordResetToken = undefined;
  user.passwordResetExpires = undefined;
  user.refreshToken = null;
  user.tokenVersion = Number(user.tokenVersion ?? 0) + 1;
  await user.save();

  res.json({ status: 'success', message: 'Password reset done' });
});
