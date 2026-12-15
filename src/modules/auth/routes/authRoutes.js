import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { verifyToken, authorize, validate } from '../../../common/index.js';
import {
  registerSchema, staffSchema, loginSchema, forgotPasswordSchema,
  resetPasswordSchema, changePasswordSchema, refreshTokenSchema, userStatusSchema
} from '../validators/authValidator.js';
import * as authController from '../controllers/authController.js';

const router = Router();

// credential endpoints get their own, tighter limit than the global one
const credentialLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'error', message: 'Too many attempts, try again later' }
});

// public routes
router.post('/register', credentialLimiter, validate(registerSchema), authController.register);
router.post('/login', credentialLimiter, validate(loginSchema), authController.login);
router.post('/forgot-password', credentialLimiter, validate(forgotPasswordSchema), authController.forgotPassword);
router.post('/reset-password', credentialLimiter, validate(resetPasswordSchema), authController.resetPassword);
router.post('/refresh-token', credentialLimiter, validate(refreshTokenSchema), authController.refreshToken);

// protected routes - need token
router.use(verifyToken);
router.get('/profile', authController.getProfile);
router.post('/logout', authController.logout);
router.post('/change-password', validate(changePasswordSchema), authController.changePassword);
router.post('/staff', authorize('admin'), validate(staffSchema), authController.createStaff);
router.put('/users/:id/status', authorize('admin'), validate(userStatusSchema), authController.setUserStatus);

export default router;
