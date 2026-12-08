import { useId } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { ChevronLeft } from "lucide-react";

import PageWrapper from "@/components/PageWrapper";
import { useAuth } from "@/hooks/useAuth";
import { SUPPORT_EMAIL } from "@/lib/support";

/**
 * The legal pages' frame when nobody is signed in: no top bar and no dock,
 * just the page, clear of the notch and the home indicator. Signed in, the
 * pages sit in the normal app layout instead (App.jsx).
 */
export function PublicLegalLayout() {
  return (
    <div className="min-h-[100dvh] bg-canvas pb-safe pt-safe">
      <main className="mx-auto w-full max-w-app">
        <Outlet />
      </main>
    </div>
  );
}

/**
 * One legal page: Back, the title, its single "Last updated" date, then the
 * sections. Static copy, so there's nothing to load and nothing to fail.
 */
export function LegalPage({ title, updated, children }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { key } = useLocation();

  // Back goes where the reader came from: the sign-in screen or More, which
  // pushed this page onto history. Opened straight from a link (the Google
  // consent screen, a shared URL) there's nothing behind it, so Back goes to
  // whichever of the two fits.
  const back = () => {
    if (key !== "default") navigate(-1);
    else navigate(user ? "/more" : "/login", { replace: true });
  };

  return (
    // Signed out there's no dock to clear, so the page keeps a plain bottom
    // margin instead of the dock's.
    <PageWrapper className={user ? "" : "!pb-12"}>
      <button
        type="button"
        onClick={back}
        className="-ml-2 inline-flex min-h-[44px] items-center gap-0.5 rounded-sm pl-1 pr-2.5 text-[15px] font-medium text-ink-2 transition-colors duration-base ease-out hover:bg-surface-2 active:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronLeft aria-hidden="true" className="h-5 w-5" />
        Back
      </button>

      <h1 className="mt-3 break-words text-[28px] font-semibold leading-[1.15] tracking-[-0.03em]">
        {title}
      </h1>
      <p className="mt-2 text-meta text-ink-3">Last updated {updated}</p>

      <div className="mt-6 max-w-prose space-y-7 text-[15px] leading-relaxed text-ink-2">
        {children}
      </div>
    </PageWrapper>
  );
}

/** A titled part of a legal page, announced as a region under its heading. */
export function LegalSection({ title, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="break-words text-[17px] font-semibold tracking-[-0.01em] text-ink">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function LegalList({ children }) {
  return <ul className="list-disc space-y-2 pl-5 marker:text-ink-3">{children}</ul>;
}

/**
 * The support address as a mail link. It moves to its own line rather than
 * splitting mid-word, and only where even that's too narrow (320px at 200%
 * text) does it break, after the @.
 */
export function SupportEmail() {
  const [name, domain] = SUPPORT_EMAIL.split("@");
  return (
    <a
      href={`mailto:${SUPPORT_EMAIL}`}
      className="inline-block max-w-full break-words font-medium text-ink underline decoration-ink-3 underline-offset-2"
    >
      {name}@<wbr />
      {domain}
    </a>
  );
}

/** Who answers for the app's data (ADR 0042). */
export const DATA_CONTACT = "Shaun Teo";
