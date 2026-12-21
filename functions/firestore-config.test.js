import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const config = JSON.parse(readFileSync(new URL("../firestore.indexes.json", import.meta.url), "utf8"));

test("Firestore TTL cleanup is configured for rate-limit buckets", () => {
  const policy = config.fieldOverrides.find((item) =>
    item.collectionGroup === "_rate_limits" && item.fieldPath === "expiresAt"
  );
  assert.ok(policy, "missing _rate_limits.expiresAt field override");
  assert.equal(policy.ttl, true);
  assert.deepEqual(policy.indexes, []);
});
