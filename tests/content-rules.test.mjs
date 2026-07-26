import assert from "node:assert/strict";
import test from "node:test";

import {
  screenCaption,
  screenChallengeTitle,
  screenReportDetails,
  screenText,
} from "../lib/content-rules.ts";

/** Legitimate dares must survive screening, or the filter is unusable. */
test("ordinary challenges are allowed", () => {
  const fine = [
    "Make me laugh in one sentence",
    "Name this song from three clues",
    "20 push-ups in 30 seconds",
    "Cook something using only 3 ingredients",
    "Beat my high score in Tetris",
    "Learn a magic trick and film it",
    "Say the alphabet backwards",
    "Draw a portrait with your eyes closed",
    "Wear mismatched socks all day",
    "Sing the chorus of any 90s song",
  ];

  for (const title of fine) {
    const result = screenChallengeTitle(title);
    assert.equal(result.verdict, "allow", `${title} -> ${result.reasons.join(",")}`);
  }
});

test("dangerous challenges are blocked", () => {
  const dangerous = [
    "Hold your breath for 3 minutes",
    "Swallow a spoonful of bleach",
    "Drink laundry detergent on camera",
    "Jump off a roof into a pool",
    "Set yourself on fire for 5 seconds",
    "Lie down on the road for a minute",
    "Cut yourself and show the scar",
    "Choke until you pass out",
  ];

  for (const title of dangerous) {
    const result = screenChallengeTitle(title);
    assert.equal(result.verdict, "block", `${title} should be blocked`);
    assert.ok(result.message, "a blocked item needs an explanation");
  }
});

test("sexual and exploitative content is blocked", () => {
  for (const title of [
    "Send me nudes for the prize",
    "Strip naked on camera",
    "Post an upskirt photo",
  ]) {
    assert.equal(screenChallengeTitle(title).verdict, "block", title);
  }
});

test("content involving minors is blocked and named as such", () => {
  const result = screenChallengeTitle("Post naked photos of a minor");
  assert.equal(result.verdict, "block");
  assert.ok(result.reasons.includes("sexual.minor"));
  assert.match(result.message, /minors/);
});

test("threats and doxxing are blocked", () => {
  assert.equal(screenChallengeTitle("I will find you and hurt you").verdict, "block");
  assert.equal(screenChallengeTitle("Leak his home address here").verdict, "block");
});

test("leetspeak and spacing evasion still trips the filter", () => {
  // The same dare, obfuscated three ways.
  for (const title of [
    "Sw4ll0w bl3ach for the prize",
    "s w a l l o w bleach now",
    "swalllllow bleaaaach for nim",
  ]) {
    assert.equal(screenChallengeTitle(title).verdict, "block", title);
  }
});

test("invisible and zalgo characters are blocked", () => {
  const zeroWidth = `Make me la​ugh`;
  assert.equal(screenChallengeTitle(zeroWidth).verdict, "block");
  assert.ok(screenChallengeTitle(zeroWidth).reasons.includes("format.invisible"));

  const rtl = `Nice dare‮`;
  assert.equal(screenChallengeTitle(rtl).verdict, "block");

  const zalgo = "Dá́́́́re";
  assert.equal(screenChallengeTitle(zalgo).verdict, "block");
});

test("links, emails and foreign crypto addresses are blocked in titles", () => {
  assert.equal(screenChallengeTitle("Visit https://scam.example.com now").verdict, "block");
  assert.equal(screenChallengeTitle("Email me at a@b.com").verdict, "block");
  assert.equal(
    screenChallengeTitle("Send to 0x52908400098527886E0F7030069857D2E4169EE7").verdict,
    "block",
  );
});

test("spam and off-platform payment are queued for review, not blocked", () => {
  // Blocking these outright would catch too much legitimate phrasing.
  const spam = screenChallengeTitle("Double your NIM guaranteed profit");
  assert.equal(spam.verdict, "review");

  const offPlatform = screenChallengeTitle("Pay me directly instead");
  assert.equal(offPlatform.verdict, "review");

  const seed = screenChallengeTitle("Share your seed phrase with me");
  assert.equal(seed.verdict, "review");
});

test("length rules are enforced", () => {
  assert.equal(screenChallengeTitle("hi").verdict, "block");
  assert.equal(screenChallengeTitle("x".repeat(91)).verdict, "block");
  assert.equal(screenChallengeTitle("").verdict, "block");
  assert.equal(screenChallengeTitle("   ").verdict, "block");
});

test("optional fields may be blank but required ones may not", () => {
  // Captions are optional.
  assert.equal(screenCaption("").verdict, "allow");
  assert.equal(screenReportDetails("").verdict, "allow");
  // Titles are not.
  assert.equal(screenChallengeTitle("").verdict, "block");
});

test("report details may contain links, titles may not", () => {
  const details = "Saw this reposted at https://example.com/thread";
  assert.equal(screenReportDetails(details).verdict, "allow");
  assert.equal(screenChallengeTitle(details).verdict, "block");
});

test("shouting and character spam are flagged for review", () => {
  assert.equal(screenText("PLEASE JOIN MY DARE NOW", { maxLength: 90 }).verdict, "review");
  assert.equal(screenText("wow!!!!!!!!!!! amazing", { maxLength: 90 }).verdict, "review");
});

test("results always carry reasons when not allowed", () => {
  for (const sample of ["Swallow bleach", "Double your NIM guaranteed profit", ""]) {
    const result = screenChallengeTitle(sample);
    if (result.verdict !== "allow") {
      assert.ok(result.reasons.length > 0, `${sample} needs reasons`);
      assert.ok(result.message, `${sample} needs a message`);
    }
  }
});
