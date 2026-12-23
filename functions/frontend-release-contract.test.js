import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

function sectionBetween(start, end) {
  const startAt = html.indexOf(start);
  assert.notEqual(startAt, -1, `missing frontend section: ${start}`);
  const endAt = html.indexOf(end, startAt + start.length);
  assert.notEqual(endAt, -1, `missing frontend section boundary: ${end}`);
  return html.slice(startAt, endAt);
}

test("server-backed frontend flows remain fail-closed until backend deployment", () => {
  assert.match(html, /const USE_SERVER_ACCOUNT_PROVISIONING = false;/);
  assert.match(html, /const USE_SERVER_QUIZ_FLOW = false;/);
  assert.match(html, /const USE_SERVER_DATA_FLOW = false;/);
});

test("student quiz start uses the explicitly practice-only Spark reader instead of a secure-exam fallback", () => {
  const startFlow = sectionBetween("async function startStudentQuizFlow(", "// VIEW 2: QUIZ PREVIEW SCREEN");
  assert.match(startFlow, /USE_SPARK_CLIENT_CLASS_FLOW/);
  assert.match(startFlow, /getQuizQuestionsFromFirestore/);
  assert.match(startFlow, /canStudentAccessQuiz/);
  const launch = sectionBetween("async function launchQuizTaking()", "// VIEW 3: QUIZ TAKING");
  assert.match(launch, /includePracticeAnswers: true/);
  assert.match(launch, /practiceData.practiceOnly/);
  assert.match(launch, /startStudentQuizViaFunction/);
  assert.match(launch, /catch \(error\)/);
});

test("student submission is practice-only on Spark and cannot be presented as server-verified grading", () => {
  const submit = sectionBetween("async function processQuizSubmit()", "// VIEW 4:");
  assert.match(submit, /!USE_SERVER_QUIZ_FLOW && !USE_SPARK_CLIENT_CLASS_FLOW/);
  assert.match(submit, /submitPracticeSubmissionToFirestore/);
  assert.match(submit, /practiceOnly: true/);
  assert.match(submit, /verifiedByServer: false/);
  assert.match(submit, /submitStudentQuizViaFunction/);
});

test("teacher and student data loaders use server adapters and fail closed when disabled", () => {
  const teacherLoader = sectionBetween("async function loadTeacherCloudData()", "async function createManagedStudent");
  const studentLoader = sectionBetween("async function loadStudentCloudData", "async function syncTeacherQuizToCloud");
  for (const adapter of [
    "getTeacherClassesViaFunction",
    "getTeacherStudentsViaFunction",
    "getTeacherQuizzesViaFunction",
    "getTeacherSubmissionsViaFunction",
    "getTeacherMaterialsViaFunction"
  ]) assert.ok(teacherLoader.includes(adapter), `teacher loader missing ${adapter}`);
  for (const adapter of [
    "getStudentClassViaFunction",
    "getStudentQuizzesViaFunction",
    "getStudentSubmissionsViaFunction",
    "getStudentMaterialsViaFunction"
  ]) assert.ok(studentLoader.includes(adapter), `student loader missing ${adapter}`);
  assert.match(teacherLoader, /state\.categories = \[\];/);
  assert.match(studentLoader, /Dữ liệu lớp và kết quả chưa khả dụng/i);
});

test("managed account creation cannot fall back to browser-side account provisioning", () => {
  const adminFlow = sectionBetween("async function createFirebaseManagedAccount", "async function handleAdminLoginSubmit");
  const studentFlow = sectionBetween("async function createManagedStudent", "function switchTeacherClassTab");
  assert.match(adminFlow, /!USE_SERVER_ACCOUNT_PROVISIONING/);
  assert.match(adminFlow, /createManagedUserViaFunction/);
  assert.match(studentFlow, /!USE_SERVER_ACCOUNT_PROVISIONING/);
  assert.match(studentFlow, /createManagedUserViaFunction/);
});

test("student account creation obtains auth and App Check credentials concurrently", () => {
  const requestHelper = sectionBetween("async function createManagedUserViaFunction", "async function createFirebaseManagedAccount");
  assert.match(requestHelper, /Promise\.all\(\[/);
  assert.match(requestHelper, /currentUser\.getIdToken\(\)/);
  assert.match(requestHelper, /getFirebaseAppCheckToken\(\)/);
});
