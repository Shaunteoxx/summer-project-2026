import { LegalPage, LegalSection, LegalList, SupportEmail, DATA_CONTACT } from "./LegalPage";

export const TERMS_UPDATED = "8\u00a0December 2026";

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Use" updated={TERMS_UPDATED}>
      <p>
        These terms cover your use of Broke No More. By signing in, you agree
        to them and to the Privacy Policy. Trying the demo doesn&apos;t need
        either.
      </p>

      <LegalSection title="A Free Beta">
        <p>
          Broke No More is free and in beta. It&apos;s offered as is and as
          available: there&apos;s no promise it will always be up, free of
          errors, or keep every feature it has today.
        </p>
      </LegalSection>

      <LegalSection title="Not Financial Advice">
        <p>
          The app does arithmetic on the numbers you enter. What it shows is a
          guide, not financial advice, and decisions about your money are
          yours. Keep your own records of anything important.
        </p>
      </LegalSection>

      <LegalSection title="Your Account">
        <p>
          You sign in with a Google account, so you need to be old enough to
          have one. You&apos;re responsible for what happens in your account,
          so keep your Google account secure. What you enter stays yours. You
          let the app store and process it only to run the app for you.
        </p>
      </LegalSection>

      <LegalSection title="Acceptable Use">
        <p>Please don&apos;t:</p>
        <LegalList>
          <li>try to get into other people&apos;s accounts or data</li>
          <li>use scripts, bots or other automation to sign up, add entries or send friend requests</li>
          <li>impersonate someone, or pick a username that&apos;s offensive or misleading</li>
          <li>overload the app or try to stop it working for others</li>
          <li>use it for anything unlawful</li>
        </LegalList>
        <p>
          If you find a security problem, email <SupportEmail /> instead of
          testing it on other people&apos;s data.
        </p>
      </LegalSection>

      <LegalSection title="Suspending Accounts">
        <p>
          Accounts that break these terms, or put the app or other users at
          risk, may be suspended or deleted. Where it&apos;s reasonable, you&apos;ll
          get an email first. You can stop using the app and delete your
          account at any time.
        </p>
      </LegalSection>

      <LegalSection title="Liability">
        <p>
          As far as the law allows, {DATA_CONTACT} isn&apos;t liable for any
          loss from using the app or from it being unavailable, including lost
          data or decisions made on what it showed. Nothing here takes away
          rights you have under Singapore law that can&apos;t be excluded.
        </p>
      </LegalSection>

      <LegalSection title="Changes to These Terms">
        <p>
          Changes will be announced in the app, and the date at the top will
          change with them. Using the app after a change means you accept the
          new terms.
        </p>
      </LegalSection>

      <LegalSection title="Governing Law">
        <p>These terms are governed by the laws of Singapore.</p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          Questions about these terms go to <SupportEmail />.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
