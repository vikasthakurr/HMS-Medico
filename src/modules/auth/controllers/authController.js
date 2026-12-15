import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import User from '../models/User.js';
import { asyncHandler, AppError } from '../../../common/index.js';

const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL = '30d';

// Two token types signed with the same secret. The type claim is what keeps a
// refresh token from being accepted wherever an access token is expected.
const generateTokens = (user) => {
  const accessToken = jwt.sign(
    { id: user._id, email: user.email, role: user.role, typ: 'access' },
    process.env.JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_TTL }
  );
  const refreshToken = jwt.sign(
    { id: user._id, typ: 'refresh' },
    process.env.JWT_SECRET,
    { expiresIn: REFRESH_TOKEN_TTL }
  );
  return { accessToken, refreshToken };
};

// register new user
export const register = asyncHandler(async (req, res, next) => {
  const { firstName, lastName, email, password, phone, role } = req.body;

  const existing = await User.findOne({ email });
  if (existing) {
    return next(new AppError('Email already registered', 409));
  }

  // A public sign-up may never choose its own role: it would let anyone create
  // an administrator account. The very first account bootstraps the install and
  // may pick a role; after that, staff accounts are created by an admin.
  const isFirstAccount = (await User.estimatedDocumentCount()) === 0;
  const assignedRole = isFirstAccount ? (role || 'admin') : 'patient';

  const user = await User.create({ firstName, lastName, email, password, phone, role: assignedRole });
  const tokens = generateTokens(user);

  user.refreshToken = tokens.refreshToken;
  await user.save({ validateBeforeSave: false });

  res.status(201).json({
    status: 'success',
    message: 'User registered',
    data: { user, ...tokens }
  });
});

// create a staff account (admin only)
export const createStaff = asyncHandler(async (req, res, next) => {
  const { firstName, lastName, email, password, phone, role } = req.body;

  const existing = await User.findOne({ email });
  if (existing) {
    return next(new AppError('Email already registered', 409));
  }

  const user = await User.create({ firstName, lastName, email, password, phone, role });

  res.status(201).json({
    status: 'success',
    message: 'Staff account created',
    data: { user }
  });
});

// enable or disable a staff account (admin only). Disabling revokes the stored
// refresh token so the account cannot renew its session.
export const setUserStatus = asyncHandler(async (req, res, next) => {
  const { isActive } = req.body;
  const user = await User.findById(req.params.id);
  if (!user) return next(new AppError('User not found', 404));

  user.isActive = isActive;
  if (!isActive) user.refreshToken = undefined;
  await user.save({ validateBeforeSave: false });

  res.json({ status: 'success', message: isActive ? 'Account enabled' : 'Account disabled', data: { user } });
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
    if (decoded.typ !== 'refresh') {
      return next(new AppError('Invalid refresh token', 401));
    }

    const user = await User.findById(decoded.id).select('+refreshToken');

    // a deactivated account must not be able to renew its session
    if (!user || !user.isActive || user.refreshToken !== refreshToken) {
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
  await User.findByIdAndUpdate(req.user.id, { refreshToken: null });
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
  // a password change ends every other session
  user.refreshToken = undefined;
  await user.save();

  res.json({ status: 'success', message: 'Password changed' });
});

// forgot password - generates reset token
export const forgotPassword = asyncHandler(async (req, res) => {
  const user = await User.findOne({ email: req.body.email });

  // The same answer whether or not the address exists, and the token is never
  // part of the response: returning it would let anyone reset any account.
  if (user) {
    const resetToken = crypto.randomBytes(32).toString('hex');
    user.passwordResetToken = crypto.createHash('sha256').update(resetToken).digest('hex');
    user.passwordResetExpires = Date.now() + 10 * 60 * 1000; // 10 min
    await user.save({ validateBeforeSave: false });

    // In production the token goes out by email only. Outside production it is
    // logged so a developer can finish the flow locally.
    if (process.env.NODE_ENV === 'production') {
      // TODO: send resetToken to user.email with the mail provider
    } else {
      console.log(`[auth] password reset token for ${user.email}: ${resetToken}`);
    }
  }

  res.json({ status: 'success', message: 'If that address has an account, a reset link has been sent.' });
});

// reset password with token
export const resetPassword = asyncHandler(async (req, res, next) => {
  const { token, newPassword } = req.body;
  const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

  const user = await User.findOne({
    passwordResetToken: hashedToken,
    passwordResetExpires: { $gt: Date.now() }
  }).select('+passwordResetToken +passwordResetExpires');

  if (!user) return next(new AppError('Invalid or expired token', 400));

  user.password = newPassword;
  user.passwordResetToken = undefined;
  user.passwordResetExpires = undefined;
  user.refreshToken = undefined;
  await user.save();

  res.json({ status: 'success', message: 'Password reset done' });
});
