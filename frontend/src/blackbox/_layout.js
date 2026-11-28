// jsdom has no layout, so every element measures as nothing and a tour finds no
// target to point at. Gives everything one on-screen box. Returns the undo.
export function fakeLayout() {
  const box = { x: 20, y: 100, top: 100, left: 20, width: 300, height: 40, right: 320, bottom: 140, toJSON() {} };
  const undo = [];
  const patch = (target, name, descriptor) => {
    const before = Object.getOwnPropertyDescriptor(target, name);
    Object.defineProperty(target, name, { configurable: true, ...descriptor });
    undo.push(() => (before ? Object.defineProperty(target, name, before) : delete target[name]));
  };
  patch(Element.prototype, "getBoundingClientRect", { writable: true, value: () => box });
  patch(Element.prototype, "getClientRects", { writable: true, value: () => [box] });
  patch(HTMLElement.prototype, "offsetWidth", { get: () => box.width });
  patch(HTMLElement.prototype, "offsetHeight", { get: () => box.height });
  patch(HTMLElement.prototype, "offsetParent", { get() { return this.parentNode; } });
  return () => undo.reverse().forEach((restore) => restore());
}
