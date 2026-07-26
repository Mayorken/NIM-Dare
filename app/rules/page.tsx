import Link from "next/link";

export const metadata = {
  title: "Community rules — NIM Dare",
  description: "What you can and cannot post on NIM Dare, and how reporting works.",
};

export default function RulesPage() {
  return (
    <main className="policy">
      <nav className="policy-nav">
        <Link href="/">← Back to dares</Link>
      </nav>

      <header className="policy-header">
        <p className="kicker">COMMUNITY RULES</p>
        <h1>What belongs on NIM Dare</h1>
        <p className="policy-lede">
          NIM Dare is for playful challenges between friends. These rules apply to
          every dare, caption, photo, video and display name posted here.
        </p>
        <p className="policy-updated">Last updated 26 July 2026</p>
      </header>

      <section>
        <h2>Not allowed, ever</h2>
        <p>
          Content in these categories is removed, and the account behind it can be
          blocked from creating dares.
        </p>
        <ul>
          <li>
            <strong>Dares that could injure someone.</strong> Nothing involving
            choking, breath-holding, swallowing anything harmful, fire, heights,
            traffic, weapons or self-harm. A reward makes a dangerous dare more
            tempting, not less — so these are refused outright.
          </li>
          <li>
            <strong>Anything sexual involving minors.</strong> Zero tolerance. This
            is reported to the relevant authorities, not just removed.
          </li>
          <li>
            <strong>Sexual content and nudity.</strong> Including dares that ask
            someone to undress, send intimate images, or perform sexual acts.
          </li>
          <li>
            <strong>Threats, harassment and hate.</strong> Targeting anyone with
            violence, abuse, or attacks based on who they are.
          </li>
          <li>
            <strong>Doxxing.</strong> Posting or demanding someone&rsquo;s address,
            phone number, workplace, or other private information.
          </li>
          <li>
            <strong>Illegal activity.</strong> Dares to steal, trespass, vandalise,
            or break the law where you are.
          </li>
          <li>
            <strong>Non-consensual recording.</strong> Filming people who have not
            agreed to be filmed, hidden-camera footage, or intimate images shared
            without consent.
          </li>
        </ul>
      </section>

      <section>
        <h2>Consent and other people</h2>
        <p>
          If a dare involves someone else — filming them, pranking them, touching
          them — they must have agreed beforehand. &ldquo;They found it funny
          afterwards&rdquo; is not consent. Do not post media of anyone who has not
          agreed to appear in it, and never post media of children.
        </p>
      </section>

      <section>
        <h2>Spam and manipulation</h2>
        <ul>
          <li>No advertising, referral farming, or repeated near-identical dares.</li>
          <li>
            No moving payment off-platform, asking for deposits up front, or
            promising guaranteed returns.
          </li>
          <li>
            <strong>Never share a seed phrase, recovery phrase or private key</strong>
            {" "}— with us or with anyone. No legitimate dare will ever ask for one.
          </li>
          <li>No impersonating other people, brands, or NIM Dare itself.</li>
          <li>
            No creating extra accounts or clearing cookies to get around a limit or
            a removal.
          </li>
        </ul>
      </section>

      <section>
        <h2>Reporting</h2>
        <p>
          Every dare and every submission has a <strong>Report</strong> control. You
          do not need a wallet or an account to use it.
        </p>
        <ul>
          <li>
            Pick the closest reason and add detail if it helps. One report per
            person per item is counted.
          </li>
          <li>
            When enough different people report the same item, it is hidden
            automatically while a moderator reviews it.
          </li>
          <li>
            A moderator can restore content that was hidden unfairly, or remove it
            permanently. Both outcomes are recorded.
          </li>
          <li>
            Reports are not anonymous to us — we keep a one-way hash so the same
            person cannot report an item repeatedly — but they are never shown to
            the person you reported.
          </li>
        </ul>
        <p className="policy-note">
          Deliberately false or mass reporting is itself a rule violation.
        </p>
      </section>

      <section>
        <h2>Uploads</h2>
        <p>
          Photos and videos are held for review before anyone else can see them.
          Accepted formats are JPEG, PNG, GIF, WebP and MP4, up to 8 MB. Upload only
          media you made or have the right to post.
        </p>
      </section>

      <section>
        <h2>Cancelling a dare</h2>
        <p>
          The creator of a dare can cancel it at any time before a prize has been
          paid. See <Link href="/payments">Payments and disputes</Link> for what
          that means for the reward.
        </p>
      </section>

      <section>
        <h2>If your content is removed</h2>
        <p>
          Removals are recorded with a reason. If you think a decision was wrong,
          reply to the notice you were shown and a moderator will look again.
          Repeated or severe violations end in a permanent block.
        </p>
      </section>

      <footer className="policy-footer">
        <Link href="/payments">Payments and disputes →</Link>
      </footer>
    </main>
  );
}
