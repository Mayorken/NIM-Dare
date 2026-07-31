"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { init, type ErrorResponse, type NimiqProvider } from "@nimiq/mini-app-sdk";
import { truncateUtf8 } from "../lib/nimiq-data.ts";

type Dare = {
  id: string;
  emoji: string;
  title: string;
  reward: number;
  players: number;
  referrals: number;
  submissionCount: number;
  creatorStats: { dares: number; paid: number; payoutRate: number };
  deadlineAt: string;
  createdAt: string;
  accent: string;
  /** Only sent for dares the viewer owns; null for everyone else's. */
  creatorAddress: string | null;
  isCreator: boolean;
  status: string;
  winnerAddress: string | null;
  winnerName: string | null;
  payoutTxHash: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  joined: boolean;
};

type ReviewSubmission = {
  id: string;
  caption: string | null;
  mediaUrl: string | null;
  mediaType: string | null;
  authorAddress: string | null;
  createdAt: string;
};

const REPORT_REASONS: Array<{ value: string; label: string }> = [
  { value: "dangerous", label: "Dangerous or harmful" },
  { value: "sexual", label: "Sexual content" },
  { value: "harassment", label: "Harassment or threats" },
  { value: "hate", label: "Hate speech" },
  { value: "scam", label: "Scam or won't pay" },
  { value: "spam", label: "Spam" },
  { value: "impersonation", label: "Impersonation" },
  { value: "illegal", label: "Illegal activity" },
  { value: "other", label: "Something else" },
];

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
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "paid">("open");
  const [showCreate, setShowCreate] = useState(false);
  const [showWallet, setShowWallet] = useState(false);
  const [toast, setToast] = useState("");
  const [title, setTitle] = useState("");
  const [reward, setReward] = useState("5");
  const [durationHours, setDurationHours] = useState("24");
  const [dares, setDares] = useState<Dare[]>([]);
  const [daresStatus, setDaresStatus] = useState<"loading" | "ready" | "error">("loading");
  const [creating, setCreating] = useState(false);
  const [wallet, setWallet] = useState<WalletState>(initialWallet);
  const [payoutRecipient, setPayoutRecipient] = useState("");
  const [winnerName, setWinnerName] = useState("");
  const [selectedPayoutDare, setSelectedPayoutDare] = useState<Dare | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [transactionHash, setTransactionHash] = useState("");
  const [focusedDareId] = useState(() =>
    typeof window === "undefined"
      ? ""
      : new URLSearchParams(window.location.search).get("dare") || "",
  );
  const [reportTarget, setReportTarget] = useState<Dare | null>(null);
  const [reportReason, setReportReason] = useState("dangerous");
  const [reportDetails, setReportDetails] = useState("");
  const [reportStatus, setReportStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [proofTarget, setProofTarget] = useState<Dare | null>(null);
  const [proofCaption, setProofCaption] = useState("");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofStatus, setProofStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [reviewTarget, setReviewTarget] = useState<Dare | null>(null);
  const [reviewSubmissions, setReviewSubmissions] = useState<ReviewSubmission[]>([]);
  const [reviewStatus, setReviewStatus] = useState<"loading" | "ready" | "error">("ready");
  const providerRef = useRef<NimiqProvider | null>(null);

  const isInsideNimiqPay = typeof window !== "undefined" && Boolean(window.nimiq);
  // `isCreator` is decided server-side from the session; other people's
  // addresses are no longer sent to the client to compare against.
  const visibleDares = useMemo(
    () => {
      const owned = view === "created" ? dares.filter((dare) => dare.isCreator) : dares;
      if (statusFilter === "open") return owned.filter((dare) => dare.status === "open");
      if (statusFilter === "paid") return owned.filter((dare) => dare.status === "paid");
      return owned;
    },
    [dares, statusFilter, view],
  );

  useEffect(() => {
    const linkedDare = new URLSearchParams(window.location.search).get("dare") || "";
    let active = true;

    fetch("/api/dares")
      .then(async (response) => {
        const payload = await response.json() as { dares?: Dare[]; error?: string };
        if (!response.ok) throw new Error(payload.error || "Unable to load dares.");
        if (active) {
          setDares(payload.dares ?? []);
          setDaresStatus("ready");
          if (linkedDare) {
            window.setTimeout(() => document.getElementById(`dare-${linkedDare}`)?.scrollIntoView({
              behavior: "smooth",
              block: "center",
            }), 150);
          }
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

    if (wallet.status !== "connected") {
      setShowCreate(false);
      await connectWallet();
      notify("Connect Nimiq Pay so this dare belongs to your wallet.");
      return;
    }

    const amount = Math.max(1, Number(reward) || 1);
    setCreating(true);

    try {
      const response = await fetch("/api/dares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Ownership comes from the session cookie, not from the body.
        body: JSON.stringify({ title: title.trim(), reward: amount, durationHours: Number(durationHours) }),
      });
      const payload = await response.json() as { dare?: Dare; error?: string };
      if (!response.ok || !payload.dare) {
        throw new Error(payload.error || "Unable to create dare.");
      }

      setDares((current) => [payload.dare as Dare, ...current]);
      setTitle("");
      setReward("5");
      setDurationHours("24");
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
      return false;
    }

    setWallet((current) => ({ ...current, status: "connecting" }));
    setShowWallet(true);

    try {
      const provider = await init({ timeout: 5000 });
      providerRef.current = provider;
      const accountsResult = await provider.listAccounts();

      if (isErrorResponse(accountsResult)) throw accountsResult;
      if (!accountsResult.length) throw new Error("No Nimiq account was shared.");

      const address = accountsResult[0];

      // Listing an account only says the wallet is willing to name it. Signing
      // the server's nonce is what proves control of it, and that proof is what
      // creating dares and recording payouts is gated on.
      await proveOwnership(provider, address);

      const [consensus, blockNumber] = await Promise.all([
        provider.isConsensusEstablished(),
        provider.getBlockNumber(),
      ]);

      setWallet({
        address,
        blockNumber,
        consensus,
        network: provider.getNetwork() || "Nimiq",
        status: "connected",
      });
      // Ownership flags are computed per-session, so refresh the feed.
      await refreshDares();
      notify("Nimiq Pay connected.");
      return true;
    } catch (error) {
      setWallet((current) => ({ ...current, status: "error" }));
      notify(messageFromError(error));
      return false;
    }
  }

  /** Sign the server's one-time nonce and exchange it for a session. */
  async function proveOwnership(provider: NimiqProvider, address: string) {
    const nonceResponse = await fetch("/api/auth/nonce", { method: "POST" });
    const noncePayload = (await nonceResponse.json()) as {
      nonce?: string;
      message?: string;
      error?: string;
    };

    if (!nonceResponse.ok || !noncePayload.nonce || !noncePayload.message) {
      throw new Error(noncePayload.error || "Could not start sign-in.");
    }

    const signed = await provider.sign(noncePayload.message);
    if (isErrorResponse(signed)) throw signed;

    const sessionResponse = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        address,
        nonce: noncePayload.nonce,
        publicKey: signed.publicKey,
        signature: signed.signature,
      }),
    });
    const sessionPayload = (await sessionResponse.json()) as { error?: string };

    if (!sessionResponse.ok) {
      throw new Error(sessionPayload.error || "Could not verify your wallet.");
    }
  }

  async function refreshDares() {
    try {
      const response = await fetch("/api/dares");
      const payload = (await response.json()) as { dares?: Dare[]; error?: string };
      if (!response.ok) throw new Error(payload.error || "Unable to load dares.");
      setDares(payload.dares ?? []);
      setDaresStatus("ready");
    } catch {
      setDaresStatus("error");
    }
  }

  async function sendPayout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const provider = providerRef.current;

    if (!provider || wallet.status !== "connected" || !selectedPayoutDare) {
      notify("Connect Nimiq Pay before sending a payout.");
      return;
    }

    const amount = selectedPayoutDare.reward;

    setPaymentStatus("sending");
    setTransactionHash("");

    try {
      const result = await provider.sendBasicTransactionWithData({
        recipient: payoutRecipient.trim(),
        value: Math.round(amount * 100_000),
        data: truncateUtf8(`NIM Dare prize: ${selectedPayoutDare.title}`, 64),
      });

      if (isErrorResponse(result)) throw result;

      setTransactionHash(result);

      const response = await fetch(`/api/dares/${encodeURIComponent(selectedPayoutDare.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          winnerAddress: payoutRecipient.trim(),
          winnerName: winnerName.trim(),
          payoutTxHash: result,
        }),
      });
      const payload = await response.json() as {
        dare?: Partial<Dare>;
        error?: string;
      };

      if (!response.ok || !payload.dare) {
        setPaymentStatus("sent");
        notify("Payment sent, but the paid status could not be saved. Keep the transaction reference.");
        return;
      }

      setDares((current) => current.map((dare) => dare.id === selectedPayoutDare.id
        ? { ...dare, ...payload.dare }
        : dare));
      setSelectedPayoutDare((current) => current ? { ...current, ...payload.dare } : current);
      setPaymentStatus("sent");
      notify(`${amount} NIM sent. The dare is now marked paid.`);
    } catch (error) {
      setPaymentStatus("error");
      notify(messageFromError(error));
    }
  }

  function openCreateDare() {
    if (wallet.status !== "connected") {
      void connectWallet();
      notify("Connect Nimiq Pay first so you can approve the winner’s prize.");
      return;
    }
    setShowCreate(true);
  }

  async function remixDare(dare: Dare) {
    if (wallet.status !== "connected") {
      const connected = await connectWallet();
      if (!connected) return;
    }

    setTitle(dare.title);
    setReward(String(dare.reward));
    setShowWallet(false);
    setShowCreate(true);
    notify("Remix ready. Make it yours.");
  }

  async function startFromIdea(idea: string, ideaReward: number) {
    if (wallet.status !== "connected") {
      const connected = await connectWallet();
      if (!connected) return;
    }

    setTitle(idea);
    setReward(String(ideaReward));
    setShowWallet(false);
    setShowCreate(true);
  }

  function beginPayout(dare: Dare, submission?: ReviewSubmission) {
    if (wallet.status !== "connected" || !dare.isCreator) {
      void connectWallet();
      notify("Connect the creator wallet to approve this prize.");
      return;
    }

    setSelectedPayoutDare(dare);
    setPayoutRecipient(submission?.authorAddress ?? "");
    setWinnerName(submission ? `Entry ${submission.id.slice(0, 6)}` : "");
    setTransactionHash("");
    setPaymentStatus("idle");
    setReviewTarget(null);
    setShowWallet(true);
  }

  async function openReview(dare: Dare) {
    if (wallet.status !== "connected" || !dare.isCreator) {
      const connected = await connectWallet();
      if (!connected) return;
      await refreshDares();
    }

    setReviewTarget(dare);
    setReviewSubmissions([]);
    setReviewStatus("loading");

    try {
      const response = await fetch(`/api/dares/${encodeURIComponent(dare.id)}/submissions`);
      const payload = await response.json() as {
        submissions?: ReviewSubmission[];
        error?: string;
      };
      if (!response.ok) throw new Error(payload.error || "Unable to load submissions.");
      setReviewSubmissions(payload.submissions ?? []);
      setReviewStatus("ready");
    } catch (error) {
      setReviewStatus("error");
      notify(messageFromError(error));
    }
  }

  function closeWallet() {
    setShowWallet(false);
    if (paymentStatus !== "sending") setSelectedPayoutDare(null);
  }

  function openReport(dare: Dare) {
    setReportTarget(dare);
    setReportReason("dangerous");
    setReportDetails("");
    setReportStatus("idle");
  }

  async function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reportTarget) return;

    setReportStatus("sending");

    try {
      const response = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType: "challenge",
          targetId: reportTarget.id,
          category: reportReason,
          details: reportDetails.trim(),
        }),
      });
      const payload = (await response.json()) as {
        alreadyReported?: boolean;
        error?: string;
      };

      if (!response.ok) throw new Error(payload.error || "Unable to send report.");

      setReportStatus("sent");
      notify(
        payload.alreadyReported
          ? "You already reported this. Thanks — we're on it."
          : "Report sent. Thanks for flagging it.",
      );
      window.setTimeout(() => setReportTarget(null), 1200);
    } catch (error) {
      setReportStatus("idle");
      notify(messageFromError(error));
    }
  }

  async function cancelDare(dare: Dare) {
    if (!dare.isCreator) return;
    if (!window.confirm(`Cancel "${dare.title}"? This cannot be undone.`)) return;

    try {
      const response = await fetch(`/api/dares/${encodeURIComponent(dare.id)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "" }),
      });
      const payload = (await response.json()) as {
        dare?: Partial<Dare>;
        error?: string;
      };

      if (!response.ok || !payload.dare) {
        throw new Error(payload.error || "Unable to cancel dare.");
      }

      setDares((current) =>
        current.map((item) => (item.id === dare.id ? { ...item, ...payload.dare } : item)),
      );
      notify("Dare cancelled. Nobody owes anything.");
    } catch (error) {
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
      if (wallet.status !== "connected") {
        const connected = await connectWallet();
        if (!connected) return;
      }

      const response = await fetch(`/api/dares/${encodeURIComponent(dare.id)}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          referrerCode: new URLSearchParams(window.location.search).get("ref"),
        }),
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

  function openProof(dare: Dare) {
    setProofTarget(dare);
    setProofCaption("");
    setProofFile(null);
    setProofStatus("idle");
  }

  async function submitProof(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!proofTarget || (!proofCaption.trim() && !proofFile)) return;

    if (wallet.status !== "connected") {
      const connected = await connectWallet();
      if (!connected) return;
    }

    setProofStatus("sending");
    try {
      const form = new FormData();
      form.set("caption", proofCaption.trim());
      if (proofFile) form.set("media", proofFile);

      const response = await fetch(
        `/api/dares/${encodeURIComponent(proofTarget.id)}/submissions`,
        { method: "POST", body: form },
      );
      const payload = await response.json() as {
        pendingReview?: boolean;
        error?: string;
      };
      if (!response.ok) throw new Error(payload.error || "Unable to submit proof.");

      setProofStatus("sent");
      notify(
        payload.pendingReview
          ? "Proof uploaded and sent for review."
          : "Proof submitted successfully.",
      );
      window.setTimeout(() => setProofTarget(null), 1200);
    } catch (error) {
      setProofStatus("idle");
      notify(messageFromError(error));
    }
  }

  function referralCode() {
    const key = "nim_dare_referral_code";
    const existing = window.localStorage.getItem(key);
    if (existing) return existing;
    const created = crypto.randomUUID();
    window.localStorage.setItem(key, created);
    return created;
  }

  function shareUrl(dare: Dare) {
    const url = new URL(window.location.origin);
    url.searchParams.set("dare", dare.id);
    url.searchParams.set("ref", referralCode());
    return url.toString();
  }

  async function shareDare(dare: Dare) {
    const url = shareUrl(dare);
    const text = `I dare you: ${dare.title} — win ${dare.reward} NIM!`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "NIM Dare", text, url });
      } else {
        await navigator.clipboard.writeText(url);
        notify("Dare link copied. Send it to a friend!");
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      notify("Sharing was cancelled. Try copying the link.");
    }
  }

  function shareTo(dare: Dare, network: "x" | "whatsapp") {
    const url = shareUrl(dare);
    const text = `I dare you: ${dare.title} — win ${dare.reward} NIM!`;
    const target = network === "x"
      ? `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`
      : `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;
    window.open(target, "_blank", "noopener,noreferrer");
  }

  async function shareWinner(dare: Dare) {
    const url = shareUrl(dare);
    const winner = dare.winnerName || formatAddress(dare.winnerAddress || "Winner");
    const text = `${winner} won ${dare.reward} NIM on NIM Dare: ${dare.title}`;
    try {
      if (navigator.share) await navigator.share({ title: "NIM Dare winner", text, url });
      else {
        await navigator.clipboard.writeText(`${text} ${url}`);
        notify("Winner post copied!");
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      notify("Could not share the winner yet.");
    }
  }

  function lifecycleLabel(dare: Dare) {
    if (dare.status === "paid") return "PAID";
    if (dare.status === "cancelled") return "CANCELLED";
    if (dare.status === "expired") return "ENDED";
    if (dare.submissionCount > 0) return "ENTRIES READY";
    return "OPEN";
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

      {!isInsideNimiqPay && (
        <aside className="pay-guidance">
          <span><strong>Browsing on the web.</strong> Open Nimiq Pay to join, create, submit proof, and win.</span>
          <button onClick={openInNimiqPay}>OPEN NIMIQ PAY ↗</button>
        </aside>
      )}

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
        <button className="primary-cta" onClick={openCreateDare}>
          START A DARE <span>↗</span>
        </button>
        <div className="hero-trust">
          <div className="mini-proof">
            <div className="avatar-stack" aria-hidden="true">
              <span>😎</span><span>🤠</span><span>🤩</span>
            </div>
            <p><strong>Non-custodial rewards</strong><br />Creators approve every payout</p>
          </div>
          <div className="hero-sticker">
            <span>WIN</span>
            <strong>NIM</strong>
            <span>PER DARE</span>
          </div>
        </div>
        <div className="loop-arrow" aria-hidden="true">↪</div>
      </section>

      <section className="feed">
        <div className="section-heading">
          <div>
            <p className="kicker">TRENDING NOW</p>
            <h2>Pick your dare</h2>
          </div>
          <label className="filter-control">
            <span className="sr-only">Filter challenges</span>
            <select
              aria-label="Filter challenges"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as "all" | "open" | "paid")}
            >
              <option value="all">All dares</option>
              <option value="open">Open now</option>
              <option value="paid">Paid winners</option>
            </select>
          </label>
        </div>

        {daresStatus === "loading" && <div className="feed-state">Loading live dares…</div>}
        {daresStatus === "error" && (
          <div className="feed-state error">
            <span>Dares could not be loaded.</span>
            <button onClick={() => void refreshDares()}>TRY AGAIN</button>
          </div>
        )}
        {daresStatus === "ready" && visibleDares.length === 0 && (
          <div className="feed-state empty-feed">
            {view === "created" ? (
              <>
                <strong>Your next dare starts here.</strong>
                <span>Connect Nimiq Pay and publish a challenge in under a minute.</span>
                <button onClick={openCreateDare}>CREATE A DARE ↗</button>
              </>
            ) : statusFilter === "open" ? (
              <>
                <strong>Be the first to start today’s challenge.</strong>
                <span>Pick an idea, set the reward, and make it yours.</span>
                <div className="idea-list">
                  <button onClick={() => void startFromIdea("Make the funniest Nimiq meme", 5)}>NIMIQ MEME</button>
                  <button onClick={() => void startFromIdea("Show your best 10-second dance", 5)}>DANCE MOVE</button>
                  <button onClick={() => void startFromIdea("Build something clever in one hour", 10)}>BUILD SPRINT</button>
                </div>
                <button className="view-all-button" onClick={() => setStatusFilter("all")}>VIEW PAST DARES →</button>
              </>
            ) : (
              <>
                <strong>No dares match this filter yet.</strong>
                <button onClick={() => setStatusFilter("all")}>VIEW ALL DARES →</button>
              </>
            )}
          </div>
        )}

        <div className="dare-grid">
          {visibleDares.map((dare, index) => {
            const isJoined = dare.joined;
            return (
              <article
                className={`dare-card ${dare.accent} ${focusedDareId === dare.id ? "shared-focus" : ""}`}
                id={`dare-${dare.id}`}
                key={dare.id}
              >
                <div className="card-top">
                  <span className="dare-stamp" aria-hidden="true">
                    <span>DARE</span>
                    <strong>{String(index + 1).padStart(2, "0")}</strong>
                  </span>
                  <div className="card-badges">
                    <span className={`lifecycle ${dare.status}`}>{lifecycleLabel(dare)}</span>
                    <span className="reward-pill">{dare.reward} NIM</span>
                  </div>
                </div>
                <h3>{dare.title}</h3>
                <div className="card-meta">
                  <span>{dare.players} playing</span>
                  <span>•</span>
                  <span>{timeRemaining(dare.deadlineAt)}</span>
                </div>
                <div className="viral-row">
                  <span>{dare.referrals || 0} joined via shares</span>
                  <div className="share-actions">
                    <button onClick={() => shareTo(dare, "x")} aria-label={`Share ${dare.title} on X`}>𝕏</button>
                    <button onClick={() => shareTo(dare, "whatsapp")} aria-label={`Share ${dare.title} on WhatsApp`}>WA</button>
                    <button onClick={() => void shareDare(dare)} aria-label={`Share ${dare.title}`}>SHARE ↗</button>
                    <button onClick={() => void remixDare(dare)} aria-label={`Remix ${dare.title}`}>REMIX +</button>
                  </div>
                </div>
                <div className="creator-trust" aria-label="Creator reputation">
                  <span>{dare.creatorStats.dares} dares</span>
                  <span>{dare.creatorStats.paid} paid</span>
                  <strong>{dare.creatorStats.payoutRate}% payout rate</strong>
                </div>

                {dare.status === "paid" ? (
                  <div className="paid-state">
                    <div className="paid-details">
                      <strong>PRIZE PAID ✓</strong>
                      <span>{dare.winnerName || formatAddress(dare.winnerAddress || "")}</span>
                    </div>
                    <div className="winner-actions">
                      {dare.payoutTxHash && <a href={`https://nimiq.watch/#${encodeURIComponent(dare.payoutTxHash)}`} target="_blank" rel="noreferrer">VERIFY TX ↗</a>}
                      <button onClick={() => void shareWinner(dare)}>SHARE WIN ↗</button>
                    </div>
                  </div>
                ) : dare.status === "cancelled" ? (
                  <div className="closed-state">
                    <strong>CANCELLED</strong>
                    <span>No prize is owed for this dare.</span>
                  </div>
                ) : dare.status === "expired" ? (
                  <div className="closed-state">
                    <strong>ENDED</strong>
                    <span>This dare closed without a payout.</span>
                  </div>
                ) : dare.isCreator ? (
                  <div className="creator-actions">
                    <button className="join-button creator-action" onClick={() => void openReview(dare)}>
                      {dare.submissionCount > 0 ? `REVIEW ${dare.submissionCount} ${dare.submissionCount === 1 ? "ENTRY" : "ENTRIES"} →` : "NO ENTRIES YET"}
                    </button>
                    <button className="text-button" onClick={() => void cancelDare(dare)}>
                      Cancel dare
                    </button>
                  </div>
                ) : (
                  <div className="participant-actions">
                  <button className={isJoined ? "join-button joined" : "join-button"} onClick={() => joinDare(dare)}>
                    {isJoined ? "YOU’RE IN ✓" : "TAKE THE DARE →"}
                  </button>
                  {isJoined && (
                    <button className="proof-button" onClick={() => openProof(dare)}>
                      SUBMIT PROOF ↑
                    </button>
                  )}
                  </div>
                )}

                {!dare.isCreator && (
                  <button
                    className="report-button"
                    onClick={() => openReport(dare)}
                    aria-label={`Report ${dare.title}`}
                  >
                    ⚑ Report
                  </button>
                )}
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
        <button className="create-fab" onClick={openCreateDare} aria-label="Create a dare">＋</button>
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
              <label>
                Deadline
                <select className="deadline-select" value={durationHours} onChange={(event) => setDurationHours(event.target.value)}>
                  <option value="1">1 hour</option>
                  <option value="24">24 hours</option>
                  <option value="72">3 days</option>
                  <option value="168">7 days</option>
                </select>
              </label>
              <button className="primary-cta form-submit" type="submit" disabled={creating}>
                {creating ? "SAVING DARE…" : "CREATE DARE"} <span>↗</span>
              </button>
              <p className="approval-note">
                No NIM is taken or held now. The reward stays in your wallet until
                you approve a payout in Nimiq Pay — and once sent it cannot be
                reversed. Keep it legal and safe: see the{" "}
                <a href="/rules">community rules</a>.
              </p>
            </form>
          </section>
        </div>
      )}

      {showWallet && (
        <div className="modal-backdrop" role="presentation" onMouseDown={closeWallet}>
          <section className="wallet-sheet" role="dialog" aria-modal="true" aria-labelledby="wallet-title" onMouseDown={(e) => e.stopPropagation()}>
            <button className="close-button" onClick={closeWallet} aria-label="Close">×</button>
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
                {selectedPayoutDare && (
                <form className="payout-form" onSubmit={sendPayout}>
                  <div className="payout-heading">
                    <div>
                      <span className="kicker">CREATOR-APPROVED PRIZE</span>
                      <h3>Pay the winner</h3>
                    </div>
                    <span className="live-badge">LIVE</span>
                  </div>
                  <div className="payout-summary">
                    <span>{selectedPayoutDare.title}</span>
                    <strong>{selectedPayoutDare.reward} NIM</strong>
                  </div>
                  <label>
                    Winner’s name <span className="optional-label">Optional</span>
                    <input
                      value={winnerName}
                      onChange={(event) => setWinnerName(event.target.value)}
                      placeholder="Alex"
                      maxLength={40}
                    />
                  </label>
                  <label>
                    Winner’s Nimiq address
                    <input
                      value={payoutRecipient}
                      onChange={(event) => setPayoutRecipient(event.target.value)}
                      placeholder="NQ…"
                      required
                    />
                  </label>
                  <button className="primary-cta form-submit" type="submit" disabled={paymentStatus === "sending"}>
                    {paymentStatus === "sending" ? "WAITING FOR APPROVAL…" : "REVIEW PAYOUT IN NIMIQ PAY"} <span>↗</span>
                  </button>
                  <p className="approval-note">
                    You choose the winner. Nimiq Pay shows the exact address and{" "}
                    {selectedPayoutDare.reward} NIM amount before sending. This
                    transfer is final — it cannot be reversed or refunded. See{" "}
                    <a href="/payments">payments &amp; disputes</a>.
                  </p>
                  {paymentStatus === "sent" && transactionHash && (
                    <div className="tx-success">
                      <strong>Payment sent</strong>
                      <span title={transactionHash}>{formatAddress(transactionHash)}</span>
                    </div>
                  )}
                </form>
                )}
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
                    <p className="browser-note">You can browse public dares here, then open Nimiq Pay to join or create one.</p>
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {reportTarget && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setReportTarget(null)}>
          <section
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button className="close-button" onClick={() => setReportTarget(null)} aria-label="Close">×</button>
            <p className="kicker">REPORT</p>
            <h2 id="report-title">What&rsquo;s wrong with this dare?</h2>
            <p className="report-target">&ldquo;{reportTarget.title}&rdquo;</p>

            <form onSubmit={submitReport}>
              <label>
                Reason
                <select value={reportReason} onChange={(event) => setReportReason(event.target.value)}>
                  {REPORT_REASONS.map((reason) => (
                    <option key={reason.value} value={reason.value}>{reason.label}</option>
                  ))}
                </select>
              </label>
              <label>
                Anything else? <span className="optional-label">Optional</span>
                <textarea
                  value={reportDetails}
                  onChange={(event) => setReportDetails(event.target.value)}
                  placeholder="Add detail that would help a moderator…"
                  maxLength={500}
                />
              </label>
              <button
                className="primary-cta form-submit"
                type="submit"
                disabled={reportStatus !== "idle"}
              >
                {reportStatus === "sending"
                  ? "SENDING…"
                  : reportStatus === "sent"
                    ? "REPORT SENT ✓"
                    : "SEND REPORT"}
              </button>
              <p className="approval-note">
                Reports are private. When several people report the same dare it is
                hidden automatically while a moderator reviews it. See the{" "}
                <a href="/rules">community rules</a>.
              </p>
            </form>
          </section>
        </div>
      )}

      {reviewTarget && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setReviewTarget(null)}>
          <section
            className="modal-card review-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="review-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button className="close-button" onClick={() => setReviewTarget(null)} aria-label="Close">×</button>
            <p className="kicker">CREATOR REVIEW</p>
            <h2 id="review-title">Choose the winner</h2>
            <p className="report-target">&ldquo;{reviewTarget.title}&rdquo;</p>

            {reviewStatus === "loading" && (
              <div className="review-state">Loading submissions…</div>
            )}
            {reviewStatus === "error" && (
              <div className="review-state error">
                Submissions could not be loaded. Close this window and try again.
              </div>
            )}
            {reviewStatus === "ready" && reviewSubmissions.length === 0 && (
              <div className="review-empty">
                <strong>No approved submissions yet</strong>
                <span>Share the dare again, or check back after submitted media is reviewed.</span>
              </div>
            )}
            {reviewStatus === "ready" && reviewSubmissions.length > 0 && (
              <div className="submission-list">
                {reviewSubmissions.map((submission, index) => (
                  <article className="submission-card" key={submission.id}>
                    <div className="submission-number">ENTRY {String(index + 1).padStart(2, "0")}</div>
                    {submission.mediaUrl && submission.mediaType?.startsWith("image/") && (
                      // Proof media is served through an application route; a direct
                      // request avoids proxying user uploads through image optimization.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        className="submission-media"
                        src={submission.mediaUrl}
                        alt={`Proof submitted for ${reviewTarget.title}`}
                      />
                    )}
                    {submission.mediaUrl && submission.mediaType === "video/mp4" && (
                      <video className="submission-media" src={submission.mediaUrl} controls preload="metadata">
                        Your browser does not support this proof video.
                      </video>
                    )}
                    <p className="submission-caption">
                      {submission.caption || "Media proof submitted without a caption."}
                    </p>
                    <div className="submission-meta">
                      <span>{new Date(submission.createdAt).toLocaleDateString()}</span>
                      <span>
                        {submission.authorAddress
                          ? formatAddress(submission.authorAddress)
                          : "Wallet not verified"}
                      </span>
                    </div>
                    <button
                      className="select-winner"
                      type="button"
                      disabled={!submission.authorAddress}
                      onClick={() => beginPayout(reviewTarget, submission)}
                    >
                      {submission.authorAddress ? "SELECT WINNER →" : "NO PAYOUT ADDRESS"}
                    </button>
                  </article>
                ))}
              </div>
            )}
            <p className="approval-note">
              Selecting an entry does not send funds. You will review the winner’s
              address and exact {reviewTarget.reward} NIM prize in Nimiq Pay before approving.
            </p>
          </section>
        </div>
      )}

      {proofTarget && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setProofTarget(null)}>
          <section
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="proof-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button className="close-button" onClick={() => setProofTarget(null)} aria-label="Close">×</button>
            <p className="kicker">PROOF OF COMPLETION</p>
            <h2 id="proof-title">Show what you did</h2>
            <p className="report-target">&ldquo;{proofTarget.title}&rdquo;</p>

            <form onSubmit={submitProof}>
              <label>
                How you completed the dare{" "}
                <span className="optional-label">Optional with media</span>
                <textarea
                  value={proofCaption}
                  onChange={(event) => setProofCaption(event.target.value)}
                  placeholder="Describe how you completed the dare…"
                  maxLength={500}
                />
              </label>
              <label>
                Photo or video <span className="optional-label">JPEG, PNG, GIF, WebP or MP4 · max 8 MB</span>
                <input
                  className="proof-file"
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp,video/mp4"
                  onChange={(event) => setProofFile(event.target.files?.[0] ?? null)}
                />
              </label>
              <button
                className="primary-cta form-submit"
                type="submit"
                disabled={proofStatus !== "idle" || (!proofCaption.trim() && !proofFile)}
              >
                {proofStatus === "sending"
                  ? "UPLOADING…"
                  : proofStatus === "sent"
                    ? "PROOF SENT ✓"
                    : "SUBMIT PROOF"}
              </button>
              <p className="approval-note">
                Media is private until a moderator approves it. Do not upload
                personal, unsafe, or illegal content.
              </p>
            </form>
          </section>
        </div>
      )}

      <footer className="site-footer">
        <p>
          Rewards are paid directly by creators from their own wallets. NIM Dare
          never holds your funds and cannot reverse a transaction.
        </p>
        <nav className="footer-links">
          <a href="/rules">Community rules</a>
          <a href="/payments">Payments &amp; disputes</a>
        </nav>
      </footer>

      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}
