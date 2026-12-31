export const CHRISTMAS_EVE_REMINDER = "Please remind customers stores are closed tomorrow";
const LEGACY_CHRISTMAS_EVE_REMINDER = `${CHRISTMAS_EVE_REMINDER}, Christmas Day`;

type Item = { itemName: string; quantity: string };
const localDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit",
});

export function isChristmasEve(date = new Date()) {
  const parts = localDate.formatToParts(date);
  return parts.some(part => part.type === "month" && part.value === "12")
    && parts.some(part => part.type === "day" && part.value === "24");
}

// Christmas Eve remains annual; the New Year's Eve 2026 reminder is one-time.
export function isStoreClosureReminderDate(date = new Date()) {
  if (isChristmasEve(date)) return true;
  const parts = localDate.formatToParts(date);
  return parts.some(part => part.type === "year" && part.value === "2026")
    && parts.some(part => part.type === "month" && part.value === "12")
    && parts.some(part => part.type === "day" && part.value === "31");
}

export function isChristmasReminder(item: Item) {
  const name = item.itemName.trim();
  return name === CHRISTMAS_EVE_REMINDER || name === LEGACY_CHRISTMAS_EVE_REMINDER;
}

// Only new drafts/history copies use this; saved orders are never rewritten.
export function withChristmasReminder(items: Item[], date = new Date()): Item[] {
  // The API splits comma-separated names, so earlier reminders may be two rows.
  // Only remove the trailing fragment when a recognized reminder is also present.
  const hasReminder = items.some(isChristmasReminder);
  const basket = items.filter(item => !isChristmasReminder(item)
    && !(hasReminder && item.itemName.trim() === "Christmas Day"));
  if (!basket.length) basket.push({ itemName: "", quantity: "1" });
  return isStoreClosureReminderDate(date)
    ? [{ itemName: CHRISTMAS_EVE_REMINDER, quantity: "1" }, ...basket]
    : basket;
}
