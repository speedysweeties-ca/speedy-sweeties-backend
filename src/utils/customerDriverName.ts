/** The driver's given name only; never derive it from a full name or account label. */
export function customerDriverFirstName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim();
  return name ? Array.from(name).slice(0, 80).join("") : null;
}
