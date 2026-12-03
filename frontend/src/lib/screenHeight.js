/**
 * Keeps an iPhone Home Screen app's document at least as tall as the screen.
 *
 * Installed with a translucent status bar, iOS 26 sizes the viewport to the
 * content: a document shorter than the screen leaves it the status bar's height
 * short. Everything fixed to the bottom then ends above a strip that shows
 * nothing and takes no taps. `min-height: 100dvh` can't grow it back, because
 * dvh is measured from the viewport that came up short; the screen isn't.
 *
 * Browser tabs are left alone, and so is a window that isn't the whole screen
 * (iPad split view). Returns a function that stops watching.
 */
export function keepScreenHeight() {
  if (!navigator.standalone) return () => {};
  const root = document.documentElement;

  const apply = () => {
    // iOS reports the screen upright however the phone is held.
    const { width, height } = window.screen;
    const full = { [width]: height, [height]: width }[root.clientWidth];
    root.style.minHeight = full ? `${full}px` : "";
  };

  apply();
  window.addEventListener("resize", apply);
  return () => window.removeEventListener("resize", apply);
}
