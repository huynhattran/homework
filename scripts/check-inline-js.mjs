import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");

const marker = "<!-- MAIN APPLICATION JAVASCRIPT -->";
const markerIndex = html.indexOf(marker);
if (markerIndex < 0) throw new Error("Main application script marker was not found.");

const openTag = html.indexOf("<script>", markerIndex);
if (openTag < 0) throw new Error("Main application script tag was not found.");

const sourceStart = openTag + "<script>".length;
const closeTag = html.indexOf("</script>", sourceStart);
if (closeTag < 0) throw new Error("Main application script closing tag was not found.");

const source = html.slice(sourceStart, closeTag);
new vm.Script(source, { filename: "index.html:inline-application" });
process.stdout.write("Inline application JavaScript syntax: OK\n");

const requiredPublicModeFragments = [
  "const SPARK_ONLY_PUBLIC_MODE = !SPARK_EMULATOR_TEST_MODE;",
  "const SPARK_EMULATOR_TEST_MODE = ['localhost', '127.0.0.1'].includes(window.location.hostname)",
  "if (SPARK_ONLY_PUBLIC_MODE) {",
  "await firebaseAuth.signOut()",
  "state.currentView = 'auth_gate';",
  "Đăng nhập, quản lý lớp, tài khoản học sinh, bài thi và bảng điểm đang tạm khóa.",
  "không thể bảo vệ đáp án bí mật",
];
for (const fragment of requiredPublicModeFragments) {
  if (!source.includes(fragment)) {
    throw new Error("Spark-only public holding mode is missing required safety behavior: " + fragment);
  }
}
process.stdout.write("Spark-only public holding mode guard: OK\n");
if (source.includes("studentName: 'Nguyễn Văn An'") || source.includes("id: 'sub_demo'")) {
  throw new Error("Hard-coded sample student submission must not be shipped in the public HTML.");
}
if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(source) || /client_secret\s*[:=]/i.test(source)) {
  throw new Error("Potential private credential found in public HTML.");
}
process.stdout.write("Public HTML sample-data and private-key checks: OK\n");


const serverFlags = [
  "USE_SERVER_ACCOUNT_PROVISIONING",
  "USE_SERVER_QUIZ_FLOW",
  "USE_SERVER_DATA_FLOW",
];

for (const flag of serverFlags) {
  const matches = [...html.matchAll(new RegExp("const\\s+" + flag + "\\s*=\\s*(true|false)\\s*;", "g"))];
  if (matches.length !== 1 || matches[0][1] !== "false") {
    throw new Error(flag + " must be declared exactly once and remain false for Spark-only release.");
  }
}
process.stdout.write("Spark-only server feature flags: disabled\n");

const requiredRuleFragments = [
  "allow get: if request.auth != null && request.auth.uid == uid;",
  "allow list, create, update, delete: if false;",
  "allow read, write: if false;",
];
for (const fragment of requiredRuleFragments) {
  if (!rules.includes(fragment)) {
    throw new Error("Firestore Rules are missing required restriction: " + fragment);
  }
}
const allowStatements = rules.match(/\ballow\s+(?:[a-z, ]+)\s*:/g) || [];
if (allowStatements.length !== 4) {
  throw new Error("Unexpected Firestore allow statement detected; review rules before release.");
}
process.stdout.write("Firestore browser access policy: deny-by-default guard OK\n");

const collectionNames = [...source.matchAll(/\.collection\s*\(\s*['"]([^'"]+)['"]\s*\)/g)]
  .map(match => match[1]);
if (collectionNames.length === 0 || [...new Set(collectionNames)].some(name => !["users", "categories", "quizzes", "submissions", "answer_keys", "class_materials", "questions", "items"].includes(name))) {
  throw new Error("Spark-only frontend may access only own users/{uid} profile and scoped teacher categories.");
}
if (!/firestoreDb\.collection\(\s*['"]users['"]\s*\)\.doc\(credential\.user\.uid\)\.get\(\)/.test(source)) {
  throw new Error("Expected the signed-in user's own users/{uid} profile read.");
}
if (!/firestoreDb\.collection\(\s*['"]categories['"]\s*\)\s*\n\s*\.where\(\s*['"]ownerUid['"]\s*,\s*['"]==['"]\s*,\s*authUser\.uid\s*\)/.test(source)) {
  throw new Error("Teacher categories must be queried by the authenticated ownerUid.");
}
if (!/firestoreDb\.collection\(\s*['"]quizzes['"]\s*\)\s*\.where\(\s*['"]teacherUid['"]\s*,\s*['"]==['"]\s*,\s*authUser\.uid\s*\)/.test(source)) {
  throw new Error("Teacher quiz reads must be scoped to the authenticated teacher UID.");
}
if (!/firestoreDb\.collection\(\s*['"]submissions['"]\s*\)\s*\.where\(\s*['"]studentUid['"]\s*,\s*['"]==['"]\s*,\s*authUser\.uid\s*\)/.test(source)) {
  throw new Error("Student submission reads must be scoped to the authenticated student UID.");
}
if (!/firestoreDb\.collection\(\s*['"]submissions['"]\s*\)\s*\.where\(\s*['"]teacherUid['"]\s*,\s*['"]==['"]\s*,\s*authUser\.uid\s*\)/.test(source)) {
  throw new Error("Teacher submission reads must be scoped to the authenticated teacher UID.");
}
if (!/firestoreDb\.collection\(\s*['"]class_materials['"]\s*\)[\s\S]*?where\(\s*['"]teacherUid['"]/.test(source) ||
    !/firestoreDb\.collection\(\s*['"]class_materials['"]\s*\)[\s\S]*?where\(\s*['"]classId['"]/.test(source)) {
  throw new Error("Class material reads must be scoped by teacherUid and classId.");
}
if (!/practiceOnly:\s*true/.test(source)) {
  throw new Error("Client-scored submissions must be explicitly marked practice-only.");
}
if (/firestoreDb\.collection\(\s*['"]usernames['"]\s*\)/.test(source)) {
  throw new Error("Browser access to username lookup collection is forbidden.");
}
process.stdout.write("Spark-only Firestore frontend access: scoped profile, class, quiz and practice submission operations only\\n");
