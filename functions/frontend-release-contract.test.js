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

test("student quiz start is blocked instead of falling back to client-side timing and grading", () => {
  const startFlow = sectionBetween("function startStudentQuizFlow(", "// VIEW 3: QUIZ TAKING");
  assert.match(startFlow, /!USE_SERVER_QUIZ_FLOW/);
  assert.match(startFlow, /luồng thi an toàn phía máy chủ/i);
  const launch = sectionBetween("function launchQuizTaking()", "// VIEW 3: QUIZ TAKING");
  assert.match(launch, /startStudentQuizViaFunction/);
  assert.match(launch, /catch \(error\)/);
});

test("student submission is blocked when server grading is unavailable", () => {
  const submit = sectionBetween("function processQuizSubmit()", "// VIEW 4:");
  assert.match(submit, /!USE_SERVER_QUIZ_FLOW/);
  assert.match(submit, /backend chấm điểm an toàn/i);
  assert.match(submit, /submitStudentQuizViaFunction/);
  assert.match(submit, /verifiedByServer: true/);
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
