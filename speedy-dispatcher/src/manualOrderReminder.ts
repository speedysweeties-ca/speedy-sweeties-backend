export const CHRISTMAS_EVE_REMINDER = "Please remind customers stores are closed tomorrow, Christmas Day";

type Item = { itemName: string; quantity: string };
const localDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Toronto", month: "2-digit", day: "2-digit",
});

export function isChristmasEve(date = new Date()) {
  const parts = localDate.formatToParts(date);
  return parts.some(part => part.type === "month" && part.value === "12")
    && parts.some(part => part.type === "day" && part.value === "24");
}

export function isChristmasReminder(item: Item) {
  return item.itemName.trim() === CHRISTMAS_EVE_REMINDER;
}

// Only new drafts/history copies use this; saved orders are never rewritten.
export function withChristmasReminder(items: Item[], date = new Date()): Item[] {
  const basket = items.filter(item => !isChristmasReminder(item));
  if (!basket.length) basket.push({ itemName: "", quantity: "1" });
  return isChristmasEve(date)
    ? [{ itemName: CHRISTMAS_EVE_REMINDER, quantity: "1" }, ...basket]
    : basket;
}
