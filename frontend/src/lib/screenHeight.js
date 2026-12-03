/**
 * Keeps an iPhone Home Screen app's document at least as tall as the screen.
 *
 * Installed with a translucent status bar, iOS 26 sizes the viewport to the
 * content: a document shorter than the screen leaves it the status bar's height
 * short. Everything fixed to the bottom then ends above a strip that shows
 * nothing and takes no taps. `min-height: 100dvh` can't grow it back, because
 * dvh is measured from the viewport that came up short; the screen isn't.
 *
 * iPhones only, and only installed: an iPad window can be the screen's full
 * width but not its height, where this would add a strip of empty scroll.
 * `navigator.standalone` is Apple's own flag, so Android installs stay out.
 * Returns a function that stops watching.
 */
export function keepScreenHeight() {
  if (!navigator.standalone || !/iPhone/.test(navigator.userAgent)) return () => {};
  const root = document.documentElement;

  const apply = () => {
    // iOS reports the screen upright however the phone is held.
    const { width, height } = window.screen;
    let screenHeight = null;
    if (root.clientWidth === width) screenHeight = height;
    else if (root.clientWidth === height) screenHeight = width;
    root.style.minHeight = screenHeight ? `${screenHeight}px` : "";
  };

  apply();
  window.addEventListener("resize", apply);
  return () => window.removeEventListener("resize", apply);
}
