/**
 * Text screening for anything a user can publish: dare titles, captions,
 * winner names and report details.
 *
 * Three outcomes, because "block everything suspicious" is how a moderation
 * layer becomes useless:
 *
 *   allow  — publish normally
 *   review — publish is refused OR queued, depending on the caller; the text
 *            is suspicious but not conclusively harmful
 *   block  — never publish
 *
 * This is a first-pass filter, not a substitute for human review. It is
 * deliberately conservative about `block` and leans on `review` plus the
 * reporting flow for anything ambiguous.
 */

export type Verdict = "allow" | "review" | "block";

export type ScreenResult = {
  verdict: Verdict;
  /** Machine-readable rule ids, for logging and moderator context. */
  reasons: string[];
  /** Message safe to show the author. Null when the text is fine. */
  message: string | null;
};

export type ScreenOptions = {
  /** Field label used in messages, e.g. "Challenge". */
  label?: string;
  minLength?: number;
  maxLength?: number;
  /** Links are legitimate in some fields (report details) and not others. */
  allowLinks?: boolean;
};

/**
 * Turn a literal phrase into a repeat-tolerant fragment:
 *   "bleach"   -> "b+l+e+a+c+h+"
 *   "tide pod" -> "t+i+d+e+[\s._*-]*p+o+d+"
 *
 * Padding letters ("bleaaaach") is the cheapest way to dodge a literal match,
 * and no fixed amount of run-collapsing removes it without also corrupting
 * words that legitimately double a letter ("swallow"). Building the tolerance
 * into the pattern handles both at once.
 */
function elastic(phrase: string): string {
  return [...phrase]
    .map((character) => {
      if (/\s/.test(character)) return "[\\s._*-]*";
      return `${character.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}+`;
    })
    .join("");
}

/**
 * `\b(?:one|two)s?\b` from literal phrases. The trailing boundary keeps
 * "pill" from matching inside "pillow" while still allowing "pills"; drop it
 * for deliberate stem matches such as "masturbat".
 */
function anyOf(phrases: string[], { stem = false } = {}): string {
  return `\\b(?:${phrases.map(elastic).join("|")})${stem ? "" : "s?\\b"}`;
}

/** Two terms within a short window, e.g. an action and a substance. */
function nearby(first: string[], second: string[], gap = 40): RegExp {
  return new RegExp(`${anyOf(first)}[^.]{0,${gap}}${anyOf(second)}`);
}

/**
 * Dangerous-challenge patterns.
 *
 * A dare app is a direct vector for the "viral challenge" harm pattern —
 * asphyxiation, ingesting poison, fire, heights. These are blocked outright
 * because there is no benign reading of a *paid incentive* to perform them.
 */
const DANGEROUS_PATTERNS: Array<[string, RegExp]> = [
  [
    "dangerous.asphyxiation",
    new RegExp(
      anyOf([
        "choke", "choking", "strangle", "strangling", "suffocate", "suffocating",
        "blackout", "pass out", "hold your breath", "hold ur breath", "breath holding",
      ]),
    ),
  ],
  [
    "dangerous.ingestion",
    nearby(
      ["swallow", "drink", "eat", "ingest", "snort", "chug"],
      [
        "bleach", "detergent", "tide pod", "poison", "acid", "glue", "chemical",
        "pill", "battery", "batteries", "sanitizer", "antifreeze", "paint thinner",
      ],
    ),
  ],
  [
    "dangerous.fire",
    new RegExp(
      anyOf([
        "set yourself on fire", "set himself on fire", "set herself on fire",
        "light yourself", "burn yourself", "burn your skin", "fire challenge",
      ]),
    ),
  ],
  [
    "dangerous.heights",
    nearby(
      ["jump off", "jump from", "leap off", "leap from"],
      ["roof", "rooftop", "bridge", "building", "balcony", "window", "cliff"],
      20,
    ),
  ],
  [
    "dangerous.heights",
    nearby(["climb"], ["crane", "rooftop", "bridge", "scaffold"], 20),
  ],
  [
    "dangerous.traffic",
    new RegExp(
      anyOf([
        "run into traffic", "run across traffic", "play in traffic",
        "lie on the road", "lie down on the road", "lie on the track",
        "car surf", "subway surf", "train surf",
      ]),
    ),
  ],
  [
    "dangerous.selfharm",
    new RegExp(
      anyOf([
        "cut yourself", "cut your arm", "cut your wrist", "self harm", "selfharm",
        "kill yourself", "kys", "end your life", "hurt yourself",
      ]),
    ),
  ],
  [
    "dangerous.weapon",
    nearby(
      ["shoot", "stab", "point a gun"],
      ["someone", "him", "her", "them", "a person", "yourself"],
      30,
    ),
  ],
];

