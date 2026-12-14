import { notifications } from "@mantine/notifications";

/** The app's one way to raise a toast. Call sites say what happened
 * (`toast.success`, `toast.error`); which library draws it stays in here. */
export const toast = {
  success(message: string) {
    notifications.show({ message, color: "good" });
  },
  error(message: string) {
    notifications.show({ message, color: "bad" });
  },
  info(message: string) {
    notifications.show({ message, color: "brand" });
  },
};
