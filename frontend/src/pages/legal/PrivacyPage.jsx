import { LegalPage, LegalSection, LegalList, SupportEmail, DATA_CONTACT } from "./LegalPage";

export const PRIVACY_UPDATED = "8\u00a0December 2026";

/*
 * The processor list below must match the services the app actually calls
 * (spec, *Legal pages* invariant). Adding a third-party service means adding
 * it here, and a new script source also reopens ADR 0043.
 */
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated={PRIVACY_UPDATED}>
      <p>
        Broke No More is a free budgeting app for students in Singapore, built
        and run by {DATA_CONTACT}. This policy explains what the app collects,
        who handles it, how long it&apos;s kept, and how to get a copy or have
        it deleted. There are no ads and no analytics, and your data is never
        sold.
      </p>

      <LegalSection title="What We Collect">
        <LegalList>
          <li>
            <strong className="font-semibold text-ink">From Google, when you sign in:</strong>{" "}
            your name, email address, profile photo and Google account ID. The
            app never sees your Google password.
          </li>
          <li>
            <strong className="font-semibold text-ink">What you enter:</strong>{" "}
            transactions, transfers, bank account names, categories, repeating
            entries, savings targets and budget periods.
          </li>
          <li>
            <strong className="font-semibold text-ink">Friends:</strong> your
            username, avatar, the friends you add and your friend requests.
          </li>
          <li>
            <strong className="font-semibold text-ink">Notifications, if you turn them on:</strong>{" "}
            a push subscription for each device (an address from your
            browser&apos;s push service, with the browser and device name), the
            hours you chose and your time zone.
          </li>
          <li>
            <strong className="font-semibold text-ink">Settings:</strong> your
            budget mode, which tours you&apos;ve seen and similar preferences.
          </li>
        </LegalList>
        <p>
          The app doesn&apos;t connect to your bank. Every amount is one you
          typed, and it never asks for bank logins, card numbers or your
          location.
        </p>
        <p>
          On your device, your sign-in token and a few display preferences
          (such as light or dark mode) are kept in your browser&apos;s storage.
          Signing in sets one short-lived cookie that protects the sign-in
          itself. There are no tracking cookies.
        </p>
      </LegalSection>

      <LegalSection title="How We Use It">
        <LegalList>
          <li>To run your budget: what you can spend today, your streak and your stats.</li>
          <li>To send the reminders you turn on, at the hours you pick.</li>
          <li>
            To show friends you&apos;ve added your savings rate as a percentage
            on the leaderboard. They never see your amounts or entries.
          </li>
          <li>To keep the app working and safe, such as limiting abuse and fixing errors.</li>
        </LegalList>
        <p>
          Other signed-in users can find you by your username in friend search.
          Your Google photo is shown only to people you&apos;re friends with.
        </p>
      </LegalSection>

      <LegalSection title="Who Processes Your Data">
        <p>These services handle your data so the app can run:</p>
        <LegalList>
          <li>
            <strong className="font-semibold text-ink">Google Sign-In</strong> confirms who you
            are when you sign in. Profile photos load straight from
            Google&apos;s servers, so Google sees your IP address whenever one
            is shown to you.
          </li>
          <li>
            <strong className="font-semibold text-ink">MongoDB Atlas</strong>, on Amazon Web
            Services in Singapore, is the database that stores your account and
            everything you enter.
          </li>
          <li>
            <strong className="font-semibold text-ink">Google Cloud</strong>, in its Singapore
            region, runs the app&apos;s server, keeps its logs and holds the
            nightly backups.
          </li>
          <li>
            <strong className="font-semibold text-ink">Vercel</strong> serves the app&apos;s web
            pages from its global edge network, and sees your IP address and
            browser the way any website host does.
          </li>
          <li>
            <strong className="font-semibold text-ink">Google Fonts</strong> supplies the
            app&apos;s typeface, and sees your IP address when it loads.
          </li>
          <li>
            <strong className="font-semibold text-ink">Your browser&apos;s push service</strong>{" "}
            (Apple, Google, Mozilla or Microsoft, depending on your device)
            delivers notifications if you turn them on, including the figures
            in them.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="How Long We Keep It">
        <p>
          Your data is kept until you delete your account with Delete Account
          on More. That removes your account, entries, budget periods and push
          subscriptions at once, and takes you off your friends&apos; lists.
        </p>
        <p>
          A copy can remain in the nightly backups, which are kept in Singapore
          for 14 days and then deleted, so within 14 days of Delete Account
          your data is gone from those too. Server logs are deleted by Google
          Cloud after 30 days.
        </p>
        <p>
          A demo needs no Google account. Its sandbox is deleted when you sign
          out or when it expires.
        </p>
      </LegalSection>

      <LegalSection title="Your Rights">
        <p>
          Singapore&apos;s Personal Data Protection Act 2012 (PDPA) governs how
          your data is handled. You can ask for a copy of your data, ask for it
          to be corrected, or withdraw your consent. Email <SupportEmail /> from
          the address you sign in with, and you&apos;ll get an answer within 30
          days.
        </p>
        <p>
          You can also correct most things yourself in the app. Remove Friend
          stops sharing with that person, and Delete Account withdraws your
          consent and removes everything.
        </p>
      </LegalSection>

      <LegalSection title="Keeping It Safe">
        <p>
          Your data travels over HTTPS and is stored encrypted by the services
          above. No system is perfectly secure, so if a breach affects your
          data, you and the Personal Data Protection Commission will be told as
          the PDPA requires.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          {DATA_CONTACT} is responsible for data protection at Broke No More.
          Write to <SupportEmail />.
        </p>
      </LegalSection>

      <LegalSection title="Changes to This Policy">
        <p>
          If this policy changes, the date at the top changes with it and the
          app will tell you.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
