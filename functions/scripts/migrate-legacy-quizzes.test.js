import test from "node:test";
import assert from "node:assert/strict";
import { prepareLegacyQuiz } from "./migrate-legacy-quizzes.mjs";

const validLegacyQuiz = {
  title: "Đề cũ",
  categoryId: "class_10a1",
  teacherUid: "teacher-uid",
  duration: 45,
  published: true,
  questions: [{
    id: "q1",
    text: "2 + 2 = ?",
    options: { A: "3", B: "4", C: "5", D: "6" },
    answer: "B",
    explanation: "Phép cộng."
  }]
};

test("migration splits public question fields from private answer key", () => {
  const result = prepareLegacyQuiz(validLegacyQuiz);
  assert.equal(result.error, undefined);
  assert.equal(result.questions[0].publicData.text, "2 + 2 = ?");
  assert.equal("answer" in result.questions[0].publicData, false);
  assert.equal("explanation" in result.questions[0].publicData, false);
  assert.deepEqual(result.questions[0].privateData, {
    answer: "B",
    explanation: "Phép cộng."
  });
});

test("migration rejects documents without owner, class, duration, or publish state", () => {
  assert.equal(prepareLegacyQuiz({ ...validLegacyQuiz, teacherUid: null }).error, "missing-teacher-owner");
  assert.equal(prepareLegacyQuiz({ ...validLegacyQuiz, categoryId: "../users" }).error, "invalid-category");
  assert.equal(prepareLegacyQuiz({ ...validLegacyQuiz, duration: 0 }).error, "invalid-duration");
  assert.equal(prepareLegacyQuiz({ ...validLegacyQuiz, published: undefined }).error, "missing-published-state");
});

test("migration rejects malformed question data rather than dropping answers", () => {
  assert.equal(prepareLegacyQuiz({ ...validLegacyQuiz, questions: [] }).error, "invalid-question-count");
  assert.equal(prepareLegacyQuiz({
    ...validLegacyQuiz,
    questions: [{ ...validLegacyQuiz.questions[0], answer: undefined }]
  }).error, "missing-answer-key-1");
  assert.equal(prepareLegacyQuiz({
    ...validLegacyQuiz,
    questions: [{ ...validLegacyQuiz.questions[0], options: { A: "a", B: "", C: "c", D: "d" } }]
  }).error, "invalid-options-1");
});

test("migration refuses already migrated documents", () => {
  assert.equal(prepareLegacyQuiz({ ...validLegacyQuiz, schemaVersion: 2 }).error, "already-migrated");
});
