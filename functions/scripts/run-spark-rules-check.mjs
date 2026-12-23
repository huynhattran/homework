import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  initializeTestEnvironment, assertFails, assertSucceeds
} from "@firebase/rules-unit-testing";
import {
  collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where, writeBatch
} from "firebase/firestore";

const projectId = "demo-eduquiz-spark-rules";
const rules = await readFile(new URL("../../firestore.spark.rules", import.meta.url), "utf8");
const env = await initializeTestEnvironment({ projectId, firestore: { rules } });

try {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "users", "admin-a"), { uid: "admin-a", role: "admin", status: "active" });
    await setDoc(doc(db, "users", "teacher-a"), {
      uid: "teacher-a", role: "teacher", status: "active"
    });
    await setDoc(doc(db, "users", "teacher-b"), {
      uid: "teacher-b", role: "teacher", status: "active"
    });
    await setDoc(doc(db, "users", "student-a"), {
      uid: "student-a", role: "student", status: "active", mustChangePassword: true,
      classId: "class-a", teacherUid: "teacher-a", createdBy: "teacher-a"
    });
    await setDoc(doc(db, "users", "student-b"), {
      uid: "student-b", role: "student", status: "active",
      classId: "class-b", teacherUid: "teacher-b", createdBy: "teacher-b"
    });
    await setDoc(doc(db, "categories", "class-a"), {
      name: "Class A", ownerUid: "teacher-a", createdBy: "teacher-a"
    });
    await setDoc(doc(db, "categories", "class-b"), {
      name: "Class B", ownerUid: "teacher-b", createdBy: "teacher-b"
    });
    await setDoc(doc(db, "quizzes", "quiz-a"), {
      title: "Practice A", categoryId: "class-a", teacherUid: "teacher-a",
      ownerUid: "teacher-a", published: true, questionCount: 1, schemaVersion: 2, sparkReady: true
    });
    await setDoc(doc(db, "quizzes", "quiz-b"), {
      title: "Practice B", categoryId: "class-b", teacherUid: "teacher-b",
      ownerUid: "teacher-b", published: true, questionCount: 1, schemaVersion: 2, sparkReady: true
    });
    await setDoc(doc(db, "quizzes", "quiz-unpublished"), {
      title: "Draft", categoryId: "class-a", teacherUid: "teacher-a",
      ownerUid: "teacher-a", published: false, questionCount: 1, schemaVersion: 2, sparkReady: true
    });
    await setDoc(doc(db, "quizzes", "quiz-draft"), {
      title: "Draft for write tests", categoryId: "class-a", teacherUid: "teacher-a",
      ownerUid: "teacher-a", published: false, questionCount: 1, schemaVersion: 2,
      sparkReady: true, duration: 15, subject: "Math",
      shuffleQuestions: true, shuffleOptions: true, hasAttempts: false
    });
    await setDoc(doc(db, "quizzes", "quiz-legacy"), {
      title: "Legacy", categoryId: "class-a", teacherUid: "teacher-a",
      ownerUid: "teacher-a", published: true, questionCount: 1, schemaVersion: 1, sparkReady: true
    });
    await setDoc(doc(db, "quizzes", "quiz-leaky"), {
      title: "Leaky", categoryId: "class-a", teacherUid: "teacher-a",
      ownerUid: "teacher-a", published: true, questionCount: 1, schemaVersion: 2,
      sparkReady: false, correctAnswer: "A"
    });
    await setDoc(doc(db, "quizzes", "quiz-a", "questions", "q1"), {
      id: "q1", text: "Question?", options: { A: "One", B: "Two", C: "Three", D: "Four" }, order: 1
    });
    await setDoc(doc(db, "answer_keys", "quiz-a", "items", "q1"), { answer: "A" });
    await setDoc(doc(db, "answer_keys", "quiz-b", "items", "q1"), { answer: "B" });
    await setDoc(doc(db, "submissions", "sub-a"), {
      studentUid: "student-a", teacherUid: "teacher-a", categoryId: "class-a",
      quizId: "quiz-a", score: 8, userAnswers: { q1: "A" }
    });
    await setDoc(doc(db, "class_materials", "mat-a"), {
      teacherUid: "teacher-a", classId: "class-a", title: "Material A"
    });
  });

  const adminA = env.authenticatedContext("admin-a").firestore();
  const teacherA = env.authenticatedContext("teacher-a").firestore();
  const teacherB = env.authenticatedContext("teacher-b").firestore();
  const studentA = env.authenticatedContext("student-a").firestore();
  const studentB = env.authenticatedContext("student-b").firestore();
  const anon = env.unauthenticatedContext().firestore();

  // Profiles: admin is read-only; teachers remain class-scoped.
  await assertSucceeds(getDoc(doc(adminA, "users", "teacher-a")));
  await assertSucceeds(getDocs(collection(adminA, "users")));
  await assertFails(setDoc(doc(adminA, "users", "teacher-a"), { role: "admin" }));
  await assertSucceeds(getDoc(doc(teacherA, "users", "teacher-a")));
  await assertSucceeds(getDoc(doc(teacherA, "users", "student-a")));
  await assertFails(getDoc(doc(teacherA, "users", "student-b")));
  await assertSucceeds(getDocs(query(collection(teacherA, "users"),
    where("role", "==", "student"), where("status", "==", "active"),
    where("teacherUid", "==", "teacher-a"), where("createdBy", "==", "teacher-a"))));
  await assertFails(setDoc(doc(studentA, "users", "student-a"), { role: "teacher" }));
  await assertFails(setDoc(doc(studentA, "users", "forged"), { role: "teacher", status: "active" }));
  await assertSucceeds(updateDoc(doc(studentA, "users", "student-a"), { mustChangePassword: false }));
  await assertFails(updateDoc(doc(studentA, "users", "student-a"), { role: "teacher" }));
  await assertFails(updateDoc(doc(studentA, "users", "student-a"), {
    mustChangePassword: false, teacherUid: "student-a"
  }));

  // Spark student provisioning: atomically create a student profile and username reservation.
  const studentProvisionBatch = writeBatch(teacherA);
  studentProvisionBatch.set(doc(teacherA, "users", "student-created"), {
    uid: "student-created", username: "Lớp 10 - An", name: "Lớp 10 - An",
    fullName: "Lớp 10 - An", role: "student", status: "active",
    classId: "class-a", teacherUid: "teacher-a", createdBy: "teacher-a",
    authProvider: "password", mustChangePassword: true
  });
  studentProvisionBatch.set(doc(teacherA, "usernames", "Lớp 10 - An"), {
    uid: "student-created", username: "Lớp 10 - An", classId: "class-a",
    teacherUid: "teacher-a", createdBy: "teacher-a", status: "active"
  });
  await assertSucceeds(studentProvisionBatch.commit());

  const forgedStudentBatch = writeBatch(teacherA);
  forgedStudentBatch.set(doc(teacherA, "users", "student-forged"), {
    uid: "student-forged", username: "forged", name: "Forged", fullName: "Forged",
    role: "admin", status: "active", classId: "class-a", teacherUid: "teacher-a",
    createdBy: "teacher-a", authProvider: "password", mustChangePassword: true
  });
  forgedStudentBatch.set(doc(teacherA, "usernames", "forged"), {
    uid: "student-forged", username: "forged", classId: "class-a",
    teacherUid: "teacher-a", createdBy: "teacher-a", status: "active"
  });
  await assertFails(forgedStudentBatch.commit());

  const crossClassStudentBatch = writeBatch(teacherA);
  crossClassStudentBatch.set(doc(teacherA, "users", "student-cross-class"), {
    uid: "student-cross-class", username: "cross-class", name: "Cross class",
    fullName: "Cross class", role: "student", status: "active",
    classId: "class-b", teacherUid: "teacher-a", createdBy: "teacher-a",
    authProvider: "password", mustChangePassword: true
  });
  crossClassStudentBatch.set(doc(teacherA, "usernames", "cross-class"), {
    uid: "student-cross-class", username: "cross-class", classId: "class-b",
    teacherUid: "teacher-a", createdBy: "teacher-a", status: "active"
  });
  await assertFails(crossClassStudentBatch.commit());

  // Teacher class ownership and immutable ownership metadata.
  await assertSucceeds(setDoc(doc(teacherA, "categories", "class-a-new"), {
    name: "New class", ownerUid: "teacher-a", createdBy: "teacher-a"
  }));
  await assertFails(setDoc(doc(teacherA, "categories", "class-a-extra"), {
    name: "Unexpected field", ownerUid: "teacher-a", createdBy: "teacher-a",
    isAdmin: true
  }));
  await assertFails(setDoc(doc(teacherA, "categories", "class-b-forged"), {
    name: "Forged class", ownerUid: "teacher-b", createdBy: "teacher-a"
  }));
  await assertFails(setDoc(doc(studentA, "categories", "student-class"), {
    name: "Student class", ownerUid: "student-a", createdBy: "student-a"
  }));
  await assertSucceeds(setDoc(doc(teacherA, "categories", "class-a"), {
    name: "Class A renamed", ownerUid: "teacher-a", createdBy: "teacher-a"
  }));
  await assertFails(setDoc(doc(teacherA, "categories", "class-a"), {
    name: "Ownership takeover", ownerUid: "teacher-b", createdBy: "teacher-a"
  }));

  // Admin oversight is read-only across the Spark data model.
  await assertSucceeds(getDocs(collection(adminA, "categories")));
  await assertSucceeds(getDocs(collection(adminA, "quizzes")));
  await assertSucceeds(getDoc(doc(adminA, "quizzes", "quiz-a", "questions", "q1")));
  await assertSucceeds(getDoc(doc(adminA, "answer_keys", "quiz-a", "items", "q1")));
  await assertSucceeds(getDoc(doc(adminA, "submissions", "sub-a")));
  await assertSucceeds(getDoc(doc(adminA, "class_materials", "mat-a")));
  await assertFails(setDoc(doc(adminA, "categories", "admin-forged"), {
    name: "No admin client writes", ownerUid: "admin-a", createdBy: "admin-a"
  }));

  // Class boundary.
  await assertSucceeds(getDoc(doc(teacherA, "categories", "class-a")));
  await assertFails(getDoc(doc(teacherA, "categories", "class-b")));
  await assertSucceeds(getDoc(doc(studentA, "categories", "class-a")));
  await assertFails(getDoc(doc(studentA, "categories", "class-b")));
  await assertFails(getDoc(doc(anon, "categories", "class-a")));

  // Collection queries must carry constraints that match the Rules.
  await assertSucceeds(getDocs(query(collection(teacherA, "categories"),
    where("ownerUid", "==", "teacher-a"))));
  await assertFails(getDocs(collection(teacherA, "categories")));
  await assertSucceeds(getDocs(query(collection(teacherA, "quizzes"),
    where("teacherUid", "==", "teacher-a"))));
  await assertSucceeds(getDocs(query(collection(studentA, "quizzes"),
    where("published", "==", true), where("schemaVersion", "==", 2),
    where("sparkReady", "==", true), where("categoryId", "==", "class-a"),
    where("teacherUid", "==", "teacher-a"))));
  await assertSucceeds(getDocs(query(collection(studentA, "submissions"),
    where("studentUid", "==", "student-a"), where("categoryId", "==", "class-a"))));
  await assertSucceeds(getDocs(query(collection(teacherA, "submissions"),
    where("teacherUid", "==", "teacher-a"), where("categoryId", "==", "class-a"))));

  // Quiz and public question boundary; answer keys are practice-only and class-scoped.
  await assertSucceeds(getDoc(doc(studentA, "quizzes", "quiz-a")));
  await assertFails(getDoc(doc(studentA, "quizzes", "quiz-b")));
  await assertFails(getDoc(doc(studentA, "quizzes", "quiz-unpublished")));
  await assertFails(getDoc(doc(studentA, "quizzes", "quiz-legacy")));
  await assertFails(getDoc(doc(studentA, "quizzes", "quiz-leaky")));
  // Subcollection reads must also reject legacy schemas and quiz-level answer leakage.
  await assertFails(getDoc(doc(studentA, "quizzes", "quiz-legacy", "questions", "q1")));
  await assertFails(getDoc(doc(studentA, "quizzes", "quiz-leaky", "questions", "q1")));
  await assertFails(setDoc(doc(studentA, "quizzes", "quiz-a"), {
    title: "Student takeover", categoryId: "class-a", teacherUid: "student-a",
    ownerUid: "student-a", published: true, questionCount: 1, schemaVersion: 2
  }));
  await assertFails(setDoc(doc(teacherA, "quizzes", "quiz-a"), {
    title: "Teacher moves quiz", categoryId: "class-b", teacherUid: "teacher-a",
    ownerUid: "teacher-a", published: true, questionCount: 1, schemaVersion: 2
  }));
  await assertFails(setDoc(doc(teacherA, "quizzes", "quiz-a"), {
    title: "Practice A", categoryId: "class-a", teacherUid: "teacher-a",
    ownerUid: "teacher-a", published: true, questionCount: 1, schemaVersion: 2,
    sparkReady: true, duration: 15, subject: "Math",
    shuffleQuestions: true, shuffleOptions: true, hasAttempts: false,
    createdAt: new Date(), adminOverride: true
  }));
  await assertFails(setDoc(doc(teacherA, "quizzes", "quiz-extra"), {
    title: "Unexpected public field", categoryId: "class-a", teacherUid: "teacher-a",
    ownerUid: "teacher-a", duration: 15, published: false, questionCount: 1,
    subject: "Math", schemaVersion: 2, sparkReady: true,
    shuffleQuestions: true, shuffleOptions: true, hasAttempts: false,
    isAdmin: true
  }));
  await assertSucceeds(getDoc(doc(studentA, "quizzes", "quiz-a", "questions", "q1")));
  await assertFails(getDoc(doc(studentB, "quizzes", "quiz-a", "questions", "q1")));
  await assertSucceeds(getDoc(doc(teacherA, "answer_keys", "quiz-a", "items", "q1")));
  await assertSucceeds(getDoc(doc(studentA, "answer_keys", "quiz-a", "items", "q1")));
  await assertFails(getDoc(doc(studentB, "answer_keys", "quiz-a", "items", "q1")));
  await assertFails(getDoc(doc(studentA, "answer_keys", "quiz-b", "items", "q1")));
  await assertFails(getDoc(doc(anon, "answer_keys", "quiz-a", "items", "q1")));
  await assertFails(setDoc(doc(teacherB, "answer_keys", "quiz-a", "items", "q9"), { answer: "A" }));
  await assertFails(setDoc(doc(teacherA, "answer_keys", "quiz-a", "items", "q8"), { answer: "E" }));
  await assertFails(setDoc(doc(teacherA, "answer_keys", "quiz-a", "items", "q9"), {
    answer: "A", privateNote: "unexpected public field"
  }));
  await assertSucceeds(setDoc(doc(teacherA, "answer_keys", "quiz-draft", "items", "q2"), { answer: "B", explanation: "Practice only." }));
  await assertFails(setDoc(doc(teacherA, "answer_keys", "quiz-a", "items", "q3"), { answer: "C" }));
  await assertFails(setDoc(doc(studentA, "answer_keys", "quiz-draft", "items", "q4"), { answer: "A" }));
  await assertSucceeds(setDoc(doc(teacherA, "quizzes", "quiz-draft", "questions", "q1"), {
    text: "Draft question", options: { A: "A", B: "B", C: "C", D: "D" }, order: 1
  }));
  await assertFails(setDoc(doc(teacherA, "quizzes", "quiz-a", "questions", "q9"), {
    text: "Published quiz must be immutable", options: { A: "A", B: "B", C: "C", D: "D" }, order: 9
  }));
  await assertFails(setDoc(doc(teacherA, "quizzes", "quiz-a", "questions", "q1"), {
    text: "Published question update must fail", options: { A: "A", B: "B", C: "C", D: "D" }, order: 1
  }));
  await assertFails(setDoc(doc(teacherA, "answer_keys", "quiz-a", "items", "q1"), {
    answer: "D", explanation: "Published answer key update must fail."
  }));

  // Student submissions are personal; teacher results are class-scoped.
  await assertSucceeds(getDoc(doc(studentA, "submissions", "sub-a")));
  await assertFails(getDoc(doc(studentB, "submissions", "sub-a")));
  await assertSucceeds(getDoc(doc(teacherA, "submissions", "sub-a")));
  await assertFails(getDoc(doc(teacherB, "submissions", "sub-a")));
  await assertFails(setDoc(doc(studentA, "submissions", "forged"), {
    studentUid: "student-b", teacherUid: "teacher-a", categoryId: "class-a",
    quizId: "quiz-a", score: 10, userAnswers: {}
  }));
  await assertSucceeds(setDoc(doc(studentA, "submissions", "practice-a"), {
    studentUid: "student-a", teacherUid: "teacher-a", categoryId: "class-a",
    quizId: "quiz-a", score: 9, userAnswers: { q1: "A" },
    totalQuestions: 1, submittedAt: new Date(), practiceOnly: true,
    antiCheat: { tabSwitchCount: 0, totalAwayMs: 0, fullscreenExits: 0, pasteCount: 0, events: [] }
  }));
  await assertFails(setDoc(doc(studentA, "submissions", "practice-extra"), {
    studentUid: "student-a", teacherUid: "teacher-a", categoryId: "class-a",
    quizId: "quiz-a", score: 9, userAnswers: { q1: "A" },
    totalQuestions: 1, submittedAt: new Date(), practiceOnly: true,
    review: [{ correctAnswer: "A" }]
  }));
  await assertFails(setDoc(doc(studentA, "submissions", "practice-b"), {
    studentUid: "student-a", teacherUid: "teacher-a", categoryId: "class-a",
    quizId: "quiz-b", score: 9, userAnswers: { q1: "A" }
  }));
  await assertFails(setDoc(doc(studentA, "submissions", "mutate"), {
    studentUid: "student-a", teacherUid: "teacher-a", categoryId: "class-a",
    quizId: "quiz-a", score: 11, userAnswers: {}
  }));
  await assertFails(setDoc(doc(studentA, "submissions", "sub-a"), {
    studentUid: "student-a", teacherUid: "teacher-a", categoryId: "class-a",
    quizId: "quiz-a", score: 10, userAnswers: {}
  }));

  // Teacher may create a question only with the exact public question schema.
  // This also rejects extra top-level metadata and incomplete option maps.
  await assertSucceeds(setDoc(doc(teacherA, "quizzes", "quiz-draft", "questions", "q2"), {
    text: "Safe", options: { A: "A", B: "B", C: "C", D: "D" }, order: 2
  }));
  await assertFails(setDoc(doc(teacherA, "quizzes", "quiz-draft", "questions", "q3"), {
    id: "q3", text: "Unsafe", options: { A: "A" }, answer: "A"
  }));
  await assertFails(setDoc(doc(teacherA, "quizzes", "quiz-draft", "questions", "q4"), {
    text: "Unexpected nested data", options: { A: "A", B: "B", C: "C", D: "D" },
    order: 4, internalNote: "must not be public"
  }));
  await assertFails(setDoc(doc(teacherA, "quizzes", "quiz-draft", "questions", "q5"), {
    text: "Incomplete options", options: { A: "A", B: "B" }, order: 5
  }));

  // Student/teacher collection list queries must be class- and owner-scoped.
  await assertSucceeds(getDocs(query(collection(studentA, "class_materials"),
    where("classId", "==", "class-a"), where("teacherUid", "==", "teacher-a"))));
  await assertFails(getDocs(collection(studentA, "class_materials")));
  await assertSucceeds(getDocs(query(collection(studentA, "answer_keys", "quiz-a", "items"))));
  await assertFails(getDocs(query(collection(studentB, "answer_keys", "quiz-a", "items"))));
  await assertSucceeds(getDocs(query(collection(teacherA, "users"),
    where("role", "==", "student"), where("status", "==", "active"),
    where("teacherUid", "==", "teacher-a"), where("createdBy", "==", "teacher-a"))));

  // Class materials and unknown collections stay restricted.
  await assertSucceeds(getDoc(doc(studentA, "class_materials", "mat-a")));
  await assertFails(getDoc(doc(studentB, "class_materials", "mat-a")));
  await assertFails(getDoc(doc(studentA, "private_misc", "anything")));
  await assertFails(setDoc(doc(teacherA, "class_materials", "mat-new"), {
    teacherUid: "teacher-a", classId: "class-a", title: "No client writes"
  }));

  console.log("Spark candidate Rules checks passed.");
} finally {
  await env.cleanup();
}
