import { useEffect, useState } from "react";

import { isStoreClosureReminderDate } from "./manualOrderReminder";

export function useChristmasEve() {
  const [visible, setVisible] = useState(isStoreClosureReminderDate);

  useEffect(() => {
    // Check on minute boundaries, including midnight, without a server request.
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      setVisible(isStoreClosureReminderDate());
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

  return visible;
}
