import assert from "node:assert/strict";
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { initializeApp as initializeClientApp, deleteApp as deleteClientApp } from "firebase/app";
import {
  initializeAuth, connectAuthEmulator, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, reauthenticateWithCredential, EmailAuthProvider
} from "firebase/auth";

const PROJECT = "demo-eduquiz";
const REGION = "us-central1";
const FUNCTIONS = `http://127.0.0.1:5001/${PROJECT}/${REGION}`;
const AUTH_EMULATOR = "http://127.0.0.1:9099";
const ORIGIN = "https://huynhattran.github.io";
const PASSWORD = ["Temporary", "#", "123"].join("");

const adminApp = initializeAdminApp({ projectId: PROJECT }, "eduquiz-integration-admin");
const adminAuth = getAdminAuth(adminApp);
const db = getFirestore(adminApp);
const clientApps = [];

function createClientAuth(name) {
  const app = initializeClientApp({
    apiKey: "demo-api-key",
    authDomain: "localhost",
    projectId: PROJECT
  }, name);
  clientApps.push(app);
  const auth = initializeAuth(app, { persistence: [] });
  connectAuthEmulator(auth, AUTH_EMULATOR, { disableWarnings: true });
  return auth;
}

async function createAuthAccount(name, username) {
  const auth = createClientAuth(name);
  const credential = await createUserWithEmailAndPassword(
    auth, `${username}@accounts.eduquiz.local`, PASSWORD
  );
  return { auth, uid: credential.user.uid, token: await credential.user.getIdToken() };
}

