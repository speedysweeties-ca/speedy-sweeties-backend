// Keep the notification capability and its exact token together across rotation,
// upgrades and logins on other phones. Never send the storage marker to Firebase.
const marker = "android-alerts-v2|";

export function driverRegistration(raw: string, version: unknown): string | null {
  const token = raw.trim();
  if (!token || token.startsWith(marker)) return null;
  return version === 2 ? marker + token : token;
}

export function alertToken(registration: string): string | null {
  return registration.startsWith(marker) ? registration.slice(marker.length) || null : null;
}

export function shouldAlert(token: string | null | undefined, state: string | null | undefined) {
  return Boolean(token && (state !== "FOREGROUND" || alertToken(token)));
}
