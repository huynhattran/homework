import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const html = read("../index.html");
const firebaseConfig = JSON.parse(read("../firebase.json"));

const marker = "<!-- MAIN APPLICATION JAVASCRIPT -->";
const markerIndex = html.indexOf(marker);
if (markerIndex < 0) throw new Error("Main application JavaScript marker was not found.");
const openTag = html.indexOf("<script>", markerIndex);
const sourceStart = openTag + "<script>".length;
const closeTag = html.indexOf("</script>", sourceStart);
if (openTag < 0 || closeTag < 0) throw new Error("Main application script boundaries are invalid.");

const source = html.slice(sourceStart, closeTag);
new vm.Script(source, { filename: "index.html:inline-application" });
process.stdout.write("Inline application JavaScript syntax: OK\n");

const modeMatches = [...source.matchAll(/const\s+SPARK_ONLY_PUBLIC_MODE\s*=\s*(true|false)\s*;/g)];
if (modeMatches.length !== 1) throw new Error("SPARK_ONLY_PUBLIC_MODE must be declared exactly once.");
if (modeMatches[0][1] === "true") {
  const holdingModeFragments = [
    "if (SPARK_ONLY_PUBLIC_MODE) {",
    "await firebaseAuth.signOut()",
    "state.currentView = 'auth_gate';",
    "Đăng nhập, quản lý lớp, tài khoản học sinh, bài thi và bảng điểm đang tạm khóa.",
  ];
  for (const fragment of holdingModeFragments) {
    if (!source.includes(fragment)) throw new Error("Holding mode is missing required safety behavior: " + fragment);
  }
} else {
  const sparkAuthProfileChecks = [
    "const USE_SPARK_CLIENT_CLASS_FLOW = true;",
    "firebaseAuth.onAuthStateChanged",
    "firestoreDb.collection('users').doc(firebaseUser.uid).get()",
    "profile.status === 'active'",
    "['admin', 'teacher', 'student'].includes(profile.role)",
  ];
  for (const fragment of sparkAuthProfileChecks) {
    if (!source.includes(fragment)) {
      throw new Error("Active Spark mode is missing Firebase Auth or active-profile validation: " + fragment);
    }
  }
}
process.stdout.write("Spark access mode guard: OK\n");

if (source.includes("studentName: 'Nguyễn Văn An'") || source.includes("id: 'sub_demo'")) {
  throw new Error("Hard-coded sample student submission must not be shipped.");
}
if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(source) || /client_secret\s*[:=]/i.test(source)) {
  throw new Error("Potential private credential found in public HTML.");
}

for (const flag of ["USE_SERVER_ACCOUNT_PROVISIONING", "USE_SERVER_QUIZ_FLOW", "USE_SERVER_DATA_FLOW"]) {
  const matches = [...source.matchAll(new RegExp("const\\s+" + flag + "\\s*=\\s*(true|false)\\s*;", "g"))];
  if (matches.length !== 1 || matches[0][1] !== "false") {
    throw new Error(flag + " must be declared exactly once and false for Spark-only release.");
  }
}
process.stdout.write("Spark-only server feature flags: disabled\n");

const rulesPath = firebaseConfig.firestore?.rules;
if (rulesPath !== "firestore.spark.rules") {
  throw new Error("Firebase CLI must deploy the reviewed Spark Rules file, not a legacy ruleset.");
}
const rules = read("../" + rulesPath);
const requiredRules = [
  "function isAdmin()",
  "function isTeacher()",
  "function isStudent()",
  "function hasActiveProfile()",
  "allow create, update, delete: if false;",
  "allow delete: if false;",
  'request.resource.data.diff(resource.data).affectedKeys().hasOnly(["mustChangePassword"])',
  "allow read, write: if false;",
  "match /usernames/{username}",
  "match /quiz_attempts/{attemptId}",
  "match /{document=**}",
  "request.resource.data.practiceOnly == true",
  'hasOnly(["text", "options", "image", "order"])',
];
for (const fragment of requiredRules) {
  if (!rules.includes(fragment)) throw new Error("Spark Firestore Rules are missing: " + fragment);
}
if (!rules.includes('profile().role == "admin"') ||
    !rules.includes('profile().role == "teacher"') ||
    !rules.includes('profile().role == "student"')) {
  throw new Error("Spark Firestore Rules role checks are incomplete.");
}
if (/allow\s+(?:read|write|create|update|delete|get|list)[^;]*:\s*if\s+true\s*;/i.test(rules)) {
  throw new Error("Unrestricted Firestore allow rule detected.");
}
process.stdout.write("Spark Firestore Rules selection and deny-by-default checks: OK\n");

if (/firestoreDb\.collection\(\s*['"]usernames['"]\s*\)\s*\.(?:get|where)/.test(source)) {
  throw new Error("Browser username lookup reads are forbidden; reservations must be create-only.");
}
if (!/batch\.set\(firestoreDb\.collection\(['"]usernames['"]\)/.test(source)) {
  throw new Error("Student provisioning must atomically reserve usernames in Firestore.");
}
if (!/practiceOnly:\s*true/.test(source)) {
  throw new Error("Client-scored submissions must be explicitly marked practice-only.");
}
for (const role of ["Student", "Teacher", "Admin"]) {
  if (!source.includes(role + " sign-out after failed login:")) {
    throw new Error(role + " login must clear Firebase Auth when role/profile validation fails.");
  }
}
process.stdout.write("Rejected-role login session cleanup: OK\\n");

process.stdout.write("Public HTML sample-data, credential and practice-only checks: OK\n");
