import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = await readFile(resolve(root, "index.html"), "utf8");
const diagnostic = await readFile(resolve(root, "firebase-check.html"), "utf8");
const firebaseCompat = await readFile(resolve(root, "functions/firebase-compat-entry.js"), "utf8");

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

test("Spark student provisioning uses secondary Auth and class-scoped atomic Firestore writes", () => {
  assert.match(html, /function getSparkProvisioningAuth/);
  assert.match(html, /function createManagedStudentViaSpark/);
  assert.match(html, /createUserWithEmailAndPassword/);
  assert.match(html, /firebase\\.initializeApp\\(firebaseConfig, appName\\)/);
  assert.match(html, /batch\\.set\\(firestoreDb\\.collection\\('users'\\)/);
  assert.match(html, /batch\\.set\\(firestoreDb\\.collection\\('usernames'\\)/);
  assert.match(html, /role: 'student'/);
  assert.match(html, /teacherUid: teacher\\.uid/);
  assert.match(html, /await batch\\.commit\\(\\)/);
  assert.doesNotMatch(html, /\\.password\\s*===\\s*password/);
  assert.doesNotMatch(html, /teacherAccounts\\.find/);
  assert.match(html, /practiceOnly: true/);
  assert.match(html, /async function getTeacherMaterialsFromFirestore/);
  assert.match(html, /async function getStudentMaterialsFromFirestore/);
  assert.match(html, /async function createTeacherClassInFirestore/);
  assert.match(html, /async function updateTeacherClassInFirestore/);
  assert.match(html, /ownerUid: authUser\\.uid/);
  assert.match(html, /createdBy: authUser\\.uid/);
});

test("Spark student management view does not offer class moves without trusted backend", () => {
  const view = html.match(/function renderTeacherStudentsView\(container\)[\s\S]*?\n        }/);
  assert.ok(view);
  assert.match(view[0], /USE_SERVER_DATA_FLOW\s*\?/);
  assert.match(view[0], /Chỉ xem/);
});

test("Spark teacher student listing is constrained to active profiles assigned by that teacher", () => {
  const loader = html.match(/async function getTeacherStudentsFromFirestore\(\)[\s\S]*?\n        }/);
  assert.ok(loader);
  assert.match(loader[0], /state\.currentUser\?\.uid !== authUser\.uid/);
  assert.match(loader[0], /\.where\('role', '==', 'student'\)/);
  assert.match(loader[0], /\.where\('status', '==', 'active'\)/);
  assert.match(loader[0], /\.where\('teacherUid', '==', authUser\.uid\)/);
  assert.match(loader[0], /\.where\('createdBy', '==', authUser\.uid\)/);
  assert.doesNotMatch(loader[0], /password|email|credential/i);
});

