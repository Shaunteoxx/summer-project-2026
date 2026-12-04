import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import App from "./App.jsx";
import { AuthProvider } from "./hooks/useAuth.jsx";
import { BudgetPeriodProvider } from "./hooks/useBudgetPeriod.jsx";
import { AccountsProvider } from "./hooks/useAccounts.jsx";
import { RecurringProvider } from "./hooks/useRecurring.jsx";
import { CategoriesProvider } from "./hooks/useCategories.jsx";
import { ThemeProvider } from "./hooks/useTheme.jsx";
import { ToastProvider } from "./hooks/useToast.jsx";
import { TourProvider } from "./tour/TourProvider.jsx";
import { registerServiceWorker } from "./lib/push";
import { applyAppIcon } from "./lib/appIcon";
import { startEarlyLoad } from "./lib/earlyLoad";
import { keepScreenHeight } from "./lib/screenHeight";
import "./index.css";

// Home's requests (sent by index.html, taken over here) and its page chunk run
// in parallel with /auth/me, rather than each waiting for the one before.
startEarlyLoad();
if (window.location.pathname === "/") import("./pages/HomePage.jsx");

// Before the first render, so the dock never lands short of the screen edge.
keepScreenHeight();

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <ToastProvider>
          <BrowserRouter>
            <AuthProvider>
              <BudgetPeriodProvider>
                <CategoriesProvider>
                  <AccountsProvider>
                    <RecurringProvider>
                      <TourProvider>
                        <App />
                      </TourProvider>
                    </RecurringProvider>
                  </AccountsProvider>
                </CategoriesProvider>
              </BudgetPeriodProvider>
            </AuthProvider>
          </BrowserRouter>
        </ToastProvider>
      </ThemeProvider>
    </MotionConfig>
  </React.StrictMode>
);

// Outside React, so StrictMode's double render can't register twice.
registerServiceWorker();

// The Home Screen icon this device picked under More, in place before anyone
// taps Add to Home Screen.
applyAppIcon();

// iOS Safari only applies :active to an element with a touch listener on it or
// above it. React's root listener usually provides one; this makes the pressed
// states hold for the whole document rather than depending on that detail.
document.addEventListener("touchstart", () => {}, { passive: true });
