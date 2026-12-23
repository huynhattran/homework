import test from "node:test";
import assert from "node:assert/strict";
import { validateManagedUser } from "./index.js";

test("accepts an admin-created teacher account", () => {
  const result = validateManagedUser({
    username: "teacher_01",
    name: "Teacher One",
    password: "a-secure-password",
    role: "teacher"
  });
  assert.equal(result.username, "teacher_01");
  assert.equal(result.role, "teacher");
  assert.equal(result.classId, null);
});

test("accepts a teacher-created student with a class", () => {
  const result = validateManagedUser({
    username: "student_01",
    name: "Student One",
    password: "a-secure-password",
    role: "student",
    classId: "class_01"
  });
  assert.equal(result.role, "student");
  assert.equal(result.classId, "class_01");
});

test("rejects short passwords", () => {
  assert.equal(validateManagedUser({
    username: "student_01",
    name: "Student One",
    password: "123456",
    role: "student",
    classId: "class_01"
  }).error, "Password must be 8–128 characters");
});

test("accepts free-form usernames and rejects unsafe paths or roles", () => {
  const freeForm = validateManagedUser({
    username: "Lớp 10 - An",
    name: "Student One",
    password: "a-secure-password",
    role: "student",
    classId: "class_01"
  });
  assert.equal(freeForm.username, "lớp 10 - an");
  assert.equal(freeForm.role, "student");
  assert.equal(validateManagedUser({
    username: "bad/name",
    name: "Student One",
    password: "a-secure-password",
    role: "student",
    classId: "class_01"
  }).error, "Invalid username");
  assert.equal(validateManagedUser({
    username: "student_01",
    name: "Student One",
    password: "a-secure-password",
    role: "admin"
  }).error, "Invalid role");
});

test("rejects students without a class and teachers with a class", () => {
  assert.equal(validateManagedUser({
    username: "student_01",
    name: "Student One",
    password: "a-secure-password",
    role: "student"
  }).error, "Student must have a classId");
  assert.equal(validateManagedUser({
    username: "teacher_01",
    name: "Teacher One",
    password: "a-secure-password",
    role: "teacher",
    classId: "class_01"
  }).error, "Teacher account cannot be assigned to a student class");
});

import { validateClassInput } from "./index.js";

test("accepts a valid class name and optional icon", () => {
  assert.deepEqual(validateClassInput({ name: "Lớp 10A1" }), {
    name: "Lớp 10A1", id: null, icon: "fa-folder"
  });
});

test("normalizes class input and accepts a bounded id", () => {
  assert.deepEqual(validateClassInput({ id: "class_10a1", name: "  10A1  ", icon: "fa-book" }), {
    id: "class_10a1", name: "10A1", icon: "fa-book"
  });
});

test("rejects empty, oversized, or unsafe class fields", () => {
  assert.match(validateClassInput({ name: " " }).error, /Class name/);
  assert.match(validateClassInput({ name: "x".repeat(81) }).error, /Class name/);
  assert.match(validateClassInput({ id: "../users", name: "10A1" }).error, /class id/i);
  assert.match(validateClassInput({ name: "10A1", icon: "<script>" }).error, /icon/i);
});

import { validateQuizInput } from "./index.js";

const validQuiz = {
  title: "Kiểm tra mẫu",
  categoryId: "class_10a1",
  duration: 45,
  questions: [{
    id: "q1",
    text: "2 + 2 = ?",
    options: { A: "3", B: "4", C: "5", D: "6" },
    answer: "B",
    explanation: "Phép cộng cơ bản."
  }]
};

test("accepts a valid quiz and separates answer from public question data", () => {
  const result = validateQuizInput(validQuiz);
  assert.equal(result.title, "Kiểm tra mẫu");
  assert.equal(result.questions[0].answer, "B");
  assert.equal(result.questions[0].publicData.options.B, "4");
  assert.equal("answer" in result.questions[0].publicData, false);
  assert.equal("explanation" in result.questions[0].publicData, false);
});

test("rejects invalid quiz metadata and question counts", () => {
  assert.match(validateQuizInput({ ...validQuiz, title: " " }).error, /title/i);
  assert.match(validateQuizInput({ ...validQuiz, duration: 0 }).error, /Duration/i);
  assert.match(validateQuizInput({ ...validQuiz, questions: [] }).error, /1–100/i);
  assert.match(validateQuizInput({ ...validQuiz, questions: Array(101).fill(validQuiz.questions[0]) }).error, /1–100/i);
});

test("rejects duplicate question ids, incomplete options, and invalid answers", () => {
  assert.match(validateQuizInput({
    ...validQuiz,
    questions: [validQuiz.questions[0], validQuiz.questions[0]]
  }).error, /duplicate/i);
  assert.match(validateQuizInput({
    ...validQuiz,
    questions: [{ ...validQuiz.questions[0], options: { A: "a", B: "", C: "c", D: "d" } }]
  }).error, /four non-empty options/i);
  assert.match(validateQuizInput({
    ...validQuiz,
    questions: [{ ...validQuiz.questions[0], answer: "E" }]
  }).error, /answer A–D/i);
});

import { validateSubmissionInput } from "./index.js";

test("normalizes and fills unanswered quiz questions", () => {
  assert.deepEqual(validateSubmissionInput({
    quizId: "quiz_01",
    answers: { q1: " b " }
  }, ["q1", "q2"]), {
    quizId: "quiz_01",
    safeAnswers: { q1: "B", q2: "" }
  });
});

