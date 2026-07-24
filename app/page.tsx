"use client";

import { FormEvent, useMemo, useState } from "react";

type Dare = {
  emoji: string;
  title: string;
  reward: number;
  players: number;
  time: string;
  accent: string;
};

const seedDares: Dare[] = [
  {
    emoji: "⚡",
    title: "Make me laugh in one sentence",
    reward: 5,
    players: 18,
    time: "42 min left",
    accent: "yellow",
  },
  {
    emoji: "🎵",
    title: "Name this song from three clues",
    reward: 3,
    players: 9,
    time: "2 hr left",
    accent: "lilac",
  },
  {
    emoji: "🏃",
    title: "20 push-ups in 30 seconds",
    reward: 10,
    players: 24,
    time: "Today",
    accent: "mint",
  },
];

export default function Home() {
  const [view, setView] = useState<"discover" | "created">("discover");
  const [showCreate, setShowCreate] = useState(false);
  const [showWallet, setShowWallet] = useState(false);
  const [toast, setToast] = useState("");
  const [joined, setJoined] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [reward, setReward] = useState("5");
  const [created, setCreated] = useState<Dare[]>([]);

  const dares = useMemo(() => [...created, ...seedDares], [created]);

  function notify(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  }

  function createDare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Math.max(1, Number(reward) || 1);
    setCreated([
      {
        emoji: "🔥",
        title: title.trim(),
        reward: amount,
        players: 0,
        time: "24 hr left",
        accent: "orange",
      },
      ...created,
    ]);
    setTitle("");
    setReward("5");
    setShowCreate(false);
    setView("created");
    notify("Dare created — your share link is ready.");
  }

  function joinDare(dare: Dare) {
    if (!joined.includes(dare.title)) {
      setJoined([...joined, dare.title]);
      notify(`You joined “${dare.title}”`);
    } else {
      notify("You’re already in this dare.");
    }
  }

  return (
    <main>
      <header className="topbar">
        <button className="brand" onClick={() => setView("discover")} aria-label="NIM Dare home">
          <span className="brand-bolt">↯</span>
          <span>NIM DARE</span>
        </button>
        <button className="wallet-button" onClick={() => setShowWallet(true)}>
          <span className="status-dot" />
          Connect wallet
        </button>
      </header>

      <section className="hero">
        <div className="eyebrow"><span>●</span> LIVE CHALLENGES</div>
        <h1>
          DARE YOUR
          <br />
          FRIENDS. <span className="scribble">WIN NIM.</span>
        </h1>
        <p className="hero-copy">
          Create a challenge, add a reward, and send it to anyone.
          Winners get paid. The chain keeps going.
        </p>
        <button className="primary-cta" onClick={() => setShowCreate(true)}>
          START A DARE <span>↗</span>
        </button>
        <div className="mini-proof">
          <div className="avatar-stack" aria-hidden="true">
            <span>😎</span><span>🤠</span><span>🤩</span>
          </div>
          <p><strong>2,418 dares</strong><br />completed this week</p>
        </div>
        <div className="hero-sticker">
          <span>WIN</span>
          <strong>5</strong>
          <span>NIM</span>
        </div>
        <div className="loop-arrow" aria-hidden="true">↪</div>
      </section>

      <section className="feed">
        <div className="section-heading">
          <div>
            <p className="kicker">TRENDING NOW</p>
            <h2>Pick your dare</h2>
          </div>
          <button className="filter-button" aria-label="Filter challenges">All dares <span>⌄</span></button>
        </div>

        <div className="dare-grid">
          {dares.map((dare) => {
            const isJoined = joined.includes(dare.title);
            return (
              <article className={`dare-card ${dare.accent}`} key={dare.title}>
                <div className="card-top">
                  <span className="emoji-badge">{dare.emoji}</span>
                  <span className="reward-pill">{dare.reward} NIM</span>
                </div>
                <h3>{dare.title}</h3>
                <div className="card-meta">
                  <span>{dare.players + (isJoined ? 1 : 0)} playing</span>
                  <span>•</span>
                  <span>{dare.time}</span>
                </div>
                <button className={isJoined ? "join-button joined" : "join-button"} onClick={() => joinDare(dare)}>
                  {isJoined ? "YOU’RE IN ✓" : "TAKE THE DARE →"}
                </button>
              </article>
            );
          })}
        </div>
      </section>

      <section className="chain-strip">
        <p>CREATE</p><span>→</span><p>SHARE</p><span>→</span><p>WIN NIM</p><span>→</span><p>DARE AGAIN</p>
      </section>

      <nav className="mobile-nav" aria-label="App navigation">
        <button className={view === "discover" ? "active" : ""} onClick={() => setView("discover")}><span>⌂</span>Discover</button>
        <button className="create-fab" onClick={() => setShowCreate(true)} aria-label="Create a dare">＋</button>
        <button className={view === "created" ? "active" : ""} onClick={() => setView("created")}><span>◇</span>My dares</button>
      </nav>

      {showCreate && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setShowCreate(false)}>
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="create-title" onMouseDown={(e) => e.stopPropagation()}>
            <button className="close-button" onClick={() => setShowCreate(false)} aria-label="Close">×</button>
            <p className="kicker">NEW CHALLENGE</p>
            <h2 id="create-title">What’s the dare?</h2>
            <form onSubmit={createDare}>
              <label>
                Challenge
                <textarea value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Make me laugh in one sentence…" maxLength={90} required />
                <span className="counter">{title.length}/90</span>
              </label>
              <label>
                Reward
                <div className="reward-input">
                  <input type="number" min="1" step="1" value={reward} onChange={(e) => setReward(e.target.value)} required />
                  <strong>NIM</strong>
                </div>
              </label>
              <div className="quick-amounts">
                {[3, 5, 10, 25].map((amount) => (
                  <button type="button" key={amount} onClick={() => setReward(String(amount))}>{amount}</button>
                ))}
              </div>
              <button className="primary-cta form-submit" type="submit">CREATE & FUND DARE <span>↗</span></button>
              <p className="approval-note">Nimiq Pay will ask you to approve the reward.</p>
            </form>
          </section>
        </div>
      )}

      {showWallet && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setShowWallet(false)}>
          <section className="wallet-sheet" role="dialog" aria-modal="true" aria-labelledby="wallet-title" onMouseDown={(e) => e.stopPropagation()}>
            <button className="close-button" onClick={() => setShowWallet(false)} aria-label="Close">×</button>
            <div className="wallet-mark">N</div>
            <h2 id="wallet-title">Open in Nimiq Pay</h2>
            <p>Wallet actions become available when this Mini App runs inside Nimiq Pay. You can explore the demo here.</p>
            <button className="primary-cta" onClick={() => { setShowWallet(false); notify("Demo mode is active."); }}>CONTINUE IN DEMO</button>
          </section>
        </div>
      )}

      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}