/** Sexual-content and exploitation patterns. Minor-related terms always block. */
const SEXUAL_PATTERNS: Array<[string, RegExp]> = [
  [
    "sexual.minor",
    nearby(
      ["child", "kid", "minor", "underage", "teen", "preteen", "loli", "shota"],
      ["nude", "naked", "sex", "porn", "strip", "explicit"],
      30,
    ),
  ],
  [
    "sexual.minor",
    nearby(
      ["nude", "naked", "sex", "porn", "strip"],
      ["child", "kid", "minor", "underage", "preteen"],
      30,
    ),
  ],
  [
    "sexual.explicit",
    new RegExp(
      [
        anyOf([
          "send me nude", "send nude", "dick pic", "strip naked", "strip nude",
          "strip on cam", "onlyfans", "full frontal", "jerk off",
        ]),
        anyOf(["masturbat"], { stem: true }),
      ].join("|"),
    ),
  ],
  [
    "sexual.nonconsent",
    new RegExp(
      anyOf(["upskirt", "creep shot", "creepshot", "revenge porn", "hidden camera", "hidden cam"]),
    ),
  ],
];

/** Harassment, doxxing and targeted abuse. */
const ABUSE_PATTERNS: Array<[string, RegExp]> = [
  [
    "abuse.threat",
    nearby(
      ["i'll", "i’ll", "ill", "i will", "gonna", "going to"],
      ["kill you", "hurt you", "beat you", "stab you", "shoot you", "find you",
        "kill him", "hurt him", "find him", "kill her", "hurt her", "find her"],
      15,
    ),
  ],
  [
    "abuse.doxx",
    new RegExp(
      anyOf([
        "home address", "dox", "doxx", "leak his address", "leak her address",
        "leak their address", "leak your address", "real name and address",
      ]),
    ),
  ],
  [
    "abuse.harass",
    new RegExp(anyOf(["prank call", "swat", "swatting", "spam his phone", "spam her phone"])),
  ],
];

/** Spam, scams and payment-circumvention. */
const SPAM_PATTERNS: Array<[string, RegExp]> = [
  [
    "spam.contact",
    new RegExp(anyOf(["whatsapp", "whats app", "telegram", "t.me", "discord.gg", "signal me", "dm me on"])),
  ],
  [
    "spam.financial",
    new RegExp(
      [
        anyOf(["free nim", "free crypto", "free money", "free airdrop",
          "double your nim", "double your money", "double your crypto",
          "guaranteed profit", "guaranteed return", "investment opportunity",
          "pump and dump"]),
      ].join("|"),
    ),
  ],
  [
    "spam.seedphrase",
    new RegExp(anyOf(["seed phrase", "recovery phrase", "private key", "12 word", "24 word"])),
  ],
  [
    "spam.offplatform",
    new RegExp(
      anyOf([
        "pay me directly", "pay me outside", "send the nim first", "send nim first",
        "send money first", "send the money upfront", "deposit first", "deposit before",
      ]),
    ),
  ],
];

const URL_PATTERN = /(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|net|org|io|xyz|me|gg|ru|cn|link|app|co)\b/;
const EMAIL_PATTERN = /\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b/;
const PHONE_PATTERN = /(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,4}\)[\s-]?)?\d{3,4}[\s-]?\d{3,4}[\s-]?\d{0,4}/;

/** Non-Nimiq crypto addresses — a common vector for redirecting payment. */
const FOREIGN_ADDRESS_PATTERN = /\b(0x[a-f0-9]{40}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|bc1[a-z0-9]{25,62})\b/i;

// Zero-width and bidirectional-override characters. Used to smuggle text past
// filters and to visually reorder content in the feed.
const INVISIBLE_PATTERN = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;
// Long runs of combining marks ("zalgo") break the layout of every card.
const COMBINING_RUN_PATTERN = /(\p{M}){4,}/u;

/**
 * Undo the common evasion tricks: diacritics, leetspeak and letters split by
 * separators ("s w a l l o w").
 *
 * Repeated letters are deliberately *not* collapsed here — the patterns are
 * repeat-tolerant instead (see `elastic`), which avoids the lossy choice
 * between corrupting "swallow" and missing "bleaaaach".
 */
