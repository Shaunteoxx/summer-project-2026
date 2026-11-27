// A stand-in for the browser's push service, which jsdom lacks: stubs
// navigator.serviceWorker, PushManager and Notification at that boundary.
import { vi } from "vitest";

export const ENDPOINT = "https://fcm.googleapis.com/fcm/send/this-device";
export const PUBLIC_KEY = "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM";

// permission: what the browser reports now; answer: what the user picks if asked.
// subscribed: this device already holds a subscription.
export function installPush({ permission = "default", answer = "granted", subscribed = false } = {}) {
  const device = { subscription: null, registrations: [] };
  const subscription = {
    endpoint: ENDPOINT,
    expirationTime: null,
    toJSON: () => ({ endpoint: ENDPOINT, expirationTime: null, keys: { p256dh: "p256dh-key", auth: "auth-key" } }),
    unsubscribe: vi.fn(async () => { device.subscription = null; return true; }),
  };
  if (subscribed) device.subscription = subscription;
  const Notification = { permission, requestPermission: vi.fn(async () => { Notification.permission = answer; return answer; }) };
  const subscribe = vi.fn(async () => {
    if (Notification.permission === "denied") throw new DOMException("denied", "NotAllowedError");
    device.subscription = subscription;
    return subscription;
  });
  const registration = {
    scope: "/",
    active: { state: "activated" },
    pushManager: { getSubscription: async () => device.subscription, subscribe, permissionState: async () => Notification.permission },
  };
  const serviceWorker = {
    ready: Promise.resolve(registration),
    register: vi.fn(async (url) => { device.registrations.push(url); return registration; }),
    getRegistration: async () => registration,
    getRegistrations: async () => [registration],
    addEventListener() {},
    removeEventListener() {},
  };
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: serviceWorker });
  window.PushManager = function PushManager() {};
  window.Notification = Notification;
  return Object.assign(device, { handle: subscription, subscribe, requestPermission: Notification.requestPermission, serviceWorker });
}

export function removePush() {
  delete navigator.serviceWorker;
  delete window.PushManager;
  delete window.Notification;
}
