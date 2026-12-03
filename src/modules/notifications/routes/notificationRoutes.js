import { Router } from "express";
import {
  verifyToken,
  authorize,
  validate,
  AppError,
} from "../../../common/index.js";
import { sendNotificationSchema } from "../validators/notificationValidator.js";
import * as notificationController from "../controllers/notificationController.js";

const router = Router();

// reject malformed ids with a 400 instead of a database cast error
router.param("id", (req, res, next, id) => {
  if (!/^[0-9a-fA-F]{24}$/.test(id))
    return next(new AppError("Invalid notification id", 400));
  next();
});

// all notification routes need login
router.use(verifyToken);

// staff can send notifications
router.post(
  "/",
  authorize("admin", "doctor", "receptionist", "lab_technician"),
  validate(sendNotificationSchema),
  notificationController.sendNotification,
);
// staff see every notification; other users only see their own (see the controller)
router.get("/", notificationController.getNotifications);
router.get("/:id", notificationController.getNotification);
router.put("/:id/read", notificationController.markRead);
router.put(
  "/:id/retry",
  authorize("admin", "receptionist"),
  notificationController.retryNotification,
);

export default router;
