import { useEffect, useState } from "react";

// The narrow desktop TOY preview uses the phone frame even with a mouse.
const playViewport =
  import.meta.env.MODE === "toy"
    ? "(pointer: coarse), (max-width: 600px)"
    : "(pointer: coarse)";

/**
 * Phones and tablets play the battle on an immersive, full-viewport stage.
 * Desktop windows keep the scrollable review layout even when they are narrow.
 */
export function useMobilePlay() {
  const [mobile, setMobile] = useState(
    () => window.matchMedia(playViewport).matches,
  );
  useEffect(() => {
    const query = window.matchMedia(playViewport);
    const sync = () => setMobile(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return mobile;
}
