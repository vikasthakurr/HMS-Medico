import Joi from "joi";

export const channels = ["email", "sms"];
export const types = [
  "appointment_reminder",
  "lab_result",
  "payment",
  "general",
];
export const statuses = ["pending", "sent", "failed"];

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phonePattern = /^\+?[0-9][0-9\s-]{6,14}$/;

export const sendNotificationSchema = Joi.object({
  recipientId: Joi.string().trim().optional(),
  recipient: Joi.string().trim().required(),
  channel: Joi.string()
    .valid(...channels)
    .optional(),
  type: Joi.string()
    .valid(...types)
    .optional(),
  subject: Joi.string().trim().allow("").max(200).optional(),
  message: Joi.string().trim().max(1000).required(),
}).custom((value, helpers) => {
  // the recipient has to fit the channel: an email address, or a phone number for SMS
  const channel = value.channel || "email";
  if (channel === "email" && !emailPattern.test(value.recipient)) {
    return helpers.message(
      "recipient must be a valid email address for the email channel",
    );
  }
  if (channel === "sms" && !phonePattern.test(value.recipient)) {
    return helpers.message(
      "recipient must be a valid phone number for the sms channel",
    );
  }
  return value;
});
