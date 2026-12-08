import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const APP = "Broke No More";
const TITLES = {
  "/": "Home",
  "/plan": "Plan",
  "/transactions": "Transactions",
  "/tracker": "Tracker",
  "/stats": "Stats",
  "/friends": "Friends",
  "/more": "More",
  "/login": "Log In",
  "/privacy": "Privacy Policy",
  "/terms": "Terms of Use",
};

/** Sets the tab's title to "<Page> · Broke No More", so a screen reader (and
 *  the tab strip) says where you are after a route change. */
export function useRouteTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    const page = TITLES[pathname];
    document.title = page ? `${page} · ${APP}` : APP;
  }, [pathname]);
}
