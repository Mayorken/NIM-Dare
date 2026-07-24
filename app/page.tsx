"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { init, type ErrorResponse, type NimiqProvider } from "@nimiq/mini-app-sdk";

type Dare = {
  id: string;
  emoji: string;
  title: string;
  reward: number;
  players: number;
  deadlineAt: string;
  createdAt: string;
  accent: string;
  creatorAddress: string | null;
  status: string;
  joined: boolean;
};

type WalletState = {
  address: string;
  blockNumber: number | null;
  consensus: boolean;
  network: string;
  status: "idle" | "connecting" | "connected" | "unavailable" | "error";
};

const initialWallet: WalletState = {
  address: "",
  blockNumber: null,
  consensus: false,
  network: "",
  status: "idle",
};

function isErrorResponse(value: unknown): value is ErrorResponse {
  return Boolean(value && typeof value === "object" && "error" in value);
}

function formatAddress(address: string) {
  return address.length > 16 ? `${address.slice(0, 7)}…${address.slice(-5)}` : address;
}

function messageFromError(error: unknown) {
  if (isErrorResponse(error)) return error.error.message;
  if (error instanceof Error) return error.message;
  return "The wallet request could not be completed.";
}

function timeRemaining(deadlineAt: string) {
  const milliseconds = new Date(deadlineAt).getTime() - Date.now();
  if (milliseconds <= 0) return "Ended";
  const hours = Math.ceil(milliseconds / 3_600_000);
  if (hours < 24) return `${hours} hr left`;
  const days = Math.ceil(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} left`;
}

export default function Home() {
  const [view, setView] = useState<"discover" | "created">("discover");
  const [showCreate, setShowCreate] = useState(false);
  const [showWallet, setShowWallet] = useState(false);
  const [toast, setToast] = useState("");
  const [title, setTitle] = useState("");
  const [reward, setReward] = useState("5");
  const [dares, setDares] = useState<Dare[]>([]);
  const [daresStatus, setDaresStatus] = useState<"loading" | "ready" | "error">("loading");
  const [creating, setCreating] = useState(false);
  const [wallet, setWallet] = useState<WalletState>(initialWallet);
  const [payoutRecipient, setPayoutRecipient] = useState("");
  const [payoutAmount, setPayoutAmount] = useState("1");
  const [paymentStatus, setPaymentStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [transactionHash, setTransactionHash] = useState("");
  const providerRef = useRef<NimiqProvider | null>(null);

  const isInsideNimiqPay = typeof window !== "undefined" && Boolean(window.nimiq);
  const visibleDares = useMemo(
    () => view === "created" && wallet.address
      ? dares.filter((dare) => dare.creatorAddress === wallet.address)
      : dares,
    [dares, view, wallet.address],
  );

  useEffect(() => {
    if (!window.nimiq) {
      setWallet((current) => ({ ...current, status: "unavailable" }));
      return;
    }

    providerRef.current = window.nimiq;
    setWallet((current) => ({
      ...current,
      network: window.nimiq?.getNetwork() || "Nimiq",
      status: "idle",
    }));
  }, []);

  useEffect(() => {
    let active = true;

    fetch("/api/dares")
      .then(async (response) => {
        const payload = await response.json() as { dares?: Dare[]; error?: string };
        if (!response.ok) throw new Error(payload.error || "Unable to load dares.");
        if (active) {
          setDares(payload.dares ?? []);
          setDaresStatus("ready");
        }
      })
      .catch(() => {
        if (active) setDaresStatus("error");
      });

    return () => {
      active = false;
    };
  }, []);

  function notify(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  }

  async function createDare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Math.max(1, Number(reward) || 1);
    setCreating(true);

    try {
      const response = await fetch("/api/dares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          reward: amount,
          creatorAddress: wallet.address || undefined,
        }),
      });
      const payload = await response.json() as { dare?: Dare; error?: string };
      if (!response.ok || !payload.dare) {
        throw new Error(payload.error || "Unable to create dare.");
      }

      setDares((current) => [payload.dare as Dare, ...current]);
      setTitle("");
      setReward("5");
      setShowCreate(false);
      setView("created");
      notify("Dare saved — it will still be here when you return.");
    } catch (error) {
      notify(messageFromError(error));
    } finally {
      setCreating(false);
    }
  }

  async function connectWallet() {
    if (!window.nimiq) {
      setWallet((current) => ({ ...current, status: "unavailable" }));
      setShowWallet(true);
      return;
    }

    setWallet((current) => ({ ...current, status: "connecting" }));
    setShowWallet(true);

    try {
      const provider = await init({ timeout: 5000 });
      providerRef.current = provider;
      const accountsResult = await provider.listAccounts();

      if (isErrorResponse(accountsResult)) throw accountsResult;
      if (!accountsResult.length) throw new Error("No Nimiq account was shared.");

      const [consensus, blockNumber] = await Promise.all([
        provider.isConsensusEstablished(),
        provider.getBlockNumber(),
      ]);

      setWallet({
        address: accountsResult[0],
        blockNumber,
        consensus,
        network: provider.getNetwork() || "Nimiq",
        status: "connected",
      });
      notify("Nimiq Pay connected.");
    } catch (error) {
      setWallet((current) => ({ ...current, status: "error" }));
      notify(messageFromError(error));
    }
  }

  async function sendPayout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const provider = providerRef.current;

    if (!provider || wallet.status !== "connected") {
      notify("Connect Nimiq Pay before sending a payout.");
      return;
    }

    const amount = Number(payoutAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      notify("Enter a valid NIM amount.");
      return;
    }

    setPaymentStatus("sending");
    setTransactionHash("");

    try {
      const result = await provider.sendBasicTransactionWithData({
        recipient: payoutRecipient.trim(),
        value: Math.round(amount * 100_000),
        data: "NIM Dare payout",
      });

      if (isErrorResponse(result)) throw result;

      setTransactionHash(result);
      setPaymentStatus("sent");
      notify(`${amount} NIM payout approved.`);
    } catch (error) {
      setPaymentStatus("error");
      notify(messageFromError(error));
    }
  }

  function openInNimiqPay() {
    const miniAppUrl = encodeURIComponent(window.location.href);
    window.location.href = `nimiqpay://miniapp?url=${miniAppUrl}`;
  }

  async function joinDare(dare: Dare) {
    if (dare.joined) {
      notify("You’re already in this dare.");
      return;
    }

    try {
      const response = await fetch(`/api/dares/${encodeURIComponent(dare.id)}/join`, {
        method: "POST",
      });
      const payload = await response.json() as { joined?: boolean; players?: number; error?: string };
      if (!response.ok) throw new Error(payload.error || "Unable to join dare.");

      setDares((current) => current.map((item) => item.id === dare.id
        ? { ...item, joined: true, players: payload.players ?? item.players + 1 }
        : item));
      notify(`You joined “${dare.title}”`);
    } catch (error) {
      notify(messageFromError(error));
    }
  }

  return (
    <main>
      <header className="topbar">
        <button className="brand" onClick={() => setView("discover")} aria-label="NIM Dare home">
          <span className="brand-bolt">↯</span>
          <span>NIM DARE</span>
        </button>
        <button className={`wallet-button ${wallet.status === "connected" ? "connected" : ""}`} onClick={connectWallet}>
          <span className="status-dot" />
          {wallet.status === "connecting"
            ? "Connecting…"
            : wallet.status === "connected"
              ? formatAddress(wallet.address)
              : "Connect wallet"}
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

        {daresStatus === "loading" && <div className="feed-state">Loading live dares…</div>}
        {daresStatus === "error" && <div className="feed-state error">Dares could not be loaded. Try refreshing.</div>}
        {daresStatus === "ready" && visibleDares.length === 0 && (
          <div className="feed-state">
            {view === "created" ? "Connect Nimiq Pay, then create your first dare." : "No dares yet. Start the chain."}
          </div>
        )}

        <div className="dare-grid">
          {visibleDares.map((dare) => {
            const isJoined = dare.joined;
            return (
              <article className={`dare-card ${dare.accent}`} key={dare.id}>
                <div className="card-top">
                  <span className="emoji-badge">{dare.emoji}</span>
                  <span className="reward-pill">{dare.reward} NIM</span>
                </div>
                <h3>{dare.title}</h3>
                <div className="card-meta">
                  <span>{dare.players} playing</span>
                  <span>•</span>
                  <span>{timeRemaining(dare.deadlineAt)}</span>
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
              <button className="primary-cta form-submit" type="submit" disabled={creating}>
                {creating ? "SAVING DARE…" : "CREATE DARE"} <span>↗</span>
              </button>
              <p className="approval-note">The reward is a pledge until you approve a payout to the winner in Nimiq Pay.</p>
            </form>
          </section>
        </div>
      )}

      {showWallet && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setShowWallet(false)}>
          <section className="wallet-sheet" role="dialog" aria-modal="true" aria-labelledby="wallet-title" onMouseDown={(e) => e.stopPropagation()}>
            <button className="close-button" onClick={() => setShowWallet(false)} aria-label="Close">×</button>
            <div className="wallet-mark">N</div>
            {wallet.status === "connected" ? (
              <>
                <p className="kicker wallet-kicker">NIMIQ PAY CONNECTED</p>
                <h2 id="wallet-title">Your wallet is ready</h2>
                <div className="wallet-details">
                  <div>
                    <span>Address</span>
                    <strong>{wallet.address}</strong>
                  </div>
                  <div>
                    <span>Network</span>
                    <strong>{wallet.network || "Nimiq"}</strong>
                  </div>
                  <div>
                    <span>Consensus</span>
                    <strong>{wallet.consensus ? "Ready" : "Syncing"}</strong>
                  </div>
                  <div>
                    <span>Block</span>
                    <strong>{wallet.blockNumber?.toLocaleString() || "—"}</strong>
                  </div>
                </div>
                <form className="payout-form" onSubmit={sendPayout}>
                  <div className="payout-heading">
                    <div>
                      <span className="kicker">REAL NIM PAYMENT</span>
                      <h3>Send a winner payout</h3>
                    </div>
                    <span className="live-badge">LIVE</span>
                  </div>
                  <label>
                    Winner’s Nimiq address
                    <input
                      value={payoutRecipient}
                      onChange={(event) => setPayoutRecipient(event.target.value)}
                      placeholder="NQ…"
                      required
                    />
                  </label>
                  <label>
                    Amount
                    <div className="reward-input">
                      <input
                        type="number"
                        min="0.00001"
                        step="0.00001"
                        value={payoutAmount}
                        onChange={(event) => setPayoutAmount(event.target.value)}
                        required
                      />
                      <strong>NIM</strong>
                    </div>
                  </label>
                  <button className="primary-cta form-submit" type="submit" disabled={paymentStatus === "sending"}>
                    {paymentStatus === "sending" ? "WAITING FOR APPROVAL…" : "REVIEW PAYOUT IN NIMIQ PAY"} <span>↗</span>
                  </button>
                  <p className="approval-note">Nimiq Pay shows a native confirmation before anything is sent.</p>
                  {paymentStatus === "sent" && transactionHash && (
                    <div className="tx-success">
                      <strong>Payment sent</strong>
                      <span title={transactionHash}>{formatAddress(transactionHash)}</span>
                    </div>
                  )}
                </form>
              </>
            ) : (
              <>
                <p className="kicker wallet-kicker">{isInsideNimiqPay ? "NIMIQ PAY DETECTED" : "WALLET REQUIRED"}</p>
                <h2 id="wallet-title">{isInsideNimiqPay ? "Connect your NIM account" : "Open in Nimiq Pay"}</h2>
                <p>
                  {wallet.status === "error"
                    ? "The request was declined or could not be completed. You can try connecting again."
                    : isInsideNimiqPay
                      ? "Nimiq Pay will ask which account you want to share. Your private keys always stay in the wallet."
                      : "Real wallet access is available when this Mini App runs inside Nimiq Pay."}
                </p>
                {isInsideNimiqPay ? (
                  <button className="primary-cta" onClick={connectWallet} disabled={wallet.status === "connecting"}>
                    {wallet.status === "connecting" ? "WAITING FOR NIMIQ PAY…" : "CONNECT NIM ACCOUNT"}
                  </button>
                ) : (
                  <>
                    <button className="primary-cta" onClick={openInNimiqPay}>OPEN NIMIQ PAY <span>↗</span></button>
                    <p className="browser-note">You can continue browsing the prototype here without connecting.</p>
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}
