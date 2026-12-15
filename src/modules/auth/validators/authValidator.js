import Joi from 'joi';

export const roles = ['admin', 'doctor', 'nurse', 'receptionist', 'patient', 'lab_technician', 'pharmacist'];

const email = Joi.string().trim().lowercase().email().max(254).required();
const password = Joi.string().min(8).max(128).required();

export const registerSchema = Joi.object({
  firstName: Joi.string().trim().min(1).max(80).required(),
  lastName: Joi.string().trim().min(1).max(80).required(),
  email,
  password,
  phone: Joi.string().trim().max(20).allow('').optional(),
  role: Joi.string().valid(...roles).optional()
});

export const staffSchema = registerSchema.keys({ role: Joi.string().valid(...roles).required() });

export const loginSchema = Joi.object({
  email,
  password: Joi.string().max(128).required()
});

export const forgotPasswordSchema = Joi.object({ email });

export const resetPasswordSchema = Joi.object({
  token: Joi.string().trim().hex().length(64).required(),
  newPassword: password
});

export const changePasswordSchema = Joi.object({
  currentPassword: Joi.string().max(128).required(),
  newPassword: password
});

export const refreshTokenSchema = Joi.object({ refreshToken: Joi.string().required() });

export const userStatusSchema = Joi.object({ isActive: Joi.boolean().required() });