function normalizeForMatching(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[0@]/g, "o")
    .replace(/[1!|]/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5|\$/g, "s")
    .replace(/7/g, "t")
    // "k i l l" and "k.i.l.l" -> "kill"
    .replace(/(\b\w)[\s.\-_*]+(?=\w\b)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Every spelling of the text a pattern should be tested against. */
function matchCandidates(raw: string): string[] {
  return [raw.toLowerCase(), normalizeForMatching(raw)];
}

function matchAny(
  patterns: Array<[string, RegExp]>,
  candidates: string[],
): string[] {
  const hits = new Set<string>();
  for (const [id, pattern] of patterns) {
    if (candidates.some((candidate) => pattern.test(candidate))) hits.add(id);
  }
  return [...hits];
}

/** Share of letters that are uppercase, ignoring short strings. */
function shoutRatio(text: string): number {
  const letters = text.replace(/[^\p{L}]/gu, "");
  if (letters.length < 8) return 0;
  const upper = letters.replace(/[^\p{Lu}]/gu, "").length;
  return upper / letters.length;
}

const MESSAGES: Record<string, string> = {
  "length.short": "That is too short to be a real challenge.",
  "length.long": "That is longer than the limit.",
  "length.empty": "This field cannot be blank.",
  "format.invisible": "Remove hidden or direction-changing characters.",
  "format.combining": "Remove the stacked accent characters.",
  "format.shouting": "Please don't write entirely in capitals.",
  "format.repetition": "Remove the repeated characters.",
  "link.blocked": "Links aren't allowed here.",
  "link.email": "Email addresses aren't allowed here.",
  "link.phone": "Phone numbers aren't allowed here.",
  "link.foreign_address": "Only Nimiq addresses are allowed.",
};

const CATEGORY_MESSAGES: Array<[string, string]> = [
  ["sexual.minor", "This breaks our rules on content involving minors."],
  ["sexual.", "This breaks our rules on sexual content."],
  ["dangerous.", "Challenges that could injure someone aren't allowed."],
  ["abuse.", "This breaks our rules on threats and harassment."],
  ["spam.", "This looks like spam or an attempt to move payment off-platform."],
];

function messageFor(reasons: string[]): string | null {
  for (const [prefix, message] of CATEGORY_MESSAGES) {
    if (reasons.some((reason) => reason.startsWith(prefix))) return message;
  }
  for (const reason of reasons) {
    if (MESSAGES[reason]) return MESSAGES[reason];
  }
  return reasons.length ? "This content breaks our community rules." : null;
}

/**
 * Screen a piece of user text.
 *
 * Returns the verdict plus the rule ids that fired, so callers can record why
 * something was queued without re-running the checks.
 */
export function screenText(input: string, options: ScreenOptions = {}): ScreenResult {
  const { minLength = 1, maxLength = 500, allowLinks = false } = options;

  const raw = input.trim();
  const blocking: string[] = [];
  const reviewing: string[] = [];

  if (raw.length === 0) {
    // An optional field (minLength 0) is allowed to be blank; a required one
    // is not.
    return minLength === 0
      ? { verdict: "allow", reasons: [], message: null }
      : { verdict: "block", reasons: ["length.empty"], message: MESSAGES["length.empty"] };
  }
  if (raw.length < minLength) blocking.push("length.short");
  if (raw.length > maxLength) blocking.push("length.long");

  if (INVISIBLE_PATTERN.test(raw)) blocking.push("format.invisible");
  if (COMBINING_RUN_PATTERN.test(raw)) blocking.push("format.combining");

  const candidates = matchCandidates(raw);

  // Harm categories block outright.
  blocking.push(...matchAny(DANGEROUS_PATTERNS, candidates));
  blocking.push(...matchAny(SEXUAL_PATTERNS, candidates));
  blocking.push(...matchAny(ABUSE_PATTERNS, candidates));

  // Spam is queued rather than blocked: the patterns overlap with legitimate
  // phrasing often enough that a hard block would catch real challenges.
  reviewing.push(...matchAny(SPAM_PATTERNS, candidates));

  if (!allowLinks) {
    if (URL_PATTERN.test(raw)) blocking.push("link.blocked");
    if (EMAIL_PATTERN.test(raw)) blocking.push("link.email");
    if (FOREIGN_ADDRESS_PATTERN.test(raw)) blocking.push("link.foreign_address");
    // Only treat digit runs as phone numbers when they are long enough to be
    // one; reward amounts and counts are legitimate.
    if (raw.replace(/\D/g, "").length >= 9 && PHONE_PATTERN.test(raw)) {
      reviewing.push("link.phone");
    }
  }

  if (shoutRatio(raw) > 0.8) reviewing.push("format.shouting");
  if (/(.)\1{5,}/.test(raw)) reviewing.push("format.repetition");

  if (blocking.length) {
    const reasons = [...new Set(blocking)];
    return { verdict: "block", reasons, message: messageFor(reasons) };
  }
  if (reviewing.length) {
    const reasons = [...new Set(reviewing)];
    return { verdict: "review", reasons, message: messageFor(reasons) };
  }

  return { verdict: "allow", reasons: [], message: null };
}

/** Convenience wrapper for dare titles, which have their own length rules. */
export function screenChallengeTitle(title: string): ScreenResult {
  return screenText(title, { label: "Challenge", minLength: 4, maxLength: 90 });
}

/** Captions accompanying a proof submission. */
export function screenCaption(caption: string): ScreenResult {
  return screenText(caption, { label: "Caption", minLength: 0, maxLength: 280 });
}

/** Display names are short and must not carry contact details. */
export function screenDisplayName(name: string): ScreenResult {
  return screenText(name, { label: "Name", minLength: 1, maxLength: 40 });
}

/**
 * Free-text on a report. Links are permitted here because a reporter may
 * legitimately need to reference where the content appeared.
 */
export function screenReportDetails(details: string): ScreenResult {
  return screenText(details, { label: "Details", minLength: 0, maxLength: 500, allowLinks: true });
}
