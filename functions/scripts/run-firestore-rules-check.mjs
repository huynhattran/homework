import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, collection, getDocs } from "firebase/firestore";

const projectId = "demo-eduquiz";
const rules = await readFile(new URL("../../firestore.rules", import.meta.url), "utf8");
const testEnv = await initializeTestEnvironment({
  projectId,
  firestore: { rules }
});

try {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "users", "teacher-a"), { role: "teacher", status: "active" });
    await setDoc(doc(db, "users", "student-a"), { role: "student", status: "active" });
    await setDoc(doc(db, "categories", "class-a"), { ownerUid: "teacher-a" });
    await setDoc(doc(db, "quizzes", "quiz-a"), { teacherUid: "teacher-a", questions: [{ answer: "A" }] });
    await setDoc(doc(db, "answer_keys", "quiz-a", "items", "q1"), { answer: "A" });
    await setDoc(doc(db, "submissions", "submission-a"), { studentUid: "student-a" });
    await setDoc(doc(db, "class_materials", "material-a"), { teacherUid: "teacher-a", classId: "class-a" });
  });

  const teacherDb = testEnv.authenticatedContext("teacher-a", { role: "teacher" }).firestore();
  const studentDb = testEnv.authenticatedContext("student-a", { role: "student" }).firestore();
  const anonymousDb = testEnv.unauthenticatedContext().firestore();

  await assertSucceeds(getDoc(doc(teacherDb, "users", "teacher-a")));
  await assertSucceeds(getDoc(doc(studentDb, "users", "student-a")));
  await assertFails(getDoc(doc(teacherDb, "users", "student-a")));
  await assertFails(getDoc(doc(anonymousDb, "users", "teacher-a")));

  // A user may read only their own profile document, never enumerate profiles
  // or mutate even their own authorization-bearing profile.
  await assertFails(getDocs(collection(teacherDb, "users")));
  await assertFails(setDoc(doc(teacherDb, "users", "teacher-a"), { role: "admin" }));
  await assertFails(setDoc(doc(studentDb, "users", "student-a"), { status: "disabled" }));
  await assertFails(setDoc(doc(teacherDb, "users", "student-a"), { role: "teacher" }));

  for (const db of [teacherDb, studentDb]) {
    await assertFails(setDoc(doc(db, "users", db === teacherDb ? "teacher-a" : "student-a"), { role: "admin" }));
    await assertFails(getDoc(doc(db, "categories", "class-a")));
    await assertFails(getDoc(doc(db, "quizzes", "quiz-a")));
    await assertFails(getDoc(doc(db, "quizzes", "quiz-a", "questions", "q1")));
    await assertFails(getDoc(doc(db, "answer_keys", "quiz-a", "items", "q1")));
    await assertFails(getDoc(doc(db, "submissions", "submission-a")));
    await assertFails(getDoc(doc(db, "class_materials", "material-a")));
    await assertFails(setDoc(doc(db, "class_materials", "client-forged"), { title: "forged" }));
    await assertFails(getDocs(collection(db, "categories")));
    await assertFails(setDoc(doc(db, "submissions", "client-forged"), { score: 10 }));
  }

  console.log("Firestore Rules Emulator checks passed: own-profile read only; all privileged collections and client writes denied.");
} finally {
  await testEnv.cleanup();
}