test("Spark class writes derive ownership from Firebase Auth and cannot alter ownership metadata", () => {
  const createClass = html.match(/async function createTeacherClassInFirestore\([\s\S]*?\n        }/);
  const updateClass = html.match(/async function updateTeacherClassInFirestore\([\s\S]*?\n        }/);
  assert.ok(createClass);
  assert.ok(updateClass);
  assert.match(createClass[0], /state\.currentUser\?\.uid !== authUser\.uid/);
  assert.match(createClass[0], /ownerUid: authUser\.uid/);
  assert.match(createClass[0], /createdBy: authUser\.uid/);
  assert.match(updateClass[0], /state\.currentUser\?\.uid !== authUser\.uid/);
  assert.match(updateClass[0], /ref\.update\(/);
  const updatePayload = updateClass[0].match(/await ref\.update\(\{[\s\S]*?\}\);/);
  assert.ok(updatePayload, "class update payload must be explicit");
  assert.doesNotMatch(updatePayload[0], /ownerUid\s*:/);
  assert.doesNotMatch(updatePayload[0], /createdBy\s*:/);
});



test("Firebase compatibility bundle includes App Check support for server-backed transports", () => {
  assert.match(firebaseCompat, /firebase\\/compat\\/app-check/);
  assert.match(html, /ReCaptchaEnterpriseProvider/);
  assert.match(html, /getFirebaseAppCheckToken/);
  assert.match(html, /X-Firebase-AppCheck/);
  assert.match(html, /appCheckToken/);
  assert.match(html, /firebase-app-check-site-key/);
});

test("browser Firestore access is limited to own profile reads and teacher-owned classes", () => {
  const collectionNames = [...html.matchAll(/\.collection\s*\(\s*['"]([^'"]+)['"]\s*\)/g)]
    .map(match => match[1]);
  assert.ok(collectionNames.length > 0, "expected explicit Firestore paths");
  assert.deepEqual([...new Set(collectionNames)].sort(), ["answer_keys", "categories", "class_materials", "items", "questions", "quizzes", "submissions", "usernames", "users", "writing_grade_drafts"]);
  assert.doesNotMatch(html, /\.collection\s*\(\s*['"]users['"]\s*\)(?!\s*\.(?:doc|where)\s*\()/);
  assert.match(html, /\.collection\(['"]categories['"]\)\s*\n\s*\.where\(['"]ownerUid['"],\s*['"]==['"],\s*authUser\.uid\)/);
});


test("Spark student practice flow reads only assigned published quizzes and stores practice-only results", () => {
  assert.match(html, /async function startStudentQuizFlow\(quizId\)/);
  assert.match(html, /getQuizQuestionsFromFirestore\(quizId\, \{ includePracticeAnswers: true \}\)/);
  assert.match(html, /submitPracticeSubmissionToFirestore\(/);
  assert.match(html, /practiceOnly: true/);
  assert.match(html, /Điểm do trình duyệt tự chấm, không phải điểm thi chính thức/);
});

test("Spark teacher quiz publishing separates unpublished metadata from question and answer-key writes", () => {
  assert.match(html, /async function createTeacherQuizInFirestore\(quiz\)/);
  assert.match(html, /published: false, questionCount: normalized\.length/);
  assert.match(html, /schemaVersion: 2, sparkReady: true/);
  assert.match(html, /batch\.set\(quizRef\.collection\('questions'\)/);
  assert.match(html, /collection\('answer_keys'\)/);
  assert.match(html, /await quizRef\.update\(\{[\s\S]*published: true/);
  assert.match(html, /Không sửa đề đã xuất bản/);
});

test("Spark materials remain read-only while teachers can provision students without Cloud Functions", () => {
  assert.match(html, /tài liệu hiện chỉ đọc metadata đã có/);
  assert.match(html, /USE_SPARK_CLIENT_ACCOUNT_PROVISIONING\\s*=\\s*true/);
  assert.match(html, /createManagedStudentViaSpark/);
  assert.match(html, /Firebase Spark miễn phí/);
  assert.match(html, /Chỉ đọc/);
});


test("Spark teacher student query has a matching composite Firestore index", async () => {
  const indexes = JSON.parse(await readFile(resolve(root, "firestore.indexes.json"), "utf8"));
  const index = indexes.indexes.find(item =>
    item.collectionGroup === "users" &&
    item.fields.map(field => field.fieldPath).join(",") === "role,status,teacherUid,createdBy");
  assert.ok(index, "missing users role/status/teacherUid/createdBy composite index");
});

test("IELTS Writing is integrated into the authenticated main application", () => {
  assert.match(html, /const writingSession =/);
  assert.match(html, /case 'writing_taking'/);
  assert.match(html, /case 'writing_result'/);
  assert.match(html, /renderStudentWritingCard\(quiz, mySubmissions\)/);
  assert.match(html, /renderTeacherWritingScoreboardView\(container, quiz\)/);
  assert.match(html, /openTeacherWritingEditorNew/);
  assert.match(html, /function saveWritingGrade/);
  assert.match(html, /writing_grade_drafts/);
});
