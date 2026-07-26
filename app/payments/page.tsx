import Link from "next/link";

export const metadata = {
  title: "Payments and disputes — NIM Dare",
  description:
    "How NIM Dare rewards work, what we do and do not guarantee, and how disputes are handled.",
};

export default function PaymentsPage() {
  return (
    <main className="policy">
      <nav className="policy-nav">
        <Link href="/">← Back to dares</Link>
      </nav>

      <header className="policy-header">
        <p className="kicker">PAYMENTS AND DISPUTES</p>
        <h1>How rewards actually work</h1>
        <p className="policy-lede">
          Read this before you create a dare or take one. It describes exactly what
          a reward is, and what it is not.
        </p>
        <p className="policy-updated">Last updated 26 July 2026</p>
      </header>

      <section className="policy-callout">
        <h2>A reward is a promise, not an escrow</h2>
        <p>
          When someone creates a dare, <strong>no NIM is taken, locked or held</strong>
          {" "}by NIM Dare. The reward shown on a card is what the creator says they
          intend to pay. It stays in the creator&rsquo;s own wallet until they choose
          to send it.
        </p>
        <p>
          <strong>NIM Dare never holds your funds and cannot pay you on a
          creator&rsquo;s behalf.</strong> If a creator does not pay, we have nothing
          to release to you.
        </p>
      </section>

      <section>
        <h2>How a payout happens</h2>
        <ol>
          <li>The creator decides who won. This is entirely their judgement.</li>
          <li>
            They approve a transfer in their Nimiq wallet. The wallet shows the
            exact recipient address and amount before anything is signed.
          </li>
          <li>
            The transaction is broadcast to the Nimiq network by the wallet, not by
            us. We record the resulting transaction hash so the dare shows as paid.
          </li>
        </ol>
        <p>
          Because the transfer happens directly between wallets on a public
          blockchain, <strong>it cannot be reversed, cancelled or refunded</strong> by
          NIM Dare, by the creator, or by anyone else once it is confirmed.
        </p>
      </section>

      <section>
        <h2>What we do not guarantee</h2>
        <ul>
          <li>
            <strong>That a creator will pay.</strong> Choosing a winner and sending
            the reward are voluntary acts by the creator.
          </li>
          <li>
            <strong>That a winner is chosen fairly.</strong> Creators judge their own
            dares. There is no appeal to us over who won.
          </li>
          <li>
            <strong>That a dare is safe, legal, or possible where you are.</strong>
            {" "}You take part at your own risk and are responsible for your own
            safety and for obeying local law.
          </li>
          <li>
            <strong>The value of NIM.</strong> Cryptocurrency values change. Nothing
            here is financial advice, and we are not a licensed financial services
            provider.
          </li>
        </ul>
      </section>

      <section>
        <h2>Cancelled and expired dares</h2>
        <p>
          A creator can cancel a dare at any point before a prize has been paid, and
          dares close automatically at their deadline.
        </p>
        <ul>
          <li>
            Because nothing was ever escrowed, <strong>cancelling takes nothing from
            anyone who joined</strong> — no stake, no entry fee, no deposit.
          </li>
          <li>
            A cancelled or expired dare creates <strong>no obligation to pay</strong>
            {" "}anyone, and no debt owed by the creator.
          </li>
          <li>
            A dare that has already paid its winner <strong>cannot</strong> be
            cancelled or edited. That record is final.
          </li>
        </ul>
      </section>

      <section>
        <h2>Fees</h2>
        <p>
          NIM Dare charges no fee and takes no cut. The Nimiq network charges its own
          transaction fee, which the sending wallet shows before you approve.
        </p>
      </section>

      <section>
        <h2>Disputes</h2>
        <p>
          Disputes about who won, or about a creator who did not pay, are between the
          people involved. <strong>We are not a party to them and cannot arbitrate,
          reverse a transaction, or compel a payment.</strong>
        </p>
        <p>What we can do:</p>
        <ul>
          <li>
            Act on <Link href="/rules">rules violations</Link> — including dares
            created with no intention of ever paying, which we treat as a scam.
          </li>
          <li>Remove content and block accounts that repeatedly break the rules.</li>
          <li>
            Show the recorded transaction hash for any dare marked paid, so a payment
            can be checked independently on the Nimiq network.
          </li>
        </ul>
        <p className="policy-note">
          Only the creator of a dare can record its payout, and only after proving
          control of their wallet by signing a message. Signing to prove ownership
          never moves any NIM.
        </p>
      </section>

      <section>
        <h2>Report a payment problem</h2>
        <p>
          If a creator took part in a dare in bad faith — for example advertising a
          reward they never intended to send, or asking you to pay them first —
          report the dare and choose <strong>Scam</strong>. Never send NIM to a
          creator to &ldquo;unlock&rdquo; a prize; no legitimate dare requires it.
        </p>
      </section>

      <footer className="policy-footer">
        <Link href="/rules">Community rules →</Link>
      </footer>
    </main>
  );
}
