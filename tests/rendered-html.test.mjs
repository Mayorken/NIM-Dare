import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("ships NIM Dare product metadata without starter preview markers", async () => {
  const [page, layout, dareRoute, submissionRoute, joinRoute] = await Promise.all([
    readFile(new URL("app/page.tsx", root), "utf8"),
    readFile(new URL("app/layout.tsx", root), "utf8"),
    readFile(new URL("app/api/dares/route.ts", root), "utf8"),
    readFile(new URL("app/api/dares/[id]/submissions/route.ts", root), "utf8"),
    readFile(new URL("app/api/dares/[id]/join/route.ts", root), "utf8"),
  ]);

  assert.match(layout, /NIM Dare/);
  assert.match(layout, /Challenge friends\. Win NIM\./);
  assert.match(page, /START A DARE/);
  assert.match(page, /SUBMIT PROOF/);
  assert.match(page, /NO ENTRIES YET/);
  assert.match(page, /VERIFY TX/);
  assert.match(page, /SHARE WIN/);
  assert.match(page, /Deadline/);
  assert.match(page, /SELECT WINNER/);
  assert.match(page, /className="dare-stamp"/);
  assert.doesNotMatch(page, /\{dare\.emoji\}/);
  assert.match(page, /Describe how you completed the dare…/);
  assert.doesNotMatch(page, /dareae|darea|Ã|â€¦|â€™|âœ/i);
  assert.doesNotMatch(page, /SkeletonPreview|codex-preview|Your site is taking shape/);
  assert.doesNotMatch(layout, /Starter Project|codex-preview/);
  assert.doesNotMatch(
    dareRoute,
    /Make me laugh in one sentence|Name this song from three clues|20 push-ups in 30 seconds/,
  );
  assert.match(submissionRoute, /Only the dare creator can review submissions/);
  assert.match(submissionRoute, /authorAddress: submissions\.authorAddress/);
  assert.match(joinRoute, /Connect Nimiq Pay before joining a dare/);
});

test("keeps removed starter preview assets out of the finished product", async () => {
  await assert.rejects(access(new URL("public/_sites-preview", root)));
});
