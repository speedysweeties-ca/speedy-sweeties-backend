import { useEffect, useState } from "react";

const localDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Toronto",
  month: "2-digit",
  day: "2-digit",
});

function isChristmasEve() {
  const parts = localDate.formatToParts(new Date());
  return parts.some(part => part.type === "month" && part.value === "12")
    && parts.some(part => part.type === "day" && part.value === "24");
}

export function ChristmasEveReminder() {
  const [visible, setVisible] = useState(isChristmasEve);

  useEffect(() => {
    // Check on minute boundaries, including midnight, without a server request.
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      setVisible(isChristmasEve());
      clearTimeout(timer);
      timer = setTimeout(refresh, 60_000 - (Date.now() % 60_000));
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  if (!visible) return null;

  return (
    <div role="status" className="rounded-lg border border-amber-400 bg-amber-100 px-4 py-3 font-semibold text-amber-950">
      Please remind customers: stores are closed tomorrow for Christmas.
    </div>
  );
}
