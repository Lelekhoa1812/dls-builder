// Overlays can overlap (for example, the assistant can open the player picker).
// Restore scrolling only after the last overlay releases its lock.
const locks = new Set<symbol>();
let previousOverflow = "";

export function lockBodyScroll(): () => void {
  const token = Symbol();
  if (locks.size === 0) previousOverflow = document.body.style.overflow;
  locks.add(token);
  document.body.style.overflow = "hidden";
  return () => {
    if (!locks.delete(token)) return;
    if (locks.size === 0) document.body.style.overflow = previousOverflow;
  };
}