test("rejects unknown question ids and invalid answer values", () => {
  assert.match(validateSubmissionInput({
    quizId: "quiz_01", answers: { other: "A" }
  }, ["q1"]).error, /unknown question/i);
  assert.match(validateSubmissionInput({
    quizId: "quiz_01", answers: { q1: { answer: "A" } }
  }, ["q1"]).error, /string/i);
  assert.match(validateSubmissionInput({
    quizId: "quiz_01", answers: { q1: "E" }
  }, ["q1"]).error, /empty or A–D/i);
});

test("rejects malformed answer maps and oversized submissions", () => {
  assert.equal(validateSubmissionInput({
    quizId: "quiz_01", answers: null
  }, ["q1"]).error, "Invalid submission");
  assert.equal(validateSubmissionInput({
    quizId: "quiz_01", answers: []
  }, ["q1"]).error, "Invalid submission");
  assert.match(validateSubmissionInput({
    quizId: "quiz_01", answers: Object.fromEntries(Array.from({length: 101}, (_, i) => ["q" + i, "A"]))
  }, Array.from({length: 101}, (_, i) => "q" + i)).error, /Invalid submission/);
});

test("server attempt endpoint exports are present in the Functions module", async () => {
  const mod = await import("./index.js");
  assert.equal(typeof mod.startStudentQuiz, "function");
  assert.equal(typeof mod.submitStudentQuiz, "function");
});


test("teacher listing endpoints are exported", async () => {
  const mod = await import("./index.js");
  assert.equal(typeof mod.teacherStudents, "function");
  assert.equal(typeof mod.teacherQuizzes, "function");
  assert.equal(typeof mod.teacherSubmissions, "function");
  assert.equal(typeof mod.studentQuizzes, "function");
  assert.equal(typeof mod.studentSubmissions, "function");
});

import { isServerVerifiedSubmission } from "./index.js";

test("marks only backend attempt-clock grading as server verified", () => {
  assert.equal(isServerVerifiedSubmission({
    gradingVersion: 1,
    timeTakenSource: "server-attempt-clock"
  }), true);
  assert.equal(isServerVerifiedSubmission({
    gradingVersion: 0,
    timeTakenSource: "client"
  }), false);
  assert.equal(isServerVerifiedSubmission({ score: 10 }), false);
});


import { validateTeacherQuizMutation } from "./index.js";

test("validates teacher quiz metadata and lifecycle actions", () => {
  assert.deepEqual(validateTeacherQuizMutation({
    action: "update", title: "  Bài kiểm tra mới  ", duration: 45
  }), { action: "update", title: "Bài kiểm tra mới", duration: 45 });
  assert.deepEqual(validateTeacherQuizMutation({ action: "publish" }), { action: "publish" });
  assert.deepEqual(validateTeacherQuizMutation({ action: "unpublish" }), { action: "unpublish" });
});

test("rejects invalid teacher quiz mutations", () => {
  assert.equal(validateTeacherQuizMutation({ action: "unknown" }).error, "Unknown quiz action");
  assert.equal(validateTeacherQuizMutation({ action: "delete" }).error, "Unknown quiz action");
  assert.match(validateTeacherQuizMutation({ action: "update", title: " ", duration: 45 }).error, /title/i);
  assert.match(validateTeacherQuizMutation({ action: "update", title: "Quiz", duration: 0 }).error, /Duration/i);
  assert.match(validateTeacherQuizMutation({ action: "update", title: "x".repeat(161), duration: 45 }).error, /title/i);
});

test("teacher quiz management endpoint is exported", async () => {
  const mod = await import("./index.js");
  assert.equal(typeof mod.manageTeacherQuiz, "function");
});


test("student class lookup endpoint is exported", async () => {
  const mod = await import("./index.js");
  assert.equal(typeof mod.studentClass, "function");
});


test("teacher quiz content APIs are exported", async () => {
  const mod = await import("./index.js");
  assert.equal(typeof mod.getTeacherQuiz, "function");
  assert.equal(typeof mod.updateTeacherQuiz, "function");
});


test("server-managed password change endpoint is exported", async () => {
  const mod = await import("./index.js");
  assert.equal(typeof mod.changeOwnPassword, "function");
});


test("class materials endpoints are exported", async () => {
  const mod = await import("./index.js");
  assert.equal(typeof mod.teacherMaterials, "function");
  assert.equal(typeof mod.studentMaterials, "function");
});

import { normalizeRateLimitEndpoint, getEndpointRateLimit, isAppCheckEnforced } from "./index.js";

test("normalizes Cloud Run endpoint names before rate-limit lookup", () => {
  assert.equal(normalizeRateLimitEndpoint("createManagedUser"), "createmanageduser");
  assert.equal(normalizeRateLimitEndpoint("Create-Managed-User"), "createmanageduser");
  assert.equal(normalizeRateLimitEndpoint(""), "api");
});

test("applies stricter per-endpoint rate limits after normalization", () => {
  assert.equal(getEndpointRateLimit("createManagedUser"), 8);
  assert.equal(getEndpointRateLimit("START-STUDENT-QUIZ"), 8);
  assert.equal(getEndpointRateLimit("submitStudentQuiz"), 8);
  assert.equal(getEndpointRateLimit("changeOwnPassword"), 5);
  assert.equal(getEndpointRateLimit("teacherClasses"), 90);
});

test("App Check enforcement is enabled only by the explicit true setting", () => {
  assert.equal(isAppCheckEnforced("true"), true);
  assert.equal(isAppCheckEnforced("TRUE"), false);
  assert.equal(isAppCheckEnforced("1"), false);
  assert.equal(isAppCheckEnforced("false"), false);
  assert.equal(isAppCheckEnforced(undefined), false);
});
