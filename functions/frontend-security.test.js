import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = await readFile(resolve(root, "index.html"), "utf8");

test("public frontend does not ship built-in demo credentials", () => {
  assert.doesNotMatch(html, /password\s*:\s*['"]123456['"]/i);
  assert.doesNotMatch(html, /giaovien\s*\/\s*123456/i);
  assert.doesNotMatch(html, /hocsinh\s*\/\s*123456/i);
  assert.match(html, /const DEFAULT_USERS = \[\];/);
  assert.match(html, /const DEFAULT_TEACHER_ACCOUNTS = \[\];/);
});

test("server-side quiz and account migrations remain opt-in until integration is complete", () => {
  assert.match(html, /USE_SERVER_ACCOUNT_PROVISIONING\s*=\s*false/);
  assert.match(html, /USE_SERVER_QUIZ_FLOW\s*=\s*false/);
});
