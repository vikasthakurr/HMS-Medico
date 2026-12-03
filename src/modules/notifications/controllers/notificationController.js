import Notification from "../models/Notification.js";
import { send } from "../utils/sender.js";
import { asyncHandler, AppError } from "../../../common/index.js";
import { types, statuses } from "../validators/notificationValidator.js";

// these roles can see every notification; everyone else only sees their own
const staffRoles = ["admin", "doctor", "receptionist", "lab_technician"];
const visibleTo = (user) =>
  staffRoles.includes(user.role) ? {} : { recipientId: String(user.id) };

// integer query value within [min, max], or the fallback when missing/invalid
const toInt = (value, fallback, min, max) => {
  const n = Number.parseInt(value, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(Math.max(n, min), max);
};

// create a notification and try to send it right away
export const sendNotification = asyncHandler(async (req, res, next) => {
  const { recipientId, channel, type } = req.body;
  // store trimmed text
  const recipient = req.body.recipient?.trim();
  const subject = req.body.subject?.trim();
  const message = req.body.message?.trim();

  if (!recipient || !message) {
    return next(new AppError("recipient and message are required", 400));
  }

  // save it first as pending
  const notification = await Notification.create({
    recipientId,
    recipient,
    channel,
    type,
    subject,
    message,
  });

  // then try to send
  try {
    await send({ channel: notification.channel, recipient, subject, message });
    notification.status = "sent";
    notification.sentAt = new Date();
  } catch (err) {
    notification.status = "failed";
  }
  await notification.save();

  res.status(201).json({
    status: "success",
    message: `Notification ${notification.status}`,
    data: { notification },
  });
});

// list notifications (filter by recipient, type, status)
export const getNotifications = asyncHandler(async (req, res, next) => {
  const { recipientId, type, status } = req.query;
  if (type && !types.includes(type))
    return next(new AppError(`type must be one of: ${types.join(", ")}`, 400));
  if (status && !statuses.includes(status))
    return next(
      new AppError(`status must be one of: ${statuses.join(", ")}`, 400),
    );

  const page = toInt(req.query.page, 1, 1, 1_000_000);
  const limit = toInt(req.query.limit, 20, 1, 100);

  const query = { ...visibleTo(req.user) };
  // only staff can look at someone else's notifications
  if (recipientId && staffRoles.includes(req.user.role))
    query.recipientId = String(recipientId);
  if (type) query.type = type;
  if (status) query.status = status;

  const notifications = await Notification.find(query)
    .sort({ createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(limit);

  const total = await Notification.countDocuments(query);

  res.json({
    status: "success",
    results: notifications.length,
    total,
    page,
    data: { notifications },
  });
});

// get single notification
export const getNotification = asyncHandler(async (req, res, next) => {
  const notification = await Notification.findOne({
    _id: req.params.id,
    ...visibleTo(req.user),
  });
  if (!notification) return next(new AppError("Notification not found", 404));
  res.json({ status: "success", data: { notification } });
});

// mark a notification as read
export const markRead = asyncHandler(async (req, res, next) => {
  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.id, ...visibleTo(req.user) },
    { isRead: true },
    { new: true },
  );
  if (!notification) return next(new AppError("Notification not found", 404));

  res.json({
    status: "success",
    message: "Marked as read",
    data: { notification },
  });
});

// retry a failed notification
export const retryNotification = asyncHandler(async (req, res, next) => {
  const notification = await Notification.findById(req.params.id);
  if (!notification) return next(new AppError("Notification not found", 404));

  if (notification.status === "sent") {
    return next(new AppError("Notification already sent", 400));
  }

  try {
    await send({
      channel: notification.channel,
      recipient: notification.recipient,
      subject: notification.subject,
      message: notification.message,
    });
    notification.status = "sent";
    notification.sentAt = new Date();
  } catch (err) {
    notification.status = "failed";
  }
  await notification.save();

  res.json({
    status: "success",
    message: `Notification ${notification.status}`,
    data: { notification },
  });
});
