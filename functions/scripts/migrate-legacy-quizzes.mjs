import { initializeApp } from "firebase-admin/app";
import { FieldPath, FieldValue, getFirestore } from "firebase-admin/firestore";
import { pathToFileURL } from "node:url";

const OPTION_KEYS = ["A", "B", "C", "D"];
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,100}$/;

export function prepareLegacyQuiz(quiz) {
  if (!quiz || typeof quiz !== "object" || Array.isArray(quiz)) return { error: "invalid-document" };
  if (quiz.schemaVersion >= 2) return { error: "already-migrated" };
  if (typeof quiz.title !== "string" || !quiz.title.trim() || quiz.title.length > 160) return { error: "invalid-title" };
  if (typeof quiz.categoryId !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(quiz.categoryId)) return { error: "invalid-category" };
  if (typeof quiz.teacherUid !== "string" || !quiz.teacherUid.trim()) return { error: "missing-teacher-owner" };
  if (!Number.isInteger(quiz.duration) || quiz.duration < 1 || quiz.duration > 300) return { error: "invalid-duration" };
  if (typeof quiz.published !== "boolean") return { error: "missing-published-state" };
  if (!Array.isArray(quiz.questions) || quiz.questions.length < 1 || quiz.questions.length > 100) return { error: "invalid-question-count" };

  const seen = new Set();
  const questions = [];
  for (let index = 0; index < quiz.questions.length; index++) {
    const question = quiz.questions[index];
    if (!question || typeof question !== "object" || Array.isArray(question)) return { error: `invalid-question-${index + 1}` };
    const id = String(question.id ?? `q_${index + 1}`).trim();
    const prompt = String(question.text ?? question.question ?? question.prompt ?? "").trim();
    const options = question.options;
    const answer = String(question.answer ?? question.correctAnswer ?? "").trim().toUpperCase();
    if (!ID_PATTERN.test(id) || seen.has(id)) return { error: `invalid-question-id-${index + 1}` };
    if (!prompt || prompt.length > 5000) return { error: `invalid-question-text-${index + 1}` };
    if (!options || typeof options !== "object" || Array.isArray(options) ||
        !OPTION_KEYS.every((key) => typeof options[key] === "string" && options[key].trim() && options[key].length <= 2000)) {
      return { error: `invalid-options-${index + 1}` };
    }
    if (!OPTION_KEYS.includes(answer)) return { error: `missing-answer-key-${index + 1}` };
    seen.add(id);
    questions.push({
      id,
      publicData: {
        id,
        text: prompt,
        options: Object.fromEntries(OPTION_KEYS.map((key) => [key, options[key]])),
        image: typeof question.image === "string" && question.image.length <= 2000 ? question.image : null,
        order: index + 1
      },
      privateData: {
        answer,
        explanation: typeof question.explanation === "string" ? question.explanation.slice(0, 3000) : ""
      }
    });
  }
  return { title: quiz.title.trim(), categoryId: quiz.categoryId, duration: quiz.duration, questions };
}

function parseArgs(argv) {
  const args = new Set(argv);
  const projectArg = argv.find((value) => value.startsWith("--project="));
  const confirmArg = argv.find((value) => value.startsWith("--confirm-project="));
  return {
    apply: args.has("--apply"),
    project: projectArg?.slice("--project=".length) || "",
    confirmedProject: confirmArg?.slice("--confirm-project=".length) || ""
  };
}

async function runMigration({ apply, project }) {
  const app = initializeApp({ projectId: project });
  const db = getFirestore(app);
  let cursor = null;
  let scanned = 0;
  let eligible = 0;
  let migrated = 0;
  const skipped = {};

  while (true) {
    let query = db.collection("quizzes").orderBy(FieldPath.documentId()).limit(100);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;

    for (const doc of page.docs) {
      scanned++;
      cursor = doc;
      const data = doc.data();
      if (!Array.isArray(data.questions)) {
        skipped["no-legacy-questions"] = (skipped["no-legacy-questions"] || 0) + 1;
        continue;
      }
      const prepared = prepareLegacyQuiz(data);
      if (prepared.error) {
        skipped[prepared.error] = (skipped[prepared.error] || 0) + 1;
        continue;
      }
      const classSnap = await db.collection("categories").doc(prepared.categoryId).get();
      if (!classSnap.exists || classSnap.data()?.ownerUid !== data.teacherUid) {
        skipped["class-owner-mismatch"] = (skipped["class-owner-mismatch"] || 0) + 1;
        continue;
      }
      eligible++;
      if (!apply) continue;

      const backupRef = db.collection("_migration_backups").doc(`legacy-quiz-${doc.id}`);
      const existingBackup = await backupRef.get();
      if (existingBackup.exists) {
        skipped["backup-already-exists"] = (skipped["backup-already-exists"] || 0) + 1;
        continue;
      }

      // One atomic batch writes the backup, public questions, private answer keys,
      // and only then removes the embedded legacy array from the parent document.
      // At 100 questions this is at most 202 writes, below Firestore's 500-write limit.
      const [attempts, submissions] = await Promise.all([
        db.collection("quiz_attempts").where("quizId", "==", doc.id).limit(1).get(),
        db.collection("submissions").where("quizId", "==", doc.id).limit(1).get()
      ]);
      const hasAttempts = data.hasAttempts === true || !attempts.empty || !submissions.empty;
      const batch = db.batch();
      batch.create(backupRef, {
        kind: "legacy-quiz-before-schema-v2",
        sourceQuizId: doc.id,
        originalQuiz: data,
        backedUpAt: FieldValue.serverTimestamp()
      });
      const quizRef = db.collection("quizzes").doc(doc.id);
      for (const question of prepared.questions) {
        batch.set(quizRef.collection("questions").doc(question.id), question.publicData);
        batch.set(db.collection("answer_keys").doc(doc.id).collection("items").doc(question.id), question.privateData);
      }
      batch.update(quizRef, {
        questions: FieldValue.delete(),
        questionCount: prepared.questions.length,
        schemaVersion: 2,
        hasAttempts,
        migratedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
      await batch.commit();
      migrated++;
    }
    if (page.size < 100) break;
  }

  return { project, mode: apply ? "apply" : "dry-run", scanned, eligible, migrated, skipped };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.project) throw new Error("Pass --project=<firebase-project-id> explicitly.");
  if (args.apply && args.confirmedProject !== args.project) {
    throw new Error("Apply mode requires --confirm-project to exactly match --project.");
  }
  if (args.project !== "eduquiz-bef6d") {
    throw new Error("This migration script is pinned to the reviewed project eduquiz-bef6d.");
  }
  const result = await runMigration(args);
  console.log(JSON.stringify(result, null, 2));
  if (!args.apply) console.log("Dry run only: no Firestore documents were changed.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("Migration stopped:", error.message);
    process.exitCode = 1;
  });
}
