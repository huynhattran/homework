import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = await readFile(resolve(root, "index.html"), "utf8");
const diagnostic = await readFile(resolve(root, "firebase-check.html"), "utf8");

test("public frontend does not ship built-in demo credentials", () => {
  assert.doesNotMatch(html, /password\s*:\s*['"]123456['"]/i);
  assert.doesNotMatch(html, /giaovien\s*\/\s*123456/i);
  assert.doesNotMatch(html, /hocsinh\s*\/\s*123456/i);
  assert.match(html, /const DEFAULT_USERS = \[\];/);
  assert.match(html, /const DEFAULT_TEACHER_ACCOUNTS = \[\];/);
  assert.match(html, /const DEFAULT_QUIZZES = \[\];/);
});

test("server-side quiz and account migrations remain opt-in until integration is complete", () => {
  assert.match(html, /USE_SERVER_ACCOUNT_PROVISIONING\s*=\s*false/);
  assert.match(html, /USE_SERVER_QUIZ_FLOW\s*=\s*false/);
  assert.match(html, /USE_SERVER_DATA_FLOW\s*=\s*false/);
});

test("Firebase diagnostic uses the same internal username email domain", () => {
  assert.match(diagnostic, /@accounts\.eduquiz\.local/);
  assert.doesNotMatch(diagnostic, /@eduquiz\.invalid/);
});

test("teacher listing transports include submissions without enabling the migration", () => {
  assert.match(html, /function getTeacherStudentsViaFunction/);
  assert.match(html, /function getTeacherQuizzesViaFunction/);
  assert.match(html, /function getTeacherSubmissionsViaFunction/);
  assert.match(html, /function createTeacherQuizViaFunction/);
  assert.match(html, /function getTeacherQuizViaFunction/);
  assert.match(html, /function updateTeacherQuizViaFunction/);
  assert.match(html, /function getStudentQuizzesViaFunction/);
  assert.match(html, /function getStudentSubmissionsViaFunction/);
  assert.match(html, /callQuizFunction\('teacherSubmissions'/);
  assert.match(html, /callQuizFunction\('studentQuizzes'/);
  assert.match(html, /callQuizFunction\('studentSubmissions'/);
  assert.match(html, /USE_SERVER_QUIZ_FLOW\s*=\s*false/);
});


test("class material UI uses protected APIs and does not store local attachments", () => {
  assert.match(html, /function getTeacherMaterialsViaFunction/);
  assert.match(html, /function getStudentMaterialsViaFunction/);
  assert.match(html, /function manageTeacherMaterialViaFunction/);
  assert.doesNotMatch(html, /id="class-material-file"/);
});

test("new managed accounts have a Firebase password-change flow", () => {
  assert.match(html, /function renderPasswordChangeRequiredView/);
  assert.match(html, /changeOwnPasswordViaFunction/);
  assert.match(html, /reauthenticateWithCredential/);
  assert.match(html, /updatePassword/);
});

test("browser code cannot provision Firebase users or write protected collections directly", () => {
  assert.doesNotMatch(html, /createUserWithEmailAndPassword/);
  assert.doesNotMatch(html, /\.password\s*===\s*password/);
  assert.doesNotMatch(html, /teacherAccounts\.find/);
  assert.doesNotMatch(html, /firestoreDb\.collection\(['"](?:categories|quizzes|submissions|answer_keys|usernames)['"]\)[\s\S]{0,300}\.(?:set|update|delete)\(/);
  assert.doesNotMatch(html, /firestoreDb\.collection\(['"]submissions['"]\)/);
});



test("server-backed frontend transports support Firebase App Check tokens", () => {
  assert.match(html, /firebase-app-check-compat/);
  assert.match(html, /ReCaptchaEnterpriseProvider/);
  assert.match(html, /getFirebaseAppCheckToken/);
  assert.match(html, /X-Firebase-AppCheck/);
  assert.match(html, /appCheckToken/);
  assert.match(html, /firebase-app-check-site-key/);
});

test("browser Firestore access is limited to the signed-in user's own profile", () => {
  const collectionNames = [...html.matchAll(/\.collection\s*\(\s*['"]([^'"]+)['"]\s*\)/g)]
    .map(match => match[1]);
  assert.ok(collectionNames.length > 0, "expected the profile lookup to remain explicit");
  assert.deepEqual([...new Set(collectionNames)], ["users"]);
  assert.doesNotMatch(html, /\.collection\s*\(\s*['"]users['"]\s*\)\s*(?!\.doc\s*\()/);
});