async function requestApi(name, token, { method = "GET", query = {}, body } = {}) {
  const url = new URL(`${FUNCTIONS}/${name}`);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }
  const response = await fetch(url, {
    method,
    headers: {
      Origin: ORIGIN,
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  let data = {};
  try { data = await response.json(); } catch {}
  return { status: response.status, data };
}

async function seedProfile(uid, profile) {
  await db.collection("users").doc(uid).set({
    uid, status: "active", createdAt: new Date(), ...profile
  });
}

async function main() {
  const teacher = await createAuthAccount("eduquiz-it-teacher", "teacher-it");
  const otherTeacher = await createAuthAccount("eduquiz-it-other-teacher", "other-teacher-it");
  const student = await createAuthAccount("eduquiz-it-student", "student-it");

  await seedProfile(teacher.uid, {
    username: "teacher-it", name: "Teacher Integration", role: "teacher"
  });
  await seedProfile(otherTeacher.uid, {
    username: "other-teacher-it", name: "Other Teacher", role: "teacher"
  });
  await seedProfile(student.uid, {
    username: "student-it", name: "Student Integration", role: "student",
    classId: "class-it", teacherUid: teacher.uid, createdBy: teacher.uid
  });

  // Extra managed profiles exercise teacher roster pagination without creating
  // additional Auth accounts; the API must still enforce profile ownership.
  for (let index = 1; index <= 3; index++) {
    await db.collection("users").doc(`roster-student-${index}`).set({
      uid: `roster-student-${index}`,
      username: `roster-student-${index}`,
      name: `Roster Student ${index}`,
      role: "student",
      status: "active",
      classId: "class-it",
      teacherUid: teacher.uid,
      createdBy: teacher.uid
    });
  }
  await db.collection("categories").doc("class-it").set({
    id: "class-it", name: "Integration Class", ownerUid: teacher.uid, createdBy: teacher.uid
  });
  await db.collection("categories").doc("other-class-it").set({
    id: "other-class-it", name: "Other Class", ownerUid: otherTeacher.uid, createdBy: otherTeacher.uid
  });


  const rosterFirstPage = await requestApi("teacherStudents", teacher.token, {
    query: { limit: 2 }
  });
  assert.equal(rosterFirstPage.status, 200, JSON.stringify(rosterFirstPage.data));
  assert.equal(rosterFirstPage.data.students.length, 2);
  assert.ok(rosterFirstPage.data.nextCursor);
  const rosterSecondPage = await requestApi("teacherStudents", teacher.token, {
    query: { limit: 2, cursor: rosterFirstPage.data.nextCursor }
  });
  assert.equal(rosterSecondPage.status, 200, JSON.stringify(rosterSecondPage.data));
  const rosterIds = [
    ...rosterFirstPage.data.students.map(item => item.uid),
    ...rosterSecondPage.data.students.map(item => item.uid)
  ];
  assert.equal(new Set(rosterIds).size, rosterIds.length, "Roster pagination must not duplicate students");
  assert.equal(rosterIds.length, 4);
  const foreignRoster = await requestApi("teacherStudents", otherTeacher.token);
  assert.equal(foreignRoster.status, 200);
  assert.equal(foreignRoster.data.students.length, 0);
  const invalidRosterCursor = await requestApi("teacherStudents", teacher.token, {
    query: { cursor: student.uid }
  });
  assert.equal(invalidRosterCursor.status, 200);
  const classFilteredRoster = await requestApi("teacherStudents", teacher.token, {
    query: { classId: "class-it", limit: 10 }
  });
  assert.equal(classFilteredRoster.status, 200);
  assert.equal(classFilteredRoster.data.students.length, 4);
  const foreignClassRoster = await requestApi("teacherStudents", teacher.token, {
    query: { classId: "other-class-it" }
  });
  assert.equal(foreignClassRoster.status, 404);
  const oversizedRosterPage = await requestApi("teacherStudents", teacher.token, {
    query: { limit: 101 }
  });
  assert.equal(oversizedRosterPage.status, 400);
  const malformedRosterCursor = await requestApi("teacherStudents", teacher.token, {
    query: { cursor: "not a valid cursor!" }
  });
  assert.equal(malformedRosterCursor.status, 400);
  const foreignRosterCursor = await requestApi("teacherStudents", teacher.token, {
    query: { cursor: otherTeacher.uid }
  });
  assert.equal(foreignRosterCursor.status, 400);

  const studentClass = await requestApi("studentClass", student.token);
  assert.equal(studentClass.status, 200);
  assert.equal(studentClass.data.class.id, "class-it");

  const invalidMaterialDate = await requestApi("teacherMaterials", teacher.token, {
    method: "POST",
    body: { action: "create", classId: "class-it", title: "Invalid date", dueDate: "2026-02-30" }
  });
  assert.equal(invalidMaterialDate.status, 400);
  const emptyMaterialTitle = await requestApi("teacherMaterials", teacher.token, {
    method: "POST",
    body: { action: "create", classId: "class-it", title: "   " }
  });
  assert.equal(emptyMaterialTitle.status, 400);
  const oversizedMaterialDescription = await requestApi("teacherMaterials", teacher.token, {
    method: "POST",
    body: { action: "create", classId: "class-it", title: "Too long", description: "x".repeat(5001) }
  });
  assert.equal(oversizedMaterialDescription.status, 400);
  const createdMaterial = await requestApi("teacherMaterials", teacher.token, {
    method: "POST",
    body: { action: "create", classId: "class-it", title: "Read chapter 1", description: "Write a short summary.", dueDate: "2026-12-31" }
  });
  assert.equal(createdMaterial.status, 201, JSON.stringify(createdMaterial.data));
  const teacherMaterials = await requestApi("teacherMaterials", teacher.token, {
    query: { classId: "class-it" }
  });
  assert.equal(teacherMaterials.status, 200);
  assert.equal(teacherMaterials.data.materials[0].title, "Read chapter 1");
  // A forged legacy record with the same classId but a different teacherUid
  // must never leak into the student's materials feed.
  await db.collection("class_materials").doc("foreign-owner-material-it").set({
    classId: "class-it",
    teacherUid: otherTeacher.uid,
    title: "Foreign teacher material",
    description: "Must not be visible",
    dueDate: "",
    uploadedBy: "Other Teacher",
    uploadedAt: new Date(Date.now() + 1000)
  });
  const studentMaterials = await requestApi("studentMaterials", student.token);
  assert.equal(studentMaterials.status, 200);
  assert.equal(studentMaterials.data.materials.length, 1);
  assert.equal(studentMaterials.data.materials[0].id, createdMaterial.data.material.id);
  assert.equal(studentMaterials.data.materials.some(item => item.id === "foreign-owner-material-it"), false);
  const otherTeacherMaterialList = await requestApi("teacherMaterials", otherTeacher.token);
  assert.equal(otherTeacherMaterialList.status, 200);
  assert.equal(otherTeacherMaterialList.data.materials.length, 0);
  const otherTeacherMaterials = await requestApi("teacherMaterials", otherTeacher.token, {
    method: "POST", body: { action: "delete", id: createdMaterial.data.material.id }
  });
  assert.equal(otherTeacherMaterials.status, 404);
  const studentCannotCreateMaterial = await requestApi("teacherMaterials", student.token, {
    method: "POST",
    body: { action: "create", classId: "class-it", title: "Student attempt" }
  });
  assert.equal(studentCannotCreateMaterial.status, 403);
  const studentCannotDeleteMaterial = await requestApi("teacherMaterials", student.token, {
    method: "POST",
    body: { action: "delete", id: createdMaterial.data.material.id }
  });
  assert.equal(studentCannotDeleteMaterial.status, 403);
  const deletedMaterial = await requestApi("teacherMaterials", teacher.token, {
    method: "POST",
    body: { action: "delete", id: createdMaterial.data.material.id }
  });
  assert.equal(deletedMaterial.status, 200);
  const materialsAfterDelete = await requestApi("teacherMaterials", teacher.token, {
    query: { classId: "class-it" }
  });
  assert.equal(materialsAfterDelete.status, 200);
  assert.equal(materialsAfterDelete.data.materials.some(item => item.id === createdMaterial.data.material.id), false);
  const cannotDeleteClass = await requestApi("teacherClasses", teacher.token, {
    method: "POST", body: { action: "delete", id: "class-it" }
  });
  assert.equal(cannotDeleteClass.status, 409);

  const createManaged = await requestApi("createManagedUser", teacher.token, {
    method: "POST",
    body: { username: "managed-it", name: "Managed Student", password: PASSWORD, role: "student", classId: "class-it" }
  });
  assert.equal(createManaged.status, 201, JSON.stringify(createManaged.data));
  assert.equal(createManaged.data.user.classId, "class-it");
  const managedProfile = await db.collection("users").doc(createManaged.data.user.uid).get();
  assert.equal(managedProfile.data().mustChangePassword, true);
  assert.equal(managedProfile.data().teacherUid, teacher.uid);

  // Student provisioning accepts a natural-language username and generates its own temporary password.
  const generatedManaged = await requestApi("createManagedUser", teacher.token, {
    method: "POST",
    body: { username: "Học sinh mới 01", role: "student", classId: "class-it" }
  });
  assert.equal(generatedManaged.status, 201, JSON.stringify(generatedManaged.data));
  assert.match(generatedManaged.data.user.temporaryPassword, /^[A-Za-z0-9_-]{24}$/);
  const punctuationManaged = await requestApi("createManagedUser", teacher.token, {
    method: "POST",
    body: { username: "!!!", role: "student", classId: "class-it" }
  });
  assert.equal(punctuationManaged.status, 201, JSON.stringify(punctuationManaged.data));
  const punctuationAuth = createClientAuth("eduquiz-it-punctuation-student");
  let punctuationHash = 2166136261;
  for (const byte of Buffer.from("!!!", "utf8")) { punctuationHash ^= byte; punctuationHash = Math.imul(punctuationHash, 16777619) >>> 0; }
  await signInWithEmailAndPassword(punctuationAuth, "user-" + punctuationHash.toString(36) + "@accounts.eduquiz.local", punctuationManaged.data.user.temporaryPassword);
  const generatedAuth = createClientAuth("eduquiz-it-generated-student");
  await signInWithEmailAndPassword(
    generatedAuth,
    "hoc.sinh.moi.01@accounts.eduquiz.local",
    generatedManaged.data.user.temporaryPassword
  );

  const badManaged = await requestApi("createManagedUser", teacher.token, {
    method: "POST",
    body: { username: "managed-bad-it", name: "Bad Student", password: PASSWORD, role: "student", classId: "other-class-it" }
  });
  assert.equal(badManaged.status, 403);

  const quizPayload = {
    title: "Integration Quiz",
    categoryId: "class-it",
    subject: "Science",
    duration: 5,
    shuffleQuestions: false,
    shuffleOptions: false,
    questions: [{
      id: "q1", text: "Which option is correct?",
      options: { A: "Wrong A", B: "Correct B", C: "Wrong C", D: "Wrong D" },
      answer: "B", explanation: "Server-only explanation."
    }]
  };
  const createQuiz = await requestApi("createTeacherQuiz", teacher.token, {
    method: "POST", body: quizPayload
  });
  assert.equal(createQuiz.status, 201, JSON.stringify(createQuiz.data));
  const quizId = createQuiz.data.quiz.id;

  const wrongOwnerCreate = await requestApi("createTeacherQuiz", otherTeacher.token, {
    method: "POST", body: { ...quizPayload, categoryId: "class-it" }
  });
  assert.equal(wrongOwnerCreate.status, 404);

  const teacherDetail = await requestApi("getTeacherQuiz", teacher.token, {
    query: { quizId }
  });
  assert.equal(teacherDetail.status, 200);
  assert.equal(teacherDetail.data.quiz.questions[0].answer, "B");

  const editedBeforeAttempt = await requestApi("updateTeacherQuiz", teacher.token, {
    method: "POST", body: { ...quizPayload, quizId, title: "Integration Quiz Updated" }
  });
  assert.equal(editedBeforeAttempt.status, 200, JSON.stringify(editedBeforeAttempt.data));

  const managedMetadata = await requestApi("manageTeacherQuiz", teacher.token, {
    method: "POST",
    body: { quizId, action: "update", title: "Managed Metadata Quiz", duration: 6 }
  });
  assert.equal(managedMetadata.status, 200, JSON.stringify(managedMetadata.data));
  assert.equal(managedMetadata.data.title, "Managed Metadata Quiz");
  assert.equal(managedMetadata.data.duration, 6);

  const wrongOwnerManage = await requestApi("manageTeacherQuiz", otherTeacher.token, {
    method: "POST",
    body: { quizId, action: "publish" }
  });
  assert.equal(wrongOwnerManage.status, 404);

  const invalidManageAction = await requestApi("manageTeacherQuiz", teacher.token, {
    method: "POST",
    body: { quizId, action: "delete" }
  });
  assert.equal(invalidManageAction.status, 400);

  const studentList = await requestApi("studentQuizzes", student.token);
  assert.equal(studentList.status, 200);
  assert.equal(studentList.data.quizzes.some(item => item.id === quizId), true);
  const forbiddenTeacherList = await requestApi("teacherQuizzes", student.token);
  assert.equal(forbiddenTeacherList.status, 403);

  const studentQuiz = await requestApi("getStudentQuiz", student.token, {
    query: { quizId }
  });
  assert.equal(studentQuiz.status, 200);
  assert.equal("answer" in studentQuiz.data.quiz.questions[0], false);
  assert.equal("explanation" in studentQuiz.data.quiz.questions[0], false);

  const attempt = await requestApi("startStudentQuiz", student.token, {
    method: "POST", body: { quizId }
  });
  assert.equal(attempt.status, 201);
  const resumed = await requestApi("startStudentQuiz", student.token, {
    method: "POST", body: { quizId }
  });
  assert.equal(resumed.status, 200);
  assert.equal(resumed.data.attempt.id, attempt.data.attempt.id);
  assert.equal(resumed.data.attempt.resumed, true);

  const cannotUnpublishActive = await requestApi("manageTeacherQuiz", teacher.token, {
    method: "POST", body: { quizId, action: "unpublish" }
  });
  assert.equal(cannotUnpublishActive.status, 409);

  const submitted = await requestApi("submitStudentQuiz", student.token, {
    method: "POST",
    body: {
      quizId,
      attemptId: attempt.data.attempt.id,
      answers: { q1: "B" },
      score: 0,
      timeTakenSec: 999999
    }
  });
  assert.equal(submitted.status, 201, JSON.stringify(submitted.data));
  assert.equal(submitted.data.submission.score, 10);
  assert.equal(submitted.data.submission.timeTakenSec < 60, true);
  assert.equal(submitted.data.submission.review[0].correctAnswer, "B");

  // Simulate a corrupted legacy submission that claims this teacher but
  // references a non-student account. The teacher results API must fail closed.
  await db.collection("submissions").doc("forged-teacher-submission-it").set({
    quizId,
    quizTitle: "Forged row",
    categoryId: "class-it",
    teacherUid: teacher.uid,
    studentUid: otherTeacher.uid,
    studentName: "Other Teacher",
    username: "other-teacher-it",
    score: 10,
    submittedAt: new Date(Date.now() + 2000)
  });
  const teacherResults = await requestApi("teacherSubmissions", teacher.token);
  assert.equal(teacherResults.status, 200);
  assert.equal(teacherResults.data.submissions.length, 1);
  assert.equal(teacherResults.data.submissions.some(item => item.id === "forged-teacher-submission-it"), false);
  assert.equal(teacherResults.data.submissions[0].verifiedByServer, true);
  assert.equal(teacherResults.data.submissions[0].review[0].correctAnswer, "B");

  // A row that claims this student but references a quiz outside the
  // student's assigned teacher/class must not appear in personal results.
  await db.collection("submissions").doc("forged-student-submission-it").set({
    quizId: "missing-foreign-quiz-it",
    quizTitle: "Foreign quiz",
    categoryId: "class-it",
    teacherUid: teacher.uid,
    studentUid: student.uid,
    score: 10,
    submittedAt: new Date(Date.now() + 3000)
  });
  const studentResults = await requestApi("studentSubmissions", student.token);
  assert.equal(studentResults.status, 200);
  assert.equal(studentResults.data.submissions.length, 1);
  assert.equal(studentResults.data.submissions.some(item => item.id === "forged-student-submission-it"), false);
  assert.equal(studentResults.data.submissions[0].verifiedByServer, true);
  assert.equal(studentResults.data.submissions[0].questionsSnapshot.length, 1);

  const retake = await requestApi("startStudentQuiz", student.token, {
    method: "POST", body: { quizId }
  });
  assert.equal(retake.status, 409);

  const editAfterAttempt = await requestApi("updateTeacherQuiz", teacher.token, {
    method: "POST", body: { quizId, ...quizPayload, title: "Changed after attempt" }
  });
  assert.equal(editAfterAttempt.status, 409);

  const unpublishAfterSubmit = await requestApi("manageTeacherQuiz", teacher.token, {
    method: "POST", body: { quizId, action: "unpublish" }
  });
  assert.equal(unpublishAfterSubmit.status, 200);
  const hiddenQuiz = await requestApi("getStudentQuiz", student.token, {
    query: { quizId }
  });
  assert.equal(hiddenQuiz.status, 404);

  const republishedQuiz = await requestApi("manageTeacherQuiz", teacher.token, {
    method: "POST", body: { quizId, action: "publish" }
  });
  assert.equal(republishedQuiz.status, 200);
  assert.equal(republishedQuiz.data.published, true);
  const visibleAgain = await requestApi("getStudentQuiz", student.token, {
    query: { quizId }
  });
  assert.equal(visibleAgain.status, 200);

  const concurrentQuizResult = await requestApi("createTeacherQuiz", teacher.token, {
    method: "POST", body: { ...quizPayload, title: "Concurrent Submission Quiz" }
  });
  assert.equal(concurrentQuizResult.status, 201);
  const concurrentQuizId = concurrentQuizResult.data.quiz.id;
  const concurrentAttempt = await requestApi("startStudentQuiz", student.token, {
    method: "POST", body: { quizId: concurrentQuizId }
  });
  assert.equal(concurrentAttempt.status, 201);
  const duplicateSubmissionBody = {
    quizId: concurrentQuizId,
    attemptId: concurrentAttempt.data.attempt.id,
    answers: { q1: "B" }
  };
  const duplicateSubmissions = await Promise.all([
    requestApi("submitStudentQuiz", student.token, { method: "POST", body: duplicateSubmissionBody }),
    requestApi("submitStudentQuiz", student.token, { method: "POST", body: duplicateSubmissionBody })
  ]);
  assert.deepEqual(duplicateSubmissions.map(item => item.status).sort(), [201, 409]);

  const managedAuth = createClientAuth("eduquiz-it-managed-student");
  const managedCredential = await signInWithEmailAndPassword(
    managedAuth, "managed-it@accounts.eduquiz.local", PASSWORD
  );
  const managedUser = managedCredential.user;
  const newPassword = ["Changed", "#", "456"].join("");
  const passwordCredential = EmailAuthProvider.credential(managedUser.email, PASSWORD);
  await reauthenticateWithCredential(managedUser, passwordCredential);
  const passwordToken = await managedUser.getIdToken(true);
  const passwordStatus = await requestApi("changeOwnPassword", passwordToken, {
    method: "POST", body: { newPassword }
  });
  assert.equal(passwordStatus.status, 200);
  const passwordVerifyAuth = createClientAuth("eduquiz-it-password-verification");
  await signInWithEmailAndPassword(passwordVerifyAuth, "managed-it@accounts.eduquiz.local", newPassword);
  const updatedProfile = await db.collection("users").doc(createManaged.data.user.uid).get();
  assert.equal(updatedProfile.data().mustChangePassword, false);

  // Use a fresh student so earlier quiz attempts cannot consume this bucket.
  const rateLimitStudent = await createAuthAccount("eduquiz-it-rate-limit-student", "rate-limit-student-it");
  await seedProfile(rateLimitStudent.uid, {
    username: "rate-limit-student-it",
    name: "Rate Limit Student",
    role: "student",
    classId: "class-it",
    teacherUid: teacher.uid,
    createdBy: teacher.uid
  });
  for (let index = 0; index < 8; index++) {
    const allowedRequest = await requestApi("startStudentQuiz", rateLimitStudent.token, {
      method: "POST", body: { quizId: concurrentQuizId }
    });
    assert.ok([200, 201].includes(allowedRequest.status), JSON.stringify(allowedRequest.data));
  }
  const rateLimitedRequest = await requestApi("startStudentQuiz", rateLimitStudent.token, {
    method: "POST", body: { quizId: concurrentQuizId }
  });
  assert.equal(rateLimitedRequest.status, 429, JSON.stringify(rateLimitedRequest.data));

  console.log("Functions integration checks passed: ownership, student isolation, server grading, attempt lifecycle, migration-safe editing, password change, and per-endpoint rate limiting.");
}

try {
  await main();
} finally {
  await Promise.all(clientApps.map(app => deleteClientApp(app).catch(() => {})));
  await deleteAdminApp(adminApp).catch(() => {});
}
